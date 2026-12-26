const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');
const path = require('path');
const fs = require('fs');

const DB_PATH = process.env.DB_PATH || path.join(__dirname, '..', 'data', 'siet.db');
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reg_no TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  name TEXT NOT NULL,
  branch TEXT NOT NULL,
  section TEXT NOT NULL,
  semester INTEGER NOT NULL,
  email TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS assignments (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL,
  subject TEXT NOT NULL,
  faculty TEXT NOT NULL,
  due_date TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  grade TEXT
);
CREATE TABLE IF NOT EXISTS fees (
  id INTEGER PRIMARY KEY,
  description TEXT NOT NULL,
  amount INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  receipt_no TEXT
);
`);

const exists = db.prepare('SELECT COUNT(*) AS c FROM users').get().c;
if (exists === 0) {
  const hash = bcrypt.hashSync('rahul123', 10);
  db.prepare(`INSERT INTO users (reg_no,password_hash,name,branch,section,semester,email) VALUES (?,?,?,?,?,?,?)`)
    .run('714024104034', hash, 'Rahul Sharma', 'Computer Science & Engineering', 'B', 6, 'rahul.sharma@siet.ac.in');

  const insA = db.prepare('INSERT INTO assignments (id,title,subject,faculty,due_date,body,status) VALUES (?,?,?,?,?,?,?)');
  insA.run(1, 'OS: Process Scheduling Simulation', 'OS', 'Prof. A.K. Mishra', '2026-06-10', 'Implement Round Robin and FCFS scheduling algorithms.', 'pending');
  insA.run(2, 'DBMS: ER Diagram — Hospital System', 'DBMS', 'Prof. Sunita Verma', '2026-06-08', 'Design a complete ER diagram for a hospital management system.', 'pending');
  insA.run(3, 'ML: Linear Regression on Iris Dataset', 'ML', 'Prof. J.P. Yadav', '2026-06-05', 'Apply linear regression on the Iris dataset.', 'pending');

  const insF = db.prepare('INSERT INTO fees (id,description,amount,status,receipt_no) VALUES (?,?,?,?,?)');
  insF.run(1, 'Tuition & Hostel Fee', 48000, 'paid', 'REC-2026-001');
  insF.run(2, 'Examination Fee', 2500, 'pending', null);
  insF.run(3, 'Library Fine (Overdue)', 1200, 'pending', null);
  console.log('Seeded database.');
}
db.close();
console.log('DB ready at', DB_PATH);
