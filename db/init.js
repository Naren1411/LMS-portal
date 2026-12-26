const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');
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
  url TEXT
)`);

const exists = db.prepare('SELECT COUNT(*) AS c FROM users').get().c;
if (exists === 0) {
  const hash = bcrypt.hashSync('naren123', 10);
  const uid = db.prepare(`INSERT INTO users (reg_no,password_hash,name,email,department,batch,semester,section,role,must_change_password,is_active) VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
    .run('24ECE001', hash, 'Narendhira Prasath', 'narendhira.prasath@siet.ac.in', 'Electronics and Communication Engineering', '2024-2028', 2, 'A', 'student', 0, 1).lastInsertRowid;

  const projects = [
    ['STM32 Wireless Programmer','STM32F103C8T6 + ESP32 UART firmware programmer with CRC32 verification.','Embedded','STM32,ESP32,UART,C','Working prototype','2025-01-01'],
    ['Environmental Monitoring PCB','ESP32 DevKit V1 + KiCad PCB with PIR sensor testing.','Hardware','ESP32,KiCad,PCB','In development','2025-02-01'],
    ['Automatic Bike Indicator Cut-off System','STM32 Blue Pill + A3144 Hall sensor + MPU9250 relay control.','Embedded','STM32,A3144,MPU9250','In development','2025-03-01'],
    ['Drone Project','Drone research and development project.','Aerospace','TBD','Completed','2024-09-01'],
    ['MausamIQ','Hyperlocal weather app with radar and storm alerts.','Android','Kotlin,Jetpack Compose,Room','In development','2025-04-01'],
    ['StreamTogether','Collaborative synchronized streaming platform.','Web','React,FastAPI,HLS','In development','2025-05-01'],
    ['AI LifeOS','AI productivity assistant with Gemini.','Web','Flask,Gemini','In development','2025-06-01'],
    ['Android Multi-Utility Hub','Offline finance/news/chat/productivity hub.','Android','Jetpack Compose,Room','In development','2025-07-01'],
    ['CoinDCX Project','Node.js crypto trading experiments.','Web','Node.js,JavaScript','In development','2025-08-01'],
    ['EVOX 1.0 – Prompt & Play','Hackathon project with Team Root_x.','AI','TBD','Completed','2025-09-01'],
    ['EchoForge','Audio spatial landscape concept.','Audio','TBD','Concept','2025-10-01'],
  ];
  const insP = db.prepare('INSERT INTO projects (user_id,title,description,category,technologies,status,start_date) VALUES (?,?,?,?,?,?,?)');
  projects.forEach(p => insP.run(uid, ...p));

  const achievements = [
    ['CATACLYSM 2026','3rd place','37,785','BitBr34kers','2026-01-01','90+ teams','CTF'],
    ['NotHackable 12H','5th place','2,450','BitBr34kers','2026-02-01','13/15 challenges','CTF'],
    ['NullOrigin CTF 2026','Rank #44','—','BitBr34kers','2026-03-01','6,000+ participants','CTF'],
    ['L3m0n CTF Qualifiers','19th place','~9,278','BitBr34kers','2026-04-01','Qualifiers','CTF'],
    ['Christmas cybersecurity CTF','4th place','—','BitBr34kers','2025-12-25','Holiday CTF','CTF'],
  ];
  const insA = db.prepare('INSERT INTO achievements (user_id,competition,rank,score,team,event_date,description,category) VALUES (?,?,?,?,?,?,?,?)');
  achievements.forEach(a => insA.run(uid, ...a));

  const skills = ['STM32','ESP32','Embedded C','GPIO','UART','SPI','I2C','ADC','PWM','Interrupts','KiCad','EasyEDA','OrCAD','PCB design','Sensor interfacing','C','Kotlin','JavaScript','Python','React','FastAPI','Flask','Node.js','Jetpack Compose','Room','Gemini API','Qwen','LM Studio'];
  const insS = db.prepare('INSERT INTO skills (user_id,name,category) VALUES (?,?,?)');
  skills.forEach(s => insS.run(uid, s, 'General'));

  const insAct = db.prepare('INSERT INTO activities (user_id,title,description,date) VALUES (?,?,?,?)');
  insAct.run(uid, 'PCB Design Workshop – Wizaard System', 'Five-day PCB design teaching experience for second-year E&I students at Kongu College.', '2025-11-01');

  const adminHash = bcrypt.hashSync('Admin@SIET2026', 10);
  db.prepare(`INSERT INTO users (reg_no,password_hash,name,email,department,role,must_change_password,is_active) VALUES (?,?,?,?,?,?,?,?)`)
    .run('ADMIN001', adminHash, 'SIET Administrator', 'admin@siet.ac.in', 'Administration', 'admin', 0, 1);
  console.log('Seeded Narendhira Prasath demo account and admin (ADMIN001 / Admin@SIET2026).');
}
db.close();
console.log('DB ready at', DB_PATH);
