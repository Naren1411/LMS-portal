const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');
const path = require('path');
const fs = require('fs');

const DB_PATH = process.env.TEST_DB_PATH || path.join(__dirname, '..', 'data', 'siet.db');
const adminPw = process.env.ADMIN_PASSWORD || 'changeme-admin';
const studentPw = process.env.STUDENT_PASSWORD || 'changeme-student';
const hash = (p) => bcrypt.hashSync(p, 10);

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');

db.prepare(`INSERT INTO users (reg_no,password_hash,name,email,department,role,must_change_password,is_active) VALUES (?,?,?,?,?,?,?,?)`)
  .run('ADMIN001', hash(adminPw), 'SIET Admin', 'admin@siet.ac.in', 'Administration', 'admin', 0, 1);

db.prepare(`INSERT INTO users (reg_no,password_hash,name,email,department,batch,semester,section,role,must_change_password,is_active) VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
  .run('24ECE001', hash(studentPw), 'Alice Student', 'alice@siet.ac.in', 'ECE', '2024-2028', 6, 'A', 'student', 0, 1);

db.prepare(`INSERT INTO users (reg_no,password_hash,name,email,department,batch,semester,section,role,must_change_password,is_active) VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
  .run('24ECE002', hash(studentPw), 'Bob Student', 'bob@siet.ac.in', 'ECE', '2024-2028', 6, 'B', 'student', 0, 1);

console.log('Test users created (passwords from ADMIN_PASSWORD and STUDENT_PASSWORD env vars)');
db.close();
