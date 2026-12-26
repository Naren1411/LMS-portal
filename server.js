require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

const app = express();
const PORT = process.env.PORT || 8080;
const JWT_SECRET = process.env.JWT_SECRET || 'siet-lms-dev-secret-change-me';
const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'data', 'siet.db');

const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname)));

const loginAttempts = new Map();
function rateLimit(req, res, next) {
  const ip = req.ip;
  const now = Date.now();
  const rec = loginAttempts.get(ip) || { count: 0, reset: now + 60000 };
  if (now > rec.reset) { rec.count = 0; rec.reset = now + 60000; }
  rec.count++;
  loginAttempts.set(ip, rec);
  if (rec.count > 10) return res.status(429).json({ error: 'too many attempts, try later' });
  next();
}

function adminOnly(req, res, next) {
  const u = db.prepare('SELECT role FROM users WHERE id = ?').get(req.user.id);
  if (!u || (u.role !== 'admin' && u.role !== 'super_admin')) return res.status(403).json({ error: 'admin only' });
  next();
}

function auth(req, res, next) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'unauthorized' });
  try { req.user = jwt.verify(token, JWT_SECRET); next(); }
  catch { return res.status(401).json({ error: 'invalid token' }); }
}

function own(res, uid, ownerId) {
  if (uid !== ownerId) { res.status(403).json({ error: 'forbidden' }); return false; }
  return true;
}

// AUTH
app.post('/api/auth/register', (req, res) => {
  const { regNo, password, name, department, batch, semester, section, email } = req.body || {};
  if (!regNo || !password || !name) return res.status(400).json({ error: 'missing fields' });
  const exists = db.prepare('SELECT id FROM users WHERE reg_no = ?').get(regNo);
  if (exists) return res.status(409).json({ error: 'register number already exists' });
  const hash = bcrypt.hashSync(password, 10);
  const uid = db.prepare(`INSERT INTO users (reg_no,password_hash,name,email,department,batch,semester,section) VALUES (?,?,?,?,?,?,?,?)`)
    .run(regNo, hash, name, email || null, department || 'ECE', batch || null, semester || null, section || null).lastInsertRowid;
  const token = jwt.sign({ id: uid, regNo }, JWT_SECRET, { expiresIn: '7d' });
  res.json({ token, user: { id: uid, regNo, name, department: department || 'ECE' } });
});

app.post('/api/auth/login', rateLimit, (req, res) => {
  const { regNo, password } = req.body || {};
  const user = db.prepare('SELECT * FROM users WHERE reg_no = ?').get(regNo);
  if (!user || !bcrypt.compareSync(password, user.password_hash))
    return res.status(401).json({ error: 'invalid credentials' });
  if (user.is_active === 0) return res.status(403).json({ error: 'account deactivated' });
  const token = jwt.sign({ id: user.id, regNo: user.reg_no }, JWT_SECRET, { expiresIn: '7d' });
  res.json({ token, user: { id: user.id, regNo: user.reg_no, name: user.name, department: user.department, batch: user.batch, semester: user.semester, section: user.section, email: user.email, role: user.role, mustChangePassword: !!user.must_change_password } });
});

// PROFILE
app.get('/api/profile', auth, (req, res) => {
  const user = db.prepare('SELECT id,reg_no,name,email,department,batch,semester,section,phone,dob,gender,address,father_name,mother_name,faculty_advisor,cgpa FROM users WHERE id = ?').get(req.user.id);
  res.json(user);
});
app.put('/api/profile', auth, (req, res) => {
  const b = req.body || {};
  db.prepare(`UPDATE users SET name=?,email=?,department=?,batch=?,semester=?,section=?,phone=?,dob=?,gender=?,address=?,father_name=?,mother_name=?,faculty_advisor=?,cgpa=? WHERE id=?`)
    .run(b.name, b.email, b.department, b.batch, b.semester, b.section, b.phone, b.dob, b.gender, b.address, b.father_name, b.mother_name, b.faculty_advisor, b.cgpa, req.user.id);
  res.json({ ok: true });
});

