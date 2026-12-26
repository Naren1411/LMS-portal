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

  const SUBJECT_INFO = {
    ES: { code: 'EC601', dept: 'ECE', name: 'Embedded Systems and IoT', prof: 'Prof. A.K. Mishra', units: 'ARM Cortex-M, GPIO and Timers, Interrupts, Serial Protocols, IoT', ref: 'Yiu — The Definitive Guide to ARM Cortex-M3', att: '85%' },
    VLSI: { code: 'EC602', dept: 'ECE', name: 'VLSI Design', prof: 'Prof. Sunita Verma', units: 'MOS Transistors, CMOS Logic, Sequential Circuits, Arithmetic Blocks, Testing', ref: 'Weste and Harris — CMOS VLSI Design', att: '72%' },
    WC: { code: 'EC603', dept: 'ECE', name: 'Wireless Communication', prof: 'Prof. R.P. Singh', units: 'Cellular Concept, Fading Channels, Modulation, Multiple Access, MIMO', ref: 'Rappaport — Wireless Communications', att: '90%' },
    AMW: { code: 'EC604', dept: 'ECE', name: 'Antennas and Microwave Engineering', prof: 'Prof. Meena Gupta', units: 'Antenna Fundamentals, Arrays, Microwave Devices, Waveguides', ref: 'Balanis — Antenna Theory', att: '88%' }
  };

  const MONTH_NAMES = ['January','February','March','April','May','June','July','August','September','October','November','December'];
  const TODAY = { year: 2026, month: 4, day: 7 };
  const EVENT_DAYS = { '2026-4': [5, 10, 12, 15, 20, 22, 28, 30] };

  const state = {
    pendingAssignments: 3,
    calendar: { year: TODAY.year, month: TODAY.month },
    materialsFilter: 'all'
  };

  function showToast(html) {
    const t = $('#toast');
    t.innerHTML = html;
    t.classList.add('show');
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => t.classList.remove('show'), 3000);
  }

  function setTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    try { localStorage.setItem('siet-theme', theme); } catch (err) { }
    const icon = theme === 'dark' ? 'fa-sun' : 'fa-moon';
    $$('#theme-toggle i, #theme-toggle-login i').forEach(i => { i.className = 'fa ' + icon; });
  }
  function toggleTheme() {
    const current = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
    setTheme(current === 'dark' ? 'light' : 'dark');
  }
  function initTheme() {
    let saved = null;
    try { saved = localStorage.getItem('siet-theme'); } catch (err) { }
    const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    setTheme('dark');
  }

  function initLogin() {
    const form = $('#login-form');
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const user = $('#login-user').value.trim();
      const pass = $('#login-pass').value.trim();
      const err = $('#login-err');

      if (user === VALID_USER && pass === VALID_PASS) {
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

  function toggleUserDropdown() {
    $('#user-dropdown').classList.toggle('open');
    closeNotif();
  }
  function closeUserDropdown() { $('#user-dropdown').classList.remove('open'); }

  function toggleSidebar() {
    $('#sidebar').classList.toggle('open');
    $('#scrim').classList.toggle('show');
  }
  function closeSidebar() {
    $('#sidebar').classList.remove('open');
    $('#scrim').classList.remove('show');
  }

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

  function toggleNotice(el) { el.classList.toggle('expanded'); }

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

  function saveProfile() {
    showToast('<i class="fa fa-circle-check"></i> Profile updated successfully');
  }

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

  document.addEventListener('DOMContentLoaded', () => {
    initTheme();
    initLogin();
    initDelegatedEvents();
  });
})();

;

