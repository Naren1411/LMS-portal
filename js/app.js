/* =========================================================================
   SIET LMS — Student Portal
   Vanilla JS, no build step. Organised by feature; a single delegated click
   handler drives most interactions so markup and behaviour stay in sync.
   ========================================================================= */
(function () {
  'use strict';

  /* ---------------- Shorthand ---------------- */
  const $ = (sel, ctx) => (ctx || document).querySelector(sel);
  const $$ = (sel, ctx) => Array.from((ctx || document).querySelectorAll(sel));

  /* ---------------- Demo data ---------------- */
  const VALID_USER = '24ECE001';
  const VALID_PASS = 'naren123';
  const VALID_ADMIN_USER = 'ADMIN001';
  const VALID_ADMIN_PASS = 'Admin@SIET2026';

  // Course codes follow the department's own numbering series (CS4xx = Sem 4,
  // CS5xx = Sem 5, CS6xx = Sem 6) — the same convention carried through the
  // Results tables, so a code alone tells you both the department and level.
  const SUBJECT_INFO = {
    ES: { code: 'EC601', dept: 'ECE', name: 'Embedded Systems and IoT', prof: 'Prof. A.K. Mishra', units: 'ARM Cortex-M, GPIO and Timers, Interrupts, Serial Protocols, IoT', ref: 'Yiu — The Definitive Guide to ARM Cortex-M3', att: '85%' },
    VLSI: { code: 'EC602', dept: 'ECE', name: 'VLSI Design', prof: 'Prof. Sunita Verma', units: 'MOS Transistors, CMOS Logic, Sequential Circuits, Arithmetic Blocks, Testing', ref: 'Weste and Harris — CMOS VLSI Design', att: '72%' },
    WC: { code: 'EC603', dept: 'ECE', name: 'Wireless Communication', prof: 'Prof. R.P. Singh', units: 'Cellular Concept, Fading Channels, Modulation, Multiple Access, MIMO', ref: 'Rappaport — Wireless Communications', att: '90%' },
    AMW: { code: 'EC604', dept: 'ECE', name: 'Antennas and Microwave Engineering', prof: 'Prof. Meena Gupta', units: 'Antenna Fundamentals, Arrays, Microwave Devices, Waveguides', ref: 'Balanis — Antenna Theory', att: '88%' }
  };

  const MONTH_NAMES = ['January','February','March','April','May','June','July','August','September','October','November','December'];
  const TODAY = { year: 2026, month: 4, day: 7 };           // 7 May 2026 (month is 0-based)
  const EVENT_DAYS = { '2026-4': [5, 10, 12, 15, 20, 22, 28, 30] };

  const state = {
    pendingAssignments: 3,
    calendar: { year: TODAY.year, month: TODAY.month },
    materialsFilter: 'all'
  };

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
     Login
     ========================================================================= */
  function initLogin() {
    const form = $('#login-form');
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const user = $('#login-user').value.trim();
      const pass = $('#login-pass').value.trim();
      const err = $('#login-err');

      if ((user === VALID_USER && pass === VALID_PASS) || (user === VALID_ADMIN_USER && pass === VALID_ADMIN_PASS)) {
        err.classList.remove('show');
        $('#login-screen').style.display = 'none';
        $('#main-ui').style.display = 'flex';
        $('#app-layout').style.display = 'flex';
        buildCalendar();
      } else {
        err.classList.add('show');
      }
    });

    const pwToggle = $('#pw-toggle');
    pwToggle.addEventListener('click', togglePasswordVisibility);
    pwToggle.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); togglePasswordVisibility(); }
    });
  }

  function togglePasswordVisibility() {
    const input = $('#login-pass');
    const icon = $('#pw-toggle i');
    const willShow = input.type === 'password';
    input.type = willShow ? 'text' : 'password';
    icon.className = willShow ? 'fa fa-eye-slash' : 'fa fa-eye';
    $('#pw-toggle').setAttribute('aria-label', willShow ? 'Hide password' : 'Show password');
  }

  function doLogout() {
    $('#main-ui').style.display = 'none';
    $('#app-layout').style.display = 'none';
    $('#login-screen').style.display = 'grid';
    $('#login-pass').value = '';
    $('#login-err').classList.remove('show');
    closeSidebar();
    closeNotif();
    closeUserDropdown();
  }

  /* =========================================================================
     Page navigation
     ========================================================================= */
  function showPage(name) {
    const target = $('#page-' + name);
    if (!target) return;
    $$('.page').forEach(p => p.classList.remove('active'));
    target.classList.add('active');
    $$('.nav-item[data-page]').forEach(n => n.classList.toggle('active', n.dataset.page === name));
    closeNotif();
    closeUserDropdown();
    closeSidebar();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  /* =========================================================================
     Notifications panel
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

  /* =========================================================================
     User dropdown
     ========================================================================= */
  function toggleUserDropdown() {
    $('#user-dropdown').classList.toggle('open');
    closeNotif();
  }
  function closeUserDropdown() { $('#user-dropdown').classList.remove('open'); }

  /* =========================================================================
     Mobile sidebar
     ========================================================================= */
  function toggleSidebar() {
    $('#sidebar').classList.toggle('open');
    $('#scrim').classList.toggle('show');
  }
  function closeSidebar() {
    $('#sidebar').classList.remove('open');
    $('#scrim').classList.remove('show');
  }

  /* =========================================================================
     Modal
     ========================================================================= */
  function openModal(title, bodyHtml) {
    $('#modal-title').textContent = title;
    $('#modal-body').innerHTML = bodyHtml;
    $('#modal').classList.add('open');
    document.body.style.overflow = 'hidden';
    $('#modal-close-btn').focus();
  }
  function closeModal() {
    $('#modal').classList.remove('open');
    document.body.style.overflow = '';
  }

  function openSubjectModal(subjectKey) {
    const s = SUBJECT_INFO[subjectKey];
    if (!s) return;
    const body =
      '<p><strong>Course Code:</strong> <span class="mono">' + s.code + '</span> &nbsp;·&nbsp; <strong>Department:</strong> ' + s.dept + '</p>' +
      '<p><strong>Faculty:</strong> ' + s.prof + '</p>' +
      '<p><strong>Units Covered:</strong> ' + s.units + '</p>' +
      '<p><strong>Reference Book:</strong> ' + s.ref + '</p>' +
      '<p><strong>Your Attendance:</strong> <span style="color:var(--green-600);font-weight:700">' + s.att + '</span></p>' +
      '<button type="button" class="modal-cta" data-goto="materials" data-close-modal>View Study Materials →</button>';
    openModal(s.name, body);
  }

  /* =========================================================================
     Study materials
     ========================================================================= */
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

  function downloadMaterial(name) {
    showToast('<i class="fa fa-download"></i> Downloading: ' + name);
  }

  /* =========================================================================
     Assignments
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

      state.pendingAssignments = Math.max(0, state.pendingAssignments - 1);
      $('#pending-count').textContent = state.pendingAssignments;
      const navBadge = $('#asgn-badge');
      navBadge.textContent = state.pendingAssignments;
      if (state.pendingAssignments === 0) navBadge.style.display = 'none';
      $('#asgn-status-badge').textContent = state.pendingAssignments + ' Pending';

      showToast('<i class="fa fa-circle-check"></i> Assignment submitted successfully');
    }, 1100);
  }

  /* =========================================================================
     Notices
     ========================================================================= */
  function toggleNotice(el) { el.classList.toggle('expanded'); }

  /* =========================================================================
     Fees
     ========================================================================= */
  function payFee(btn) {
    const label = btn.dataset.fee || 'Fee';
    if (btn.disabled) return;
    btn.textContent = 'Processing…';
    btn.disabled = true;
    setTimeout(() => {
      btn.innerHTML = '<i class="fa fa-check"></i> Paid';
      btn.className = 'pay-btn paid';
      showToast('<i class="fa fa-circle-check"></i> Payment successful: ' + label);
    }, 1400);
  }

  /* =========================================================================
     Profile
     ========================================================================= */
  function saveProfile() {
    showToast('<i class="fa fa-circle-check"></i> Profile updated successfully');
  }

  /* =========================================================================
     Dashboard calendar — built from real Date math so weekdays always line up
     ========================================================================= */
  function buildCalendar() {
    const { year, month } = state.calendar;
    const firstWeekday = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const daysInPrevMonth = new Date(year, month, 0).getDate();
    const events = EVENT_DAYS[year + '-' + month] || [];

    let html = '<div class="cal-month-nav">' +
      '<button type="button" class="cal-nav-btn" id="cal-prev" aria-label="Previous month"><i class="fa fa-chevron-left"></i></button>' +
      '<span>' + MONTH_NAMES[month] + ' ' + year + '</span>' +
      '<button type="button" class="cal-nav-btn" id="cal-next" aria-label="Next month"><i class="fa fa-chevron-right"></i></button>' +
      '</div><div class="cal-grid">';

    ['Su','Mo','Tu','We','Th','Fr','Sa'].forEach(d => { html += '<div class="cal-day-hdr">' + d + '</div>'; });

    for (let i = firstWeekday - 1; i >= 0; i--) {
      html += '<div class="cal-day other-month">' + (daysInPrevMonth - i) + '</div>';
    }
    for (let d = 1; d <= daysInMonth; d++) {
      let cls = 'cal-day';
      if (year === TODAY.year && month === TODAY.month && d === TODAY.day) cls += ' today';
      if (events.includes(d)) cls += ' has-event';
      html += '<div class="' + cls + '">' + d + '</div>';
    }
    const cellsSoFar = firstWeekday + daysInMonth;
    const trailing = (7 - (cellsSoFar % 7)) % 7;
    for (let d = 1; d <= trailing; d++) {
      html += '<div class="cal-day other-month">' + d + '</div>';
    }
    html += '</div>';

    $('#mini-cal').innerHTML = html;
    $('#cal-title').textContent = MONTH_NAMES[month] + ' ' + year;
    $('#cal-prev').addEventListener('click', () => shiftCalendar(-1));
    $('#cal-next').addEventListener('click', () => shiftCalendar(1));
  }

  function shiftCalendar(delta) {
    let { year, month } = state.calendar;
    month += delta;
    if (month < 0) { month = 11; year -= 1; }
    if (month > 11) { month = 0; year += 1; }
    state.calendar = { year, month };
    buildCalendar();
  }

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
      if (e.key === 'Escape') {
        closeModal();
        closeNotif();
        closeUserDropdown();
        closeSidebar();
      }
    });

    const search = $('#mat-search');
    if (search) search.addEventListener('input', filterMaterials);
  }

  /* =========================================================================
     Boot
     ========================================================================= */
  document.addEventListener('DOMContentLoaded', () => {
    initTheme();
    initLogin();
    initDelegatedEvents();
  });
})();
