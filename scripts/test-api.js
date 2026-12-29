const http = require('http');

const BASE = 'http://localhost:8081';
let results = [];

function req(path, opts = {}) {
  return new Promise((resolve, reject) => {
    const headers = { ...opts.headers };
    const isForm = opts.body instanceof FormData;
    if (!isForm && opts.body) headers['Content-Type'] = 'application/json';
    const options = {
      method: opts.method || 'GET',
      headers,
    };
    const r = http.request(new URL(path, BASE), options, (res) => {
      let body = '';
      res.on('data', c => body += c);
      res.on('end', () => {
        const ct = res.headers['content-type'] || '';
        const parsed = ct.includes('application/json') ? (body ? JSON.parse(body) : {}) : body;
        resolve({ status: res.statusCode, headers: res.headers, body: parsed, raw: body });
      });
    });
    if (opts.body && !isForm) r.write(JSON.stringify(opts.body));
    r.on('error', reject);
    r.end();
  });
}

async function test() {
  // 1. Health
  const h = await req('/api/health');
  results.push(['Health check', h.status === 200 && h.body.status === 'ok', `status=${h.status}`]);

  // 2. CSRF token
  const csrf = await req('/api/csrf-token');
  results.push(['CSRF token endpoint', csrf.status === 200 && !!csrf.body.csrf_token, `status=${csrf.status}`]);

  // 3. Login student 1
  const s1 = await req('/api/auth/login', { method: 'POST', body: { regNo: '24ECE001', password: process.env.STUDENT_PASSWORD || 'naren123' } });
  results.push(['Login student 1 (24ECE001)', s1.status === 200 && !!s1.headers['set-cookie'], `status=${s1.status}`]);
  const s1Cookies = s1.headers['set-cookie'] || [];
  const s1Session = s1Cookies.find(c => c.startsWith('session='));
  const s1Csrf = s1Cookies.find(c => c.startsWith('csrf_token='));
  results.push(['Session cookie HttpOnly+Strict', s1.status === 200 && s1Session && s1Session.includes('HttpOnly') && s1Session.includes('SameSite=Strict'), s1Session ? 'present' : 'missing']);
  results.push(['CSRF cookie (not HttpOnly)', s1.status === 200 && s1Csrf && !s1Csrf.includes('HttpOnly'), s1Csrf ? 'present' : 'missing']);

  // 4. Login student 2
  const s2 = await req('/api/auth/login', { method: 'POST', body: { regNo: '24ECE002', password: process.env.STUDENT_PASSWORD || 'naren123' } });
  results.push(['Login student 2 (24ECE002)', s2.status === 200 && !!s2.headers['set-cookie'], `status=${s2.status}`]);
  const s2Cookies = s2.headers['set-cookie'] || [];
  const s2Session = s2Cookies.find(c => c.startsWith('session='));
  const s2Csrf = s2Cookies.find(c => c.startsWith('csrf_token='));

  // 5. Login admin
  const admin = await req('/api/auth/login', { method: 'POST', body: { regNo: 'ADMIN001', password: process.env.ADMIN_PASSWORD || 'Admin@SIET2026' } });
  results.push(['Login admin (ADMIN001)', admin.status === 200, `status=${admin.status}`]);
  const adminCookies = admin.headers['set-cookie'] || [];
  const adminSession = adminCookies.find(c => c.startsWith('session='));
  const adminCsrf = adminCookies.find(c => c.startsWith('csrf_token='));

  // 6. /api/auth/me
  const me1 = await req('/api/auth/me', { headers: { Cookie: s1Session } });
  results.push(['/api/auth/me student 1', me1.status === 200 && me1.body.id === 1, `status=${me1.status} id=${me1.body.id}`]);

  // 7. /api/auth/register disabled
  const reg = await req('/api/auth/register', { method: 'POST', body: {} });
  results.push(['Registration disabled', reg.status === 403, `status=${reg.status}`]);

  // 8. Cross-access: student 2 -> student 1 project
  const p1 = await req('/api/projects', { headers: { Cookie: s1Session } });
  results.push(['Student 1 projects list', p1.status === 200, `status=${p1.status} count=${p1.body.length}`]);
  if (p1.body.length > 0) {
    const cross = await req('/api/projects/' + p1.body[0].id, { headers: { Cookie: s2Session } });
    results.push(['Student 2 -> Student 1 project 403', cross.status === 403, `status=${cross.status}`]);
  }

  // 9. Cross-access: student 2 -> student 1 achievement
  const a1 = await req('/api/achievements', { headers: { Cookie: s1Session } });
  results.push(['Student 1 achievements list', a1.status === 200, `status=${a1.status} count=${a1.body.length}`]);
  if (a1.body.length > 0) {
    const cross = await req('/api/achievements/' + a1.body[0].id, { headers: { Cookie: s2Session } });
    results.push(['Student 2 -> Student 1 achievement 403', cross.status === 403, `status=${cross.status}`]);
  }

  // 10. Profile access
  const prof1 = await req('/api/profile', { headers: { Cookie: s1Session } });
  results.push(['Student 1 profile', prof1.status === 200 && prof1.body.id === 1, `status=${prof1.status} name=${prof1.body.name}`]);
  const prof2 = await req('/api/profile', { headers: { Cookie: s2Session } });
  results.push(['Student 2 profile (own data)', prof2.status === 200 && prof2.body.id === 3, `status=${prof2.status} name=${prof2.body.name}`]);

  // 11. Admin routes
  const adminStudents = await req('/api/admin/students', { headers: { Cookie: adminSession } });
  results.push(['Admin student list', adminStudents.status === 200, `status=${adminStudents.status} count=${adminStudents.body.length}`]);

  // 12. CSRF enforcement on PUT /api/profile
  const csrfFail = await req('/api/profile', { method: 'PUT', headers: { Cookie: s1Session }, body: { name: 'Hacker' } });
  results.push(['CSRF required on profile PUT', csrfFail.status === 403, `status=${csrfFail.status}`]);

  // Print results
  let pass = 0, fail = 0;
  console.log('\n=== API TEST RESULTS ===');
  for (const [name, ok, detail] of results) {
    if (ok) { pass++; console.log(`PASS: ${name} (${detail})`); }
    else { fail++; console.log(`FAIL: ${name} (${detail})`); }
  }
  console.log(`\n${pass} passed, ${fail} failed, ${results.length} total`);
}

test().catch(e => { console.error('Test error:', e.message); process.exit(1); });
