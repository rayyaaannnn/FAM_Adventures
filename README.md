# FAM Adventures shop – with owner panel

A small online shop with a backend for the owner.

- **Shop** (what customers see): `http://your-site/`
- **Owner panel** (private, password protected): `http://your-site/admin`

## What the owner can do in /admin
- **Add, edit, hide and delete products** with photos (take them straight from a phone camera), price, category, description, details, stock and the seasons the product is popular in.
- **See every order request** with the customer's name and phone, call or WhatsApp them in one tap, and move the order through New, Confirmed, Packed, Delivered or Cancelled.
- Stock goes down automatically when you mark an order **Confirmed** (only for products where you filled in the stock number).

## Run it on your computer
1. Install Node.js 18 or newer from nodejs.org.
2. In this folder run `npm install`.
3. Start it with a password of your choice (at least 8 characters):
   - Mac / Linux: `ADMIN_PASSWORD="your-password" SHOP_PHONE="919800000000" SHOP_EMAIL="you@example.com" npm start`
   - Windows (PowerShell): `$env:ADMIN_PASSWORD="your-password"; $env:SHOP_PHONE="919800000000"; npm start`
4. Open http://localhost:3000 for the shop and http://localhost:3000/admin for the owner panel.

`SHOP_PHONE` is the WhatsApp number with country code and no plus sign. `SHOP_EMAIL` is where the "email" button sends orders.

## Put it online
Use any host that runs Node.js (Render, Railway, Fly.io or a small VPS):
- Start command: `npm start`
- Set the environment variables `ADMIN_PASSWORD`, `SHOP_PHONE`, `SHOP_EMAIL` and `NODE_ENV=production`.
- Use HTTPS (hosts give this for free) so the owner password is encrypted.
- **Keep the `data/` and `uploads/` folders on a persistent disk.** Many hosts wipe the disk on every deploy unless you attach a volume. These two folders hold all products, photos and orders.

## Back up
Copy the `data/` and `uploads/` folders regularly. That is everything.

## Notes
- The 20 products on first start are placeholders. Edit or delete them in /admin.
- Customers never pay online. The shop only collects order requests, and you confirm price, stock and delivery with them.
- Prices on orders are always taken from the server, so customers can't change them.
- Data is stored in simple JSON files, which is fine for a small shop. For many thousands of orders a day, move to a database.