(()=>{
const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)];
const COMMON=['timetable','materials','notices','assignments'],BLANK=['projects','achievements','skills','activities'];
const ITEM='.stat-card,.info-row,.entity-card,#projects-list details,#skills-list .chip,.notice-full,.mat-card,.asgn-card,.fee-item,.att-card,tbody tr,.subj-item,.notice-item';
const pages=$$('.page').filter(e=>!['page-students','page-admin'].includes(e.id));
const orig={};pages.forEach(e=>orig[e.id.slice(5)]=e.innerHTML);
const name0=($('.user-meta strong')||{}).textContent?.trim()||'Narendhira Prasath';
let db={students:[{reg:'24ECE001',name:name0},{reg:'24ECE002',name:'Sample Student 2'}],pages:{}};
try{db=JSON.parse(localStorage.getItem('lms'))||db}catch(e){}
const save=()=>{try{localStorage.setItem('lms',JSON.stringify(db))}catch(e){}};
let cur=0,editing=false;
const admin=()=>document.body.classList.contains('is-admin');
const key=id=>COMMON.includes(id)?id:db.students[cur].reg+':'+id;
const active=()=>$('.page.active')?.id.slice(5);
const make=(tag,text,cls)=>{const e=document.createElement(tag);e.textContent=text;if(cls)e.className=cls;return e};
const button=(t,fn,cls)=>{const b=make('button',t,cls||'ab');b.type='button';b.onclick=fn;return b};
function template(id){const s=db.students[cur],d=make('div','');let h=orig[id];
 if(cur){h=h.split(name0).join('\u0001').split(name0.split(' ')[0]).join('\u0002').split('24ECE001').join('\u0003')}
 d.innerHTML=h;if(cur){const w=document.createTreeWalker(d,4);let n;while(n=w.nextNode())n.nodeValue=n.nodeValue.split('\u0001').join(s.name).split('\u0002').join(s.name.split(' ')[0]).split('\u0003').join(s.reg);
 if(BLANK.includes(id))d.querySelectorAll(ITEM).forEach(x=>x.remove())}return d.innerHTML}
function load(i){cur=i;const s=db.students[i];
 pages.forEach(e=>{const id=e.id.slice(5);e.innerHTML=db.pages[key(id)]??(COMMON.includes(id)?orig[id]:template(id))});
 const m=$('.user-meta strong');if(m)m.textContent=s.name;$$('.top-bar .avatar').forEach(a=>a.textContent=s.name.split(' ').map(w=>w[0]).join('').slice(0,2).toUpperCase())}
const persist=()=>{const id=active(),c=$('#page-'+id).cloneNode(true);db.pages[key(id)]=c.innerHTML;save()};
function stop(){editing=false;document.body.classList.remove('boxedit')}
function go(id){stop();$$('.page').forEach(e=>e.classList.toggle('active',e.id==='page-'+id));$$('.nav-item').forEach(e=>e.classList.toggle('active',e.dataset.page===id));bar();scrollTo(0,0)}
const TYPES=[['.stat-card','summary box'],['.subj-item','subject'],['.notice-item,.notice-full','notice'],['#projects-list details','project'],['.entity-card','card'],['#skills-list .chip','skill'],['.mat-card','material'],['.asgn-card','assignment'],['.fee-item','fee'],['.att-card','attendance box'],['tbody tr','table row'],['.info-row','detail']];
const dlg=document.createElement('dialog');dlg.id='bx';document.body.append(dlg);
const texts=el=>{const w=document.createTreeWalker(el,4),a=[];let n;while(n=w.nextNode())if(n.nodeValue.trim()&&n.nodeValue.trim()!=='×')a.push(n);return a};
function blank(id,sel){const d=make('div','');d.innerHTML=orig[id];let t=d.querySelector(sel);
 if(!t&&sel==='.entity-card'){d.innerHTML='<div class="entity-card"><h3>Title</h3><p>Details</p><p>Date</p></div>';t=d.firstChild}return t}
