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
- **Offline & private**: all data is kept on the device (IndexedDB). A service worker lets the app work offline.

## Install on iPhone

1. Open the app's GitHub Pages link in **Safari**.
2. Tap **Share** → **Add to Home Screen** → **Add**.
3. Open it from the home-screen icon from now on.

> Your data lives only on your phone. Save a backup from **More → Settings & backup** every week.

## Hosting with GitHub Pages

Repo **Settings → Pages → Build and deployment → Source: Deploy from a branch → `main` / `(root)`**. The app will be live at `https://<username>.github.io/oddly-curated/`.

## Tech

Plain HTML, CSS and JavaScript. There's no framework and no build step.

| File | What it does |
| --- | --- |
| `index.html` | App shell and tab bar |
| `styles.css` | Styles (light and dark mode) |
| `app.js` | All logic: storage, router, views |
| `sw.js` | Offline caching |
| `manifest.webmanifest` | Home-screen app settings |

To run it locally: `python3 -m http.server` in this folder, then open http://localhost:8000.
