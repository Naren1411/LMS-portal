require('dotenv').config();
const express = require('express');
const cookieParser = require('cookie-parser');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const crypto = require('crypto');

if (!process.env.JWT_SECRET) {
  console.error('FATAL: JWT_SECRET environment variable is required. Refusing to start.');
  process.exit(1);
}

const app = express();
// Deployed behind Render/Fly's load balancer, so req.ip would otherwise be
// the proxy's address for every request — breaking per-IP login lockout
// and rate limiting (all clients would share one bucket). Trust exactly
// one hop of proxy.
app.set('trust proxy', 1);
const PORT = process.env.PORT || 8080;
const JWT_SECRET = process.env.JWT_SECRET;
const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'data', 'siet.db');
const COOKIE_SECURE = process.env.NODE_ENV === 'production' || process.env.COOKIE_SECURE === 'true';
const SESSION_MAX_AGE = 7 * 24 * 60 * 60 * 1000; // 7 days

// ---------- Certificate file uploads ----------
const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(__dirname, 'data', 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const ALLOWED_MAGIC = {
  'application/pdf': Buffer.from('%PDF'),
  'image/png': Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  'image/jpeg': Buffer.from([0xff, 0xd8, 0xff]),
};
const MAX_FILE_SIZE = 2 * 1024 * 1024; // 2MB

function mimeFromBuffer(buf) {
  for (const [mime, magic] of Object.entries(ALLOWED_MAGIC)) {
    if (buf.length >= magic.length && buf.subarray(0, magic.length).equals(magic)) return mime;
  }
  return null;
}

const uploadMem = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE },
});

// ---------- Audit logging ----------
function auditLog(actorId, action, targetType, targetId, details) {
  db.prepare('INSERT INTO audit_log (actor_id, action, target_type, target_id, details) VALUES (?,?,?,?,?)')
    .run(actorId, action, targetType, targetId, details || null);
}

const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');

// ---------- Security headers ----------
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      fontSrc: ["'self'", 'https://fonts.gstatic.com'],
      scriptSrc: ["'self'", "'unsafe-inline'", 'https://cdnjs.cloudflare.com'],
      imgSrc: ["'self'", 'data:', 'https:'],
      connectSrc: ["'self'"],
      baseUri: ["'self'"],
      formAction: ["'self'"],
    },
  },
  crossOriginEmbedderPolicy: false,
}));
app.use(cookieParser());
app.use(express.json({ limit: '2mb' }));

// ---------- Static assets ----------
app.use('/css', express.static(path.join(__dirname, 'css')));
app.use('/js', express.static(path.join(__dirname, 'js')));
app.use('/uploads', express.static(UPLOAD_DIR));
app.get(['/', '/index.html'], (_req, res) => res.sendFile(path.join(__dirname, 'index.html')));

// ---------- Login lockout (in-memory: IP + reg_no) ----------
const MAX_ATTEMPTS = 5;
const LOCKOUT_MS = 15 * 60 * 1000; // 15 minutes
const attempts = new Map(); // key: `${ip}:${regNo}` => { count, lockoutUntil }

function getAttemptKey(req, regNo) {
  return `${req.ip}:${regNo}`;
}

function checkLockout(req, regNo) {
  const key = getAttemptKey(req, regNo);
  const rec = attempts.get(key);
  if (rec && rec.lockoutUntil && Date.now() < rec.lockoutUntil) {
    return { locked: true, remaining: Math.ceil((rec.lockoutUntil - Date.now()) / 1000) };
  }
  return { locked: false };
}

function recordFailure(req, regNo) {
  const key = getAttemptKey(req, regNo);
  const rec = attempts.get(key) || { count: 0, lockoutUntil: 0 };
  rec.count++;
  if (rec.count >= MAX_ATTEMPTS) {
    rec.lockoutUntil = Date.now() + LOCKOUT_MS;
    rec.count = 0;
  }
  attempts.set(key, rec);
}

function clearAttempts(req, regNo) {
  attempts.delete(getAttemptKey(req, regNo));
}

