'use strict';
/* Cloud database & sync (Firebase Auth + Cloud Firestore).

   How it works
   - The phone keeps a full local copy (IndexedDB), so the app is fast and works offline.
   - Every record gets `_u` (last-changed time). Changed records are queued in `dirty`
     and uploaded to Firestore when online. Deleted records become small "tombstones".
   - Other devices' changes stream in; for each record the newest `_u` wins.
   - Firestore layout: users/{uid}/{products|customers|orders|restocks|expenses|meta}/{id}
*/

const FB_VERSION = '12.19.0';
const SYNC_COLS = ['products', 'customers', 'orders', 'restocks', 'expenses'];
const ALL_COLS = [...SYNC_COLS, 'meta'];

const Sync = (() => {
  const freshMeta = () => ({ uid: null, email: '', hashes: {}, dirty: {}, tomb: {}, seen: {} });
  let meta = freshMeta();
  let B = null;           // backend adapter
  let user = null;        // { uid, email }
  let state = 'off';      // off | loading | signed-out | connecting | ready | error
  let errorMsg = '';
  let unsubs = [];
  let firstSnaps = new Set();
  let flushing = false, flushAgain = false, flushTimer = null;
  let online = navigator.onLine !== false;
  const statusCbs = new Set();
  let remoteCb = () => {};

  /* ---------- helpers ---------- */
  function hash(str) { // cyrb53
    let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (let i = 0; i < str.length; i++) {
      const ch = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
  }
  const recHash = r => hash(JSON.stringify(r, (k, v) => (k === '_u' || k === '_s') ? undefined : v));
  const clean = r => JSON.parse(JSON.stringify(r));
  const dirtyCount = () => Object.keys(meta.dirty).length;
  function localRec(col, id) {
    if (col === 'meta') return S.settings;
    return S[col].find(r => r.id === id);
  }

  let metaTimer;
  function saveMeta() {
    if (metaTimer) return; // throttle: one write per 150 ms, always with the latest data
    metaTimer = setTimeout(() => { metaTimer = null; kv.set('sync', meta).catch(() => {}); }, 150);
  }

  /* ---------- config ---------- */
  function getConfig() {
    if (window.OC_FIREBASE_CONFIG && window.OC_FIREBASE_CONFIG.apiKey) return window.OC_FIREBASE_CONFIG;
    try { const c = JSON.parse(localStorage.getItem('oc-fb-config') || 'null'); if (c && c.apiKey) return c; } catch (e) { /* ignore */ }
    return null;
  }
  function parseConfig(text) {
    let t = String(text || '').replace(/(^|[^:"'])\/\/[^\n]*/g, '$1').trim();
    const at = t.search(/firebaseConfig\s*=\s*\{/);
    const a = at >= 0 ? t.indexOf('{', at) : t.search(/\{\s*["']?apiKey/);
    if (a < 0) throw new Error('Could not find the { … } part with apiKey');
    let depth = 0, b = -1;
    for (let i = a; i < t.length; i++) {
      if (t[i] === '{') depth++;
      else if (t[i] === '}' && --depth === 0) { b = i; break; }
    }
    if (b < 0) throw new Error('The { … } part is not complete');
    t = t.slice(a, b + 1)
      .replace(/([{,]\s*)([A-Za-z_$][\w$]*)\s*:/g, '$1"$2":')
      .replace(/'([^'\\]*)'/g, '"$1"')
      .replace(/,\s*}/g, '}');
    const c = JSON.parse(t);
    if (!c.apiKey || !c.projectId || !c.appId) throw new Error('apiKey, projectId or appId is missing');
    return c;
  }
  function setConfig(c) { localStorage.setItem('oc-fb-config', JSON.stringify(c)); }

  /* ---------- status ---------- */
  function status() {
    const n = dirtyCount();
    if (state === 'off') return { key: 'off', text: 'On this phone only', icon: '📱' };
    if (state === 'waiting') return { key: 'offline', text: n ? `Offline · ${n} change${n > 1 ? 's' : ''} waiting` : 'Offline · saved on phone', icon: '📴' };
    if (state === 'loading') return { key: 'busy', text: 'Connecting…', icon: '☁️' };
    if (state === 'error') return { key: 'error', text: errorMsg || 'Sync problem', icon: '⚠️' };
    if (state === 'signed-out') return { key: 'signed-out', text: 'Not signed in', icon: '☁️' };
    if (!online) return { key: 'offline', text: n ? `Offline · ${n} change${n > 1 ? 's' : ''} waiting` : 'Offline · saved on phone', icon: '📴' };
    if (state === 'connecting') return { key: 'busy', text: 'Syncing…', icon: '🔄' };
    if (n) return { key: 'busy', text: `Syncing ${n} change${n > 1 ? 's' : ''}…`, icon: '🔄' };
    return { key: 'ok', text: 'Synced', icon: '☁️' };
  }
  function emit() { const s = status(); statusCbs.forEach(cb => { try { cb(s); } catch (e) { /* ignore */ } }); }

  /* ---------- local change tracking ---------- */
  // Record current data as "known" without marking anything as changed (fresh install / reset).
  function baseline() {
    meta.hashes = {}; meta.dirty = {}; meta.tomb = {};
    SYNC_COLS.forEach(c => S[c].forEach(r => { meta.hashes[`${c}/${r.id}`] = recHash(r); }));
    meta.hashes['meta/settings'] = recHash(S.settings);
    saveMeta();
  }

  // Called on every save: stamp changed records, record deletions, queue upload.
  function track() {
    const now = Date.now();
    const seen = new Set();
    let changed = false;
    const visit = (key, rec) => {
      seen.add(key);
      const h = recHash(rec);
      if (meta.hashes[key] !== h) {
        rec._u = Math.max(now, (rec._u || 0) + 1);
        meta.hashes[key] = h; meta.dirty[key] = 1; delete meta.tomb[key];
        changed = true;
      }
    };
    SYNC_COLS.forEach(c => S[c].forEach(r => visit(`${c}/${r.id}`, r)));
    visit('meta/settings', S.settings);
    Object.keys(meta.hashes).forEach(key => {
      if (!seen.has(key)) { delete meta.hashes[key]; meta.tomb[key] = now; meta.dirty[key] = 1; changed = true; }
    });
    if (changed) { saveMeta(); scheduleFlush(); emit(); }
  }

  /* ---------- upload ---------- */
  function scheduleFlush(ms = 600) {
    clearTimeout(flushTimer);
    flushTimer = setTimeout(flush, ms);
  }
  async function flush() {
    if (!user || !B || state !== 'ready' || !online) return;
    if (flushing) { flushAgain = true; return; }
    const keys = Object.keys(meta.dirty);
    if (!keys.length) { emit(); return; }
    flushing = true; emit();
    const ops = [];
    keys.slice(0, 400).forEach(key => {
      const i = key.indexOf('/');
      const col = key.slice(0, i), id = key.slice(i + 1);
      if (meta.tomb[key]) { ops.push({ key, col, id, data: { _deleted: true, _u: meta.tomb[key] }, h: 'tomb' }); return; }
      const rec = localRec(col, id);
      if (!rec) { delete meta.dirty[key]; return; }
      ops.push({ key, col, id, data: clean(rec), h: meta.hashes[key] });
    });
    let ok = false;
    try {
      if (ops.length) await B.commit(user.uid, ops);
      ops.forEach(op => {
        const cur = meta.tomb[op.key] ? 'tomb' : meta.hashes[op.key];
        if (cur === op.h) delete meta.dirty[op.key];
      });
      saveMeta();
      ok = true;
      if (state === 'error') state = 'ready';
    } catch (e) {
      console.warn('sync upload failed', e);
      if (/permission/i.test(e.code || e.message)) { state = 'error'; errorMsg = 'No permission. Check the Firestore rules.'; }
    } finally {
      flushing = false;
      emit();
    }
    if (flushAgain || (ok && dirtyCount())) { flushAgain = false; scheduleFlush(ok ? 50 : 5000); }
    else if (!ok) scheduleFlush(15000);
  }

  /* ---------- download ---------- */
  function applyRemote(col, docs) {
    let changed = false;
    docs.forEach(({ id, data, s }) => {
      if (s && s > (meta.seen[col] || 0)) meta.seen[col] = s;
      const key = `${col}/${id}`;
      const ru = data._u || 0;
      const lr = localRec(col, id);
      const lu = meta.tomb[key] || (lr && lr._u) || 0;
      if (ru <= lu) return;
      const rec = { ...data };
      delete rec._s;
      if (rec._deleted) {
        if (col === 'meta') return;
        S[col] = S[col].filter(r => r.id !== id);
        meta.tomb[key] = ru; delete meta.hashes[key];
      } else if (col === 'meta') {
        if (id !== 'settings') return;
        S.settings = Object.assign(defaultState().settings, rec);
        meta.hashes[key] = recHash(S.settings);
        delete meta.tomb[key];
      } else {
        rec.id = id;
        const i = S[col].findIndex(r => r.id === id);
        if (i >= 0) S[col][i] = rec; else S[col].push(rec);
        meta.hashes[key] = recHash(rec);
        delete meta.tomb[key];
      }
      delete meta.dirty[key];
      changed = true;
    });
    if (docs.length) saveMeta();
    if (changed) { persist(); remoteCb(); }
    if (state === 'connecting' && !firstSnaps.has(col)) {
      firstSnaps.add(col);
      if (firstSnaps.size === ALL_COLS.length) { state = 'ready'; scheduleFlush(50); }
    }
    emit();
  }

  /* ---------- session ---------- */
  function stopListening() { unsubs.forEach(u => { try { u(); } catch (e) { /* ignore */ } }); unsubs = []; firstSnaps = new Set(); }

  function startSession(u) {
    stopListening();
    if (meta.uid && meta.uid !== u.uid) {
      // Local data belongs to another account: start clean.
      S = defaultState(); meta = freshMeta(); baseline(); persist(); remoteCb();
    }
    meta.uid = u.uid; meta.email = u.email || ''; saveMeta();
    user = { uid: u.uid, email: u.email || '' };
    state = 'connecting'; emit();
    ALL_COLS.forEach(col => {
      unsubs.push(B.listen(u.uid, col, meta.seen[col] || 0,
        docs => applyRemote(col, docs),
        err => {
          console.warn('listen error', col, err);
          state = 'error';
          errorMsg = /permission/i.test(err.code || err.message) ? 'No permission. Check the Firestore rules.' : 'Could not reach the cloud';
          emit();
        }));
    });
  }

  async function load() {
    try { const m = await kv.get('sync'); if (m && m.hashes) meta = Object.assign(freshMeta(), m); } catch (e) { /* ignore */ }
  }

  let listenersAdded = false;
  async function init(backend) {
    if (!listenersAdded) {
      listenersAdded = true;
      window.addEventListener('online', () => { online = true; emit(); scheduleFlush(100); });
      window.addEventListener('offline', () => { online = false; emit(); });
    }
    const cfg = getConfig();
    if (!backend && !cfg) { state = 'off'; emit(); return; }
    state = 'loading'; emit();
    try {
      B = backend || await firebaseBackend(cfg);
    } catch (e) {
      console.warn('Firebase failed to load', e);
      state = 'error'; errorMsg = 'Could not load the cloud. Check your setup.';
      if (!online) state = 'waiting';
      emit();
      window.addEventListener('online', () => { if (!B) init(backend); }, { once: true });
      return;
    }
    B.onAuth(u => {
      if (u) startSession(u);
      else { stopListening(); user = null; state = 'signed-out'; emit(); }
    });
  }

  async function signOutAndClear() {
    if (B) await B.signOut();
    stopListening();
    user = null;
    S = defaultState();
    meta = freshMeta();
    baseline();
    await persist();
    await kv.set('sync', meta);
    state = B ? 'signed-out' : 'off';
    emit(); remoteCb();
  }

  async function waitForUpload(ms = 6000) {
    const end = Date.now() + ms;
    scheduleFlush(0);
    while (Date.now() < end && (dirtyCount() || flushing)) await new Promise(r => setTimeout(r, 200));
    return dirtyCount() === 0;
  }

  return {
    load, init, track, baseline, status, parseConfig, setConfig, getConfig, waitForUpload, signOutAndClear,
    flushNow: () => scheduleFlush(0),
    _debug: () => { const bad = []; SYNC_COLS.forEach(col => S[col].forEach(r => { const k = col + '/' + r.id; if (meta.hashes[k] !== recHash(r)) bad.push(k); })); if (meta.hashes['meta/settings'] !== recHash(S.settings)) bad.push('meta/settings'); return bad; },
    configured: () => !!getConfig() || !!B,
    user: () => user,
    pending: dirtyCount,
    backend: () => B,
    onStatus(cb) { statusCbs.add(cb); cb(status()); },
    onRemoteChange(cb) { remoteCb = cb; },
  };
})();

/* ---------- Firebase adapter ---------- */
async function firebaseBackend(config) {
  const base = `https://www.gstatic.com/firebasejs/${FB_VERSION}/`;
  const [appM, authM, fs] = await Promise.all([
    import(base + 'firebase-app.js'), import(base + 'firebase-auth.js'), import(base + 'firebase-firestore.js'),
  ]);
  const app = appM.initializeApp(config);
  const auth = authM.getAuth(app);
  const db = fs.getFirestore(app);
  const ref = (uid, col, id) => fs.doc(db, 'users', uid, col, id);
  return {
    onAuth: cb => authM.onAuthStateChanged(auth, u => cb(u ? { uid: u.uid, email: u.email } : null)),
    signIn: (e, p) => authM.signInWithEmailAndPassword(auth, e, p),
    signUp: (e, p) => authM.createUserWithEmailAndPassword(auth, e, p),
    reset: e => authM.sendPasswordResetEmail(auth, e),
    signOut: () => authM.signOut(auth),
    listen(uid, col, since, onDocs, onErr) {
      const q = fs.query(fs.collection(db, 'users', uid, col), fs.where('_s', '>', fs.Timestamp.fromMillis(since)));
      return fs.onSnapshot(q, snap => {
        const docs = snap.docChanges()
          .filter(ch => ch.type !== 'removed' && !ch.doc.metadata.hasPendingWrites)
          .map(ch => { const s = ch.doc.get('_s'); return { id: ch.doc.id, data: ch.doc.data(), s: s && s.toMillis ? s.toMillis() : 0 }; });
        onDocs(docs);
      }, onErr);
    },
    async commit(uid, ops) {
      const batch = fs.writeBatch(db);
      ops.forEach(op => batch.set(ref(uid, op.col, op.id), { ...op.data, _s: fs.serverTimestamp() }));
      await batch.commit();
    },
  };
}

function authMessage(e) {
  const c = (e && (e.code || e.message)) || '';
  if (/invalid-credential|wrong-password|user-not-found|invalid-login/.test(c)) return 'Wrong email or password.';
  if (/email-already-in-use/.test(c)) return 'That email already has an account. Sign in instead.';
  if (/weak-password/.test(c)) return 'Password must be at least 6 characters.';
  if (/invalid-email/.test(c)) return 'That email doesn\'t look right.';
  if (/network/.test(c)) return 'No internet connection.';
  if (/too-many-requests/.test(c)) return 'Too many tries. Wait a minute and try again.';
  if (/operation-not-allowed/.test(c)) return 'Email sign-in is not turned on in Firebase (Authentication → Sign-in method).';
  return 'Something went wrong: ' + c;
}
