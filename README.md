# Oddly Curated: Orders & Inventory

A mobile-first web app for running **Oddly Curated**, a small Addis Ababa shop that sells unique, affordable finds (makeup, jewelry, journals and more) through TikTok and Telegram.

It replaces the Notes-app checklist with one place for products, stock, orders, customers and money. You can install it on an iPhone home screen for free.

## Features

- **Products & inventory**: photo, category, product cost, selling price and profit per item. Stock goes down automatically when you record an order and comes back when you cancel. You get low-stock alerts, and Restock and Count actions keep a stock history.
- **Orders**: each order links a customer to products. It records the channel (TikTok, Telegram, in person, call), delivery place, date and time, discount and notes. Open orders are grouped into Overdue, Today, Tomorrow and Later, and a checkbox marks an order *delivered & paid*.
- **Delivery zones**: the free, 100 ETB and 200 ETB places are built in. Yango orders are flagged as *pay before handover*, and the driver's fee isn't added to the total. Pickup and custom places are also supported.
- **Money split**: every order shows **product cost → savings** and **profit + delivery fee → spending**.
- **Ready-to-paste messages**: one tap copies the delivery info message or an order confirmation for the customer.
- **Customers**: saved automatically from orders, with call, Telegram and TikTok shortcuts, order history, total spent and what each customer usually buys.
- **Reports**: sales, savings/spending split, net profit after expenses, average order, margin, best sellers, and breakdowns by category, channel, delivery place and payment method, plus a sales chart.
- **Expenses**: packaging, transport, ads and other costs by month.
- **Backup & export**: a JSON backup and restore, and CSV exports for Excel.
- **Cloud database (Firebase)**: sign in with email and password, and everything is backed up to Cloud Firestore and synced across all your devices. The app works offline: changes are saved on the phone first and upload when you're back online. If two devices edit the same record, the newest change wins.
- **Offline-first**: a full local copy lives in IndexedDB, and a service worker caches the app and the Firebase SDK.

## Install on iPhone

1. Open the app's GitHub Pages link in **Safari**.
2. Tap **Share** → **Add to Home Screen** → **Add**.
3. Open it from the home-screen icon from now on.

> Without the cloud database your data lives only on your phone, so save a backup from **More → Settings & backup** every week. With the cloud database it's backed up automatically.

## Cloud database setup (Firebase, free plan)

1. Go to [console.firebase.google.com](https://console.firebase.google.com) → **Create a project** (e.g. `oddly-curated`). Google Analytics can be off.
2. **Add app → Web (`</>`)**, name it *Oddly Curated*, and copy the `firebaseConfig`.
3. **Build → Authentication → Get started → Email/Password** → enable → Save.
4. **Build → Firestore Database → Create database** → pick a location → **production mode**.
5. In Firestore, open **Rules**, paste the rules below, and tap **Publish**.
6. Either paste the config into `firebase-config.js` (`window.OC_FIREBASE_CONFIG = { ... }`) or paste it in the app under **More → Cloud database → Cloud setup**.
7. In the app, create your account. The data already on the phone is uploaded.
8. Optional: in **Authentication → Settings → User actions**, turn off *Enable create (sign-up)* so nobody else can make accounts.

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /users/{userId}/{document=**} {
      allow read, write: if request.auth != null && request.auth.uid == userId;
    }
  }
}
```

Data layout: `users/{uid}/{products|customers|orders|restocks|expenses|meta}/{id}`. Each document has `_u` (when it was last changed on a device, used to decide which change wins) and `_s` (server time, used to download only what changed). Deleted records are kept as small `{_deleted: true}` markers so deletions sync too.

## Hosting with GitHub Pages

Repo **Settings → Pages → Build and deployment → Source: Deploy from a branch → `main` / `(root)`**. The app will be live at `https://<username>.github.io/oddly-curated/`.

## Tech

Plain HTML, CSS and JavaScript. There's no framework and no build step.

| File | What it does |
| --- | --- |
| `index.html` | App shell and tab bar |
| `styles.css` | Styles (light and dark mode) |
| `app.js` | All logic: storage, router, views |
| `cloud.js` | Firebase sign-in and the two-way sync engine |
| `firebase-config.js` | Your Firebase web config (not secret) |
| `sw.js` | Offline caching |
| `manifest.webmanifest` | Home-screen app settings |

To run it locally: `python3 -m http.server` in this folder, then open http://localhost:8000.
