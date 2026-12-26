/* =========================================================================
   SIET LMS — API-driven multi-student portal
   ========================================================================= */
(function () {
  'use strict';

  const API = '';
  const TOKEN_KEY = 'siet_token';
  const USER_KEY = 'siet_user';

  const $ = (sel, ctx) => (ctx || document).querySelector(sel);
  const $$ = (sel, ctx) => Array.from((ctx || document).querySelectorAll(sel));

  let state = { user: null, token: null };

  /* ================= Auth helpers ================= */
  function getToken() { return localStorage.getItem(TOKEN_KEY); }
  function setToken(t) { localStorage.setItem(TOKEN_KEY, t); }
  function clearToken() { localStorage.removeItem(TOKEN_KEY); localStorage.removeItem(USER_KEY); state = {}; }

  function headers() { return { 'Authorization': 'Bearer ' + getToken(), 'Content-Type': 'application/json' }; }

  async function api(path, opts = {}) {
    const res = await fetch(API + path, { headers: headers(), ...opts });
    if (res.status === 401) { doLogout(); return null; }
    if (!res.ok) {
      let msg = 'Request failed';
      try { msg = (await res.json()).error || msg; } catch (e) {}
      throw new Error(msg);
    }
    if (res.status === 204) return null;
    return res.json();
  }

  function showToast(html) {
    const t = $('#toast');
    t.innerHTML = html;
    t.classList.add('show');
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => t.classList.remove('show'), 3000);
  }

  /* ================= Theme ================= */
  function setTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    try { localStorage.setItem('siet-theme', theme); } catch (e) {}
    const icon = theme === 'dark' ? 'fa-sun' : 'fa-moon';
    $$('#theme-toggle i, #theme-toggle-login i').forEach(i => i.className = 'fa ' + icon);
  }
  function toggleTheme() {
    const cur = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
    setTheme(cur === 'dark' ? 'light' : 'dark');
  }
  function initTheme() {
    let saved = null; try { saved = localStorage.getItem('siet-theme'); } catch (e) {}
    const prefDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    setTheme(saved || (prefDark ? 'dark' : 'light'));
  }

  /* ================= Login ================= */
  function initLogin() {
    const form = $('#login-form');
    if (!form) return;
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const user = $('#login-user').value.trim();
      const pass = $('#login-pass').value.trim();
      const err = $('#login-err');
      const btn = form.querySelector('button[type="submit"]');
      err.classList.remove('show');
      btn.disabled = true; btn.textContent = 'Signing in…';
      try {
        const data = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ regNo: user, password: pass }) });
        if (!data) return;
        setToken(data.token);
        state.user = data.user;
        if (data.user.mustChangePassword) {
          $('#login-screen').style.display = 'none';
          $('#change-pw-screen').style.display = 'grid';
          $('#new-pw').focus();
          showToast('<i class="fa fa-lock"></i> Set a new password to continue');
        } else {
          enterApp();
        }
      } catch (err2) {
        err.textContent = err2.message || 'Invalid register number or password';
        err.classList.add('show');
      } finally {
        btn.disabled = false; btn.textContent = 'Log In to Portal';
      }
    });

    const pwToggle = $('#pw-toggle');
    if (pwToggle) {
      pwToggle.addEventListener('click', togglePasswordVisibility);
      pwToggle.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); togglePasswordVisibility(); } });
    }

    // first-login change password form
    const cpwForm = $('#change-pw-form');
    if (cpwForm) {
      cpwForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const npw = $('#new-pw').value;
        const cpw = $('#confirm-pw').value;
        const err = $('#cpw-err');
        err.classList.remove('show');
        if (npw !== cpw) { err.textContent = 'Passwords do not match'; err.classList.add('show'); return; }
        if (npw.length < 8) { err.textContent = 'Password must be at least 8 characters'; err.classList.add('show'); return; }
        try {
          await api('/api/auth/change-password', { method: 'POST', body: JSON.stringify({ newPassword: npw }) });
          $('#change-pw-screen').style.display = 'none';
          enterApp();
          showToast('<i class="fa fa-circle-check"></i> Password changed');
        } catch (err2) {
          err.textContent = err2.message || 'Failed to change password'; err.classList.add('show');
        }
      });
    }
  }

  function togglePasswordVisibility() {
    const input = $('#login-pass');
    const icon = $('#pw-toggle i');
    const willShow = input.type === 'password';
    input.type = willShow ? 'text' : 'password';
    icon.className = willShow ? 'fa fa-eye-slash' : 'fa fa-eye';
    $('#pw-toggle').setAttribute('aria-label', willShow ? 'Hide password' : 'Show password');
  }

  /* ================= App entry ================= */
  async function enterApp() {
    const prof = await api('/api/profile');
    if (!prof) return;
    state.user = { ...state.user, ...prof };
    renderUserMeta();
    $('#login-screen').style.display = 'none';
    $('#change-pw-screen').style.display = 'none';
    $('#main-ui').style.display = 'flex';
    $('#app-layout').style.display = 'flex';
    renderDashboard();
    renderProjects();
    renderAchievements();
    renderSkills();
    renderActivities();
  }

  function renderUserMeta() {
    const u = state.user || {};
    const el = $('#user-meta-name'); if (el) el.textContent = u.name || 'Student';
    const el2 = $('#user-meta-dept'); if (el2) el2.textContent = (u.department || '—') + ' · Sem ' + (u.semester || '—');
    const pillName = $('#pill-name'); if (pillName) pillName.textContent = u.name || 'Student';
    const pillDept = $('#pill-dept'); if (pillDept) pillDept.textContent = (u.department || '—') + ' · ' + (u.batch || '');
    const avatar = $('#user-avatar'); if (avatar) avatar.textContent = ((u.name || 'S').split(' ').map(n => n[0]).join('')).toUpperCase();
    const regEl = $('#reg-display'); if (regEl) regEl.textContent = u.regNo || '—';
  }

  function doLogout() {
    clearToken(); state = {};
    $('#main-ui').style.display = 'none';
    $('#app-layout').style.display = 'none';
    $('#login-screen').style.display = 'grid';
    $('#change-pw-screen').style.display = 'none';
    $('#login-user').value = '24ECE001';
    $('#login-pass').value = 'naren123';
    $('#login-err').classList.remove('show');
    closeSidebar(); closeNotif(); closeUserDropdown();
  }

  /* ================= Navigation ================= */
  function showPage(name) {
    const target = $('#page-' + name);
    if (!target) return;
    $$('.page').forEach(p => p.classList.remove('active'));
    target.classList.add('active');
    $$('.nav-item[data-page]').forEach(n => n.classList.toggle('active', n.dataset.page === name));
    closeNotif(); closeUserDropdown(); closeSidebar();
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (name === 'dashboard') renderDashboard();
    if (name === 'projects') renderProjects();
    if (name === 'achievements') renderAchievements();
    if (name === 'skills') renderSkills();
    if (name === 'activities') renderActivities();
    if (name === 'profile') renderProfile();
    if (name === 'students') renderStudents();
    if (name === 'admin') renderAdmin();
  }

  function toggleNotif() { const p = $('#notif-panel'); p.classList.toggle('open'); closeUserDropdown(); }
  function closeNotif() { $('#notif-panel').classList.remove('open'); }
  function toggleUserDropdown() { $('#user-dropdown').classList.toggle('open'); closeNotif(); }
  function closeUserDropdown() { $('#user-dropdown').classList.remove('open'); }
  function toggleSidebar() { $('#sidebar').classList.toggle('open'); $('#scrim').classList.toggle('show'); }
  function closeSidebar() { $('#sidebar').classList.remove('open'); $('#scrim').classList.remove('show'); }

  function openModal(title, bodyHtml) {
    $('#modal-title').textContent = title;
    $('#modal-body').innerHTML = bodyHtml;
    $('#modal').classList.add('open');
    document.body.style.overflow = 'hidden';
  }
  function closeModal() { $('#modal').classList.remove('open'); document.body.style.overflow = ''; }

  /* ================= Dashboard ================= */
  async function renderDashboard() {
    const u = state.user;
    const [projects, achievements, activities] = await Promise.all([
      api('/api/projects'), api('/api/achievements'), api('/api/activities')
    ]);
    $('#dash-name').textContent = u.name || 'Student';
    $('#dash-dept').textContent = (u.department || '—') + ' · ' + (u.batch || '');
    $('#dash-projects').textContent = projects ? projects.length : 0;
    $('#dash-achievements').textContent = achievements ? achievements.length : 0;

    const projList = $('#dash-projects-list');
    if (projList) {
      projList.innerHTML = (projects || []).slice(0, 4).map(p => `
        <div class="dash-item grad-${p.category ? p.category.toLowerCase().replace(/[^a-z]/g,'') : 'purple'}">
          <div style="font-size:12px;opacity:.8">${p.status}</div>
          <div style="font-weight:600">${escapeHtml(p.title)}</div>
        </div>
      `).join('') || '<div style="opacity:.7">No projects yet</div>';
    }

    const achList = $('#dash-achievements-list');
    if (achList) {
      achList.innerHTML = (achievements || []).slice(0, 4).map(a => `
        <div class="dash-item grad-pink">
          <div style="font-size:12px;opacity:.8">${escapeHtml(a.competition)}</div>
          <div style="font-weight:600">${escapeHtml(a.rank)}</div>
        </div>
      `).join('') || '<div style="opacity:.7">No achievements yet</div>';
    }

    const actList = $('#dash-activities-list');
    if (actList) {
      actList.innerHTML = (activities || []).slice(0, 4).map(a => `
        <div class="dash-item grad-teal">
          <div style="font-size:12px;opacity:.8">${a.date || ''}</div>
          <div style="font-weight:600">${escapeHtml(a.title)}</div>
        </div>
      `).join('') || '<div style="opacity:.7">No activities yet</div>';
    }

    $('#dash-skills').textContent = state.user ? (state.user.skillsCount || '—') : '—';
    $('#dash-activities').textContent = activities ? activities.length : 0;
  }

  /* ================= Projects ================= */
  async function renderProjects() {
    const list = $('#projects-list');
    const projects = await api('/api/projects');
    if (!list || !projects) return;
    list.innerHTML = projects.map(p => `
      <article class="project-card">
        <div class="project-badge">${escapeHtml(p.status)}</div>
        <div class="project-title">${escapeHtml(p.title)}</div>
        <div class="project-sub">${escapeHtml(p.category)} · ${escapeHtml(p.technologies || '')}</div>
        <div class="project-desc">${escapeHtml(p.description)}</div>
        <div class="project-meta"><span>Started ${p.start_date || '—'}</span>${p.completion_date ? ' · Completed ' + p.completion_date : ''}</div>
        <div class="project-actions">
          ${p.github_url ? `<a href="${p.github_url}" target="_blank" class="chip"><i class="fa fa-github"></i> GitHub</a>` : ''}
          ${p.live_url ? `<a href="${p.live_url}" target="_blank" class="chip"><i class="fa fa-external-link-alt"></i> Live</a>` : ''}
          <button class="chip" onclick="appEditProject(${p.id})"><i class="fa fa-pen"></i> Edit</button>
          <button class="chip chip-del" onclick="appDeleteProject(${p.id})"><i class="fa fa-trash"></i> Delete</button>
        </div>
      </article>
    `).join('');
  }

  window.appEditProject = async function (id) {
    const p = await api('/api/projects/' + id);
    if (!p) return;
    $('#pid').value = p.id;
    $('#p-title').value = p.title || '';
    $('#p-desc').value = p.description || '';
    $('#p-category').value = p.category || '';
    $('#p-tech').value = p.technologies || '';
    $('#p-status').value = p.status || '';
    $('#p-start').value = p.start_date || '';
    $('#p-complete').value = p.completion_date || '';
    $('#p-github').value = p.github_url || '';
    $('#p-live').value = p.live_url || '';
    $('#p-docs').value = p.docs_url || '';
    $('#p-team').value = p.team_members || '';
    $('#p-milestones').value = p.milestones || '';
    $('#p-image').value = p.image_url || '';
    openModal('Edit Project', $('#project-modal-body').innerHTML);
  };
  window.appDeleteProject = async function (id) {
    if (!confirm('Delete this project?')) return;
    await api('/api/projects/' + id, { method: 'DELETE' });
    renderProjects(); renderDashboard();
  };

  async function submitProject() {
    const id = $('#pid').value;
    const body = {
      title: $('#p-title').value, description: $('#p-desc').value, category: $('#p-category').value,
      technologies: $('#p-tech').value, status: $('#p-status').value, start_date: $('#p-start').value,
      completion_date: $('#p-complete').value, github_url: $('#p-github').value, live_url: $('#p-live').value,
      docs_url: $('#p-docs').value, team_members: $('#p-team').value, milestones: $('#p-milestones').value,
      image_url: $('#p-image').value
    };
    if (id) await api('/api/projects/' + id, { method: 'PUT', body: JSON.stringify(body) });
    else await api('/api/projects', { method: 'POST', body: JSON.stringify(body) });
    closeModal();
    renderProjects(); renderDashboard();
    showToast('<i class="fa fa-circle-check"></i> Project saved');
  }

  /* ================= Achievements ================= */
  async function renderAchievements() {
    const list = $('#achievements-list');
    const achievements = await api('/api/achievements');
    if (!list || !achievements) return;
    list.innerHTML = achievements.map(a => `
      <article class="project-card grad-warm">
        <div class="project-badge">${escapeHtml(a.category)}</div>
        <div class="project-title">${escapeHtml(a.competition)}</div>
        <div class="project-sub">${escapeHtml(a.team || '—')} · ${escapeHtml(a.event_date || '—')}</div>
        <div class="project-desc">${escapeHtml(a.description)}</div>
        <div class="project-meta"><strong>Rank:</strong> ${escapeHtml(a.rank)} &nbsp;·&nbsp; <strong>Score:</strong> ${escapeHtml(a.score)}</div>
        <div class="project-actions">
          <button class="chip" onclick="appEditAchievement(${a.id})"><i class="fa fa-pen"></i> Edit</button>
          <button class="chip chip-del" onclick="appDeleteAchievement(${a.id})"><i class="fa fa-trash"></i> Delete</button>
        </div>
      </article>
    `).join('');
  }

  window.appEditAchievement = async function (id) {
    const a = await api('/api/achievements/' + id);
    if (!a) return;
    $('#aid').value = a.id;
    $('#a-competition').value = a.competition || '';
    $('#a-rank').value = a.rank || '';
    $('#a-score').value = a.score || '';
    $('#a-team').value = a.team || '';
    $('#a-date').value = a.event_date || '';
    $('#a-desc').value = a.description || '';
    $('#a-category').value = a.category || '';
    $('#a-proof').value = a.proof_url || '';
    openModal('Edit Achievement', $('#achievement-modal-body').innerHTML);
  };
  window.appDeleteAchievement = async function (id) {
    if (!confirm('Delete this achievement?')) return;
    await api('/api/achievements/' + id, { method: 'DELETE' });
    renderAchievements(); renderDashboard();
  };

  async function submitAchievement() {
    const id = $('#aid').value;
    const body = {
      competition: $('#a-competition').value, rank: $('#a-rank').value, score: $('#a-score').value,
      team: $('#a-team').value, event_date: $('#a-date').value, description: $('#a-desc').value,
      category: $('#a-category').value, proof_url: $('#a-proof').value
    };
    if (id) await api('/api/achievements/' + id, { method: 'PUT', body: JSON.stringify(body) });
    else await api('/api/achievements', { method: 'POST', body: JSON.stringify(body) });
    closeModal();
    renderAchievements(); renderDashboard();
    showToast('<i class="fa fa-circle-check"></i> Achievement saved');
  }

  /* ================= Skills ================= */
  async function renderSkills() {
    const list = $('#skills-list');
    const skills = await api('/api/skills');
    if (!list || !skills) return;
    const byCat = {};
    skills.forEach(s => { (byCat[s.category || 'General'] = byCat[s.category || 'General'] || []).push(s); });
    list.innerHTML = Object.entries(byCat).map(([cat, items]) => `
      <div class="skill-group"><h4>${escapeHtml(cat)}</h4>
        <div class="skill-tags">${items.map(s => `<span class="skill-tag" onclick="appDeleteSkill(${s.id})">${escapeHtml(s.name)} <i class="fa fa-times"></i></span>`).join('')}</div>
      </div>
    `).join('');
    $('#skill-tags-input').innerHTML = '';
  }

  window.appDeleteSkill = async function (id) {
    await api('/api/skills/' + id, { method: 'DELETE' });
    renderSkills();
  };

  async function submitSkill() {
    const name = $('#skill-name').value.trim();
    const cat = $('#skill-cat').value || 'General';
    if (!name) return;
    await api('/api/skills', { method: 'POST', body: JSON.stringify({ name, category: cat }) });
    $('#skill-name').value = '';
    renderSkills();
  }

  /* ================= Activities ================= */
  async function renderActivities() {
    const list = $('#activities-list');
    const activities = await api('/api/activities');
    if (!list || !activities) return;
    list.innerHTML = activities.map(a => `
      <article class="project-card grad-blue">
        <div class="project-badge">${a.date || '—'}</div>
        <div class="project-title">${escapeHtml(a.title)}</div>
        <div class="project-desc">${escapeHtml(a.description)}</div>
        <div class="project-actions">
          <button class="chip chip-del" onclick="appDeleteActivity(${a.id})"><i class="fa fa-trash"></i> Delete</button>
        </div>
      </article>
    `).join('');
  }

  window.appDeleteActivity = async function (id) {
    if (!confirm('Delete this activity?')) return;
    await api('/api/activities/' + id, { method: 'DELETE' });
    renderActivities(); renderDashboard();
  };

  async function submitActivity() {
    const body = {
      title: $('#act-title').value, description: $('#act-desc').value, date: $('#act-date').value,
      image_url: $('#act-image').value, docs_url: $('#act-docs').value
    };
    await api('/api/activities', { method: 'POST', body: JSON.stringify(body) });
    document.getElementById("activity-form").reset();
    renderActivities(); renderDashboard();
    showToast('<i class="fa fa-circle-check"></i> Activity added');
  }

  /* ================= Profile ================= */
  async function renderProfile() {
    const u = state.user;
    $('#pf-name').value = u.name || '';
    $('#pf-reg').value = u.regNo || '';
    $('#pf-dept').value = u.department || '';
    $('#pf-batch').value = u.batch || '';
    $('#pf-sem').value = u.semester || '';
    $('#pf-section').value = u.section || '';
    $('#pf-email').value = u.email || '';
    $('#pf-phone').value = u.phone || '';
    $('#pf-dob').value = u.dob || '';
    $('#pf-gender').value = u.gender || '';
    $('#pf-address').value = u.address || '';
    $('#pf-father').value = u.father_name || '';
    $('#pf-mother').value = u.mother_name || '';
    $('#pf-advisor').value = u.faculty_advisor || '';
    $('#pf-cgpa').value = u.cgpa || '';
    $('#pf-role').textContent = (u.role || 'student').toUpperCase();
  }

  async function submitProfile() {
    const body = {
      name: $('#pf-name').value, email: $('#pf-email').value, department: $('#pf-dept').value,
      batch: $('#pf-batch').value, semester: $('#pf-sem').value, section: $('#pf-section').value,
      phone: $('#pf-phone').value, dob: $('#pf-dob').value, gender: $('#pf-gender').value,
      address: $('#pf-address').value, father_name: $('#pf-father').value,
      mother_name: $('#pf-mother').value, faculty_advisor: $('#pf-advisor').value, cgpa: $('#pf-cgpa').value
    };
    await api('/api/profile', { method: 'PUT', body: JSON.stringify(body) });
    const u = await api('/api/profile');
    state.user = u;
    renderUserMeta();
    showToast('<i class="fa fa-circle-check"></i> Profile updated');
  }

  /* ================= Students directory ================= */
  async function renderStudents() {
    const list = $('#students-list');
    const students = await api('/api/students');
    if (!list || !students) return;
    list.innerHTML = students.map(s => `
      <div class="student-card grad-purple" onclick="appViewStudent(${s.id})">
        <div class="avatar">${((s.name || 'S').split(' ').map(n => n[0]).join('')).toUpperCase()}</div>
        <div><div style="font-weight:600">${escapeHtml(s.name)}</div><div style="font-size:12px;opacity:.8">${s.reg_no} · ${s.department}</div></div>
        <div style="font-size:12px;opacity:.7">Sem ${s.semester} · Sec ${s.section}</div>
      </div>
    `).join('');
  }

  window.appViewStudent = async function (id) {
    const u = await api('/api/students/' + id);
    if (!u) return;
    const projects = (u.projects || []).map(p => `<li>${escapeHtml(p.title)} (${p.status})</li>`).join('');
    const ach = (u.achievements || []).map(a => `<li>${escapeHtml(a.competition)} — ${escapeHtml(a.rank)}</li>`).join('');
    const skills = (u.skills || []).map(s => `<span class="skill-tag">${escapeHtml(s.name)}</span>`).join('');
    openModal(u.name, `
      <div style="display:flex;gap:16px;align-items:flex-start">
        <div class="avatar big">${((u.name || 'S').split(' ').map(n => n[0]).join('')).toUpperCase()}</div>
        <div>
          <div style="font-weight:700">${escapeHtml(u.name)}</div>
          <div style="font-size:12px;opacity:.8">${u.reg_no} · ${u.department}</div>
          <div style="font-size:12px;opacity:.7">Batch ${u.batch} · Sem ${u.semester} · Sec ${u.section}</div>
        </div>
      </div>
      <h4 style="margin-top:14px">Projects</h4><ul style="margin:4px 0">${projects || '<li style="opacity:.6">None</li>'}</ul>
      <h4 style="margin-top:14px">Achievements</h4><ul style="margin:4px 0">${ach || '<li style="opacity:.6">None</li>'}</ul>
      <h4 style="margin-top:14px">Skills</h4><div style="margin:4px 0">${skills || '<span style="opacity:.6">None</span>'}</div>
    `);
  }

  /* ================= Admin ================= */
  async function renderAdmin() {
    const students = await api('/api/admin/students');
    const list = $('#admin-students-list');
    if (!list || !students) return;
    list.innerHTML = students.map(s => `
      <div class="admin-row grad-navy">
        <div><div style="font-weight:600">${escapeHtml(s.name)}</div><div style="font-size:12px;opacity:.8">${s.reg_no} · ${s.department}</div></div>
        <div style="font-size:12px">Sem ${s.semester} · Sec ${s.section}</div>
        <div class="admin-actions">
          <span class="chip ${s.is_active ? 'grad-teal' : 'grad-pink'}">${s.is_active ? 'Active' : 'Inactive'}</span>
          <button class="chip" onclick="appToggleStudent(${s.id}, ${s.is_active})"><i class="fa fa-${s.is_active ? 'fa-user-slash' : 'fa-user-check'}"></i></button>
          <button class="chip chip-del" onclick="appResetPassword(${s.id})"><i class="fa fa-key"></i> Reset</button>
        </div>
      </div>
    `).join('');
  }

  window.appToggleStudent = async function (id, active) {
    await api('/api/admin/students/' + id + '/toggle', { method: 'POST' });
    renderAdmin();
  };
  window.appResetPassword = async function (id) {
    const data = await api('/api/admin/students/' + id + '/reset-password', { method: 'POST' });
    if (data) showToast('<i class="fa fa-key"></i> New temp password: ' + data.tempPassword + ' (shown once)');
  };

  async function submitAdmin() {
    const body = {
      regNo: $('#admin-reg').value, name: $('#admin-name').value, department: $('#admin-dept').value,
      batch: $('#admin-batch').value, semester: $('#admin-sem').value, section: $('#admin-sec').value,
      email: $('#admin-email').value
    };
    try {
      const data = await api('/api/admin/students', { method: 'POST', body: JSON.stringify(body) });
      showToast('<i class="fa fa-key"></i> Created. Temp password: ' + data.tempPassword);
      document.getElementById("admin-form").reset();
      renderAdmin();
    } catch (err2) { showToast('<i class="fa fa-circle-exclamation"></i> ' + (err2.message || 'Failed')); }
  }

  /* ================= Escape ================= */
  function escapeHtml(t) {
    if (t == null) return '';
    return String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  /* ================= Global delegated events ================= */
  function initDelegatedEvents() {
    document.addEventListener('click', (e) => {
      const pageBtn = e.target.closest('[data-page]');
      if (pageBtn) { showPage(pageBtn.dataset.page); return; }
      if (e.target.closest('#logout-btn') || e.target.closest('#logout-btn-side')) { doLogout(); return; }
      if (e.target.closest('#notif-btn')) { toggleNotif(); return; }
      if (e.target.closest('#user-pill-btn')) { toggleUserDropdown(); return; }
      if (e.target.closest('#hamburger-btn')) { toggleSidebar(); return; }
      if (e.target.closest('#scrim')) { closeSidebar(); return; }
      if (e.target.closest('#theme-toggle') || e.target.closest('#theme-toggle-login') || e.target.closest('#theme-toggle-login-cpw')) { toggleTheme(); return; }
      if (e.target.closest('#modal-close-btn')) { closeModal(); return; }
      if (e.target === $('#modal')) { closeModal(); return; }
      if (!e.target.closest('.user-pill') && !e.target.closest('.user-dropdown')) closeUserDropdown();
      if (!e.target.closest('#notif-btn') && !e.target.closest('.notif-panel')) closeNotif();
    });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeModal(); closeNotif(); closeUserDropdown(); closeSidebar(); } });
    document.addEventListener('submit', (e) => {
      const f = e.target;
      if (f && f.id === 'project-form') { e.preventDefault(); submitProject(); }
      if (f && f.id === 'achievement-form') { e.preventDefault(); submitAchievement(); }
      if (f && f.id === 'activity-form') { e.preventDefault(); submitActivity(); }
      if (f && f.id === 'skill-form') { e.preventDefault(); submitSkill(); }
      if (f && f.id === 'admin-form') { e.preventDefault(); submitAdmin(); }
      if (f && f.id === 'profile-form') { e.preventDefault(); submitProfile(); }
    });
  }

  /* ================= Boot ================= */
  document.addEventListener('DOMContentLoaded', () => {
    initTheme();
    initLogin();
    initDelegatedEvents();
    const token = getToken();
    if (token) enterApp();
  });
})();


