(function () {
  'use strict';

  /* ---------------- Shorthand ---------------- */
  const $ = (sel, ctx) => (ctx || document).querySelector(sel);
  const $$ = (sel, ctx) => Array.from((ctx || document).querySelectorAll(sel));

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function httpUrl(u) { return /^https?:\/\//i.test(u || '') ? u : null; }
  function getCookie(name) {
    const m = document.cookie.match('(^|;)\\s*' + name + '\\s*=\\s*([^;]+)');
    return m ? decodeURIComponent(m.pop()) : '';
  }

  /* ---------------- API helper ---------------- */
  async function api(method, url, body) {
    const opts = { method, credentials: 'include', headers: {} };
    if (method !== 'GET') {
      const csrf = getCookie('csrf_token');
      if (csrf) opts.headers['X-CSRF-Token'] = csrf;
    }
    if (body instanceof FormData) {
      opts.body = body;
    } else if (body !== undefined) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    const res = await fetch(url, opts);
    let data = null;
    try { data = await res.json(); } catch (e) { /* no body */ }
    if (!res.ok) {
      const err = new Error((data && data.error) || ('HTTP ' + res.status));
      err.status = res.status;
      throw err;
    }
    return data;
  }
  async function ensureCsrf() {
    if (getCookie('csrf_token')) return;
    try { await api('GET', '/api/csrf-token'); } catch (e) { /* ignore */ }
  }
  window.__api = api; // used by the change-requests / certificates modules below

  let ME = null;
  let PROJECTS = [], ACHIEVEMENTS = [], ACTIVITIES = [], SKILLS = [];
  let ADMIN_STUDENTS = [];

  /* =========================================================================
     Toast
     ========================================================================= */
  function showToast(html) {
    const t = $('#toast');
    t.innerHTML = html;
    t.classList.add('show');
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => t.classList.remove('show'), 3000);
  }

  /* =========================================================================
     Theme (light / dark)
     ========================================================================= */
  function setTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    try { localStorage.setItem('siet-theme', theme); } catch (err) { /* storage unavailable */ }
    const icon = theme === 'dark' ? 'fa-sun' : 'fa-moon';
    $$('#theme-toggle i, #theme-toggle-login i').forEach(i => { i.className = 'fa ' + icon; });
  }
  function toggleTheme() {
    const current = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
    setTheme(current === 'dark' ? 'light' : 'dark');
  }
  function initTheme() {
    let saved = null;
    try { saved = localStorage.getItem('siet-theme'); } catch (err) { /* storage unavailable */ }
    const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    setTheme(saved || (prefersDark ? 'dark' : 'light'));
  }

  /* =========================================================================
     Login / session
     ========================================================================= */
  function togglePasswordVisibility() {
    const input = $('#login-pass');
    const icon = $('#pw-toggle i');
    const willShow = input.type === 'password';
    input.type = willShow ? 'text' : 'password';
    icon.className = willShow ? 'fa fa-eye-slash' : 'fa fa-eye';
    $('#pw-toggle').setAttribute('aria-label', willShow ? 'Hide password' : 'Show password');
  }

  function enterApp() {
    $('#login-screen').style.display = 'none';
    $('#main-ui').style.display = 'flex';
    $('#app-layout').style.display = 'flex';
  }

  async function afterLogin(user) {
    ME = user;
    await ensureCsrf();
    document.body.classList.toggle('is-admin', ME.role === 'admin');
    document.body.dataset.reg = ME.regNo;
    enterApp();
    const nameEl = $('.user-meta strong');
    if (nameEl) nameEl.textContent = ME.name;
    const subEl = $('.user-meta span');
    if (subEl) subEl.textContent = (ME.department || '') + (ME.section ? ' · Sem ' + (ME.semester || '') : '');
    $$('.top-bar .avatar, .profile-av').forEach(a => { a.textContent = initials(ME.name); });
    const adminNav = $('#nav-admin-side');
    if (adminNav) adminNav.style.display = ME.role === 'admin' ? '' : 'none';
    buildCalendar();
    showPage(ME.mustChangePassword ? 'profile' : 'dashboard');
  }

  function initials(name) {
    return (name || '').split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase() || '—';
  }

  function initLogin() {
    const form = $('#login-form');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const regNo = $('#login-user').value.trim();
      const password = $('#login-pass').value;
      const err = $('#login-err');
      err.classList.remove('show');
      try {
        const res = await api('POST', '/api/auth/login', { regNo, password });
        await afterLogin(res.user);
      } catch (ex) {
        $('#login-err span').textContent = ex.message === 'account temporarily locked'
          ? 'Too many attempts — try again in a few minutes.'
          : (ex.message === 'account deactivated' ? 'This account has been deactivated.' : 'Invalid register number or password. Please try again.');
        err.classList.add('show');
      }
    });

    const pwToggle = $('#pw-toggle');
    pwToggle.addEventListener('click', togglePasswordVisibility);
    pwToggle.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); togglePasswordVisibility(); }
    });
  }

  async function doLogout() {
    try { await api('POST', '/api/auth/logout'); } catch (e) { /* ignore */ }
    ME = null;
    $('#main-ui').style.display = 'none';
    $('#app-layout').style.display = 'none';
    $('#login-screen').style.display = 'grid';
    $('#login-pass').value = '';
    $('#login-err').classList.remove('show');
    document.body.classList.remove('is-admin');
    closeSidebar();
    closeNotif();
    closeUserDropdown();
  }

  /* =========================================================================
     Page navigation
     ========================================================================= */
  function showPage(name) {
    if (ME && ME.mustChangePassword && name !== 'profile') {
      showToast('<i class="fa fa-triangle-exclamation"></i> Please set a new password first');
      name = 'profile';
    }
    const target = $('#page-' + name);
    if (!target) return;
    $$('.page').forEach(p => p.classList.remove('active'));
    target.classList.add('active');
    $$('.nav-item[data-page]').forEach(n => n.classList.toggle('active', n.dataset.page === name));
    closeNotif();
    closeUserDropdown();
    closeSidebar();
    window.scrollTo({ top: 0, behavior: 'smooth' });
    loadPageData(name);
  }

  function loadPageData(name) {
    if (!ME) return;
    if (name === 'profile') { loadProfile(); if (ME.mustChangePassword) renderMustChangePassword(); }
    else if (name === 'projects') loadProjects();
    else if (name === 'achievements') loadAchievements();
    else if (name === 'skills') loadSkills();
    else if (name === 'activities') loadActivities();
    else if (name === 'students') loadDirectory();
    else if (name === 'admin' && ME.role === 'admin') loadAdminStudents();
  }

  /* =========================================================================
     Notifications panel / user dropdown / mobile sidebar (unchanged UI chrome)
     ========================================================================= */
  function toggleNotif() {
    const panel = $('#notif-panel');
    const opening = !panel.classList.contains('open');
    panel.classList.toggle('open');
    closeUserDropdown();
    if (opening) markNotificationsRead();
  }
  function closeNotif() { $('#notif-panel').classList.remove('open'); }
  function markNotificationsRead() {
    $$('.notif-item.unread').forEach(n => n.classList.remove('unread'));
    const dot = $('#notif-dot');
    if (dot) dot.style.display = 'none';
  }
  function toggleUserDropdown() { $('#user-dropdown').classList.toggle('open'); closeNotif(); }
  function closeUserDropdown() { $('#user-dropdown').classList.remove('open'); }
  function toggleSidebar() { $('#sidebar').classList.toggle('open'); $('#scrim').classList.toggle('show'); }
  function closeSidebar() { $('#sidebar').classList.remove('open'); $('#scrim').classList.remove('show'); }

  /* =========================================================================
     Modal (modal-body is for read-only info popups; crud-forms holds the
     persistent Project/Achievement/Activity/Skill forms so one never wipes
     out the other)
     ========================================================================= */
  function openModal(title, bodyHtml) {
    $$('#crud-forms form').forEach(f => f.style.display = 'none');
    $$('.modal-actions .save-btn').forEach(b => b.style.display = 'none');
    $('#modal-title').textContent = title;
    $('#modal-body').innerHTML = bodyHtml;
    $('#modal').classList.add('open');
    document.body.style.overflow = 'hidden';
    $('#modal-close-btn').focus();
  }
  function showModalForm(formId, saveBtnId, title) {
    $('#modal-body').innerHTML = '';
    $('#modal-title').textContent = title;
    $$('#crud-forms form').forEach(f => f.style.display = (f.id === formId ? '' : 'none'));
    $$('.modal-actions .save-btn').forEach(b => b.style.display = (b.id === saveBtnId ? '' : 'none'));
    $('#modal').classList.add('open');
    document.body.style.overflow = 'hidden';
  }
  function closeModal() {
    $('#modal').classList.remove('open');
    document.body.style.overflow = '';
  }
  window.closeModal = closeModal; // the Cancel button uses an inline onclick

  function openSubjectModal(subjectKey) {
    const s = SUBJECT_INFO[subjectKey];
    if (!s) return;
    const body =
      '<p><strong>Course Code:</strong> <span class="mono">' + esc(s.code) + '</span> &nbsp;·&nbsp; <strong>Department:</strong> ' + esc(s.dept) + '</p>' +
      '<p><strong>Faculty:</strong> ' + esc(s.prof) + '</p>' +
      '<p><strong>Units Covered:</strong> ' + esc(s.units) + '</p>' +
      '<p><strong>Reference Book:</strong> ' + esc(s.ref) + '</p>' +
      '<p><strong>Your Attendance:</strong> <span style="color:var(--green-600);font-weight:700">' + esc(s.att) + '</span></p>' +
      '<button type="button" class="modal-cta" data-goto="materials" data-close-modal>View Study Materials →</button>';
    openModal(s.name, body);
  }

  /* =========================================================================
     Study materials (static demo content — no backend endpoint for this yet)
     ========================================================================= */
  const state = { materialsFilter: 'all' };
  function setMaterialsTab(el) {
    $$('.subj-tab').forEach(t => t.classList.remove('active'));
    el.classList.add('active');
    state.materialsFilter = el.dataset.subj;
    filterMaterials();
  }
  function filterMaterials() {
    const q = ($('#mat-search').value || '').trim().toLowerCase();
    const subj = state.materialsFilter;
    let visibleCount = 0;
    $$('.mat-card').forEach(card => {
      const matchesSubj = subj === 'all' || card.dataset.subj === subj || card.dataset.subj === 'all';
      const matchesSearch = !q || card.innerText.toLowerCase().includes(q);
      const visible = matchesSubj && matchesSearch;
      card.style.display = visible ? '' : 'none';
      if (visible) visibleCount++;
    });
    $('#mat-empty').style.display = visibleCount === 0 ? 'block' : 'none';
  }
  function downloadMaterial(name) { showToast('<i class="fa fa-download"></i> Downloading: ' + esc(name)); }

  /* =========================================================================
     Assignments / Fees (static demo content — no backend endpoint for this yet)
     ========================================================================= */
  function submitAssignment(id) {
    const card = $('#asgn-' + id);
    if (!card) return;
    const btn = card.querySelector('.submit-btn');
    const confirmEl = card.querySelector('.submit-confirm');
    const badge = card.querySelector('.badge');
    if (!btn || btn.disabled) return;
    btn.disabled = true;
    btn.textContent = 'Submitting…';
    setTimeout(() => {
      btn.style.display = 'none';
      if (confirmEl) confirmEl.classList.add('show');
      if (badge) { badge.className = 'badge b-green'; badge.textContent = 'Submitted'; }
      card.classList.add('done');
      showToast('<i class="fa fa-circle-check"></i> Assignment submitted successfully');
    }, 1100);
  }
  function toggleNotice(el) { el.classList.toggle('expanded'); }
  function payFee(btn) {
    const label = btn.dataset.fee || 'Fee';
    if (btn.disabled) return;
    btn.textContent = 'Processing…';
    btn.disabled = true;
    setTimeout(() => {
      btn.innerHTML = '<i class="fa fa-check"></i> Paid';
      btn.className = 'pay-btn paid';
      showToast('<i class="fa fa-circle-check"></i> Payment successful: ' + esc(label));
    }, 1400);
  }

  /* =========================================================================
     Profile (real API)
     ========================================================================= */
  async function loadProfile() {
    let p;
    try { p = await api('GET', '/api/profile'); } catch (e) { showToast('Could not load profile'); return; }
    $('#pf-name-display').textContent = p.name || ME.regNo;
    $('#pf-regline').textContent = 'Register No. ' + p.reg_no + (p.department ? ' · ' + p.department : '') + (p.section ? ' — Section ' + p.section : '');
    $('#pf-emailline').textContent = p.email || '';
    $('#pf-avatar').textContent = initials(p.name);
    $('#pf-name').value = p.name || '';
    $('#pf-father').value = p.father_name || '';
    $('#pf-mother').value = p.mother_name || '';
    $('#pf-dob').value = p.dob || '';
    $('#pf-gender').value = p.gender || '';
    $('#pf-mobile').value = p.phone || '';
    $('#pf-addr').value = p.address || '';
    $('#pf-email').value = p.email || '';
    $('#pf-regno-view').textContent = p.reg_no || '—';
    $('#pf-dept-view').textContent = p.department || '—';
    $('#pf-batch-view').textContent = p.batch || '—';
    $('#pf-sem-view').textContent = p.semester || '—';
    $('#pf-section-view').textContent = p.section || '—';
    $('#pf-cgpa-view').textContent = (p.cgpa != null && p.cgpa !== '') ? (p.cgpa + ' / 10') : '—';
    $('#pf-advisor-view').textContent = p.faculty_advisor || '—';
  }
  async function saveProfile() {
    const body = {
      name: $('#pf-name').value.trim(),
      email: $('#pf-email').value.trim(),
      phone: $('#pf-mobile').value.trim(),
      dob: $('#pf-dob').value.trim(),
      gender: $('#pf-gender').value.trim(),
      address: $('#pf-addr').value.trim(),
      father_name: $('#pf-father').value.trim(),
      mother_name: $('#pf-mother').value.trim(),
    };
    try {
      await api('PUT', '/api/profile', body);
      showToast('<i class="fa fa-circle-check"></i> Profile updated successfully');
      loadProfile();
    } catch (e) { showToast('<i class="fa fa-circle-exclamation"></i> ' + esc(e.message)); }
  }
  function renderMustChangePassword() {
    const page = $('#page-profile');
    if (!page || $('#mcp-card')) return;
    const card = document.createElement('div');
    card.className = 'card';
    card.id = 'mcp-card';
    card.innerHTML =
      '<div class="card-hdr"><h3><i class="fa fa-key" style="color:var(--gold-600)"></i> Set a new password</h3></div>' +
      '<div class="info-row"><label for="mcp-current">Current (temporary) password</label><input type="password" id="mcp-current" class="edit-field"/></div>' +
      '<div class="info-row"><label for="mcp-new">New password (min 8 characters)</label><input type="password" id="mcp-new" class="edit-field"/></div>' +
      '<div class="info-row"><label></label><button type="button" class="save-btn" id="mcp-save">Update Password</button></div>';
    page.prepend(card);
    $('#mcp-save').addEventListener('click', async () => {
      try {
        await api('POST', '/api/auth/change-password', {
          currentPassword: $('#mcp-current').value,
          newPassword: $('#mcp-new').value,
        });
        showToast('<i class="fa fa-circle-check"></i> Password updated successfully');
        ME.mustChangePassword = false;
        card.remove();
      } catch (e) { showToast('<i class="fa fa-circle-exclamation"></i> ' + esc(e.message)); }
    });
  }

  /* =========================================================================
     Projects / Achievements / Activities / Skills (real API, owner-or-admin)
     ========================================================================= */
  function toolbar(addId, addLabel) {
    return '<div style="display:flex;justify-content:flex-end;margin-bottom:12px"><button class="ab" id="' + addId + '" type="button">+ ' + addLabel + '</button></div>';
  }
  function cardActions(kind, id) {
    return '<div style="display:flex;gap:6px;flex-shrink:0">' +
      '<button class="ab" data-edit-' + kind + '="' + id + '" type="button" title="Edit"><i class="fa fa-pen"></i></button>' +
      '<button class="ab" data-del-' + kind + '="' + id + '" type="button" title="Delete" style="background:#c23b2c">×</button></div>';
  }

  async function loadProjects() {
    try { PROJECTS = await api('GET', '/api/projects'); } catch (e) { showToast('Could not load projects'); return; }
    const list = $('#projects-list');
    const cards = PROJECTS.map(p => {
      const techs = (p.technologies || '').split(',').map(t => t.trim()).filter(Boolean)
        .map(t => '<span class="chip">' + esc(t) + '</span>').join('');
      const gh = httpUrl(p.github_url), live = httpUrl(p.live_url);
      return '<div class="entity-card grad-purple"><div class="entity-top"><div><h3 class="entity-title">' + esc(p.title) +
        '</h3><p class="entity-sub">' + esc(p.category || '') + (p.status ? ' · ' + esc(p.status) : '') + '</p></div>' +
        cardActions('project', p.id) + '</div>' +
        (p.description ? '<p class="entity-desc">' + esc(p.description) + '</p>' : '') +
        (techs ? '<div class="chip-row">' + techs + '</div>' : '') +
        (p.milestones ? '<p class="entity-desc" style="font-size:12px"><strong>Milestones:</strong> ' + esc(p.milestones) + '</p>' : '') +
        '<div class="entity-links">' +
        (gh ? '<a href="' + esc(gh) + '" target="_blank" rel="noopener"><i class="fa-brands fa-github"></i> Code</a>' : '') +
        (live ? ' <a href="' + esc(live) + '" target="_blank" rel="noopener">Live Demo</a>' : '') +
        '</div></div>';
    }).join('');
    list.innerHTML = toolbar('add-project-btn', 'Add Project') + (PROJECTS.length ? cards : '<p class="ph">No projects yet.</p>');
  }
  function fillProjectForm(p) {
    $('#pid').value = p ? p.id : '';
    $('#p-title').value = p ? p.title || '' : '';
    $('#p-desc').value = p ? p.description || '' : '';
    $('#p-category').value = p ? p.category || '' : '';
    $('#p-tech').value = p ? p.technologies || '' : '';
    $('#p-status').value = p ? p.status || '' : '';
    $('#p-start').value = p ? p.start_date || '' : '';
    $('#p-complete').value = p ? p.completion_date || '' : '';
    $('#p-github').value = p ? p.github_url || '' : '';
    $('#p-live').value = p ? p.live_url || '' : '';
    $('#p-docs').value = p ? p.docs_url || '' : '';
    $('#p-team').value = p ? p.team_members || '' : '';
    $('#p-milestones').value = p ? p.milestones || '' : '';
    $('#p-image').value = p ? p.image_url || '' : '';
  }
  function openProjectForm(id) {
    const p = id ? PROJECTS.find(x => String(x.id) === String(id)) : null;
    fillProjectForm(p);
    showModalForm('project-form', 'modal-save-project', p ? 'Edit Project' : 'Add Project');
  }

  async function loadAchievements() {
    try { ACHIEVEMENTS = await api('GET', '/api/achievements'); } catch (e) { showToast('Could not load achievements'); return; }
    const list = $('#achievements-list');
    const cards = ACHIEVEMENTS.map(a => {
      const proof = httpUrl(a.proof_url);
      return '<div class="entity-card grad-pink"><div class="entity-top"><div><h3 class="entity-title"><i class="fa fa-medal" style="color:var(--gold-600);margin-right:7px"></i>' +
        esc(a.competition) + '</h3><p class="entity-sub">' + esc(a.rank || '') + (a.score ? ' · ' + esc(a.score) + ' pts' : '') +
        (a.team ? ' · ' + esc(a.team) : '') + (a.event_date ? ' · ' + esc(a.event_date) : '') + '</p></div>' +
        cardActions('achievement', a.id) + '</div>' +
        (a.description ? '<p class="entity-desc">' + esc(a.description) + '</p>' : '') +
        '<div class="chip-row">' + (a.category ? '<span class="chip">' + esc(a.category) + '</span>' : '') +
        (a.rank ? '<span class="chip">' + esc(a.rank) + '</span>' : '') + '</div>' +
        (proof ? '<div class="entity-links"><a href="' + esc(proof) + '" target="_blank" rel="noopener">Proof / Certificate</a></div>' : '') +
        '</div>';
    }).join('');
    list.innerHTML = toolbar('add-achievement-btn', 'Add Achievement') + (ACHIEVEMENTS.length ? cards : '<p class="ph">No achievements yet.</p>');
  }
  function fillAchievementForm(a) {
    $('#aid').value = a ? a.id : '';
    $('#a-competition').value = a ? a.competition || '' : '';
    $('#a-rank').value = a ? a.rank || '' : '';
    $('#a-score').value = a ? a.score || '' : '';
    $('#a-team').value = a ? a.team || '' : '';
    $('#a-date').value = a ? a.event_date || '' : '';
    $('#a-desc').value = a ? a.description || '' : '';
    $('#a-category').value = a ? a.category || '' : '';
    $('#a-proof').value = a ? a.proof_url || '' : '';
  }
  function openAchievementForm(id) {
    const a = id ? ACHIEVEMENTS.find(x => String(x.id) === String(id)) : null;
    fillAchievementForm(a);
    showModalForm('achievement-form', 'modal-save-achievement', a ? 'Edit Achievement' : 'Add Achievement');
  }

  async function loadActivities() {
    try { ACTIVITIES = await api('GET', '/api/activities'); } catch (e) { showToast('Could not load activities'); return; }
    const list = $('#activities-list');
    const cards = ACTIVITIES.map(a => {
      const doc = httpUrl(a.docs_url);
      return '<div class="entity-card grad-blue"><div class="entity-top"><div><h3 class="entity-title">' + esc(a.title) +
        '</h3><p class="entity-sub">' + esc(a.date || '') + '</p></div>' + cardActions('activity', a.id) + '</div>' +
        (a.description ? '<p class="entity-desc">' + esc(a.description) + '</p>' : '') +
        (doc ? '<div class="entity-links"><a href="' + esc(doc) + '" target="_blank" rel="noopener">Document</a></div>' : '') +
        '</div>';
    }).join('');
    list.innerHTML = toolbar('add-activity-btn', 'Add Activity') + (ACTIVITIES.length ? cards : '<p class="ph">No activities yet.</p>');
  }
  function fillActivityForm(a) {
    $('#acid').value = a ? a.id : '';
    $('#act-title').value = a ? a.title || '' : '';
    $('#act-desc').value = a ? a.description || '' : '';
    $('#act-date').value = a ? a.date || '' : '';
    $('#act-image').value = a ? a.image_url || '' : '';
    $('#act-docs').value = a ? a.docs_url || '' : '';
  }
  function openActivityForm(id) {
    const a = id ? ACTIVITIES.find(x => String(x.id) === String(id)) : null;
    fillActivityForm(a);
    showModalForm('activity-form', 'modal-save-activity', a ? 'Edit Activity' : 'Add Activity');
  }

  async function loadSkills() {
    try { SKILLS = await api('GET', '/api/skills'); } catch (e) { showToast('Could not load skills'); return; }
    const groups = {};
    SKILLS.forEach(s => { (groups[s.category || 'General'] = groups[s.category || 'General'] || []).push(s); });
    const html = Object.keys(groups).map(cat =>
      '<div class="sg"><h4>' + esc(cat) + '</h4><div class="chip-row">' +
      groups[cat].map(s => '<span class="chip">' + esc(s.name) + '<button type="button" data-del-skill="' + s.id + '" aria-label="Remove">×</button></span>').join('') +
      '</div></div>'
    ).join('');
    $('#skills-list').innerHTML = toolbar('add-skill-btn', 'Add Skill') + (SKILLS.length ? html : '<p class="ph">No skills added yet.</p>');
  }
  function openSkillForm() {
    $('#skid').value = '';
    $('#sk-name').value = '';
    $('#sk-category').value = '';
    showModalForm('skill-form', 'modal-save-skill', 'Add Skill');
  }

  /* =========================================================================
     Student directory (public, read-only)
     ========================================================================= */
  let dirTimer;
  async function loadDirectory() {
    const box = $('#students-list');
    if (!box.dataset.wired) {
      box.dataset.wired = '1';
      const bar = document.createElement('div');
      bar.className = 'search-bar';
      bar.innerHTML = '<i class="fa fa-search"></i><input type="text" id="dir-search" placeholder="Search by name or register number…"/>';
      box.before(bar);
      $('#dir-search').addEventListener('input', () => { clearTimeout(dirTimer); dirTimer = setTimeout(runDirectorySearch, 250); });
    }
    runDirectorySearch();
  }
  async function runDirectorySearch() {
    const q = ($('#dir-search') ? $('#dir-search').value : '').trim();
    let rows;
    try { rows = await api('GET', '/api/students?q=' + encodeURIComponent(q)); } catch (e) { return; }
    $('#students-list').innerHTML = rows.map(s =>
      '<button type="button" class="sr" data-view-student="' + s.id + '"><strong>' + esc(s.name) + '</strong><span>' +
      esc(s.reg_no) + ' · ' + esc(s.department || '') + '</span></button>'
    ).join('') || '<p class="ph">No students found.</p>';
  }
  async function viewStudent(id) {
    let s;
    try { s = await api('GET', '/api/students/' + id); } catch (e) { showToast('Could not load profile'); return; }
    const projects = (s.projects || []).map(p => '<li>' + esc(p.title) + (p.category ? ' — ' + esc(p.category) : '') + '</li>').join('');
    const achievements = (s.achievements || []).map(a => '<li>' + esc(a.competition) + (a.rank ? ' — ' + esc(a.rank) : '') + '</li>').join('');
    const skills = (s.skills || []).map(k => '<span class="chip">' + esc(k.name) + '</span>').join(' ');
    openModal(s.name, '<p><strong>Register No.:</strong> ' + esc(s.reg_no) + ' &nbsp;·&nbsp; <strong>Dept:</strong> ' + esc(s.department || '') +
      ' &nbsp;·&nbsp; <strong>Batch:</strong> ' + esc(s.batch || '') + '</p>' +
      '<p><strong>Projects</strong></p><ul>' + (projects || '<li>None listed</li>') + '</ul>' +
      '<p><strong>Achievements</strong></p><ul>' + (achievements || '<li>None listed</li>') + '</ul>' +
      (skills ? '<p><strong>Skills</strong></p><div class="chip-row">' + skills + '</div>' : ''));
  }

  /* =========================================================================
     Admin — student accounts
     ========================================================================= */
  async function loadAdminStudents() {
    try { ADMIN_STUDENTS = await api('GET', '/api/admin/students'); } catch (e) { showToast('Could not load students'); return; }
    const rows = ADMIN_STUDENTS.map(s =>
      '<div class="sr" style="cursor:default"><div><strong>' + esc(s.name) + '</strong><span style="margin-left:8px;color:var(--text-faint)">' + esc(s.reg_no) +
      (s.is_active ? '' : ' · <span class="badge b-red">Deactivated</span>') + '</span></div>' +
      '<div style="display:flex;gap:6px;flex-wrap:wrap">' +
      '<button class="ab" type="button" data-manage-student="' + s.id + '">Manage</button>' +
      '<button class="ab" type="button" data-toggle-student="' + s.id + '">' + (s.is_active ? 'Deactivate' : 'Activate') + '</button>' +
      '<button class="ab" type="button" data-reset-student="' + s.id + '">Reset Password</button>' +
      '</div></div>'
    ).join('');
    $('#admin-students-list').innerHTML =
      '<form id="add-student-form" style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:16px">' +
      '<input id="as-regno" placeholder="Register number" required style="padding:8px;border:1px solid var(--line-strong);border-radius:8px;background:var(--surface);color:var(--text)"/>' +
      '<input id="as-name" placeholder="Full name" required style="padding:8px;border:1px solid var(--line-strong);border-radius:8px;background:var(--surface);color:var(--text)"/>' +
      '<input id="as-email" placeholder="Email (optional)" style="padding:8px;border:1px solid var(--line-strong);border-radius:8px;background:var(--surface);color:var(--text)"/>' +
      '<input id="as-dept" placeholder="Department (default ECE)" style="padding:8px;border:1px solid var(--line-strong);border-radius:8px;background:var(--surface);color:var(--text)"/>' +
      '<button class="ab" type="submit">+ Add Student</button></form>' +
      '<div id="admin-new-student-note"></div>' +
      (rows || '<p class="ph">No students yet.</p>');
    $('#add-student-form').addEventListener('submit', async e => {
      e.preventDefault();
      try {
        const res = await api('POST', '/api/admin/students', {
          regNo: $('#as-regno').value.trim(), name: $('#as-name').value.trim(),
          email: $('#as-email').value.trim(), department: $('#as-dept').value.trim() || undefined,
        });
        $('#admin-new-student-note').innerHTML = '<div class="card" style="border-left:4px solid var(--gold-500)"><strong>' +
          esc(res.regNo) + '</strong> created — temporary password: <span class="mono">' + esc(res.tempPassword) +
          '</span> (shown once — share it securely).</div>';
        showToast('<i class="fa fa-circle-check"></i> Student added successfully');
        loadAdminStudents();
      } catch (ex) { showToast('<i class="fa fa-circle-exclamation"></i> ' + esc(ex.message)); }
    });
  }
  async function toggleStudent(id) {
    try { await api('POST', '/api/admin/students/' + id + '/toggle'); showToast('Updated successfully'); loadAdminStudents(); }
    catch (e) { showToast('<i class="fa fa-circle-exclamation"></i> ' + esc(e.message)); }
  }
  async function resetStudentPassword(id) {
    try {
      const res = await api('POST', '/api/admin/students/' + id + '/reset-password');
      $('#admin-manage-panel').innerHTML = '<div class="card" style="border-left:4px solid var(--gold-500)">New temporary password: <span class="mono">' + esc(res.tempPassword) + '</span> (shown once).</div>' + $('#admin-manage-panel').innerHTML;
      showToast('<i class="fa fa-circle-check"></i> Password reset successfully');
    } catch (e) { showToast('<i class="fa fa-circle-exclamation"></i> ' + esc(e.message)); }
  }
  async function manageStudent(id) {
    const s = ADMIN_STUDENTS.find(x => String(x.id) === String(id));
    if (!s) return;
    let portfolio = null;
    try { portfolio = await api('GET', '/api/students/' + id); } catch (e) { /* ignore */ }
    const panel = $('#admin-manage-panel');
    panel.innerHTML = '<div class="card manage-panel"><div class="manage-hdr"><h3>Manage ' + esc(s.name) + ' (' + esc(s.reg_no) + ')</h3></div>' +
      '<div class="inline-form">' +
      '<div class="field"><label>Name</label><input id="mg-name" class="edit-field" style="width:100%;text-align:left" value="' + esc(s.name || '') + '"/></div>' +
      '<div class="field"><label>Department</label><input id="mg-dept" class="edit-field" style="width:100%;text-align:left" value="' + esc(s.department || '') + '"/></div>' +
      '<div class="field"><label>Batch</label><input id="mg-batch" class="edit-field" style="width:100%;text-align:left" value="' + esc(s.batch || '') + '"/></div>' +
      '<div class="field"><label>Semester</label><input id="mg-sem" class="edit-field" style="width:100%;text-align:left" value="' + esc(s.semester || '') + '"/></div>' +
      '<div class="field"><label>Section</label><input id="mg-section" class="edit-field" style="width:100%;text-align:left" value="' + esc(s.section || '') + '"/></div>' +
      '<div class="field"><label>CGPA</label><input id="mg-cgpa" class="edit-field" style="width:100%;text-align:left"/></div>' +
      '<div class="field"><label>Faculty Advisor</label><input id="mg-advisor" class="edit-field" style="width:100%;text-align:left"/></div>' +
      '<button class="save-btn" type="button" id="mg-save">Save Academic Profile</button>' +
      '</div>' +
      (portfolio ? '<p style="margin-top:14px"><strong>Projects:</strong> ' + (portfolio.projects || []).length +
        ' &nbsp;·&nbsp; <strong>Achievements:</strong> ' + (portfolio.achievements || []).length +
        ' &nbsp;·&nbsp; <strong>Skills:</strong> ' + (portfolio.skills || []).length + '</p>' : '') +
      '</div>';
    $('#mg-save').addEventListener('click', async () => {
      try {
        await api('PUT', '/api/admin/students/' + id + '/profile', {
          name: $('#mg-name').value.trim(), department: $('#mg-dept').value.trim(), batch: $('#mg-batch').value.trim(),
          semester: $('#mg-sem').value.trim(), section: $('#mg-section').value.trim(),
          cgpa: $('#mg-cgpa').value.trim() || null, faculty_advisor: $('#mg-advisor').value.trim(),
        });
        showToast('<i class="fa fa-circle-check"></i> Academic profile updated successfully');
        loadAdminStudents();
      } catch (e) { showToast('<i class="fa fa-circle-exclamation"></i> ' + esc(e.message)); }
    });
  }

  /* =========================================================================
     Dashboard calendar — built from real Date math so weekdays always line up
     ========================================================================= */
  const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const now = new Date();
  const TODAY = { year: now.getFullYear(), month: now.getMonth(), day: now.getDate() };
  const EVENT_DAYS = {};
  const calState = { calendar: { year: TODAY.year, month: TODAY.month } };
  function buildCalendar() {
    const { year, month } = calState.calendar;
    const firstWeekday = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const daysInPrevMonth = new Date(year, month, 0).getDate();
    const events = EVENT_DAYS[year + '-' + month] || [];
    let html = '<div class="cal-month-nav">' +
      '<button type="button" class="cal-nav-btn" id="cal-prev" aria-label="Previous month"><i class="fa fa-chevron-left"></i></button>' +
      '<span>' + MONTH_NAMES[month] + ' ' + year + '</span>' +
      '<button type="button" class="cal-nav-btn" id="cal-next" aria-label="Next month"><i class="fa fa-chevron-right"></i></button>' +
      '</div><div class="cal-grid">';
    ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].forEach(d => { html += '<div class="cal-day-hdr">' + d + '</div>'; });
    for (let i = firstWeekday - 1; i >= 0; i--) html += '<div class="cal-day other-month">' + (daysInPrevMonth - i) + '</div>';
    for (let d = 1; d <= daysInMonth; d++) {
      let cls = 'cal-day';
      if (year === TODAY.year && month === TODAY.month && d === TODAY.day) cls += ' today';
      if (events.includes(d)) cls += ' has-event';
      html += '<div class="' + cls + '">' + d + '</div>';
    }
    const cellsSoFar = firstWeekday + daysInMonth;
    const trailing = (7 - (cellsSoFar % 7)) % 7;
    for (let d = 1; d <= trailing; d++) html += '<div class="cal-day other-month">' + d + '</div>';
    html += '</div>';
    const cal = $('#mini-cal');
    if (!cal) return;
    cal.innerHTML = html;
    $('#cal-title').textContent = MONTH_NAMES[month] + ' ' + year;
    $('#cal-prev').addEventListener('click', () => shiftCalendar(-1));
    $('#cal-next').addEventListener('click', () => shiftCalendar(1));
  }
  function shiftCalendar(delta) {
    let { year, month } = calState.calendar;
    month += delta;
    if (month < 0) { month = 11; year -= 1; }
    if (month > 11) { month = 0; year += 1; }
    calState.calendar = { year, month };
    buildCalendar();
  }

  const SUBJECT_INFO = {
    ES: { code: 'EC601', dept: 'ECE', name: 'Embedded Systems and IoT', prof: 'Prof. A.K. Mishra', units: 'ARM Cortex-M, GPIO and Timers, Interrupts, Serial Protocols, IoT', ref: 'Yiu — The Definitive Guide to ARM Cortex-M3', att: '85%' },
    VLSI: { code: 'EC602', dept: 'ECE', name: 'VLSI Design', prof: 'Prof. Sunita Verma', units: 'MOS Transistors, CMOS Logic, Sequential Circuits, Arithmetic Blocks, Testing', ref: 'Weste and Harris — CMOS VLSI Design', att: '72%' },
    WC: { code: 'EC603', dept: 'ECE', name: 'Wireless Communication', prof: 'Prof. R.P. Singh', units: 'Cellular Concept, Fading Channels, Modulation, Multiple Access, MIMO', ref: 'Rappaport — Wireless Communications', att: '90%' },
    AMW: { code: 'EC604', dept: 'ECE', name: 'Antennas and Microwave Engineering', prof: 'Prof. Meena Gupta', units: 'Antenna Fundamentals, Arrays, Microwave Devices, Waveguides', ref: 'Balanis — Antenna Theory', att: '88%' },
  };

  /* =========================================================================
     Global delegated interactions
     ========================================================================= */
  function initDelegatedEvents() {
    document.addEventListener('click', (e) => {
      const pageBtn = e.target.closest('[data-page]');
      if (pageBtn) { showPage(pageBtn.dataset.page); return; }

      const gotoBtn = e.target.closest('[data-goto]');
      if (gotoBtn) {
        showPage(gotoBtn.dataset.goto);
        if (gotoBtn.hasAttribute('data-close-modal')) closeModal();
        return;
      }

      const subjBtn = e.target.closest('[data-subject]');
      if (subjBtn) { openSubjectModal(subjBtn.dataset.subject); return; }

      const tabBtn = e.target.closest('.subj-tab');
      if (tabBtn) { setMaterialsTab(tabBtn); return; }

      const matCard = e.target.closest('.mat-card');
      if (matCard) { downloadMaterial(matCard.dataset.name); return; }

      const submitBtn = e.target.closest('.submit-btn[data-asgn]');
      if (submitBtn) { submitAssignment(submitBtn.dataset.asgn); return; }

      const noticeBtn = e.target.closest('[data-notice]');
      if (noticeBtn) { toggleNotice(noticeBtn); return; }

      const payBtn = e.target.closest('.pay-btn[data-fee]');
      if (payBtn) { payFee(payBtn); return; }

      const addProject = e.target.closest('#add-project-btn');
      if (addProject) { openProjectForm(null); return; }
      const editProject = e.target.closest('[data-edit-project]');
      if (editProject) { openProjectForm(editProject.dataset.editProject); return; }
      const delProject = e.target.closest('[data-del-project]');
      if (delProject) { (async () => { if (!confirm('Delete this project?')) return; try { await api('DELETE', '/api/projects/' + delProject.dataset.delProject); showToast('Project deleted successfully'); loadProjects(); } catch (ex) { showToast('<i class="fa fa-circle-exclamation"></i> ' + esc(ex.message)); } })(); return; }

      const addAch = e.target.closest('#add-achievement-btn');
      if (addAch) { openAchievementForm(null); return; }
      const editAch = e.target.closest('[data-edit-achievement]');
      if (editAch) { openAchievementForm(editAch.dataset.editAchievement); return; }
      const delAch = e.target.closest('[data-del-achievement]');
      if (delAch) { (async () => { if (!confirm('Delete this achievement?')) return; try { await api('DELETE', '/api/achievements/' + delAch.dataset.delAchievement); showToast('Achievement deleted successfully'); loadAchievements(); } catch (ex) { showToast('<i class="fa fa-circle-exclamation"></i> ' + esc(ex.message)); } })(); return; }

      const addAct = e.target.closest('#add-activity-btn');
      if (addAct) { openActivityForm(null); return; }
      const editAct = e.target.closest('[data-edit-activity]');
      if (editAct) { openActivityForm(editAct.dataset.editActivity); return; }
      const delAct = e.target.closest('[data-del-activity]');
      if (delAct) { (async () => { if (!confirm('Delete this activity?')) return; try { await api('DELETE', '/api/activities/' + delAct.dataset.delActivity); showToast('Activity deleted successfully'); loadActivities(); } catch (ex) { showToast('<i class="fa fa-circle-exclamation"></i> ' + esc(ex.message)); } })(); return; }

      const addSkill = e.target.closest('#add-skill-btn');
      if (addSkill) { openSkillForm(); return; }
      const delSkill = e.target.closest('[data-del-skill]');
      if (delSkill) { (async () => { try { await api('DELETE', '/api/skills/' + delSkill.dataset.delSkill); loadSkills(); } catch (ex) { showToast('<i class="fa fa-circle-exclamation"></i> ' + esc(ex.message)); } })(); return; }

      const viewStu = e.target.closest('[data-view-student]');
      if (viewStu) { viewStudent(viewStu.dataset.viewStudent); return; }

      const manageBtn = e.target.closest('[data-manage-student]');
      if (manageBtn) { manageStudent(manageBtn.dataset.manageStudent); return; }
      const toggleBtn = e.target.closest('[data-toggle-student]');
      if (toggleBtn) { toggleStudent(toggleBtn.dataset.toggleStudent); return; }
      const resetBtn = e.target.closest('[data-reset-student]');
      if (resetBtn) { resetStudentPassword(resetBtn.dataset.resetStudent); return; }

      if (e.target.closest('#save-profile-btn')) { saveProfile(); return; }
      if (e.target.closest('#logout-btn') || e.target.closest('#logout-btn-side')) { doLogout(); return; }
      if (e.target.closest('#notif-btn')) { toggleNotif(); return; }
      if (e.target.closest('#user-pill-btn')) { toggleUserDropdown(); return; }
      if (e.target.closest('#hamburger-btn')) { toggleSidebar(); return; }
      if (e.target.closest('#scrim')) { closeSidebar(); return; }
      if (e.target.closest('#theme-toggle') || e.target.closest('#theme-toggle-login')) { toggleTheme(); return; }
      if (e.target.closest('#modal-close-btn')) { closeModal(); return; }
      if (e.target === $('#modal')) { closeModal(); return; }

      if (!e.target.closest('.user-pill') && !e.target.closest('.user-dropdown')) closeUserDropdown();
      if (!e.target.closest('#notif-btn') && !e.target.closest('.notif-panel')) closeNotif();
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { closeModal(); closeNotif(); closeUserDropdown(); closeSidebar(); }
    });

    const search = $('#mat-search');
    if (search) search.addEventListener('input', filterMaterials);

    $('#project-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const id = $('#pid').value;
      const body = {
        title: $('#p-title').value.trim(), description: $('#p-desc').value.trim(), category: $('#p-category').value.trim(),
        technologies: $('#p-tech').value.trim(), status: $('#p-status').value.trim(), start_date: $('#p-start').value || null,
        completion_date: $('#p-complete').value || null, github_url: $('#p-github').value.trim(), live_url: $('#p-live').value.trim(),
        docs_url: $('#p-docs').value.trim(), team_members: $('#p-team').value.trim(), milestones: $('#p-milestones').value.trim(),
        image_url: $('#p-image').value.trim(),
      };
      if (!body.title) { showToast('Title is required'); return; }
      try {
        if (id) await api('PUT', '/api/projects/' + id, body); else await api('POST', '/api/projects', body);
        closeModal(); showToast('<i class="fa fa-circle-check"></i> Project saved successfully'); loadProjects();
      } catch (ex) { showToast('<i class="fa fa-circle-exclamation"></i> ' + esc(ex.message)); }
    });

    $('#achievement-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const id = $('#aid').value;
      const body = {
        competition: $('#a-competition').value.trim(), rank: $('#a-rank').value.trim(), score: $('#a-score').value.trim(),
        team: $('#a-team').value.trim(), event_date: $('#a-date').value || null, description: $('#a-desc').value.trim(),
        category: $('#a-category').value.trim(), proof_url: $('#a-proof').value.trim(),
      };
      if (!body.competition) { showToast('Competition / course name is required'); return; }
      try {
        if (id) await api('PUT', '/api/achievements/' + id, body); else await api('POST', '/api/achievements', body);
        closeModal(); showToast('<i class="fa fa-circle-check"></i> Achievement saved successfully'); loadAchievements();
      } catch (ex) { showToast('<i class="fa fa-circle-exclamation"></i> ' + esc(ex.message)); }
    });

    $('#activity-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const id = $('#acid').value;
      const body = {
        title: $('#act-title').value.trim(), description: $('#act-desc').value.trim(), date: $('#act-date').value || null,
        image_url: $('#act-image').value.trim(), docs_url: $('#act-docs').value.trim(),
      };
      if (!body.title) { showToast('Title is required'); return; }
      try {
        if (id) await api('PUT', '/api/activities/' + id, body); else await api('POST', '/api/activities', body);
        closeModal(); showToast('<i class="fa fa-circle-check"></i> Activity saved successfully'); loadActivities();
      } catch (ex) { showToast('<i class="fa fa-circle-exclamation"></i> ' + esc(ex.message)); }
    });

    $('#skill-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = $('#sk-name').value.trim(), category = $('#sk-category').value.trim();
      if (!name) { showToast('Skill name is required'); return; }
      try {
        await api('POST', '/api/skills', { name, category });
        closeModal(); showToast('<i class="fa fa-circle-check"></i> Skill added successfully'); loadSkills();
      } catch (ex) { showToast('<i class="fa fa-circle-exclamation"></i> ' + esc(ex.message)); }
    });
  }

  /* =========================================================================
     Boot
     ========================================================================= */
  document.addEventListener('DOMContentLoaded', async () => {
    initTheme();
    initLogin();
    initDelegatedEvents();
    try {
      const me = await api('GET', '/api/auth/me');
      await afterLogin(me);
    } catch (e) { /* not logged in — login screen stays up */ }
  });
})();

