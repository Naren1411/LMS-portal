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

function login(regNo, passw) {
  return req('POST', '/api/auth/login', { 'Content-Type': 'application/json' }, { regNo, password: passw }).then(r => {
    const cookies = r.headers['set-cookie'] || [];
    let session = '', csrf = '';
    cookies.forEach(c => { if (c.startsWith('session=')) session = c.split(';')[0]; });
    cookies.forEach(c => { if (c.startsWith('csrf_token=')) csrf = c.split(';')[0]; });
    return { status: r.status, session, csrf, body: r.body };
  });
}

function api(method, path, session, csrf, bodyData, rawBody, contentType) {
  return new Promise((resolve, reject) => {
    const headers = { Cookie: session + '; ' + csrf };
    if (csrf) headers['X-CSRF-Token'] = csrf.split('=')[1];
    if (contentType) headers['Content-Type'] = contentType;
    const opts = { method, headers };
    if (rawBody) opts.body = rawBody;
    else if (bodyData) { headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(bodyData); }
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

function multipartUpload(path, session, csrf, fields, file) {
  return new Promise((resolve, reject) => {
    const boundary = '----WebKitFormBoundary' + Math.random().toString(16).slice(2);
    let body = '';
    for (const [k, v] of fields) {
      body += `--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`;
    }
    body += `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${file.name}"\r\nContent-Type: ${file.type}\r\n\r\n${file.content}\r\n`;
    body += `--${boundary}--\r\n`;
    const headers = {
      Cookie: session + '; ' + csrf,
      'X-CSRF-Token': csrf.split('=')[1],
      'Content-Type': 'multipart/form-data; boundary=' + boundary,
    };
    const r = http.request(BASE + path, { method: 'POST', headers }, (res) => {
      let b = '';
      res.on('data', c => b += c);
      res.on('end', () => resolve({ status: res.statusCode, body: b }));
    });
    r.write(body);
    r.on('error', reject);
    r.end();
  });
}

async function main() {
  const s1 = await login('24ECE001', process.env.STUDENT_PASSWORD || 'naren123');
  ok('student1 login', s1.status === 200);
  const s2 = await login('24ECE002', process.env.STUDENT_PASSWORD || 'naren123');
  ok('student2 login', s2.status === 200);
  const ad = await login('ADMIN001', process.env.ADMIN_PASSWORD || 'Admin@SIET2026');
  ok('admin login', ad.status === 200);

  // ---- Certificate upload (student1) ----
  const cu = await multipartUpload('/api/certificates/upload', s1.session, s1.csrf,
    [['title', 'NPTEL Cloud Computing'], ['issuer', 'NPTEL'], ['date', '2026-05-01']],
    { name: 'cert.pdf', content: '%PDF-1.4 fake pdf content here', type: 'application/pdf' });
  ok('student1 cert upload', cu.status === 200);
  let certId = null;
  if (cu.status === 200) certId = JSON.parse(cu.body).id;

  // Bad file type rejected
  const bad = await multipartUpload('/api/certificates/upload', s1.session, s1.csrf,
    [['title', 'Bad']],
    { name: 'evil.exe', content: 'MZ\x90\x00', type: 'application/octet-stream' });
  ok('bad file type rejected (400)', bad.status === 400);

  // No CSRF rejected
  const noCsrf = await api('POST', '/api/certificates/upload', s1.session, null, null);
  ok('no CSRF rejected (403)', noCsrf.status === 403);

  // Student1 lists own certificates
  const c1 = await api('GET', '/api/certificates', s1.session, s1.csrf);
  ok('student1 cert list', c1.status === 200);

  // Student2 cannot access student1's certificate
  if (certId) {
    const cross = await api('GET', '/api/certificates/' + certId, s2.session, s2.csrf);
    ok('student2 -> student1 cert (403)', cross.status === 403);

    const cross2 = await api('PATCH', '/api/certificates/' + certId + '/status', s2.session, s2.csrf, { status: 'Verified' });
    ok('student2 cannot change cert status (403)', cross2.status === 403);

    const appr = await api('PATCH', '/api/certificates/' + certId + '/status', ad.session, ad.csrf, { status: 'Verified' });
    ok('admin approve cert (200)', appr.status === 200);

    const own = await api('GET', '/api/certificates/' + certId, s1.session, s1.csrf);
    ok('student1 view own cert (200)', own.status === 200);
  }

  // ---- Change requests (student1) ----
  const cr1 = await api('POST', '/api/change-requests', s1.session, s1.csrf, { text: 'Please update my CGPA to 8.5' });
  ok('student1 create change request', cr1.status === 200);
  let crId = null;
  if (cr1.status === 200) crId = JSON.parse(cr1.body).id;

  const crEmpty = await api('POST', '/api/change-requests', s1.session, s1.csrf, { text: '' });
  ok('empty change request rejected (400)', crEmpty.status === 400);

  const crList1 = await api('GET', '/api/change-requests', s1.session, s1.csrf);
  ok('student1 change request list', crList1.status === 200);

  const crList2 = await api('GET', '/api/change-requests', s2.session, s2.csrf);
  ok('student2 change request list', crList2.status === 200);
  const list2 = JSON.parse(crList2.body || '[]');
  ok('student2 does not see student1 request', !list2.some(c => c.id === crId));

  const crListAdmin = await api('GET', '/api/change-requests', ad.session, ad.csrf);
  ok('admin change request list', crListAdmin.status === 200);
  const listAd = JSON.parse(crListAdmin.body || '[]');
  ok('admin sees student1 request', listAd.some(c => c.id === crId));

  if (crId) {
    const res = await api('PATCH', '/api/change-requests/' + crId + '/resolve', ad.session, ad.csrf, { status: 'approved', note: 'Updated CGPA' });
    ok('admin resolve change request (200)', res.status === 200);

    const res2 = await api('PATCH', '/api/change-requests/' + crId + '/resolve', s2.session, s2.csrf, { status: 'rejected' });
    ok('student2 cannot resolve change request (403)', res2.status === 403);

    const res3 = await api('PATCH', '/api/change-requests/' + crId + '/resolve', ad.session, ad.csrf, { status: 'rejected' });
    ok('re-resolve rejected (400)', res3.status === 400);
  }

  const audit = await api('GET', '/api/change-requests', ad.session, ad.csrf);
  ok('audit smoke (admin list works)', audit.status === 200);

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail > 0 ? 1 : 0);
}

main().catch(e => { console.error('TEST ERROR:', e.message); process.exit(2); });
