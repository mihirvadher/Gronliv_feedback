require('dotenv').config();
const express = require('express');
const session = require('express-session');
const path = require('path');
const fs = require('fs');
const QRCode = require('qrcode');
const PDFDocument = require('pdfkit');

const app = express();

const PORT = process.env.PORT || 3000;
const SITE_URL = process.env.SITE_URL || `http://localhost:${PORT}`;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'change-me';
const SESSION_SECRET = process.env.SESSION_SECRET || 'change-this-secret';

const DATA_FILE = path.join(__dirname, 'feedbacks.jsonl');
if (!fs.existsSync(DATA_FILE)) fs.writeFileSync(DATA_FILE, '');

app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Session
app.use(session({
  secret: SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: { maxAge: 24 * 60 * 60 * 1000 }
}));

// Auth helpers
function isAuthenticated(req) { return req.session?.authenticated; }
function authMiddleware(req, res, next) { if (isAuthenticated(req)) return next(); res.redirect('/login'); }

// Submit feedback
app.post("/submit", (req, res) => {
  const { shake_type, taste_rating, sweetness, flavor_balance, aftertaste, consistency, freshness, packaging, quantity, price, recommend } = req.body;
  if (!shake_type || !taste_rating || !sweetness || !flavor_balance || !aftertaste || !consistency || !freshness || !packaging || !quantity || !price || !recommend) {
    return res.status(400).send("Missing fields");
  }
  const newFeedback = { shake_type, taste_rating, sweetness, flavor_balance, aftertaste, consistency, freshness, packaging, quantity, price, recommend, date: new Date().toISOString() };
  fs.appendFileSync(DATA_FILE, JSON.stringify(newFeedback) + "\n");
  res.status(200).send("Saved");
});

// Admin auth
app.get('/login', (req, res) => res.sendFile(path.join(__dirname, 'views', 'login.html')));
app.post('/login', (req, res) => {
  const { password } = req.body;
  if (password === ADMIN_PASSWORD) { req.session.authenticated = true; return res.redirect('/admin'); }
  res.send('<p>Incorrect password. <a href="/login">Try again</a></p>');
});
app.get('/logout', (req, res) => req.session.destroy(() => res.redirect('/login')));

// Admin page
app.get('/admin', authMiddleware, (req, res) => res.sendFile(path.join(__dirname, 'views', 'admin.html')));

// QR code
app.get('/api/qrcode', authMiddleware, async (req, res) => {
  try {
    const url = `${SITE_URL}/`;
    const dataUrl = await QRCode.toDataURL(url);
    res.json({ dataUrl, url });
  } catch (err) { console.error(err); res.status(500).json({ error: 'QR generation failed' }); }
});

// Feedbacks with pagination & optional shake_type filter
app.get('/api/feedbacks', authMiddleware, (req, res) => {
  const page = Math.max(1, parseInt(req.query.page) || 1);
  const limit = Math.min(parseInt(req.query.limit) || 10, 100);
  const shakeType = req.query.shake_type;

  if (!fs.existsSync(DATA_FILE)) return res.json({ total: 0, page, limit, data: [] });

  let lines = fs.readFileSync(DATA_FILE, 'utf8').trim().split('\n').filter(Boolean);
  let objs = lines.map(l => JSON.parse(l));

  if (shakeType) objs = objs.filter(f => f.shake_type === shakeType);

  objs = objs.reverse(); // newest first
  const total = objs.length;
  const start = (page - 1) * limit;
  const data = objs.slice(start, start + limit);

  res.json({ total, page, limit, totalPages: Math.ceil(total / limit), data });
});

// CSV export
app.get('/export.csv', authMiddleware, (req, res) => {
  const shakeType = req.query.shake_type;

  if (!fs.existsSync(DATA_FILE)) return res.status(404).send('No feedbacks yet.');
  let lines = fs.readFileSync(DATA_FILE, 'utf8').trim().split('\n').filter(Boolean);
  let objs = lines.map(l => JSON.parse(l));
  if (shakeType) objs = objs.filter(f => f.shake_type === shakeType);

  res.setHeader('Content-disposition', 'attachment; filename=feedbacks.csv');
  res.setHeader('Content-Type', 'text/csv');
  res.write('date,shake_type,taste_rating,sweetness,flavor_balance,aftertaste,consistency,freshness,packaging,quantity,price,recommend\n');
  for (const o of objs) {
    const row = [
      `"${o.date}"`,
      `"${(o.shake_type || '').replace(/"/g, '""')}"`,
      `"${(o.taste_rating || '').replace(/"/g, '""')}"`,
      `"${(o.sweetness || '').replace(/"/g, '""')}"`,
      `"${(o.flavor_balance || '').replace(/"/g, '""')}"`,
      `"${(o.aftertaste || '').replace(/"/g, '""')}"`,
      `"${(o.consistency || '').replace(/"/g, '""')}"`,
      `"${(o.freshness || '').replace(/"/g, '""')}"`,
      `"${(o.packaging || '').replace(/"/g, '""')}"`,
      `"${(o.quantity || '').replace(/"/g, '""')}"`,
      `"${(o.price || '').replace(/"/g, '""')}"`,
      `"${(o.recommend || '').replace(/"/g, '""')}"`
    ];
    res.write(row.join(',') + '\n');
  }
  res.end();
});

// PDF export
app.get('/export.pdf', authMiddleware, (req, res) => {
  const shakeType = req.query.shake_type;

  if (!fs.existsSync(DATA_FILE)) return res.status(404).send('No feedbacks yet.');
  let lines = fs.readFileSync(DATA_FILE, 'utf8').trim().split('\n').filter(Boolean);
  let objs = lines.map(l => JSON.parse(l));
  if (shakeType) objs = objs.filter(f => f.shake_type === shakeType);

  res.setHeader('Content-disposition', 'attachment; filename=feedbacks.pdf');
  res.setHeader('Content-Type', 'application/pdf');

  const doc = new PDFDocument({ margin: 20, size: 'A4' });
  doc.pipe(res);
  doc.fontSize(18).text('Feedbacks Report', { align: 'center' });
  doc.moveDown();

  for (const f of objs) {
    doc.fontSize(10).text(
      `Date: ${f.date}\nShake: ${f.shake_type}\nTaste: ${f.taste_rating}\nSweetness: ${f.sweetness}\nFlavor Balance: ${f.flavor_balance}\nAftertaste: ${f.aftertaste}\nConsistency: ${f.consistency}\nFreshness: ${f.freshness}\nPackaging: ${f.packaging}\nQuantity: ${f.quantity}\nPrice: ${f.price}\nRecommend: ${f.recommend}`
    );
    doc.moveDown();
  }

  doc.end();
});

app.listen(PORT, () => console.log(`Server running at ${SITE_URL}`));