;
/* Submit forms from script, so login works in previews that block normal form submission */
document.addEventListener('click',e=>{const b=e.target.closest('button');if(!b||b.type!=='submit'||!b.form)return;e.preventDefault();
if(b.form.noValidate||b.form.reportValidity())b.form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}))});


;
/* ---------- Showpiece animations ---------- */
(()=>{
if(matchMedia('(prefers-reduced-motion: reduce)').matches)return;
const style=document.createElement('style');
style.textContent=`#fx{position:fixed;inset:0;pointer-events:none;z-index:9999}
.stat-card,.entity-card,.att-card,.mat-card,.asgn-card{position:relative;overflow:hidden}
:is(.stat-card,.entity-card,.att-card,.mat-card,.asgn-card,.login-btn)::after{content:"";position:absolute;inset:0;pointer-events:none;background:linear-gradient(110deg,transparent 35%,rgba(255,220,160,.35) 50%,transparent 65%);translate:-120% 0}
.login-btn{position:relative;overflow:hidden}
:is(.stat-card,.entity-card,.att-card,.mat-card,.asgn-card,.login-btn):hover::after{translate:120% 0;transition:translate .8s}`;
document.head.append(style);
const c=document.createElement('canvas');c.id='fx';c.setAttribute('aria-hidden','true');document.body.append(c);
const x=c.getContext('2d'),size=()=>{c.width=innerWidth;c.height=innerHeight};size();addEventListener('resize',size);
let mx=-999,my=-999;
const dots=Array.from({length:70},()=>({x:Math.random(),y:Math.random(),r:Math.random()*2+.6,s:Math.random()*.0009+.0003}));
function frame(t){x.clearRect(0,0,c.width,c.height);
 const login=document.getElementById('login-screen').offsetParent!==null||getComputedStyle(document.getElementById('login-screen')).display!=='none';
 if(login)dots.forEach((d,i)=>{d.y-=d.s;if(d.y<0){d.y=1;d.x=Math.random()}
  x.fillStyle=`rgba(240,170,70,${.25+.35*Math.abs(Math.sin(t/700+i))})`;x.beginPath();x.arc(d.x*c.width+Math.sin(t/1000+i)*14,d.y*c.height,d.r,0,7);x.fill()});
 const g=x.createRadialGradient(mx,my,0,mx,my,160);g.addColorStop(0,'rgba(220,150,50,.13)');g.addColorStop(1,'rgba(220,150,50,0)');x.fillStyle=g;x.fillRect(mx-160,my-160,320,320);
 requestAnimationFrame(frame)}
requestAnimationFrame(frame);
const CARD='.stat-card,.entity-card,.att-card,.mat-card,.asgn-card';let last;
addEventListener('pointermove',e=>{mx=e.clientX;my=e.clientY;const card=e.target.closest?.(CARD);
 if(last&&last!==card)last.style.transform='';last=card;
 if(card&&!document.body.classList.contains('boxedit')){const r=card.getBoundingClientRect(),a=(mx-r.left)/r.width-.5,b=(my-r.top)/r.height-.5;
  card.style.transform=`perspective(700px) rotateX(${-b*8}deg) rotateY(${a*8}deg) translateY(-5px)`}});
function count(){document.querySelectorAll('.page.active .stat-info strong').forEach(el=>{if(el.dataset.busy||document.body.classList.contains('boxedit'))return;
 const text=el.textContent,m=text.match(/^(\d+)(.*)$/);if(!m)return;el.dataset.busy=1;const start=performance.now();
 (function step(now){const k=Math.min(1,(now-start)/1100);el.textContent=k<1?Math.round(m[1]*k)+m[2]:text;if(k<1)requestAnimationFrame(step);else delete el.dataset.busy})(start)})}
addEventListener('click',e=>{if(e.target.closest('.login-btn,.nav-item,.sr'))setTimeout(count,60)},true);
})();