// PROJECTS
app.get('/api/projects', auth, (req, res) => {
  res.json(db.prepare('SELECT * FROM projects WHERE user_id = ? ORDER BY id DESC').all(req.user.id));
});
app.get('/api/projects/:id', auth, (req, res) => {
  const p = db.prepare('SELECT * FROM projects WHERE id = ?').get(req.params.id);
  if (!p) return res.status(404).json({ error: 'not found' });
  if (!own(res, req.user.id, p.user_id)) return;
  res.json(p);
});
app.post('/api/projects', auth, (req, res) => {
  const b = req.body || {};
  const id = db.prepare(`INSERT INTO projects (user_id,title,description,category,technologies,status,start_date,completion_date,github_url,live_url,docs_url,team_members,milestones,image_url) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(req.user.id, b.title, b.description, b.category, b.technologies, b.status, b.start_date, b.completion_date, b.github_url, b.live_url, b.docs_url, b.team_members, b.milestones, b.image_url).lastInsertRowid;
  res.json({ id });
});
app.put('/api/projects/:id', auth, (req, res) => {
  const p = db.prepare('SELECT user_id FROM projects WHERE id = ?').get(req.params.id);
  if (!p) return res.status(404).json({ error: 'not found' });
  if (!own(res, req.user.id, p.user_id)) return;
  const b = req.body || {};
  db.prepare(`UPDATE projects SET title=?,description=?,category=?,technologies=?,status=?,start_date=?,completion_date=?,github_url=?,live_url=?,docs_url=?,team_members=?,milestones=?,image_url=? WHERE id=?`)
    .run(b.title, b.description, b.category, b.technologies, b.status, b.start_date, b.completion_date, b.github_url, b.live_url, b.docs_url, b.team_members, b.milestones, b.image_url, req.params.id);
  res.json({ ok: true });
});
app.delete('/api/projects/:id', auth, (req, res) => {
  const p = db.prepare('SELECT user_id FROM projects WHERE id = ?').get(req.params.id);
  if (!p) return res.status(404).json({ error: 'not found' });
  if (!own(res, req.user.id, p.user_id)) return;
  db.prepare('DELETE FROM projects WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

// ACHIEVEMENTS
app.get('/api/achievements', auth, (req, res) => res.json(db.prepare('SELECT * FROM achievements WHERE user_id = ? ORDER BY id DESC').all(req.user.id)));
app.post('/api/achievements', auth, (req, res) => {
  const b = req.body || {};
  const id = db.prepare(`INSERT INTO achievements (user_id,competition,rank,score,team,event_date,description,category,proof_url) VALUES (?,?,?,?,?,?,?,?,?)`)
    .run(req.user.id, b.competition, b.rank, b.score, b.team, b.event_date, b.description, b.category, b.proof_url).lastInsertRowid;
  res.json({ id });
});
app.put('/api/achievements/:id', auth, (req, res) => {
  const a = db.prepare('SELECT user_id FROM achievements WHERE id = ?').get(req.params.id);
  if (!a) return res.status(404).json({ error: 'not found' });
  if (!own(res, req.user.id, a.user_id)) return;
  const b = req.body || {};
  db.prepare(`UPDATE achievements SET competition=?,rank=?,score=?,team=?,event_date=?,description=?,category=?,proof_url=? WHERE id=?`)
    .run(b.competition, b.rank, b.score, b.team, b.event_date, b.description, b.category, b.proof_url, req.params.id);
  res.json({ ok: true });
});
app.delete('/api/achievements/:id', auth, (req, res) => {
  const a = db.prepare('SELECT user_id FROM achievements WHERE id = ?').get(req.params.id);
  if (!a) return res.status(404).json({ error: 'not found' });
  if (!own(res, req.user.id, a.user_id)) return;
  db.prepare('DELETE FROM achievements WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

// SKILLS
app.get('/api/skills', auth, (req, res) => res.json(db.prepare('SELECT * FROM skills WHERE user_id = ?').all(req.user.id)));
app.post('/api/skills', auth, (req, res) => {
  const b = req.body || {};
  const id = db.prepare('INSERT INTO skills (user_id,name,category) VALUES (?,?,?)').run(req.user.id, b.name, b.category).lastInsertRowid;
  res.json({ id });
});
app.delete('/api/skills/:id', auth, (req, res) => {
  const s = db.prepare('SELECT user_id FROM skills WHERE id = ?').get(req.params.id);
  if (!s) return res.status(404).json({ error: 'not found' });
  if (!own(res, req.user.id, s.user_id)) return;
  db.prepare('DELETE FROM skills WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

// ACTIVITIES
app.get('/api/activities', auth, (req, res) => res.json(db.prepare('SELECT * FROM activities WHERE user_id = ? ORDER BY id DESC').all(req.user.id)));
app.post('/api/activities', auth, (req, res) => {
  const b = req.body || {};
  const id = db.prepare('INSERT INTO activities (user_id,title,description,date,image_url,docs_url) VALUES (?,?,?,?,?,?)')
    .run(req.user.id, b.title, b.description, b.date, b.image_url, b.docs_url).lastInsertRowid;
  res.json({ id });
});
app.delete('/api/activities/:id', auth, (req, res) => {
  const a = db.prepare('SELECT user_id FROM activities WHERE id = ?').get(req.params.id);
  if (!a) return res.status(404).json({ error: 'not found' });
  if (!own(res, req.user.id, a.user_id)) return;
  db.prepare('DELETE FROM activities WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

// CERTIFICATES
app.get('/api/certificates', auth, (req, res) => res.json(db.prepare('SELECT * FROM certificates WHERE user_id = ? ORDER BY id DESC').all(req.user.id)));
app.post('/api/certificates', auth, (req, res) => {
  const b = req.body || {};
  const id = db.prepare('INSERT INTO certificates (user_id,title,issuer,date,url) VALUES (?,?,?,?,?)')
    .run(req.user.id, b.title, b.issuer, b.date, b.url).lastInsertRowid;
  res.json({ id });
});
app.delete('/api/certificates/:id', auth, (req, res) => {
  const c = db.prepare('SELECT user_id FROM certificates WHERE id = ?').get(req.params.id);
  if (!c) return res.status(404).json({ error: 'not found' });
  if (!own(res, req.user.id, c.user_id)) return;
  db.prepare('DELETE FROM certificates WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

// STUDENT DIRECTORY
app.get('/api/students', auth, (req, res) => {
  const q = (req.query.q || '').trim();
  const dept = (req.query.dept || '').trim();
  let sql = 'SELECT id,reg_no,name,department,batch,semester,section FROM users WHERE 1=1';
  const params = [];
  if (q) { sql += ' AND (name LIKE ? OR reg_no LIKE ?)'; params.push('%'+q+'%', '%'+q+'%'); }
  if (dept) { sql += ' AND department = ?'; params.push(dept); }
  res.json(db.prepare(sql + ' ORDER BY name LIMIT 50').all(...params));
});
app.get('/api/students/:id', auth, (req, res) => {
  const u = db.prepare('SELECT id,reg_no,name,department,batch,semester,section FROM users WHERE id = ?').get(req.params.id);
  if (!u) return res.status(404).json({ error: 'not found' });
  const projects = db.prepare('SELECT * FROM projects WHERE user_id = ?').all(u.id);
  const achievements = db.prepare('SELECT * FROM achievements WHERE user_id = ?').all(u.id);
  const skills = db.prepare('SELECT * FROM skills WHERE user_id = ?').all(u.id);
  res.json({ ...u, projects, achievements, skills });
});

// PASSWORD CHANGE
app.post('/api/auth/change-password', auth, (req, res) => {
  const { newPassword } = req.body || {};
  if (!newPassword || newPassword.length < 8) return res.status(400).json({ error: 'password too short' });
  const hash = bcrypt.hashSync(newPassword, 10);
  db.prepare('UPDATE users SET password_hash=?, must_change_password=0, password_changed_at=datetime("now") WHERE id=?').run(hash, req.user.id);
  res.json({ ok: true });
});

// ADMIN: create student
app.post('/api/admin/students', auth, adminOnly, (req, res) => {
  const b = req.body || {};
  if (!b.regNo || !b.name) return res.status(400).json({ error: 'missing fields' });
  const exists = db.prepare('SELECT id FROM users WHERE reg_no = ?').get(b.regNo);
  if (exists) return res.status(409).json({ error: 'register number exists' });
  const tempPw = b.password || Math.random().toString(36).slice(-10) + 'A1!';
  const hash = bcrypt.hashSync(tempPw, 10);
  const uid = db.prepare(`INSERT INTO users (reg_no,password_hash,name,email,department,batch,semester,section,role,must_change_password,is_active) VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
    .run(b.regNo, hash, b.name, b.email || null, b.department || 'ECE', b.batch || null, b.semester || null, b.section || null, 'student', 1, 1).lastInsertRowid;
  res.json({ id: uid, regNo: b.regNo, tempPassword: tempPw });
});

// ADMIN: list students
app.get('/api/admin/students', auth, adminOnly, (req, res) => {
  res.json(db.prepare("SELECT id,reg_no,name,department,batch,semester,section,is_active,role,must_change_password FROM users WHERE role='student' ORDER BY id DESC").all());
});

// ADMIN: toggle active
app.post('/api/admin/students/:id/toggle', auth, adminOnly, (req, res) => {
  db.prepare('UPDATE users SET is_active = CASE WHEN is_active=1 THEN 0 ELSE 1 END WHERE id=?').run(req.params.id);
  res.json({ ok: true });
});

// ADMIN: reset password
app.post('/api/admin/students/:id/reset-password', auth, adminOnly, (req, res) => {
  const tempPw = Math.random().toString(36).slice(-10) + 'A1!';
  const hash = bcrypt.hashSync(tempPw, 10);
  db.prepare('UPDATE users SET password_hash=?, must_change_password=1 WHERE id=?').run(hash, req.params.id);
  res.json({ tempPassword: tempPw });
});

app.get('/api/health', (_req, res) => res.json({ status: 'ok', service: 'siet-lms' }));
app.get('*', (_req, res) => res.sendFile(path.join(__dirname, 'index.html')));

// ADMIN: update any student's profile
app.put('/api/admin/students/:id/profile', auth, adminOnly, (req, res) => {
  const b = req.body || {};
  db.prepare(`UPDATE users SET name=?,email=?,department=?,batch=?,semester=?,section=?,phone=?,dob=?,gender=?,address=?,father_name=?,mother_name=?,faculty_advisor=?,cgpa=? WHERE id=?`)
    .run(b.name, b.email, b.department, b.batch, b.semester, b.section, b.phone, b.dob, b.gender, b.address, b.father_name, b.mother_name, b.faculty_advisor, b.cgpa, req.params.id);
  res.json({ ok: true });
});

app.listen(PORT, '0.0.0.0', () => console.log(`SIET LMS running on http://0.0.0.0:${PORT}`));
