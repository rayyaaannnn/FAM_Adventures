const express = require('express'), multer = require('multer'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const PORT = process.env.PORT || 3000, PASS = process.env.ADMIN_PASSWORD;
if (!PASS || PASS.length < 8) { console.error('Set ADMIN_PASSWORD (8+ characters) first.\nExample: ADMIN_PASSWORD=my-secret-pass npm start'); process.exit(1); }
const SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const ROOT = process.env.DATA_DIR || __dirname;   /* set DATA_DIR to a persistent disk when hosting */
const DATA = path.join(ROOT, 'data'), UP = path.join(ROOT, 'uploads');
fs.mkdirSync(DATA, { recursive: true }); fs.mkdirSync(UP, { recursive: true });

/* ---- tiny JSON "database" (written atomically) ---- */
const file = n => path.join(DATA, n + '.json');
const read = (n, d) => { try { return JSON.parse(fs.readFileSync(file(n), 'utf8')); } catch (e) { return d; } };
const write = (n, v) => { const f = file(n), t = f + '.tmp'; fs.writeFileSync(t, JSON.stringify(v, null, 2)); fs.renameSync(t, f); };
if (!fs.existsSync(file('products'))) {
  try { write('products', JSON.parse(fs.readFileSync(path.join(__dirname, 'seed-products.json'), 'utf8'))); } catch (e) { write('products', []); }
}

/* ---- login (signed cookie, no extra libraries) ---- */
const sign = s => crypto.createHmac('sha256', SECRET).update(s).digest('hex');
const safeEq = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const cookies = req => Object.fromEntries((req.headers.cookie || '').split(';').map(c => c.trim().split('=')).filter(a => a[0]).map(a => [a[0], decodeURIComponent(a.slice(1).join('='))]));
const authed = req => { const t = cookies(req).fam_admin; if (!t) return false; const [exp, sig] = t.split('.'); return +exp > Date.now() && !!sig && safeEq(sig, sign(exp)); };
const need = (req, res, next) => authed(req) ? next() : res.status(401).json({ error: 'Please log in' });
const hits = new Map();
const limited = (key, max, ms) => { const now = Date.now(), h = hits.get(key) || { n: 0, t: now }; if (now - h.t > ms) { h.n = 0; h.t = now; } h.n++; hits.set(key, h); return h.n > max; };

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(express.json({ limit: '100kb' }));
app.use((req, res, next) => { res.setHeader('X-Content-Type-Options', 'nosniff'); if (req.path.startsWith('/admin') || req.path.startsWith('/api/admin')) res.setHeader('X-Robots-Tag', 'noindex'); next(); });

app.post('/api/admin/login', (req, res) => {
  if (limited('login:' + req.ip, 10, 15 * 60 * 1000)) return res.status(429).json({ error: 'Too many attempts. Try again in a few minutes.' });
  if (!safeEq((req.body || {}).password || '', PASS)) return res.status(401).json({ error: 'Wrong password' });
  const exp = String(Date.now() + 7 * 864e5);
  res.setHeader('Set-Cookie', `fam_admin=${exp}.${sign(exp)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${7 * 86400}${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`);
  res.json({ ok: true });
});
app.post('/api/admin/logout', (req, res) => { res.setHeader('Set-Cookie', 'fam_admin=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0'); res.json({ ok: true }); });
app.get('/api/admin/me', (req, res) => res.json({ ok: authed(req) }));

/* ---- public API used by the shop page ---- */
const SEASONS = ['winter', 'spring', 'summer', 'autumn'];
const pub = p => ({ id: p.id, c: p.category, n: p.name, p: p.price, u: p.unit, t: p.description, details: p.details, seasons: p.seasons, photos: p.photos.map(f => '/uploads/' + f), soldOut: p.stock === 0 });
app.get('/api/products', (req, res) => res.json(read('products', []).filter(p => p.visible).map(pub)));
app.get('/api/config', (req, res) => {
  const lat = parseFloat(process.env.SHOP_LAT), lng = parseFloat(process.env.SHOP_LNG);
  res.json({
    phone: process.env.SHOP_PHONE || '', email: process.env.SHOP_EMAIL || '',
    lat: lat >= -90 && lat <= 90 ? lat : 34.0837, lng: lng >= -180 && lng <= 180 ? lng : 74.7973,   /* defaults to central Srinagar */
    address: (process.env.SHOP_ADDRESS || 'Srinagar, Jammu and Kashmir').slice(0, 200)
  });
});

app.post('/api/orders', (req, res) => {
  if (limited('order:' + req.ip, 20, 60 * 60 * 1000)) return res.status(429).json({ error: 'Too many orders from this connection. Please try later.' });
  const b = req.body || {}, prods = read('products', []);
  const name = String(b.name || '').trim().slice(0, 100), phone = String(b.phone || '').trim().slice(0, 30);
  if (!name || !/^[0-9+\-\s()]{6,}$/.test(phone)) return res.status(400).json({ error: 'Please enter your name and a valid phone number.' });
  const items = []; let total = 0;
  for (const it of (Array.isArray(b.items) ? b.items : []).slice(0, 50)) {
    const p = prods.find(x => x.id === it.id && x.visible), q = Math.floor(+it.qty);
    if (!p || !(q > 0) || q > 999) continue;
    if (p.stock != null && q > p.stock) return res.status(400).json({ error: `Only ${p.stock} of ${p.name} in stock.` });
    items.push({ id: p.id, name: p.name, unit: p.unit, price: p.price, qty: q }); total += p.price * q;   /* prices always come from the server */
  }
  if (!items.length) return res.status(400).json({ error: 'Your basket is empty.' });
  const orders = read('orders', []), number = 'FAM-' + (1001 + orders.length);
  orders.push({ number, createdAt: new Date().toISOString(), name, phone, delivery: String(b.delivery || '').slice(0, 200), note: String(b.note || '').slice(0, 500), items, total, status: 'New', stockTaken: false });
  write('orders', orders); res.json({ number });
});

/* ---- owner API ---- */
const okType = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };
const upload = multer({
  storage: multer.diskStorage({ destination: UP, filename: (q, f, cb) => cb(null, crypto.randomBytes(12).toString('hex') + okType[f.mimetype]) }),
  limits: { fileSize: 8 * 1024 * 1024, files: 6 }, fileFilter: (q, f, cb) => cb(null, !!okType[f.mimetype])
});
const drop = files => (files || []).forEach(f => fs.unlink(f.path, () => {}));