// ---------- CSRF ----------
function generateCsrfToken() {
  return require('crypto').randomBytes(32).toString('hex');
}

function requireCsrf(req, res, next) {
  const token = req.headers['x-csrf-token'] || req.body._csrf;
  const cookieToken = req.cookies.csrf_token;
  if (!cookieToken || !token || token !== cookieToken) {
    return res.status(403).json({ error: 'CSRF token missing or invalid' });
  }
  next();
}

// ---------- Auth helpers ----------
function setSessionCookie(res, token) {
  res.cookie('session', token, {
    httpOnly: true,
    secure: COOKIE_SECURE,
    sameSite: 'strict',
    maxAge: SESSION_MAX_AGE,
    path: '/',
  });
}

function clearSessionCookie(res) {
  res.clearCookie('session', { path: '/', httpOnly: true, secure: COOKIE_SECURE, sameSite: 'strict' });
  res.clearCookie('csrf_token', { path: '/', secure: COOKIE_SECURE, sameSite: 'strict' });
}

function getUserFromToken(req) {
  const token = req.cookies.session;
  if (!token) return null;
  try {
    return jwt.verify(token, JWT_SECRET);
  } catch {
    return null;
  }
}

// Re-checks the account against the DB on every request, so a deactivated
// or deleted account stops working immediately instead of staying valid
// for the life of its JWT (up to 7 days).
function getLiveUser(req) {
  const claims = getUserFromToken(req);
  if (!claims) return null;
  const row = db.prepare('SELECT id, reg_no, role, is_active, must_change_password FROM users WHERE id = ?').get(claims.id);
  if (!row || row.is_active === 0) return null;
  return { id: row.id, regNo: row.reg_no, role: row.role, mustChangePassword: !!row.must_change_password };
}

function auth(req, res, next) {
  const user = getLiveUser(req);
  if (!user) return res.status(401).json({ error: 'unauthorized' });
  req.user = user;
  if (user.mustChangePassword) {
    const allowed = ['/api/auth/change-password', '/api/auth/logout', '/api/auth/me'];
    if (!allowed.includes(req.path)) {
      return res.status(403).json({ error: 'password change required' });
    }
  }
  next();
}

function authOnly(req, res, next) {
  const user = getLiveUser(req);
  if (!user) return res.status(401).json({ error: 'unauthorized' });
  req.user = user;
  next();
}

function requireRole(roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'forbidden' });
    }
    next();
  };
}

function requirePasswordChanged(req, res, next) {
  if (req.user.mustChangePassword) {
    const allowed = ['/api/auth/change-password', '/api/auth/logout', '/api/auth/me'];
    if (!allowed.includes(req.path)) {
      return res.status(403).json({ error: 'password change required' });
    }
  }
  next();
}

function ownOrAdmin(res, req, ownerId) {
  if (req.user.id === ownerId || req.user.role === 'admin') return true;
  res.status(403).json({ error: 'forbidden' });
  return false;
}

// ---------- CSRF token endpoint ----------
app.get('/api/csrf-token', (_req, res) => {
  const token = generateCsrfToken();
  res.cookie('csrf_token', token, {
    httpOnly: false,
    secure: COOKIE_SECURE,
    sameSite: 'strict',
    maxAge: SESSION_MAX_AGE,
    path: '/',
  });
  res.json({ csrf_token: token });
});

