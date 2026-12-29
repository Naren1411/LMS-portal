const Database = require('better-sqlite3');
const db = new Database('./data/siet.db');
const users = db.prepare('SELECT id, reg_no, role FROM users').all();
console.log('Users:', JSON.stringify(users, null, 2));
const achievements = db.prepare('SELECT id, user_id, competition FROM achievements').all();
console.log('Achievements:', JSON.stringify(achievements, null, 2));
db.close();