function save(req, res, id) {
  const b = req.body || {}, list = read('products', []), p = id ? list.find(x => x.id === id) : null;
  if (id && !p) { drop(req.files); return res.status(404).json({ error: 'Product not found' }); }
  const name = String(b.name || '').trim().slice(0, 120), price = Number(b.price);
  if (!name || !(price >= 0)) { drop(req.files); return res.status(400).json({ error: 'A name and a valid price are required.' }); }
  let keep = []; try { keep = JSON.parse(b.keep || '[]'); } catch (e) {}
  const old = p ? p.photos : [];
  const photos = keep.filter(f => old.includes(f)).concat((req.files || []).map(f => f.filename)).slice(0, 6);
  old.filter(f => !photos.includes(f)).forEach(f => fs.unlink(path.join(UP, f), () => {}));
  const rec = {
    id: p ? p.id : crypto.randomBytes(6).toString('hex'), name,
    category: String(b.category || '').trim().slice(0, 60) || 'General', price,
    unit: String(b.unit || '').trim().slice(0, 30) || 'each', description: String(b.description || '').slice(0, 500),
    details: String(b.details || '').split('\n').map(s => s.trim()).filter(Boolean).slice(0, 12),
    seasons: String(b.seasons || '').split(',').filter(s => SEASONS.includes(s)),
    stock: (b.stock === '' || b.stock == null) ? null : Math.max(0, parseInt(b.stock, 10) || 0),
    visible: b.visible !== 'false', photos, createdAt: p ? p.createdAt : new Date().toISOString()
  };
  if (p) list[list.indexOf(p)] = rec; else list.push(rec);
  write('products', list); res.json(rec);
}
app.get('/api/admin/products', need, (req, res) => res.json(read('products', [])));
app.post('/api/admin/products', need, upload.array('photos', 6), (req, res) => save(req, res, null));
app.put('/api/admin/products/:id', need, upload.array('photos', 6), (req, res) => save(req, res, req.params.id));
app.delete('/api/admin/products/:id', need, (req, res) => {
  const list = read('products', []), p = list.find(x => x.id === req.params.id);
  if (!p) return res.status(404).json({ error: 'Product not found' });
  p.photos.forEach(f => fs.unlink(path.join(UP, f), () => {}));
  write('products', list.filter(x => x !== p)); res.json({ ok: true });
});
app.get('/api/admin/orders', need, (req, res) => res.json(read('orders', []).slice().reverse()));
app.patch('/api/admin/orders/:number', need, (req, res) => {
  const STATUS = ['New', 'Confirmed', 'Packed', 'Delivered', 'Cancelled'];
  const orders = read('orders', []), o = orders.find(x => x.number === req.params.number);
  if (!o || !STATUS.includes((req.body || {}).status)) return res.status(400).json({ error: 'Invalid request' });
  o.status = req.body.status;
  if (o.status === 'Confirmed' && !o.stockTaken) {      /* reduce tracked stock once, when the owner confirms */
    const prods = read('products', []);
    o.items.forEach(it => { const p = prods.find(x => x.id === it.id); if (p && p.stock != null) p.stock = Math.max(0, p.stock - it.qty); });
    o.stockTaken = true; write('products', prods);
  }
  write('orders', orders); res.json(o);
});

app.use('/uploads', express.static(UP, { maxAge: '7d' }));
app.get('/admin', (req, res) => res.sendFile(path.join(__dirname, 'public', 'admin.html')));
app.use(express.static(path.join(__dirname, 'public')));
app.use((err, req, res, next) => res.status(400).json({ error: err.message || 'Something went wrong' }));
app.listen(PORT, () => console.log(`FAM shop running on http://localhost:${PORT}  (owner panel: /admin)`));
