const http = require('http');

function login(regNo, pass) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify({regNo, password: pass});
    const req = http.request('http://localhost:8080/api/auth/login', {
      method: 'POST', headers: {'Content-Type': 'application/json', 'Content-Length': data.length}
    }, (res) => {
      let body = '';
      const cookies = res.headers['set-cookie'] || [];
      let sessionCookie = '', csrfCookie = '';
      cookies.forEach(c => { if (c.startsWith('session=')) sessionCookie = c.split(';')[0]; });
      cookies.forEach(c => { if (c.startsWith('csrf_token=')) csrfCookie = c.split(';')[0]; });
      res.on('data', c => body += c);
      res.on('end', () => {
        if (res.statusCode === 200) resolve({session: sessionCookie, csrf: csrfCookie, body});
        else reject(new Error('Login failed: ' + res.statusCode + ' ' + body));
      });
    });
    req.write(data);
    req.end();
  });
}

function api(path, sessionCookie, csrfCookie, method = 'GET', bodyData = null) {
  return new Promise((resolve, reject) => {
    const headers = {'Cookie': sessionCookie};
    if (csrfCookie) headers['X-CSRF-Token'] = csrfCookie.split('=')[1];
    const opts = {method, headers};
    if (bodyData) { headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(bodyData); }
    const req = http.request('http://localhost:8080' + path, opts, (res) => {
      let b = '';
      res.on('data', c => b += c);
      res.on('end', () => resolve({status: res.statusCode, body: b}));
    });
    if (opts.body) req.write(opts.body);
    req.end();
  });
}

async function test() {
  const s1 = await login('24ECE001', process.env.STUDENT_PASSWORD || '');
  console.log('Student 1 logged in');
  const s2 = await login('24ECE002', process.env.STUDENT_PASSWORD || '');
  console.log('Student 2 logged in');

  const p1 = await api('/api/projects', s1.session, s1.csrf);
  const projList = JSON.parse(p1.body);
  console.log('Student 1 has', projList.length, 'projects');

  const p2 = await api('/api/projects', s2.session, s2.csrf);
  const projList2 = JSON.parse(p2.body);
  console.log('Student 2 has', projList2.length, 'projects');

  // Cross-access: student 2 tries to access student 1's project
  if (projList.length > 0) {
    const projId = projList[0].id;
    const cross = await api('/api/projects/' + projId, s2.session, s2.csrf);
    console.log('Student 2 -> Student 1 project #' + projId + ': status', cross.status, cross.status === 403 ? 'PASS (403)' : 'FAIL (expected 403)');
  }

  // Student 2 tries to access student 1's achievements
  const a1 = await api('/api/achievements', s1.session, s1.csrf);
  const achList = JSON.parse(a1.body);
  if (achList.length > 0) {
    const achId = achList[0].id;
    const cross = await api('/api/achievements/' + achId, s2.session, s2.csrf);
    console.log('Student 2 -> Student 1 achievement #' + achId + ': status', cross.status, cross.status === 403 ? 'PASS (403)' : 'FAIL (expected 403)');
  }

  // Student 1 accesses their own profile
  const me1 = await api('/api/profile', s1.session, s1.csrf);
  console.log('Student 1 /api/profile: status', me1.status, me1.status === 200 ? 'PASS' : 'FAIL');
  console.log('  Name:', JSON.parse(me1.body).name);

  // Student 2 accesses their own profile
  const me2 = await api('/api/profile', s2.session, s2.csrf);
  console.log('Student 2 /api/profile: status', me2.status, me2.status === 200 ? 'PASS' : 'FAIL');
  console.log('  Name:', JSON.parse(me2.body).name);

  // Student 2 tries to access student 1's profile endpoint directly (should get own profile)
  const me1as2 = await api('/api/profile', s2.session, s2.csrf);
  console.log('Student 2 /api/profile returns own data (not student 1):', JSON.parse(me1as2.body).name === 'Bob Student' ? 'PASS' : 'FAIL');
}

test().catch(e => console.error('Error:', e.message));
