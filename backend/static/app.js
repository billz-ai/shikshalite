(function () {
  'use strict';

  const API_BASE = '/api/v1';
  const AUTH_KEY = 'shikshalite_auth_session';

  const state = {
    session: null,
    roleView: 'management',
    schools: [],
    school: null,
    classes: [],
    activeGrade: '5-A',
    activeTab: 'overview',
    students: [],
    diary: [],
    notices: [],
    leaves: [],
    leaveSummary: {},
    schedule: { days: [], periods: [], slots: [], summary: {}, today_day: 'MONDAY' },
    sseConnected: false,
  };

  let sseSource = null;
  let sseRefreshTimer = null;

  const NAV_ITEMS = [
    { id: 'overview', label: 'Dashboard Hub', icon: 'bi-grid-1x2-fill', color: 'text-primary' },
    { id: 'attendance', label: 'Daily Attendance', icon: 'bi-person-check-fill', color: 'text-success' },
    { id: 'diary', label: 'Assignments & Diary', icon: 'bi-journal-text', color: 'text-warning' },
    { id: 'notices', label: 'Notice Board', icon: 'bi-megaphone-fill', color: 'text-danger' },
    { id: 'leaves', label: 'Leave Management', icon: 'bi-calendar2-check-fill', color: 'text-info' },
    { id: 'schedule', label: 'Weekly Schedule', icon: 'bi-table', color: 'text-primary' },
  ];

  // ---------- Helpers ----------
  function esc(val) {
    return String(val ?? '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#39;');
  }

  function todayIso() {
    return new Date().toISOString().slice(0, 10);
  }

  function extractOrgSlug() {
    const m = String(window.location.pathname || '').match(/^\/([a-z0-9][a-z0-9-]*)\/(app|dashboard)\/?$/i);
    if (!m) return '';
    const slug = m[1].toLowerCase();
    return ['api', 'admin', 'login', 'prototype', 'website', 'assets', 'static', 'app', 'dashboard'].includes(slug) ? '' : slug;
  }

  function getToken() {
    if (state.session && state.session.token) return state.session.token;
    try {
      const raw = localStorage.getItem(AUTH_KEY);
      return raw ? (JSON.parse(raw)?.token || '') : '';
    } catch {
      return '';
    }
  }

  function loginUrlFor(role) {
    const r = ['admin', 'management', 'teacher', 'student'].includes(role) ? role : 'management';
    if (r === 'admin') return '/login/admin';
    const slug = extractOrgSlug() || state.school?.slug || state.session?.school_slug || '';
    return slug ? `/${slug}/login/${r}` : `/login/${r}`;
  }

  function canEditStaff() {
    return state.roleView === 'management' || state.roleView === 'teacher';
  }

  function showToast(message, variant = 'success') {
    const stack = document.getElementById('toast-stack');
    if (!stack) return;
    const bgMap = { success: 'text-bg-success', danger: 'text-bg-danger', warning: 'text-bg-warning', info: 'text-bg-primary' };
    const el = document.createElement('div');
    el.className = `toast align-items-center border-0 ${bgMap[variant] || 'text-bg-dark'}`;
    el.setAttribute('role', 'alert');
    el.innerHTML = `
      <div class="d-flex">
        <div class="toast-body fw-semibold">${esc(message)}</div>
        <button type="button" class="btn-close btn-close-white me-2 m-auto" data-bs-dismiss="toast" aria-label="Close"></button>
      </div>`;
    stack.appendChild(el);
    if (window.bootstrap && window.bootstrap.Toast) {
      const t = new window.bootstrap.Toast(el, { delay: 3000 });
      t.show();
      el.addEventListener('hidden.bs.toast', () => el.remove());
    } else {
      el.classList.add('show');
      setTimeout(() => el.remove(), 3000);
    }
  }

  function hideModal(id) {
    const el = document.getElementById(id);
    if (!el || !window.bootstrap?.Modal) return;
    const inst = window.bootstrap.Modal.getInstance(el) || new window.bootstrap.Modal(el);
    inst.hide();
  }

  async function api(path, options = {}) {
    const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
    const tok = getToken();
    if (tok) headers.Authorization = `Bearer ${tok}`;
    headers['X-Actor-View'] = state.roleView;
    const res = await fetch(`${API_BASE}${path}`, { cache: 'no-store', ...options, headers });
    if (res.status === 401) {
      localStorage.removeItem(AUTH_KEY);
      window.location.replace(loginUrlFor(state.session?.role || 'management'));
      throw new Error('Session expired');
    }
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    const data = ct.includes('application/json') ? await res.json() : await res.text();
    if (!res.ok) {
      const msg = (typeof data === 'object' && data?.detail) ? (typeof data.detail === 'string' ? data.detail : JSON.stringify(data.detail)) : `HTTP ${res.status}`;
      throw new Error(msg);
    }
    return data;
  }

  // ---------- Authentication & Boot ----------
  async function boot() {
    const params = new URLSearchParams(window.location.search);
    const urlToken = (params.get('auth_token') || '').trim();
    const urlRole = (params.get('role') || '').trim().toLowerCase();
    const token = urlToken || getToken();

    if (!token) {
      window.location.replace(loginUrlFor(urlRole || 'management'));
      return;
    }

    try {
      const res = await fetch(`${API_BASE}/auth/me`, {
        cache: 'no-store',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401 || res.status === 403) {
        localStorage.removeItem(AUTH_KEY);
        window.location.replace(loginUrlFor(urlRole || 'management'));
        return;
      }
      if (!res.ok) throw new Error(`Backend returned HTTP ${res.status}`);
      const session = await res.json();
      state.session = session;
      localStorage.setItem(AUTH_KEY, JSON.stringify(session));

      if (params.has('auth_token')) {
        params.delete('auth_token');
        const qs = params.toString();
        window.history.replaceState({}, '', window.location.pathname + (qs ? `?${qs}` : ''));
      }

      if (session.role === 'admin' || session.role === 'management') {
        state.roleView = ['management', 'teacher', 'student'].includes(urlRole) ? urlRole : 'management';
      } else {
        state.roleView = session.role;
      }

      if (session.role === 'student' && (session.grade || session.meta?.grade)) {
        state.activeGrade = session.grade || session.meta.grade;
      }

      // Resolve school via slug if present, else load school directory
      const slug = extractOrgSlug();
      if (slug) {
        try {
          state.school = await api(`/schools/by-slug/${encodeURIComponent(slug)}`);
        } catch (_) {
          // Fall back to /schools below
        }
      }
      const schools = await api('/schools');
      state.schools = Array.isArray(schools) ? schools : [];
      if (!state.school && state.schools.length) {
        state.school =
          state.schools.find((s) => Number(s.id) === Number(session.school_id)) ||
          state.schools.find((s) => s.is_default) ||
          state.schools[0];
      }

      document.getElementById('auth-overlay')?.classList.add('d-none');
      hydrateHeader();
      renderNav();
      await loadClasses();
      await loadAllData();
      connectRealtime();
    } catch (err) {
      const msg = document.getElementById('auth-overlay-msg');
      const acts = document.getElementById('auth-overlay-actions');
      if (msg) msg.textContent = err.message || 'Could not reach ShikshaLite API.';
      if (acts) acts.classList.remove('d-none');
    }
  }

  function hydrateHeader() {
    const sc = state.school;
    const sess = state.session;
    const nameEl = document.getElementById('header-school-name');
    const udiseEl = document.getElementById('header-udise');
    const userEl = document.getElementById('header-user-name');
    const roleEl = document.getElementById('header-user-role');
    const adminLink = document.getElementById('menu-admin-link');
    const protoLink = document.getElementById('menu-prototype-link');
    const roleGroup = document.getElementById('role-switcher-group');

    if (nameEl && sc) nameEl.textContent = sc.short_name || sc.name || 'ShikshaLite';
    if (udiseEl && sc) udiseEl.textContent = `UDISE: ${sc.udise || '—'}`;
    if (userEl && sess) userEl.textContent = sess.display_name || sess.role;
    if (roleEl && sess) roleEl.textContent = sess.role;
    if (adminLink) adminLink.classList.toggle('d-none', sess?.role !== 'admin');
    if (protoLink && sc && sess) {
      protoLink.href = `/${encodeURIComponent(sc.slug || 'school')}/dashboard?role=${encodeURIComponent(state.roleView)}&auth_token=${encodeURIComponent(sess.token)}`;
    }
    if (roleGroup) {
      const canSwitch = sess && (sess.role === 'admin' || sess.role === 'management');
      roleGroup.classList.toggle('d-none', !canSwitch);
      roleGroup.querySelectorAll('.role-switch-btn').forEach((b) => {
        const active = b.dataset.role === state.roleView;
        b.classList.toggle('btn-primary', active);
        b.classList.toggle('btn-outline-primary', !active);
      });
    }
    const clsWrap = document.getElementById('class-selector-wrap');
    if (clsWrap) clsWrap.classList.toggle('d-none', state.roleView === 'student');
  }

  function renderNav() {
    const buildLinks = (isMobile) => NAV_ITEMS.map((item) => {
      const active = item.id === state.activeTab ? 'active' : '';
      const dismiss = isMobile ? 'data-bs-dismiss="offcanvas"' : '';
      return `
        <a href="#${item.id}" class="nav-link sl-nav-link ${active}" data-nav-tab="${item.id}" ${dismiss}>
          <i class="bi ${item.icon} ${item.color}"></i>
          <span>${esc(item.label)}</span>
        </a>`;
    }).join('');

    const dNav = document.getElementById('desktop-nav');
    const mNav = document.getElementById('mobile-nav');
    if (dNav) dNav.innerHTML = buildLinks(false);
    if (mNav) mNav.innerHTML = buildLinks(true);

    document.querySelectorAll('[data-nav-tab]').forEach((el) => {
      el.addEventListener('click', (e) => {
        e.preventDefault();
        state.activeTab = el.dataset.navTab;
        renderNav();
        renderView();
      });
    });
  }

  // ---------- Data Loading ----------
  async function loadClasses() {
    const sid = state.school?.id;
    const rows = await api(`/classes${sid ? `?school_id=${sid}` : ''}`);
    state.classes = Array.isArray(rows) && rows.length ? rows : [{ label: '5-A' }];
    if (state.roleView !== 'student' && !state.classes.some((c) => c.label === state.activeGrade)) {
      state.activeGrade = state.classes[0].label;
    }
    const sel = document.getElementById('active-class-select');
    if (sel) {
      sel.innerHTML = state.classes.map((c) => `<option value="${esc(c.label)}" ${c.label === state.activeGrade ? 'selected' : ''}>${esc(c.label)}</option>`).join('');
    }
  }

  async function loadAllData() {
    const sid = state.school?.id;
    const base = new URLSearchParams({ grade: state.activeGrade, view: state.roleView });
    if (sid != null) base.set('school_id', String(sid));

    const [students, diary, notices, leavesRes, schedRes] = await Promise.all([
      api(`/students?${base.toString()}`).catch(() => []),
      api(`/diary?${base.toString()}`).catch(() => []),
      api(`/notices?${base.toString()}`).catch(() => []),
      api(`/leaves?${base.toString()}`).catch(() => ({ leaves: [], summary: {} })),
      api(`/teacher-schedules?${base.toString()}`).catch(() => ({ days: [], periods: [], slots: [], summary: {} })),
    ]);

    state.students = Array.isArray(students) ? students : [];
    state.diary = Array.isArray(diary) ? diary : [];
    state.notices = Array.isArray(notices) ? notices : [];
    state.leaves = Array.isArray(leavesRes?.leaves) ? leavesRes.leaves : [];
    state.leaveSummary = leavesRes?.summary || {};
    state.schedule = schedRes || { days: [], periods: [], slots: [], summary: {} };
    renderView();
  }

  function connectRealtime() {
    if (sseSource) {
      try { sseSource.close(); } catch {}
    }
    const tok = getToken();
    if (!tok || typeof EventSource === 'undefined') return;
    const badge = document.getElementById('rt-badge');

    sseSource = new EventSource(`${API_BASE}/realtime/stream?token=${encodeURIComponent(tok)}`);
    sseSource.addEventListener('connected', () => {
      state.sseConnected = true;
      if (badge) {
        badge.className = 'badge rounded-pill text-bg-success-subtle border border-success-subtle text-success-emphasis px-2 py-2 d-inline-flex align-items-center gap-1';
        badge.innerHTML = '<span class="sl-dot bg-success"></span><span>Real-Time</span>';
      }
    });
    sseSource.addEventListener('sync', () => {
      clearTimeout(sseRefreshTimer);
      sseRefreshTimer = setTimeout(() => {
        if (!document.hidden) loadAllData();
      }, 300);
    });
    sseSource.onerror = () => {
      state.sseConnected = false;
      if (badge) {
        badge.className = 'badge rounded-pill text-bg-warning-subtle border border-warning-subtle text-warning-emphasis px-2 py-2 d-inline-flex align-items-center gap-1';
        badge.innerHTML = '<span class="sl-dot bg-warning"></span><span>Reconnecting</span>';
      }
    };
  }

  // ---------- View Renderers ----------
  function renderView() {
    const root = document.getElementById('main-viewport');
    if (!root) return;
    if (state.activeTab === 'attendance') root.innerHTML = viewAttendance();
    else if (state.activeTab === 'diary') root.innerHTML = viewDiary();
    else if (state.activeTab === 'notices') root.innerHTML = viewNotices();
    else if (state.activeTab === 'leaves') root.innerHTML = viewLeaves();
    else if (state.activeTab === 'schedule') root.innerHTML = viewSchedule();
    else root.innerHTML = viewOverview();
    bindViewEvents();
  }

  function viewOverview() {
    const total = state.students.length;
    const present = state.students.filter((s) => (s.status || '').toUpperCase() !== 'ABSENT').length;
    const activeTasks = state.diary.filter((d) => !d.done).length;
    const pendingLeaves = (state.leaveSummary.pending || 0) + (state.leaveSummary.recommended || 0);
    const todayPeriods = state.schedule?.summary?.today_periods || 0;
    const weeklyPeriods = state.schedule?.summary?.teaching_periods || 0;

    return `
      <div class="d-flex flex-wrap justify-content-between align-items-end gap-2 mb-4">
        <div>
          <div class="text-muted small fw-semibold">Welcome back, ${esc(state.session?.display_name || 'User')}</div>
          <h3 class="fw-bold mb-0">${esc(state.school?.name || 'ShikshaLite School')}</h3>
        </div>
        <span class="badge text-bg-light border text-dark px-3 py-2">
          <i class="bi bi-calendar3 me-1 text-primary"></i>Class ${esc(state.activeGrade)} • ${todayIso()}
        </span>
      </div>

      <div class="row g-3 mb-4">
        <div class="col-6 col-md-4 col-xl-2">
          <div class="card sl-kpi-card h-100">
            <div class="card-body">
              <div class="text-muted small fw-semibold">Students</div>
              <div class="fs-3 fw-bold text-primary mt-1">${total}</div>
              <div class="small text-muted">Class ${esc(state.activeGrade)}</div>
            </div>
          </div>
        </div>
        <div class="col-6 col-md-4 col-xl-2">
          <div class="card sl-kpi-card h-100">
            <div class="card-body">
              <div class="text-muted small fw-semibold">Present Today</div>
              <div class="fs-3 fw-bold text-success mt-1">${present}/${total}</div>
              <div class="small text-muted">${total ? Math.round((present / total) * 100) : 0}% attendance</div>
            </div>
          </div>
        </div>
        <div class="col-6 col-md-4 col-xl-2">
          <div class="card sl-kpi-card h-100">
            <div class="card-body">
              <div class="text-muted small fw-semibold">Open Tasks</div>
              <div class="fs-3 fw-bold text-warning mt-1">${activeTasks}</div>
              <div class="small text-muted">${state.diary.length} total entries</div>
            </div>
          </div>
        </div>
        <div class="col-6 col-md-4 col-xl-2">
          <div class="card sl-kpi-card h-100">
            <div class="card-body">
              <div class="text-muted small fw-semibold">Notices</div>
              <div class="fs-3 fw-bold text-danger mt-1">${state.notices.length}</div>
              <div class="small text-muted">Active circulars</div>
            </div>
          </div>
        </div>
        <div class="col-6 col-md-4 col-xl-2">
          <div class="card sl-kpi-card h-100">
            <div class="card-body">
              <div class="text-muted small fw-semibold">Pending Leaves</div>
              <div class="fs-3 fw-bold text-info mt-1">${pendingLeaves}</div>
              <div class="small text-muted">${state.leaves.length} total</div>
            </div>
          </div>
        </div>
        <div class="col-6 col-md-4 col-xl-2">
          <div class="card sl-kpi-card h-100">
            <div class="card-body">
              <div class="text-muted small fw-semibold">Timetable</div>
              <div class="fs-3 fw-bold text-dark mt-1">${todayPeriods}</div>
              <div class="small text-muted">${weeklyPeriods} periods/wk</div>
            </div>
          </div>
        </div>
      </div>

      <div class="row g-3">
        ${NAV_ITEMS.filter((n) => n.id !== 'overview').map((n) => `
          <div class="col-12 col-sm-6 col-lg-4">
            <div class="card sl-kpi-card h-100">
              <div class="card-body d-flex flex-column justify-content-between">
                <div class="d-flex align-items-center gap-3 mb-3">
                  <div class="p-2 rounded-3 bg-light border fs-4 ${n.color}"><i class="bi ${n.icon}"></i></div>
                  <h6 class="fw-bold mb-0">${esc(n.label)}</h6>
                </div>
                <button type="button" class="btn btn-outline-primary btn-sm fw-semibold align-self-start" data-jump-tab="${n.id}">
                  Open Module <i class="bi bi-arrow-right ms-1"></i>
                </button>
              </div>
            </div>
          </div>
        `).join('')}
      </div>
    `;
  }

  function viewAttendance() {
    const editable = canEditStaff();
    return `
      <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <div>
          <h4 class="fw-bold mb-0">Class ${esc(state.activeGrade)} Daily Attendance</h4>
          <div class="small text-muted">1-tap PostgreSQL attendance synced in real time</div>
        </div>
        ${editable ? `
          <div class="d-flex gap-2">
            <button type="button" id="btn-mark-all-present" class="btn btn-success btn-sm fw-semibold">
              <i class="bi bi-check2-all me-1"></i>Mark All Present
            </button>
            <button type="button" class="btn btn-primary btn-sm fw-semibold" data-bs-toggle="modal" data-bs-target="#addStudentModal">
              <i class="bi bi-person-plus me-1"></i>Add Student
            </button>
          </div>` : ''}
      </div>

      <div class="card border-0 shadow-sm rounded-4 overflow-hidden">
        <div class="table-responsive">
          <table class="table table-hover align-middle mb-0">
            <thead class="table-light">
              <tr>
                <th>Roll</th>
                <th>Student Name</th>
                <th>Status</th>
                ${editable ? '<th class="text-end">Actions</th>' : ''}
              </tr>
            </thead>
            <tbody>
              ${state.students.length === 0 ? `
                <tr><td colspan="${editable ? 4 : 3}" class="text-center py-5 text-muted">No students in Class ${esc(state.activeGrade)} yet.</td></tr>
              ` : state.students.map((s) => {
                const st = String(s.status || 'PRESENT').toUpperCase();
                return `
                  <tr>
                    <td class="fw-bold font-monospace">${esc(s.roll_no)}</td>
                    <td>
                      <div class="fw-semibold">${esc(s.full_name)}</div>
                      ${s.commute_mode ? `<span class="badge text-bg-light border text-secondary">${esc(s.commute_mode)}</span>` : ''}
                    </td>
                    <td>
                      <div class="btn-group btn-group-sm" role="group">
                        ${['PRESENT', 'HALF-DAY', 'ABSENT'].map((opt) => {
                          const active = st === opt;
                          const color = opt === 'PRESENT' ? 'success' : opt === 'HALF-DAY' ? 'warning' : 'danger';
                          return `<button type="button" class="btn ${active ? `btn-${color}` : `btn-outline-secondary`} btn-att-toggle"
                                    data-stu-id="${s.id}" data-status="${opt}" ${editable ? '' : 'disabled'}>${opt}</button>`;
                        }).join('')}
                      </div>
                    </td>
                    ${editable ? `
                      <td class="text-end">
                        <button type="button" class="btn btn-outline-danger btn-sm btn-del-stu" data-stu-id="${s.id}" data-stu-name="${esc(s.full_name)}">
                          <i class="bi bi-trash"></i>
                        </button>
                      </td>` : ''}
                  </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  function viewDiary() {
    const editable = canEditStaff();
    return `
      <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <div>
          <h4 class="fw-bold mb-0">Class ${esc(state.activeGrade)} Assignments &amp; Diary</h4>
          <div class="small text-muted">Homework tasks and daily classroom notes</div>
        </div>
        ${editable ? `
          <button type="button" class="btn btn-primary btn-sm fw-semibold" data-bs-toggle="modal" data-bs-target="#addDiaryModal">
            <i class="bi bi-plus-lg me-1"></i>Post Entry
          </button>` : ''}
      </div>

      ${state.diary.length === 0 ? `
        <div class="alert alert-light border text-center py-4 text-muted">No diary or assignment entries for Class ${esc(state.activeGrade)}.</div>
      ` : `<div class="row g-3">
        ${state.diary.map((d) => `
          <div class="col-12 col-md-6">
            <div class="card border-0 shadow-sm rounded-4 h-100 ${d.done ? 'opacity-75' : ''}">
              <div class="card-body">
                <div class="d-flex justify-content-between align-items-center mb-2">
                  <div class="d-flex gap-1">
                    <span class="badge ${d.entry_type === 'ASSIGNMENT' ? 'text-bg-warning' : 'text-bg-primary'}">${esc(d.entry_type)}</span>
                    <span class="badge text-bg-light border text-dark">${esc(d.subject)}</span>
                  </div>
                  <small class="text-muted">${esc(d.due_date || '')}</small>
                </div>
                <h6 class="fw-bold ${d.done ? 'text-decoration-line-through' : ''}">${esc(d.title)}</h6>
                <p class="small text-muted mb-3">${esc(d.details || '')}</p>
                ${editable ? `
                  <div class="d-flex gap-2">
                    <button type="button" class="btn btn-sm ${d.done ? 'btn-success' : 'btn-outline-success'} btn-toggle-diary" data-id="${d.id}" data-done="${d.done ? '1' : '0'}">
                      <i class="bi bi-check-lg me-1"></i>${d.done ? 'Completed' : 'Mark Done'}
                    </button>
                    <button type="button" class="btn btn-sm btn-outline-danger btn-del-diary" data-id="${d.id}">Delete</button>
                  </div>` : ''}
              </div>
            </div>
          </div>`).join('')}
      </div>`}
    `;
  }

  function viewNotices() {
    const editable = canEditStaff();
    return `
      <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <div>
          <h4 class="fw-bold mb-0">Notice Board &amp; Announcements</h4>
          <div class="small text-muted">Class ${esc(state.activeGrade)} circulars and updates</div>
        </div>
        ${editable ? `
          <button type="button" class="btn btn-danger btn-sm fw-semibold" data-bs-toggle="modal" data-bs-target="#addNoticeModal">
            <i class="bi bi-megaphone me-1"></i>Publish Notice
          </button>` : ''}
      </div>

      ${state.notices.length === 0 ? `
        <div class="alert alert-light border text-center py-4 text-muted">No notices posted for Class ${esc(state.activeGrade)}.</div>
      ` : `<div class="d-flex flex-column gap-3">
        ${state.notices.map((n) => `
          <div class="card border-0 shadow-sm rounded-4 ${n.pinned ? 'border-start border-4 border-warning' : ''}">
            <div class="card-body">
              <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
                <div class="d-flex align-items-center gap-2">
                  ${n.pinned ? '<span class="badge text-bg-warning">Pinned</span>' : ''}
                  <span class="badge text-bg-danger-subtle text-danger-emphasis">${esc(n.category)}</span>
                  <small class="text-muted">${esc(n.notice_date || '')}</small>
                </div>
                ${editable ? `
                  <div class="d-flex gap-2">
                    <button type="button" class="btn btn-sm btn-outline-secondary btn-pin-notice" data-id="${n.id}" data-pinned="${n.pinned ? '1' : '0'}">
                      ${n.pinned ? 'Unpin' : 'Pin'}
                    </button>
                    <button type="button" class="btn btn-sm btn-outline-danger btn-del-notice" data-id="${n.id}">Delete</button>
                  </div>` : ''}
              </div>
              <h6 class="fw-bold mb-1">${esc(n.title)}</h6>
              <p class="small text-muted mb-0">${esc(n.body)}</p>
            </div>
          </div>`).join('')}
      </div>`}
    `;
  }

  function viewLeaves() {
    const canApprove = state.roleView === 'management' || state.roleView === 'teacher';
    const badgeColor = (st) => ({
      APPROVED: 'text-bg-success',
      REJECTED: 'text-bg-danger',
      RECOMMENDED: 'text-bg-info',
      CANCELLED: 'text-bg-secondary',
    }[st] || 'text-bg-warning');

    return `
      <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <div>
          <h4 class="fw-bold mb-0">Leave Management</h4>
          <div class="small text-muted">Hierarchical approval matrix synced with attendance</div>
        </div>
        <button type="button" class="btn btn-primary btn-sm fw-semibold" data-bs-toggle="modal" data-bs-target="#applyLeaveModal">
          <i class="bi bi-plus-lg me-1"></i>Apply Leave
        </button>
      </div>

      ${state.leaves.length === 0 ? `
        <div class="alert alert-light border text-center py-4 text-muted">No leave requests found.</div>
      ` : `<div class="card border-0 shadow-sm rounded-4 overflow-hidden">
        <div class="table-responsive">
          <table class="table table-hover align-middle mb-0">
            <thead class="table-light">
              <tr>
                <th>Applicant</th>
                <th>Type &amp; Dates</th>
                <th>Reason</th>
                <th>Status</th>
                ${canApprove ? '<th class="text-end">Action</th>' : ''}
              </tr>
            </thead>
            <tbody>
              ${state.leaves.map((lv) => {
                const open = lv.status === 'PENDING' || lv.status === 'RECOMMENDED';
                return `
                  <tr>
                    <td>
                      <div class="fw-semibold">${esc(lv.applicant_name)}</div>
                      <span class="badge text-bg-light border text-uppercase text-secondary">${esc(lv.applicant_role)}</span>
                    </td>
                    <td>
                      <div class="fw-semibold small">${esc(lv.leave_type)} (${lv.total_days}d)</div>
                      <div class="small text-muted font-monospace">${esc(lv.start_date)} → ${esc(lv.end_date)}</div>
                    </td>
                    <td class="small" style="max-width: 260px;">${esc(lv.reason)}</td>
                    <td><span class="badge ${badgeColor(lv.status)}">${esc(lv.status)}</span></td>
                    ${canApprove ? `
                      <td class="text-end">
                        ${open ? `
                          <div class="btn-group btn-group-sm">
                            <button type="button" class="btn btn-success btn-leave-act" data-id="${lv.id}" data-act="APPROVE">Approve</button>
                            <button type="button" class="btn btn-outline-danger btn-leave-act" data-id="${lv.id}" data-act="REJECT">Reject</button>
                          </div>` : '<span class="text-muted small">Closed</span>'}
                      </td>` : ''}
                  </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>`}
    `;
  }

  function viewSchedule() {
    const days = state.schedule.days || ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];
    const periods = state.schedule.periods || [];
    const slots = state.schedule.slots || [];
    const map = {};
    slots.forEach((s) => { map[`${s.day_of_week}::${s.period_no}`] = s; });

    return `
      <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <div>
          <h4 class="fw-bold mb-0">Weekly Schedule</h4>
          <div class="small text-muted">${esc(state.schedule.active_teacher?.full_name || 'Faculty Timetable')} • Mon–Sat</div>
        </div>
        <span class="badge text-bg-primary-subtle text-primary-emphasis px-3 py-2">
          Today: ${esc(state.schedule.today_day || 'MONDAY')}
        </span>
      </div>

      <div class="card border-0 shadow-sm rounded-4 overflow-hidden">
        <div class="table-responsive">
          <table class="table table-bordered align-middle mb-0 text-center small">
            <thead class="table-light">
              <tr>
                <th style="width: 110px;">Period</th>
                ${days.map((d) => `<th class="${d === state.schedule.today_day ? 'table-primary' : ''}">${d.slice(0, 3)}</th>`).join('')}
              </tr>
            </thead>
            <tbody>
              ${periods.slice(0, 6).map((p) => `
                <tr>
                  <td class="fw-bold bg-light">
                    <div>P${p.period_no}</div>
                    <div class="text-muted font-monospace" style="font-size: 0.7rem;">${esc(p.start_time)}–${esc(p.end_time)}</div>
                  </td>
                  ${days.map((d) => {
                    const sl = map[`${d}::${p.period_no}`];
                    if (!sl) return '<td class="text-muted">—</td>';
                    const cls = sl.slot_type === 'FREE' ? 'bg-light text-muted' : 'bg-primary-subtle';
                    return `<td class="${cls}">
                      <div class="fw-bold text-dark">${esc(sl.subject)}</div>
                      ${sl.grade ? `<span class="badge text-bg-light border text-dark">${esc(sl.grade)}</span>` : ''}
                    </td>`;
                  }).join('')}
                </tr>`).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  // ---------- Event Binding ----------
  function bindViewEvents() {
    document.querySelectorAll('[data-jump-tab]').forEach((b) => {
      b.addEventListener('click', () => {
        state.activeTab = b.dataset.jumpTab;
        renderNav();
        renderView();
      });
    });

    document.querySelectorAll('.btn-att-toggle').forEach((b) => {
      b.addEventListener('click', async () => {
        try {
          await api(`/students/${b.dataset.stuId}/attendance`, {
            method: 'PATCH',
            body: JSON.stringify({ status: b.dataset.status }),
          });
          showToast(`Marked ${b.dataset.status}`);
          await loadAllData();
        } catch (err) {
          showToast(err.message, 'danger');
        }
      });
    });

    document.getElementById('btn-mark-all-present')?.addEventListener('click', async () => {
      const pending = state.students.filter((s) => (s.status || '').toUpperCase() !== 'PRESENT');
      await Promise.all(pending.map((s) => api(`/students/${s.id}/attendance`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'PRESENT' }),
      })));
      showToast('All students marked PRESENT');
      await loadAllData();
    });

    document.querySelectorAll('.btn-del-stu').forEach((b) => {
      b.addEventListener('click', async () => {
        if (!window.confirm(`Delete ${b.dataset.stuName}?`)) return;
        try {
          await api(`/students/${b.dataset.stuId}`, { method: 'DELETE' });
          showToast('Student deleted', 'warning');
          await loadAllData();
        } catch (err) {
          showToast(err.message, 'danger');
        }
      });
    });

    document.querySelectorAll('.btn-toggle-diary').forEach((b) => {
      b.addEventListener('click', async () => {
        try {
          await api(`/diary/${b.dataset.id}`, {
            method: 'PATCH',
            body: JSON.stringify({ done: b.dataset.done !== '1' }),
          });
          await loadAllData();
        } catch (err) { showToast(err.message, 'danger'); }
      });
    });

    document.querySelectorAll('.btn-del-diary').forEach((b) => {
      b.addEventListener('click', async () => {
        try {
          await api(`/diary/${b.dataset.id}`, { method: 'DELETE' });
          showToast('Entry deleted', 'warning');
          await loadAllData();
        } catch (err) { showToast(err.message, 'danger'); }
      });
    });

    document.querySelectorAll('.btn-pin-notice').forEach((b) => {
      b.addEventListener('click', async () => {
        try {
          await api(`/notices/${b.dataset.id}`, {
            method: 'PATCH',
            body: JSON.stringify({ pinned: b.dataset.pinned !== '1' }),
          });
          await loadAllData();
        } catch (err) { showToast(err.message, 'danger'); }
      });
    });

    document.querySelectorAll('.btn-del-notice').forEach((b) => {
      b.addEventListener('click', async () => {
        try {
          await api(`/notices/${b.dataset.id}`, { method: 'DELETE' });
          showToast('Notice deleted', 'warning');
          await loadAllData();
        } catch (err) { showToast(err.message, 'danger'); }
      });
    });

    document.querySelectorAll('.btn-leave-act').forEach((b) => {
      b.addEventListener('click', async () => {
        try {
          await api(`/leaves/${b.dataset.id}/action`, {
            method: 'PATCH',
            body: JSON.stringify({ action: b.dataset.act, remarks: '' }),
          });
          showToast(`Leave ${b.dataset.act.toLowerCase()}d`);
          await loadAllData();
        } catch (err) { showToast(err.message, 'danger'); }
      });
    });
  }

  // ---------- Global Static Listeners (Modals & Navbar) ----------
  function bindStaticListeners() {
    document.getElementById('diary-due').value = todayIso();
    document.getElementById('leave-start').value = todayIso();
    document.getElementById('leave-end').value = todayIso();

    document.getElementById('brand-reload-link')?.addEventListener('click', (e) => {
      e.preventDefault();
      state.activeTab = 'overview';
      renderNav();
      loadAllData();
    });

    document.getElementById('active-class-select')?.addEventListener('change', (e) => {
      state.activeGrade = e.target.value;
      loadAllData();
    });

    document.querySelectorAll('.role-switch-btn').forEach((b) => {
      b.addEventListener('click', () => {
        state.roleView = b.dataset.role;
        hydrateHeader();
        loadAllData();
      });
    });

    document.getElementById('btn-sign-out')?.addEventListener('click', async () => {
      const role = state.session?.role || 'management';
      try { await api('/auth/logout', { method: 'POST' }); } catch {}
      localStorage.removeItem(AUTH_KEY);
      window.location.replace(loginUrlFor(role));
    });

    document.getElementById('form-add-student')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await api('/students', {
          method: 'POST',
          body: JSON.stringify({
            school_id: state.school?.id,
            grade: state.activeGrade,
            roll_no: document.getElementById('stu-roll').value.trim(),
            full_name: document.getElementById('stu-name').value.trim(),
            father_name: document.getElementById('stu-father-name').value.trim(),
            father_phone: document.getElementById('stu-father-phone').value.trim(),
            dob: document.getElementById('stu-dob').value.trim(),
            commute_mode: document.getElementById('stu-commute').value.trim(),
          }),
        });
        e.target.reset();
        hideModal('addStudentModal');
        showToast('Student added!');
        await loadAllData();
      } catch (err) { showToast(err.message, 'danger'); }
    });

    document.getElementById('form-add-diary')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await api('/diary', {
          method: 'POST',
          body: JSON.stringify({
            school_id: state.school?.id,
            grade: state.activeGrade,
            entry_type: document.getElementById('diary-type').value,
            subject: document.getElementById('diary-subject').value.trim() || 'General',
            title: document.getElementById('diary-title').value.trim(),
            details: document.getElementById('diary-details').value.trim(),
            due_date: document.getElementById('diary-due').value,
          }),
        });
        e.target.reset();
        document.getElementById('diary-due').value = todayIso();
        hideModal('addDiaryModal');
        showToast('Diary entry posted!');
        await loadAllData();
      } catch (err) { showToast(err.message, 'danger'); }
    });

    document.getElementById('form-add-notice')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await api('/notices', {
          method: 'POST',
          body: JSON.stringify({
            school_id: state.school?.id,
            grade: state.activeGrade,
            category: document.getElementById('notice-category').value,
            title: document.getElementById('notice-title').value.trim(),
            body: document.getElementById('notice-body').value.trim(),
            notice_date: todayIso(),
            pinned: document.getElementById('notice-pinned').checked,
          }),
        });
        e.target.reset();
        hideModal('addNoticeModal');
        showToast('Notice published!');
        await loadAllData();
      } catch (err) { showToast(err.message, 'danger'); }
    });

    document.getElementById('form-apply-leave')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await api('/leaves', {
          method: 'POST',
          body: JSON.stringify({
            school_id: state.school?.id,
            grade: state.activeGrade,
            leave_type: document.getElementById('leave-type').value,
            start_date: document.getElementById('leave-start').value,
            end_date: document.getElementById('leave-end').value,
            reason: document.getElementById('leave-reason').value.trim(),
          }),
        });
        e.target.reset();
        document.getElementById('leave-start').value = todayIso();
        document.getElementById('leave-end').value = todayIso();
        hideModal('applyLeaveModal');
        showToast('Leave request submitted!');
        await loadAllData();
      } catch (err) { showToast(err.message, 'danger'); }
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    bindStaticListeners();
    boot();
  });
})();
