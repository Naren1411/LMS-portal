const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');
const path = require('path');
const fs = require('fs');

const DB_PATH = process.env.TEST_DB_PATH || path.join(__dirname, '..', 'data', 'siet.db');
const password = process.env.STUDENT2_PASSWORD || 'changeme';
const hash = (p) => bcrypt.hashSync(p, 10);

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');

try {
  db.prepare(`INSERT INTO users (reg_no,password_hash,name,email,department,batch,semester,section,role,must_change_password,is_active) VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
    .run('24ECE002', hash(password), 'Bob Student', 'bob@siet.ac.in', 'ECE', '2024-2028', 6, 'B', 'student', 0, 1);
  console.log('Created 24ECE002 (password from STUDENT2_PASSWORD env var)');
} catch(e) { console.log(e.message); }
db.close();