;
/* ---------- Intro, typing, ripple and sparks ---------- */
(()=>{
if(matchMedia('(prefers-reduced-motion: reduce)').matches)return;
const add=(tag,cls)=>{const e=document.createElement(tag);e.className=cls;document.body.append(e);return e};
add('style','').textContent=`.splash{position:fixed;inset:0;z-index:10000;display:grid;place-content:center;justify-items:center;gap:18px;background:#13130f;color:#f1ede3;font:700 26px Fraunces,Georgia,serif;letter-spacing:.3em;animation:out .6s 1.6s forwards;pointer-events:none}
.splash i{width:84px;height:84px;border-radius:50%;border:3px solid #c4802d33;border-top-color:#dc9a34;animation:spin .9s linear infinite}
@keyframes spin{to{rotate:360deg}}@keyframes out{to{opacity:0;visibility:hidden;scale:1.15}}
.rip,.spark{position:fixed;pointer-events:none;border-radius:50%;z-index:10001}
.rip{width:20px;height:20px;margin:-10px;border:2px solid #dc9a34}`;
const s=add('div','splash');s.setAttribute('aria-hidden','true');s.innerHTML='<i></i>SIET LMS';setTimeout(()=>s.remove(),2300);
const h=document.querySelector('.login-brand h1,.login-brand h2');
if(h){const full=h.innerText;h.setAttribute('aria-label',full);h.style.minHeight=h.offsetHeight+'px';h.style.whiteSpace='pre-line';h.textContent='';let i=0;
 setTimeout(function type(){h.textContent=full.slice(0,++i)+(i<full.length?'|':'');if(i<full.length)setTimeout(type,55)},1800)}
addEventListener('click',e=>{if(!e.clientX&&!e.clientY)return;const r=add('div','rip');r.style.left=e.clientX+'px';r.style.top=e.clientY+'px';
 r.animate([{scale:.3,opacity:1},{scale:4,opacity:0}],600).onfinish=()=>r.remove();
 if(e.target.closest('.login-btn'))for(let i=0;i<60;i++){const p=add('div','spark'),a=Math.random()*6.28,d=80+Math.random()*260,z=4+Math.random()*6;
  p.style.cssText=`left:${e.clientX}px;top:${e.clientY}px;width:${z}px;height:${z}px;background:${['#dc9a34','#5cc3d9','#66c78f','#e07a9b'][i%4]}`;
  p.animate([{translate:'0 0',opacity:1},{translate:`${Math.cos(a)*d}px ${Math.sin(a)*d+80}px`,opacity:0}],{duration:900+Math.random()*500,easing:'cubic-bezier(.2,.7,.3,1)'}).onfinish=()=>p.remove()}},true);
})();