// ---------- AUTH ----------
app.post('/api/auth/login', rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: { error: 'too many requests, try later' },
}), (req, res) => {
  const { regNo, password } = req.body || {};
  if (!regNo || !password) return res.status(400).json({ error: 'missing fields' });

  const lock = checkLockout(req, regNo);
  if (lock.locked) {
    return res.status(429).json({ error: 'account temporarily locked', retry_after: lock.remaining });
  }

  const user = db.prepare('SELECT * FROM users WHERE reg_no = ?').get(regNo);
  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    recordFailure(req, regNo);
    return res.status(401).json({ error: 'invalid credentials' });
  }
  if (user.is_active === 0) return res.status(403).json({ error: 'account deactivated' });

  clearAttempts(req, regNo);

  const token = jwt.sign(
    { id: user.id, regNo: user.reg_no, role: user.role, mustChangePassword: !!user.must_change_password },
    JWT_SECRET,
    { expiresIn: '7d' }
  );
  const csrfToken = generateCsrfToken();

  setSessionCookie(res, token);
  res.cookie('csrf_token', csrfToken, {
    httpOnly: false,
    secure: COOKIE_SECURE,
    sameSite: 'strict',
    maxAge: SESSION_MAX_AGE,
    path: '/',
  });

  res.json({
    user: {
      id: user.id,
      regNo: user.reg_no,
      name: user.name,
      department: user.department,
      batch: user.batch,
      semester: user.semester,
      section: user.section,
      email: user.email,
      role: user.role,
      mustChangePassword: !!user.must_change_password,
    },
  });
});

app.post('/api/auth/logout', authOnly, (_req, res) => {
  clearSessionCookie(res);
  res.json({ ok: true });
});

app.get('/api/auth/me', authOnly, (req, res) => {
  const user = db.prepare('SELECT id,reg_no,name,email,department,batch,semester,section,role,must_change_password,is_active FROM users WHERE id = ?').get(req.user.id);
  if (!user) return res.status(404).json({ error: 'not found' });
  res.json({
    id: user.id,
    regNo: user.reg_no,
    name: user.name,
    email: user.email,
    department: user.department,
    batch: user.batch,
    semester: user.semester,
    section: user.section,
    role: user.role,
    mustChangePassword: !!user.must_change_password,
    is_active: user.is_active,
  });
});

// No public registration
app.post('/api/auth/register', (_req, res) => {
  res.status(403).json({ error: 'registration disabled' });
});

// ---------- PROFILE ----------
app.get('/api/profile', auth, (req, res) => {
  const user = db.prepare('SELECT id,reg_no,name,email,department,batch,semester,section,phone,dob,gender,address,father_name,mother_name,faculty_advisor,cgpa FROM users WHERE id = ?').get(req.user.id);
  if (!user) return res.status(404).json({ error: 'not found' });
  res.json(user);
});

// Students may only edit their own personal/contact details. Academic
// fields (department, batch, semester, section, advisor, CGPA) are
// admin-managed — see PUT /api/admin/students/:id/profile — so they are
// deliberately left out of this handler even if a caller submits them.
app.put('/api/profile', auth, requireCsrf, (req, res) => {
  const b = req.body || {};
  db.prepare(`UPDATE users SET name=?,email=?,phone=?,dob=?,gender=?,address=?,father_name=?,mother_name=? WHERE id=?`)
    .run(b.name, b.email, b.phone, b.dob, b.gender, b.address, b.father_name, b.mother_name, req.user.id);
  res.json({ ok: true });
});

// ---------- PASSWORD CHANGE ----------
app.post('/api/auth/change-password', auth, requireCsrf, (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  if (!newPassword || newPassword.length < 8) return res.status(400).json({ error: 'password too short' });

  const user = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user.id);
  if (!user || !bcrypt.compareSync(currentPassword, user.password_hash)) {
    return res.status(401).json({ error: 'current password incorrect' });
  }

  const hash = bcrypt.hashSync(newPassword, 10);
  db.prepare('UPDATE users SET password_hash=?, must_change_password=0, password_changed_at=datetime(\'now\') WHERE id=?')
    .run(hash, req.user.id);
  res.json({ ok: true });
});

// ---------- PROJECTS (owner or admin) ----------
app.get('/api/projects', auth, (req, res) => {
  if (req.user.role === 'admin') {
    res.json(db.prepare('SELECT * FROM projects ORDER BY id DESC').all());
  } else {
    res.json(db.prepare('SELECT * FROM projects WHERE user_id = ? ORDER BY id DESC').all(req.user.id));
  }
});

app.get('/api/projects/:id', auth, (req, res) => {
  const p = db.prepare('SELECT * FROM projects WHERE id = ?').get(req.params.id);
  if (!p) return res.status(404).json({ error: 'not found' });
  if (!ownOrAdmin(res, req, p.user_id)) return;
  res.json(p);
});

