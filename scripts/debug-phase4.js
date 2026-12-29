const http = require('http');
const BASE = 'http://localhost:8080';

function login(regNo, passw) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify({ regNo, password: passw });
    const r = http.request(BASE + '/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': data.length } }, (res) => {
      let b = '';
      const cookies = res.headers['set-cookie'] || [];
      let session = '', csrf = '';
      cookies.forEach(c => { if (c.startsWith('session=')) session = c.split(';')[0]; });
      cookies.forEach(c => { if (c.startsWith('csrf_token=')) csrf = c.split(';')[0]; });
      res.on('data', c => b += c);
      res.on('end', () => resolve({ status: res.statusCode, session, csrf, body: b }));
    });
    r.write(data);
    r.on('error', reject);
    r.end();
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

async function main() {
  const s1 = await login('24ECE001', 'naren123');
  console.log('s1:', s1.status, 'csrf=', s1.csrf ? s1.csrf.slice(0,20) : 'NONE');
  const ad = await login('ADMIN001', 'Admin@SIET2026');
  console.log('ad:', ad.status, 'csrf=', ad.csrf ? ad.csrf.slice(0,20) : 'NONE');

  // Create change request
  const cr1 = await api('POST', '/api/change-requests', s1.session, s1.csrf, { text: 'test request' });
  console.log('create CR:', cr1.status, cr1.body);
  const crId = cr1.status === 200 ? JSON.parse(cr1.body).id : null;

  // Resolve change request as admin
  const res1 = await api('PATCH', '/api/change-requests/' + crId + '/resolve', ad.session, ad.csrf, { status: 'approved', note: 'ok' });
  console.log('resolve CR:', res1.status, res1.body);

  // Cert upload with raw multipart + both cookies
  const boundary = '----WebKitFormBoundary' + Math.random().toString(16).slice(2);
  let body = '';
  body += `--${boundary}\r\nContent-Disposition: form-data; name="title"\r\n\r\nTest Cert\r\n`;
  body += `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="cert.pdf"\r\nContent-Type: application/pdf\r\n\r\n%PDF-1.4 fake content\r\n`;
  body += `--${boundary}--\r\n`;

  const cu = await new Promise((resolve, reject) => {
    const headers = { 
      Cookie: s1.session + '; ' + s1.csrf,
      'X-CSRF-Token': s1.csrf.split('=')[1],
      'Content-Type': 'multipart/form-data; boundary=' + boundary,
    };
    const r = http.request(BASE + '/api/certificates/upload', { method: 'POST', headers }, (res) => {
      let b = '';
      res.on('data', c => b += c);
      res.on('end', () => resolve({ status: res.statusCode, body: b }));
    });
    r.write(body);
    r.on('error', reject);
    r.end();
  });
  console.log('cert upload:', cu.status, cu.body);
}

main().catch(e => { console.error('ERROR:', e.message); process.exit(1); });