;
(() => {
  const $ = s => document.querySelector(s);
  const api = window.__api;
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
  const panel = document.createElement('div');
  panel.className = 'card';
  panel.id = 'reqs';
  document.querySelector('.main').prepend(panel);

  async function draw() {
    const admin = document.body.classList.contains('is-admin');
    const id = document.querySelector('.page.active')?.id;
    panel.hidden = admin ? id !== 'page-students' : id !== 'page-students';
    // Show on the Student Directory page for everyone (students submit, admins review).
    panel.hidden = id !== 'page-students';
    if (panel.hidden) return;
    panel.textContent = '';
    let rows = [];
    try { rows = await api('GET', '/api/change-requests'); } catch (e) { return; }
    if (admin) {
      const h = document.createElement('h3');
      h.textContent = 'Change requests from students';
      panel.append(h);
      if (!rows.length) { const p = document.createElement('p'); p.textContent = 'No requests.'; panel.append(p); }
    } else {
      const p = document.createElement('p');
      p.textContent = 'Something wrong or missing? Tell the staff (admin).';
      panel.append(p);
      const f = document.createElement('form');
      const t = document.createElement('textarea');
      t.required = true; t.maxLength = 500; t.placeholder = 'Example: Please add my new certificate';
      const b = document.createElement('button'); b.textContent = 'Send request'; b.className = 'ab';
      f.append(t, b);
      f.onsubmit = async (e) => {
        e.preventDefault();
        const text = t.value.trim();
        if (!text) return;
        try { await api('POST', '/api/change-requests', { text }); t.value = ''; draw(); }
        catch (err) { alert(err.message || 'Could not submit the request.'); }
      };
      panel.append(f);
    }
    rows.forEach(r => {
      const row = document.createElement('div');
      row.className = 'rq';
      const span = document.createElement('span');
      span.textContent = (admin ? (r.name || r.reg_no) + ' · ' : '') + new Date(r.created_at).toLocaleDateString('en-IN') + ' · ' + r.text + ' — ' + r.status;
      row.append(span);
      if (admin && r.status === 'pending') {
        ['approved', 'rejected'].forEach(s => {
          const btn = document.createElement('button');
          btn.className = 'ab'; btn.type = 'button'; btn.textContent = s === 'approved' ? 'Approve' : 'Reject';
          btn.onclick = async () => {
            try { await api('PATCH', '/api/change-requests/' + r.id + '/resolve', { status: s }); draw(); }
            catch (err) { alert(err.message || 'Could not update the request.'); }
          };
          row.append(btn);
        });
      }
      panel.append(row);
    });
  }
  const later = () => setTimeout(draw, 50);
  window.addEventListener('click', e => { if (e.target.closest('[data-page],[data-goto],.sr,[data-manage-student]')) later(); }, true);
  document.addEventListener('DOMContentLoaded', later);
})();

