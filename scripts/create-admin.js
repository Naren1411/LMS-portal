const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');
const path = require('path');
const fs = require('fs');
const readline = require('readline');

const DB_PATH = process.env.DB_PATH || path.join(__dirname, 'data', 'siet.db');

function askPassword(prompt) {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    terminal: true,
  });
  return new Promise((resolve) => {
    process.stdin.isTTY = true;
    rl._writeToOutput = () => {};
    rl.question(prompt, (answer) => {
      rl.close();
      resolve(answer.trim());
    });
  });
}

async function main() {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const name = (await new Promise((resolve) => rl.question('Admin full name: ', resolve))).trim();
  const regNo = (await new Promise((resolve) => rl.question('Admin register number (e.g. ADMIN001): ', resolve))).trim().toUpperCase();
  const email = (await new Promise((resolve) => rl.question('Admin email: ', resolve))).trim();
  const password = await askPassword('Admin password (hidden): ');
  const confirm = await askPassword('Confirm password (hidden): ');
  rl.close();

  if (!name || !regNo || !password) {
    console.error('All fields are required.');
    process.exit(1);
  }
  if (password !== confirm) {
    console.error('Passwords do not match.');
    process.exit(1);
  }
  if (password.length < 8) {
    console.error('Password must be at least 8 characters.');
    process.exit(1);
  }

  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  const db = new Database(DB_PATH);
  db.pragma('journal_mode = WAL');

  const exists = db.prepare('SELECT id FROM users WHERE reg_no = ?').get(regNo);
  if (exists) {
    console.error(`Admin with register number ${regNo} already exists.`);
    db.close();
    process.exit(1);
  }

  const hash = bcrypt.hashSync(password, 10);
  db.prepare(`INSERT INTO users (reg_no,password_hash,name,email,department,role,must_change_password,is_active) VALUES (?,?,?,?,?,?,?,?)`)
    .run(regNo, hash, name, email || null, 'Administration', 'admin', 0, 1);
  console.log(`Admin created: ${regNo} (${name})`);
  db.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});