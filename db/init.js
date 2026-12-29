const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

const DB_PATH = process.env.DB_PATH || path.join(__dirname, '..', 'data', 'siet.db');
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');

db.exec(`CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reg_no TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  name TEXT NOT NULL,
  email TEXT,
  department TEXT NOT NULL DEFAULT 'ECE',
  batch TEXT,
  semester INTEGER,
  section TEXT,
  phone TEXT,
  dob TEXT,
  gender TEXT,
  address TEXT,
  father_name TEXT,
  mother_name TEXT,
  faculty_advisor TEXT,
  cgpa REAL,
  role TEXT DEFAULT 'student',
  must_change_password INTEGER DEFAULT 0,
  is_active INTEGER DEFAULT 1,
  password_changed_at TEXT,
  created_at TEXT DEFAULT (datetime('now'))
)`);

db.exec(`CREATE TABLE IF NOT EXISTS projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  category TEXT,
  technologies TEXT,
  status TEXT,
  start_date TEXT,
  completion_date TEXT,
  github_url TEXT,
  live_url TEXT,
  docs_url TEXT,
  team_members TEXT,
  milestones TEXT,
  image_url TEXT
)`);

db.exec(`CREATE TABLE IF NOT EXISTS achievements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  competition TEXT NOT NULL,
  rank TEXT,
  score TEXT,
  team TEXT,
  event_date TEXT,
  description TEXT,
  category TEXT,
  proof_url TEXT
)`);

db.exec(`CREATE TABLE IF NOT EXISTS skills (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  category TEXT
)`);

db.exec(`CREATE TABLE IF NOT EXISTS activities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  date TEXT,
  image_url TEXT,
  docs_url TEXT
)`);

db.exec(`CREATE TABLE IF NOT EXISTS certificates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  title TEXT NOT NULL,
  issuer TEXT,
  date TEXT,
  url TEXT,
  status TEXT DEFAULT 'Pending'
)`);

// Backfill status column on existing databases
try { db.prepare('ALTER TABLE certificates ADD COLUMN status TEXT DEFAULT "Pending"').run(); } catch { /* column may already exist */ }

db.exec(`CREATE TABLE IF NOT EXISTS change_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  text TEXT NOT NULL,
  status TEXT DEFAULT 'pending',
  created_at TEXT DEFAULT (datetime('now')),
  resolved_at TEXT,
  resolved_by INTEGER
)`);

db.exec(`CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_id INTEGER,
  action TEXT NOT NULL,
  target_type TEXT,
  target_id INTEGER,
  details TEXT,
  created_at TEXT DEFAULT (datetime('now'))
)`);

db.close();
console.log('DB ready at', DB_PATH);