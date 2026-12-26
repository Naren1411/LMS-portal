require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'siet-lms-dev-secret-change-me';
const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'data', 'siet.db');

const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname)));

function auth(req, res, next) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'unauthorized' });
  try { req.user = jwt.verify(token, JWT_SECRET); next(); }
  catch { return res.status(401).json({ error: 'invalid token' }); }
}

app.post('/api/auth/login', (req, res) => {
  const { regNo, password } = req.body || {};
  const user = db.prepare('SELECT * FROM users WHERE reg_no = ?').get(regNo);
  if (!user || !bcrypt.compareSync(password, user.password_hash))
    return res.status(401).json({ error: 'invalid credentials' });
  const token = jwt.sign({ id: user.id, regNo: user.reg_no }, JWT_SECRET, { expiresIn: '7d' });
  res.json({ token, user: { id: user.id, regNo: user.reg_no, name: user.name, branch: user.branch, section: user.section, semester: user.semester, email: user.email } });
});

app.get('/api/profile', auth, (req, res) => {
  const user = db.prepare('SELECT id,reg_no,name,branch,section,semester,email FROM users WHERE id = ?').get(req.user.id);
  res.json(user);
});

app.get('/api/assignments', auth, (req, res) => {
  res.json(db.prepare('SELECT * FROM assignments ORDER BY id').all());
});

app.post('/api/assignments/:id/submit', auth, (req, res) => {
  const r = db.prepare("UPDATE assignments SET status='submitted' WHERE id = ?").run(req.params.id);
  if (r.changes === 0) return res.status(404).json({ error: 'not found' });
  res.json({ ok: true });
});

app.get('/api/fees', auth, (req, res) => {
  res.json(db.prepare('SELECT * FROM fees ORDER BY id').all());
});

app.post('/api/fees/:id/pay', auth, (req, res) => {
  const r = db.prepare("UPDATE fees SET status='paid' WHERE id = ?").run(req.params.id);
  if (r.changes === 0) return res.status(404).json({ error: 'not found' });
  res.json({ ok: true });
});

app.get('/api/health', (_req, res) => res.json({ status: 'ok', service: 'siet-lms' }));

app.get('*', (_req, res) => res.sendFile(path.join(__dirname, 'index.html')));

app.listen(PORT, '0.0.0.0', () => console.log(`SIET LMS running on http://0.0.0.0:${PORT}`));