;
(() => {
  const $ = s => document.querySelector(s);
  const api = window.__api;
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
  const box = document.createElement('div');
  box.className = 'card';
  box.id = 'certs';
  document.querySelector('.main').append(box);

  async function draw() {
    const admin = document.body.classList.contains('is-admin');
    const page = document.querySelector('.page.active')?.id;
    box.hidden = page !== (admin ? 'page-students' : 'page-achievements');
    if (box.hidden) return;
    box.textContent = '';
    let rows = [];
    try { rows = await api('GET', '/api/certificates'); } catch (e) { return; }
    const h = document.createElement('h3');
    h.textContent = admin ? 'Certificates from students' : 'My certificates';
    box.append(h);
    if (!admin) {
      const f = document.createElement('form');
      const t = document.createElement('input'); t.placeholder = 'Certificate title'; t.required = true; t.maxLength = 100;
      const x = document.createElement('input'); x.type = 'file'; x.required = true; x.accept = '.pdf,.jpg,.jpeg,.png';
      const btn = document.createElement('button'); btn.textContent = 'Upload'; btn.className = 'ab'; btn.type = 'submit';
      const m = document.createElement('p');
      f.append(t, x, btn, m);
      box.append(f);
      f.onsubmit = async (e) => {
        e.preventDefault();
        const file = x.files[0];
        if (!file || !t.value.trim()) return;
        if (file.size > 2 * 1024 * 1024) { m.textContent = 'File must be 2 MB or smaller.'; return; }
        const fd = new FormData();
        fd.append('file', file);
        fd.append('title', t.value.trim());
        btn.disabled = true; btn.textContent = 'Uploading…';
        try {
          await api('POST', '/api/certificates/upload', fd);
          t.value = ''; x.value = ''; m.textContent = '';
          draw();
        } catch (err) { m.textContent = err.message || 'Upload failed.'; }
        finally { btn.disabled = false; btn.textContent = 'Upload'; }
      };
    }
    rows.forEach(c => {
      const row = document.createElement('div');
      row.className = 'rq';
      const span = document.createElement('span');
      span.textContent = (admin ? (c.reg_no || '') + ' · ' : '') + c.title;
      const statusEl = document.createElement('b');
      statusEl.className = 'st-' + c.status;
      statusEl.textContent = c.status === 'Verified' ? '✔ Verified' : c.status;
      row.append(span, statusEl);
      if (c.url) {
        const a = document.createElement('a');
        a.href = c.url; a.target = '_blank'; a.rel = 'noopener'; a.textContent = 'View file';
        row.append(a);
      }
      if (admin && c.status === 'Pending') {
        ['Verified', 'Rejected'].forEach(s => {
          const b = document.createElement('button');
          b.className = 'ab'; b.type = 'button'; b.textContent = s === 'Verified' ? 'Approve' : 'Reject';
          b.onclick = async () => {
            try { await api('PATCH', '/api/certificates/' + c.id + '/status', { status: s }); draw(); }
            catch (err) { alert(err.message || 'Could not update status.'); }
          };
          row.append(b);
        });
      }
      box.append(row);
    });
  }
  const later = () => setTimeout(draw, 50);
  window.addEventListener('click', e => { if (e.target.closest('[data-page],[data-goto],.sr,[data-manage-student]')) later(); }, true);
  document.addEventListener('DOMContentLoaded', later);
})();

