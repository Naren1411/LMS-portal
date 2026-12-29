const http = require('http');

const BASE = 'http://localhost:8081';

function req(path) {
  return new Promise((resolve, reject) => {
    const r = http.request(new URL(path, BASE), (res) => {
      let body = '';
      res.on('data', c => body += c);
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
    });
    r.on('error', reject);
    r.end();
  });
}

async function test() {
  const tests = [
    ['GET / (index.html)', '/'],
    ['GET /index.html', '/index.html'],
    ['GET /css/style.css', '/css/style.css'],
    ['GET /js/app.js', '/js/app.js'],
  ];

  let pass = 0, fail = 0;
  console.log('\n=== STATIC ASSET TESTS ===');
  for (const [name, path] of tests) {
    try {
      const r = await req(path);
      const ok = r.status === 200;
      if (ok) pass++; else fail++;
      console.log(`${ok ? 'PASS' : 'FAIL'}: ${name} (status=${r.status}, size=${r.body.length})`);
    } catch (e) {
      fail++;
      console.log(`FAIL: ${name} (error: ${e.message})`);
    }
  }
  console.log(`\n${pass} passed, ${fail} failed`);
}

test().catch(e => { console.error('Error:', e.message); process.exit(1); });