function form(el,isNew,sel){const page=$('#page-'+active()),nodes=texts(el),skill=isNew&&sel==='#skills-list .chip';dlg.textContent='';
 const f=make('form','');f.append(make('h3',isNew?'Add new':'Edit box'));
 const field=(label,val)=>{const l=make('label',label),x=document.createElement(val.length>60?'textarea':'input');x.value=val;l.append(x);f.append(l);return x};
 const cat=skill?field('Category',''):null;if(cat)cat.required=true;
 const heads=el.tagName==='TR'?[...((el.closest('table')||page.querySelector('table'))?.querySelectorAll('th')||[])].map(x=>x.textContent):[];
 const inputs=nodes.map((n,i)=>{const td=n.parentElement.closest('td'),h=td&&heads[[...td.parentElement.children].indexOf(td)];return field(h||(i===0?'Title':'Detail '+i),isNew?'':n.nodeValue.trim())});if(isNew&&inputs[0])inputs[0].required=true;
 const link=el.querySelector('a[href]'),url=link?field('Link',isNew?'':link.getAttribute('href')):null;
 const row=make('div','');row.append(make('button','Save','ab'),button('Cancel',()=>dlg.close()));
 if(!isNew)row.append(button('Delete box',()=>{const g=el.closest('.sg');el.remove();if(g&&!g.querySelector('.chip'))g.remove();persist();dlg.close()}));f.append(row);
 f.onsubmit=ev=>{ev.preventDefault();nodes.forEach((n,i)=>n.nodeValue=inputs[i].value);
  if(link){const v=url.value.trim();if(/^https?:\/\//i.test(v))link.href=v;else link.removeAttribute('href')}
  if(isNew){const all=page.querySelectorAll(sel),last=all[all.length-1];
   if(skill){const list=page.querySelector('#skills-list'),c=cat.value.trim();let g=[...list.querySelectorAll('.sg')].find(x=>x.querySelector('h4').textContent.toLowerCase()===c.toLowerCase());
    if(!g){g=make('div','','sg');g.append(make('h4',c),make('div','','chip-row'));list.append(g)}g.querySelector('.chip-row').append(el)}
   else if(last)last.after(el);
   else{const t=blank(active(),sel),par=t&&t.parentElement;const host=par&&(par.id?page.querySelector('#'+par.id):par.classList[0]?page.querySelector('.'+par.classList[0]):null);(host||page).append(el)}}
  persist();dlg.close()};
 dlg.append(f);dlg.showModal()}
const ab=make('div','');ab.id='abar';$('.main').prepend(ab);
function bar(){ab.textContent='';const id=active();if(!admin()||!orig[id]){ab.hidden=true;return}ab.hidden=false;const e=$('#page-'+id),s=db.students[cur];
 ab.append(make('span',COMMON.includes(id)?'Common page: changes apply to all students':'Editing '+s.name+' ('+s.reg+') only'));
 ab.append(button(editing?'Done':'Edit boxes',()=>{editing=!editing;document.body.classList.toggle('boxedit',editing);bar()}));
 if(editing){ab.append(make('small','Click a box to edit or delete it.'));TYPES.forEach(([sel,label])=>{if(!blank(id,sel)||(id==='dashboard'&&sel==='.entity-card'))return;
   if(sel==='.entity-card'&&!['achievements','activities'].includes(id))return;
   ab.append(button('+ Add '+(id==='achievements'?'achievement':id==='activities'?'activity':label),()=>{const all=e.querySelectorAll(sel),src=all[all.length-1]||blank(id,sel);form(src.cloneNode(true),true,sel)}))})}
 ab.append(button('Back to students',()=>{list();go('students')}))}
function list(){const box=$('#students-list');box.textContent='';
 db.students.forEach((s,i)=>{const b=button('',()=>{load(i);go('dashboard')},'sr');b.append(make('strong',s.name),make('span',s.reg));box.append(b)});
 const f=make('form','');f.id='ns';f.innerHTML='<input placeholder="Register number" required><input placeholder="Full name" required><button class="ab">+ Add student</button>';
 f.onsubmit=ev=>{ev.preventDefault();const [r,n]=[...f.querySelectorAll('input')].map(x=>x.value.trim());if(!r||!n||db.students.some(s=>s.reg.toLowerCase()===r.toLowerCase()))return;db.students.push({reg:r,name:n});save();list()};box.append(f)}
document.addEventListener('click',ev=>{const nav=ev.target.closest('[data-page],[data-goto]');
 if(editing&&ev.target.closest('.page')){ev.preventDefault();ev.stopPropagation();const box=ev.target.closest(ITEM);if(box)form(box,false);return}
 if(nav){ev.stopPropagation();const id=nav.dataset.page||nav.dataset.goto;if(id==='students'){if(!admin())return;stop();list()}go(id)}},true);
document.addEventListener('submit',ev=>{if(ev.target.id!=='login-form')return;stop();
 const u=$('#login-user').value.trim(),w=$('#login-pass').value.trim(),a=u==='ADMIN001'&&w==='Admin@SIET2026';
 document.body.classList.toggle('is-admin',a);load(0);
 if(a){ev.preventDefault();ev.stopPropagation();$('#login-screen').style.display='none';$('#main-ui').style.display='flex';$('#app-layout').style.display='flex';list();go('students')}else go('dashboard')},true);
const h=$('.login-hint');if(h)h.insertAdjacentHTML('beforeend','<br>Admin — <strong>ADMIN001</strong>');
})();



