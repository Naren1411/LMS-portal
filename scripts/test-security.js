const http = require('http');
const BASE = 'http://localhost:8080';
let pass = 0, fail = 0;
function ok(label, cond) { if (cond) { pass++; console.log('PASS:', label); } else { fail++; console.log('FAIL:', label); } }

function req(method, path, headers, body) {
  return new Promise((resolve, reject) => {
    const opts = { method, headers: { ...headers } };
    if (body) opts.body = JSON.stringify(body);
    const r = http.request(BASE + path, opts, (res) => {
      let b = '';
      res.on('data', c => b += c);
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: b }));
    });
    if (opts.body) r.write(opts.body);
    r.on('error', reject);
    r.end();
  });
}

function loginWithCookies(regNo, passw) {
  return req('POST', '/api/auth/login', { 'Content-Type': 'application/json' }, { regNo, password: passw }).then(r => {
    const cookies = r.headers['set-cookie'] || [];
    let session = '', csrf = '';
    let sessionAttrs = '', csrfAttrs = '';
    cookies.forEach(c => {
      if (c.startsWith('session=')) { session = c.split(';')[0]; sessionAttrs = c.substring(c.indexOf(';') + 1); }
      if (c.startsWith('csrf_token=')) { csrf = c.split(';')[0]; csrfAttrs = c.substring(c.indexOf(';') + 1); }
    });
    return { status: r.status, session, csrf, sessionAttrs, csrfAttrs, body: r.body };
  });
}

function api(method, path, session, csrf, bodyData) {
  return new Promise((resolve, reject) => {
    const headers = { Cookie: session + '; ' + csrf };
    if (csrf) headers['X-CSRF-Token'] = csrf.split('=')[1];
    const opts = { method, headers };
    if (bodyData) { headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(bodyData); }
    const r = http.request(BASE + path, opts, (res) => {
      let b = '';
      res.on('data', c => b += c);
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: b }));
    });
    if (opts.body) r.write(opts.body);
    r.on('error', reject);
    r.end();
  });
}

async function main() {
  // ---- CSRF missing on mutating route ----
  const s1 = await loginWithCookies('24ECE001', 'naren123');
  ok('student1 login', s1.status === 200);
  const noCsrf = await api('POST', '/api/projects', s1.session, null, { title: 'x' });
  ok('mutating route without CSRF (403)', noCsrf.status === 403);

  // ---- Session cookie attributes ----
  ok('session cookie HttpOnly', s1.sessionAttrs.includes('HttpOnly'));
  ok('session cookie SameSite=Strict', s1.sessionAttrs.includes('SameSite=Strict'));
  ok('csrf cookie HttpOnly=false (readable by JS)', !s1.csrfAttrs.includes('HttpOnly'));
  ok('csrf cookie SameSite=Strict', s1.csrfAttrs.includes('SameSite=Strict'));

  // ---- Lockout: 5 failed attempts → 429 ----
  for (let i = 0; i < 5; i++) {
    await req('POST', '/api/auth/login', { 'Content-Type': 'application/json' }, { regNo: '24ECE001', password: 'wrongpassword' });
  }
  const locked = await req('POST', '/api/auth/login', { 'Content-Type': 'application/json' }, { regNo: '24ECE001', password: 'wrongpassword' });
  ok('lockout after 5 failures (429)', locked.status === 429);

  // ---- Different regNo not locked out ----
  const otherOk = await req('POST', '/api/auth/login', { 'Content-Type': 'application/json' }, { regNo: '24ECE002', password: 'naren123' });
  ok('other regNo still loginable', otherOk.status === 200);

  // ---- Rate limit on login endpoint (20/15min) ----
  // Can't easily test full rate limit without 20+ requests; skip (covered by dev testing)

  // ---- GET /api/csrf-token works ----
  const csrfTok = await req('GET', '/api/csrf-token', {});
  ok('CSRF token endpoint (200)', csrfTok.status === 200);

  // ---- Wrong password rejected (401) ----
  const wrong = await req('POST', '/api/auth/login', { 'Content-Type': 'application/json' }, { regNo: '24ECE001', password: 'wrongpassword' });
  ok('wrong password rejected (401)', wrong.status === 401);

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail > 0 ? 1 : 0);
}

main().catch(e => { console.error('TEST ERROR:', e.message); process.exit(2); });