;
/* ---------- Ultra animation pass: top-load bar, sidebar glow, ring/number
   count-up, and confetti on success toasts. Pure add-on, observes the DOM
   instead of touching the functions above, so it can't break them. ---------- */
(() => {
  const $ = s => document.querySelector(s);
  const $$ = s => [...document.querySelectorAll(s)];

  /* ----- Top route-change progress bar ----- */
  const bar = document.createElement('div');
  bar.id = 'topload';
  document.body.append(bar);
  let barTimer;
  function playBar() {
    clearTimeout(barTimer);
    bar.classList.add('go');
    bar.style.width = '0%';
    requestAnimationFrame(() => { bar.style.width = '72%'; });
    barTimer = setTimeout(() => {
      bar.style.width = '100%';
      setTimeout(() => { bar.classList.remove('go'); bar.style.width = '0%'; }, 260);
    }, 220);
  }
  document.addEventListener('click', e => {
    if (e.target.closest('[data-page],[data-goto]')) playBar();
  }, true);
  document.addEventListener('submit', e => {
    if (e.target.id === 'login-form') playBar();
  }, true);

  /* ----- Sidebar sliding active-item glow ----- */
  const sidebar = $('#sidebar');
  let glow;
  if (sidebar) {
    glow = document.createElement('div');
    glow.id = 'navglow';
    sidebar.appendChild(glow);
  }
  function placeGlow() {
    if (!sidebar || !glow) return;
    const active = sidebar.querySelector('.nav-item.active');
    if (!active) { glow.style.opacity = '0'; return; }
    glow.style.top = active.offsetTop + 'px';
    glow.style.height = active.offsetHeight + 'px';
    glow.style.opacity = '1';
  }
  new MutationObserver(placeGlow).observe(sidebar || document.body, {
    attributes: true, attributeFilter: ['class'], subtree: true,
  });
  window.addEventListener('resize', placeGlow);
  setTimeout(placeGlow, 300);

  /* ----- Animated ring + number count-up on the Attendance / Results pages ----- */
  function animateRing(ring) {
    if (ring.dataset.animated) return;
    ring.dataset.animated = '1';
    const target = parseFloat(ring.style.getPropertyValue('--pct')) || 0;
    const pctEl = ring.querySelector('.att-pct');
    ring.style.setProperty('--pct', 0);
    const start = performance.now(), dur = 1000;
    (function step(now) {
      const k = Math.min(1, (now - start) / dur);
      const eased = 1 - Math.pow(1 - k, 3);
      const val = target * eased;
      ring.style.setProperty('--pct', val.toFixed(1));
      if (pctEl) pctEl.textContent = Math.round(val) + '%';
      if (k < 1) requestAnimationFrame(step);
    })(start);
  }
  function animateCgpa(el) {
    if (el.dataset.animated) return;
    el.dataset.animated = '1';
    const target = parseFloat(el.textContent) || 0;
    const start = performance.now(), dur = 1100;
    (function step(now) {
      const k = Math.min(1, (now - start) / dur);
      el.textContent = (target * (1 - Math.pow(1 - k, 3))).toFixed(1);
      if (k < 1) requestAnimationFrame(step);
    })(start);
  }
  function revealPage() {
    const active = $('.page.active');
    if (!active) return;
    active.querySelectorAll('.att-ring').forEach(animateRing);
    active.querySelectorAll('.cgpa-val').forEach(animateCgpa);
  }
  new MutationObserver(revealPage).observe(document.querySelector('.main') || document.body, {
    attributes: true, attributeFilter: ['class'], subtree: true,
  });
  setTimeout(revealPage, 200);

  /* ----- Confetti burst on any "success" toast ----- */
  const COLORS = ['#dc9a34', '#5cc3d9', '#66c78f', '#e07a9b', '#f1ede3'];
  function confetti(x, y) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let host = $('#confetti-fx');
    if (!host) { host = document.createElement('div'); host.id = 'confetti-fx'; document.body.append(host); }
    const n = 46;
    for (let i = 0; i < n; i++) {
      const b = document.createElement('div');
      b.className = 'confetti-bit';
      const size = 5 + Math.random() * 6;
      b.style.width = size + 'px';
      b.style.height = (size * (0.5 + Math.random())) + 'px';
      b.style.left = x + 'px';
      b.style.top = y + 'px';
      b.style.background = COLORS[i % COLORS.length];
      const dx = (Math.random() - 0.5) * 520;
      const dy = 260 + Math.random() * 360;
      const rot = (Math.random() - 0.5) * 900;
      host.appendChild(b);
      b.animate(
        [
          { transform: 'translate(0,0) rotate(0deg)', opacity: 1 },
          { transform: `translate(${dx * 0.5}px, ${-60 - Math.random() * 60}px) rotate(${rot * 0.4}deg)`, opacity: 1, offset: 0.35 },
          { transform: `translate(${dx}px, ${dy}px) rotate(${rot}deg)`, opacity: 0 },
        ],
        { duration: 1100 + Math.random() * 500, easing: 'cubic-bezier(.2,.7,.2,1)' }
      ).onfinish = () => b.remove();
    }
  }
  const SUCCESS_RE = /success|submitted|updated|paid|verified|approved|✔/i;
  const toast = $('#toast');
  if (toast) {
    new MutationObserver(muts => {
      for (const m of muts) {
        if (m.attributeName === 'class' && toast.classList.contains('show') && SUCCESS_RE.test(toast.textContent)) {
          const r = toast.getBoundingClientRect();
          confetti(r.left + r.width / 2, r.top + r.height / 2);
        }
      }
    }).observe(toast, { attributes: true, attributeFilter: ['class'] });
  }
})();