app.post('/api/projects', auth, requireCsrf, (req, res) => {
  const b = req.body || {};
  const id = db.prepare(`INSERT INTO projects (user_id,title,description,category,technologies,status,start_date,completion_date,github_url,live_url,docs_url,team_members,milestones,image_url) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(req.user.id, b.title, b.description, b.category, b.technologies, b.status, b.start_date, b.completion_date, b.github_url, b.live_url, b.docs_url, b.team_members, b.milestones, b.image_url).lastInsertRowid;
  res.json({ id });
});

app.put('/api/projects/:id', auth, requireCsrf, (req, res) => {
  const p = db.prepare('SELECT user_id FROM projects WHERE id = ?').get(req.params.id);
  if (!p) return res.status(404).json({ error: 'not found' });
  if (!ownOrAdmin(res, req, p.user_id)) return;
  const b = req.body || {};
  db.prepare(`UPDATE projects SET title=?,description=?,category=?,technologies=?,status=?,start_date=?,completion_date=?,github_url=?,live_url=?,docs_url=?,team_members=?,milestones=?,image_url=? WHERE id=?`)
    .run(b.title, b.description, b.category, b.technologies, b.status, b.start_date, b.completion_date, b.github_url, b.live_url, b.docs_url, b.team_members, b.milestones, b.image_url, req.params.id);
  res.json({ ok: true });
});

app.delete('/api/projects/:id', auth, requireCsrf, (req, res) => {
  const p = db.prepare('SELECT user_id FROM projects WHERE id = ?').get(req.params.id);
  if (!p) return res.status(404).json({ error: 'not found' });
  if (!ownOrAdmin(res, req, p.user_id)) return;
  db.prepare('DELETE FROM projects WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

// ---------- ACHIEVEMENTS ----------
app.get('/api/achievements', auth, (req, res) => {
  if (req.user.role === 'admin') {
    res.json(db.prepare('SELECT * FROM achievements ORDER BY id DESC').all());
  } else {
    res.json(db.prepare('SELECT * FROM achievements WHERE user_id = ? ORDER BY id DESC').all(req.user.id));
  }
});

app.get('/api/achievements/:id', auth, (req, res) => {
  const a = db.prepare('SELECT * FROM achievements WHERE id = ?').get(req.params.id);
  if (!a) return res.status(404).json({ error: 'not found' });
  if (!ownOrAdmin(res, req, a.user_id)) return;
  res.json(a);
});

app.post('/api/achievements', auth, requireCsrf, (req, res) => {
  const b = req.body || {};
  const id = db.prepare(`INSERT INTO achievements (user_id,competition,rank,score,team,event_date,description,category,proof_url) VALUES (?,?,?,?,?,?,?,?,?)`)
    .run(req.user.id, b.competition, b.rank, b.score, b.team, b.event_date, b.description, b.category, b.proof_url).lastInsertRowid;
  res.json({ id });
});

app.put('/api/achievements/:id', auth, requireCsrf, (req, res) => {
  const a = db.prepare('SELECT user_id FROM achievements WHERE id = ?').get(req.params.id);
  if (!a) return res.status(404).json({ error: 'not found' });
  if (!ownOrAdmin(res, req, a.user_id)) return;
  const b = req.body || {};
  db.prepare(`UPDATE achievements SET competition=?,rank=?,score=?,team=?,event_date=?,description=?,category=?,proof_url=? WHERE id=?`)
    .run(b.competition, b.rank, b.score, b.team, b.event_date, b.description, b.category, b.proof_url, req.params.id);
  res.json({ ok: true });
});

app.delete('/api/achievements/:id', auth, requireCsrf, (req, res) => {
  const a = db.prepare('SELECT user_id FROM achievements WHERE id = ?').get(req.params.id);
  if (!a) return res.status(404).json({ error: 'not found' });
  if (!ownOrAdmin(res, req, a.user_id)) return;
  db.prepare('DELETE FROM achievements WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

// ---------- SKILLS ----------
app.get('/api/skills', auth, (req, res) => {
  if (req.user.role === 'admin') {
    res.json(db.prepare('SELECT * FROM skills').all());
  } else {
    res.json(db.prepare('SELECT * FROM skills WHERE user_id = ?').all(req.user.id));
  }
});

app.get('/api/skills/:id', auth, (req, res) => {
  const s = db.prepare('SELECT * FROM skills WHERE id = ?').get(req.params.id);
  if (!s) return res.status(404).json({ error: 'not found' });
  if (!ownOrAdmin(res, req, s.user_id)) return;
  res.json(s);
});

app.post('/api/skills', auth, requireCsrf, (req, res) => {
  const b = req.body || {};
  const id = db.prepare('INSERT INTO skills (user_id,name,category) VALUES (?,?,?)').run(req.user.id, b.name, b.category).lastInsertRowid;
  res.json({ id });
});

app.delete('/api/skills/:id', auth, requireCsrf, (req, res) => {
  const s = db.prepare('SELECT user_id FROM skills WHERE id = ?').get(req.params.id);
  if (!s) return res.status(404).json({ error: 'not found' });
  if (!ownOrAdmin(res, req, s.user_id)) return;
  db.prepare('DELETE FROM skills WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

// ---------- ACTIVITIES ----------
app.get('/api/activities', auth, (req, res) => {
  if (req.user.role === 'admin') {
    res.json(db.prepare('SELECT * FROM activities ORDER BY id DESC').all());
  } else {
    res.json(db.prepare('SELECT * FROM activities WHERE user_id = ? ORDER BY id DESC').all(req.user.id));
  }
});

app.get('/api/activities/:id', auth, (req, res) => {
  const a = db.prepare('SELECT * FROM activities WHERE id = ?').get(req.params.id);
  if (!a) return res.status(404).json({ error: 'not found' });
  if (!ownOrAdmin(res, req, a.user_id)) return;
  res.json(a);
});

app.post('/api/activities', auth, requireCsrf, (req, res) => {
  const b = req.body || {};
  const id = db.prepare('INSERT INTO activities (user_id,title,description,date,image_url,docs_url) VALUES (?,?,?,?,?,?)')
    .run(req.user.id, b.title, b.description, b.date, b.image_url, b.docs_url).lastInsertRowid;
  res.json({ id });
});

app.delete('/api/activities/:id', auth, requireCsrf, (req, res) => {
  const a = db.prepare('SELECT user_id FROM activities WHERE id = ?').get(req.params.id);
  if (!a) return res.status(404).json({ error: 'not found' });
  if (!ownOrAdmin(res, req, a.user_id)) return;
  db.prepare('DELETE FROM activities WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

// ---------- CERTIFICATES ----------
app.get('/api/certificates', auth, (req, res) => {
  if (req.user.role === 'admin') {
    res.json(db.prepare('SELECT * FROM certificates ORDER BY id DESC').all());
  } else {
    res.json(db.prepare('SELECT * FROM certificates WHERE user_id = ? ORDER BY id DESC').all(req.user.id));
  }
});

app.get('/api/certificates/:id', auth, (req, res) => {
  const c = db.prepare('SELECT * FROM certificates WHERE id = ?').get(req.params.id);
  if (!c) return res.status(404).json({ error: 'not found' });
  if (!ownOrAdmin(res, req, c.user_id)) return;
  res.json(c);
});

app.post('/api/certificates', auth, requireCsrf, (req, res) => {
  const b = req.body || {};
  if (!b.title) return res.status(400).json({ error: 'title required' });
  const id = db.prepare('INSERT INTO certificates (user_id,title,issuer,date,url,status) VALUES (?,?,?,?,?,?)')
    .run(req.user.id, b.title, b.issuer || null, b.date || null, b.url || null, 'Pending').lastInsertRowid;
  auditLog(req.user.id, 'certificate_create', 'certificate', id, `title=${b.title}`);
  res.json({ id });
});

app.post('/api/certificates/upload', auth, requireCsrf, uploadMem.single('file'), (req, res) => {
  const file = req.file;
  if (!file) return res.status(400).json({ error: 'no file uploaded' });
  const mime = mimeFromBuffer(file.buffer);
  if (!mime) return res.status(400).json({ error: 'invalid file type (PDF, JPG, PNG only)' });
  const ext = mime === 'application/pdf' ? '.pdf' : mime === 'image/png' ? '.png' : '.jpg';
  const filename = Date.now() + '-' + crypto.randomBytes(16).toString('hex') + ext;
  fs.writeFileSync(path.join(UPLOAD_DIR, filename), file.buffer);
  const { title, issuer, date } = req.body || {};
  if (!title) return res.status(400).json({ error: 'title required' });
  const url = '/uploads/' + filename;
  const id = db.prepare('INSERT INTO certificates (user_id,title,issuer,date,url,status) VALUES (?,?,?,?,?,?)')
    .run(req.user.id, title, issuer || null, date || null, url, 'Pending').lastInsertRowid;
  auditLog(req.user.id, 'certificate_upload', 'certificate', id, `title=${title} file=${filename}`);
  res.json({ id, url, status: 'Pending' });
});

app.patch('/api/certificates/:id/status', auth, adminOnly, requireCsrf, (req, res) => {
  const c = db.prepare('SELECT user_id FROM certificates WHERE id = ?').get(req.params.id);
  if (!c) return res.status(404).json({ error: 'not found' });
  const { status } = req.body || {};
  if (!['Verified', 'Rejected'].includes(status)) return res.status(400).json({ error: 'invalid status' });
  db.prepare('UPDATE certificates SET status=? WHERE id=?').run(status, req.params.id);
  auditLog(req.user.id, 'certificate_status', 'certificate', req.params.id, `status=${status}`);
  res.json({ ok: true, status });
});

app.delete('/api/certificates/:id', auth, requireCsrf, (req, res) => {
  const c = db.prepare('SELECT user_id FROM certificates WHERE id = ?').get(req.params.id);
  if (!c) return res.status(404).json({ error: 'not found' });
  if (!ownOrAdmin(res, req, c.user_id)) return;
  db.prepare('DELETE FROM certificates WHERE id = ?').run(req.params.id);
  auditLog(req.user.id, 'certificate_delete', 'certificate', req.params.id, null);
  res.json({ ok: true });
});

// ---------- CHANGE REQUESTS ----------
app.post('/api/change-requests', auth, requireCsrf, (req, res) => {
  const { text } = req.body || {};
  if (!text || !text.trim()) return res.status(400).json({ error: 'text required' });
  const id = db.prepare('INSERT INTO change_requests (user_id, text) VALUES (?, ?)').run(req.user.id, text.trim()).lastInsertRowid;
  auditLog(req.user.id, 'change_request_create', 'change_request', id, text.trim().slice(0, 500));
  res.json({ id, status: 'pending' });
});

app.get('/api/change-requests', auth, (req, res) => {
  if (req.user.role === 'admin') {
    res.json(db.prepare('SELECT cr.id, cr.user_id, cr.text, cr.status, cr.created_at, cr.resolved_at, cr.resolved_by, u.name, u.reg_no FROM change_requests cr JOIN users u ON cr.user_id = u.id ORDER BY cr.created_at DESC').all());
  } else {
    res.json(db.prepare('SELECT * FROM change_requests WHERE user_id = ? ORDER BY created_at DESC').all(req.user.id));
  }
});

app.patch('/api/change-requests/:id/resolve', auth, adminOnly, requireCsrf, (req, res) => {
  const cr = db.prepare('SELECT * FROM change_requests WHERE id = ?').get(req.params.id);
  if (!cr) return res.status(404).json({ error: 'not found' });
  if (cr.status !== 'pending') return res.status(400).json({ error: 'already resolved' });
  const { status, note } = req.body || {};
  if (!['approved', 'rejected'].includes(status)) return res.status(400).json({ error: 'invalid status' });
  db.prepare('UPDATE change_requests SET status=?, resolved_at=datetime(\'now\'), resolved_by=? WHERE id=?').run(status, req.user.id, req.params.id);
  auditLog(req.user.id, 'change_request_resolve', 'change_request', req.params.id, `status=${status} note=${note || ''}`);
  res.json({ ok: true, status });
});

// ---------- STUDENT DIRECTORY ----------
app.get('/api/students', auth, (req, res) => {
  const q = (req.query.q || '').trim();
  const dept = (req.query.dept || '').trim();
  let sql = 'SELECT id,reg_no,name,department,batch,semester,section FROM users WHERE role=\'student\' AND is_active=1';
  const params = [];
  if (q) { sql += ' AND (name LIKE ? OR reg_no LIKE ?)'; params.push('%'+q+'%', '%'+q+'%'); }
  if (dept) { sql += ' AND department = ?'; params.push(dept); }
  res.json(db.prepare(sql + ' ORDER BY name LIMIT 50').all(...params));
});

app.get('/api/students/:id', auth, (req, res) => {
  const u = db.prepare('SELECT id,reg_no,name,department,batch,semester,section FROM users WHERE id = ? AND role=\'student\'').get(req.params.id);
  if (!u) return res.status(404).json({ error: 'not found' });
  const projects = db.prepare('SELECT * FROM projects WHERE user_id = ?').all(u.id);
  const achievements = db.prepare('SELECT * FROM achievements WHERE user_id = ?').all(u.id);
  const skills = db.prepare('SELECT * FROM skills WHERE user_id = ?').all(u.id);
  res.json({ ...u, projects, achievements, skills });
});

// ---------- ADMIN ----------
function adminOnly(req, res, next) {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'admin only' });
  next();
}

app.post('/api/admin/students', auth, adminOnly, requireCsrf, (req, res) => {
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

app.get('/api/admin/students', auth, adminOnly, (req, res) => {
  res.json(db.prepare("SELECT id,reg_no,name,department,batch,semester,section,is_active,role,must_change_password FROM users WHERE role='student' ORDER BY id DESC").all());
});

app.post('/api/admin/students/:id/toggle', auth, adminOnly, requireCsrf, (req, res) => {
  const target = db.prepare('SELECT role FROM users WHERE id = ?').get(req.params.id);
  if (!target) return res.status(404).json({ error: 'not found' });
  if (target.role === 'admin') return res.status(403).json({ error: 'cannot deactivate an admin account' });
  db.prepare('UPDATE users SET is_active = CASE WHEN is_active=1 THEN 0 ELSE 1 END WHERE id=?').run(req.params.id);
  res.json({ ok: true });
});

app.post('/api/admin/students/:id/reset-password', auth, adminOnly, requireCsrf, (req, res) => {
  const tempPw = Math.random().toString(36).slice(-10) + 'A1!';
  const hash = bcrypt.hashSync(tempPw, 10);
  db.prepare('UPDATE users SET password_hash=?, must_change_password=1 WHERE id=?').run(hash, req.params.id);
  res.json({ tempPassword: tempPw });
});

app.put('/api/admin/students/:id/profile', auth, adminOnly, requireCsrf, (req, res) => {
  const b = req.body || {};
  db.prepare(`UPDATE users SET name=?,email=?,department=?,batch=?,semester=?,section=?,phone=?,dob=?,gender=?,address=?,father_name=?,mother_name=?,faculty_advisor=?,cgpa=? WHERE id=?`)
    .run(b.name, b.email, b.department, b.batch, b.semester, b.section, b.phone, b.dob, b.gender, b.address, b.father_name, b.mother_name, b.faculty_advisor, b.cgpa, req.params.id);
  res.json({ ok: true });
});

app.get('/api/health', (_req, res) => res.json({ status: 'ok', service: 'siet-lms' }));

app.get('*', (_req, res) => res.sendFile(path.join(__dirname, 'index.html')));

app.listen(PORT, '0.0.0.0', () => console.log(`SIET LMS running on http://0.0.0.0:${PORT}`));