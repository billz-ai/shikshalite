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
    studentSearch: '',
    moduleSearch: '',
    moduleCategory: 'ALL',
    students: [],
    reportsData: { tests: [], active_test: null, subjects: [], reports: [], show_raw_marks: true },
    activeTestId: null,
    feeStructure: [],
    allFeeStructure: [],
    diary: [],
    notices: [],
    leaves: [],
    leaveSummary: {},
    leaveMeta: { viewer_tier: '', viewer_designation: '', viewer_is_sub_coordinator: false },
    activeScheduleTeacherId: null,
    schedule: { days: [], periods: [], slots: [], summary: {}, today_day: 'MONDAY' },
    sseConnected: false,
    feeDraft: null,
    lastUpiLink: '',
    certificates: [],
    previewCert: null,
    ptmSlots: [],
    calendarData: { events: [], due_reminders: [], reminder_logs: [] },
    calendarTypeFilter: 'ALL',
    waGroups: { active_group: null, groups: [] },
    showWaMembers: false,
    hpcStudentId: null,
    parakhData: { student_id: null, parakh_voices: null, micro_logs: [] },
    quickLogVoice: 'TEACHER',
    quickLogLevel: 'Proficient',
    dpdpAudit: [],
    collegeCatalog: null,
    collegeOverview: null,
    collegeSubTab: 'streams',
    collegeCatalogMode: 'PU',
    collegeCatalogStream: 'Science',
    cmTrack: 'SCHOOL',
    bsiUpload: null,
    noticeFilter: 'LIVE',
    principalDigest: null,
    digestLoading: false,
    digestWeekEnd: '',
    marksGridMode: 'auto',
    marksGridDirtyKeys: {},
    teachers: [],
    teacherAttDate: new Date().toISOString().slice(0, 10),
    teacherSubTab: 'attendance', // attendance | reviews
    teacherReviewsData: { reviews: [], teacher_summaries: [], total_reviews: 0 },
    reviewFilterTeacherId: '',
    submittedReviews: [],
    rolePermissions: null,
    permsDraft: null,
    permsRoleTab: 'teacher',
    udiseScope: 'grade', // grade | all
    udiseData: { total_students: 0, ready_count: 0, issue_count: 0, readiness_pct: 100, issues: [] },
    activityData: { logs: [], summary: {}, modules: [] },
    activityFilters: { actor_role: '', action_type: '', module: 'ALL', search: '', start_date: '', end_date: '' },
    analyticsMonth: new Date().toISOString().slice(0, 7),
    dropoffAlerts: { grade: '5-A', alert_count: 0, alerts: [] },
    attSubTab: 'daily', // daily | monthly | custom
    attReportMonth: new Date().toISOString().slice(0, 7),
    attReportGrade: 'CURRENT', // CURRENT | ALL
    attCustomStart: new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().slice(0, 10),
    attCustomEnd: new Date().toISOString().slice(0, 10),
    attCustomGrade: 'CURRENT', // CURRENT | ALL
    attReportData: { start_date: '', end_date: '', total_students: 0, records: [] },
    attCustomReportData: { start_date: '', end_date: '', total_students: 0, records: [] },
    tarLastRecords: [],
    tarLastMeta: { start_date: '', end_date: '' },
    managementMembers: [],
    mgmtSearch: '',
    teacherSearch: '',
  };

  let sseSource = null;
  let sseRefreshTimer = null;

  const NAV_ITEMS = [
    { id: 'overview', group: 'Command Center', label: 'Dashboard Hub', desc: 'School overview & quick actions', icon: 'bi-grid-1x2-fill', color: 'text-primary', tone: 'primary' },
    { id: 'digest', group: 'Command Center', label: 'Principal Digest', desc: 'Printable 1-page Monday-morning weekly summary', icon: 'bi-newspaper', color: 'text-primary', tone: 'primary', mgmtOnly: true },
    { id: 'management_details', group: 'People & Directory', label: 'Management Details', desc: 'Principal, VP & leadership profiles', icon: 'bi-building-fill-gear', color: 'text-primary', tone: 'primary', mgmtOnly: true },
    { id: 'teacher_details', group: 'People & Directory', label: 'Teacher Details', desc: 'Faculty directory & profiles', icon: 'bi-person-badge-fill', color: 'text-info', tone: 'info', staffOnly: true },
    { id: 'students', group: 'People & Directory', label: 'Student Details', desc: 'Student records & guardian contacts', icon: 'bi-person-vcard-fill', color: 'text-primary', tone: 'primary' },
    { id: 'attendance', group: 'Academics & Daily', label: 'Daily Attendance', desc: 'Roll call & attendance reports', icon: 'bi-person-check-fill', color: 'text-success', tone: 'success' },
    { id: 'reports', group: 'Academics & Daily', label: 'Reports & Marks', desc: 'Exam marks, grades & report cards', icon: 'bi-bar-chart-line-fill', color: 'text-info', tone: 'info' },
    { id: 'hpc', group: 'Academics & Daily', label: '4-Voice PARAKH HPC', desc: 'NEP 2020 holistic progress & logs', icon: 'bi-stars', color: 'text-primary', tone: 'primary' },
    { id: 'diary', group: 'Academics & Daily', label: 'Assignments & Diary', desc: 'Homework & daily class updates', icon: 'bi-journal-text', color: 'text-warning', tone: 'warning' },
    { id: 'schedule', group: 'Academics & Daily', label: 'Weekly Schedule', desc: 'Mon–Sat teaching timetable', icon: 'bi-table', color: 'text-secondary', tone: 'slate' },
    { id: 'college', group: 'Higher Education', label: 'PU & Degree College', desc: 'Streams, subjects, IA+SEE, SGPA & hall tickets', icon: 'bi-mortarboard-fill', color: 'text-primary', tone: 'primary', collegeOnly: true },
    { id: 'analytics', group: 'Operations & Finance', label: 'Graphical Analysis', desc: 'Performance & attendance charts', icon: 'bi-pie-chart-fill', color: 'text-primary', tone: 'primary' },
    { id: 'fees', group: 'Operations & Finance', label: 'Fees & UPI QR', desc: 'Fee structure, balances & receipts', icon: 'bi-qr-code-scan', color: 'text-success', tone: 'success' },
    { id: 'certs', group: 'Operations & Finance', label: 'Official Certificates (QR)', desc: 'Bonafide, TC & QR verification', icon: 'bi-patch-check-fill', color: 'text-primary', tone: 'primary' },
    { id: 'ptm', group: 'Operations & Finance', label: 'PTM Slot Scheduler', desc: 'Parent-teacher meeting time slots', icon: 'bi-clock-history', color: 'text-primary', tone: 'primary' },
    { id: 'calendar', group: 'Engagement & Staff', label: 'Calendar & WhatsApp', desc: 'School events & group reminders', icon: 'bi-calendar-event-fill', color: 'text-success', tone: 'success' },
    { id: 'notices', group: 'Engagement & Staff', label: 'Notice Board', desc: 'Class circulars & announcements', icon: 'bi-megaphone-fill', color: 'text-danger', tone: 'danger' },
    { id: 'teachers', group: 'Engagement & Staff', label: 'Staff Attendance & Reviews', desc: 'Faculty roll call & exam feedback', icon: 'bi-person-workspace', color: 'text-primary', tone: 'primary' },
    { id: 'leaves', group: 'Engagement & Staff', label: 'Leave Management', desc: 'Leave requests & approval workflow', icon: 'bi-calendar2-check-fill', color: 'text-info', tone: 'info' },
    { id: 'udise', group: 'Governance & Compliance', label: 'UDISE+ Validator', desc: 'UDISE+ readiness & CSV export', icon: 'bi-patch-check', color: 'text-success', tone: 'success', mgmtOnly: true },
    { id: 'dpdp', group: 'Governance & Compliance', label: 'DPDP Consent Vault', desc: 'Parental consent & erasure audit', icon: 'bi-shield-lock-fill', color: 'text-success', tone: 'success', mgmtOnly: true },
    { id: 'permissions', group: 'Governance & Compliance', label: 'Role Permissions', desc: 'Teacher & Student access rules', icon: 'bi-sliders', color: 'text-primary', tone: 'primary', mgmtOnly: true },
    { id: 'activity', group: 'Governance & Compliance', label: 'Activity Logs', desc: 'Teacher & Student change history', icon: 'bi-activity', color: 'text-danger', tone: 'danger', mgmtOnly: true },
  ];

  // ---------- Pure-JS Offline ISO/IEC 18004 QR Code Generator (Versions 1..10, ECC L) ----------
  const QR_L_PARAMS = {
    1: [26, 7, 1, 19, 0, 0], 2: [44, 10, 1, 34, 0, 0], 3: [70, 15, 1, 55, 0, 0],
    4: [100, 20, 1, 80, 0, 0], 5: [134, 26, 1, 108, 0, 0], 6: [172, 18, 2, 68, 0, 0],
    7: [196, 20, 2, 78, 0, 0], 8: [242, 24, 2, 97, 0, 0], 9: [292, 30, 2, 116, 0, 0],
    10: [346, 18, 2, 68, 2, 69],
  };
  const QR_ALIGN = {
    1: [], 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30],
    6: [6, 34], 7: [6, 22, 38], 8: [6, 24, 42], 9: [6, 26, 46], 10: [6, 28, 50],
  };
  const QR_EXP = new Uint8Array(512);
  const QR_LOG = new Uint8Array(256);
  (function () {
    let x = 1;
    for (let i = 0; i < 255; i++) { QR_EXP[i] = x; QR_LOG[x] = i; x <<= 1; if (x & 0x100) x ^= 0x11d; }
    for (let i = 255; i < 512; i++) QR_EXP[i] = QR_EXP[i - 255];
  })();
  function qrMul(a, b) { return a === 0 || b === 0 ? 0 : QR_EXP[QR_LOG[a] + QR_LOG[b]]; }
  function qrRsEncode(data, ecLen) {
    let poly = [1];
    for (let i = 0; i < ecLen; i++) {
      const nxt = new Array(poly.length + 1).fill(0);
      for (let j = 0; j < poly.length; j++) { nxt[j] ^= poly[j]; nxt[j + 1] ^= qrMul(poly[j], QR_EXP[i]); }
      poly = nxt;
    }
    const buf = data.concat(new Array(ecLen).fill(0));
    for (let i = 0; i < data.length; i++) {
      const coef = buf[i];
      if (coef !== 0) for (let j = 1; j < poly.length; j++) buf[i + j] ^= qrMul(poly[j], coef);
    }
    return buf.slice(data.length);
  }
  function buildQrMatrix(text) {
    const bytes = Array.from(new TextEncoder().encode(String(text || '')));
    let ver = 10;
    for (let v = 1; v <= 10; v++) {
      const [, , b1, d1, b2, d2] = QR_L_PARAMS[v];
      if (4 + (v < 10 ? 8 : 16) + bytes.length * 8 <= (b1 * d1 + b2 * d2) * 8) { ver = v; break; }
    }
    const raw = bytes.slice(0, 270);
    const [, ecCw, b1, d1, b2, d2] = QR_L_PARAMS[ver];
    const dataCap = b1 * d1 + b2 * d2;
    const bits = [];
    const push = (val, n) => { for (let i = n - 1; i >= 0; i--) bits.push((val >> i) & 1); };
    push(0b0100, 4); push(raw.length, ver < 10 ? 8 : 16);
    raw.forEach((b) => push(b, 8));
    push(0, Math.min(4, dataCap * 8 - bits.length));
    while (bits.length % 8 !== 0) bits.push(0);
    const cw = [];
    for (let i = 0; i < bits.length; i += 8) {
      let v = 0; for (let j = 0; j < 8; j++) v = (v << 1) | bits[i + j]; cw.push(v);
    }
    const pad = [0xec, 0x11]; let pi = 0;
    while (cw.length < dataCap) cw.push(pad[pi++ & 1]);
    const dBlocks = []; const eBlocks = []; let idx = 0;
    for (let i = 0; i < b1; i++) { const blk = cw.slice(idx, idx + d1); idx += d1; dBlocks.push(blk); eBlocks.push(qrRsEncode(blk, ecCw)); }
    for (let i = 0; i < b2; i++) { const blk = cw.slice(idx, idx + d2); idx += d2; dBlocks.push(blk); eBlocks.push(qrRsEncode(blk, ecCw)); }
    const finalCw = [];
    const maxD = Math.max(...dBlocks.map((b) => b.length));
    for (let i = 0; i < maxD; i++) dBlocks.forEach((b) => { if (i < b.length) finalCw.push(b[i]); });
    for (let i = 0; i < ecCw; i++) eBlocks.forEach((b) => finalCw.push(b[i]));
    const size = ver * 4 + 17;
    const mat = Array.from({ length: size }, () => new Array(size).fill(0));
    const fn = Array.from({ length: size }, () => new Array(size).fill(false));
    const setFn = (r, c, v) => { if (r >= 0 && r < size && c >= 0 && c < size) { mat[r][c] = v ? 1 : 0; fn[r][c] = true; } };
    const finder = (r0, c0) => {
      for (let dr = -1; dr <= 7; dr++) for (let dc = -1; dc <= 7; dc++) {
        const inO = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        setFn(r0 + dr, c0 + dc, inO && (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4)));
      }
    };
    finder(0, 0); finder(0, size - 7); finder(size - 7, 0);
    for (const r0 of QR_ALIGN[ver]) for (const c0 of QR_ALIGN[ver]) {
      if (fn[r0][c0]) continue;
      for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) setFn(r0 + dr, c0 + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
    }
    for (let i = 8; i < size - 8; i++) { if (!fn[6][i]) setFn(6, i, i % 2 === 0); if (!fn[i][6]) setFn(i, 6, i % 2 === 0); }
    setFn(size - 8, 8, 1);
    for (let i = 0; i < 9; i++) { if (!fn[8][i]) setFn(8, i, 0); if (!fn[i][8]) setFn(i, 8, 0); }
    for (let i = 0; i < 8; i++) { setFn(8, size - 1 - i, 0); setFn(size - 1 - i, 8, 0); }
    if (ver >= 7) {
      let remV = ver; for (let i = 0; i < 12; i++) remV = (remV << 1) ^ ((remV >> 11) * 0x1f25);
      const vbits = (ver << 12) | remV;
      for (let i = 0; i < 18; i++) { const bit = (vbits >> i) & 1; setFn(size - 11 + (i % 3), Math.floor(i / 3), bit); setFn(Math.floor(i / 3), size - 11 + (i % 3), bit); }
    }
    const dBits = []; finalCw.forEach((c) => { for (let i = 7; i >= 0; i--) dBits.push((c >> i) & 1); });
    let bi = 0; let up = true;
    for (let col = size - 1; col > 0; col -= 2) {
      if (col === 6) col--;
      for (let step = 0; step < size; step++) {
        const r = up ? size - 1 - step : step;
        for (const dc of [0, -1]) { const c = col + dc; if (!fn[r][c]) mat[r][c] = bi < dBits.length ? dBits[bi++] : 0; }
      }
      up = !up;
    }
    for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) if (!fn[r][c] && (r + c) % 2 === 0) mat[r][c] ^= 1;
    let remF = 0b01000; for (let i = 0; i < 10; i++) remF = (remF << 1) ^ ((remF >> 9) * 0x537);
    const fBits = ((0b01000 << 10) | remF) ^ 0x5412;
    for (let i = 0; i < 6; i++) setFn(8, i, (fBits >> (14 - i)) & 1);
    setFn(8, 7, (fBits >> 8) & 1); setFn(8, 8, (fBits >> 7) & 1); setFn(7, 8, (fBits >> 6) & 1);
    for (let i = 0; i < 6; i++) setFn(5 - i, 8, (fBits >> (5 - i)) & 1);
    for (let i = 0; i < 8; i++) setFn(8, size - 1 - i, (fBits >> i) & 1);
    for (let i = 0; i < 7; i++) setFn(size - 7 + i, 8, (fBits >> (14 - i)) & 1);
    return mat;
  }
  function qrToSvgDataUrl(text) {
    const mat = buildQrMatrix(text);
    const n = mat.length; const q = 4; const total = n + q * 2;
    let paths = '';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (mat[r][c]) paths += `M${c + q},${r + q}h1v1h-1z`;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges"><rect width="${total}" height="${total}" fill="#fff"/><path d="${paths}" fill="#0f172a"/></svg>`;
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  }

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

  function formatINR(num) {
    const val = Number(num || 0);
    return '₹' + Math.round(val).toLocaleString('en-IN');
  }

  function computeGrade(pct) {
    if (pct === null || pct === undefined || Number.isNaN(pct)) return 'N/A';
    if (pct >= 90) return 'A+';
    if (pct >= 80) return 'A';
    if (pct >= 70) return 'B+';
    if (pct >= 60) return 'B';
    if (pct >= 50) return 'C+';
    if (pct >= 40) return 'C';
    return 'F';
  }

  function gradeBadgeClass(g) {
    if (g === 'A+' || g === 'A') return 'text-bg-success';
    if (g === 'B+' || g === 'B') return 'text-bg-primary';
    if (g === 'C+' || g === 'C') return 'text-bg-warning';
    if (g === 'F') return 'text-bg-danger';
    return 'text-bg-secondary';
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

  function canManageFees() {
    return (state.session?.role === 'admin' || state.session?.role === 'management') && state.roleView === 'management';
  }

  function canEditAdminOrMgmt() {
    return (state.session?.role === 'admin' || state.session?.role === 'management') && state.roleView === 'management';
  }

  function canManageClasses() {
    if (canManageFees()) return true;
    if (state.roleView === 'teacher' && state.rolePermissions?.teacher?.features?.manage_classes) return true;
    return false;
  }

  function showToast(message, variant = 'success') {
    const stack = document.getElementById('toast-stack');
    if (!stack) return;
    message = window.SL_I18N ? window.SL_I18N.t(String(message || '')) : message;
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
      const t = new window.bootstrap.Toast(el, { delay: 3200 });
      t.show();
      el.addEventListener('hidden.bs.toast', () => el.remove());
    } else {
      el.classList.add('show');
      setTimeout(() => el.remove(), 3200);
    }
  }

  function showModal(id) {
    const el = document.getElementById(id);
    if (!el || !window.bootstrap?.Modal) return;
    window.bootstrap.Modal.getOrCreateInstance(el).show();
  }

  function hideModal(id) {
    const el = document.getElementById(id);
    if (!el || !window.bootstrap?.Modal) return;
    window.bootstrap.Modal.getOrCreateInstance(el).hide();
  }

  function normalizeStudentFee(stu) {
    const raw = (stu && typeof stu.fee === 'object' && stu.fee) ? stu.fee : null;
    if (raw) {
      const isWaiver = Boolean(raw.rteWaiver || String(raw.status || '').toUpperCase() === 'RTE_WAIVER');
      const total = isWaiver ? 0 : Math.max(0, Number(raw.totalFee ?? raw.monthlyFee ?? 0));
      const paid = isWaiver ? 0 : Math.max(0, Number(raw.paidAmount ?? (raw.status === 'PAID' ? total : 0)));
      const balance = isWaiver ? 0 : Math.max(0, Math.round((total - paid) * 100) / 100);
      const status = isWaiver ? 'RTE_WAIVER' : (paid > 0 && balance > 0 ? 'PARTIAL' : (paid > 0 && balance === 0 ? 'PAID' : 'PENDING'));
      return {
        rteWaiver: isWaiver,
        items: Array.isArray(raw.items) ? raw.items : [],
        selectedItemIds: Array.isArray(raw.selectedItemIds) ? raw.selectedItemIds : (Array.isArray(raw.items) ? raw.items.map((x) => x.id) : []),
        totalFee: total,
        paidAmount: paid,
        balanceDue: balance,
        status,
        payments: Array.isArray(raw.payments) ? raw.payments : [],
      };
    }
    const mandatoryHeads = state.feeStructure.filter((h) => h.mandatory);
    const total = mandatoryHeads.reduce((s, h) => s + Number(h.amount || 0), 0);
    return {
      rteWaiver: false,
      items: mandatoryHeads.map((h) => ({ id: h.id, name: h.name, amount: Number(h.amount || 0), frequency: h.frequency })),
      selectedItemIds: mandatoryHeads.map((h) => h.id),
      totalFee: total,
      paidAmount: 0,
      balanceDue: total,
      status: total === 0 ? 'PAID' : 'PENDING',
      payments: [],
    };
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

      const slug = extractOrgSlug();
      if (slug) {
        try { state.school = await api(`/schools/by-slug/${encodeURIComponent(slug)}`); } catch (_) {}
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

  const ROLE_PERSONA_META = {
    management: {
      bodyClass: 'sl-role-management',
      icon: 'bi-building-gear',
      pillLabel: 'Management Console',
      sidebarTitle: 'Executive Console',
      sidebarTag: 'MGMT',
      sidebarSub: 'Institutional governance & finance',
      badgeClass: 'text-bg-primary',
    },
    teacher: {
      bodyClass: 'sl-role-teacher',
      icon: 'bi-easel2-fill',
      pillLabel: 'Faculty Classroom',
      sidebarTitle: 'Classroom Studio',
      sidebarTag: 'FACULTY',
      sidebarSub: 'Attendance, marks & daily teaching',
      badgeClass: 'text-bg-success',
    },
    student: {
      bodyClass: 'sl-role-student',
      icon: 'bi-mortarboard-fill',
      pillLabel: 'Student & Parent Portal',
      sidebarTitle: 'Student Campus',
      sidebarTag: 'STUDENT',
      sidebarSub: 'Progress card, diary & campus updates',
      badgeClass: 'text-bg-warning',
    },
  };

  function hydrateHeader() {
    const sc = state.school;
    const sess = state.session;
    const activeRole = ['management', 'teacher', 'student'].includes(state.roleView) ? state.roleView : 'management';
    const persona = ROLE_PERSONA_META[activeRole];

    document.body.classList.remove('sl-role-management', 'sl-role-teacher', 'sl-role-student');
    document.body.classList.add(persona.bodyClass);

    const nameEl = document.getElementById('header-school-name');
    const udiseEl = document.getElementById('header-udise');
    const userEl = document.getElementById('header-user-name');
    const userSchoolEl = document.getElementById('header-user-school');
    const menuUserFull = document.getElementById('menu-user-fullname');
    const menuUserSub = document.getElementById('menu-user-sub');
    const adminLink = document.getElementById('menu-admin-link');

    const portalWrap = document.getElementById('portal-switcher-wrap');
    const portalIcon = document.getElementById('active-portal-icon');
    const portalText = document.getElementById('active-portal-text');
    const personaBadge = document.getElementById('active-persona-badge');

    const roleTitles = { management: 'Management', teacher: 'Teacher', student: 'Student' };
    const roleIcons = {
      management: 'bi-building text-primary',
      teacher: 'bi-easel2 text-info',
      student: 'bi-mortarboard text-warning',
    };
    const canSwitch = Boolean(sess && (sess.role === 'admin' || sess.role === 'management'));

    if (portalWrap) portalWrap.classList.toggle('d-none', !canSwitch);
    if (personaBadge) {
      personaBadge.classList.toggle('d-none', canSwitch);
      personaBadge.innerHTML = `<i class="bi ${persona.icon}"></i><span>Portal: ${esc(roleTitles[activeRole] || 'Portal')}</span>`;
    }
    if (portalIcon) portalIcon.className = `bi ${roleIcons[activeRole] || 'bi-building text-primary'}`;
    if (portalText) portalText.innerHTML = `Portal: <strong>${esc(roleTitles[activeRole] || 'Management')}</strong>`;

    document.querySelectorAll('#portal-switcher-menu .role-switch-btn').forEach((b) => {
      const active = b.dataset.role === state.roleView;
      b.classList.toggle('active', active);
      const chk = b.querySelector('.role-check-icon');
      if (chk) chk.classList.toggle('d-none', !active);
    });

    refreshLiveGreetings();

    const schoolLabel = sc ? (sc.short_name || sc.name || 'ShikshaLite') : 'ShikshaLite';
    if (nameEl) nameEl.textContent = schoolLabel;
    if (udiseEl && sc) udiseEl.textContent = `UDISE: ${sc.udise || '—'}`;
    if (userEl && sess) {
      const rawName = (sess.display_name || sess.role || 'User').trim();
      const shortDisplay = rawName.includes('—') ? rawName.split('—')[0].trim() : rawName;
      userEl.textContent = shortDisplay || rawName;
    }
    if (userSchoolEl) userSchoolEl.textContent = schoolLabel;
    if (menuUserFull && sess) menuUserFull.textContent = sess.display_name || sess.role;
    if (menuUserSub && sess) menuUserSub.textContent = `${schoolLabel} • ${String(sess.role || '').toUpperCase()}`;
    if (adminLink) adminLink.classList.toggle('d-none', sess?.role !== 'admin');

    const clsLabel = document.getElementById('active-class-label');
    if (clsLabel) clsLabel.textContent = state.activeGrade || '5-A';
    const clsWrap = document.getElementById('class-selector-wrap');
    if (clsWrap) clsWrap.classList.toggle('d-none', state.roleView === 'student');
    const clsMgrBtn = document.getElementById('btn-open-class-manager');
    if (clsMgrBtn) clsMgrBtn.classList.toggle('d-none', !canManageClasses());
    window.SL_I18N?.apply(document.body);
  }

  function getCollegeGrants() {
    const mods = state.school?.feature_access?.modules || {};
    const pu = Boolean(mods.pu_college);
    const deg = Boolean(mods.degree_college);
    const acad = Boolean(mods.college_academics);
    const comp = Boolean(mods.college_compliance);
    return { pu, deg, acad, comp, any: pu || deg || acad || comp };
  }

  function getEducationLevel() {
    return String(state.school?.education_level || 'K10_SCHOOL').toUpperCase();
  }

  function formatClassLabel(labelOrObj) {
    const lbl = typeof labelOrObj === 'string' ? labelOrObj : (labelOrObj?.label || '');
    if (!lbl) return '';
    if (/^\d{1,2}-/.test(lbl)) return `Class ${lbl}`;
    return lbl;
  }

  function getClassPrefixLabel() {
    const el = getEducationLevel();
    if (el === 'PU_COLLEGE') return 'PU Class';
    if (el === 'DEGREE_COLLEGE') return 'Program';
    if (el === 'COMPOSITE') return 'Class / Batch';
    return 'Class';
  }

  function isCollegeInstitution() {
    const el = getEducationLevel();
    return el === 'PU_COLLEGE' || el === 'DEGREE_COLLEGE';
  }

  function getFacultyLabel(plural = false) {
    const el = getEducationLevel();
    if (el === 'PU_COLLEGE' || el === 'DEGREE_COLLEGE') return plural ? 'Lecturers/Professors' : 'Lecturer/Professor';
    if (el === 'COMPOSITE') return plural ? 'Teachers / Lecturers' : 'Teacher / Lecturer';
    return plural ? 'Teachers' : 'Teacher';
  }

  function getFacultyDetailsTitle() {
    const el = getEducationLevel();
    if (el === 'PU_COLLEGE' || el === 'DEGREE_COLLEGE') return 'Lecturer/Professor Details';
    if (el === 'COMPOSITE') return 'Teacher & Lecturer Details';
    return 'Teacher Details';
  }

  function getNavItemDisplay(item) {
    if (!item) return item;
    if (item.id === 'teacher_details') {
      const el = getEducationLevel();
      if (el === 'PU_COLLEGE' || el === 'DEGREE_COLLEGE') {
        return { ...item, label: 'Lecturer/Professor Details', desc: 'Lecturers, professors & department profiles' };
      }
      if (el === 'COMPOSITE') {
        return { ...item, label: 'Teacher & Lecturer Details', desc: 'School teachers, PU & degree faculty profiles' };
      }
    }
    return item;
  }

  function isNavItemVisible(item) {
    const isMgmt = canManageFees();
    const isStaff = canEditStaff();
    const faMods = state.school?.feature_access?.modules || null;
    if (item.collegeOnly) {
      const cg = getCollegeGrants();
      if (!cg.any) return false;
    }
    if (faMods && item.id !== 'overview' && !item.collegeOnly) {
      const faKeyMap = {
        students: 'details', attendance: 'attendance', reports: 'reports', diary: 'diary',
        notices: 'notices', analytics: 'analytics', hpc: 'hpc', fees: 'fees', certs: 'certs',
        calendar: 'calendar', ptm: 'ptm', teachers: 'teachers', leaves: 'leaves', schedule: 'schedule',
      };
      const fk = faKeyMap[item.id];
      if (fk && faMods[fk] === false) return false;
    }
    if (item.mgmtOnly && !isMgmt) return false;
    if (item.staffOnly && !isStaff) return false;
    if (!isMgmt && state.rolePermissions && (state.roleView === 'teacher' || state.roleView === 'student')) {
      const secMap = state.rolePermissions[state.roleView]?.sections || {};
      const permKeyMap = { students: 'details', attendance: 'attendance', reports: 'reports', analytics: 'analytics', fees: 'fees', certs: 'certs', ptm: 'ptm', hpc: 'hpc', calendar: 'calendar', diary: 'diary', notices: 'notices', leaves: 'leaves', schedule: 'schedule', college: 'college' };
      const pKey = permKeyMap[item.id];
      if (pKey && secMap[pKey] === 'none') return false;
      if (item.id === 'udise' || item.id === 'dpdp') return false;
    }
    return true;
  }

  function getTimeGreetingParts() {
    const hr = new Date().getHours();
    if (hr >= 5 && hr < 12) return { greeting: 'Good Morning', icon: 'bi-sunrise-fill' };
    if (hr >= 12 && hr < 17) return { greeting: 'Good Afternoon', icon: 'bi-sun-fill' };
    if (hr >= 17 && hr < 21) return { greeting: 'Good Evening', icon: 'bi-sunset-fill' };
    return { greeting: 'Good Night', icon: 'bi-moon-stars-fill' };
  }

  function getLoggedInUserName() {
    return (state.session?.display_name || '').trim() || 'User';
  }

  function renderGreetingInnerHtml() {
    const { greeting, icon } = getTimeGreetingParts();
    const userName = getLoggedInUserName();
    return `<i class="bi ${icon}"></i><span>${esc(greeting)}, ${esc(userName)}</span>`;
  }

  function refreshLiveGreetings() {
    const html = renderGreetingInnerHtml();
    document.querySelectorAll('.sl-live-greeting').forEach((el) => {
      el.innerHTML = html;
      window.SL_I18N?.apply(el);
    });
  }

  if (!window.__slGreetingTimer) {
    window.__slGreetingTimer = setInterval(refreshLiveGreetings, 30000);
  }

  function renderNav() {
    const visibleItems = NAV_ITEMS.filter(isNavItemVisible);
    if (!visibleItems.some((i) => i.id === state.activeTab)) {
      state.activeTab = 'overview';
    }
    window.SL_I18N?.apply(document.body);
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
    const clsPrefix = document.getElementById('active-class-prefix');
    if (clsPrefix) clsPrefix.textContent = getClassPrefixLabel();
    const clsLabel = document.getElementById('active-class-label');
    if (clsLabel) clsLabel.textContent = state.activeGrade || (state.classes[0]?.label || '5-A');
    const clsMenu = document.getElementById('active-class-menu');
    if (clsMenu) {
      const el = getEducationLevel();
      const menuHdr = el === 'PU_COLLEGE' ? 'Select PU Class & Stream' : (el === 'DEGREE_COLLEGE' ? 'Select Degree Program & Semester' : 'Select Active Class');
      clsMenu.innerHTML = `
        <li class="dropdown-header small text-uppercase fw-bold text-muted" style="font-size: 0.68rem;">${menuHdr}</li>
        ${state.classes.map((c) => {
          const isCur = c.label === state.activeGrade;
          return `
            <li>
              <button type="button" class="dropdown-item d-flex align-items-center justify-content-between gap-3 class-pick-item ${isCur ? 'active' : ''}" data-grade="${esc(c.label)}">
                <span>${esc(formatClassLabel(c))}</span>
                ${isCur ? '<i class="bi bi-check2 text-primary"></i>' : ''}
              </button>
            </li>
          `;
        }).join('')}
      `;
      clsMenu.querySelectorAll('.class-pick-item').forEach((itemBtn) => {
        itemBtn.addEventListener('click', () => {
          const nextGrade = itemBtn.dataset.grade;
          if (!nextGrade || nextGrade === state.activeGrade) return;
          state.activeGrade = nextGrade;
          state.activeTestId = null;
          if (sel) sel.value = nextGrade;
          hydrateHeader();
          loadAllData();
        });
      });
    }
    const sdGrade = document.getElementById('sd-grade');
    if (sdGrade) {
      sdGrade.innerHTML = state.classes.map((c) => `<option value="${esc(c.label)}">${esc(c.label)}</option>`).join('');
    }
    const fhGrade = document.getElementById('fh-grade');
    if (fhGrade) {
      fhGrade.innerHTML = `<option value="ALL">All Classes / Batches</option>` + state.classes.map((c) => `<option value="${esc(c.label)}">${esc(formatClassLabel(c))}</option>`).join('');
    }
    const calGrade = document.getElementById('cal-grade');
    if (calGrade) {
      calGrade.innerHTML = `<option value="ALL">All Classes / Batches</option>` + state.classes.map((c) => `<option value="${esc(c.label)}">${esc(formatClassLabel(c))}</option>`).join('');
    }
    const tdPri = document.getElementById('td-primary-class');
    if (tdPri) {
      tdPri.innerHTML = `<option value="">None</option>` + state.classes.map((c) => `<option value="${esc(c.label)}">Class ${esc(c.label)}</option>`).join('');
    }
    const bsiGrade = document.getElementById('bsi-default-grade');
    if (bsiGrade) {
      bsiGrade.innerHTML = state.classes.map((c) => `<option value="${esc(c.label)}" ${c.label === state.activeGrade ? 'selected' : ''}>Class ${esc(c.label)}</option>`).join('');
    }
  }

  async function loadAllData() {
    const sid = state.school?.id;
    const base = new URLSearchParams({ grade: state.activeGrade, view: state.roleView });
    if (sid != null) base.set('school_id', String(sid));

    const repParams = new URLSearchParams(base.toString());
    if (state.activeTestId) repParams.set('test_id', String(state.activeTestId));

    const feeParams = new URLSearchParams({ grade: state.activeGrade });
    if (sid != null) feeParams.set('school_id', String(sid));

    const allFeeParams = new URLSearchParams({ include_all: 'true' });
    if (sid != null) allFeeParams.set('school_id', String(sid));

    const teacherParams = new URLSearchParams({ att_date: state.teacherAttDate || todayIso(), view: state.roleView });
    if (sid != null) teacherParams.set('school_id', String(sid));

    const dpdpParams = new URLSearchParams();
    if (sid != null) dpdpParams.set('school_id', String(sid));

    const revParams = new URLSearchParams({ view: state.roleView });
    if (sid != null) revParams.set('school_id', String(sid));
    if (state.reviewFilterTeacherId) revParams.set('teacher_id', String(state.reviewFilterTeacherId));

    const isMgmt = canManageFees();
    const stuSubParams = new URLSearchParams({ grade: state.activeGrade });
    if (sid != null) stuSubParams.set('school_id', String(sid));
    const sessStuId = state.session?.student_id || state.session?.meta?.student_id;
    if (sessStuId) stuSubParams.set('student_id', String(sessStuId));

    const udiseParams = new URLSearchParams();
    if (sid != null) udiseParams.set('school_id', String(sid));
    if (state.udiseScope === 'grade') udiseParams.set('grade', state.activeGrade);

    const actParams = new URLSearchParams();
    if (sid != null) actParams.set('school_id', String(sid));
    const af = state.activityFilters || {};
    if (af.actor_role) actParams.set('actor_role', af.actor_role);
    if (af.action_type) actParams.set('action_type', af.action_type);
    if (af.module && af.module !== 'ALL') actParams.set('module', af.module);
    if (af.search) actParams.set('search', af.search);
    if (af.start_date) actParams.set('start_date', af.start_date);
    if (af.end_date) actParams.set('end_date', af.end_date);

    const attMonthlyGrade = state.attReportGrade === 'ALL' ? 'ALL' : state.activeGrade;
    const attRepParams = new URLSearchParams({ grade: attMonthlyGrade, month: state.attReportMonth || state.analyticsMonth || todayIso().slice(0, 7) });
    if (sid != null) attRepParams.set('school_id', String(sid));

    const attCustomGradeVal = state.attCustomGrade === 'ALL' ? 'ALL' : state.activeGrade;
    const attCustomParams = new URLSearchParams({
      grade: attCustomGradeVal,
      start_date: state.attCustomStart || todayIso().slice(0, 8) + '01',
      end_date: state.attCustomEnd || todayIso(),
    });
    if (sid != null) attCustomParams.set('school_id', String(sid));

    const mgmtParams = new URLSearchParams({ view: state.roleView });
    if (sid != null) mgmtParams.set('school_id', String(sid));

    const leaveParams = new URLSearchParams({ view: state.roleView, grade: 'ALL' });
    if (sid != null) leaveParams.set('school_id', String(sid));

    const [
      students, reportsRes, feeHeads, allFeeHeads,
      certs, ptmSlots, calRes, waRes,
      dpdpAudit, managementMembers, teachers, reviewsRes, submittedRevs,
      permsRes, udiseRes, activityRes,
      dropoffRes, attRepRes, attCustomRes,
      diary, notices, leavesRes, schedRes,
    ] = await Promise.all([
      api(`/students?${base.toString()}`).catch(() => []),
      api(`/reports?${repParams.toString()}`).catch(() => ({ tests: [], active_test: null, subjects: [], reports: [], show_raw_marks: true })),
      api(`/fee-structure?${feeParams.toString()}`).catch(() => []),
      api(`/fee-structure?${allFeeParams.toString()}`).catch(() => []),
      api(`/certificates?${base.toString()}`).catch(() => []),
      api(`/ptm-slots?${base.toString()}`).catch(() => []),
      api(`/calendar/events?${base.toString()}`).catch(() => ({ events: [], due_reminders: [], reminder_logs: [] })),
      api(`/whatsapp-groups?${base.toString()}`).catch(() => ({ active_group: null, groups: [] })),
      isMgmt ? api(`/dpdp/audit?${dpdpParams.toString()}`).catch(() => []) : Promise.resolve([]),
      isMgmt ? api(`/management-details?${mgmtParams.toString()}`).catch(() => []) : Promise.resolve([]),
      api(`/teachers?${teacherParams.toString()}`).catch(() => []),
      isMgmt ? api(`/teacher-reviews?${revParams.toString()}`).catch(() => ({ reviews: [], teacher_summaries: [], total_reviews: 0 })) : Promise.resolve({ reviews: [], teacher_summaries: [], total_reviews: 0 }),
      state.roleView === 'student' ? api(`/teacher-reviews/submitted?${stuSubParams.toString()}`).catch(() => []) : Promise.resolve([]),
      sid != null ? api(`/schools/${sid}/permissions`).catch(() => null) : Promise.resolve(null),
      isMgmt ? api(`/export/udise/validate?${udiseParams.toString()}`).catch(() => ({ total_students: 0, ready_count: 0, issue_count: 0, readiness_pct: 100, issues: [] })) : Promise.resolve({ total_students: 0, ready_count: 0, issue_count: 0, readiness_pct: 100, issues: [] }),
      isMgmt ? api(`/activity-logs?${actParams.toString()}`).catch(() => ({ logs: [], summary: {}, modules: [] })) : Promise.resolve({ logs: [], summary: {}, modules: [] }),
      api(`/attendance/dropoff-alerts?${base.toString()}`).catch(() => ({ grade: state.activeGrade, alert_count: 0, alerts: [] })),
      canEditStaff() ? api(`/attendance/reports?${attRepParams.toString()}`).catch(() => ({ start_date: '', end_date: '', total_students: 0, records: [] })) : Promise.resolve({ start_date: '', end_date: '', total_students: 0, records: [] }),
      canEditStaff() ? api(`/attendance/reports?${attCustomParams.toString()}`).catch(() => ({ start_date: '', end_date: '', total_students: 0, records: [] })) : Promise.resolve({ start_date: '', end_date: '', total_students: 0, records: [] }),
      api(`/diary?${base.toString()}`).catch(() => []),
      api(`/notices?${base.toString()}&include_scheduled=${canEditStaff() ? 'true' : 'false'}`).catch(() => []),
      api(`/leaves?${leaveParams.toString()}`).catch(() => ({ leaves: [], summary: {} })),
      (() => {
        const schQs = new URLSearchParams(base);
        if (state.activeScheduleTeacherId) schQs.set('teacher_id', String(state.activeScheduleTeacherId));
        return api(`/teacher-schedules?${schQs.toString()}`).catch(() => ({ days: [], periods: [], slots: [], summary: {} }));
      })(),
    ]);

    state.students = Array.isArray(students) ? students : [];
    state.reportsData = reportsRes || { tests: [], active_test: null, subjects: [], reports: [], show_raw_marks: true };
    if (state.reportsData.active_test) state.activeTestId = state.reportsData.active_test.id;
    state.feeStructure = Array.isArray(feeHeads) ? feeHeads : [];
    state.allFeeStructure = Array.isArray(allFeeHeads) ? allFeeHeads : [];
    state.certificates = Array.isArray(certs) ? certs : [];
    state.ptmSlots = Array.isArray(ptmSlots) ? ptmSlots : [];
    state.calendarData = calRes || { events: [], due_reminders: [], reminder_logs: [] };
    state.waGroups = waRes || { active_group: null, groups: [] };
    state.dpdpAudit = Array.isArray(dpdpAudit) ? dpdpAudit : [];
    state.managementMembers = Array.isArray(managementMembers) ? managementMembers : [];
    state.teachers = Array.isArray(teachers) ? teachers : [];
    state.teacherReviewsData = reviewsRes || { reviews: [], teacher_summaries: [], total_reviews: 0 };
    state.submittedReviews = Array.isArray(submittedRevs) ? submittedRevs : [];
    if (permsRes && permsRes.role_permissions) {
      state.rolePermissions = permsRes.role_permissions;
      state.permsDraft = JSON.parse(JSON.stringify(permsRes.role_permissions));
    }
    state.udiseData = udiseRes || { total_students: 0, ready_count: 0, issue_count: 0, readiness_pct: 100, issues: [] };
    state.activityData = activityRes || { logs: [], summary: {}, modules: [] };
    state.dropoffAlerts = dropoffRes || { grade: state.activeGrade, alert_count: 0, alerts: [] };
    state.attReportData = attRepRes || { start_date: '', end_date: '', total_students: 0, records: [] };
    state.attCustomReportData = attCustomRes || { start_date: '', end_date: '', total_students: 0, records: [] };
    state.diary = Array.isArray(diary) ? diary : [];
    state.notices = Array.isArray(notices) ? notices : [];
    if (canManageFees() && state.activeTab === 'digest') {
      const digQs = new URLSearchParams();
      if (sid != null) digQs.set('school_id', String(sid));
      if (state.digestWeekEnd) digQs.set('week_end', state.digestWeekEnd);
      state.principalDigest = await api(`/principal-digest?${digQs.toString()}`).catch(() => null);
    }
    state.leaves = Array.isArray(leavesRes?.leaves) ? leavesRes.leaves : [];
    const cgNow = getCollegeGrants();
    if (cgNow.any) {
      const colParams = new URLSearchParams({ grade: state.activeGrade, view: state.roleView });
      if (sid != null) colParams.set('school_id', String(sid));
      if (state.activeTestId) colParams.set('test_id', String(state.activeTestId));
      const catParams = new URLSearchParams();
      if (sid != null) catParams.set('school_id', String(sid));
      const [colCat, colOv] = await Promise.all([
        state.collegeCatalog ? Promise.resolve(state.collegeCatalog) : api(`/college/catalog?${catParams.toString()}`).catch(() => null),
        api(`/college/overview?${colParams.toString()}`).catch(() => null),
      ]);
      if (colCat) state.collegeCatalog = colCat;
      state.collegeOverview = colOv;
      if (!cgNow.pu && cgNow.deg && state.collegeCatalogMode === 'PU') {
        state.collegeCatalogMode = 'DEGREE';
        state.collegeCatalogStream = 'B.Sc';
      }
    } else {
      state.collegeOverview = null;
      if (state.activeTab === 'college') state.activeTab = 'overview';
    }
    state.leaveSummary = leavesRes?.summary || {};
    state.leaveMeta = { viewer_tier: leavesRes?.viewer_tier || '', viewer_designation: leavesRes?.viewer_designation || '', viewer_is_sub_coordinator: Boolean(leavesRes?.viewer_is_sub_coordinator) };
    state.schedule = schedRes || { days: [], periods: [], slots: [], summary: {} };
    if (!state.activeScheduleTeacherId && state.schedule.active_teacher?.id) state.activeScheduleTeacherId = state.schedule.active_teacher.id;
    hydrateHeader();
    renderNav();

    // Keep PARAKH active student synced
    const validHpcStu = state.students.find((s) => Number(s.id) === Number(state.hpcStudentId)) || state.students[0] || null;
    state.hpcStudentId = validHpcStu ? validHpcStu.id : null;
    if (state.hpcStudentId) {
      state.parakhData = await api(`/students/${state.hpcStudentId}/parakh`).catch(() => ({ student_id: state.hpcStudentId, parakh_voices: null, micro_logs: [] }));
    } else {
      state.parakhData = { student_id: null, parakh_voices: null, micro_logs: [] };
    }
    renderView();
  }

  function connectRealtime() {
    if (sseSource) { try { sseSource.close(); } catch {} }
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
      }, 350);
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
  function renderModuleBackBar() {
    return `
      <div class="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-3 no-print">
        <button type="button" class="btn btn-light border btn-sm fw-semibold shadow-sm" data-jump-tab="overview">
          <i class="bi bi-arrow-left me-1"></i>Back to Dashboard
        </button>
        <span class="sl-role-pill sl-live-greeting">${renderGreetingInnerHtml()}</span>
      </div>
    `;
  }

  function renderView() {
    const root = document.getElementById('main-viewport');
    if (!root) return;
    let bodyHtml = '';
    if (state.activeTab === 'management_details') bodyHtml = viewManagementDetails();
    else if (state.activeTab === 'teacher_details') bodyHtml = viewTeacherDetails();
    else if (state.activeTab === 'students') bodyHtml = viewStudentDetails();
    else if (state.activeTab === 'attendance') bodyHtml = viewAttendance();
    else if (state.activeTab === 'reports') bodyHtml = viewReports();
    else if (state.activeTab === 'analytics') bodyHtml = viewAnalytics();
    else if (state.activeTab === 'fees') bodyHtml = viewFees();
    else if (state.activeTab === 'certs') bodyHtml = viewCertificates();
    else if (state.activeTab === 'ptm') bodyHtml = viewPtm();
    else if (state.activeTab === 'hpc') bodyHtml = viewParakhHpc();
    else if (state.activeTab === 'dpdp') bodyHtml = viewDpdpVault();
    else if (state.activeTab === 'teachers') bodyHtml = viewTeachersAndReviews();
    else if (state.activeTab === 'calendar') bodyHtml = viewCalendar();
    else if (state.activeTab === 'diary') bodyHtml = viewDiary();
    else if (state.activeTab === 'notices') bodyHtml = viewNotices();
    else if (state.activeTab === 'leaves') bodyHtml = viewLeaves();
    else if (state.activeTab === 'schedule') bodyHtml = viewSchedule();
    else if (state.activeTab === 'college') bodyHtml = viewCollegeSuite();
    else if (state.activeTab === 'digest') {
      if (!state.principalDigest && !state.digestLoading && canManageFees()) {
        fetchPrincipalDigest();
      }
      bodyHtml = viewPrincipalDigest();
    }
    else if (state.activeTab === 'udise') bodyHtml = viewUdiseValidator();
    else if (state.activeTab === 'permissions') bodyHtml = viewRolePermissions();
    else if (state.activeTab === 'activity') bodyHtml = viewActivityLogs();
    else bodyHtml = viewOverview();

    root.innerHTML = state.activeTab === 'overview' ? bodyHtml : `${renderModuleBackBar()}${bodyHtml}`;
    root.classList.remove('sl-view-enter');
    void root.offsetWidth;
    root.classList.add('sl-view-enter');
    bindViewEvents();
    window.SL_I18N?.apply(document.body);
  }

  function getFilteredWorkspaceModules(queryText = state.moduleSearch, categoryFilter = state.moduleCategory) {
    const allVisible = NAV_ITEMS.filter((n) => n.id !== 'overview' && isNavItemVisible(n)).map(getNavItemDisplay);
    const catCounts = new Map();
    allVisible.forEach((m) => {
      const cat = m.group || 'General';
      catCounts.set(cat, (catCounts.get(cat) || 0) + 1);
    });
    const categories = Array.from(catCounts.keys()).sort((a, b) => a.localeCompare(b));
    const activeCategory = (categoryFilter && categoryFilter !== 'ALL' && catCounts.has(categoryFilter))
      ? categoryFilter
      : 'ALL';
    if (activeCategory !== state.moduleCategory) state.moduleCategory = activeCategory;

    const q = String(queryText || '').trim().toLowerCase();
    const tFn = window.SL_I18N?.t ? (s) => window.SL_I18N.t(s) : (s) => s;
    const filtered = allVisible.filter((m) => {
      if (activeCategory !== 'ALL' && (m.group || 'General') !== activeCategory) return false;
      if (!q) return true;
      const haystack = [
        m.label,
        m.desc || '',
        m.group || '',
        m.id,
        tFn(m.label),
        tFn(m.desc || ''),
        tFn(m.group || ''),
      ].join(' ').toLowerCase();
      return haystack.includes(q);
    });
    return { allVisible, filtered, categories, catCounts, activeCategory };
  }

  function renderWorkspaceModuleCategories(filteredModules, queryText = '', activeCategory = 'ALL') {
    if (!filteredModules.length) {
      return `
        <div class="card border-0 shadow-sm rounded-4 mb-3">
          <div class="card-body text-center py-5">
            <div class="fs-2 text-muted mb-2"><i class="bi bi-search"></i></div>
            <h6 class="fw-bold mb-1">No matching modules found</h6>
            <div class="small text-muted mb-3">No workspace module matches "${esc(queryText)}". Try a different keyword or clear the filter.</div>
            <button type="button" class="btn btn-outline-primary btn-sm fw-semibold btn-reset-module-search">
              <i class="bi bi-x-circle me-1"></i>Clear Search
            </button>
          </div>
        </div>
      `;
    }

    const grouped = new Map();
    filteredModules.forEach((m) => {
      const cat = m.group || 'General';
      if (!grouped.has(cat)) grouped.set(cat, []);
      grouped.get(cat).push(m);
    });
    const sortedCategories = Array.from(grouped.keys()).sort((a, b) => a.localeCompare(b));

    return sortedCategories.map((cat) => {
      const items = grouped.get(cat).slice().sort((a, b) => a.label.localeCompare(b.label));
      return `
        <div class="sl-ws-section mb-4">
          ${activeCategory === 'ALL' ? `
            <div class="sl-ws-section-head d-flex align-items-center justify-content-between mb-2 pb-1">
              <span class="sl-ws-section-title">${esc(cat)}</span>
              <span class="sl-ws-count">${items.length}</span>
            </div>` : ''}
          <div class="row g-2 g-md-3">
            ${items.map((n) => `
              <div class="col-12 col-sm-6 col-xl-4">
                <div class="sl-module-tile h-100 d-flex align-items-center gap-3" data-jump-tab="${n.id}" role="button" tabindex="0">
                  <span class="sl-module-icon tone-${esc(n.tone || 'primary')}"><i class="bi ${n.icon}"></i></span>
                  <div class="min-w-0 flex-grow-1">
                    <div class="sl-module-title text-truncate">${esc(n.label)}</div>
                    ${n.desc ? `<div class="sl-module-desc text-truncate">${esc(n.desc)}</div>` : ''}
                  </div>
                  <i class="bi bi-chevron-right sl-module-chevron"></i>
                </div>
              </div>
            `).join('')}
          </div>
        </div>
      `;
    }).join('');
  }

  function renderModuleLauncherGrid() {
    const q = (state.moduleSearch || '').trim();
    const { allVisible, filtered, categories, catCounts, activeCategory } = getFilteredWorkspaceModules(q, state.moduleCategory);
    const countLabel = (q || activeCategory !== 'ALL')
      ? `${filtered.length} / ${allVisible.length} Modules`
      : `${allVisible.length} Modules`;

    return `
      <section class="sl-ws-shell mt-4">
        <div class="d-flex flex-wrap justify-content-between align-items-center gap-3 mb-3">
          <div>
            <h5 class="fw-bold mb-0 text-dark">Workspace Modules</h5>
            <div class="small text-muted">Quick access to every tool enabled for your role</div>
          </div>
          <div class="d-flex flex-wrap align-items-center gap-2">
            <div class="sl-ws-search-wrap">
              <i class="bi bi-search sl-ws-search-icon"></i>
              <input type="search" id="module-search-input" class="form-control form-control-sm sl-ws-search-input" autocomplete="off"
                     placeholder="Search modules…" value="${esc(state.moduleSearch || '')}"
                     aria-label="Filter Workspace Modules" />
              <button type="button" id="btn-clear-module-search" class="sl-ws-search-clear ${q ? '' : 'd-none'}" title="Clear Search" aria-label="Clear Search">
                <i class="bi bi-x-lg"></i>
              </button>
            </div>
            <span id="module-search-count" class="badge rounded-pill text-bg-light border text-secondary px-3 py-2">${countLabel}</span>
          </div>
        </div>

        ${categories.length > 1 ? `
          <div id="workspace-category-pills" class="d-flex flex-wrap align-items-center gap-2 mb-3">
            <button type="button" class="btn btn-sm sl-cat-pill ${activeCategory === 'ALL' ? 'active' : ''}" data-ws-cat="ALL">
              <span>All</span> <span class="sl-cat-pill-num">${allVisible.length}</span>
            </button>
            ${categories.map((cat) => `
              <button type="button" class="btn btn-sm sl-cat-pill ${activeCategory === cat ? 'active' : ''}" data-ws-cat="${esc(cat)}">
                <span>${esc(cat)}</span> <span class="sl-cat-pill-num">${catCounts.get(cat) || 0}</span>
              </button>
            `).join('')}
          </div>` : ''}

        <div id="workspace-modules-grid">
          ${renderWorkspaceModuleCategories(filtered, q, activeCategory)}
        </div>
      </section>
    `;
  }

  function getDismissedTasksStorageKey() {
    const sid = state.school?.id || 'default';
    const uid = state.session?.subject_id || state.session?.display_name || 'user';
    const role = state.roleView || 'management';
    return `sl_dismissed_completed_tasks_v1_${sid}_${role}_${uid}`;
  }

  function getDismissedTasksSet() {
    try {
      const raw = localStorage.getItem(getDismissedTasksStorageKey());
      const arr = raw ? JSON.parse(raw) : [];
      return new Set(Array.isArray(arr) ? arr.map(String) : []);
    } catch {
      return new Set();
    }
  }

  function saveDismissedTasksSet(setObj) {
    try {
      const trimmed = Array.from(setObj).slice(-300);
      localStorage.setItem(getDismissedTasksStorageKey(), JSON.stringify(trimmed));
    } catch {}
  }

  function isCompletedLeave(lv) {
    const st = String(lv?.status || '').toUpperCase();
    return st === 'APPROVED' || st === 'REJECTED' || st === 'CANCELLED';
  }

  function dismissCompletedMainTasks(keys) {
    if (!Array.isArray(keys) || !keys.length) return;
    const setObj = getDismissedTasksSet();
    keys.forEach((k) => setObj.add(String(k)));
    saveDismissedTasksSet(setObj);
    renderView();
  }

  function renderOverviewLeaveCard(extraCardClass = 'mt-3 mb-2') {
    const dismissed = getDismissedTasksSet();
    const visibleLeaves = (state.leaves || []).filter((lv) => !(isCompletedLeave(lv) && dismissed.has(`leave:${lv.id}`)));
    const items = visibleLeaves.slice(0, 5);
    const clearableCompleted = visibleLeaves.filter(isCompletedLeave);
    const pendingCount = (state.leaveSummary?.pending || 0) + (state.leaveSummary?.recommended || 0);
    const badgeColor = (st) => ({
      APPROVED: 'text-bg-success', REJECTED: 'text-bg-danger',
      RECOMMENDED: 'text-bg-info', CANCELLED: 'text-bg-secondary',
    }[st] || 'text-bg-warning');

    return `
      <div class="card border-0 shadow-sm rounded-4 ${extraCardClass}">
        <div class="card-header bg-white d-flex flex-wrap justify-content-between align-items-center gap-2 py-3">
          <div class="d-flex align-items-center gap-2">
            <span class="fw-bold"><i class="bi bi-calendar2-check-fill text-info me-2"></i>Leave Requests</span>
            <span class="badge rounded-pill ${pendingCount > 0 ? 'text-bg-warning' : 'text-bg-light border text-secondary'}">${pendingCount} Pending</span>
          </div>
          <div class="d-flex flex-wrap align-items-center gap-2">
            ${clearableCompleted.length > 0 ? `
              <button type="button" id="btn-clear-completed-leaves" class="btn btn-outline-secondary btn-sm fw-semibold" title="Dismiss completed leave notifications from the main page">
                <i class="bi bi-check2-all me-1"></i>Clear Completed
              </button>` : ''}
            <button type="button" class="btn btn-primary btn-sm fw-semibold" data-bs-toggle="modal" data-bs-target="#applyLeaveModal">
              <i class="bi bi-plus-lg me-1"></i>Apply Leave
            </button>
            <button type="button" class="btn btn-light border btn-sm fw-semibold" data-jump-tab="leaves">View All</button>
          </div>
        </div>
        <div class="card-body">
          ${items.length === 0
            ? `<div class="text-center py-3 text-muted small">${(state.leaves || []).length > 0 ? 'All caught up — no active leave tasks on the main page.' : 'No leave requests submitted yet.'}</div>`
            : `<div class="d-grid gap-2">${items.map((lv) => {
                const open = !isCompletedLeave(lv);
                const desig = lv.applicant_designation || lv.applicant_role;
                return `
                  <div class="p-2 px-3 rounded-3 border bg-light d-flex flex-wrap justify-content-between align-items-center gap-2">
                    <div class="min-w-0">
                      <div class="d-flex flex-wrap align-items-center gap-2">
                        <span class="fw-semibold small text-dark">${esc(lv.applicant_name)}</span>
                        <span class="badge text-bg-white border text-secondary" style="font-size: 0.68rem;">${esc(desig)}</span>
                        ${lv.grade ? `<span class="badge text-bg-white border text-muted" style="font-size: 0.68rem;">Class ${esc(lv.grade)}</span>` : ''}
                        <span class="badge ${badgeColor(lv.status)}" style="font-size: 0.68rem;">${esc(lv.status)}</span>
                      </div>
                      <div class="text-muted mt-1" style="font-size: 0.75rem;">
                        <strong>${esc(lv.leave_type)}</strong> (${lv.total_days}d: <span class="font-monospace">${esc(lv.start_date)} → ${esc(lv.end_date)}</span>) • ${esc(lv.reason)}
                        ${open && lv.stage_label ? ` • <span class="text-primary fw-semibold">${esc(lv.stage_label)}</span>` : ''}
                      </div>
                    </div>
                    <div class="d-inline-flex align-items-center gap-1">
                      ${open && lv.can_approve ? `<button type="button" class="btn btn-success btn-sm fw-semibold btn-leave-act" data-id="${lv.id}" data-act="APPROVE">${esc(lv.approve_label || 'Approve')}</button>` : ''}
                      ${open && lv.can_reject ? `<button type="button" class="btn btn-outline-danger btn-sm btn-leave-act" data-id="${lv.id}" data-act="REJECT">Reject</button>` : ''}
                      ${open && lv.can_cancel ? `<button type="button" class="btn btn-outline-secondary btn-sm btn-leave-act" data-id="${lv.id}" data-act="CANCEL">Cancel</button>` : ''}
                      ${!open ? `<button type="button" class="btn btn-outline-secondary btn-sm fw-semibold btn-clear-task" data-task-key="leave:${lv.id}" title="Clear completed leave from main page"><i class="bi bi-x-lg me-1"></i>Clear</button>` : ''}
                    </div>
                  </div>`;
              }).join('')}</div>`}
        </div>
      </div>
    `;
  }

  function viewOverview() {
    const total = state.students.length;
    const present = state.students.filter((s) => (s.status || '').toUpperCase() === 'PRESENT').length;
    const halfDay = state.students.filter((s) => (s.status || '').toUpperCase() === 'HALF-DAY').length;
    const absent = state.students.filter((s) => (s.status || '').toUpperCase() === 'ABSENT').length;
    const attPct = total ? Math.round(((present + 0.5 * halfDay) / total) * 100) : 0;

    const feeStats = state.students.reduce((acc, s) => {
      const f = normalizeStudentFee(s);
      acc.billed += f.totalFee;
      acc.paid += f.paidAmount;
      if (f.status === 'PAID' || f.status === 'RTE_WAIVER') acc.settled += 1;
      return acc;
    }, { billed: 0, paid: 0, settled: 0 });
    const feePct = feeStats.billed > 0 ? Math.min(100, Math.round((feeStats.paid / feeStats.billed) * 100)) : (total ? 100 : 0);

    const reportsEntered = (state.reportsData.reports || []).filter((r) => r.entered_subjects > 0).length;
    const pendingLeaves = (state.leaveSummary.pending || 0) + (state.leaveSummary.recommended || 0);
    const alerts = state.dropoffAlerts?.alerts || [];
    const dismissedOverview = getDismissedTasksSet();
    const todayStr = todayIso();
    const visibleCalEvents = (state.calendarData?.events || []).filter((ev) => !(ev.event_date && ev.event_date < todayStr && dismissedOverview.has(`event:${ev.id}`)));
    const upcomingEvents = visibleCalEvents.slice(0, 3);
    const activeRole = state.roleView;

    // 1. STUDENT & PARENT PERSONALIZED CAMPUS HUB
    if (activeRole === 'student') {
      const stu = state.students[0] || {};
      const rep = (state.reportsData.reports || [])[0] || null;
      const myAttRec = (state.attReportData?.records || [])[0] || null;
      const myFee = stu.id ? normalizeStudentFee(stu) : { totalFee: 0, paidAmount: 0, balanceDue: 0, status: 'PENDING' };
      const pendingHw = (state.diary || []).filter((d) => !d.done);
      const pinnedNotices = (state.notices || []).slice(0, 3);
      const myPtm = (state.ptmSlots || [])[0] || null;
      const stStatus = String(stu.status || 'PRESENT').toUpperCase();

      return `
        <div class="sl-role-hero mb-4">
          <div class="d-flex flex-wrap justify-content-between align-items-center gap-3 position-relative" style="z-index: 1;">
            <div class="d-flex align-items-center gap-3">
              ${stu.photo_data
                ? `<img src="${esc(stu.photo_data)}" alt="${esc(stu.full_name)}" class="rounded-4 border border-2 border-white object-fit-cover" style="width:68px;height:68px;" />`
                : `<div class="rounded-4 bg-white text-dark fw-bold d-flex align-items-center justify-content-center" style="width:68px;height:68px;font-size:1.35rem;">${esc((stu.full_name || 'ST').slice(0, 2).toUpperCase())}</div>`}
              <div>
                <span class="sl-hero-glass-pill sl-live-greeting d-inline-flex align-items-center gap-1 mb-2">
                  ${renderGreetingInnerHtml()}
                </span>
                <h3 class="fw-bold mb-1">${esc(stu.full_name || state.session?.display_name || 'Student')}</h3>
                <div class="small opacity-75">
                  Class <strong>${esc(stu.grade || state.activeGrade)}</strong> • Roll #<strong>${esc(stu.roll_no || '—')}</strong> • ${esc(state.school?.short_name || '')}
                </div>
              </div>
            </div>
            <div class="d-flex flex-wrap gap-2">
              <button type="button" class="btn btn-light btn-sm fw-bold" data-jump-tab="reports">
                <i class="bi bi-award me-1 text-warning"></i>My Report Card
              </button>
              <button type="button" class="btn btn-outline-light btn-sm fw-semibold" data-jump-tab="diary">
                <i class="bi bi-journal-check me-1"></i>Homework (${pendingHw.length})
              </button>
              <button type="button" class="btn btn-outline-light btn-sm fw-semibold" data-jump-tab="leaves">
                <i class="bi bi-calendar2-plus me-1"></i>Apply Leave
              </button>
            </div>
          </div>
        </div>

        <div class="row g-3 mb-4">
          <div class="col-6 col-lg-3">
            <div class="card sl-kpi-card sl-kpi-accent-top h-100"><div class="card-body">
              <div class="text-muted small fw-semibold">Today's Status</div>
              <div class="fs-4 fw-bold mt-1 ${stStatus === 'PRESENT' ? 'text-success' : stStatus === 'HALF-DAY' ? 'text-warning' : 'text-danger'}">${esc(stStatus)}</div>
              <div class="small text-muted">${myAttRec && myAttRec.total_days > 0 ? `${myAttRec.attendance_pct}% monthly rate` : todayIso()}</div>
            </div></div>
          </div>
          <div class="col-6 col-lg-3">
            <div class="card sl-kpi-card sl-kpi-accent-top h-100"><div class="card-body">
              <div class="text-muted small fw-semibold">Latest Exam Grade</div>
              <div class="fs-4 fw-bold text-primary mt-1">${esc(rep?.overall_grade || 'N/A')}</div>
              <div class="small text-muted text-truncate">${esc(rep?.test_name || 'No test published')}</div>
            </div></div>
          </div>
          <div class="col-6 col-lg-3">
            <div class="card sl-kpi-card sl-kpi-accent-top h-100"><div class="card-body">
              <div class="text-muted small fw-semibold">Pending Homework</div>
              <div class="fs-4 fw-bold text-warning mt-1">${pendingHw.length}</div>
              <div class="small text-muted">${(state.diary || []).length} total tasks</div>
            </div></div>
          </div>
          <div class="col-6 col-lg-3">
            <div class="card sl-kpi-card sl-kpi-accent-top h-100"><div class="card-body">
              <div class="text-muted small fw-semibold">Fee Account</div>
              <div class="fs-4 fw-bold ${myFee.status === 'PAID' || myFee.status === 'RTE_WAIVER' ? 'text-success' : 'text-danger'} mt-1">${esc(myFee.status)}</div>
              <div class="small text-muted">${myFee.balanceDue > 0 ? `Due: ${formatINR(myFee.balanceDue)}` : 'All clear'}</div>
            </div></div>
          </div>
        </div>

        <div class="row g-3 mb-2">
          <div class="col-lg-6">
            <div class="card border-0 shadow-sm rounded-4 h-100">
              <div class="card-header bg-white d-flex justify-content-between align-items-center py-3">
                <span class="fw-bold"><i class="bi bi-journal-text text-warning me-2"></i>Upcoming Assignments &amp; Diary</span>
                <button type="button" class="btn btn-light border btn-sm fw-semibold" data-jump-tab="diary">View All</button>
              </div>
              <div class="card-body">
                ${pendingHw.length === 0
                  ? '<div class="text-center py-4 text-muted small">All class assignments are up to date!</div>'
                  : `<div class="d-grid gap-2">${pendingHw.slice(0, 3).map((d) => `
                      <div class="p-2 rounded-3 border bg-light d-flex justify-content-between align-items-center gap-2">
                        <div>
                          <div class="fw-semibold small text-dark">${esc(d.title)}</div>
                          <div class="text-muted" style="font-size: 0.75rem;">${esc(d.subject)} ${d.due_date ? `• Due ${esc(d.due_date)}` : ''}</div>
                        </div>
                        <span class="badge text-bg-warning-subtle text-warning-emphasis border border-warning-subtle">${esc(d.entry_type)}</span>
                      </div>`).join('')}</div>`}
              </div>
            </div>
          </div>
          <div class="col-lg-6">
            <div class="card border-0 shadow-sm rounded-4 h-100">
              <div class="card-header bg-white d-flex justify-content-between align-items-center py-3">
                <span class="fw-bold"><i class="bi bi-megaphone-fill text-danger me-2"></i>Class Notices &amp; PTM</span>
                <button type="button" class="btn btn-light border btn-sm fw-semibold" data-jump-tab="notices">Notice Board</button>
              </div>
              <div class="card-body">
                ${(() => {
                  const dismissed = getDismissedTasksSet();
                  const ptmDone = myPtm && (String(myPtm.status || '').toUpperCase() === 'COMPLETED' || (myPtm.ptm_date && myPtm.ptm_date < todayIso()));
                  if (!myPtm || (ptmDone && dismissed.has(`ptm:${myPtm.id}`))) return '';
                  return `
                    <div class="alert ${ptmDone ? 'alert-light border' : 'alert-warning'} rounded-3 small py-2 mb-2 d-flex justify-content-between align-items-center gap-2">
                      <div>
                        <i class="bi bi-clock-history me-1"></i><strong>PTM Slot:</strong> ${esc(myPtm.ptm_date)} (${esc(myPtm.start_time)}–${esc(myPtm.end_time)}) • ${esc(myPtm.room)}
                        ${ptmDone ? ' <span class="badge text-bg-success ms-1">COMPLETED</span>' : ''}
                      </div>
                      ${ptmDone ? `<button type="button" class="btn btn-outline-secondary btn-sm py-0 px-2 fw-semibold btn-clear-task" data-task-key="ptm:${myPtm.id}"><i class="bi bi-x-lg me-1"></i>Clear</button>` : ''}
                    </div>`;
                })()}
                ${pinnedNotices.length === 0
                  ? '<div class="text-center py-4 text-muted small">No recent announcements posted for your class.</div>'
                  : `<div class="d-grid gap-2">${pinnedNotices.map((n) => `
                      <div class="p-2 rounded-3 border bg-light">
                        <div class="fw-semibold small text-dark">${n.pinned ? '<i class="bi bi-pin-angle-fill text-danger me-1"></i>' : ''}${esc(n.title)}</div>
                        <div class="text-muted text-truncate" style="font-size: 0.75rem;">${esc(n.body)}</div>
                      </div>`).join('')}</div>`}
              </div>
            </div>
          </div>
        </div>
        ${renderOverviewLeaveCard()}
        ${renderModuleLauncherGrid()}
      `;
    }

    // 2. TEACHER CLASSROOM & TEACHING STUDIO HUB
    if (activeRole === 'teacher') {
      const todayDay = state.schedule?.today_day || 'MONDAY';
      const todaySlots = (state.schedule?.slots || [])
        .filter((sl) => String(sl.day_of_week || '').toUpperCase() === todayDay)
        .sort((a, b) => Number(a.period_no) - Number(b.period_no));
      const marksPct = total ? Math.round((reportsEntered / total) * 100) : 0;

      return `
        <div class="sl-role-hero mb-4">
          <div class="d-flex flex-wrap justify-content-between align-items-center gap-3 position-relative" style="z-index: 1;">
            <div>
              <span class="sl-hero-glass-pill sl-live-greeting d-inline-flex align-items-center gap-1 mb-2">
                ${renderGreetingInnerHtml()}
              </span>
              <h3 class="fw-bold mb-1">${esc(state.school?.name || 'ShikshaLite School')}</h3>
              <div class="small opacity-75">
                Active Class <strong>${esc(state.activeGrade)}</strong> • ${esc(state.school?.short_name || '')} • ${todayIso()}
              </div>
            </div>
            <div class="d-flex flex-wrap gap-2">
              <button type="button" class="btn btn-light btn-sm fw-bold" data-jump-tab="attendance">
                <i class="bi bi-person-check-fill me-1 text-success"></i>Take Attendance
              </button>
              <button type="button" class="btn btn-outline-light btn-sm fw-semibold" data-jump-tab="reports">
                <i class="bi bi-bar-chart-line-fill me-1"></i>Enter Marks
              </button>
              <button type="button" class="btn btn-outline-light btn-sm fw-semibold" data-jump-tab="diary">
                <i class="bi bi-plus-circle me-1"></i>Post Homework
              </button>
            </div>
          </div>
        </div>

        <div class="row g-3 mb-4">
          <div class="col-6 col-lg-3">
            <div class="card sl-kpi-card sl-kpi-accent-top h-100"><div class="card-body">
              <div class="text-muted small fw-semibold">Class ${esc(state.activeGrade)} Strength</div>
              <div class="fs-3 fw-bold text-primary mt-1">${total}</div>
              <div class="small text-muted">${present} Present • ${halfDay} Half • ${absent} Absent</div>
            </div></div>
          </div>
          <div class="col-6 col-lg-3">
            <div class="card sl-kpi-card sl-kpi-accent-top h-100"><div class="card-body">
              <div class="text-muted small fw-semibold">Attendance Rate</div>
              <div class="fs-3 fw-bold text-success mt-1">${attPct}%</div>
              <div class="progress mt-2" style="height: 5px;"><div class="progress-bar bg-success" style="width: ${attPct}%"></div></div>
            </div></div>
          </div>
          <div class="col-6 col-lg-3">
            <div class="card sl-kpi-card sl-kpi-accent-top h-100"><div class="card-body">
              <div class="text-muted small fw-semibold">Marks Completion</div>
              <div class="fs-3 fw-bold text-info mt-1">${reportsEntered}/${total}</div>
              <div class="progress mt-2" style="height: 5px;"><div class="progress-bar bg-info" style="width: ${marksPct}%"></div></div>
            </div></div>
          </div>
          <div class="col-6 col-lg-3">
            <div class="card sl-kpi-card sl-kpi-accent-top h-100"><div class="card-body">
              <div class="text-muted small fw-semibold">Care &amp; Drop-Off Alerts</div>
              <div class="fs-3 fw-bold ${alerts.length ? 'text-danger' : 'text-success'} mt-1">${alerts.length}</div>
              <div class="small text-muted">${alerts.length ? 'Need parent check-in' : 'All students on track'}</div>
            </div></div>
          </div>
        </div>

        <div class="card border-0 shadow-sm rounded-4 mb-2">
          <div class="card-header bg-white d-flex flex-wrap justify-content-between align-items-center gap-2 py-3">
            <span class="fw-bold"><i class="bi bi-clock-fill text-primary me-2"></i>Today's Teaching Timetable (${esc(todayDay)})</span>
            <button type="button" class="btn btn-outline-primary btn-sm fw-semibold" data-jump-tab="schedule">Full Mon–Sat Grid</button>
          </div>
          <div class="card-body">
            ${todaySlots.length === 0
              ? '<div class="text-muted small text-center py-3">No periods scheduled for today.</div>'
              : `<div class="d-flex flex-nowrap overflow-auto gap-2 pb-1">
                  ${todaySlots.map((sl) => `
                    <div class="sl-period-pill ${sl.slot_type !== 'FREE' ? 'is-active' : ''}">
                      <div class="d-flex justify-content-between align-items-center mb-1">
                        <span class="badge text-bg-dark font-monospace">P${sl.period_no}</span>
                        <span class="text-muted font-monospace" style="font-size: 0.7rem;">${esc(sl.start_time)}–${esc(sl.end_time)}</span>
                      </div>
                      <div class="fw-bold small text-dark text-truncate">${esc(sl.subject)}</div>
                      <div class="small text-muted mt-1">${sl.grade ? `Class <strong>${esc(sl.grade)}</strong>` : 'Staff Room'} ${sl.room ? `• ${esc(sl.room)}` : ''}</div>
                    </div>`).join('')}
                </div>`}
          </div>
        </div>
        ${renderOverviewLeaveCard()}
        ${renderModuleLauncherGrid()}
      `;
    }

    // 3. MANAGEMENT & ADMIN EXECUTIVE COMMAND CENTER HUB
    const stats = state.school?.stats || {};
    const teachersPresent = (state.teachers || []).filter((t) => String(t.date_status || t.status || 'PRESENT').toUpperCase() === 'PRESENT').length;

    return `
      <div class="sl-role-hero mb-4">
        <div class="d-flex flex-wrap justify-content-between align-items-center gap-3 position-relative" style="z-index: 1;">
          <div>
            <span class="sl-hero-glass-pill sl-live-greeting d-inline-flex align-items-center gap-1 mb-2">
              ${renderGreetingInnerHtml()}
            </span>
            <h3 class="fw-bold mb-1">${esc(state.school?.name || 'ShikshaLite School')}</h3>
            <div class="small opacity-75">
              ${esc(state.school?.branch || 'Main Campus')} • UDISE <strong>${esc(state.school?.udise || '—')}</strong> • Active Class <strong>${esc(state.activeGrade)}</strong> • ${todayIso()}
            </div>
          </div>
          <div class="d-flex flex-wrap gap-2">
            <button type="button" class="btn btn-light btn-sm fw-bold" data-jump-tab="analytics">
              <i class="bi bi-pie-chart-fill me-1 text-primary"></i>Analytics
            </button>
            <button type="button" class="btn btn-outline-light btn-sm fw-semibold" data-jump-tab="fees">
              <i class="bi bi-qr-code-scan me-1"></i>Fees &amp; UPI
            </button>
            <button type="button" class="btn btn-outline-light btn-sm fw-semibold" data-jump-tab="permissions">
              <i class="bi bi-key-fill me-1"></i>Permissions
            </button>
          </div>
        </div>
      </div>

      <div class="row g-3 mb-4">
        <div class="col-6 col-md-4 col-xl-2">
          <div class="card sl-kpi-card sl-kpi-accent-top h-100"><div class="card-body">
            <div class="text-muted small fw-semibold">Class Strength</div>
            <div class="fs-3 fw-bold text-primary mt-1">${total}</div>
            <div class="small text-muted">${stats.students != null ? `${stats.students} school-wide` : `Class ${esc(state.activeGrade)}`}</div>
          </div></div>
        </div>
        <div class="col-6 col-md-4 col-xl-2">
          <div class="card sl-kpi-card sl-kpi-accent-top h-100"><div class="card-body">
            <div class="text-muted small fw-semibold">Student Attendance</div>
            <div class="fs-3 fw-bold text-success mt-1">${attPct}%</div>
            <div class="small text-muted">${present}/${total} present today</div>
          </div></div>
        </div>
        <div class="col-6 col-md-4 col-xl-2">
          <div class="card sl-kpi-card sl-kpi-accent-top h-100"><div class="card-body">
            <div class="text-muted small fw-semibold">Faculty Present</div>
            <div class="fs-3 fw-bold text-info mt-1">${teachersPresent}/${(state.teachers || []).length}</div>
            <div class="small text-muted">Active teaching staff</div>
          </div></div>
        </div>
        <div class="col-6 col-md-4 col-xl-2">
          <div class="card sl-kpi-card sl-kpi-accent-top h-100"><div class="card-body">
            <div class="text-muted small fw-semibold">Fee Collection</div>
            <div class="fs-3 fw-bold text-success mt-1">${feePct}%</div>
            <div class="small text-muted">${formatINR(feeStats.paid)} settled</div>
          </div></div>
        </div>
        <div class="col-6 col-md-4 col-xl-2">
          <div class="card sl-kpi-card sl-kpi-accent-top h-100" style="cursor: pointer;" data-jump-tab="leaves"><div class="card-body">
            <div class="text-muted small fw-semibold">Leave Queue</div>
            <div class="fs-3 fw-bold ${pendingLeaves > 0 ? 'text-warning' : 'text-secondary'} mt-1">${pendingLeaves}</div>
            <div class="small text-muted">${state.leaves.length} total requests</div>
          </div></div>
        </div>
        <div class="col-6 col-md-4 col-xl-2">
          <div class="card sl-kpi-card sl-kpi-accent-top h-100"><div class="card-body">
            <div class="text-muted small fw-semibold">UDISE Readiness</div>
            <div class="fs-3 fw-bold text-dark mt-1">${state.udiseData?.readiness_pct ?? 100}%</div>
            <div class="small text-muted">${state.udiseData?.issue_count || 0} profile gaps</div>
          </div></div>
        </div>
      </div>

      <div class="row g-3 mb-2">
        <div class="col-lg-6">
          <div class="card border-0 shadow-sm rounded-4 h-100">
            <div class="card-header bg-white d-flex justify-content-between align-items-center py-3">
              <span class="fw-bold"><i class="bi bi-calendar-event-fill text-success me-2"></i>Upcoming School Calendar</span>
              <button type="button" class="btn btn-light border btn-sm fw-semibold" data-jump-tab="calendar">Open Calendar</button>
            </div>
            <div class="card-body">
              ${upcomingEvents.length === 0
                ? '<div class="text-center py-4 text-muted small">No upcoming events scheduled.</div>'
                : `<div class="d-grid gap-2">${upcomingEvents.map((ev) => {
                    const isPastEv = Boolean(ev.event_date && ev.event_date < todayStr);
                    return `
                      <div class="p-2 rounded-3 border bg-light d-flex justify-content-between align-items-center gap-2">
                        <div>
                          <div class="fw-semibold small text-dark">${esc(ev.title)}</div>
                          <div class="text-muted" style="font-size: 0.75rem;">${esc(ev.event_date)} ${ev.venue ? `• ${esc(ev.venue)}` : ''}</div>
                        </div>
                        <div class="d-inline-flex align-items-center gap-1">
                          <span class="badge text-bg-primary-subtle text-primary-emphasis border border-primary-subtle">${esc(ev.event_type)}</span>
                          ${isPastEv ? `<button type="button" class="btn btn-outline-secondary btn-sm py-0 px-2 fw-semibold btn-clear-task" data-task-key="event:${ev.id}" title="Clear completed event"><i class="bi bi-x-lg me-1"></i>Clear</button>` : ''}
                        </div>
                      </div>`;
                  }).join('')}</div>`}
            </div>
          </div>
        </div>
        <div class="col-lg-6">
          ${renderOverviewLeaveCard('h-100')}
        </div>
      </div>
        ${renderModuleLauncherGrid()}
    `;
  }


  function viewManagementDetails() {
    if (!canEditAdminOrMgmt()) {
      return '<div class="alert alert-warning rounded-4">Management Details are only available in Admin and Management views.</div>';
    }
    const canEdit = canEditAdminOrMgmt();
    const list = state.managementMembers || [];
    const q = (state.mgmtSearch || '').trim().toLowerCase();
    const filtered = list.filter((m) => {
      if (!q) return true;
      return [m.emp_code, m.full_name, m.designation, m.email, m.phone, m.education, m.login_username].join(' ').toLowerCase().includes(q);
    });

    const principals = list.filter((m) => /principal|headmaster|headmistress|director|chairman|correspondent/i.test(m.designation || '') && !/vice|asst|deputy/i.test(m.designation || '')).length;
    const vps = list.filter((m) => /vice|asst|deputy|\bvp\b/i.test(m.designation || '')).length;
    const otherStaff = Math.max(0, list.length - principals - vps);

    return `
      <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <div>
          <h4 class="fw-bold mb-0">Management Details</h4>
          <div class="small text-muted">
            ${canEdit ? 'Principal, Vice Principal, HR &amp; School Management profiles — full Admin &amp; Management edit access' : 'School leadership &amp; management directory (Read-Only in Teacher View)'}
          </div>
        </div>
        <div class="d-flex flex-wrap align-items-center gap-2">
          ${!canEdit ? '<span class="badge text-bg-light border text-secondary px-3 py-2"><i class="bi bi-lock-fill me-1"></i>Read-Only (Edit: Admin &amp; Management)</span>' : ''}
          <div class="input-group input-group-sm" style="width: 220px;">
            <span class="input-group-text bg-white"><i class="bi bi-search"></i></span>
            <input type="search" id="mgmt-search-input" class="form-control" placeholder="Search name, role, phone…" value="${esc(state.mgmtSearch)}" />
          </div>
          ${canEdit ? `
            <button type="button" id="btn-open-add-mgmt" class="btn btn-primary btn-sm fw-semibold">
              <i class="bi bi-person-plus me-1"></i>Add Member
            </button>` : ''}
        </div>
      </div>

      <div class="row g-3 mb-4">
        <div class="col-6 col-md-3">
          <div class="card sl-kpi-card"><div class="card-body py-3">
            <div class="small text-muted fw-semibold">Total Leadership</div>
            <div class="fs-4 fw-bold text-primary">${list.length}</div>
          </div></div>
        </div>
        <div class="col-6 col-md-3">
          <div class="card sl-kpi-card"><div class="card-body py-3">
            <div class="small text-muted fw-semibold">Principal / Director</div>
            <div class="fs-4 fw-bold text-success">${principals}</div>
          </div></div>
        </div>
        <div class="col-6 col-md-3">
          <div class="card sl-kpi-card"><div class="card-body py-3">
            <div class="small text-muted fw-semibold">Vice Principal</div>
            <div class="fs-4 fw-bold text-info">${vps}</div>
          </div></div>
        </div>
        <div class="col-6 col-md-3">
          <div class="card sl-kpi-card"><div class="card-body py-3">
            <div class="small text-muted fw-semibold">HR / Admin Staff</div>
            <div class="fs-4 fw-bold text-dark">${otherStaff}</div>
          </div></div>
        </div>
      </div>

      <div class="card border-0 shadow-sm rounded-4 overflow-hidden">
        <div class="table-responsive">
          <table class="table table-hover align-middle mb-0">
            <thead class="table-light">
              <tr>
                <th>Code</th>
                <th>Member</th>
                <th>Designation</th>
                <th>Contact</th>
                <th>Education &amp; Exp.</th>
                <th class="text-end">Actions</th>
              </tr>
            </thead>
            <tbody>
              ${filtered.length === 0 ? `
                <tr><td colspan="6" class="text-center py-5 text-muted">${list.length === 0 ? 'No management members added yet. Click <strong>Add Member</strong> to add Principal, Vice Principal, or HR staff manually.' : 'No management members match your search.'}</td></tr>
              ` : filtered.map((m) => `
                <tr>
                  <td class="fw-bold font-monospace small">${esc(m.emp_code || '—')}</td>
                  <td>
                    <div class="d-flex align-items-center gap-2">
                      ${m.photo_data ? `<img src="${esc(m.photo_data)}" alt="" class="sl-avatar" />` : `<div class="sl-brand-mark" style="width:36px;height:36px;font-size:0.8rem;">${esc((m.full_name || 'M').slice(0, 2).toUpperCase())}</div>`}
                      <div>
                        <div class="fw-semibold">${esc(m.full_name)}</div>
                        ${canEdit && m.login_username ? `<div class="small font-monospace text-primary">${esc(m.login_username)}</div>` : ''}
                      </div>
                    </div>
                  </td>
                  <td><span class="badge text-bg-primary-subtle text-primary-emphasis border border-primary-subtle">${esc(m.designation || 'Principal')}</span></td>
                  <td class="small">
                    <div>${esc(m.email || '—')}</div>
                    <div class="text-muted font-monospace">${esc(m.phone || 'No phone')}</div>
                  </td>
                  <td class="small">
                    <div class="fw-semibold">${esc(m.education || '—')}</div>
                    <div class="text-muted">${esc(m.experience_years || '—')}</div>
                  </td>
                  <td class="text-end">
                    <div class="btn-group btn-group-sm">
                      <button type="button" class="btn btn-outline-primary btn-edit-mgmt" data-mgmt-id="${m.id}">
                        <i class="bi ${canEdit ? 'bi-pencil-square' : 'bi-eye'} me-1"></i>${canEdit ? 'Edit' : 'View'}
                      </button>
                      ${canEdit ? `
                        <button type="button" class="btn btn-outline-danger btn-del-mgmt" data-mgmt-id="${m.id}" data-name="${esc(m.full_name)}" title="Delete">
                          <i class="bi bi-trash"></i>
                        </button>` : ''}
                    </div>
                  </td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  function viewTeacherDetails() {
    const facTitle = getFacultyDetailsTitle();
    const facSingle = getFacultyLabel(false);
    const facPlural = getFacultyLabel(true);
    const isCol = isCollegeInstitution();
    if (!canEditStaff()) {
      return `<div class="alert alert-warning rounded-4">${esc(facTitle)} are only available in Admin, Management, and Faculty views.</div>`;
    }
    const canEdit = canEditAdminOrMgmt();
    const list = state.teachers || [];

    // In Teacher/Faculty View, show ONLY the logged-in member's own profile
    if (!canEdit) {
      const myTid = state.session?.role === 'teacher'
        ? (state.session?.subject_id || state.session?.meta?.teacher_id)
        : null;
      const ownTeacher = myTid
        ? list.find((t) => Number(t.id) === Number(myTid))
        : list[0];

      if (!ownTeacher) {
        return `<div class="alert alert-info rounded-4">Your ${esc(facSingle.toLowerCase())} profile could not be found. Please contact Management.</div>`;
      }

      const st = String(ownTeacher.date_status || ownTeacher.status || 'PRESENT').toUpperCase();
      const stBadge = st === 'PRESENT' ? 'text-bg-success' : st === 'HALF-DAY' ? 'text-bg-warning' : st === 'LEAVE' ? 'text-bg-info' : 'text-bg-danger';

      return `
        <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
          <div>
            <h4 class="fw-bold mb-0">My ${esc(facSingle)} Profile</h4>
            <div class="small text-muted">Your personal faculty record, ${isCol ? 'stream/batch assignments' : 'class assignments'} &amp; login credentials (Read-Only)</div>
          </div>
          <div class="d-flex flex-wrap align-items-center gap-2">
            <button type="button" class="btn btn-outline-primary btn-sm fw-semibold btn-edit-teacher" data-teacher-id="${ownTeacher.id}">
              <i class="bi bi-eye me-1"></i>Full Profile Modal
            </button>
          </div>
        </div>

        <div class="card border-0 shadow-sm rounded-4 overflow-hidden">
          <div class="card-body p-4">
            <div class="d-flex flex-wrap align-items-center gap-3 pb-3 mb-3 border-bottom">
              ${ownTeacher.photo_data
                ? `<img src="${esc(ownTeacher.photo_data)}" alt="${esc(ownTeacher.full_name)}" class="rounded-4 border object-fit-cover" style="width:76px;height:76px;" />`
                : `<div class="sl-brand-mark rounded-4" style="width:76px;height:76px;font-size:1.4rem;">${esc((ownTeacher.full_name || 'T').slice(0, 2).toUpperCase())}</div>`}
              <div class="flex-grow-1">
                <div class="d-flex flex-wrap align-items-center gap-2">
                  <h5 class="fw-bold mb-0">${esc(ownTeacher.full_name)}</h5>
                  <span class="badge text-bg-light border text-dark font-monospace">${esc(ownTeacher.emp_code || '—')}</span>
                  <span class="badge ${stBadge}">${esc(st)}</span>
                </div>
                <div class="text-muted small mt-1">${esc(ownTeacher.subject || 'Faculty Member')}</div>
                <div class="d-flex flex-wrap gap-1 mt-2">
                  ${ownTeacher.is_primary_teacher ? `<span class="badge text-bg-success-subtle text-success-emphasis border border-success-subtle">Class Teacher${ownTeacher.primary_class_section ? ` (${esc(ownTeacher.primary_class_section)})` : ''}</span>` : ''}
                  ${ownTeacher.is_subject_teacher !== false ? '<span class="badge text-bg-info-subtle text-info-emphasis border border-info-subtle">Subject Teacher</span>' : ''}
                  ${ownTeacher.login_username ? `<span class="badge text-bg-primary-subtle text-primary-emphasis font-monospace"><i class="bi bi-person-badge me-1"></i>${esc(ownTeacher.login_username)}</span>` : ''}
                </div>
              </div>
            </div>

            <div class="row g-3 small">
              <div class="col-md-6 col-lg-4">
                <div class="p-3 rounded-3 bg-light border h-100">
                  <div class="text-muted fw-semibold mb-1"><i class="bi bi-mortarboard me-1 text-primary"></i>Academic &amp; Classes</div>
                  <div><strong>Assigned Classes:</strong> ${esc(ownTeacher.assigned_classes || '—')}</div>
                  <div><strong>Primary Class:</strong> ${esc(ownTeacher.primary_class_section || '—')}</div>
                  <div><strong>Education:</strong> ${esc(ownTeacher.education || '—')}</div>
                  <div><strong>Experience:</strong> ${esc(ownTeacher.experience_years || '—')}</div>
                </div>
              </div>
              <div class="col-md-6 col-lg-4">
                <div class="p-3 rounded-3 bg-light border h-100">
                  <div class="text-muted fw-semibold mb-1"><i class="bi bi-telephone me-1 text-success"></i>Contact Information</div>
                  <div><strong>Phone:</strong> <span class="font-monospace">${esc(ownTeacher.phone || '—')}</span></div>
                  <div><strong>Alt. Phone:</strong> <span class="font-monospace">${esc(ownTeacher.alt_phone || '—')}</span></div>
                  <div><strong>Email:</strong> ${esc(ownTeacher.email || '—')}</div>
                  <div><strong>Emergency Contact:</strong> ${esc(ownTeacher.emergency_contact || '—')}</div>
                </div>
              </div>
              <div class="col-md-12 col-lg-4">
                <div class="p-3 rounded-3 bg-light border h-100">
                  <div class="text-muted fw-semibold mb-1"><i class="bi bi-calendar3 me-1 text-info"></i>Service &amp; Personal</div>
                  <div><strong>Joining Date:</strong> ${esc(ownTeacher.joining_date || '—')}</div>
                  <div><strong>Date of Birth:</strong> ${esc(ownTeacher.dob || '—')}</div>
                  <div><strong>Attendance Logged:</strong> ${ownTeacher.present_days || 0}/${ownTeacher.logged_days || 0} days present</div>
                  <div><strong>Address:</strong> ${esc(ownTeacher.address || '—')}</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      `;
    }
    const q = (state.teacherSearch || '').trim().toLowerCase();
    const filtered = list.filter((t) => {
      if (!q) return true;
      return [t.emp_code, t.full_name, t.subject, t.assigned_classes, t.primary_class_section, t.email, t.phone, t.education, t.login_username].join(' ').toLowerCase().includes(q);
    });

    const primaryCnt = list.filter((t) => Boolean(t.is_primary_teacher)).length;
    const subjectCnt = list.filter((t) => t.is_subject_teacher !== false).length;
    const presentCnt = list.filter((t) => String(t.date_status || t.status || 'PRESENT').toUpperCase() === 'PRESENT').length;

    return `
      <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <div>
          <h4 class="fw-bold mb-0">${esc(facTitle)}</h4>
          <div class="small text-muted">
            ${canEdit ? `Complete ${isCol ? 'lecturer &amp; professor' : 'faculty'} directory, ${isCol ? 'stream/batch assignments' : 'class assignments'}, credentials &amp; photos — Admin &amp; Management edit/delete access` : `${esc(facPlural)} directory (Read-Only — only Admin &amp; Management can edit or delete)`}
          </div>
        </div>
        <div class="d-flex flex-wrap align-items-center gap-2">
          ${!canEdit ? '<span class="badge text-bg-light border text-secondary px-3 py-2"><i class="bi bi-lock-fill me-1"></i>Read-Only (Edit/Delete: Admin &amp; Management)</span>' : ''}
          <div class="input-group input-group-sm" style="width: 230px;">
            <span class="input-group-text bg-white"><i class="bi bi-search"></i></span>
            <input type="search" id="teacher-search-input" class="form-control" placeholder="Search code, name, subject…" value="${esc(state.teacherSearch)}" />
          </div>
          ${canEdit ? `
            <button type="button" id="btn-open-bulk-teachers" class="btn btn-outline-primary btn-sm fw-semibold">
              <i class="bi bi-file-earmark-arrow-up me-1"></i>Import CSV
            </button>
            <button type="button" id="btn-td-add-teacher" class="btn btn-primary btn-sm fw-semibold">
              <i class="bi bi-person-plus me-1"></i>Add ${esc(facSingle)}
            </button>` : ''}
        </div>
      </div>

      <div class="row g-3 mb-4">
        <div class="col-6 col-md-3">
          <div class="card sl-kpi-card"><div class="card-body py-3">
            <div class="small text-muted fw-semibold">Total ${esc(facPlural)}</div>
            <div class="fs-4 fw-bold text-primary">${list.length}</div>
          </div></div>
        </div>
        <div class="col-6 col-md-3">
          <div class="card sl-kpi-card"><div class="card-body py-3">
            <div class="small text-muted fw-semibold">${isCol ? 'Batch Mentors / Advisors' : 'Primary Class Teachers'}</div>
            <div class="fs-4 fw-bold text-success">${primaryCnt}</div>
          </div></div>
        </div>
        <div class="col-6 col-md-3">
          <div class="card sl-kpi-card"><div class="card-body py-3">
            <div class="small text-muted fw-semibold">${isCol ? 'Subject Faculty' : 'Subject Teachers'}</div>
            <div class="fs-4 fw-bold text-info">${subjectCnt}</div>
          </div></div>
        </div>
        <div class="col-6 col-md-3">
          <div class="card sl-kpi-card"><div class="card-body py-3">
            <div class="small text-muted fw-semibold">Present Today</div>
            <div class="fs-4 fw-bold text-dark">${presentCnt}/${list.length}</div>
          </div></div>
        </div>
      </div>

      <div class="card border-0 shadow-sm rounded-4 overflow-hidden">
        <div class="table-responsive">
          <table class="table table-hover align-middle mb-0">
            <thead class="table-light">
              <tr>
                <th>Code</th>
                <th>${esc(facSingle)}</th>
                <th>${isCol ? 'Department &amp; Subject' : 'Role &amp; Subject'}</th>
                <th>${isCol ? 'Assigned Batches' : 'Assigned Classes'}</th>
                <th>Education &amp; Exp.</th>
                <th>Contact</th>
                <th class="text-end">Actions</th>
              </tr>
            </thead>
            <tbody>
              ${filtered.length === 0 ? `
                <tr><td colspan="7" class="text-center py-5 text-muted">${list.length === 0 ? `No ${esc(facPlural.toLowerCase())} added yet. Click <strong>Add ${esc(facSingle)}</strong> or <strong>Import CSV</strong> to add faculty manually.` : `No ${esc(facPlural.toLowerCase())} match your search.`}</td></tr>
              ` : filtered.map((t) => `
                <tr>
                  <td class="fw-bold font-monospace small">${esc(t.emp_code || '—')}</td>
                  <td>
                    <div class="d-flex align-items-center gap-2">
                      ${t.photo_data ? `<img src="${esc(t.photo_data)}" alt="" class="sl-avatar" />` : `<div class="sl-brand-mark" style="width:36px;height:36px;font-size:0.8rem;">${esc((t.full_name || 'T').slice(0, 2).toUpperCase())}</div>`}
                      <div>
                        <div class="fw-semibold">${esc(t.full_name)} ${t.has_photo ? '<i class="bi bi-camera-fill text-success small" title="Passport photo on file"></i>' : ''}</div>
                        ${canEdit && t.login_username ? `<div class="small font-monospace text-primary">${esc(t.login_username)}</div>` : ''}
                      </div>
                    </div>
                  </td>
                  <td class="small">
                    <div class="fw-semibold text-dark">${esc(t.subject || 'Faculty')}</div>
                    <div class="d-flex flex-wrap gap-1 mt-1">
                      ${t.is_primary_teacher ? `<span class="badge text-bg-success-subtle text-success-emphasis border border-success-subtle">Class Teacher${t.primary_class_section ? ` (${esc(t.primary_class_section)})` : ''}</span>` : ''}
                      ${t.is_subject_teacher !== false ? '<span class="badge text-bg-info-subtle text-info-emphasis border border-info-subtle">Subject</span>' : ''}
                    </div>
                  </td>
                  <td class="small">${esc(t.assigned_classes || '—')}</td>
                  <td class="small">
                    <div class="fw-semibold">${esc(t.education || '—')}</div>
                    <div class="text-muted">${esc(t.experience_years || '—')}</div>
                  </td>
                  <td class="small">
                    <div class="font-monospace">${esc(t.phone || '—')}</div>
                    <div class="text-muted text-truncate" style="max-width: 170px;">${esc(t.email || '')}</div>
                  </td>
                  <td class="text-end">
                    <div class="btn-group btn-group-sm">
                      <button type="button" class="btn btn-outline-primary btn-edit-teacher" data-teacher-id="${t.id}">
                        <i class="bi ${canEdit ? 'bi-pencil-square' : 'bi-eye'} me-1"></i>${canEdit ? 'Edit' : 'View'}
                      </button>
                      ${canEdit ? `
                        <button type="button" class="btn btn-outline-danger btn-del-teacher" data-teacher-id="${t.id}" data-name="${esc(t.full_name)}" title="Delete Teacher">
                          <i class="bi bi-trash"></i>
                        </button>` : ''}
                    </div>
                  </td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  function viewStudentDetails() {
    const editable = canEditStaff();
    const showStuContact = isCollegeInstitution() || getEducationLevel() === 'COMPOSITE';
    const q = (state.studentSearch || '').trim().toLowerCase();
    const filtered = state.students.filter((s) => {
      if (!q) return true;
      const hay = [s.roll_no, s.full_name, s.student_phone, s.email, s.father_name, s.mother_name, s.guardian_name, s.father_phone, s.mother_phone, s.parent_phone, s.city].join(' ').toLowerCase();
      return hay.includes(q);
    });
    const activeClsTitle = formatClassLabel(state.activeGrade);

    return `
      <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <div>
          <h4 class="fw-bold mb-0">${esc(activeClsTitle)} Student Details</h4>
          <div class="small text-muted">${showStuContact ? 'Complete admission, student mobile &amp; email, parents, guardian, address, and commute directory' : 'Complete admission, parents, guardian, address, and commute directory'}</div>
        </div>
        <div class="d-flex flex-wrap gap-2">
          <div class="input-group input-group-sm" style="width: 245px;">
            <span class="input-group-text bg-white"><i class="bi bi-search"></i></span>
            <input type="search" id="student-search-input" class="form-control" placeholder="${showStuContact ? 'Search roll, name, mobile, email…' : 'Search roll, name, parent…'}" value="${esc(state.studentSearch)}" />
          </div>
          ${editable ? `
            <button type="button" id="btn-open-bulk-students" class="btn btn-outline-primary btn-sm fw-semibold">
              <i class="bi bi-file-earmark-arrow-up me-1"></i>Import Students
            </button>
            <button type="button" id="btn-open-add-student" class="btn btn-primary btn-sm fw-semibold">
              <i class="bi bi-person-plus me-1"></i>Add Student
            </button>` : ''}
        </div>
      </div>

      <div class="card border-0 shadow-sm rounded-4 overflow-hidden">
        <div class="table-responsive">
          <table class="table table-hover align-middle mb-0">
            <thead class="table-light">
              <tr>
                <th>${showStuContact ? 'Roll / Reg' : 'Roll'}</th>
                <th>Student</th>
                ${showStuContact ? '<th>Student Mobile &amp; Email</th>' : ''}
                <th>Parents / Guardian</th>
                <th>DOB &amp; Address</th>
                <th>Commute</th>
                <th class="text-end">Actions</th>
              </tr>
            </thead>
            <tbody>
              ${filtered.length === 0 ? `
                <tr><td colspan="${showStuContact ? 7 : 6}" class="text-center py-5 text-muted">No matching students found in ${esc(activeClsTitle)}.</td></tr>
              ` : filtered.map((s) => {
                const parentLine = [s.father_name && `F: ${s.father_name}`, s.mother_name && `M: ${s.mother_name}`, !s.father_name && !s.mother_name && s.guardian_name && `G: ${s.guardian_name}`].filter(Boolean).join(' • ') || '—';
                const phoneLine = s.father_phone || s.mother_phone || s.guardian_phone || s.parent_phone || '';
                const addrLine = [s.city, s.pincode].filter(Boolean).join(' - ') || s.address_line1 || '—';
                return `
                  <tr>
                    <td class="fw-bold font-monospace">${esc(s.roll_no)}</td>
                    <td>
                      <div class="d-flex align-items-center gap-2">
                        ${s.photo_data ? `<img src="${esc(s.photo_data)}" alt="" class="sl-avatar" />` : `<div class="sl-brand-mark" style="width:36px;height:36px;font-size:0.8rem;">${esc((s.full_name || 'S').slice(0, 2).toUpperCase())}</div>`}
                        <div>
                          <div class="fw-semibold">${esc(s.full_name)}</div>
                          <div class="small text-muted">${esc(showStuContact ? formatClassLabel(s.grade) : (s.email || formatClassLabel(s.grade)))}</div>
                        </div>
                      </div>
                    </td>
                    ${showStuContact ? `
                      <td class="small">
                        <div class="font-monospace fw-semibold ${s.student_phone ? 'text-dark' : 'text-muted'}">
                          <i class="bi bi-phone me-1 text-primary"></i>${esc(s.student_phone || 'No mobile')}
                        </div>
                        <div class="text-muted text-truncate" style="max-width: 210px;" title="${esc(s.email || '')}">
                          <i class="bi bi-envelope me-1 text-secondary"></i>${esc(s.email || 'No email')}
                        </div>
                      </td>` : ''}
                    <td class="small">
                      <div class="fw-semibold text-dark">${esc(parentLine)}</div>
                      <div class="text-muted font-monospace">${esc(phoneLine || 'No phone')}</div>
                    </td>
                    <td class="small">
                      <div class="font-monospace">${s.dob ? `DOB: ${esc(s.dob)}` : 'DOB: —'}</div>
                      <div class="text-muted text-truncate" style="max-width: 180px;">${esc(addrLine)}</div>
                    </td>
                    <td class="small">
                      ${s.commute_mode ? `<span class="badge text-bg-light border text-dark">${esc(s.commute_mode)}</span>` : '<span class="text-muted">—</span>'}
                    </td>
                    <td class="text-end">
                      <div class="btn-group btn-group-sm">
                        <button type="button" class="btn btn-outline-primary btn-edit-student" data-stu-id="${s.id}">
                          <i class="bi ${editable ? 'bi-pencil-square' : 'bi-eye'} me-1"></i>${editable ? 'Edit' : 'View'}
                        </button>
                        ${editable ? `
                          <button type="button" class="btn btn-outline-danger btn-del-stu" data-stu-id="${s.id}" data-stu-name="${esc(s.full_name)}" title="Delete">
                            <i class="bi bi-trash"></i>
                          </button>` : ''}
                      </div>
                    </td>
                  </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  function canSendParentAttendanceWa() {
    const sessRole = String(state.session?.role || '').toLowerCase();
    const isAuthorizedRole = ['admin', 'management', 'teacher'].includes(sessRole);
    return isAuthorizedRole && canEditStaff();
  }

  function renderStudentAttReportTable(repData, exportBtnId) {
    const recs = repData?.records || [];
    const avgPct = recs.length
      ? (recs.reduce((acc, r) => acc + Number(r.attendance_pct || 0), 0) / recs.length).toFixed(1)
      : '0.0';
    const lowCnt = recs.filter((r) => Number(r.total_days || 0) > 0 && Number(r.attendance_pct || 0) < 75).length;

    return `
      <div class="row g-3 mb-3">
        <div class="col-6 col-md-3">
          <div class="card sl-kpi-card"><div class="card-body py-2 px-3">
            <div class="small text-muted fw-semibold">Date Window</div>
            <div class="fw-bold font-monospace small text-dark">${esc(repData?.start_date || '—')} → ${esc(repData?.end_date || '—')}</div>
          </div></div>
        </div>
        <div class="col-6 col-md-3">
          <div class="card sl-kpi-card"><div class="card-body py-2 px-3">
            <div class="small text-muted fw-semibold">Students Covered</div>
            <div class="fs-5 fw-bold text-primary">${recs.length}</div>
          </div></div>
        </div>
        <div class="col-6 col-md-3">
          <div class="card sl-kpi-card"><div class="card-body py-2 px-3">
            <div class="small text-muted fw-semibold">Average Attendance</div>
            <div class="fs-5 fw-bold text-success">${avgPct}%</div>
          </div></div>
        </div>
        <div class="col-6 col-md-3">
          <div class="card sl-kpi-card"><div class="card-body py-2 px-3">
            <div class="small text-muted fw-semibold">Below 75% Watchlist</div>
            <div class="fs-5 fw-bold ${lowCnt > 0 ? 'text-danger' : 'text-secondary'}">${lowCnt}</div>
          </div></div>
        </div>
      </div>

      <div class="card border-0 shadow-sm rounded-4 overflow-hidden">
        <div class="card-header bg-white d-flex justify-content-between align-items-center py-2">
          <span class="small fw-bold text-uppercase text-muted">Student Attendance Summary (${recs.length})</span>
          <button type="button" id="${exportBtnId}" class="btn btn-outline-success btn-sm fw-semibold" ${recs.length ? '' : 'disabled'}>
            <i class="bi bi-download me-1"></i>Export CSV
          </button>
        </div>
        <div class="table-responsive">
          <table class="table table-hover align-middle mb-0 small">
            <thead class="table-light">
              <tr>
                <th>Class</th>
                <th>Roll</th>
                <th>Student Name</th>
                <th class="text-center">Logged Days</th>
                <th class="text-center">Present</th>
                <th class="text-center">Half-Day</th>
                <th class="text-center">Absent</th>
                <th class="text-end">Attendance %</th>
              </tr>
            </thead>
            <tbody>
              ${recs.length === 0 ? `
                <tr><td colspan="8" class="text-center py-5 text-muted">No attendance history logged in this period yet.</td></tr>
              ` : recs.map((r) => {
                const pct = Number(r.attendance_pct || 0);
                const badgeCls = Number(r.total_days || 0) === 0
                  ? 'text-bg-light border text-muted'
                  : pct >= 85 ? 'text-bg-success' : pct >= 75 ? 'text-bg-warning' : 'text-bg-danger';
                return `
                  <tr>
                    <td><span class="badge text-bg-light border text-dark">${esc(r.class_section || state.activeGrade)}</span></td>
                    <td class="fw-bold font-monospace">${esc(r.roll_no)}</td>
                    <td class="fw-semibold">${esc(r.full_name)}</td>
                    <td class="text-center font-monospace">${r.total_days || 0}</td>
                    <td class="text-center text-success fw-bold">${r.present_days || 0}</td>
                    <td class="text-center text-warning fw-bold">${r.half_days || 0}</td>
                    <td class="text-center text-danger fw-bold">${r.absent_days || 0}</td>
                    <td class="text-end"><span class="badge ${badgeCls}">${Number(r.total_days || 0) > 0 ? `${pct}%` : 'No Logs'}</span></td>
                  </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  function viewAttendance() {
    const editable = canEditStaff();
    const canWaNotify = canSendParentAttendanceWa();
    const activeSub = editable ? (state.attSubTab || 'daily') : 'daily';

    return `
      <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <div>
          <h4 class="fw-bold mb-0">Class ${esc(state.activeGrade)} Student Attendance</h4>
          <div class="small text-muted">Daily attendance register, parent WhatsApp alerts, monthly &amp; custom date-range reports</div>
        </div>
        ${editable ? `
          <ul class="nav nav-pills bg-white p-1 rounded-3 border">
            <li class="nav-item">
              <button type="button" class="nav-link py-1 px-3 small fw-bold btn-att-subtab ${activeSub === 'daily' ? 'active' : ''}" data-subtab="daily">
                <i class="bi bi-person-check me-1"></i>Daily Register
              </button>
            </li>
            <li class="nav-item">
              <button type="button" class="nav-link py-1 px-3 small fw-bold btn-att-subtab ${activeSub === 'monthly' ? 'active' : ''}" data-subtab="monthly">
                <i class="bi bi-calendar-month me-1"></i>Monthly Report
              </button>
            </li>
            <li class="nav-item">
              <button type="button" class="nav-link py-1 px-3 small fw-bold btn-att-subtab ${activeSub === 'custom' ? 'active' : ''}" data-subtab="custom">
                <i class="bi bi-calendar-range me-1"></i>Custom Date Range
              </button>
            </li>
          </ul>` : ''}
      </div>

      ${activeSub === 'daily' ? `
        ${editable ? `
          <div class="d-flex flex-wrap justify-content-end gap-2 mb-3">
            <button type="button" id="btn-open-bulk-attendance" class="btn btn-outline-success btn-sm fw-semibold">
              <i class="bi bi-file-earmark-arrow-up me-1"></i>Import History CSV
            </button>
            <button type="button" id="btn-mark-all-present" class="btn btn-success btn-sm fw-semibold">
              <i class="bi bi-check2-all me-1"></i>Mark All Present
            </button>
            <button type="button" id="btn-att-add-student" class="btn btn-primary btn-sm fw-semibold">
              <i class="bi bi-person-plus me-1"></i>Add Student
            </button>
          </div>` : ''}

        <div class="card border-0 shadow-sm rounded-4 overflow-hidden">
          <div class="table-responsive">
            <table class="table table-hover align-middle mb-0">
              <thead class="table-light">
                <tr>
                  <th>Roll</th>
                  <th>Student Name</th>
                  <th>Status</th>
                  ${editable ? '<th class="text-end">Parent WhatsApp &amp; Actions</th>' : ''}
                </tr>
              </thead>
              <tbody>
                ${state.students.length === 0 ? `
                  <tr><td colspan="${editable ? 4 : 3}" class="text-center py-5 text-muted">No students in Class ${esc(state.activeGrade)} yet.</td></tr>
                ` : state.students.map((s) => {
                  const st = String(s.status || 'PRESENT').toUpperCase();
                  const isAlertStatus = st === 'HALF-DAY' || st === 'ABSENT';
                  const recs = s.alert_contacts?.recipients || [];
                  const consentWa = s.dpdp_consent?.whatsapp !== false;
                  return `
                    <tr>
                      <td class="fw-bold font-monospace">${esc(s.roll_no)}</td>
                      <td>
                        <div class="fw-semibold">${esc(s.full_name)}</div>
                        <div class="d-flex flex-wrap gap-1 mt-1">
                          ${s.commute_mode ? `<span class="badge text-bg-light border text-secondary">${esc(s.commute_mode)}</span>` : ''}
                          ${canWaNotify && recs.length ? `<span class="badge text-bg-light border text-muted font-monospace"><i class="bi bi-telephone me-1"></i>${esc(recs[0].phone)}</span>` : ''}
                        </div>
                      </td>
                      <td>
                        <div class="btn-group btn-group-sm" role="group">
                          ${['PRESENT', 'HALF-DAY', 'ABSENT'].map((opt) => {
                            const active = st === opt;
                            const color = opt === 'PRESENT' ? 'success' : opt === 'HALF-DAY' ? 'warning' : 'danger';
                            return `<button type="button" class="btn ${active ? `btn-${color}` : 'btn-outline-secondary'} btn-att-toggle"
                                      data-stu-id="${s.id}" data-status="${opt}" ${editable ? '' : 'disabled'}>${opt}</button>`;
                          }).join('')}
                        </div>
                      </td>
                      ${editable ? `
                        <td class="text-end">
                          <div class="d-inline-flex align-items-center gap-1">
                            ${canWaNotify && isAlertStatus ? `
                              <button type="button" class="btn ${recs.length && consentWa ? 'btn-success' : 'btn-outline-secondary'} btn-sm fw-semibold btn-att-wa-notify"
                                      data-stu-id="${s.id}" data-status="${st}"
                                      title="${!consentWa ? 'DPDP WhatsApp consent is OFF' : recs.length ? 'Send WhatsApp alert to Parent/Guardian' : 'No parent/guardian phone saved'}">
                                <i class="bi bi-whatsapp me-1"></i>Notify Parent
                              </button>` : ''}
                            <button type="button" class="btn btn-outline-danger btn-sm btn-del-stu" data-stu-id="${s.id}" data-stu-name="${esc(s.full_name)}">
                              <i class="bi bi-trash"></i>
                            </button>
                          </div>
                        </td>` : ''}
                    </tr>`;
                }).join('')}
              </tbody>
            </table>
          </div>
        </div>
      ` : activeSub === 'monthly' ? `
        <div class="card border-0 shadow-sm rounded-4 mb-3">
          <div class="card-body py-3">
            <div class="d-flex flex-wrap align-items-end gap-2">
              <div>
                <label class="form-label small fw-semibold mb-1">Select Month</label>
                <input type="month" id="att-rep-month" class="form-control form-control-sm" style="width: 170px;" value="${esc(state.attReportMonth || todayIso().slice(0, 7))}" />
              </div>
              <div>
                <label class="form-label small fw-semibold mb-1">Class Scope</label>
                <select id="att-rep-grade-scope" class="form-select form-select-sm" style="width: 175px;">
                  <option value="CURRENT" ${state.attReportGrade !== 'ALL' ? 'selected' : ''}>Class ${esc(state.activeGrade)} Only</option>
                  <option value="ALL" ${state.attReportGrade === 'ALL' ? 'selected' : ''}>All School Classes</option>
                </select>
              </div>
              <button type="button" id="btn-load-att-monthly" class="btn btn-primary btn-sm fw-semibold">
                <i class="bi bi-search me-1"></i>Generate Monthly Report
              </button>
            </div>
          </div>
        </div>
        ${renderStudentAttReportTable(state.attReportData, 'btn-export-att-monthly-csv')}
      ` : `
        <div class="card border-0 shadow-sm rounded-4 mb-3">
          <div class="card-body py-3">
            <div class="d-flex flex-wrap align-items-end gap-2">
              <div>
                <label class="form-label small fw-semibold mb-1">From Date</label>
                <input type="date" id="att-custom-start" class="form-control form-control-sm" style="width: 160px;" value="${esc(state.attCustomStart || '')}" />
              </div>
              <div>
                <label class="form-label small fw-semibold mb-1">To Date</label>
                <input type="date" id="att-custom-end" class="form-control form-control-sm" style="width: 160px;" value="${esc(state.attCustomEnd || '')}" />
              </div>
              <div>
                <label class="form-label small fw-semibold mb-1">Class Scope</label>
                <select id="att-custom-grade-scope" class="form-select form-select-sm" style="width: 175px;">
                  <option value="CURRENT" ${state.attCustomGrade !== 'ALL' ? 'selected' : ''}>Class ${esc(state.activeGrade)} Only</option>
                  <option value="ALL" ${state.attCustomGrade === 'ALL' ? 'selected' : ''}>All School Classes</option>
                </select>
              </div>
              <button type="button" id="btn-load-att-custom" class="btn btn-primary btn-sm fw-semibold">
                <i class="bi bi-calendar-check me-1"></i>Generate Custom Report
              </button>
            </div>
          </div>
        </div>
        ${renderStudentAttReportTable(state.attCustomReportData, 'btn-export-att-custom-csv')}
      `}
    `;
  }

  function viewReports() {
    const editable = canEditStaff();
    const rd = state.reportsData || { tests: [], active_test: null, subjects: [], reports: [], show_raw_marks: true };
    const tests = rd.tests || [];
    const subjects = rd.subjects || [];
    const reports = rd.reports || [];
    const showRaw = rd.show_raw_marks !== false;
    const activeTest = rd.active_test;
    const exportQs = new URLSearchParams({ grade: state.activeGrade });
    if (state.school?.id) exportQs.set('school_id', String(state.school.id));
    if (activeTest?.id) exportQs.set('test_id', String(activeTest.id));

    return `
      <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <div>
          <h4 class="fw-bold mb-0">Class ${esc(state.activeGrade)} Reports &amp; Marks</h4>
          <div class="small text-muted">
            ${showRaw ? 'Enter obtained & max marks per subject — grades compute live' : 'Grade-Only Privacy Mode enabled (raw marks hidden for stress-free viewing)'}
          </div>
        </div>
        <div class="d-flex flex-wrap align-items-center gap-2">
          <div class="input-group input-group-sm" style="width: auto;">
            <select id="report-test-select" class="form-select form-select-sm fw-bold" style="min-width: 170px;">
              ${tests.length ? tests.map((t) => `<option value="${t.id}" ${activeTest && t.id === activeTest.id ? 'selected' : ''}>${esc(t.name)}${t.test_date ? ` (${esc(t.test_date)})` : ''}</option>`).join('') : '<option value="">No Exams / Tests Yet</option>'}
            </select>
            ${editable && activeTest ? `
              <button type="button" id="btn-del-active-test" class="btn btn-outline-danger" data-test-id="${activeTest.id}" data-test-name="${esc(activeTest.name)}" title="Delete selected exam/test">
                <i class="bi bi-trash"></i>
              </button>` : ''}
          </div>
          ${editable ? `
            <button type="button" id="btn-open-marks-grid" class="btn btn-success btn-sm fw-semibold" ${activeTest && subjects.length && reports.length ? '' : 'disabled'}>
              <i class="bi bi-grid-3x3-gap-fill me-1"></i>Excel Marks Grid
            </button>
            <button type="button" id="btn-open-bulk-marks" class="btn btn-primary btn-sm fw-semibold" ${activeTest ? '' : 'disabled'}>
              <i class="bi bi-file-earmark-arrow-up me-1"></i>Import Marks CSV
            </button>
            <button type="button" class="btn btn-outline-primary btn-sm fw-semibold" data-bs-toggle="modal" data-bs-target="#addTestModal">
              <i class="bi bi-plus-lg me-1"></i>Test
            </button>
            <button type="button" class="btn btn-outline-secondary btn-sm fw-semibold" data-bs-toggle="modal" data-bs-target="#addSubjectModal">
              <i class="bi bi-book me-1"></i>Subject
            </button>
            ${canEditAdminOrMgmt() ? `
              <button type="button" id="btn-reports-export-udise" class="btn btn-light border btn-sm fw-semibold">
                <i class="bi bi-download me-1"></i>UDISE CSV
              </button>` : ''}` : ''}
        </div>
      </div>

      ${subjects.length ? `
        <div class="d-flex flex-wrap align-items-center gap-2 mb-3">
          <span class="small fw-bold text-muted">Subjects:</span>
          ${subjects.map((sub) => `
            <span class="badge rounded-pill text-bg-light border text-dark px-3 py-2 d-inline-flex align-items-center gap-2">
              <span>${esc(sub.name)} <span class="text-muted">(${sub.default_total_marks})</span></span>
              ${editable ? `<button type="button" class="btn-close btn-del-subject" style="font-size: 0.6rem;" data-sub-id="${sub.id}" data-sub-name="${esc(sub.name)}" aria-label="Delete subject"></button>` : ''}
            </span>`).join('')}
        </div>` : ''}

      <div class="card border-0 shadow-sm rounded-4 overflow-hidden">
        <div class="table-responsive">
          <table class="table table-hover align-middle mb-0">
            <thead class="table-light">
              <tr>
                <th>Roll</th>
                <th>Student</th>
                <th>Subject Grades ${showRaw ? '&amp; Marks' : ''}</th>
                ${showRaw ? '<th>Total / %</th>' : ''}
                <th>Overall</th>
                ${editable ? '<th class="text-end">Action</th>' : ''}
              </tr>
            </thead>
            <tbody>
              ${reports.length === 0 ? `
                <tr><td colspan="${editable ? (showRaw ? 6 : 5) : (showRaw ? 5 : 4)}" class="text-center py-5 text-muted">No students in Class ${esc(state.activeGrade)}.</td></tr>
              ` : reports.map((r) => `
                <tr>
                  <td class="fw-bold font-monospace">${esc(r.roll_no)}</td>
                  <td>
                    <div class="fw-semibold">${esc(r.full_name)}</div>
                    ${r.remark ? `<div class="small text-muted text-truncate" style="max-width: 200px;">${esc(r.remark)}</div>` : ''}
                  </td>
                  <td>
                    <div class="d-flex flex-wrap gap-1">
                      ${(r.subjects || []).map((sub) => `
                        <span class="badge text-bg-light border text-dark">
                          ${esc(sub.subject_name.slice(0, 6))}:
                          ${showRaw && sub.entered ? `<span class="font-monospace">${sub.obtained_marks}/${sub.total_marks}</span> ` : ''}
                          <strong class="${sub.grade === 'F' ? 'text-danger' : 'text-primary'}">${esc(sub.grade)}</strong>
                        </span>`).join('')}
                    </div>
                  </td>
                  ${showRaw ? `
                    <td class="small font-monospace">
                      ${r.entered_subjects > 0 ? `<div class="fw-bold">${r.overall_obtained}/${r.overall_total}</div><div class="text-muted">${r.overall_percentage}%</div>` : '<span class="text-muted">Pending</span>'}
                    </td>` : ''}
                  <td><span class="badge ${gradeBadgeClass(r.overall_grade)} px-2 py-1">${esc(r.overall_grade)}</span></td>
                  ${editable ? `
                    <td class="text-end">
                      <button type="button" class="btn btn-primary btn-sm fw-semibold btn-open-marks" data-stu-id="${r.student_id}" ${activeTest ? '' : 'disabled'}>
                        <i class="bi bi-pencil me-1"></i>Marks
                      </button>
                    </td>` : ''}
                </tr>`).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }


  function buildDonutSvg(segments, totalVal) {
    const r = 64;
    const cx = 85;
    const cy = 85;
    const circ = 2 * Math.PI * r;
    if (!totalVal) {
      return `<svg viewBox="0 0 170 170" width="170" height="170"><circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#e2e8f0" stroke-width="20"/></svg>`;
    }
    let offset = 0;
    const circles = segments.filter((s) => s.value > 0).map((s) => {
      const len = (s.value / totalVal) * circ;
      const out = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${s.color}" stroke-width="20" stroke-dasharray="${len.toFixed(2)} ${(circ - len).toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}" transform="rotate(-90 ${cx} ${cy})" />`;
      offset += len;
      return out;
    }).join('');
    return `<svg viewBox="0 0 170 170" width="170" height="170"><circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#f1f5f9" stroke-width="20"/>${circles}</svg>`;
  }

  function viewAnalytics() {
    const isStaff = canEditStaff();
    const students = state.students || [];
    const totalStu = students.length;
    const presentCnt = students.filter((s) => String(s.status || 'PRESENT').toUpperCase() === 'PRESENT').length;
    const halfCnt = students.filter((s) => String(s.status || '').toUpperCase() === 'HALF-DAY').length;
    const absentCnt = students.filter((s) => String(s.status || '').toUpperCase() === 'ABSENT').length;
    const attPct = totalStu ? Math.round(((presentCnt + 0.5 * halfCnt) / totalStu) * 1000) / 10 : 0;

    const rd = state.reportsData || { tests: [], active_test: null, subjects: [], reports: [], show_raw_marks: true };
    const tests = rd.tests || [];
    const activeTest = rd.active_test;
    const reports = rd.reports || [];
    const showRaw = rd.show_raw_marks !== false;

    // Grade Distribution (A+ to F + Pending)
    const gradeOrder = [
      { g: 'A+', color: '#10b981' },
      { g: 'A', color: '#22c55e' },
      { g: 'B+', color: '#3b82f6' },
      { g: 'B', color: '#6366f1' },
      { g: 'C+', color: '#f59e0b' },
      { g: 'C', color: '#f97316' },
      { g: 'F', color: '#ef4444' },
    ];
    const gradeCounts = {};
    gradeOrder.forEach((x) => { gradeCounts[x.g] = 0; });
    let gradedStudents = 0;
    let passedStudents = 0;
    let pctSum = 0;
    let pctCount = 0;

    reports.forEach((r) => {
      const og = r.overall_grade || 'N/A';
      if (og in gradeCounts) {
        gradeCounts[og] += 1;
        gradedStudents += 1;
        if (og !== 'F') passedStudents += 1;
      }
      if (showRaw && r.overall_percentage !== null && r.overall_percentage !== undefined) {
        pctSum += Number(r.overall_percentage);
        pctCount += 1;
      }
    });
    const maxGradeCount = Math.max(1, ...Object.values(gradeCounts));
    const classAvgPct = pctCount ? Math.round((pctSum / pctCount) * 10) / 10 : null;
    const passRate = gradedStudents ? Math.round((passedStudents / gradedStudents) * 1000) / 10 : 0;

    // Subject-wise averages (or grade-only pass rate if raw marks hidden)
    const subjectStats = (rd.subjects || []).map((sub) => {
      let sum = 0; let cnt = 0; let pass = 0;
      reports.forEach((r) => {
        const entry = (r.subjects || []).find((x) => Number(x.subject_id) === Number(sub.id));
        if (entry && entry.entered) {
          cnt += 1;
          if (entry.grade && entry.grade !== 'F') pass += 1;
          if (showRaw && entry.percentage !== null && entry.percentage !== undefined) {
            sum += Number(entry.percentage);
          }
        }
      });
      const avg = (showRaw && cnt) ? Math.round((sum / cnt) * 10) / 10 : null;
      const pRate = cnt ? Math.round((pass / cnt) * 1000) / 10 : 0;
      return { name: sub.name, count: cnt, avg, passRate: pRate, avgGrade: avg !== null ? computeGrade(avg) : (cnt ? `${pRate}% Pass` : 'N/A') };
    });

    const donutSvg = buildDonutSvg([
      { value: presentCnt, color: '#10b981' },
      { value: halfCnt, color: '#f59e0b' },
      { value: absentCnt, color: '#ef4444' },
    ], totalStu);

    const dropAlerts = state.dropoffAlerts?.alerts || [];
    const attRecs = state.attReportData?.records || [];

    return `
      <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <div>
          <h4 class="fw-bold mb-0">Graphical Analysis — Class ${esc(state.activeGrade)}</h4>
          <div class="small text-muted">Offline SVG attendance &amp; exam grade analytics${showRaw ? '' : ' (Grade-Only Privacy active)'}</div>
        </div>
        <div class="d-flex flex-wrap align-items-center gap-2 no-print">
          <select id="analytics-test-select" class="form-select form-select-sm fw-bold" style="width: auto; min-width: 170px;">
            ${tests.length ? tests.map((t) => `<option value="${t.id}" ${activeTest && t.id === activeTest.id ? 'selected' : ''}>${esc(t.name)}</option>`).join('') : '<option value="">No Tests</option>'}
          </select>
          ${canManageClasses() ? `
            <button type="button" id="btn-analytics-class-mgr" class="btn btn-outline-secondary btn-sm fw-semibold">
              <i class="bi bi-collection me-1"></i>Classes (${state.classes.length})
            </button>` : ''}
          <button type="button" id="btn-print-analytics" class="btn btn-outline-primary btn-sm fw-semibold">
            <i class="bi bi-printer me-1"></i>Print Charts
          </button>
        </div>
      </div>

      <!-- KPI Strip -->
      <div class="row g-3 mb-4">
        <div class="col-6 col-md-3">
          <div class="card sl-kpi-card"><div class="card-body py-3">
            <div class="small text-muted fw-semibold">Today’s Attendance</div>
            <div class="fs-4 fw-bold text-success">${attPct}%</div>
            <div class="small text-muted">${presentCnt} Present • ${halfCnt} Half • ${absentCnt} Absent</div>
          </div></div>
        </div>
        <div class="col-6 col-md-3">
          <div class="card sl-kpi-card"><div class="card-body py-3">
            <div class="small text-muted fw-semibold">Exam Pass Rate</div>
            <div class="fs-4 fw-bold text-primary">${passRate}%</div>
            <div class="small text-muted">${passedStudents}/${gradedStudents} graded passed</div>
          </div></div>
        </div>
        <div class="col-6 col-md-3">
          <div class="card sl-kpi-card"><div class="card-body py-3">
            <div class="small text-muted fw-semibold">${showRaw ? 'Class Average' : 'Top Standing'}</div>
            <div class="fs-4 fw-bold text-info">${showRaw ? (classAvgPct !== null ? `${classAvgPct}%` : '—') : `${(gradeCounts['A+'] || 0) + (gradeCounts['A'] || 0)} A+/A`}</div>
            <div class="small text-muted">${showRaw && classAvgPct !== null ? `Average Grade: ${computeGrade(classAvgPct)}` : esc(activeTest?.name || 'Active Exam')}</div>
          </div></div>
        </div>
        <div class="col-6 col-md-3">
          <div class="card sl-kpi-card"><div class="card-body py-3">
            <div class="small text-muted fw-semibold">Support Check-Ins</div>
            <div class="fs-4 fw-bold ${dropAlerts.length ? 'text-warning' : 'text-success'}">${dropAlerts.length}</div>
            <div class="small text-muted">Attendance drop-off alerts</div>
          </div></div>
        </div>
      </div>

      <!-- Charts Row 1: Attendance Donut + Grade Distribution Bars -->
      <div class="row g-4 mb-4">
        <div class="col-lg-5">
          <div class="card border-0 shadow-sm rounded-4 h-100">
            <div class="card-header bg-white py-3 fw-bold small text-uppercase text-muted">
              <i class="bi bi-pie-chart-fill text-success me-1"></i>Today’s Attendance Distribution
            </div>
            <div class="card-body d-flex flex-column justify-content-center align-items-center">
              <div class="sl-donut-wrap mb-3">
                ${donutSvg}
                <div class="sl-donut-center">
                  <div class="fs-3 fw-bold text-dark lh-1">${attPct}%</div>
                  <div class="small text-muted mt-1">${totalStu} Students</div>
                </div>
              </div>
              <div class="d-flex flex-wrap justify-content-center gap-3 small fw-semibold">
                <span><span class="sl-dot me-1" style="background:#10b981;"></span>Present (${presentCnt})</span>
                <span><span class="sl-dot me-1" style="background:#f59e0b;"></span>Half-Day (${halfCnt})</span>
                <span><span class="sl-dot me-1" style="background:#ef4444;"></span>Absent (${absentCnt})</span>
              </div>
            </div>
          </div>
        </div>

        <div class="col-lg-7">
          <div class="card border-0 shadow-sm rounded-4 h-100">
            <div class="card-header bg-white py-3 d-flex justify-content-between align-items-center">
              <span class="fw-bold small text-uppercase text-muted"><i class="bi bi-bar-chart-fill text-primary me-1"></i>Grade Distribution (${esc(activeTest?.name || 'Exam')})</span>
              <span class="badge text-bg-light border text-secondary">${gradedStudents}/${totalStu} Graded</span>
            </div>
            <div class="card-body d-flex flex-column justify-content-end">
              <div class="d-flex align-items-end justify-content-between gap-2 pt-2">
                ${gradeOrder.map((item) => {
                  const cnt = gradeCounts[item.g] || 0;
                  const hPct = gradedStudents ? Math.round((cnt / maxGradeCount) * 100) : 0;
                  return `
                    <div class="sl-bar-col">
                      <div class="small fw-bold text-dark mb-1">${cnt}</div>
                      <div class="sl-bar-track">
                        <div class="sl-bar-fill" style="height: ${hPct}%; background: ${item.color};"></div>
                      </div>
                      <div class="small fw-bold mt-2">${item.g}</div>
                    </div>`;
                }).join('')}
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- Charts Row 2: Subject Performance + Supportive Drop-Off Check-Ins -->
      <div class="row g-4 mb-4">
        <div class="col-lg-7">
          <div class="card border-0 shadow-sm rounded-4 h-100">
            <div class="card-header bg-white py-3 fw-bold small text-uppercase text-muted">
              <i class="bi bi-graph-up-arrow text-info me-1"></i>Subject-Wise ${showRaw ? 'Average Percentage' : 'Pass Standing'}
            </div>
            <div class="card-body">
              ${subjectStats.length === 0 ? `
                <div class="text-center py-4 text-muted small">No subjects configured for Class ${esc(state.activeGrade)}.</div>
              ` : `<div class="d-flex flex-column gap-3">
                ${subjectStats.map((s) => {
                  const val = showRaw ? (s.avg ?? 0) : s.passRate;
                  const barCls = val >= 80 ? 'bg-success' : val >= 60 ? 'bg-primary' : val >= 40 ? 'bg-warning' : 'bg-danger';
                  return `
                    <div>
                      <div class="d-flex justify-content-between small mb-1">
                        <span class="fw-semibold text-dark">${esc(s.name)} <span class="text-muted">(${s.count} entered)</span></span>
                        <span class="fw-bold">
                          ${showRaw ? (s.avg !== null ? `${s.avg}% (${s.avgGrade})` : 'Pending') : `${s.passRate}% Pass`}
                        </span>
                      </div>
                      <div class="progress" style="height: 10px;">
                        <div class="progress-bar ${barCls}" style="width: ${s.count ? val : 0}%;"></div>
                      </div>
                    </div>`;
                }).join('')}
              </div>`}
            </div>
          </div>
        </div>

        <div class="col-lg-5">
          <div class="card border-0 shadow-sm rounded-4 h-100">
            <div class="card-header bg-white py-3 d-flex justify-content-between align-items-center">
              <span class="fw-bold small text-uppercase text-muted"><i class="bi bi-heart-pulse text-warning me-1"></i>Supportive Attendance Alerts</span>
              <span class="badge ${dropAlerts.length ? 'text-bg-warning' : 'text-bg-success'}">${dropAlerts.length} Flagged</span>
            </div>
            <div class="card-body">
              ${dropAlerts.length === 0 ? `
                <div class="text-center py-4 text-muted small">
                  <i class="bi bi-check-circle-fill text-success fs-3 d-block mb-1"></i>
                  All students in Class ${esc(state.activeGrade)} have steady attendance (no 3+ consecutive absences or &lt;75% flags).
                </div>
              ` : `<div class="d-flex flex-column gap-2" style="max-height: 290px; overflow-y: auto;">
                ${dropAlerts.map((al) => {
                  const rec = al.alert_contacts?.recipients?.[0] || null;
                  const msg = `Namaste! Checking in warmly from ${state.school?.short_name || 'School'} regarding ${al.full_name} (Class ${al.grade}). We noticed ${al.reasons.join(', ')} and hope everything is well at home.`;
                  const waHref = (isStaff && al.whatsapp_consent && rec?.wa_phone)
                    ? `https://wa.me/${rec.wa_phone}?text=${encodeURIComponent(msg)}`
                    : '';
                  return `
                    <div class="p-2 rounded-3 border bg-warning-subtle">
                      <div class="d-flex justify-content-between align-items-start gap-2">
                        <div>
                          <div class="fw-bold small text-dark">#${esc(al.roll_no)} ${esc(al.full_name)}</div>
                          <div class="small text-muted">${esc(al.reasons.join(' • '))}</div>
                        </div>
                        ${waHref ? `<a href="${waHref}" target="_blank" rel="noopener noreferrer" class="btn btn-success btn-sm py-0 px-2"><i class="bi bi-whatsapp"></i></a>` : ''}
                      </div>
                    </div>`;
                }).join('')}
              </div>`}
            </div>
          </div>
        </div>
      </div>

      ${isStaff ? `
        <!-- Monthly Student Attendance Report Table -->
        <div class="card border-0 shadow-sm rounded-4 overflow-hidden">
          <div class="card-header bg-white py-3 d-flex flex-wrap justify-content-between align-items-center gap-2">
            <div>
              <span class="fw-bold small text-uppercase text-muted"><i class="bi bi-calendar-check text-primary me-1"></i>Monthly Student Attendance Register</span>
              <span class="small text-muted ms-2">${esc(state.attReportData?.start_date || '')} to ${esc(state.attReportData?.end_date || '')}</span>
            </div>
            <div class="d-flex align-items-center gap-2 no-print">
              <input type="month" id="analytics-att-month" class="form-control form-control-sm" style="width: 165px;" value="${esc(state.analyticsMonth || todayIso().slice(0, 7))}" />
            </div>
          </div>
          <div class="table-responsive">
            <table class="table table-sm table-hover align-middle mb-0 small">
              <thead class="table-light">
                <tr>
                  <th>Roll</th>
                  <th>Student</th>
                  <th class="text-center">Present</th>
                  <th class="text-center">Half-Day</th>
                  <th class="text-center">Absent</th>
                  <th style="width: 180px;">Monthly Rate</th>
                </tr>
              </thead>
              <tbody>
                ${attRecs.length === 0 ? `
                  <tr><td colspan="6" class="text-center py-4 text-muted">No attendance records logged for this month yet.</td></tr>
                ` : attRecs.map((r) => {
                  const pct = Number(r.attendance_pct || 0);
                  const barCls = pct >= 85 ? 'bg-success' : pct >= 75 ? 'bg-primary' : 'bg-danger';
                  return `
                    <tr>
                      <td class="font-monospace fw-bold">${esc(r.roll_no)}</td>
                      <td class="fw-semibold">${esc(r.full_name)}</td>
                      <td class="text-center text-success fw-bold">${r.present_days}</td>
                      <td class="text-center text-warning fw-bold">${r.half_days}</td>
                      <td class="text-center text-danger fw-bold">${r.absent_days}</td>
                      <td>
                        <div class="d-flex align-items-center gap-2">
                          <div class="progress flex-grow-1" style="height: 8px;">
                            <div class="progress-bar ${barCls}" style="width: ${pct}%;"></div>
                          </div>
                          <span class="fw-bold font-monospace" style="width: 46px;">${pct}%</span>
                        </div>
                      </td>
                    </tr>`;
                }).join('')}
              </tbody>
            </table>
          </div>
        </div>` : ''}
    `;
  }

  function viewFees() {
    const mgmt = canManageFees();
    const sc = state.school || {};
    const totals = state.students.reduce((acc, s) => {
      const f = normalizeStudentFee(s);
      acc.billed += f.totalFee;
      acc.collected += f.paidAmount;
      acc.balance += f.balanceDue;
      if (f.status === 'PAID' || f.status === 'RTE_WAIVER') acc.paidCnt += 1;
      else if (f.status === 'PARTIAL') acc.partialCnt += 1;
      else acc.pendingCnt += 1;
      return acc;
    }, { billed: 0, collected: 0, balance: 0, paidCnt: 0, partialCnt: 0, pendingCnt: 0 });

    const feeBadge = (st) => ({
      PAID: 'text-bg-success',
      RTE_WAIVER: 'text-bg-info',
      PARTIAL: 'text-bg-warning',
      PENDING: 'text-bg-danger',
    }[st] || 'text-bg-secondary');

    return `
      <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <div>
          <h4 class="fw-bold mb-0">Class ${esc(state.activeGrade)} Fees &amp; Offline UPI QR</h4>
          <div class="small text-muted">0% MDR direct-to-school UPI payments with partial balance tracking</div>
        </div>
        ${mgmt ? `
          <div class="d-flex flex-wrap gap-2">
            <button type="button" id="btn-open-school-upi" class="btn btn-outline-success btn-sm fw-semibold">
              <i class="bi bi-qr-code me-1"></i>School UPI: <span class="font-monospace">${esc(sc.upi_id || 'Set UPI ID')}</span>
            </button>
            <button type="button" id="btn-open-fee-structure" class="btn btn-success btn-sm fw-semibold">
              <i class="bi bi-list-check me-1"></i>Fee Structure (${state.allFeeStructure.length})
            </button>
          </div>` : `
          <span class="badge text-bg-light border text-dark px-3 py-2 font-monospace">
            UPI: ${esc(sc.upi_id || 'Not configured')}
          </span>`}
      </div>

      <div class="row g-3 mb-4">
        <div class="col-6 col-md-3">
          <div class="card sl-kpi-card"><div class="card-body py-3">
            <div class="small text-muted fw-semibold">Total Billed</div>
            <div class="fs-4 fw-bold text-dark">${formatINR(totals.billed)}</div>
          </div></div>
        </div>
        <div class="col-6 col-md-3">
          <div class="card sl-kpi-card"><div class="card-body py-3">
            <div class="small text-muted fw-semibold">Collected</div>
            <div class="fs-4 fw-bold text-success">${formatINR(totals.collected)}</div>
          </div></div>
        </div>
        <div class="col-6 col-md-3">
          <div class="card sl-kpi-card"><div class="card-body py-3">
            <div class="small text-muted fw-semibold">Pending Balance</div>
            <div class="fs-4 fw-bold text-danger">${formatINR(totals.balance)}</div>
          </div></div>
        </div>
        <div class="col-6 col-md-3">
          <div class="card sl-kpi-card"><div class="card-body py-3">
            <div class="small text-muted fw-semibold">Status Split</div>
            <div class="small fw-bold mt-1">
              <span class="text-success">${totals.paidCnt} Paid</span> •
              <span class="text-warning">${totals.partialCnt} Partial</span> •
              <span class="text-danger">${totals.pendingCnt} Due</span>
            </div>
          </div></div>
        </div>
      </div>

      <div class="card border-0 shadow-sm rounded-4 overflow-hidden">
        <div class="table-responsive">
          <table class="table table-hover align-middle mb-0">
            <thead class="table-light">
              <tr>
                <th>Roll</th>
                <th>Student</th>
                <th class="text-end">Total Fee</th>
                <th class="text-end">Paid</th>
                <th class="text-end">Balance</th>
                <th>Status</th>
                <th class="text-end">Action</th>
              </tr>
            </thead>
            <tbody>
              ${state.students.length === 0 ? `
                <tr><td colspan="7" class="text-center py-5 text-muted">No students in Class ${esc(state.activeGrade)}.</td></tr>
              ` : state.students.map((s) => {
                const f = normalizeStudentFee(s);
                return `
                  <tr>
                    <td class="fw-bold font-monospace">${esc(s.roll_no)}</td>
                    <td>
                      <div class="fw-semibold">${esc(s.full_name)}</div>
                      <div class="small text-muted">${f.items.length} fee head(s)</div>
                    </td>
                    <td class="text-end fw-semibold">${formatINR(f.totalFee)}</td>
                    <td class="text-end text-success fw-semibold">${formatINR(f.paidAmount)}</td>
                    <td class="text-end ${f.balanceDue > 0 ? 'text-danger fw-bold' : 'text-muted'}">${formatINR(f.balanceDue)}</td>
                    <td><span class="badge ${feeBadge(f.status)}">${esc(f.status.replace('_', ' '))}</span></td>
                    <td class="text-end">
                      <button type="button" class="btn btn-sm ${mgmt ? 'btn-success' : 'btn-outline-success'} fw-semibold btn-open-stu-fee" data-stu-id="${s.id}">
                        <i class="bi bi-qr-code-scan me-1"></i>${mgmt ? 'Collect / QR' : 'View QR Slip'}
                      </button>
                    </td>
                  </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }


  function certTypeLabel(t) {
    return {
      BONAFIDE: 'Bonafide Certificate',
      STUDY: 'Study Certificate',
      TC: 'Transfer Certificate (TC)',
      FEE_CLEARANCE: 'Fee Clearance Letter',
    }[String(t || '').toUpperCase()] || String(t || 'Certificate');
  }

  function viewCertificates() {
    const mgmt = canManageFees();
    return `
      <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <div>
          <h4 class="fw-bold mb-0">Official QR Certificates — Class ${esc(state.activeGrade)}</h4>
          <div class="small text-muted">1-click Bonafide, Study, TC &amp; Fee Clearance certificates with offline QR verification</div>
        </div>
        <div class="d-flex flex-wrap gap-2">
          <button type="button" id="btn-open-verify-cert" class="btn btn-outline-success btn-sm fw-semibold">
            <i class="bi bi-shield-check me-1"></i>Verify Serial
          </button>
          ${mgmt ? `
            <button type="button" id="btn-open-issue-cert" class="btn btn-primary btn-sm fw-semibold">
              <i class="bi bi-patch-check me-1"></i>Issue Certificate
            </button>` : ''}
        </div>
      </div>

      <div class="card border-0 shadow-sm rounded-4 overflow-hidden">
        <div class="table-responsive">
          <table class="table table-hover align-middle mb-0">
            <thead class="table-light">
              <tr>
                <th>Serial No</th>
                <th>Type</th>
                <th>Student</th>
                <th>Issued Date</th>
                <th>Status</th>
                <th class="text-end">Actions</th>
              </tr>
            </thead>
            <tbody>
              ${state.certificates.length === 0 ? `
                <tr><td colspan="6" class="text-center py-5 text-muted">No certificates issued for Class ${esc(state.activeGrade)} yet.</td></tr>
              ` : state.certificates.map((c) => `
                <tr>
                  <td class="font-monospace fw-bold text-primary small">${esc(c.serial_no)}</td>
                  <td><span class="badge text-bg-light border text-dark">${esc(certTypeLabel(c.cert_type))}</span></td>
                  <td>
                    <div class="fw-semibold">${esc(c.student_name)}</div>
                    <div class="small text-muted">Roll #${esc(c.roll_no)} • Class ${esc(c.grade)}</div>
                  </td>
                  <td class="small font-monospace">${esc(c.issued_date)}</td>
                  <td><span class="badge ${c.status === 'VALID' ? 'text-bg-success' : 'text-bg-secondary'}">${esc(c.status)}</span></td>
                  <td class="text-end">
                    <div class="btn-group btn-group-sm">
                      <button type="button" class="btn btn-outline-primary btn-preview-cert" data-cert-id="${c.id}">
                        <i class="bi bi-qr-code me-1"></i>Preview / Print
                      </button>
                      ${mgmt ? `
                        <button type="button" class="btn btn-outline-danger btn-del-cert" data-cert-id="${c.id}" data-serial="${esc(c.serial_no)}">
                          <i class="bi bi-trash"></i>
                        </button>` : ''}
                    </div>
                  </td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  function viewPtm() {
    const editable = canEditStaff();
    const stuById = {};
    state.students.forEach((s) => { stuById[s.id] = s; });
    const statusBadge = (st) => ({
      SCHEDULED: 'text-bg-secondary',
      SENT: 'text-bg-info',
      CONFIRMED: 'text-bg-primary',
      COMPLETED: 'text-bg-success',
    }[st] || 'text-bg-light');

    return `
      <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <div>
          <h4 class="fw-bold mb-0">PTM Slot Scheduler — Class ${esc(state.activeGrade)}</h4>
          <div class="small text-muted">Sequential parent-teacher meeting slots with 1-tap WhatsApp invitations</div>
        </div>
        ${editable ? `
          <div class="d-flex flex-wrap gap-2">
            <button type="button" id="btn-open-generate-ptm" class="btn btn-primary btn-sm fw-semibold">
              <i class="bi bi-magic me-1"></i>Generate Slots
            </button>
            ${state.ptmSlots.length ? `
              <button type="button" id="btn-clear-ptm" class="btn btn-outline-danger btn-sm fw-semibold">
                <i class="bi bi-trash me-1"></i>Clear Slots
              </button>` : ''}
          </div>` : ''}
      </div>

      ${state.ptmSlots.length === 0 ? `
        <div class="alert alert-light border text-center py-5 text-muted">
          No PTM slots scheduled for Class ${esc(state.activeGrade)} yet.${editable ? ' Click <strong>Generate Slots</strong> to assign 10-minute slots automatically.' : ''}
        </div>
      ` : `<div class="card border-0 shadow-sm rounded-4 overflow-hidden">
        <div class="table-responsive">
          <table class="table table-hover align-middle mb-0">
            <thead class="table-light">
              <tr>
                <th>Date &amp; Time</th>
                <th>Student</th>
                <th>Room</th>
                <th>Status</th>
                ${editable ? '<th class="text-end">Actions</th>' : ''}
              </tr>
            </thead>
            <tbody>
              ${state.ptmSlots.map((sl) => {
                const stu = stuById[sl.student_id];
                const rec = stu?.alert_contacts?.recipients?.[0] || null;
                return `
                  <tr>
                    <td>
                      <div class="fw-bold font-monospace">${esc(sl.start_time)} – ${esc(sl.end_time)}</div>
                      <div class="small text-muted">${esc(sl.ptm_date)}</div>
                    </td>
                    <td>
                      <div class="fw-semibold">${esc(sl.full_name)}</div>
                      <div class="small text-muted">Roll #${esc(sl.roll_no)}${rec ? ` • ${esc(rec.label)}` : ''}</div>
                    </td>
                    <td class="small fw-semibold">${esc(sl.room || 'Classroom')}</td>
                    <td><span class="badge ${statusBadge(sl.status)}">${esc(sl.status)}</span></td>
                    ${editable ? `
                      <td class="text-end">
                        <div class="btn-group btn-group-sm">
                          <button type="button" class="btn btn-outline-success btn-wa-ptm" data-slot-id="${sl.id}" title="Invite parent via WhatsApp">
                            <i class="bi bi-whatsapp me-1"></i>Invite
                          </button>
                          <button type="button" class="btn btn-outline-primary btn-edit-ptm" data-slot-id="${sl.id}">
                            <i class="bi bi-pencil"></i>
                          </button>
                        </div>
                      </td>` : ''}
                  </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>`}
    `;
  }

  function viewCalendar() {
    const mgmt = canManageFees();
    const cal = state.calendarData || { events: [], due_reminders: [], reminder_logs: [] };
    const grp = state.waGroups?.active_group || null;
    const allEvents = cal.events || [];
    const filter = state.calendarTypeFilter || 'ALL';
    const events = filter === 'ALL' ? allEvents : allEvents.filter((e) => String(e.event_type || '').toUpperCase() === filter);

    const typeBadge = (t) => ({
      EXAM: 'text-bg-danger',
      EVENT: 'text-bg-primary',
      HOLIDAY: 'text-bg-success',
      PTM: 'text-bg-warning',
      ASSIGNMENT: 'text-bg-info',
      SPORTS: 'text-bg-dark',
    }[t] || 'text-bg-secondary');

    return `
      <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <div>
          <h4 class="fw-bold mb-0">Academic Calendar &amp; Class WhatsApp Group</h4>
          <div class="small text-muted">Exams, events, holidays, and 1-tap WhatsApp group reminders for Class ${esc(state.activeGrade)}</div>
        </div>
        ${mgmt ? `
          <button type="button" id="btn-open-add-cal-event" class="btn btn-success btn-sm fw-semibold">
            <i class="bi bi-calendar-plus me-1"></i>Add Event / Exam
          </button>` : ''}
      </div>

      ${mgmt && grp ? `
        <div class="card border-0 shadow-sm rounded-4 mb-4">
          <div class="card-body">
            <div class="d-flex flex-wrap justify-content-between align-items-start gap-3">
              <div>
                <div class="d-flex align-items-center gap-2 mb-1">
                  <span class="badge text-bg-success"><i class="bi bi-whatsapp me-1"></i>Auto-Synced WhatsApp Group</span>
                  <span class="small text-muted">Last synced: ${esc(grp.last_synced_at || 'Just now')}</span>
                </div>
                <h5 class="fw-bold mb-1">${esc(grp.group_name)}</h5>
                <div class="small text-muted">
                  <strong>${grp.teacher_count || 0}</strong> Teachers •
                  <strong>${grp.student_count || 0}</strong> Students •
                  <strong class="text-success">${grp.wa_reachable_count || 0}</strong> Reachable WhatsApp Numbers
                </div>
                ${grp.invite_link ? `<div class="small mt-1"><a href="${esc(grp.invite_link)}" target="_blank" rel="noopener noreferrer" class="text-success fw-semibold text-decoration-none"><i class="bi bi-link-45deg me-1"></i>Open Group Invite Link ↗</a></div>` : ''}
              </div>
              <div class="d-flex flex-wrap gap-2">
                <button type="button" id="btn-sync-wa-group" data-group-id="${grp.id}" class="btn btn-outline-success btn-sm fw-semibold">
                  <i class="bi bi-arrow-repeat me-1"></i>Sync Roster
                </button>
                <a href="${API_BASE}/whatsapp-groups/${grp.id}/contacts.vcf" class="btn btn-outline-primary btn-sm fw-semibold">
                  <i class="bi bi-person-lines-fill me-1"></i>Download .VCF
                </a>
                <button type="button" id="btn-config-wa-group" class="btn btn-light border btn-sm fw-semibold">
                  <i class="bi bi-gear me-1"></i>Configure
                </button>
                <button type="button" id="btn-toggle-wa-members" class="btn btn-light border btn-sm fw-semibold">
                  <i class="bi bi-people me-1"></i>${state.showWaMembers ? 'Hide' : 'View'} Roster (${(grp.members || []).length})
                </button>
              </div>
            </div>

            ${state.showWaMembers ? `
              <div class="mt-3 pt-3 border-top">
                <div class="table-responsive" style="max-height: 240px;">
                  <table class="table table-sm align-middle mb-0 small">
                    <thead class="table-light">
                      <tr><th>Role</th><th>Member</th><th>Details</th><th>WhatsApp</th></tr>
                    </thead>
                    <tbody>
                      ${(grp.members || []).map((m) => `
                        <tr>
                          <td><span class="badge ${m.member_type === 'TEACHER' ? 'text-bg-primary' : 'text-bg-success-subtle text-success-emphasis'}">${esc(m.member_type)}</span></td>
                          <td class="fw-semibold">${esc(m.name)}</td>
                          <td class="text-muted">${esc(m.subtitle || '')}</td>
                          <td class="font-monospace">${m.wa_phone ? `+${esc(m.wa_phone)}` : '<span class="text-muted">No WA / No Consent</span>'}</td>
                        </tr>`).join('')}
                    </tbody>
                  </table>
                </div>
              </div>` : ''}
          </div>
        </div>` : ''}

      ${mgmt && (cal.due_reminders || []).length > 0 ? `
        <div class="alert alert-warning d-flex flex-wrap justify-content-between align-items-center gap-2 rounded-4 border-warning-subtle">
          <div class="small fw-semibold">
            <i class="bi bi-bell-fill me-1"></i>${cal.due_reminders.length} upcoming event reminder(s) are due to send to the WhatsApp group.
          </div>
          <button type="button" id="btn-run-due-reminders" class="btn btn-warning btn-sm fw-bold">
            Run Due Reminders Now
          </button>
        </div>` : ''}

      <!-- Event Type Filter Pills -->
      <div class="d-flex flex-wrap gap-1 mb-3">
        ${['ALL', 'EXAM', 'EVENT', 'HOLIDAY', 'PTM', 'ASSIGNMENT', 'SPORTS', 'OTHER'].map((t) => `
          <button type="button" class="btn btn-sm ${filter === t ? 'btn-dark' : 'btn-light border'} btn-cal-filter fw-semibold" data-cal-type="${t}">
            ${t === 'ALL' ? `All (${allEvents.length})` : t}
          </button>`).join('')}
      </div>

      ${events.length === 0 ? `
        <div class="alert alert-light border text-center py-5 text-muted">No calendar events matching this filter.</div>
      ` : `<div class="row g-3 mb-4">
        ${events.map((ev) => `
          <div class="col-12 col-md-6">
            <div class="card border-0 shadow-sm rounded-4 h-100">
              <div class="card-body d-flex flex-column justify-content-between">
                <div>
                  <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
                    <div class="d-flex flex-wrap align-items-center gap-1">
                      <span class="badge ${typeBadge(ev.event_type)}">${esc(ev.event_type)}</span>
                      <span class="badge text-bg-light border text-dark">${ev.grade === 'ALL' ? 'All Classes' : `Class ${esc(ev.grade)}`}</span>
                      ${ev.is_reminder_due ? '<span class="badge text-bg-warning">Reminder Due</span>' : ''}
                    </div>
                    <span class="small font-monospace fw-bold text-primary">${esc(ev.event_date)}</span>
                  </div>
                  <h6 class="fw-bold mb-1">${esc(ev.title)}</h6>
                  <div class="small text-muted mb-2">
                    ${ev.event_time ? `<i class="bi bi-clock me-1"></i>${esc(ev.event_time)}${ev.end_time ? `–${esc(ev.end_time)}` : ''} ` : ''}
                    ${ev.venue ? `<i class="bi bi-geo-alt ms-2 me-1"></i>${esc(ev.venue)}` : ''}
                  </div>
                  ${ev.description ? `<p class="small text-muted mb-3">${esc(ev.description)}</p>` : ''}
                </div>

                <div class="pt-2 border-top d-flex flex-wrap justify-content-between align-items-center gap-2">
                  <small class="text-muted">
                    ${ev.reminder_count > 0 ? `<i class="bi bi-check2-circle text-success me-1"></i>Sent ${ev.reminder_count}× (${esc(ev.reminder_sent_at || '')})` : `Remind ${ev.remind_days_before}d before`}
                  </small>
                  ${mgmt ? `
                    <div class="btn-group btn-group-sm">
                      <button type="button" class="btn btn-outline-success btn-open-send-rem" data-event-id="${ev.id}">
                        <i class="bi bi-whatsapp me-1"></i>Remind
                      </button>
                      <button type="button" class="btn btn-outline-primary btn-edit-cal-event" data-event-id="${ev.id}">
                        <i class="bi bi-pencil"></i>
                      </button>
                      <button type="button" class="btn btn-outline-danger btn-del-cal-event" data-event-id="${ev.id}" data-title="${esc(ev.title)}">
                        <i class="bi bi-trash"></i>
                      </button>
                    </div>` : ''}
                </div>
              </div>
            </div>
          </div>`).join('')}
      </div>`}

      ${mgmt && (cal.reminder_logs || []).length > 0 ? `
        <div class="card border-0 shadow-sm rounded-4">
          <div class="card-header bg-white fw-bold small text-uppercase text-muted">Recent WhatsApp Reminder Dispatch Log</div>
          <div class="table-responsive">
            <table class="table table-sm align-middle mb-0 small">
              <thead class="table-light"><tr><th>Sent At</th><th>Event</th><th>Scope</th><th>Recipients</th><th>Status</th></tr></thead>
              <tbody>
                ${cal.reminder_logs.slice(0, 8).map((lg) => `
                  <tr>
                    <td class="font-monospace text-muted">${esc(lg.sent_at)}</td>
                    <td class="fw-semibold">${esc(lg.event_title || 'Event')}</td>
                    <td><span class="badge text-bg-light border text-dark">${esc(lg.grade)}</span></td>
                    <td>${lg.recipient_count}</td>
                    <td><span class="badge text-bg-success-subtle text-success-emphasis">${esc(lg.delivery_status)}</span></td>
                  </tr>`).join('')}
              </tbody>
            </table>
          </div>
        </div>` : ''}
    `;
  }


  const PARAKH_QUICK_CHIPS = [
    { tag: 'Shows Curiosity', domain: 'Cognitive' },
    { tag: 'Helps Classmates', domain: 'Socio-Emotional' },
    { tag: 'Neat & Regular Work', domain: 'Values & Teamwork' },
    { tag: 'Strong Oral Reading', domain: 'Language & Literacy' },
    { tag: 'Active in Sports / Art', domain: 'Physical & Art' },
    { tag: 'Needs Math Practice', domain: 'Numeracy' },
  ];

  function viewParakhHpc() {
    const editable = canEditStaff();
    const stu = state.students.find((s) => Number(s.id) === Number(state.hpcStudentId)) || state.students[0] || null;
    const pData = state.parakhData || {};
    const pv = pData.parakh_voices || stu?.parakh_voices || {
      stage: 'PREPARATORY',
      self_reflection: '',
      peer_feedback: '',
      parent_input: '',
      domains: { cognitive: 'Proficient', socio_emotional: 'Proficient', physical_art: 'Proficient' },
    };
    const doms = pv.domains || { cognitive: 'Proficient', socio_emotional: 'Proficient', physical_art: 'Proficient' };
    const logs = pData.micro_logs || [];
    const levels = pv.stage === 'MIDDLE'
      ? ['Stream', 'Mountain', 'Sky']
      : ['Beginning', 'Progressing', 'Proficient', 'Exemplary'];

    const voiceBadge = (v) => ({
      TEACHER: 'text-bg-primary',
      STUDENT: 'text-bg-success',
      PEER: 'text-bg-info',
      PARENT: 'text-bg-warning',
    }[String(v || '').toUpperCase()] || 'text-bg-secondary');

    return `
      <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <div>
          <h4 class="fw-bold mb-0">4-Voice PARAKH Holistic Progress Card</h4>
          <div class="small text-muted">NEP 2020 multi-voice reflections &amp; 10-second classroom micro-observations</div>
        </div>
        <div class="d-flex flex-wrap align-items-center gap-2">
          ${state.students.length > 1 ? `
            <select id="hpc-student-select" class="form-select form-select-sm fw-bold" style="width: auto; min-width: 200px;">
              ${state.students.map((s) => `<option value="${s.id}" ${stu && s.id === stu.id ? 'selected' : ''}>#${esc(s.roll_no)} — ${esc(s.full_name)}</option>`).join('')}
            </select>` : ''}
          ${stu ? `
            <button type="button" id="btn-print-hpc" class="btn btn-outline-primary btn-sm fw-semibold">
              <i class="bi bi-printer me-1"></i>Print A4 HPC
            </button>` : ''}
        </div>
      </div>

      ${!stu ? `
        <div class="alert alert-light border text-center py-5 text-muted">Add a student in Class ${esc(state.activeGrade)} to record 4-Voice PARAKH HPC entries.</div>
      ` : `
        <div class="row g-4">
          <!-- Left: 4-Voice Progress Card Form -->
          <div class="col-lg-7">
            <form id="form-parakh-voices" class="card border-0 shadow-sm rounded-4 h-100">
              <div class="card-header bg-white d-flex flex-wrap justify-content-between align-items-center gap-2 py-3">
                <div>
                  <h6 class="fw-bold mb-0">${esc(stu.full_name)} <span class="text-muted font-monospace">(Roll #${esc(stu.roll_no)})</span></h6>
                  <div class="small text-muted">Class ${esc(stu.grade)} • 4-Voice NEP 2020 Progress Card</div>
                </div>
                <select id="hpc-stage" class="form-select form-select-sm fw-semibold" style="width: auto;" ${editable ? '' : 'disabled'}>
                  ${['FOUNDATIONAL', 'PREPARATORY', 'MIDDLE', 'SECONDARY'].map((st) => `<option value="${st}" ${pv.stage === st ? 'selected' : ''}>${st} Stage</option>`).join('')}
                </select>
              </div>
              <div class="card-body">
                <div class="small text-uppercase fw-bold text-primary mb-2">Holistic Domain Competencies</div>
                <div class="row g-2 mb-3">
                  <div class="col-md-4">
                    <label class="form-label small fw-semibold mb-1">Cognitive</label>
                    <select id="hpc-dom-cog" class="form-select form-select-sm" ${editable ? '' : 'disabled'}>
                      ${levels.map((lv) => `<option value="${lv}" ${doms.cognitive === lv ? 'selected' : ''}>${lv}</option>`).join('')}
                    </select>
                  </div>
                  <div class="col-md-4">
                    <label class="form-label small fw-semibold mb-1">Socio-Emotional</label>
                    <select id="hpc-dom-soc" class="form-select form-select-sm" ${editable ? '' : 'disabled'}>
                      ${levels.map((lv) => `<option value="${lv}" ${doms.socio_emotional === lv ? 'selected' : ''}>${lv}</option>`).join('')}
                    </select>
                  </div>
                  <div class="col-md-4">
                    <label class="form-label small fw-semibold mb-1">Physical &amp; Art</label>
                    <select id="hpc-dom-phy" class="form-select form-select-sm" ${editable ? '' : 'disabled'}>
                      ${levels.map((lv) => `<option value="${lv}" ${doms.physical_art === lv ? 'selected' : ''}>${lv}</option>`).join('')}
                    </select>
                  </div>
                </div>

                <div class="mb-3">
                  <label class="form-label small fw-semibold mb-1"><span class="badge text-bg-success me-1">Voice 2</span>Student Self-Reflection</label>
                  <textarea id="hpc-self-ref" class="form-control form-control-sm" rows="2" maxlength="1200" placeholder="What I enjoyed learning and what I want to improve…" ${editable ? '' : 'readonly'}>${esc(pv.self_reflection || '')}</textarea>
                </div>
                <div class="mb-3">
                  <label class="form-label small fw-semibold mb-1"><span class="badge text-bg-info me-1">Voice 3</span>Peer Feedback</label>
                  <textarea id="hpc-peer-fb" class="form-control form-control-sm" rows="2" maxlength="1200" placeholder="Teamwork, collaboration &amp; classmate appreciation…" ${editable ? '' : 'readonly'}>${esc(pv.peer_feedback || '')}</textarea>
                </div>
                <div class="mb-3">
                  <label class="form-label small fw-semibold mb-1"><span class="badge text-bg-warning me-1">Voice 4</span>Parent Home Input</label>
                  <textarea id="hpc-parent-inp" class="form-control form-control-sm" rows="2" maxlength="1200" placeholder="Reading habits, curiosity, and interests observed at home…" ${editable ? '' : 'readonly'}>${esc(pv.parent_input || '')}</textarea>
                </div>

                ${editable ? `
                  <div class="text-end">
                    <button type="submit" class="btn btn-primary btn-sm fw-semibold">
                      <i class="bi bi-save me-1"></i>Save 4-Voice Card
                    </button>
                  </div>` : ''}
              </div>
            </form>
          </div>

          <!-- Right: 10-Second Micro-Logs -->
          <div class="col-lg-5">
            <div class="card border-0 shadow-sm rounded-4 h-100">
              <div class="card-header bg-white d-flex justify-content-between align-items-center py-3">
                <div>
                  <h6 class="fw-bold mb-0"><i class="bi bi-lightning-charge-fill text-warning me-1"></i>10-Second Micro-Logs (${logs.length})</h6>
                  <div class="small text-muted">Voice 1 &amp; quick classroom tags</div>
                </div>
                ${editable ? `
                  <button type="button" id="btn-open-add-microlog" class="btn btn-outline-primary btn-sm fw-semibold">
                    <i class="bi bi-plus-lg me-1"></i>Custom
                  </button>` : ''}
              </div>
              <div class="card-body">
                ${editable ? `
                  <div class="p-2 rounded-3 bg-light border mb-3">
                    <div class="d-flex flex-wrap gap-2 mb-2">
                      <select id="hpc-quick-voice" class="form-select form-select-sm flex-fill">
                        ${['TEACHER', 'STUDENT', 'PEER', 'PARENT'].map((v) => `<option value="${v}" ${state.quickLogVoice === v ? 'selected' : ''}>Voice: ${v}</option>`).join('')}
                      </select>
                      <select id="hpc-quick-level" class="form-select form-select-sm flex-fill">
                        ${levels.map((lv) => `<option value="${lv}" ${state.quickLogLevel === lv ? 'selected' : ''}>${lv}</option>`).join('')}
                      </select>
                    </div>
                    <div class="small fw-semibold text-muted mb-1">1-Tap Observation Chips:</div>
                    <div class="d-flex flex-wrap gap-1">
                      ${PARAKH_QUICK_CHIPS.map((c) => `
                        <button type="button" class="btn btn-outline-primary btn-sm sl-chip-btn btn-quick-chip" data-tag="${esc(c.tag)}" data-domain="${esc(c.domain)}">
                          + ${esc(c.tag)}
                        </button>`).join('')}
                    </div>
                  </div>` : ''}

                <div class="d-flex flex-column gap-2" style="max-height: 360px; overflow-y: auto;">
                  ${logs.length === 0 ? `
                    <div class="text-center text-muted small py-4">No micro-observations logged yet.</div>
                  ` : logs.map((lg) => `
                    <div class="p-2 rounded-3 border bg-white">
                      <div class="d-flex justify-content-between align-items-start gap-2">
                        <div>
                          <span class="badge ${voiceBadge(lg.voice)} me-1">${esc(lg.voice)}</span>
                          <span class="badge text-bg-light border text-dark me-1">${esc(lg.domain)}</span>
                          <span class="badge text-bg-secondary-subtle text-secondary-emphasis">${esc(lg.level)}</span>
                        </div>
                        <div class="d-flex align-items-center gap-2">
                          <span class="small font-monospace text-muted">${esc(lg.logged_date || '')}</span>
                          ${editable ? `<button type="button" class="btn-close btn-del-microlog" style="font-size: 0.6rem;" data-log-id="${lg.id}" aria-label="Delete"></button>` : ''}
                        </div>
                      </div>
                      <div class="fw-semibold small mt-1">${esc(lg.tag)}</div>
                      ${lg.note ? `<div class="small text-muted">${esc(lg.note)}</div>` : ''}
                    </div>`).join('')}
                </div>
              </div>
            </div>
          </div>
        </div>
      `}
    `;
  }

  function viewDpdpVault() {
    if (!canEditAdminOrMgmt()) {
      return '<div class="alert alert-warning rounded-4"><i class="bi bi-shield-lock me-2"></i>DPDP Act 2023 Consent &amp; Erasure Vault is restricted strictly to Administrators and School Management.</div>';
    }
    const editable = canEditAdminOrMgmt();
    const mgmt = canManageFees();
    const activeStus = state.students.filter((s) => !s.erased);
    const erasedCount = state.students.filter((s) => s.erased).length;
    const waOn = activeStus.filter((s) => s.dpdp_consent?.whatsapp !== false).length;
    const photoOn = activeStus.filter((s) => Boolean(s.dpdp_consent?.photos)).length;
    const dated = activeStus.filter((s) => Boolean(s.dpdp_consent?.consented_on)).length;

    const pill = (on) => on
      ? '<span class="badge text-bg-success-subtle text-success-emphasis border border-success-subtle">ON</span>'
      : '<span class="badge text-bg-secondary-subtle text-secondary-emphasis">OFF</span>';

    return `
      <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <div>
          <h4 class="fw-bold mb-0">DPDP Act 2023 Consent &amp; Erasure Vault</h4>
          <div class="small text-muted">Verifiable parental consent toggles, Right-to-Erasure anonymization &amp; audit trail</div>
        </div>
        <span class="badge text-bg-success-subtle text-success-emphasis border border-success-subtle px-3 py-2">
          <i class="bi bi-shield-check me-1"></i>Class ${esc(state.activeGrade)} Privacy Ledger
        </span>
      </div>

      <div class="row g-3 mb-4">
        <div class="col-6 col-md-3">
          <div class="card sl-kpi-card"><div class="card-body py-3">
            <div class="small text-muted fw-semibold">Consents Logged</div>
            <div class="fs-4 fw-bold text-success">${dated}/${activeStus.length}</div>
          </div></div>
        </div>
        <div class="col-6 col-md-3">
          <div class="card sl-kpi-card"><div class="card-body py-3">
            <div class="small text-muted fw-semibold">WhatsApp Consent</div>
            <div class="fs-4 fw-bold text-primary">${waOn}/${activeStus.length}</div>
          </div></div>
        </div>
        <div class="col-6 col-md-3">
          <div class="card sl-kpi-card"><div class="card-body py-3">
            <div class="small text-muted fw-semibold">Photo Consent</div>
            <div class="fs-4 fw-bold text-info">${photoOn}/${activeStus.length}</div>
          </div></div>
        </div>
        <div class="col-6 col-md-3">
          <div class="card sl-kpi-card"><div class="card-body py-3">
            <div class="small text-muted fw-semibold">Erased / Anonymized</div>
            <div class="fs-4 fw-bold text-danger">${erasedCount}</div>
          </div></div>
        </div>
      </div>

      <div class="card border-0 shadow-sm rounded-4 overflow-hidden mb-4">
        <div class="table-responsive">
          <table class="table table-hover align-middle mb-0">
            <thead class="table-light">
              <tr>
                <th>Roll</th>
                <th>Student</th>
                <th class="text-center">Academic</th>
                <th class="text-center">WhatsApp</th>
                <th class="text-center">Photos</th>
                <th>Guardian &amp; Date</th>
                ${editable ? '<th class="text-end">Actions</th>' : ''}
              </tr>
            </thead>
            <tbody>
              ${state.students.length === 0 ? `
                <tr><td colspan="${editable ? 7 : 6}" class="text-center py-5 text-muted">No students in Class ${esc(state.activeGrade)}.</td></tr>
              ` : state.students.map((s) => {
                const c = s.dpdp_consent || { academic: true, whatsapp: true, photos: false, guardian_name: '', consented_on: '' };
                return `
                  <tr class="${s.erased ? 'table-secondary' : ''}">
                    <td class="fw-bold font-monospace">${esc(s.roll_no)}</td>
                    <td>
                      <div class="fw-semibold">${esc(s.full_name)}</div>
                      ${s.erased ? `<span class="badge text-bg-danger">ERASED ${esc(s.erased_at || '')}</span>` : ''}
                    </td>
                    <td class="text-center">${pill(c.academic !== false)}</td>
                    <td class="text-center">${pill(c.whatsapp !== false)}</td>
                    <td class="text-center">${pill(Boolean(c.photos))}</td>
                    <td class="small">
                      <div class="fw-semibold">${esc(c.guardian_name || '—')}</div>
                      <div class="text-muted font-monospace">${esc(c.consented_on || 'Not dated')}</div>
                    </td>
                    ${editable ? `
                      <td class="text-end">
                        <div class="btn-group btn-group-sm">
                          <button type="button" class="btn btn-outline-success btn-edit-dpdp" data-stu-id="${s.id}" ${s.erased ? 'disabled' : ''}>
                            <i class="bi bi-shield-check me-1"></i>Consent
                          </button>
                          ${mgmt ? `
                            <button type="button" class="btn btn-outline-danger btn-erase-dpdp" data-stu-id="${s.id}" ${s.erased ? 'disabled' : ''} title="Right to Erasure">
                              <i class="bi bi-eraser-fill"></i>
                            </button>` : ''}
                        </div>
                      </td>` : ''}
                  </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>

      <div class="card border-0 shadow-sm rounded-4 overflow-hidden">
        <div class="card-header bg-white fw-bold small text-uppercase text-muted">
          <i class="bi bi-journal-check me-1 text-success"></i>DPDP Consent &amp; Erasure Audit Trail (${state.dpdpAudit.length})
        </div>
        <div class="table-responsive">
          <table class="table table-sm align-middle mb-0 small">
            <thead class="table-light">
              <tr><th>Timestamp</th><th>Action</th><th>Actor</th><th>Summary</th></tr>
            </thead>
            <tbody>
              ${state.dpdpAudit.length === 0 ? `
                <tr><td colspan="4" class="text-center py-4 text-muted">No DPDP audit entries logged yet.</td></tr>
              ` : state.dpdpAudit.slice(0, 25).map((a) => `
                <tr>
                  <td class="font-monospace text-muted">${esc(a.created_at)}</td>
                  <td><span class="badge ${a.action === 'DATA_ERASED' ? 'text-bg-danger' : 'text-bg-success-subtle text-success-emphasis'}">${esc(a.action)}</span></td>
                  <td class="fw-semibold">${esc(a.actor)}</td>
                  <td>${esc(a.summary)}</td>
                </tr>`).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  function renderStars(n) {
    const k = Math.max(0, Math.min(5, Math.round(Number(n || 0))));
    return `<span class="sl-star">${'★'.repeat(k)}${'☆'.repeat(5 - k)}</span>`;
  }

  function viewTeachersAndReviews() {
    const mgmt = canManageFees();
    const isStudent = state.roleView === 'student';

    // Student View: Confidential Post-Exam Feedback Submission Only
    if (isStudent) {
      const tests = state.reportsData?.tests || [];
      const submitted = state.submittedReviews || [];
      return `
        <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
          <div>
            <h4 class="fw-bold mb-0">Confidential Post-Exam Feedback</h4>
            <div class="small text-muted">Share honest feedback after exams — visible strictly to School Management</div>
          </div>
          <button type="button" id="btn-open-submit-review" class="btn btn-primary btn-sm fw-semibold">
            <i class="bi bi-star-fill me-1"></i>Submit Exam Feedback
          </button>
        </div>

        <div class="alert alert-info border-info-subtle rounded-4 small">
          <i class="bi bi-lock-fill me-1"></i><strong>100% Confidential:</strong> Your ratings and comments go directly to School Management and are never shown to teachers or other students. You may also choose to submit anonymously.
        </div>

        <div class="card border-0 shadow-sm rounded-4">
          <div class="card-header bg-white fw-bold small text-uppercase text-muted">Your Submitted Exam Feedback (${submitted.length})</div>
          <div class="card-body">
            ${submitted.length === 0 ? `
              <div class="text-center py-4 text-muted small">You haven’t submitted post-exam feedback yet. Click <strong>Submit Exam Feedback</strong> above.</div>
            ` : `<div class="d-flex flex-wrap gap-2">
              ${submitted.map((r) => `
                <span class="badge rounded-pill text-bg-success-subtle text-success-emphasis border border-success-subtle px-3 py-2">
                  <i class="bi bi-check-circle-fill me-1"></i>${esc(r.test_name || 'Exam')} — Submitted
                </span>`).join('')}
            </div>`}
          </div>
        </div>

        ${tests.length === 0 ? '<div class="small text-muted mt-3">No exams found for your class yet.</div>' : ''}
      `;
    }

    // Management / Admin / Teacher View
    const activeSub = mgmt ? state.teacherSubTab : 'attendance';
    const teachers = state.teachers || [];
    const presentCnt = teachers.filter((t) => (t.date_status || t.status || '').toUpperCase() === 'PRESENT').length;
    const revData = state.teacherReviewsData || { reviews: [], teacher_summaries: [], total_reviews: 0 };

    return `
      <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <div>
          <h4 class="fw-bold mb-0">Faculty Attendance &amp; Confidential Reviews</h4>
          <div class="small text-muted">
            ${mgmt ? 'Daily teacher attendance, faculty profiles, and Management-only post-exam student reviews' : 'Faculty directory (Post-exam reviews are strictly locked to School Management)'}
          </div>
        </div>
        ${mgmt ? `
          <ul class="nav nav-pills bg-white p-1 rounded-3 border">
            <li class="nav-item">
              <button type="button" class="nav-link py-1 px-3 small fw-bold btn-teacher-subtab ${activeSub === 'attendance' ? 'active' : ''}" data-subtab="attendance">
                <i class="bi bi-person-check me-1"></i>Staff Attendance (${presentCnt}/${teachers.length})
              </button>
            </li>
            <li class="nav-item">
              <button type="button" class="nav-link py-1 px-3 small fw-bold btn-teacher-subtab ${activeSub === 'reviews' ? 'active' : ''}" data-subtab="reviews">
                <i class="bi bi-shield-lock me-1"></i>Confidential Reviews (${revData.total_reviews || 0})
              </button>
            </li>
          </ul>` : ''}
      </div>

      ${activeSub === 'attendance' ? `
        <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
          <div class="d-flex align-items-center gap-2">
            <label class="small fw-semibold text-muted">Attendance Date:</label>
            <input type="date" id="teacher-att-date" class="form-control form-control-sm" style="width: 155px;" value="${esc(state.teacherAttDate || todayIso())}" />
          </div>
          ${mgmt ? `
            <div class="d-flex flex-wrap gap-2">
              <button type="button" id="btn-mark-all-teachers" class="btn btn-success btn-sm fw-semibold">
                <i class="bi bi-check2-all me-1"></i>Mark All Present
              </button>
              <button type="button" id="btn-open-tar" class="btn btn-outline-primary btn-sm fw-semibold">
                <i class="bi bi-file-earmark-bar-graph me-1"></i>Monthly &amp; Custom Reports
              </button>
              <button type="button" id="btn-open-add-teacher" class="btn btn-primary btn-sm fw-semibold">
                <i class="bi bi-person-plus me-1"></i>Add Teacher
              </button>
            </div>` : ''}
        </div>

        <div class="card border-0 shadow-sm rounded-4 overflow-hidden">
          <div class="table-responsive">
            <table class="table table-hover align-middle mb-0">
              <thead class="table-light">
                <tr>
                  <th>Code</th>
                  <th>Faculty Member</th>
                  <th>Classes &amp; Contact</th>
                  <th>Daily Status</th>
                  ${mgmt ? '<th class="text-end">Actions</th>' : ''}
                </tr>
              </thead>
              <tbody>
                ${teachers.length === 0 ? `
                  <tr><td colspan="${mgmt ? 5 : 4}" class="text-center py-5 text-muted">No teachers configured yet.</td></tr>
                ` : teachers.map((t) => {
                  const st = String(t.date_status || t.status || 'PRESENT').toUpperCase();
                  return `
                    <tr>
                      <td class="fw-bold font-monospace small">${esc(t.emp_code)}</td>
                      <td>
                        <div class="d-flex align-items-center gap-2">
                          ${t.photo_data ? `<img src="${esc(t.photo_data)}" alt="" class="sl-avatar" />` : `<div class="sl-brand-mark" style="width:36px;height:36px;font-size:0.8rem;">${esc((t.full_name || 'T').slice(0, 2).toUpperCase())}</div>`}
                          <div>
                            <div class="fw-semibold">${esc(t.full_name)}</div>
                            <div class="small text-muted">${esc(t.subject || 'Faculty')}${t.is_primary_teacher && t.primary_class_section ? ` • <span class="text-primary fw-semibold">Class Teacher ${esc(t.primary_class_section)}</span>` : ''}</div>
                          </div>
                        </div>
                      </td>
                      <td class="small">
                        <div>${esc(t.assigned_classes || 'All')}</div>
                        <div class="text-muted font-monospace">${esc(t.phone || t.login_username || '')}</div>
                      </td>
                      <td>
                        <div class="btn-group btn-group-sm" role="group">
                          ${['PRESENT', 'HALF-DAY', 'ABSENT', 'LEAVE'].map((opt) => {
                            const active = st === opt;
                            const color = opt === 'PRESENT' ? 'success' : opt === 'HALF-DAY' ? 'warning' : opt === 'LEAVE' ? 'info' : 'danger';
                            return `<button type="button" class="btn ${active ? `btn-${color}` : 'btn-outline-secondary'} btn-teacher-att"
                                      data-teacher-id="${t.id}" data-status="${opt}" ${mgmt ? '' : 'disabled'}>${opt}</button>`;
                          }).join('')}
                        </div>
                      </td>
                      ${mgmt ? `
                        <td class="text-end">
                          <div class="btn-group btn-group-sm">
                            <button type="button" class="btn btn-outline-primary btn-edit-teacher" data-teacher-id="${t.id}"><i class="bi bi-pencil"></i></button>
                            <button type="button" class="btn btn-outline-danger btn-del-teacher" data-teacher-id="${t.id}" data-name="${esc(t.full_name)}"><i class="bi bi-trash"></i></button>
                          </div>
                        </td>` : ''}
                    </tr>`;
                }).join('')}
              </tbody>
            </table>
          </div>
        </div>
      ` : `
        <!-- Confidential Reviews (Management / Admin Only) -->
        <div class="row g-3 mb-4">
          ${(revData.teacher_summaries || []).map((sm) => `
            <div class="col-6 col-md-4 col-lg-3">
              <div class="card sl-kpi-card h-100"><div class="card-body py-3">
                <div class="fw-bold text-truncate">${esc(sm.teacher_name)}</div>
                <div class="small text-muted text-truncate mb-1">${esc(sm.subject || 'Faculty')}</div>
                <div>${sm.avg_rating ? `${renderStars(sm.avg_rating)} <strong class="small ms-1">${sm.avg_rating}</strong>` : '<span class="small text-muted">No ratings yet</span>'}</div>
                <div class="small text-muted">${sm.review_count} review(s)</div>
              </div></div>
            </div>`).join('')}
        </div>

        <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
          <span class="badge text-bg-dark px-3 py-2"><i class="bi bi-lock-fill text-warning me-1"></i>Management-Only Confidential Feedback</span>
          <select id="rev-filter-teacher" class="form-select form-select-sm" style="width: auto; min-width: 200px;">
            <option value="">All Teachers &amp; General</option>
            ${teachers.map((t) => `<option value="${t.id}" ${String(state.reviewFilterTeacherId) === String(t.id) ? 'selected' : ''}>${esc(t.full_name)}</option>`).join('')}
          </select>
        </div>

        <div class="card border-0 shadow-sm rounded-4 overflow-hidden">
          <div class="table-responsive">
            <table class="table table-hover align-middle mb-0 small">
              <thead class="table-light">
                <tr>
                  <th>Date</th>
                  <th>Exam &amp; Class</th>
                  <th>Teacher</th>
                  <th>Student</th>
                  <th>Rating</th>
                  <th>Feedback</th>
                  <th class="text-end">Action</th>
                </tr>
              </thead>
              <tbody>
                ${(revData.reviews || []).length === 0 ? `
                  <tr><td colspan="7" class="text-center py-5 text-muted">No post-exam reviews submitted yet.</td></tr>
                ` : revData.reviews.map((r) => `
                  <tr>
                    <td class="font-monospace text-muted">${esc(r.created_at)}</td>
                    <td><div class="fw-semibold">${esc(r.test_name)}</div><span class="badge text-bg-light border text-dark">Class ${esc(r.grade)}</span></td>
                    <td class="fw-semibold">${esc(r.teacher_name)}</td>
                    <td>${r.is_anonymous ? '<span class="badge text-bg-secondary">Anonymous</span>' : esc(r.display_student)}</td>
                    <td>${renderStars(r.rating)} <strong class="ms-1">${r.rating}/5</strong></td>
                    <td style="max-width: 260px;">${esc(r.feedback || '—')}</td>
                    <td class="text-end">
                      <button type="button" class="btn btn-outline-danger btn-sm btn-del-review" data-review-id="${r.id}"><i class="bi bi-trash"></i></button>
                    </td>
                  </tr>`).join('')}
              </tbody>
            </table>
          </div>
        </div>
      `}
    `;
  }


  const PERM_SECTIONS_META = [
    { key: 'details', label: 'Student Details', desc: 'Admission, parent, address & commute records' },
    { key: 'attendance', label: 'Daily Attendance', desc: 'Present / Half-Day / Absent register' },
    { key: 'reports', label: 'Reports & Marks', desc: 'Exam marks, percentages, grades & remarks' },
    { key: 'diary', label: 'Assignments & Diary', desc: 'Daily homework and classroom notes' },
    { key: 'notices', label: 'Notice Board', desc: 'Class announcements & circulars' },
    { key: 'analytics', label: 'Graphical Analysis', desc: 'Attendance & grade distribution analytics' },
    { key: 'hpc', label: '4-Voice PARAKH HPC', desc: 'Holistic progress card & micro-observations' },
    { key: 'fees', label: 'Fees & UPI QR', desc: 'Fee slips, balances & UPI QR status' },
    { key: 'certs', label: 'Official Certificates (QR)', desc: 'Bonafide, Study, TC & Fee Clearance' },
    { key: 'ptm', label: 'PTM Slot Scheduler', desc: 'Parent-Teacher Meeting schedules' },
    { key: 'calendar', label: 'Academic Calendar', desc: 'Exams, holidays & school events (Read-only for Students)' },
    { key: 'leaves', label: 'Leave Management', desc: 'Submit and review hierarchical leave requests' },
    { key: 'schedule', label: 'Weekly Schedule', desc: 'Mon–Sat faculty timetable' },
    { key: 'college', label: 'PU & Degree College', desc: 'Streams, subjects, IA+SEE, SGPA, 75% eligibility & hall tickets' },
  ];

  const PERM_FIELDS_META = [
    { key: 'basic_birth', label: 'Admission Date & DOB' },
    { key: 'address', label: 'Residential Address & Pincode' },
    { key: 'parents', label: 'Father / Mother Names & Occupations' },
    { key: 'contacts', label: 'Parent / Guardian Phone Numbers' },
    { key: 'guardian', label: 'Guardian Name & Relation' },
    { key: 'commute', label: 'Commute Mode & Pickup Details' },
  ];

  const PERM_FEATURES_META = [
    { key: 'show_raw_marks', label: 'Show Raw Marks & Percentages', desc: 'Turn OFF to enforce Grade-Only Privacy (A+ to F + remarks only)' },
    { key: 'manage_classes', label: 'Add / Delete Classes & Sections', desc: 'Create or remove custom class sections' },
    { key: 'manage_tests_subjects', label: 'Manage Tests & Subjects', desc: 'Create exams and customize subject max marks' },
    { key: 'whatsapp_alerts', label: 'WhatsApp Parent Alerts', desc: 'Trigger 1-tap WhatsApp absence & PTM alerts' },
    { key: 'delete_students', label: 'Delete Student Records', desc: 'Allow permanent deletion of student profiles' },
  ];

  function viewRolePermissions() {
    if (!canManageFees()) {
      return `
        <div class="alert alert-warning rounded-4 border-warning-subtle">
          <i class="bi bi-shield-lock-fill me-2"></i><strong>Management Only:</strong> Switch back to Management View to configure Teacher View and Student View permissions.
        </div>`;
    }
    const draft = state.permsDraft || state.rolePermissions;
    if (!draft) {
      return '<div class="alert alert-light border text-center py-4 text-muted">Loading role permissions…</div>';
    }
    const rKey = state.permsRoleTab === 'student' ? 'student' : 'teacher';
    const cfg = draft[rKey] || { sections: {}, details_fields: {}, features: {} };
    const isStuTab = rKey === 'student';

    return `
      <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <div>
          <h4 class="fw-bold mb-0">Management Role Permissions Manager</h4>
          <div class="small text-muted">Control section access levels, field redaction &amp; Grade-Only Privacy for Teacher View and Student View</div>
        </div>
        <div class="d-flex flex-wrap gap-2">
          <button type="button" class="btn btn-outline-warning btn-sm fw-semibold" data-bs-toggle="modal" data-bs-target="#resetPermsModal">
            <i class="bi bi-arrow-counterclockwise me-1"></i>Reset Defaults
          </button>
          <button type="button" id="btn-save-perms" class="btn btn-primary btn-sm fw-semibold">
            <i class="bi bi-save me-1"></i>Save Permissions
          </button>
        </div>
      </div>

      <ul class="nav nav-pills bg-white p-1 rounded-3 border d-inline-flex mb-4">
        <li class="nav-item">
          <button type="button" class="nav-link py-1 px-3 small fw-bold btn-perm-roletab ${!isStuTab ? 'active' : ''}" data-prole="teacher">
            <i class="bi bi-person-workspace me-1"></i>Teacher View Rules
          </button>
        </li>
        <li class="nav-item">
          <button type="button" class="nav-link py-1 px-3 small fw-bold btn-perm-roletab ${isStuTab ? 'active' : ''}" data-prole="student">
            <i class="bi bi-mortarboard me-1"></i>Student View Rules
          </button>
        </li>
      </ul>

      <div class="row g-4">
        <!-- Section Access Levels -->
        <div class="col-lg-7">
          <div class="card border-0 shadow-sm rounded-4 overflow-hidden">
            <div class="card-header bg-white py-3 d-flex justify-content-between align-items-center">
              <span class="fw-bold small text-uppercase text-muted">1. Section Access Levels (${isStuTab ? 'Student View' : 'Teacher View'})</span>
              <span class="badge text-bg-light border text-secondary">No Access / View / Edit</span>
            </div>
            <div class="table-responsive">
              <table class="table table-hover align-middle mb-0 small">
                <tbody>
                  ${PERM_SECTIONS_META.map((sec) => {
                    const cur = cfg.sections?.[sec.key] || 'none';
                    const calLocked = isStuTab && sec.key === 'calendar';
                    return `
                      <tr>
                        <td>
                          <div class="fw-semibold text-dark">${esc(sec.label)}</div>
                          <div class="text-muted" style="font-size: 0.74rem;">${esc(sec.desc)}</div>
                        </td>
                        <td class="text-end" style="width: 215px;">
                          <div class="btn-group btn-group-sm" role="group">
                            ${[
                              { v: 'none', lbl: 'None', cls: 'danger' },
                              { v: 'view', lbl: 'View', cls: 'primary' },
                              { v: 'edit', lbl: 'Edit', cls: 'success' },
                            ].map((opt) => {
                              const active = cur === opt.v;
                              const disabled = calLocked && opt.v === 'edit';
                              return `<button type="button" class="btn ${active ? `btn-${opt.cls}` : 'btn-outline-secondary'} btn-perm-sec"
                                        data-sec-key="${sec.key}" data-sec-val="${opt.v}" ${disabled ? 'disabled title="Students are read-only on Calendar"' : ''}>${opt.lbl}</button>`;
                            }).join('')}
                          </div>
                        </td>
                      </tr>`;
                  }).join('')}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <!-- Field Visibility & Feature Controls -->
        <div class="col-lg-5 d-flex flex-column gap-4">
          <div class="card border-0 shadow-sm rounded-4">
            <div class="card-header bg-white py-3 fw-bold small text-uppercase text-muted">
              2. Feature &amp; Privacy Controls
            </div>
            <div class="list-group list-group-flush">
              ${PERM_FEATURES_META.map((f) => {
                const on = Boolean(cfg.features?.[f.key]);
                return `
                  <label class="list-group-item d-flex justify-content-between align-items-start gap-2 py-2">
                    <div>
                      <div class="fw-semibold small">${esc(f.label)}</div>
                      <div class="text-muted" style="font-size: 0.74rem;">${esc(f.desc)}</div>
                    </div>
                    <div class="form-check form-switch m-0 pt-1">
                      <input class="form-check-input chk-perm-feat" type="checkbox" data-feat-key="${f.key}" ${on ? 'checked' : ''} />
                    </div>
                  </label>`;
              }).join('')}
            </div>
          </div>

          <div class="card border-0 shadow-sm rounded-4">
            <div class="card-header bg-white py-3 fw-bold small text-uppercase text-muted">
              3. Student Details Field Visibility
            </div>
            <div class="list-group list-group-flush">
              ${PERM_FIELDS_META.map((fld) => {
                const on = Boolean(cfg.details_fields?.[fld.key]);
                return `
                  <label class="list-group-item d-flex justify-content-between align-items-center py-2">
                    <span class="small fw-semibold">${esc(fld.label)}</span>
                    <div class="form-check form-switch m-0">
                      <input class="form-check-input chk-perm-field" type="checkbox" data-field-key="${fld.key}" ${on ? 'checked' : ''} />
                    </div>
                  </label>`;
              }).join('')}
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function viewUdiseValidator() {
    if (!canEditAdminOrMgmt()) {
      return '<div class="alert alert-warning rounded-4"><i class="bi bi-shield-lock me-2"></i>UDISE+ &amp; State-Portal Pre-Flight Validator is restricted strictly to Administrators and School Management.</div>';
    }
    const u = state.udiseData || { total_students: 0, ready_count: 0, issue_count: 0, readiness_pct: 100, issues: [] };
    const pct = Number(u.readiness_pct ?? 100);
    const barColor = pct >= 90 ? 'bg-success' : pct >= 60 ? 'bg-warning' : 'bg-danger';

    const expQs = new URLSearchParams();
    if (state.school?.id != null) expQs.set('school_id', String(state.school.id));
    if (state.udiseScope === 'grade') expQs.set('grade', state.activeGrade);
    if (state.activeTestId) expQs.set('test_id', String(state.activeTestId));

    return `
      <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <div>
          <h4 class="fw-bold mb-0">UDISE+ &amp; State-Portal Pre-Flight Validator</h4>
          <div class="small text-muted">Verify mandatory admission, DOB, address, parent &amp; DPDP fields before portal CSV upload</div>
        </div>
        <div class="d-flex flex-wrap align-items-center gap-2">
          <div class="btn-group btn-group-sm" role="group">
            <button type="button" class="btn ${state.udiseScope === 'grade' ? 'btn-dark' : 'btn-outline-secondary'} btn-udise-scope" data-scope="grade">Class ${esc(state.activeGrade)}</button>
            <button type="button" class="btn ${state.udiseScope === 'all' ? 'btn-dark' : 'btn-outline-secondary'} btn-udise-scope" data-scope="all">Entire School</button>
          </div>
          <button type="button" id="btn-revalidate-udise" class="btn btn-outline-primary btn-sm fw-semibold">
            <i class="bi bi-arrow-clockwise me-1"></i>Re-Validate
          </button>
          <button type="button" id="btn-export-udise-csv" class="btn btn-success btn-sm fw-semibold">
            <i class="bi bi-download me-1"></i>Export UDISE+ CSV
          </button>
        </div>
      </div>

      <div class="row g-3 mb-4">
        <div class="col-6 col-md-3">
          <div class="card sl-kpi-card"><div class="card-body py-3">
            <div class="small text-muted fw-semibold">Students Scanned</div>
            <div class="fs-4 fw-bold text-dark">${u.total_students}</div>
          </div></div>
        </div>
        <div class="col-6 col-md-3">
          <div class="card sl-kpi-card"><div class="card-body py-3">
            <div class="small text-muted fw-semibold">Portal Ready</div>
            <div class="fs-4 fw-bold text-success">${u.ready_count}</div>
          </div></div>
        </div>
        <div class="col-6 col-md-3">
          <div class="card sl-kpi-card"><div class="card-body py-3">
            <div class="small text-muted fw-semibold">Needs Fixes</div>
            <div class="fs-4 fw-bold text-danger">${u.issue_count}</div>
          </div></div>
        </div>
        <div class="col-6 col-md-3">
          <div class="card sl-kpi-card"><div class="card-body py-3">
            <div class="small text-muted fw-semibold">Readiness Score</div>
            <div class="fs-4 fw-bold ${pct >= 90 ? 'text-success' : pct >= 60 ? 'text-warning' : 'text-danger'}">${pct}%</div>
          </div></div>
        </div>
      </div>

      <div class="card border-0 shadow-sm rounded-4 mb-4">
        <div class="card-body">
          <div class="d-flex justify-content-between small fw-semibold mb-2">
            <span>UDISE+ Pre-Flight Readiness (${state.udiseScope === 'all' ? 'All Classes' : `Class ${esc(state.activeGrade)}`})</span>
            <span>${u.ready_count} of ${u.total_students} students complete (${pct}%)</span>
          </div>
          <div class="progress" style="height: 12px;">
            <div class="progress-bar ${barColor}" role="progressbar" style="width: ${pct}%;" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"></div>
          </div>
        </div>
      </div>

      ${(u.issues || []).length === 0 ? `
        <div class="alert alert-success rounded-4 border-success-subtle d-flex align-items-center gap-3 p-4">
          <i class="bi bi-check-circle-fill fs-2"></i>
          <div>
            <h6 class="fw-bold mb-0">100% UDISE+ Ready!</h6>
            <div class="small">Every active student record passed all 8 validation checks and is ready for clean CSV export.</div>
          </div>
        </div>
      ` : `
        <div class="card border-0 shadow-sm rounded-4 overflow-hidden">
          <div class="card-header bg-white py-3 fw-bold small text-uppercase text-muted">
            Students Requiring Updates (${u.issues.length})
          </div>
          <div class="table-responsive">
            <table class="table table-hover align-middle mb-0 small">
              <thead class="table-light">
                <tr>
                  <th>Class / Roll</th>
                  <th>Student</th>
                  <th>Missing UDISE+ Fields</th>
                  <th class="text-end">1-Click Fix</th>
                </tr>
              </thead>
              <tbody>
                ${u.issues.map((iss) => {
                  const hasDpdpMiss = (iss.missing_fields || []).some((m) => m.includes('DPDP'));
                  return `
                    <tr>
                      <td class="font-monospace fw-bold">
                        <span class="badge text-bg-light border text-dark">${esc(iss.grade)}</span>
                        <span class="ms-1">#${esc(iss.roll_no)}</span>
                      </td>
                      <td class="fw-semibold">${esc(iss.full_name)}</td>
                      <td>
                        <div class="d-flex flex-wrap gap-1">
                          ${(iss.missing_fields || []).map((mf) => `<span class="badge text-bg-danger-subtle text-danger-emphasis border border-danger-subtle">${esc(mf)}</span>`).join('')}
                        </div>
                      </td>
                      <td class="text-end">
                        <div class="btn-group btn-group-sm">
                          <button type="button" class="btn btn-outline-primary btn-udise-fix-stu" data-stu-id="${iss.student_id}">
                            <i class="bi bi-pencil-square me-1"></i>Profile
                          </button>
                          ${hasDpdpMiss ? `
                            <button type="button" class="btn btn-outline-success btn-udise-fix-dpdp" data-stu-id="${iss.student_id}">
                              <i class="bi bi-shield-check me-1"></i>DPDP
                            </button>` : ''}
                        </div>
                      </td>
                    </tr>`;
                }).join('')}
              </tbody>
            </table>
          </div>
        </div>
      `}
    `;
  }

  function viewActivityLogs() {
    if (!canManageFees()) {
      return `
        <div class="alert alert-warning rounded-4 border-warning-subtle">
          <i class="bi bi-shield-lock-fill me-2"></i><strong>Management &amp; Admin Only:</strong> Teacher and Student activity logs are strictly restricted to School Management and Main Admin.
        </div>`;
    }
    const ad = state.activityData || { logs: [], summary: {}, modules: [] };
    const logs = ad.logs || [];
    const sum = ad.summary || {};
    const mods = ad.modules || [];
    const af = state.activityFilters || {};

    const actBadge = (a) => ({
      ADD: 'text-bg-success',
      UPDATE: 'text-bg-primary',
      ENTRY: 'text-bg-info',
      DELETE: 'text-bg-danger',
    }[String(a || '').toUpperCase()] || 'text-bg-secondary');

    return `
      <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <div>
          <h4 class="fw-bold mb-0">Teacher &amp; Student Activity Logs</h4>
          <div class="small text-muted">Full audit trail of additions, updates, mark/attendance entries &amp; deletions with date &amp; time</div>
        </div>
        <div class="d-flex flex-wrap gap-2">
          <button type="button" id="btn-refresh-activity" class="btn btn-outline-primary btn-sm fw-semibold">
            <i class="bi bi-arrow-clockwise me-1"></i>Refresh
          </button>
          <button type="button" id="btn-export-activity-csv" class="btn btn-success btn-sm fw-semibold">
            <i class="bi bi-filetype-csv me-1"></i>Export CSV
          </button>
        </div>
      </div>

      <div class="row g-3 mb-4">
        <div class="col-6 col-md-3">
          <div class="card sl-kpi-card"><div class="card-body py-3">
            <div class="small text-muted fw-semibold">Matching Logs</div>
            <div class="fs-4 fw-bold text-dark">${sum.total || 0}</div>
          </div></div>
        </div>
        <div class="col-6 col-md-3">
          <div class="card sl-kpi-card"><div class="card-body py-3">
            <div class="small text-muted fw-semibold">Teacher Actions</div>
            <div class="fs-4 fw-bold text-primary">${sum.teacher_count || 0}</div>
          </div></div>
        </div>
        <div class="col-6 col-md-3">
          <div class="card sl-kpi-card"><div class="card-body py-3">
            <div class="small text-muted fw-semibold">Student Actions</div>
            <div class="fs-4 fw-bold text-success">${sum.student_count || 0}</div>
          </div></div>
        </div>
        <div class="col-6 col-md-3">
          <div class="card sl-kpi-card"><div class="card-body py-3">
            <div class="small text-muted fw-semibold">Action Breakdown</div>
            <div class="small fw-bold mt-1">
              <span class="text-success">+${sum.add_count || 0}</span> •
              <span class="text-primary">~${sum.update_count || 0}</span> •
              <span class="text-info">#${sum.entry_count || 0}</span> •
              <span class="text-danger">-${sum.delete_count || 0}</span>
            </div>
          </div></div>
        </div>
      </div>

      <!-- Filter Form -->
      <form id="form-activity-filters" class="card border-0 shadow-sm rounded-4 mb-4">
        <div class="card-body row g-2 align-items-end">
          <div class="col-6 col-md-2">
            <label class="form-label small fw-semibold mb-1">Role</label>
            <select id="af-role" class="form-select form-select-sm">
              <option value="" ${!af.actor_role ? 'selected' : ''}>All Roles</option>
              <option value="teacher" ${af.actor_role === 'teacher' ? 'selected' : ''}>Teacher</option>
              <option value="student" ${af.actor_role === 'student' ? 'selected' : ''}>Student</option>
            </select>
          </div>
          <div class="col-6 col-md-2">
            <label class="form-label small fw-semibold mb-1">Action</label>
            <select id="af-action" class="form-select form-select-sm">
              <option value="" ${!af.action_type ? 'selected' : ''}>All Actions</option>
              ${['ADD', 'UPDATE', 'ENTRY', 'DELETE'].map((a) => `<option value="${a}" ${af.action_type === a ? 'selected' : ''}>${a}</option>`).join('')}
            </select>
          </div>
          <div class="col-6 col-md-2">
            <label class="form-label small fw-semibold mb-1">Module</label>
            <select id="af-module" class="form-select form-select-sm">
              <option value="ALL">All Modules</option>
              ${mods.map((m) => `<option value="${esc(m)}" ${af.module === m ? 'selected' : ''}>${esc(m)}</option>`).join('')}
            </select>
          </div>
          <div class="col-6 col-md-2">
            <label class="form-label small fw-semibold mb-1">From Date</label>
            <input type="date" id="af-start" class="form-control form-control-sm" value="${esc(af.start_date || '')}" />
          </div>
          <div class="col-6 col-md-2">
            <label class="form-label small fw-semibold mb-1">To Date</label>
            <input type="date" id="af-end" class="form-control form-control-sm" value="${esc(af.end_date || '')}" />
          </div>
          <div class="col-6 col-md-2">
            <label class="form-label small fw-semibold mb-1">Search</label>
            <input type="search" id="af-search" class="form-control form-control-sm" placeholder="Name / note…" value="${esc(af.search || '')}" />
          </div>
          <div class="col-12 d-flex justify-content-end gap-2 pt-1">
            <button type="button" id="btn-reset-activity-filters" class="btn btn-light border btn-sm">Clear Filters</button>
            <button type="submit" class="btn btn-primary btn-sm fw-semibold"><i class="bi bi-funnel me-1"></i>Apply Filters</button>
          </div>
        </div>
      </form>

      <div class="card border-0 shadow-sm rounded-4 overflow-hidden">
        <div class="table-responsive">
          <table class="table table-hover align-middle mb-0 small">
            <thead class="table-light">
              <tr>
                <th>Date &amp; Time</th>
                <th>Actor</th>
                <th>Action</th>
                <th>Module &amp; Class</th>
                <th>Description</th>
                <th class="text-end">Inspect</th>
              </tr>
            </thead>
            <tbody>
              ${logs.length === 0 ? `
                <tr><td colspan="6" class="text-center py-5 text-muted">No Teacher or Student activity logs match your current filters.</td></tr>
              ` : logs.map((lg) => `
                <tr>
                  <td class="font-monospace text-nowrap">
                    <div class="fw-semibold text-dark">${esc(lg.logged_date)}</div>
                    <div class="text-muted" style="font-size: 0.72rem;">${esc(lg.logged_time)}</div>
                  </td>
                  <td>
                    <div class="fw-semibold">${esc(lg.actor_name)}</div>
                    <span class="badge ${lg.actor_role === 'teacher' ? 'text-bg-primary-subtle text-primary-emphasis' : 'text-bg-success-subtle text-success-emphasis'} text-uppercase">${esc(lg.actor_role)}</span>
                  </td>
                  <td><span class="badge ${actBadge(lg.action_type)}">${esc(lg.action_type)}</span></td>
                  <td>
                    <div class="fw-semibold">${esc(lg.module)}</div>
                    ${lg.grade ? `<span class="badge text-bg-light border text-dark">${esc(lg.grade)}</span>` : ''}
                  </td>
                  <td style="max-width: 320px;">
                    <div class="text-truncate">${esc(lg.description)}</div>
                  </td>
                  <td class="text-end">
                    <button type="button" class="btn btn-outline-secondary btn-sm btn-view-act-log" data-log-id="${lg.id}">
                      <i class="bi bi-eye"></i>
                    </button>
                  </td>
                </tr>`).join('')}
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

  function fmtNoticeScheduleDt(s) {
    if (!s) return '';
    return String(s).replace('T', ' ');
  }

  function viewNotices() {
    const editable = canEditStaff();
    const allNotices = state.notices || [];
    const counts = {
      LIVE: allNotices.filter((n) => (n.schedule_status || 'LIVE') === 'LIVE').length,
      SCHEDULED: allNotices.filter((n) => n.schedule_status === 'SCHEDULED').length,
      EXPIRED: allNotices.filter((n) => n.schedule_status === 'EXPIRED').length,
      ALL: allNotices.length,
    };
    const activeFilter = editable ? (state.noticeFilter || 'LIVE') : 'LIVE';
    const visible = allNotices.filter((n) => {
      const st = n.schedule_status || 'LIVE';
      if (!editable) return st === 'LIVE';
      if (activeFilter === 'ALL') return true;
      return st === activeFilter;
    });
    const clsTitle = formatClassLabel(state.activeGrade);

    return `
      <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <div>
          <h4 class="fw-bold mb-0">Notice Board &amp; Announcements</h4>
          <div class="small text-muted">${esc(clsTitle)} circulars — supports scheduled publishing &amp; automatic expiry</div>
        </div>
        ${editable ? `
          <button type="button" id="btn-open-new-notice" class="btn btn-danger btn-sm fw-semibold">
            <i class="bi bi-megaphone me-1"></i>Publish / Schedule Notice
          </button>` : ''}
      </div>

      ${editable ? `
        <div class="d-flex flex-wrap gap-2 mb-3">
          ${[
            { k: 'LIVE', lbl: 'Live Now', icon: 'bi-broadcast', cls: 'success' },
            { k: 'SCHEDULED', lbl: 'Scheduled', icon: 'bi-clock-history', cls: 'primary' },
            { k: 'EXPIRED', lbl: 'Expired', icon: 'bi-archive', cls: 'secondary' },
            { k: 'ALL', lbl: 'All', icon: 'bi-list-ul', cls: 'dark' },
          ].map((tb) => `
            <button type="button" class="btn btn-sm ${activeFilter === tb.k ? `btn-${tb.cls}` : 'btn-white border'} fw-semibold btn-notice-filter" data-filter="${tb.k}">
              <i class="bi ${tb.icon} me-1"></i>${tb.lbl} <span class="badge ${activeFilter === tb.k ? 'text-bg-light text-dark' : 'text-bg-light border text-dark'} ms-1">${counts[tb.k]}</span>
            </button>`).join('')}
        </div>` : ''}

      ${visible.length === 0 ? `
        <div class="alert alert-light border text-center py-4 text-muted">
          ${activeFilter === 'SCHEDULED'
            ? `No scheduled upcoming notices for ${esc(clsTitle)}.`
            : activeFilter === 'EXPIRED'
              ? `No expired notices archived for ${esc(clsTitle)}.`
              : `No active notices posted for ${esc(clsTitle)}.`}
        </div>
      ` : `<div class="d-flex flex-column gap-3">
        ${visible.map((n) => {
          const st = n.schedule_status || 'LIVE';
          const statusBadge = st === 'SCHEDULED'
            ? `<span class="badge text-bg-primary"><i class="bi bi-clock me-1"></i>Scheduled: ${esc(fmtNoticeScheduleDt(n.publish_at))}</span>`
            : st === 'EXPIRED'
              ? `<span class="badge text-bg-secondary"><i class="bi bi-archive me-1"></i>Expired: ${esc(fmtNoticeScheduleDt(n.expires_at))}</span>`
              : '<span class="badge text-bg-success-subtle text-success-emphasis border border-success-subtle"><i class="bi bi-broadcast me-1"></i>Live</span>';
          return `
          <div class="card border-0 shadow-sm rounded-4 ${st === 'EXPIRED' ? 'opacity-75' : ''} ${n.pinned && st === 'LIVE' ? 'border-start border-4 border-warning' : (st === 'SCHEDULED' ? 'border-start border-4 border-primary' : '')}">
            <div class="card-body">
              <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
                <div class="d-flex flex-wrap align-items-center gap-2">
                  ${n.pinned ? '<span class="badge text-bg-warning">Pinned</span>' : ''}
                  <span class="badge text-bg-danger-subtle text-danger-emphasis">${esc(n.category)}</span>
                  ${editable || st !== 'LIVE' ? statusBadge : ''}
                  ${n.expires_at && st !== 'EXPIRED' ? `<span class="badge text-bg-light border text-secondary"><i class="bi bi-hourglass-split me-1"></i>Auto-expires ${esc(fmtNoticeScheduleDt(n.expires_at))}</span>` : ''}
                  <small class="text-muted">${esc(n.notice_date || '')}</small>
                </div>
                ${editable ? `
                  <div class="d-flex flex-wrap gap-1">
                    ${st === 'SCHEDULED' ? `<button type="button" class="btn btn-sm btn-outline-success btn-publish-notice-now" data-id="${n.id}"><i class="bi bi-send me-1"></i>Publish Now</button>` : ''}
                    <button type="button" class="btn btn-sm btn-outline-primary btn-edit-notice" data-id="${n.id}"><i class="bi bi-pencil"></i></button>
                    <button type="button" class="btn btn-sm btn-outline-secondary btn-pin-notice" data-id="${n.id}" data-pinned="${n.pinned ? '1' : '0'}">${n.pinned ? 'Unpin' : 'Pin'}</button>
                    <button type="button" class="btn btn-sm btn-outline-danger btn-del-notice" data-id="${n.id}"><i class="bi bi-trash"></i></button>
                  </div>` : ''}
              </div>
              <h6 class="fw-bold mb-1">${esc(n.title)}</h6>
              <p class="small text-muted mb-0" style="white-space: pre-line;">${esc(n.body)}</p>
            </div>
          </div>`;
        }).join('')}
      </div>`}
    `;
  }

  function computeLeaveFlowPreviewText() {
    const lt = document.getElementById('leave-type')?.value || 'CASUAL';
    const sVal = document.getElementById('leave-start')?.value || '';
    const eVal = document.getElementById('leave-end')?.value || '';
    let days = 1;
    if (sVal && eVal) {
      const sd = new Date(sVal + 'T00:00:00');
      const ed = new Date(eVal + 'T00:00:00');
      const diff = Math.round((ed - sd) / 86400000) + 1;
      if (diff >= 1) days = (lt === 'HALF_DAY' && diff === 1) ? 0.5 : diff;
    }
    const overThree = days > 3;
    const role = state.roleView;
    const tier = (state.leaveMeta?.viewer_tier || '').toUpperCase();
    let chain = 'HR';
    if (role === 'student') {
      chain = overThree ? 'Class Teacher → Principal / Vice-Principal' : 'Class Teacher';
    } else if (role === 'teacher') {
      chain = overThree ? 'Sub-Coordinator → HR → Principal / Vice-Principal' : 'Sub-Coordinator → HR';
    } else if (tier === 'PRINCIPAL') {
      chain = 'Vice-Principal (Peer Approval)';
    } else if (tier === 'VICE_PRINCIPAL') {
      chain = 'Principal (Peer Approval)';
    } else if (tier === 'HR') {
      chain = 'Principal / Vice-Principal';
    } else {
      chain = overThree ? 'HR → Principal / Vice-Principal' : 'HR';
    }
    return { days, chain };
  }

  function refreshLeaveFlowPreview() {
    const el = document.getElementById('leave-flow-preview');
    if (!el) return;
    const { days, chain } = computeLeaveFlowPreviewText();
    el.innerHTML = `<i class="bi bi-diagram-3 text-primary me-1"></i>Duration: <strong>${days} day(s)</strong> • Approval Route: <strong>${esc(chain)}</strong> <span class="text-muted">(No self-approval)</span>`;
    window.SL_I18N?.apply(el);
  }

  function viewLeaves() {
    const sum = state.leaveSummary || {};
    const badgeColor = (st) => ({
      APPROVED: 'text-bg-success', REJECTED: 'text-bg-danger',
      RECOMMENDED: 'text-bg-info', CANCELLED: 'text-bg-secondary',
    }[st] || 'text-bg-warning');

    return `
      <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <div>
          <h4 class="fw-bold mb-0">Leave Management</h4>
          <div class="small text-muted">Multi-level approval hierarchy synced with attendance • Self-approval strictly disabled</div>
        </div>
        <div class="d-flex align-items-center gap-2">
          <button type="button" class="btn btn-outline-secondary btn-sm fw-semibold" data-bs-toggle="collapse" data-bs-target="#leave-hierarchy-policy" aria-expanded="false">
            <i class="bi bi-diagram-3 me-1"></i>Approval Rules
          </button>
          <button type="button" id="btn-open-apply-leave" class="btn btn-primary btn-sm fw-semibold" data-bs-toggle="modal" data-bs-target="#applyLeaveModal">
            <i class="bi bi-plus-lg me-1"></i>Apply Leave
          </button>
        </div>
      </div>

      <!-- Collapsible Leave Approval Hierarchy Reference -->
      <div class="collapse mb-3" id="leave-hierarchy-policy">
        <div class="card border-0 shadow-sm rounded-4">
          <div class="card-body py-3">
            <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
              <div class="fw-bold small text-dark"><i class="bi bi-shield-check text-primary me-1"></i>Leave Approval Hierarchy (No Self-Approval Permitted)</div>
              <span class="badge text-bg-light border text-secondary">Threshold: &gt; 3 Days triggers Principal / Vice-Principal</span>
            </div>
            <div class="row g-2 small">
              <div class="col-md-6 col-lg-4">
                <div class="p-2 rounded-3 bg-light border h-100">
                  <div class="fw-bold text-dark">Management Staff</div>
                  <div class="text-muted">≤ 3 days: <strong>HR</strong> • &gt; 3 days: <strong>HR → Principal / VP</strong></div>
                </div>
              </div>
              <div class="col-md-6 col-lg-4">
                <div class="p-2 rounded-3 bg-light border h-100">
                  <div class="fw-bold text-dark">HR Staff</div>
                  <div class="text-muted">All requests: <strong>Principal / Vice-Principal</strong></div>
                </div>
              </div>
              <div class="col-md-6 col-lg-4">
                <div class="p-2 rounded-3 bg-light border h-100">
                  <div class="fw-bold text-dark">Teachers</div>
                  <div class="text-muted">≤ 3 days: <strong>Sub-Coordinator → HR</strong> • &gt; 3 days: <strong>+ Principal / VP</strong></div>
                </div>
              </div>
              <div class="col-md-6 col-lg-6">
                <div class="p-2 rounded-3 bg-light border h-100">
                  <div class="fw-bold text-dark">Students</div>
                  <div class="text-muted">≤ 3 days: <strong>Class Teacher</strong> • &gt; 3 days: <strong>Class Teacher → Principal / VP</strong></div>
                </div>
              </div>
              <div class="col-md-6 col-lg-6">
                <div class="p-2 rounded-3 bg-light border h-100">
                  <div class="fw-bold text-dark">Principal &amp; Vice-Principal</div>
                  <div class="text-muted">Mutual peer approval only (<strong>Principal ↔ Vice-Principal</strong>; neither may approve their own)</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- Compact KPI Strip -->
      <div class="row g-3 mb-3">
        <div class="col-6 col-md-3">
          <div class="sl-kpi-card p-3">
            <div class="small text-muted fw-semibold">Pending</div>
            <div class="fs-4 fw-bold text-warning mt-1">${sum.pending || 0}</div>
          </div>
        </div>
        <div class="col-6 col-md-3">
          <div class="sl-kpi-card p-3">
            <div class="small text-muted fw-semibold">Forwarded</div>
            <div class="fs-4 fw-bold text-info mt-1">${sum.recommended || 0}</div>
          </div>
        </div>
        <div class="col-6 col-md-3">
          <div class="sl-kpi-card p-3">
            <div class="small text-muted fw-semibold">Approved</div>
            <div class="fs-4 fw-bold text-success mt-1">${sum.approved || 0}</div>
          </div>
        </div>
        <div class="col-6 col-md-3">
          <div class="sl-kpi-card p-3">
            <div class="small text-muted fw-semibold">Actionable by You</div>
            <div class="fs-4 fw-bold text-primary mt-1">${sum.actionable_by_me || 0}</div>
          </div>
        </div>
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
                <th>Reason &amp; Approval Chain</th>
                <th>Status &amp; Stage</th>
                <th class="text-end">Action</th>
              </tr>
            </thead>
            <tbody>
              ${state.leaves.map((lv) => {
                const open = lv.status === 'PENDING' || lv.status === 'RECOMMENDED';
                const steps = [];
                if (lv.l1_reviewer_name) steps.push(`<span class="text-success"><i class="bi bi-check-circle-fill me-1"></i>${esc(lv.l1_reviewer_name)}</span>`);
                if (lv.l2_reviewer_name) steps.push(`<span class="text-success"><i class="bi bi-check-circle-fill me-1"></i>${esc(lv.l2_reviewer_name)}</span>`);
                if (lv.final_reviewer_name) {
                  const fCls = lv.status === 'APPROVED' ? 'text-success' : (lv.status === 'REJECTED' ? 'text-danger' : 'text-secondary');
                  steps.push(`<span class="${fCls}"><i class="bi ${lv.status === 'APPROVED' ? 'bi-patch-check-fill' : 'bi-x-circle-fill'} me-1"></i>${esc(lv.final_reviewer_name)}</span>`);
                }
                const desigBadge = lv.applicant_designation ? lv.applicant_designation : lv.applicant_role;
                return `
                  <tr>
                    <td>
                      <div class="fw-semibold">${esc(lv.applicant_name)}</div>
                      <div class="d-flex flex-wrap gap-1 mt-1">
                        <span class="badge text-bg-light border text-secondary">${esc(desigBadge)}</span>
                        ${lv.grade ? `<span class="badge text-bg-light border text-muted">Class ${esc(lv.grade)}</span>` : ''}
                      </div>
                    </td>
                    <td>
                      <div class="fw-semibold small">${esc(lv.leave_type)} (${lv.total_days}d)</div>
                      <div class="small text-muted font-monospace">${esc(lv.start_date)} → ${esc(lv.end_date)}</div>
                    </td>
                    <td class="small" style="max-width: 300px;">
                      <div>${esc(lv.reason)}</div>
                      <div class="text-muted mt-1" style="font-size: 0.74rem;">
                        <i class="bi bi-diagram-3 me-1"></i>${esc(lv.approval_chain || '')}
                      </div>
                      ${steps.length ? `<div class="mt-1 d-flex flex-wrap gap-2" style="font-size: 0.73rem;">${steps.join('<span class="text-muted">→</span>')}</div>` : ''}
                    </td>
                    <td>
                      <span class="badge ${badgeColor(lv.status)}">${esc(lv.status)}</span>
                      ${open && lv.stage_label ? `<div class="text-muted mt-1" style="font-size: 0.73rem;">${esc(lv.stage_label)}</div>` : ''}
                    </td>
                    <td class="text-end">
                      ${open ? `
                        <div class="d-inline-flex flex-wrap justify-content-end align-items-center gap-1">
                          ${lv.can_approve ? `<button type="button" class="btn btn-success btn-sm fw-semibold btn-leave-act" data-id="${lv.id}" data-act="APPROVE">${esc(lv.approve_label || 'Approve')}</button>` : ''}
                          ${lv.can_reject ? `<button type="button" class="btn btn-outline-danger btn-sm btn-leave-act" data-id="${lv.id}" data-act="REJECT">Reject</button>` : ''}
                          ${lv.can_cancel ? `<button type="button" class="btn btn-outline-secondary btn-sm btn-leave-act" data-id="${lv.id}" data-act="CANCEL">Cancel</button>` : ''}
                          ${(!lv.can_approve && !lv.can_reject && !lv.can_cancel) ? `<span class="badge text-bg-light border text-muted">${esc(lv.is_self ? 'Self-Approval Blocked' : (lv.stage_label || 'Pending'))}</span>` : ''}
                        </div>` : '<span class="text-muted small">Closed</span>'}
                    </td>
                  </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>`}
    `;
  }


  function viewCollegeSuite() {
    const cg = getCollegeGrants();
    if (!cg.any) {
      return '<div class="alert alert-warning rounded-4"><i class="bi bi-shield-lock me-2"></i>PU &amp; Degree College features are currently disabled for this institution by the Main Admin Team.</div>';
    }
    const mgmt = canEditAdminOrMgmt();
    const editable = canEditStaff();
    const ov = state.collegeOverview || { grants: cg, college_cohorts: [], subjects: [], students: [], tests: [], summary: {} };
    const cat = state.collegeCatalog || { pu_streams: {}, degree_programs: {}, ugc_scale: [] };
    const sum = ov.summary || {};

    const availableTabs = [];
    if (cg.pu || cg.deg) availableTabs.push({ id: 'streams', label: 'Streams & Subjects', icon: 'bi-diagram-3-fill' });
    if (cg.acad) availableTabs.push({ id: 'academics', label: 'IA + SEE & SGPA', icon: 'bi-calculator-fill' });
    if (cg.comp) availableTabs.push({ id: 'compliance', label: '75% Eligibility, Hall Tickets & Outcomes', icon: 'bi-patch-check-fill' });
    if (!availableTabs.length) availableTabs.push({ id: 'streams', label: 'Streams & Subjects', icon: 'bi-diagram-3-fill' });

    const activeSub = availableTabs.some((t) => t.id === state.collegeSubTab) ? state.collegeSubTab : availableTabs[0].id;
    state.collegeSubTab = activeSub;

    const mode = (!cg.pu && cg.deg) ? 'DEGREE' : ((!cg.deg && cg.pu) ? 'PU' : (state.collegeCatalogMode || 'PU'));
    state.collegeCatalogMode = mode;

    const cohortBadge = (c) => {
      const lv = String(c.program_level || 'SCHOOL').toUpperCase();
      if (lv === 'PU') return '<span class="badge text-bg-info">PU</span>';
      if (lv === 'DEGREE') return '<span class="badge text-bg-primary">DEGREE</span>';
      return '<span class="badge text-bg-secondary">SCHOOL</span>';
    };

    const subTypeBadge = (t) => ({
      CORE: 'text-bg-primary-subtle text-primary-emphasis',
      LANGUAGE: 'text-bg-success-subtle text-success-emphasis',
      LAB_PRACTICAL: 'text-bg-warning-subtle text-warning-emphasis',
      ELECTIVE: 'text-bg-info-subtle text-info-emphasis',
      SEC_SKILL: 'text-bg-secondary-subtle text-secondary-emphasis',
      AECC: 'text-bg-light border text-dark',
      PROJECT: 'text-bg-danger-subtle text-danger-emphasis',
    }[String(t || 'CORE').toUpperCase()] || 'text-bg-light border text-dark');

    const renderStreamsSubTab = () => {
      const cohorts = ov.college_cohorts || [];
      const streamObj = mode === 'PU' ? (cat.pu_streams || {}) : (cat.degree_programs || {});
      const streamKeys = Object.keys(streamObj);
      const selStream = streamObj[state.collegeCatalogStream] ? state.collegeCatalogStream : (streamKeys[0] || '');
      state.collegeCatalogStream = selStream;
      const activeStreamData = streamObj[selStream] || { label: '', combinations: {} };
      const combEntries = Object.entries(activeStreamData.combinations || {});

      return `
        <div class="row g-4">
          <div class="col-lg-5 d-flex flex-column gap-3">
            <div class="card border-0 shadow-sm rounded-4">
              <div class="card-header bg-white py-3 d-flex justify-content-between align-items-center">
                <span class="fw-bold small text-uppercase text-muted"><i class="bi bi-collection-fill text-primary me-1"></i>Campus PU &amp; Degree Batches (${cohorts.length})</span>
                ${mgmt ? `<button type="button" id="btn-open-college-cohort" class="btn btn-primary btn-sm fw-semibold"><i class="bi bi-plus-lg me-1"></i>New Batch</button>` : ''}
              </div>
              <div class="card-body">
                ${cohorts.length === 0 ? `
                  <div class="text-center py-4 text-muted small">
                    No PU or Degree stream batches created yet.${mgmt ? ' Click <strong>New Batch</strong> to provision 1st/2nd PUC or UG Semester batches with stream subjects.' : ''}
                  </div>
                ` : `<div class="d-grid gap-2">
                  ${cohorts.map((c) => {
                    const isCur = c.label === state.activeGrade;
                    return `
                      <div class="p-2 px-3 rounded-3 border ${isCur ? 'border-primary bg-primary-subtle' : 'bg-light'} d-flex justify-content-between align-items-center gap-2">
                        <div class="min-w-0">
                          <div class="d-flex align-items-center gap-2">
                            ${cohortBadge(c)}
                            <span class="fw-bold small text-dark text-truncate">${esc(c.label)}</span>
                          </div>
                          <div class="text-muted" style="font-size: 0.74rem;">
                            ${esc(c.stream || 'Stream')} ${c.combination ? `• ${esc(c.combination)}` : ''} ${c.semester_no ? `• Sem ${c.semester_no}` : ''}
                          </div>
                        </div>
                        <button type="button" class="btn btn-sm ${isCur ? 'btn-primary' : 'btn-outline-primary'} fw-semibold btn-switch-college-cohort" data-grade="${esc(c.label)}" ${isCur ? 'disabled' : ''}>
                          ${isCur ? 'Active' : 'Open'}
                        </button>
                      </div>`;
                  }).join('')}
                </div>`}
              </div>
            </div>

            <div class="card border-0 shadow-sm rounded-4">
              <div class="card-header bg-white py-3 d-flex justify-content-between align-items-center">
                <span class="fw-bold small text-uppercase text-muted"><i class="bi bi-book-fill text-success me-1"></i>Active Batch Subjects: ${esc(state.activeGrade)}</span>
                <span class="badge text-bg-light border text-dark">${(ov.subjects || []).length} Subjects • ${sum.total_credits || 0} Cr</span>
              </div>
              <div class="table-responsive">
                <table class="table table-sm align-middle mb-0 small">
                  <thead class="table-light">
                    <tr><th>Code / Subject</th><th>Type</th><th class="text-center">IA/SEE</th><th class="text-end">Cr</th></tr>
                  </thead>
                  <tbody>
                    ${(ov.subjects || []).length === 0 ? `
                      <tr><td colspan="4" class="text-center py-4 text-muted">No subjects configured yet. Apply a stream from the catalog on the right.</td></tr>
                    ` : (ov.subjects || []).map((s) => `
                      <tr>
                        <td>
                          <div class="fw-semibold text-dark">${esc(s.name)}</div>
                          ${s.subject_code ? `<span class="font-monospace text-muted" style="font-size:0.7rem;">${esc(s.subject_code)}</span>` : ''}
                        </td>
                        <td><span class="badge ${subTypeBadge(s.subject_type)}" style="font-size:0.66rem;">${esc(String(s.subject_type || 'CORE').replace('_', ' '))}</span></td>
                        <td class="text-center font-monospace">${s.internal_max || 0}/${s.external_max || s.default_total_marks}</td>
                        <td class="text-end fw-bold">${s.credits || 0}</td>
                      </tr>`).join('')}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <div class="col-lg-7">
            <div class="card border-0 shadow-sm rounded-4 h-100">
              <div class="card-header bg-white py-3 d-flex flex-wrap justify-content-between align-items-center gap-2">
                <div>
                  <div class="fw-bold small text-uppercase text-muted"><i class="bi bi-journal-bookmark-fill text-info me-1"></i>Stream &amp; Program Subject Catalog</div>
                  <div class="small text-muted">Explore curated Indian PU &amp; UG CBCS subjects across every stream</div>
                </div>
                <div class="btn-group btn-group-sm" role="group">
                  ${cg.pu ? `<button type="button" class="btn ${mode === 'PU' ? 'btn-primary' : 'btn-outline-secondary'} fw-semibold btn-col-cat-mode" data-mode="PU">PU College (11–12)</button>` : ''}
                  ${cg.deg ? `<button type="button" class="btn ${mode === 'DEGREE' ? 'btn-primary' : 'btn-outline-secondary'} fw-semibold btn-col-cat-mode" data-mode="DEGREE">Degree College (UG)</button>` : ''}
                </div>
              </div>
              <div class="card-body">
                <div class="d-flex flex-wrap gap-1 mb-3">
                  ${streamKeys.map((sk) => `
                    <button type="button" class="btn btn-sm ${sk === selStream ? 'btn-dark' : 'btn-light border'} fw-semibold btn-col-cat-stream" data-stream="${esc(sk)}">
                      ${esc(sk)}
                    </button>`).join('')}
                </div>

                <div class="d-grid gap-3">
                  ${combEntries.map(([cKey, cVal]) => {
                    const subsList = mode === 'PU' ? (cVal.subjects || []) : (cVal.sem1_2 || []);
                    const midList = mode === 'DEGREE' ? (cVal.sem3_4 || []) : [];
                    const lateList = mode === 'DEGREE' ? (cVal.sem5_plus || []) : [];
                    return `
                      <div class="p-3 rounded-3 border bg-light">
                        <div class="d-flex flex-wrap justify-content-between align-items-start gap-2 mb-2">
                          <div>
                            <div class="fw-bold text-dark">${esc(mode === 'PU' ? cVal.title : `${selStream} — ${cKey}`)}</div>
                            ${mode === 'PU' && cVal.prep_tracks ? `<div class="small text-muted">Prep Tracks: ${cVal.prep_tracks.map((p) => `<span class="badge text-bg-white border text-secondary me-1">${esc(p)}</span>`).join('')}</div>` : ''}
                          </div>
                          ${mgmt ? `
                            <div class="d-flex flex-wrap gap-1">
                              <button type="button" class="btn btn-outline-primary btn-sm fw-semibold btn-apply-stream-subs"
                                      data-level="${mode}" data-stream="${esc(selStream)}" data-comb="${esc(cKey)}" data-sem="${mode === 'DEGREE' ? '1' : '0'}">
                                <i class="bi bi-magic me-1"></i>Apply to ${esc(state.activeGrade)}
                              </button>
                            </div>` : ''}
                        </div>

                        ${mode === 'PU' ? `
                          <div class="d-flex flex-wrap gap-1">
                            ${subsList.map((s) => `
                              <span class="badge text-bg-white border text-dark px-2 py-1" style="font-size:0.74rem;">
                                <span class="font-monospace text-primary me-1">${esc(s.subject_code)}</span>
                                ${esc(s.name)} <span class="text-muted">(${s.internal_max}+${s.external_max})</span>
                              </span>`).join('')}
                          </div>
                        ` : `
                          <div class="small">
                            <div class="fw-semibold text-muted mb-1">Semesters 1–2 (Foundation):</div>
                            <div class="d-flex flex-wrap gap-1 mb-2">
                              ${subsList.map((s) => `<span class="badge text-bg-white border text-dark">${esc(s.subject_code)} ${esc(s.name)} (${s.credits}Cr)</span>`).join('')}
                            </div>
                            <div class="fw-semibold text-muted mb-1">Semesters 3–4 (Core Intermediate):</div>
                            <div class="d-flex flex-wrap gap-1 mb-2">
                              ${midList.map((s) => `<span class="badge text-bg-white border text-dark">${esc(s.subject_code)} ${esc(s.name)} (${s.credits}Cr)</span>`).join('')}
                            </div>
                            <div class="fw-semibold text-muted mb-1">Semesters 5–6+ (Specialization &amp; Capstone):</div>
                            <div class="d-flex flex-wrap gap-1">
                              ${lateList.map((s) => `<span class="badge text-bg-white border text-dark">${esc(s.subject_code)} ${esc(s.name)} (${s.credits}Cr)</span>`).join('')}
                            </div>
                          </div>
                        `}
                      </div>`;
                  }).join('')}
                </div>
              </div>
            </div>
          </div>
        </div>
      `;
    };

    const renderAcademicsSubTab = () => {
      const tests = ov.tests || [];
      const activeTest = ov.active_test;
      const rows = ov.students || [];
      const scale = cat.ugc_scale || [];

      return `
        <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
          <div class="d-flex flex-wrap align-items-center gap-2">
            <label class="small fw-bold text-muted">Active Exam / Assessment:</label>
            <select id="col-exam-select" class="form-select form-select-sm fw-bold" style="width: auto; min-width: 190px;">
              ${tests.length ? tests.map((t) => `<option value="${t.id}" ${activeTest && t.id === activeTest.id ? 'selected' : ''}>${esc(t.name)}</option>`).join('') : '<option value="">No Assessments Yet</option>'}
            </select>
            ${editable ? `
              <button type="button" id="btn-col-open-marks-grid" class="btn btn-success btn-sm fw-semibold" ${activeTest && rows.length ? '' : 'disabled'}>
                <i class="bi bi-grid-3x3-gap-fill me-1"></i>Excel IA/SEE Grid
              </button>` : ''}
          </div>
          <div class="d-flex flex-wrap gap-1 small">
            ${scale.slice(0, 6).map((sc) => `<span class="badge text-bg-light border text-dark">${esc(sc.grade)}=${sc.point} (${sc.min_pct}%+)</span>`).join('')}
          </div>
        </div>

        <div class="card border-0 shadow-sm rounded-4 overflow-hidden">
          <div class="table-responsive">
            <table class="table table-hover align-middle mb-0 small">
              <thead class="table-light">
                <tr>
                  <th>Roll</th>
                  <th>Student</th>
                  <th>Subject Marks (IA + SEE / Practical)</th>
                  <th>Credits</th>
                  <th>SGPA (10-Pt)</th>
                  <th>Standing / Grade</th>
                  ${editable ? '<th class="text-end">Action</th>' : ''}
                </tr>
              </thead>
              <tbody>
                ${rows.length === 0 ? `
                  <tr><td colspan="${editable ? 7 : 6}" class="text-center py-5 text-muted">No students enrolled in ${esc(state.activeGrade)} yet.</td></tr>
                ` : rows.map((row) => {
                  const r = row.report || {};
                  const showRaw = r.show_raw_marks !== false;
                  return `
                    <tr>
                      <td class="fw-bold font-monospace">${esc(row.roll_no)}</td>
                      <td>
                        <div class="fw-semibold text-dark">${esc(row.full_name)}</div>
                        <div class="text-muted" style="font-size:0.72rem;">${esc(row.record?.stream || ov.active_cohort?.stream || state.activeGrade)}</div>
                      </td>
                      <td>
                        <div class="d-flex flex-wrap gap-1">
                          ${(r.subjects || []).map((s) => `
                            <span class="badge text-bg-light border text-dark">
                              ${esc(s.subject_code || s.subject_name.slice(0, 8))}:
                              ${showRaw && s.entered ? (s.internal_marks != null || s.external_marks != null ? `<span class="font-monospace">${s.internal_marks ?? 0}+${s.external_marks ?? 0}=${s.obtained_marks}</span>` : `<span class="font-monospace">${s.obtained_marks}/${s.total_marks}</span>`) : ''}
                              <strong class="${s.ugc_grade === 'F' ? 'text-danger' : 'text-primary'} ms-1">${esc(s.ugc_grade || s.grade)}</strong>
                            </span>`).join('')}
                        </div>
                      </td>
                      <td class="font-monospace fw-semibold">${r.earned_credits || 0}/${r.total_credits || 0}</td>
                      <td>
                        ${r.sgpa != null ? `<span class="badge text-bg-primary px-2 py-1 fs-6">${r.sgpa}</span>` : '<span class="text-muted">—</span>'}
                      </td>
                      <td>
                        <span class="badge ${gradeBadgeClass(r.overall_grade)}">${esc(r.overall_grade || 'N/A')}</span>
                        <div class="text-muted" style="font-size:0.72rem;">${esc(r.pu_standing || 'Pending')}</div>
                      </td>
                      ${editable ? `
                        <td class="text-end">
                          <button type="button" class="btn btn-primary btn-sm fw-semibold btn-open-marks" data-stu-id="${row.student_id}" ${activeTest ? '' : 'disabled'}>
                            <i class="bi bi-pencil-square me-1"></i>IA / SEE Marks
                          </button>
                        </td>` : ''}
                    </tr>`;
                }).join('')}
              </tbody>
            </table>
          </div>
        </div>
      `;
    };

    const renderComplianceSubTab = () => {
      const rows = ov.students || [];
      const eligBadge = (st) => ({
        ELIGIBLE: 'text-bg-success',
        CONDONATION: 'text-bg-warning',
        SHORTAGE: 'text-bg-danger',
      }[st] || 'text-bg-secondary');

      const htBadge = (st) => ({
        READY: 'text-bg-success-subtle text-success-emphasis border border-success-subtle',
        ISSUED: 'text-bg-success',
        CONDONED: 'text-bg-info',
        CONDONATION_REQ: 'text-bg-warning-subtle text-warning-emphasis border border-warning-subtle',
        HOLD: 'text-bg-danger',
        HOLD_SHORTAGE: 'text-bg-danger-subtle text-danger-emphasis border border-danger-subtle',
      }[st] || 'text-bg-light border text-dark');

      return `
        <div class="card border-0 shadow-sm rounded-4 overflow-hidden">
          <div class="card-header bg-white py-3 d-flex flex-wrap justify-content-between align-items-center gap-2">
            <div>
              <span class="fw-bold small text-uppercase text-muted"><i class="bi bi-shield-check text-success me-1"></i>75% Mandatory Attendance Eligibility, Hall Tickets, Electives &amp; Outcomes</span>
              <div class="small text-muted">≥ 75% Eligible • 65%–74.9% Condonation • &lt; 65% Attendance Shortage Hold</div>
            </div>
          </div>
          <div class="table-responsive">
            <table class="table table-hover align-middle mb-0 small">
              <thead class="table-light">
                <tr>
                  <th>Roll &amp; Student</th>
                  <th>Attendance (75% Rule)</th>
                  <th>Hall Ticket</th>
                  <th>Elective / 2nd Lang / Mentor</th>
                  <th>Project / Prep / Placement</th>
                  <th class="text-end">Actions</th>
                </tr>
              </thead>
              <tbody>
                ${rows.length === 0 ? `
                  <tr><td colspan="6" class="text-center py-5 text-muted">No students enrolled in ${esc(state.activeGrade)} yet.</td></tr>
                ` : rows.map((row) => {
                  const rec = row.record || {};
                  return `
                    <tr>
                      <td>
                        <div class="fw-semibold text-dark"><span class="font-monospace text-muted me-1">#${esc(row.roll_no)}</span>${esc(row.full_name)}</div>
                        <div class="text-muted" style="font-size:0.72rem;">${esc(rec.combination || ov.active_cohort?.combination || state.activeGrade)}</div>
                      </td>
                      <td>
                        <div class="d-flex align-items-center gap-2">
                          <span class="fw-bold font-monospace">${row.attendance_pct}%</span>
                          <span class="badge ${eligBadge(row.attendance_eligibility)}">${esc(row.attendance_eligibility)}</span>
                        </div>
                        <div class="text-muted" style="font-size:0.7rem;">${row.attendance_days} logged day(s)</div>
                      </td>
                      <td>
                        <span class="badge ${htBadge(row.effective_hall_ticket)}">${esc(String(row.effective_hall_ticket || '').replace('_', ' '))}</span>
                      </td>
                      <td>
                        <div>${rec.open_elective ? `<strong>OE:</strong> ${esc(rec.open_elective)}` : '<span class="text-muted">Elective: —</span>'}</div>
                        <div class="text-muted" style="font-size:0.73rem;">
                          ${rec.second_language ? `Lang: ${esc(rec.second_language)} • ` : ''}${rec.mentor_name ? `Mentor: ${esc(rec.mentor_name)}` : 'Mentor: —'}
                        </div>
                      </td>
                      <td>
                        ${rec.exam_prep_track ? `<span class="badge text-bg-info-subtle text-info-emphasis me-1">${esc(rec.exam_prep_track)}</span>` : ''}
                        ${rec.placement_status && rec.placement_status !== 'NOT_APPLICABLE' ? `<span class="badge text-bg-success-subtle text-success-emphasis">${esc(rec.placement_status.replace('_', ' '))}</span>` : ''}
                        ${rec.project_title ? `<div class="text-truncate text-dark mt-1" style="max-width:190px;" title="${esc(rec.project_title)}"><i class="bi bi-folder2-open me-1 text-primary"></i>${esc(rec.project_title)}</div>` : ''}
                        ${rec.internship_org ? `<div class="text-muted" style="font-size:0.72rem;">Intern: ${esc(rec.internship_org)}</div>` : ''}
                      </td>
                      <td class="text-end">
                        <div class="btn-group btn-group-sm">
                          <button type="button" class="btn btn-outline-success btn-preview-hall-ticket" data-stu-id="${row.student_id}" title="Hall Ticket Preview">
                            <i class="bi bi-card-heading me-1"></i>Hall Ticket
                          </button>
                          ${editable ? `
                            <button type="button" class="btn btn-outline-primary btn-edit-college-rec" data-stu-id="${row.student_id}" title="Edit Electives / Outcomes">
                              <i class="bi bi-pencil"></i>
                            </button>` : ''}
                        </div>
                      </td>
                    </tr>`;
                }).join('')}
              </tbody>
            </table>
          </div>
        </div>
      `;
    };

    return `
      <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <div>
          <div class="d-flex flex-wrap align-items-center gap-2">
            <h4 class="fw-bold mb-0">PU &amp; Degree College Workspace</h4>
            <span class="badge text-bg-primary-subtle text-primary-emphasis border border-primary-subtle">${esc(state.activeGrade)}</span>
          </div>
          <div class="small text-muted">Streams, subject catalogs, IA+SEE &amp; SGPA gradebooks, 75% eligibility, hall tickets, electives &amp; placements</div>
        </div>
        <ul class="nav nav-pills bg-white p-1 rounded-3 border">
          ${availableTabs.map((tb) => `
            <li class="nav-item">
              <button type="button" class="nav-link py-1 px-3 small fw-bold btn-college-subtab ${activeSub === tb.id ? 'active' : ''}" data-subtab="${tb.id}">
                <i class="bi ${tb.icon} me-1"></i>${esc(tb.label)}
              </button>
            </li>`).join('')}
        </ul>
      </div>

      <div class="row g-3 mb-4">
        <div class="col-6 col-md-3">
          <div class="card sl-kpi-card"><div class="card-body py-3">
            <div class="small text-muted fw-semibold">PU / Degree Batches</div>
            <div class="fs-4 fw-bold text-primary">${sum.college_cohort_count || 0}</div>
            <div class="small text-muted">${(ov.subjects || []).length} subjects • ${sum.total_credits || 0} credits</div>
          </div></div>
        </div>
        <div class="col-6 col-md-3">
          <div class="card sl-kpi-card"><div class="card-body py-3">
            <div class="small text-muted fw-semibold">75%+ Exam Eligible</div>
            <div class="fs-4 fw-bold text-success">${sum.eligible_count || 0}/${sum.total_students || 0}</div>
            <div class="small text-muted">Board / University criteria</div>
          </div></div>
        </div>
        <div class="col-6 col-md-3">
          <div class="card sl-kpi-card"><div class="card-body py-3">
            <div class="small text-muted fw-semibold">Condonation / Shortage</div>
            <div class="fs-4 fw-bold ${(sum.shortage_count || 0) > 0 ? 'text-danger' : 'text-warning'}">${sum.condonation_count || 0} / ${sum.shortage_count || 0}</div>
            <div class="small text-muted">65–74% / &lt;65% attendance</div>
          </div></div>
        </div>
        <div class="col-6 col-md-3">
          <div class="card sl-kpi-card"><div class="card-body py-3">
            <div class="small text-muted fw-semibold">Batch Average SGPA</div>
            <div class="fs-4 fw-bold text-info">${sum.avg_sgpa != null ? sum.avg_sgpa : '—'}</div>
            <div class="small text-muted">UGC 10-Point CBCS Scale</div>
          </div></div>
        </div>
      </div>

      ${activeSub === 'streams' ? renderStreamsSubTab() : (activeSub === 'academics' ? renderAcademicsSubTab() : renderComplianceSubTab())}
    `;
  }

  function refreshCollegeCohortModalFields() {
    const cat = state.collegeCatalog || { pu_streams: {}, degree_programs: {} };
    const lvl = document.getElementById('cc-level')?.value || 'PU';
    const yearSel = document.getElementById('cc-year-sem');
    const streamSel = document.getElementById('cc-stream');
    const combSel = document.getElementById('cc-combination');
    const langWrap = document.getElementById('cc-lang2-wrap');
    const previewEl = document.getElementById('cc-subjects-preview');

    if (langWrap) langWrap.classList.toggle('d-none', lvl !== 'PU');

    if (yearSel) {
      const curY = yearSel.value;
      if (lvl === 'PU') {
        yearSel.innerHTML = '<option value="1">1st PUC (Class 11)</option><option value="2">2nd PUC (Class 12)</option>';
        if (curY === '1' || curY === '2') yearSel.value = curY;
      } else {
        yearSel.innerHTML = Array.from({ length: 8 }, (_, i) => `<option value="${i + 1}">Semester ${i + 1} (Year ${Math.ceil((i + 1) / 2)})</option>`).join('');
        if (Number(curY) >= 1 && Number(curY) <= 8) yearSel.value = curY;
      }
    }

    const catalogObj = lvl === 'PU' ? (cat.pu_streams || {}) : (cat.degree_programs || {});
    const streams = Object.keys(catalogObj);
    if (streamSel) {
      const prevS = streamSel.value;
      streamSel.innerHTML = streams.map((s) => `<option value="${esc(s)}">${esc(catalogObj[s]?.label || s)}</option>`).join('');
      if (streams.includes(prevS)) streamSel.value = prevS;
    }

    const activeStream = streamSel?.value || streams[0] || '';
    const combsObj = catalogObj[activeStream]?.combinations || {};
    const combs = Object.keys(combsObj);
    if (combSel) {
      const prevC = combSel.value;
      combSel.innerHTML = combs.map((c) => `<option value="${esc(c)}">${esc(lvl === 'PU' ? (combsObj[c]?.title || c) : c)}</option>`).join('');
      if (combs.includes(prevC)) combSel.value = prevC;
    }

    const activeComb = combSel?.value || combs[0] || '';
    const semVal = Number(yearSel?.value || 1);
    let subs = [];
    if (lvl === 'PU') {
      subs = combsObj[activeComb]?.subjects || [];
    } else {
      const band = semVal <= 2 ? 'sem1_2' : (semVal <= 4 ? 'sem3_4' : 'sem5_plus');
      subs = combsObj[activeComb]?.[band] || [];
    }
    if (previewEl) {
      previewEl.innerHTML = subs.length
        ? subs.map((s) => `<span class="badge text-bg-white border text-dark"><span class="font-monospace text-primary me-1">${esc(s.subject_code)}</span>${esc(s.name)} (${s.internal_max}+${s.external_max}${s.credits ? `, ${s.credits}Cr` : ''})</span>`).join('')
        : '<span class="small text-muted">Select a stream and combination to preview subjects.</span>';
    }
  }

  function openCollegeCohortModal() {
    const cg = getCollegeGrants();
    const lvlSel = document.getElementById('cc-level');
    if (lvlSel) {
      const opts = [];
      if (cg.pu) opts.push('<option value="PU">PU College (1st / 2nd PUC)</option>');
      if (cg.deg) opts.push('<option value="DEGREE">Degree College (UG Semesters 1–8)</option>');
      if (!opts.length) opts.push('<option value="PU">PU College</option><option value="DEGREE">Degree College</option>');
      lvlSel.innerHTML = opts.join('');
    }
    document.getElementById('cc-section').value = 'A';
    refreshCollegeCohortModalFields();
    showModal('collegeCohortModal');
  }

  function openCollegeStudentRecordModal(studentId) {
    const row = (state.collegeOverview?.students || []).find((x) => Number(x.student_id) === Number(studentId));
    if (!row) return;
    const rec = row.record || {};
    document.getElementById('csr-student-id').value = String(row.student_id);
    document.getElementById('csr-modal-title').innerHTML = `<i class="bi bi-mortarboard text-primary me-2"></i>${esc(row.full_name)} (#${esc(row.roll_no)})`;
    document.getElementById('csr-modal-subtitle').textContent = `${row.grade} • Attendance: ${row.attendance_pct}% (${row.attendance_eligibility})`;
    document.getElementById('csr-level').value = rec.program_level === 'DEGREE' ? 'DEGREE' : 'PU';
    document.getElementById('csr-lang2').value = rec.second_language || '';
    document.getElementById('csr-hall-ticket').value = rec.hall_ticket_status || 'AUTO';
    document.getElementById('csr-elective').value = rec.open_elective || '';
    document.getElementById('csr-skill').value = rec.skill_course || '';
    document.getElementById('csr-mentor').value = rec.mentor_name || '';
    document.getElementById('csr-prep').value = rec.exam_prep_track || '';
    document.getElementById('csr-project').value = rec.project_title || '';
    document.getElementById('csr-internship').value = rec.internship_org || '';
    document.getElementById('csr-placement').value = rec.placement_status || 'NOT_APPLICABLE';
    document.getElementById('csr-remarks').value = rec.remarks || '';
    showModal('collegeStudentRecordModal');
  }

  function openHallTicketModal(studentId) {
    const ov = state.collegeOverview || {};
    const row = (ov.students || []).find((x) => Number(x.student_id) === Number(studentId));
    if (!row) return;
    const sc = state.school || {};
    const rec = row.record || {};
    const subs = ov.subjects || [];
    const examName = ov.active_test?.name || 'Semester / Annual Board Examination';
    const isCleared = ['READY', 'ISSUED', 'CONDONED'].includes(row.effective_hall_ticket);

    document.getElementById('cht-title').innerHTML = `<i class="bi bi-card-heading text-primary me-2"></i>Hall Ticket — ${esc(row.full_name)}`;
    document.getElementById('cht-body').innerHTML = `
      <div class="border rounded-4 p-4 bg-white">
        <div class="d-flex flex-wrap justify-content-between align-items-start gap-2 border-bottom pb-3 mb-3">
          <div>
            <div class="small text-uppercase fw-bold text-primary">Examination Admit Card / Hall Ticket</div>
            <h5 class="fw-bold mb-0">${esc(sc.name || 'College')}</h5>
            <div class="small text-muted">${esc(sc.branch || '')} • UDISE / Code: <span class="font-monospace">${esc(sc.udise || '—')}</span></div>
          </div>
          <div class="text-end">
            <span class="badge ${isCleared ? 'text-bg-success' : 'text-bg-danger'} px-3 py-2">${esc(String(row.effective_hall_ticket || '').replace('_', ' '))}</span>
            <div class="small text-muted mt-1">Attendance: <strong>${row.attendance_pct}%</strong></div>
          </div>
        </div>
        <div class="row g-2 small mb-3">
          <div class="col-md-6"><strong>Candidate Name:</strong> ${esc(row.full_name)}</div>
          <div class="col-md-6"><strong>Register / Roll No:</strong> <span class="font-monospace fw-bold">${esc(row.roll_no)}</span></div>
          <div class="col-md-6"><strong>Batch / Semester:</strong> ${esc(row.grade)}</div>
          <div class="col-md-6"><strong>Examination:</strong> ${esc(examName)}</div>
          <div class="col-md-6"><strong>Stream / Combination:</strong> ${esc(rec.combination || ov.active_cohort?.combination || '—')}</div>
          <div class="col-md-6"><strong>Elective / 2nd Lang:</strong> ${esc(rec.open_elective || rec.second_language || '—')}</div>
        </div>
        <table class="table table-sm table-bordered small mb-3">
          <thead class="table-light"><tr><th>Code</th><th>Subject / Paper</th><th>Type</th><th class="text-center">Max Marks</th></tr></thead>
          <tbody>
            ${subs.map((s) => `<tr><td class="font-monospace">${esc(s.subject_code || '—')}</td><td class="fw-semibold">${esc(s.name)}</td><td>${esc(s.subject_type || 'CORE')}</td><td class="text-center">${s.default_total_marks}</td></tr>`).join('') || '<tr><td colspan="4" class="text-center text-muted">No subjects listed</td></tr>'}
          </tbody>
        </table>
        <div class="d-flex justify-content-between pt-3 border-top small">
          <div><div class="border-top border-dark pt-1 px-3 fw-bold">Candidate Signature</div></div>
          <div class="text-end"><div class="border-top border-dark pt-1 px-3 fw-bold">Principal / Controller of Exams</div></div>
        </div>
      </div>`;
    showModal('collegeHallTicketModal');
  }


  // ---------- Feature: Monday-Morning Principal Digest (1-Page Printable Weekly Summary) ----------
  async function fetchPrincipalDigest() {
    if (!canManageFees()) return;
    state.digestLoading = true;
    try {
      const qs = new URLSearchParams();
      if (state.school?.id != null) qs.set('school_id', String(state.school.id));
      if (state.digestWeekEnd) qs.set('week_end', state.digestWeekEnd);
      state.principalDigest = await api(`/principal-digest?${qs.toString()}`);
    } catch (err) {
      showToast(err.message || 'Could not compile Principal Digest.', 'danger');
    } finally {
      state.digestLoading = false;
      if (state.activeTab === 'digest') renderView();
    }
  }

  function viewPrincipalDigest() {
    if (!canManageFees()) {
      return '<div class="alert alert-warning rounded-4"><i class="bi bi-shield-lock me-2"></i>Monday-Morning Principal Digest is available for Admin &amp; Management portals only.</div>';
    }
    const d = state.principalDigest;
    if (!d) {
      return `
        <div class="card border-0 shadow-sm rounded-4 p-5 text-center">
          <div class="spinner-border text-primary mx-auto mb-3" role="status"></div>
          <div class="fw-semibold text-muted">Compiling Monday-Morning Principal Digest…</div>
        </div>`;
    }

    const inst = d.institution || {};
    const att = d.attendance_trends || { daily: [] };
    const fees = d.fees_summary || {};
    const lv = d.pending_leaves || { by_role: {}, items: [] };
    const b75 = d.below_75_students || { students: [] };
    const unsub = d.unsubmitted_ia_marks || { items: [] };

    const fmtInr = (v) => `₹${Number(v || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
    const deltaHtml = att.delta_pct != null
      ? `<span class="badge ${att.delta_pct >= 0 ? 'text-bg-success-subtle text-success-emphasis' : 'text-bg-danger-subtle text-danger-emphasis'}">${att.delta_pct >= 0 ? '+' : ''}${att.delta_pct}% vs prior wk</span>`
      : '<span class="text-muted small">No prior-wk data</span>';

    return `
      <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <div>
          <h4 class="fw-bold mb-0"><i class="bi bi-newspaper text-primary me-2"></i>Monday-Morning Principal Digest</h4>
          <div class="small text-muted">Auto-compiled 1-page weekly campus executive summary (${esc(inst.week_start)} to ${esc(inst.week_end)})</div>
        </div>
        <div class="d-flex flex-wrap align-items-center gap-2">
          <div class="input-group input-group-sm" style="width: auto;">
            <span class="input-group-text bg-white small fw-semibold">Week Ending</span>
            <input type="date" id="digest-week-end" class="form-control form-control-sm" value="${esc(state.digestWeekEnd || inst.week_end || todayIso())}" />
          </div>
          <button type="button" id="btn-refresh-digest" class="btn btn-outline-secondary btn-sm fw-semibold">
            <i class="bi bi-arrow-clockwise me-1"></i>Refresh
          </button>
          <button type="button" id="btn-print-digest" class="btn btn-primary btn-sm fw-semibold">
            <i class="bi bi-printer-fill me-1"></i>Print / Save 1-Page PDF
          </button>
        </div>
      </div>

      <div id="principal-digest-sheet" class="card border-0 shadow-sm rounded-4 bg-white p-4">
        <div class="d-flex flex-wrap justify-content-between align-items-start gap-2 border-bottom pb-3 mb-3">
          <div>
            <div class="text-uppercase fw-bold text-primary" style="font-size:0.72rem; letter-spacing:0.06em;">Monday-Morning Executive Brief • ${esc(inst.week_start)} to ${esc(inst.week_end)}</div>
            <h5 class="fw-bold mb-0 text-dark">${esc(inst.name || state.school?.name || 'Institution')}</h5>
            <div class="small text-muted">${esc(inst.branch || '')} • UDISE/Code: <span class="font-monospace">${esc(inst.udise || '—')}</span> • ${inst.total_students || 0} Students • ${inst.total_faculty || 0} ${esc(inst.faculty_plural || 'Faculty')} • ${inst.total_classes || 0} Classes/Batches</div>
          </div>
          <div class="text-end small text-muted">
            <div class="fw-bold text-dark">Generated</div>
            <div>${esc(inst.generated_at || '')}</div>
          </div>
        </div>

        <div class="row g-2 mb-3">
          <div class="col-6 col-lg">
            <div class="p-2 px-3 rounded-3 border bg-light h-100">
              <div class="text-muted fw-semibold" style="font-size:0.72rem;">7-Day Attendance Avg</div>
              <div class="fs-5 fw-bold ${att.week_avg_pct != null && att.week_avg_pct < 75 ? 'text-danger' : 'text-success'}">${att.week_avg_pct != null ? `${att.week_avg_pct}%` : '—'}</div>
              <div style="font-size:0.72rem;">${deltaHtml}</div>
            </div>
          </div>
          <div class="col-6 col-lg">
            <div class="p-2 px-3 rounded-3 border bg-light h-100">
              <div class="text-muted fw-semibold" style="font-size:0.72rem;">Fees Collected (Week / Total)</div>
              <div class="fs-5 fw-bold text-success">${fmtInr(fees.collected_this_week)}</div>
              <div class="text-muted" style="font-size:0.72rem;">Total: <strong>${fmtInr(fees.total_collected)}</strong> (${fees.collection_rate_pct ?? 100}%) • Due: ${fmtInr(fees.total_balance_due)}</div>
            </div>
          </div>
          <div class="col-6 col-lg">
            <div class="p-2 px-3 rounded-3 border bg-light h-100">
              <div class="text-muted fw-semibold" style="font-size:0.72rem;">Pending Leave Approvals</div>
              <div class="fs-5 fw-bold ${(lv.total_pending || 0) > 0 ? 'text-warning' : 'text-success'}">${lv.total_pending || 0}</div>
              <div class="text-muted" style="font-size:0.72rem;">Stu: ${lv.by_role?.student || 0} • Fac: ${lv.by_role?.teacher || 0} • Mgmt: ${lv.by_role?.management || 0}</div>
            </div>
          </div>
          <div class="col-6 col-lg">
            <div class="p-2 px-3 rounded-3 border bg-light h-100">
              <div class="text-muted fw-semibold" style="font-size:0.72rem;">Students Below 75%</div>
              <div class="fs-5 fw-bold ${(b75.count || 0) > 0 ? 'text-danger' : 'text-success'}">${b75.count || 0}</div>
              <div class="text-muted" style="font-size:0.72rem;">Shortage (&lt;65%): ${b75.shortage_count || 0} • Condon.: ${b75.condonation_count || 0}</div>
            </div>
          </div>
          <div class="col-12 col-lg">
            <div class="p-2 px-3 rounded-3 border bg-light h-100">
              <div class="text-muted fw-semibold" style="font-size:0.72rem;">Unsubmitted IA / Exam Marks</div>
              <div class="fs-5 fw-bold ${(unsub.gap_count || 0) > 0 ? 'text-danger' : 'text-success'}">${unsub.gap_count || 0} <span class="fs-6 fw-normal text-muted">subject(s)</span></div>
              <div class="text-muted" style="font-size:0.72rem;">${unsub.total_missing_entries || 0} missing student mark cell(s)</div>
            </div>
          </div>
        </div>

        <div class="border rounded-3 p-3 mb-3">
          <div class="d-flex flex-wrap justify-content-between align-items-center mb-2">
            <span class="fw-bold small text-uppercase text-muted"><i class="bi bi-graph-up-arrow text-primary me-1"></i>1. 7-Day Campus Attendance Trend</span>
            <span class="small text-muted">Faculty Weekly Avg: <strong>${att.faculty_avg_pct != null ? `${att.faculty_avg_pct}%` : 'No logs'}</strong></span>
          </div>
          <div class="row g-2 text-center">
            ${(att.daily || []).map((day) => {
              const pct = day.pct;
              const h = pct != null ? Math.max(10, Math.round(pct)) : 0;
              const barColor = pct == null ? '#e2e8f0' : (pct >= 85 ? '#10b981' : (pct >= 75 ? '#3b82f6' : '#ef4444'));
              return `
                <div class="col">
                  <div class="sl-digest-bar-track">
                    <div class="sl-digest-bar-fill" style="height:${h}%; background:${barColor};" title="${esc(day.date)}: ${pct != null ? `${pct}% (${day.present}P/${day.half_day}H/${day.absent}A)` : 'No logs'}"></div>
                  </div>
                  <div class="fw-bold mt-1" style="font-size:0.76rem;">${pct != null ? `${pct}%` : '—'}</div>
                  <div class="text-muted" style="font-size:0.68rem;">${esc(day.day_label)}</div>
                </div>`;
            }).join('')}
          </div>
        </div>

        <div class="row g-3">
          <div class="col-lg-6 d-flex flex-column gap-3">
            <div class="border rounded-3 overflow-hidden">
              <div class="px-3 py-2 bg-light border-bottom d-flex justify-content-between align-items-center">
                <span class="fw-bold small text-uppercase text-danger"><i class="bi bi-exclamation-octagon me-1"></i>2. Students Dropping Below 75% (${b75.count || 0})</span>
                <span class="small text-muted">Lowest first</span>
              </div>
              <div class="table-responsive">
                <table class="table table-sm align-middle mb-0" style="font-size:0.78rem;">
                  <thead class="table-light"><tr><th>Student</th><th>Batch / Class</th><th class="text-end">Att. %</th><th class="text-end">Status</th></tr></thead>
                  <tbody>
                    ${(b75.students || []).length === 0 ? `
                      <tr><td colspan="4" class="text-center py-3 text-success fw-semibold">All tracked students are at or above 75% attendance.</td></tr>
                    ` : (b75.students || []).slice(0, 12).map((s) => `
                      <tr>
                        <td class="fw-semibold">#${esc(s.roll_no)} ${esc(s.full_name)}</td>
                        <td>${esc(formatClassLabel(s.grade))}</td>
                        <td class="text-end font-monospace fw-bold ${s.band === 'SHORTAGE' ? 'text-danger' : 'text-warning'}">${s.attendance_pct}%</td>
                        <td class="text-end"><span class="badge ${s.band === 'SHORTAGE' ? 'text-bg-danger' : 'text-bg-warning'}">${esc(s.band)}</span></td>
                      </tr>`).join('')}
                  </tbody>
                </table>
              </div>
            </div>

            <div class="border rounded-3 overflow-hidden">
              <div class="px-3 py-2 bg-light border-bottom d-flex justify-content-between align-items-center">
                <span class="fw-bold small text-uppercase text-warning-emphasis"><i class="bi bi-calendar2-check me-1"></i>3. Pending Leave Approvals (${lv.total_pending || 0})</span>
              </div>
              <div class="table-responsive">
                <table class="table table-sm align-middle mb-0" style="font-size:0.78rem;">
                  <thead class="table-light"><tr><th>Applicant</th><th>Role / Type</th><th>Dates</th><th class="text-end">Days</th></tr></thead>
                  <tbody>
                    ${(lv.items || []).length === 0 ? `
                      <tr><td colspan="4" class="text-center py-3 text-success fw-semibold">Zero pending leave approvals.</td></tr>
                    ` : (lv.items || []).slice(0, 8).map((r) => `
                      <tr>
                        <td class="fw-semibold">${esc(r.applicant_name)}</td>
                        <td><span class="badge text-bg-light border text-dark">${esc(r.applicant_role)}</span> ${esc(r.leave_type)}</td>
                        <td class="font-monospace">${esc(r.start_date)}</td>
                        <td class="text-end fw-bold">${r.total_days}d</td>
                      </tr>`).join('')}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <div class="col-lg-6 d-flex flex-column gap-3">
            <div class="border rounded-3 overflow-hidden">
              <div class="px-3 py-2 bg-light border-bottom d-flex justify-content-between align-items-center">
                <span class="fw-bold small text-uppercase text-primary"><i class="bi bi-clipboard2-x me-1"></i>4. Unsubmitted IA / Exam Marks (${unsub.gap_count || 0} Subject Gaps)</span>
              </div>
              <div class="table-responsive">
                <table class="table table-sm align-middle mb-0" style="font-size:0.78rem;">
                  <thead class="table-light"><tr><th>Batch / Exam</th><th>Subject</th><th class="text-end">Entered</th><th class="text-end">Missing</th></tr></thead>
                  <tbody>
                    ${(unsub.items || []).length === 0 ? `
                      <tr><td colspan="4" class="text-center py-3 text-success fw-semibold">All active exam &amp; IA marks have been submitted!</td></tr>
                    ` : (unsub.items || []).slice(0, 12).map((u) => `
                      <tr>
                        <td>
                          <div class="fw-semibold">${esc(formatClassLabel(u.grade))}</div>
                          <div class="text-muted" style="font-size:0.7rem;">${esc(u.test_name)}</div>
                        </td>
                        <td>${u.subject_code ? `<span class="font-monospace text-primary me-1">${esc(u.subject_code)}</span>` : ''}${esc(u.subject_name)}</td>
                        <td class="text-end font-monospace">${u.entered_count}/${u.total_students}</td>
                        <td class="text-end"><span class="badge text-bg-danger">${u.missing_count} pending</span></td>
                      </tr>`).join('')}
                  </tbody>
                </table>
              </div>
            </div>

            <div class="border rounded-3 p-3 bg-light">
              <div class="fw-bold small text-uppercase text-success mb-2"><i class="bi bi-cash-coin me-1"></i>5. Fee Collection Breakdown</div>
              <div class="row g-2 text-center small">
                <div class="col-3"><div class="bg-white rounded-2 border p-2"><div class="text-muted" style="font-size:0.68rem;">Paid</div><div class="fw-bold text-success">${fees.paid_count || 0}</div></div></div>
                <div class="col-3"><div class="bg-white rounded-2 border p-2"><div class="text-muted" style="font-size:0.68rem;">Partial</div><div class="fw-bold text-warning">${fees.partial_count || 0}</div></div></div>
                <div class="col-3"><div class="bg-white rounded-2 border p-2"><div class="text-muted" style="font-size:0.68rem;">Pending</div><div class="fw-bold text-danger">${fees.pending_count || 0}</div></div></div>
                <div class="col-3"><div class="bg-white rounded-2 border p-2"><div class="text-muted" style="font-size:0.68rem;">Waiver</div><div class="fw-bold text-secondary">${fees.waiver_count || 0}</div></div></div>
              </div>
            </div>
          </div>
        </div>

        <div class="d-flex justify-content-between align-items-end pt-3 mt-3 border-top small text-muted">
          <div>ShikshaLite by Rabsen • Confidential Management Weekly Brief</div>
          <div class="text-end"><div class="border-top border-dark pt-1 px-4 fw-bold text-dark">Principal / Head of Institution</div></div>
        </div>
      </div>
    `;
  }

  // ---------- Feature: Excel-Style Keyboard & Copy-Paste Marks Grid Engine ----------
  function getMarksGridColumns(subjects, useSplit) {
    const cols = [];
    subjects.forEach((sub) => {
      const imax = Number(sub.internal_max || 0);
      const tot = Number(sub.default_total_marks || 100);
      const emax = Number(sub.external_max || Math.max(0, tot - imax));
      if (useSplit && imax > 0) {
        cols.push({ kind: 'ia', subject: sub, max: imax, label: 'IA', subLabel: `${sub.subject_code || sub.name.slice(0, 10)}` });
        cols.push({ kind: 'see', subject: sub, max: emax, label: 'SEE', subLabel: `${sub.subject_code || sub.name.slice(0, 10)}` });
      } else {
        cols.push({ kind: 'obt', subject: sub, max: tot, label: `/${tot}`, subLabel: sub.subject_code || sub.name });
      }
    });
    return cols;
  }

  function validateMarksGridCell(inp) {
    const raw = inp.value.trim();
    const maxVal = Number(inp.dataset.max || 100);
    const kind = inp.dataset.kind || 'obt';
    const subName = inp.dataset.subName || 'Subject';
    let errMsg = '';
    if (raw !== '') {
      const num = Number(raw);
      if (Number.isNaN(num)) {
        errMsg = `${subName}: "${raw}" is not a valid number`;
      } else if (num < 0) {
        errMsg = `${subName}: ${kind.toUpperCase()} marks cannot be negative`;
      } else if (num > maxVal) {
        errMsg = `${subName}: ${kind.toUpperCase()} marks (${num}) exceed max ${maxVal}`;
      }
    }
    inp.classList.toggle('mg-invalid', Boolean(errMsg));
    inp.title = errMsg || `Max ${maxVal} (${kind.toUpperCase()})`;
    inp.dataset.error = errMsg;
    return errMsg;
  }

  function refreshMarksGridRowSummary(tr) {
    const rd = state.reportsData || {};
    const subjects = rd.subjects || [];
    let sumObt = 0; let sumTot = 0; let entered = 0;
    let weightedGp = 0; let totalCredits = 0;

    subjects.forEach((sub) => {
      const sid = String(sub.id);
      const tot = Number(sub.default_total_marks || 100);
      const cr = Number(sub.credits || 0);
      const iaInp = tr.querySelector(`.mg-cell[data-sub-id="${sid}"][data-kind="ia"]`);
      const seeInp = tr.querySelector(`.mg-cell[data-sub-id="${sid}"][data-kind="see"]`);
      const obtInp = tr.querySelector(`.mg-cell[data-sub-id="${sid}"][data-kind="obt"]`);

      let obtVal = null;
      if (iaInp && seeInp) {
        const ir = iaInp.value.trim(); const sr = seeInp.value.trim();
        if (ir !== '' || sr !== '') {
          const iv = ir === '' ? 0 : Number(ir);
          const sv = sr === '' ? 0 : Number(sr);
          if (!Number.isNaN(iv) && !Number.isNaN(sv)) obtVal = Math.round((iv + sv) * 100) / 100;
        }
      } else if (obtInp && obtInp.value.trim() !== '') {
        const ov = Number(obtInp.value.trim());
        if (!Number.isNaN(ov)) obtVal = ov;
      }

      if (obtVal !== null) {
        sumObt += obtVal;
        sumTot += tot;
        entered += 1;
        if (cr > 0 && tot > 0) {
          const pct = (obtVal / tot) * 100;
          const gp = pct >= 90 ? 10 : pct >= 80 ? 9 : pct >= 70 ? 8 : pct >= 60 ? 7 : pct >= 55 ? 6 : pct >= 50 ? 5 : pct >= 40 ? 4 : 0;
          totalCredits += cr;
          weightedGp += cr * gp;
        }
      }
    });

    const pctEl = tr.querySelector('.mg-row-total');
    const grdEl = tr.querySelector('.mg-row-grade');
    const ovPct = sumTot > 0 ? Math.round((sumObt / sumTot) * 1000) / 10 : null;
    const ovG = computeGrade(ovPct);
    const sgpa = totalCredits > 0 ? (Math.round((weightedGp / totalCredits) * 100) / 100) : null;
    if (pctEl) pctEl.textContent = entered > 0 ? `${sumObt}/${sumTot} (${ovPct}%)${sgpa != null ? ` • SGPA ${sgpa}` : ''}` : '—';
    if (grdEl) {
      grdEl.className = `badge mg-row-grade ${gradeBadgeClass(ovG)}`;
      grdEl.textContent = ovG;
    }
  }

  function refreshMarksGridStatus() {
    const allCells = Array.from(document.querySelectorAll('#mg-grid-tbody .mg-cell'));
    const invalidCells = allCells.filter((el) => Boolean(el.dataset.error));
    const dirtyCount = Object.keys(state.marksGridDirtyKeys || {}).length;

    const dirtyBadge = document.getElementById('mg-dirty-badge');
    const errBadge = document.getElementById('mg-error-badge');
    const jumpBtn = document.getElementById('btn-mg-jump-error');
    const alertEl = document.getElementById('mg-inline-alert');
    const saveBtn = document.getElementById('btn-mg-save-all');

    if (dirtyBadge) {
      dirtyBadge.textContent = `${dirtyCount} edited`;
      dirtyBadge.classList.toggle('d-none', dirtyCount === 0);
    }
    if (errBadge) {
      errBadge.textContent = `${invalidCells.length} invalid`;
      errBadge.classList.toggle('d-none', invalidCells.length === 0);
    }
    if (jumpBtn) jumpBtn.classList.toggle('d-none', invalidCells.length === 0);
    if (saveBtn) saveBtn.disabled = invalidCells.length > 0;
    if (alertEl) {
      if (invalidCells.length > 0) {
        const previewErrs = invalidCells.slice(0, 3).map((c) => `<li>${esc(c.dataset.stuName || '')}: ${esc(c.dataset.error)}</li>`).join('');
        alertEl.innerHTML = `<div class="fw-bold mb-1"><i class="bi bi-exclamation-octagon me-1"></i>Fix ${invalidCells.length} invalid mark cell(s) highlighted in red before saving:</div><ul class="mb-0 ps-3">${previewErrs}${invalidCells.length > 3 ? `<li>…and ${invalidCells.length - 3} more</li>` : ''}</ul>`;
        alertEl.classList.remove('d-none');
      } else {
        alertEl.classList.add('d-none');
      }
    }
  }

  function renderMarksGridModalBody() {
    const rd = state.reportsData || {};
    const activeTest = rd.active_test;
    const subjects = rd.subjects || [];
    const reports = rd.reports || [];
    if (!activeTest) return;

    const hasSplitSubjects = subjects.some((s) => Number(s.internal_max || 0) > 0);
    const modeWrap = document.getElementById('mg-mode-toggle-wrap');
    if (modeWrap) modeWrap.classList.toggle('d-none', !hasSplitSubjects);

    const useSplit = hasSplitSubjects && (state.marksGridMode === 'split' || (state.marksGridMode === 'auto' && (getCollegeGrants().acad || isCollegeInstitution())));
    if (modeWrap) {
      modeWrap.querySelectorAll('.btn-mg-mode').forEach((b) => {
        const active = (b.dataset.mode === 'split') === useSplit;
        b.classList.toggle('btn-primary', active);
        b.classList.toggle('btn-outline-primary', !active);
      });
    }

    document.getElementById('mg-modal-title').innerHTML = `<i class="bi bi-grid-3x3-gap-fill text-primary me-2"></i>Excel Marks Grid — ${esc(activeTest.name)}`;
    document.getElementById('mg-modal-subtitle').textContent = `${formatClassLabel(state.activeGrade)} • ${reports.length} Students × ${subjects.length} Subjects • Enter/Arrows navigate • Ctrl+V pastes directly from Excel or Google Sheets`;

    const cols = getMarksGridColumns(subjects, useSplit);
    const thead = document.getElementById('mg-grid-thead');
    const tbody = document.getElementById('mg-grid-tbody');
    if (!thead || !tbody) return;

    if (useSplit) {
      thead.innerHTML = `
        <tr>
          <th rowspan="2" class="sl-mg-sticky-col" style="min-width: 175px;">Student (Roll)</th>
          ${subjects.map((s) => {
            const imax = Number(s.internal_max || 0);
            const tot = Number(s.default_total_marks || 100);
            return imax > 0
              ? `<th colspan="2" class="text-center bg-primary-subtle text-primary-emphasis">${esc(s.subject_code || s.name)}<div class="fw-normal" style="font-size:0.68rem;">${esc(s.name.slice(0, 22))}</div></th>`
              : `<th rowspan="2" class="text-center">${esc(s.name)}<div class="text-muted fw-normal" style="font-size:0.68rem;">Max ${tot}</div></th>`;
          }).join('')}
          <th rowspan="2" class="text-end" style="min-width:130px;">Total / SGPA</th>
          <th rowspan="2" class="text-center" style="width:65px;">Grade</th>
        </tr>
        <tr>
          ${subjects.filter((s) => Number(s.internal_max || 0) > 0).map((s) => {
            const imax = Number(s.internal_max || 0);
            const emax = Number(s.external_max || Math.max(0, Number(s.default_total_marks || 100) - imax));
            return `<th class="text-center text-muted" style="font-size:0.7rem;">IA /${imax}</th><th class="text-center text-muted" style="font-size:0.7rem;">SEE /${emax}</th>`;
          }).join('')}
        </tr>`;
    } else {
      thead.innerHTML = `
        <tr>
          <th class="sl-mg-sticky-col" style="min-width: 175px;">Student (Roll)</th>
          ${cols.map((c) => `<th class="text-center">${esc(c.subject.subject_code || c.subject.name)}<div class="text-muted fw-normal" style="font-size:0.68rem;">Max ${c.max}</div></th>`).join('')}
          <th class="text-end" style="min-width:130px;">Total / %</th>
          <th class="text-center" style="width:65px;">Grade</th>
        </tr>`;
    }

    state.marksGridDirtyKeys = {};
    tbody.innerHTML = reports.map((rep, rIdx) => {
      const subMap = new Map((rep.subjects || []).map((x) => [Number(x.subject_id), x]));
      return `
        <tr data-row-idx="${rIdx}" data-stu-id="${rep.student_id}">
          <td class="sl-mg-sticky-col fw-semibold text-nowrap">
            <span class="font-monospace text-muted me-1">#${esc(rep.roll_no)}</span>${esc(rep.full_name)}
          </td>
          ${cols.map((c, cIdx) => {
            const entry = subMap.get(Number(c.subject.id)) || {};
            let initVal = '';
            if (c.kind === 'ia') {
              initVal = entry.internal_marks !== null && entry.internal_marks !== undefined ? String(entry.internal_marks) : '';
            } else if (c.kind === 'see') {
              initVal = entry.external_marks !== null && entry.external_marks !== undefined
                ? String(entry.external_marks)
                : (entry.entered && entry.internal_marks == null && entry.obtained_marks != null ? String(entry.obtained_marks) : '');
            } else {
              initVal = entry.entered && entry.obtained_marks !== null && entry.obtained_marks !== undefined ? String(entry.obtained_marks) : '';
            }
            return `
              <td class="p-1 text-center">
                <input type="text" inputmode="decimal"
                       class="form-control form-control-sm mg-cell"
                       data-r="${rIdx}" data-c="${cIdx}"
                       data-stu-id="${rep.student_id}" data-stu-name="${esc(rep.full_name)}"
                       data-sub-id="${c.subject.id}" data-sub-name="${esc(c.subject.name)}"
                       data-kind="${c.kind}" data-max="${c.max}" data-total-max="${Number(c.subject.default_total_marks || 100)}"
                       data-orig="${esc(initVal)}"
                       value="${esc(initVal)}"
                       placeholder="—" />
              </td>`;
          }).join('')}
          <td class="text-end font-monospace small mg-row-total">—</td>
          <td class="text-center"><span class="badge mg-row-grade text-bg-secondary">N/A</span></td>
        </tr>`;
    }).join('');

    const totalRows = reports.length;
    const totalCols = cols.length;
    const focusCell = (r, c) => {
      const target = tbody.querySelector(`.mg-cell[data-r="${r}"][data-c="${c}"]`);
      if (target) {
        target.focus();
        target.select();
      }
    };

    const handleCellChange = (inp) => {
      validateMarksGridCell(inp);
      const key = `${inp.dataset.stuId}:${inp.dataset.subId}`;
      const rowEl = inp.closest('tr');
      const changed = inp.value.trim() !== (inp.dataset.orig || '');
      inp.classList.toggle('mg-dirty', changed);
      if (changed) state.marksGridDirtyKeys[key] = true;
      else {
        const pairInputs = Array.from(rowEl.querySelectorAll(`.mg-cell[data-sub-id="${inp.dataset.subId}"]`));
        if (pairInputs.every((p) => p.value.trim() === (p.dataset.orig || ''))) {
          delete state.marksGridDirtyKeys[key];
        }
      }
      if (rowEl) refreshMarksGridRowSummary(rowEl);
      refreshMarksGridStatus();
    };

    tbody.querySelectorAll('tr').forEach((tr) => refreshMarksGridRowSummary(tr));
    tbody.querySelectorAll('.mg-cell').forEach((inp) => {
      validateMarksGridCell(inp);
      inp.addEventListener('focus', () => inp.select());
      inp.addEventListener('input', () => handleCellChange(inp));

      inp.addEventListener('keydown', (ev) => {
        const r = Number(inp.dataset.r);
        const c = Number(inp.dataset.c);
        if (ev.key === 'Enter') {
          ev.preventDefault();
          const nextR = ev.shiftKey ? Math.max(0, r - 1) : Math.min(totalRows - 1, r + 1);
          focusCell(nextR, c);
        } else if (ev.key === 'ArrowDown') {
          ev.preventDefault();
          if (r + 1 < totalRows) focusCell(r + 1, c);
        } else if (ev.key === 'ArrowUp') {
          ev.preventDefault();
          if (r - 1 >= 0) focusCell(r - 1, c);
        } else if (ev.key === 'ArrowRight') {
          const atEnd = inp.selectionStart === inp.value.length && inp.selectionEnd === inp.value.length;
          const allSel = inp.selectionStart === 0 && inp.selectionEnd === inp.value.length;
          if ((atEnd || allSel) && c + 1 < totalCols) {
            ev.preventDefault();
            focusCell(r, c + 1);
          }
        } else if (ev.key === 'ArrowLeft') {
          const atStart = inp.selectionStart === 0 && inp.selectionEnd === 0;
          const allSel = inp.selectionStart === 0 && inp.selectionEnd === inp.value.length;
          if ((atStart || allSel) && c - 1 >= 0) {
            ev.preventDefault();
            focusCell(r, c - 1);
          }
        }
      });

      inp.addEventListener('paste', (ev) => {
        const clip = (ev.clipboardData || window.clipboardData)?.getData('text') || '';
        if (!clip.includes('\n') && !clip.includes('\t')) return;
        ev.preventDefault();
        const startR = Number(inp.dataset.r);
        const startC = Number(inp.dataset.c);
        const lines = clip.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
        if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();

        let pastedCount = 0;
        let invalidCount = 0;
        const touchedRows = new Set();

        lines.forEach((line, rOff) => {
          const parts = line.split('\t');
          parts.forEach((cellRaw, cOff) => {
            const target = tbody.querySelector(`.mg-cell[data-r="${startR + rOff}"][data-c="${startC + cOff}"]`);
            if (!target) return;
            const cleaned = cellRaw.trim();
            target.value = (cleaned === '-' || cleaned.toUpperCase() === 'N/A' || cleaned.toUpperCase() === 'AB') ? '' : cleaned;
            const err = validateMarksGridCell(target);
            if (err) invalidCount += 1;
            const key = `${target.dataset.stuId}:${target.dataset.subId}`;
            const isChg = target.value.trim() !== (target.dataset.orig || '');
            target.classList.toggle('mg-dirty', isChg);
            if (isChg) state.marksGridDirtyKeys[key] = true;
            touchedRows.add(target.closest('tr'));
            pastedCount += 1;
          });
        });

        touchedRows.forEach((tr) => { if (tr) refreshMarksGridRowSummary(tr); });
        refreshMarksGridStatus();
        showToast(
          invalidCount > 0
            ? `Pasted ${pastedCount} cell(s) from Excel/Sheets — ${invalidCount} invalid cell(s) highlighted in red`
            : `Pasted ${pastedCount} cell(s) directly from Excel/Sheets!`,
          invalidCount > 0 ? 'warning' : 'success'
        );
      });
    });

    refreshMarksGridStatus();
  }

  function openMarksGridModal(forceMode = null) {
    if (!canEditStaff()) return;
    if (!state.reportsData?.active_test) {
      showToast('Create or select an Exam / Test first.', 'warning');
      return;
    }
    if (forceMode) state.marksGridMode = forceMode;
    renderMarksGridModalBody();
    showModal('marksGridModal');
    setTimeout(() => {
      const first = document.querySelector('#mg-grid-tbody .mg-cell');
      if (first) { first.focus(); first.select(); }
    }, 220);
  }

  function openNoticeModal(existing = null) {
    const isEdit = Boolean(existing);
    document.getElementById('notice-edit-id').value = isEdit ? String(existing.id) : '';
    document.getElementById('notice-modal-title').innerHTML = `<i class="bi bi-megaphone text-danger me-2"></i>${isEdit ? 'Edit Notice & Schedule' : 'Publish / Schedule Notice'}`;
    document.getElementById('btn-submit-notice').textContent = isEdit ? 'Save Notice Changes' : 'Publish Notice';
    document.getElementById('notice-category').value = isEdit ? (existing.category || 'ANNOUNCEMENT') : 'ANNOUNCEMENT';
    document.getElementById('notice-pinned').checked = isEdit ? Boolean(existing.pinned) : false;
    document.getElementById('notice-title').value = isEdit ? (existing.title || '') : '';
    document.getElementById('notice-body').value = isEdit ? (existing.body || '') : '';
    const toLocalInput = (val) => {
      const s = String(val || '').trim().replace(' ', 'T');
      if (!s) return '';
      return s.length === 10 ? `${s}T09:00` : s.slice(0, 16);
    };
    document.getElementById('notice-publish-at').value = isEdit ? toLocalInput(existing.publish_at) : '';
    document.getElementById('notice-expires-at').value = isEdit ? toLocalInput(existing.expires_at) : '';
    showModal('addNoticeModal');
  }

  function viewSchedule() {
    const days = state.schedule.days || ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];
    const periods = state.schedule.periods || [];
    const slots = state.schedule.slots || [];
    const schTeachers = state.schedule.teachers || state.teachers || [];
    const activeTid = state.schedule.active_teacher?.id || state.activeScheduleTeacherId || schTeachers[0]?.id || '';
    const canManage = canEditAdminOrMgmt();
    const canImport = canManage || (state.session?.role === 'teacher' && state.school?.role_permissions?.teacher?.sections?.schedule === 'edit');
    const maxSlotP = slots.reduce((mx, s) => Math.max(mx, Number(s.period_no) || 0), 6);
    const visiblePeriods = periods.filter((p) => p.period_no <= Math.max(6, Math.min(10, maxSlotP)));
    const map = {};
    slots.forEach((s) => { map[`${s.day_of_week}::${s.period_no}`] = s; });

    return `
      <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
        <div>
          <h4 class="fw-bold mb-0">Weekly Schedule</h4>
          <div class="small text-muted">${esc(state.schedule.active_teacher?.full_name || 'Faculty Timetable')} • Mon–Sat</div>
        </div>
        <div class="d-flex flex-wrap align-items-center gap-2">
          ${canManage && schTeachers.length ? `
            <select id="sch-teacher-select" class="form-select form-select-sm fw-semibold" style="width: auto; min-width: 190px;">
              ${schTeachers.map((t) => `<option value="${t.id}" ${Number(t.id) === Number(activeTid) ? 'selected' : ''}>${esc(t.emp_code ? `${t.emp_code} — ` : '')}${esc(t.full_name)}</option>`).join('')}
            </select>` : ''}
          ${canImport ? `
            <button type="button" id="btn-open-bulk-schedule" class="btn btn-outline-primary btn-sm fw-semibold">
              <i class="bi bi-file-earmark-arrow-up me-1"></i>Import Schedule CSV
            </button>` : ''}
          <span class="badge text-bg-primary-subtle text-primary-emphasis px-3 py-2">
            Today: ${esc(state.schedule.today_day || 'MONDAY')}
          </span>
        </div>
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
              ${visiblePeriods.map((p) => `
                <tr>
                  <td class="fw-bold bg-light">
                    <div>P${p.period_no}</div>
                    <div class="text-muted font-monospace" style="font-size: 0.7rem;">${esc(p.start_time)}–${esc(p.end_time)}</div>
                  </td>
                  ${days.map((d) => {
                    const sl = map[`${d}::${p.period_no}`];
                    if (!sl) return '<td class="text-muted">—</td>';
                    const cls = sl.slot_type === 'FREE'
                      ? 'bg-light text-muted'
                      : sl.slot_type === 'LAB'
                        ? 'bg-info-subtle'
                        : sl.slot_type === 'DUTY' || sl.slot_type === 'ACTIVITY'
                          ? 'bg-warning-subtle'
                          : 'bg-primary-subtle';
                    return `<td class="${cls}">
                      <div class="fw-bold text-dark">${esc(sl.subject)}</div>
                      <div class="d-flex flex-wrap justify-content-center gap-1 mt-1">
                        ${sl.grade ? `<span class="badge text-bg-light border text-dark">${esc(sl.grade)}</span>` : ''}
                        ${sl.room ? `<span class="badge text-bg-white border text-muted">${esc(sl.room)}</span>` : ''}
                      </div>
                    </td>`;
                  }).join('')}
                </tr>`).join('')}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  // ---------- Modal Openers & Live Updaters ----------
  function openStudentDetailsModal(stu = null) {
    const editable = canEditStaff();
    const isEdit = Boolean(stu);
    document.getElementById('sd-student-id').value = isEdit ? String(stu.id) : '';
    document.getElementById('stu-modal-title').innerHTML = `<i class="bi bi-person-vcard text-primary me-2"></i>${isEdit ? (editable ? 'Edit Student Profile' : 'Student Profile') : 'Add New Student'}`;
    const showStuPhone = isCollegeInstitution() || getEducationLevel() === 'COMPOSITE' || Boolean(isEdit && stu.student_phone);
    document.getElementById('stu-modal-subtitle').textContent = isEdit
      ? `Roll #${stu.roll_no} • ${formatClassLabel(stu.grade)}`
      : `Adding to ${formatClassLabel(state.activeGrade)}`;
    document.getElementById('sd-student-phone-wrap')?.classList.toggle('d-none', !showStuPhone);
    const emailLbl = document.getElementById('sd-email-label');
    if (emailLbl) emailLbl.textContent = showStuPhone ? 'Student Email Address' : 'Student Login Email';

    const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = v ?? ''; };
    setVal('sd-roll', isEdit ? stu.roll_no : String(state.students.length + 1).padStart(2, '0'));
    setVal('sd-name', isEdit ? stu.full_name : '');
    setVal('sd-grade', isEdit ? stu.grade : state.activeGrade);
    setVal('sd-admission-date', isEdit ? stu.admission_date : todayIso());
    setVal('sd-dob', isEdit ? stu.dob : '');
    setVal('sd-student-phone', isEdit ? stu.student_phone : '');
    setVal('sd-email', isEdit ? stu.email : '');
    setVal('sd-parent-email', isEdit ? stu.parent_email : '');
    setVal('sd-father-name', isEdit ? stu.father_name : '');
    setVal('sd-father-phone', isEdit ? stu.father_phone : '');
    setVal('sd-father-occ', isEdit ? stu.father_occupation : '');
    setVal('sd-mother-name', isEdit ? stu.mother_name : '');
    setVal('sd-mother-phone', isEdit ? stu.mother_phone : '');
    setVal('sd-mother-occ', isEdit ? stu.mother_occupation : '');
    setVal('sd-guardian-name', isEdit ? stu.guardian_name : '');
    setVal('sd-guardian-rel', isEdit ? stu.guardian_relation : '');
    setVal('sd-guardian-phone', isEdit ? stu.guardian_phone : '');
    setVal('sd-addr1', isEdit ? stu.address_line1 : '');
    setVal('sd-addr2', isEdit ? stu.address_line2 : '');
    setVal('sd-city', isEdit ? stu.city : '');
    setVal('sd-state', isEdit ? stu.state : '');
    setVal('sd-pincode', isEdit ? stu.pincode : '');
    setVal('sd-commute-mode', isEdit ? stu.commute_mode : '');
    setVal('sd-commute-details', isEdit ? stu.commute_details : '');

    // Toggle read-only inputs for student view
    const form = document.getElementById('form-student-details');
    form.querySelectorAll('input:not([type="hidden"]):not([type="file"]), select').forEach((inp) => {
      inp.disabled = !editable;
    });
    document.getElementById('btn-save-student-details').classList.toggle('d-none', !editable);

    const photoSec = document.getElementById('sd-photo-section');
    const photoWrap = document.getElementById('sd-photo-preview-wrap');
    if (isEdit && editable) {
      photoSec.classList.remove('d-none');
      document.getElementById('sd-photo-file').value = '';
      photoWrap.innerHTML = stu.has_photo
        ? '<span class="badge text-bg-success"><i class="bi bi-check-circle me-1"></i>Passport photo on file (visible in Student View)</span>'
        : '<span class="text-muted">No passport photo uploaded yet</span>';
    } else {
      photoSec.classList.add('d-none');
    }

    showModal('studentDetailsModal');
  }

  function updateMarksLiveSummary() {
    const rows = document.querySelectorAll('#marks-subjects-tbody tr');
    let sumObt = 0; let sumTot = 0; let entered = 0;
    rows.forEach((tr) => {
      const iaEl = tr.querySelector('.inp-mark-ia');
      const seeEl = tr.querySelector('.inp-mark-see');
      const obtEl = tr.querySelector('.inp-mark-obt');
      let obtStr = obtEl?.value?.trim() ?? '';
      if (iaEl && seeEl) {
        const iaRaw = iaEl.value.trim();
        const seeRaw = seeEl.value.trim();
        if (iaRaw !== '' || seeRaw !== '') {
          const calc = Math.round(((Number(iaRaw || 0) + Number(seeRaw || 0)) * 100)) / 100;
          if (obtEl) obtEl.value = String(calc);
          obtStr = String(calc);
        } else if (obtEl) {
          obtEl.value = '';
          obtStr = '';
        }
      }
      const totVal = Number(tr.querySelector('.inp-mark-tot')?.value || 100);
      const grdEl = tr.querySelector('.mark-row-grade');
      if (obtStr !== '' && !Number.isNaN(Number(obtStr)) && totVal > 0) {
        const obtVal = Number(obtStr);
        const pct = (obtVal / totVal) * 100;
        const g = computeGrade(pct);
        sumObt += obtVal;
        sumTot += totVal;
        entered += 1;
        if (grdEl) {
          grdEl.className = `badge mark-row-grade ${gradeBadgeClass(g)}`;
          grdEl.textContent = g;
        }
      } else if (grdEl) {
        grdEl.className = 'badge mark-row-grade text-bg-secondary';
        grdEl.textContent = 'N/A';
      }
    });
    const ovPct = sumTot > 0 ? Math.round((sumObt / sumTot) * 1000) / 10 : null;
    const ovG = computeGrade(ovPct);
    document.getElementById('marks-live-total').textContent = entered > 0 ? `${sumObt} / ${sumTot} (${ovPct}%)` : 'No marks entered yet';
    const liveBadge = document.getElementById('marks-live-grade');
    liveBadge.className = `badge fs-5 px-3 py-2 ${gradeBadgeClass(ovG)}`;
    liveBadge.textContent = ovG;
  }

  function openEditMarksModal(studentId) {
    const rd = state.reportsData || {};
    const activeTest = rd.active_test;
    const rep = (rd.reports || []).find((r) => Number(r.student_id) === Number(studentId));
    if (!activeTest || !rep) return;

    const useSplit = getCollegeGrants().acad && (rep.subjects || []).some((s) => Number(s.internal_max || 0) > 0);
    document.getElementById('marks-student-id').value = String(rep.student_id);
    document.getElementById('marks-test-id').value = String(activeTest.id);
    document.getElementById('marks-modal-title').innerHTML = `<i class="bi bi-pencil-square text-primary me-2"></i>${esc(rep.full_name)} (Roll #${esc(rep.roll_no)})`;
    document.getElementById('marks-modal-subtitle').textContent = `${activeTest.name} • ${rep.grade}${useSplit ? ' • Internal (IA/Practical) + External (SEE/Theory)' : ''}`;
    document.getElementById('marks-remark').value = rep.remark || '';

    const thead = document.getElementById('marks-subjects-thead');
    if (thead) {
      thead.innerHTML = useSplit
        ? '<tr><th>Subject</th><th style="width:95px;">IA / Lab</th><th style="width:95px;">SEE / Theory</th><th style="width:95px;">Total Obt.</th><th style="width:90px;">Max</th><th class="text-end" style="width:75px;">Grade</th></tr>'
        : '<tr><th>Subject</th><th style="width:130px;">Obtained</th><th style="width:120px;">Max Marks</th><th class="text-end" style="width:90px;">Grade</th></tr>';
    }

    const tbody = document.getElementById('marks-subjects-tbody');
    tbody.innerHTML = (rep.subjects || []).map((sub) => useSplit ? `
      <tr data-subject-id="${sub.subject_id}">
        <td class="fw-semibold small">${esc(sub.subject_name)}${sub.subject_code ? `<div class="font-monospace text-muted" style="font-size:0.7rem;">${esc(sub.subject_code)} (${sub.internal_max || 0}+${sub.external_max || sub.total_marks})</div>` : ''}</td>
        <td><input type="number" class="form-control form-control-sm inp-mark-ia" min="0" max="${sub.internal_max || sub.total_marks}" step="0.5" value="${sub.internal_marks !== null && sub.internal_marks !== undefined ? sub.internal_marks : ''}" placeholder="IA" /></td>
        <td><input type="number" class="form-control form-control-sm inp-mark-see" min="0" max="${sub.external_max || sub.total_marks}" step="0.5" value="${sub.external_marks !== null && sub.external_marks !== undefined ? sub.external_marks : (sub.entered && sub.internal_marks == null ? sub.obtained_marks : '')}" placeholder="SEE" /></td>
        <td><input type="number" class="form-control form-control-sm inp-mark-obt bg-light" readonly value="${sub.entered && sub.obtained_marks !== null && sub.obtained_marks !== undefined ? sub.obtained_marks : ''}" /></td>
        <td><input type="number" class="form-control form-control-sm inp-mark-tot" min="1" max="1000" step="1" value="${sub.total_marks || 100}" /></td>
        <td class="text-end"><span class="badge mark-row-grade ${gradeBadgeClass(sub.grade)}">${esc(sub.grade)}</span></td>
      </tr>` : `
      <tr data-subject-id="${sub.subject_id}">
        <td class="fw-semibold">${esc(sub.subject_name)}</td>
        <td>
          <input type="number" class="form-control form-control-sm inp-mark-obt" min="0" max="${sub.total_marks || 100}" step="0.5"
                 value="${sub.entered && sub.obtained_marks !== null && sub.obtained_marks !== undefined ? sub.obtained_marks : ''}" placeholder="Blank = N/A" />
        </td>
        <td>
          <input type="number" class="form-control form-control-sm inp-mark-tot" min="1" max="1000" step="1" value="${sub.total_marks || 100}" />
        </td>
        <td class="text-end"><span class="badge mark-row-grade ${gradeBadgeClass(sub.grade)}">${esc(sub.grade)}</span></td>
      </tr>`).join('');

    tbody.querySelectorAll('input').forEach((inp) => inp.addEventListener('input', updateMarksLiveSummary));
    updateMarksLiveSummary();
    showModal('editMarksModal');
  }

  function renderFeeStructureModalBody() {
    const tbody = document.getElementById('fee-structure-tbody');
    if (!tbody) return;
    if (!state.allFeeStructure.length) {
      tbody.innerHTML = '<tr><td colspan="5" class="text-center py-4 text-muted">No fee heads configured yet.</td></tr>';
      return;
    }
    tbody.innerHTML = state.allFeeStructure.map((h) => `
      <tr>
        <td>
          <div class="fw-semibold">${esc(h.name)}</div>
          ${h.mandatory ? '<span class="badge text-bg-primary-subtle text-primary-emphasis">Mandatory</span>' : '<span class="badge text-bg-light border text-secondary">Optional</span>'}
        </td>
        <td><span class="badge text-bg-light border text-dark">${h.grade === 'ALL' ? 'All Classes' : `Class ${esc(h.grade)}`}</span></td>
        <td class="small">${esc(h.frequency)}</td>
        <td class="text-end fw-bold">${formatINR(h.amount)}</td>
        <td class="text-end">
          <button type="button" class="btn btn-outline-danger btn-sm btn-del-fee-head" data-id="${h.id}"><i class="bi bi-trash"></i></button>
        </td>
      </tr>`).join('');

    tbody.querySelectorAll('.btn-del-fee-head').forEach((b) => {
      b.addEventListener('click', async () => {
        try {
          await api(`/fee-structure/${b.dataset.id}`, { method: 'DELETE' });
          showToast('Fee head removed', 'warning');
          await loadAllData();
          renderFeeStructureModalBody();
        } catch (err) { showToast(err.message, 'danger'); }
      });
    });
  }

  function refreshStudentFeeModalUI() {
    const draft = state.feeDraft;
    if (!draft) return;
    const sc = state.school || {};
    const stu = draft.student;
    const isWaiver = document.getElementById('sf-rte-waiver').checked;
    const selectedIds = Array.from(document.querySelectorAll('.sf-head-chk:checked')).map((c) => Number(c.value));
    const selectedHeads = state.feeStructure.filter((h) => selectedIds.includes(Number(h.id)));
    const totalFee = isWaiver ? 0 : selectedHeads.reduce((sum, h) => sum + Number(h.amount || 0), 0);
    const addPay = isWaiver ? 0 : Math.max(0, Number(document.getElementById('sf-new-payment').value || 0));
    const totalPaid = isWaiver ? 0 : Math.round((draft.basePaid + addPay) * 100) / 100;
    const balanceDue = isWaiver ? 0 : Math.max(0, Math.round((totalFee - totalPaid) * 100) / 100);

    document.getElementById('sf-total-display').textContent = formatINR(totalFee);
    document.getElementById('sf-paid-display').textContent = formatINR(totalPaid);
    document.getElementById('sf-balance-display').textContent = formatINR(balanceDue);
    document.getElementById('sf-qr-school-name').textContent = sc.upi_payee_name || sc.short_name || 'School Account';
    document.getElementById('sf-qr-upi-id').textContent = sc.upi_id || 'Configure School UPI ID first';
    document.getElementById('sf-qr-amount-label').textContent = `₹${balanceDue.toFixed(2)}`;

    const qrBox = document.getElementById('sf-qr-box');
    const deepLink = document.getElementById('sf-upi-deep-link');

    if (sc.upi_id && balanceDue > 0) {
      const note = `Fee ${stu.full_name} Roll ${stu.roll_no} Cls ${stu.grade}`.slice(0, 60);
      const upiUrl = `upi://pay?pa=${encodeURIComponent(sc.upi_id)}&pn=${encodeURIComponent(sc.upi_payee_name || sc.short_name || 'School')}&am=${balanceDue.toFixed(2)}&cu=INR&tn=${encodeURIComponent(note)}`;
      state.lastUpiLink = upiUrl;
      qrBox.innerHTML = `<img src="${qrToSvgDataUrl(upiUrl)}" alt="UPI Payment QR Code" />`;
      deepLink.href = upiUrl;
      deepLink.classList.remove('disabled');
    } else {
      state.lastUpiLink = '';
      qrBox.innerHTML = `<span class="small fw-semibold ${balanceDue === 0 ? 'text-success' : 'text-muted'}">${balanceDue === 0 ? '✓ Fully Settled (₹0 Due)' : 'Set School UPI ID to generate QR'}</span>`;
      deepLink.href = '#';
      deepLink.classList.add('disabled');
    }
  }

  function openStudentFeeModal(studentId) {
    const stu = state.students.find((s) => Number(s.id) === Number(studentId));
    if (!stu) return;
    const mgmt = canManageFees();
    const f = normalizeStudentFee(stu);
    state.feeDraft = { student: stu, basePaid: f.paidAmount, payments: [...f.payments] };

    document.getElementById('sf-student-id').value = String(stu.id);
    document.getElementById('sf-modal-title').innerHTML = `<i class="bi bi-qr-code-scan text-success me-2"></i>${esc(stu.full_name)} — Fee &amp; UPI QR`;
    document.getElementById('sf-modal-subtitle').textContent = `Roll #${stu.roll_no} • Class ${stu.grade} • Current Status: ${f.status.replace('_', ' ')}`;

    const rteChk = document.getElementById('sf-rte-waiver');
    rteChk.checked = Boolean(f.rteWaiver);
    rteChk.disabled = !mgmt;

    const listEl = document.getElementById('sf-heads-list');
    if (!state.feeStructure.length) {
      listEl.innerHTML = '<div class="list-group-item small text-muted">No fee heads configured for this class.</div>';
    } else {
      listEl.innerHTML = state.feeStructure.map((h) => {
        const checked = f.selectedItemIds.includes(h.id);
        return `
          <label class="list-group-item d-flex justify-content-between align-items-center py-2">
            <span class="d-flex align-items-center gap-2">
              <input class="form-check-input m-0 sf-head-chk" type="checkbox" value="${h.id}" ${checked ? 'checked' : ''} ${mgmt ? '' : 'disabled'} />
              <span class="small fw-semibold">${esc(h.name)} <span class="text-muted">(${esc(h.frequency)})</span></span>
            </span>
            <span class="badge text-bg-light border text-dark fw-bold">${formatINR(h.amount)}</span>
          </label>`;
      }).join('');
    }

    document.getElementById('sf-new-payment').value = '0';
    document.getElementById('sf-pay-ref').value = '';
    document.getElementById('sf-payment-entry-box').classList.toggle('d-none', !mgmt);
    document.getElementById('btn-save-student-fee').classList.toggle('d-none', !mgmt);

    const histEl = document.getElementById('sf-payments-history');
    if (f.payments.length) {
      histEl.innerHTML = `<div class="fw-bold text-muted mb-1">Recent Payments</div>` +
        f.payments.slice(-4).reverse().map((p) => `
          <div class="d-flex justify-content-between border-bottom py-1">
            <span>${esc(p.date || '')} • <strong>${esc(p.mode || 'UPI')}</strong> ${p.ref ? `<span class="font-monospace text-muted">(${esc(p.ref)})</span>` : ''}</span>
            <span class="text-success fw-bold">${formatINR(p.amount)}</span>
          </div>`).join('');
    } else {
      histEl.innerHTML = '<div class="text-muted">No payments recorded yet.</div>';
    }

    listEl.querySelectorAll('.sf-head-chk').forEach((c) => c.addEventListener('change', refreshStudentFeeModalUI));
    refreshStudentFeeModalUI();
    showModal('studentFeeModal');
  }

  function printCurrentFeeSlip() {
    const draft = state.feeDraft;
    if (!draft) return;
    const stu = draft.student;
    const sc = state.school || {};
    const total = document.getElementById('sf-total-display').textContent;
    const paid = document.getElementById('sf-paid-display').textContent;
    const bal = document.getElementById('sf-balance-display').textContent;
    const qrImg = state.lastUpiLink ? `<img src="${qrToSvgDataUrl(state.lastUpiLink)}" width="160" height="160" />` : '';
    const w = window.open('', '_blank', 'width=520,height=680');
    if (!w) return;
    w.document.write(`<!doctype html><html><head><title>Fee Slip - ${esc(stu.full_name)}</title>
      <style>body{font-family:system-ui,sans-serif;padding:24px;color:#0f172a} .card{border:1px solid #cbd5e1;border-radius:12px;padding:20px} .row{display:flex;justify-content:space-between;margin:8px 0}</style></head>
      <body><div class="card">
        <h3 style="margin:0">${esc(sc.name || 'ShikshaLite School')}</h3>
        <div style="font-size:12px;color:#475569;margin-bottom:14px">UDISE: ${esc(sc.udise || '')} • Date: ${todayIso()}</div>
        <div class="row"><span>Student:</span><strong>${esc(stu.full_name)} (Roll #${esc(stu.roll_no)})</strong></div>
        <div class="row"><span>Class:</span><strong>${esc(stu.grade)}</strong></div><hr/>
        <div class="row"><span>Total Fee:</span><strong>${esc(total)}</strong></div>
        <div class="row"><span>Paid Amount:</span><strong>${esc(paid)}</strong></div>
        <div class="row" style="font-size:18px"><span>Balance Due:</span><strong>${esc(bal)}</strong></div>
        ${qrImg ? `<div style="text-align:center;margin-top:16px">${qrImg}<div style="font-size:12px;margin-top:6px">UPI: ${esc(sc.upi_id || '')} (0% MDR)</div></div>` : ''}
      </div><script>window.onload=function(){window.print();};<\/script></body></html>`);
    w.document.close();
  }


  function openIssueCertModal() {
    const sel = document.getElementById('cert-student-id');
    if (sel) {
      sel.innerHTML = state.students.length
        ? state.students.map((s) => `<option value="${s.id}">#${esc(s.roll_no)} — ${esc(s.full_name)}</option>`).join('')
        : '<option value="">No students in active class</option>';
    }
    document.getElementById('form-issue-cert')?.reset();
    showModal('issueCertModal');
  }

  function openPreviewCertModal(cert) {
    if (!cert) return;
    state.previewCert = cert;
    const p = cert.payload || {};
    const verifyPayload = `SHIKSHALITE|CERT|${cert.serial_no}|${p.school_udise || state.school?.udise || ''}|${cert.student_name}|${cert.cert_type}|${cert.issued_date}`;
    const qrSrc = qrToSvgDataUrl(verifyPayload);

    document.getElementById('preview-cert-title').innerHTML = `<i class="bi bi-file-earmark-check text-primary me-2"></i>${esc(certTypeLabel(cert.cert_type))} — ${esc(cert.serial_no)}`;
    document.getElementById('preview-cert-body').innerHTML = `
      <div class="sl-cert-paper p-4">
        <div class="d-flex flex-wrap justify-content-between align-items-start gap-3 pb-3 border-bottom">
          <div>
            <div class="small text-uppercase fw-bold text-primary">Official School Document</div>
            <h4 class="fw-bold mb-0">${esc(p.school_name || state.school?.name || 'School')}</h4>
            <div class="small text-muted">UDISE: <span class="font-monospace">${esc(p.school_udise || state.school?.udise || '—')}</span>${p.school_address ? ` • ${esc(p.school_address)}` : ''}</div>
          </div>
          <div class="text-end small">
            <div class="badge text-bg-success mb-1">${esc(cert.status)}</div>
            <div class="font-monospace fw-bold">${esc(cert.serial_no)}</div>
            <div class="text-muted">Issued: ${esc(cert.issued_date)}</div>
          </div>
        </div>

        <div class="text-center my-4">
          <h5 class="fw-bold text-uppercase mb-1" style="letter-spacing: 0.06em;">${esc(certTypeLabel(cert.cert_type))}</h5>
          <div class="small text-muted">To Whomsoever It May Concern</div>
        </div>

        <p class="lh-lg mb-3">
          This is to certify that <strong>${esc(cert.student_name)}</strong>
          (Roll No: <strong class="font-monospace">${esc(cert.roll_no)}</strong>, Class: <strong>${esc(cert.grade)}</strong>)
          ${p.father_name ? `, son/daughter of <strong>${esc(p.father_name)}</strong>` : ''}${p.mother_name ? ` &amp; <strong>${esc(p.mother_name)}</strong>` : ''},
          is a bonafide student of <strong>${esc(p.school_name || state.school?.name || 'this institution')}</strong>.
          ${p.dob ? ` Date of Birth as per school register: <strong class="font-monospace">${esc(p.dob)}</strong>.` : ''}
          ${p.conduct ? ` Their character and conduct during study has been <strong>${esc(p.conduct)}</strong>.` : ''}
          ${p.purpose ? ` Issued for: <strong>${esc(p.purpose)}</strong>.` : ''}
          ${p.leaving_reason ? ` Reason for leaving: <strong>${esc(p.leaving_reason)}</strong>.` : ''}
          ${cert.cert_type === 'FEE_CLEARANCE' ? ` Current Fee Clearance Status: <strong>${esc(p.fee_status || 'CLEARED')}</strong>.` : ''}
        </p>

        <div class="d-flex flex-wrap justify-content-between align-items-end gap-3 pt-3 border-top">
          <div class="d-flex align-items-center gap-3">
            <div class="sl-cert-qr"><img src="${qrSrc}" alt="Certificate QR Code" /></div>
            <div class="small text-muted">
              <div class="fw-bold text-dark">Offline Tamper-Evident QR</div>
              <div>Scan or verify serial <span class="font-monospace fw-bold">${esc(cert.serial_no)}</span></div>
              <div>Generated via ShikshaLite by Rabsen</div>
            </div>
          </div>
          <div class="text-center">
            <div class="border-top border-dark pt-1 px-4 small fw-bold">Principal / Headmaster</div>
            <div class="small text-muted">Seal &amp; Signature</div>
          </div>
        </div>
      </div>
    `;
    showModal('previewCertModal');
  }

  function printPreviewCertificate() {
    const cert = state.previewCert;
    const bodyEl = document.getElementById('preview-cert-body');
    if (!cert || !bodyEl) return;
    const w = window.open('', '_blank', 'width=840,height=720');
    if (!w) return;
    w.document.write(`<!doctype html><html><head><title>${esc(cert.serial_no)} - ${esc(certTypeLabel(cert.cert_type))}</title>
      <link rel="stylesheet" href="/static/vendor/bootstrap.min.css" onerror="this.onerror=null;this.href='https://cdn.jsdelivr.net/npm/bootstrap@5.3.9/dist/css/bootstrap.min.css';" />
      <link rel="stylesheet" href="/static/dashboard.css" />
      <style>body{background:#fff;padding:32px;}</style></head>
      <body>${bodyEl.innerHTML}<script>window.onload=function(){setTimeout(function(){window.print();},250);};<\/script></body></html>`);
    w.document.close();
  }

  function openEditPtmSlotModal(slotId) {
    const sl = state.ptmSlots.find((x) => Number(x.id) === Number(slotId));
    if (!sl) return;
    document.getElementById('edit-ptm-id').value = String(sl.id);
    document.getElementById('edit-ptm-title').innerHTML = `<i class="bi bi-pencil-square text-primary me-2"></i>${esc(sl.full_name)} (Roll #${esc(sl.roll_no)})`;
    document.getElementById('edit-ptm-subtitle').textContent = `PTM Date: ${sl.ptm_date} • Class ${sl.grade}`;
    document.getElementById('edit-ptm-start').value = sl.start_time || '10:00';
    document.getElementById('edit-ptm-end').value = sl.end_time || '10:10';
    document.getElementById('edit-ptm-room').value = sl.room || '';
    document.getElementById('edit-ptm-status').value = sl.status || 'SCHEDULED';
    showModal('editPtmSlotModal');
  }

  function openCalendarEventModal(ev = null) {
    const isEdit = Boolean(ev);
    document.getElementById('cal-event-id').value = isEdit ? String(ev.id) : '';
    document.getElementById('cal-modal-title').innerHTML = `<i class="bi bi-calendar-plus text-success me-2"></i>${isEdit ? 'Edit Calendar Event' : 'Add Calendar Event / Exam'}`;
    document.getElementById('cal-type').value = isEdit ? (ev.event_type || 'EVENT') : 'EVENT';
    document.getElementById('cal-grade').value = isEdit ? (ev.grade || 'ALL') : state.activeGrade;
    document.getElementById('cal-remind-days').value = isEdit ? String(ev.remind_days_before ?? 1) : '1';
    document.getElementById('cal-title').value = isEdit ? (ev.title || '') : '';
    document.getElementById('cal-date').value = isEdit ? (ev.event_date || todayIso()) : todayIso();
    document.getElementById('cal-start-time').value = isEdit ? (ev.event_time || '') : '09:30';
    document.getElementById('cal-end-time').value = isEdit ? (ev.end_time || '') : '11:00';
    document.getElementById('cal-venue').value = isEdit ? (ev.venue || '') : '';
    document.getElementById('cal-desc').value = isEdit ? (ev.description || '') : '';
    document.getElementById('cal-send-now').checked = false;
    document.getElementById('cal-send-now-wrap').classList.toggle('d-none', isEdit);
    showModal('calendarEventModal');
  }

  function openSendReminderModal(eventId) {
    const ev = (state.calendarData?.events || []).find((e) => Number(e.id) === Number(eventId));
    if (!ev) return;
    document.getElementById('rem-event-id').value = String(ev.id);
    document.getElementById('rem-modal-title').innerHTML = `<i class="bi bi-whatsapp text-success me-2"></i>Remind: ${esc(ev.title)}`;
    document.getElementById('rem-modal-subtitle').textContent = `${ev.event_type} • ${ev.event_date} • Scope: ${ev.grade === 'ALL' ? 'All Classes' : `Class ${ev.grade}`}`;
    document.getElementById('rem-message').value = ev.reminder_preview || `${ev.title} on ${ev.event_date}`;
    const resBox = document.getElementById('rem-dispatch-result');
    resBox.classList.add('d-none');
    resBox.innerHTML = '';
    showModal('sendReminderModal');
  }

  function openWaGroupModal() {
    const grp = state.waGroups?.active_group;
    if (!grp) return;
    document.getElementById('wag-id').value = String(grp.id);
    document.getElementById('wag-name').value = grp.group_name || '';
    document.getElementById('wag-invite').value = grp.invite_link || '';
    document.getElementById('wag-webhook').value = grp.webhook_url || '';
    document.getElementById('wag-auto-remind').checked = grp.auto_remind_enabled !== false;
    showModal('waGroupModal');
  }


  function printParakhHpcCard() {
    const stu = state.students.find((s) => Number(s.id) === Number(state.hpcStudentId));
    if (!stu) return;
    const sc = state.school || {};
    const pv = state.parakhData?.parakh_voices || stu.parakh_voices || {};
    const doms = pv.domains || {};
    const logs = state.parakhData?.micro_logs || [];
    const w = window.open('', '_blank', 'width=840,height=780');
    if (!w) return;
    w.document.write(`<!doctype html><html><head><title>PARAKH HPC - ${esc(stu.full_name)}</title>
      <link rel="stylesheet" href="/static/vendor/bootstrap.min.css" onerror="this.onerror=null;this.href='https://cdn.jsdelivr.net/npm/bootstrap@5.3.9/dist/css/bootstrap.min.css';" />
      <style>body{background:#fff;padding:28px;color:#0f172a;}</style></head>
      <body>
        <div class="border rounded-4 p-4">
          <div class="d-flex justify-content-between border-bottom pb-3 mb-3">
            <div><div class="small text-uppercase fw-bold text-primary">NEP 2020 • 4-Voice PARAKH Holistic Progress Card</div>
              <h4 class="fw-bold mb-0">${esc(sc.name || 'School')}</h4>
              <div class="small text-muted">UDISE: ${esc(sc.udise || '')}</div></div>
            <div class="text-end small"><strong>${esc(stu.full_name)}</strong><div>Roll #${esc(stu.roll_no)} • Class ${esc(stu.grade)}</div><div>Stage: ${esc(pv.stage || 'PREPARATORY')}</div></div>
          </div>
          <div class="row g-2 mb-3 text-center">
            <div class="col-4"><div class="p-2 border rounded-3"><div class="small text-muted">Cognitive</div><strong>${esc(doms.cognitive || 'Proficient')}</strong></div></div>
            <div class="col-4"><div class="p-2 border rounded-3"><div class="small text-muted">Socio-Emotional</div><strong>${esc(doms.socio_emotional || 'Proficient')}</strong></div></div>
            <div class="col-4"><div class="p-2 border rounded-3"><div class="small text-muted">Physical &amp; Art</div><strong>${esc(doms.physical_art || 'Proficient')}</strong></div></div>
          </div>
          <div class="mb-2"><strong>Student Self-Reflection:</strong> ${esc(pv.self_reflection || '—')}</div>
          <div class="mb-2"><strong>Peer Feedback:</strong> ${esc(pv.peer_feedback || '—')}</div>
          <div class="mb-3"><strong>Parent Home Input:</strong> ${esc(pv.parent_input || '—')}</div>
          <h6 class="fw-bold border-top pt-3">Classroom Micro-Observations (${logs.length})</h6>
          <ul class="small">${logs.slice(0, 12).map((l) => `<li><strong>[${esc(l.voice)} • ${esc(l.domain)} • ${esc(l.level)}]</strong> ${esc(l.tag)}${l.note ? ` — ${esc(l.note)}` : ''} (${esc(l.logged_date || '')})</li>`).join('') || '<li>No micro-logs recorded</li>'}</ul>
        </div>
        <script>window.onload=function(){setTimeout(function(){window.print();},250);};<\/script>
      </body></html>`);
    w.document.close();
  }

  function openDpdpConsentModal(studentId) {
    if (!canEditAdminOrMgmt()) { showToast('DPDP Consent Vault is restricted to Administrators and Management.', 'danger'); return; }
    const stu = state.students.find((s) => Number(s.id) === Number(studentId));
    if (!stu) return;
    const c = stu.dpdp_consent || { academic: true, whatsapp: true, photos: false, guardian_name: '', consented_on: '' };
    document.getElementById('dpdp-stu-id').value = String(stu.id);
    document.getElementById('dpdp-consent-title').innerHTML = `<i class="bi bi-shield-lock text-success me-2"></i>DPDP Consent — ${esc(stu.full_name)}`;
    document.getElementById('dpdp-consent-subtitle').textContent = `Roll #${stu.roll_no} • Class ${stu.grade}`;
    document.getElementById('dpdp-chk-academic').checked = c.academic !== false;
    document.getElementById('dpdp-chk-whatsapp').checked = c.whatsapp !== false;
    document.getElementById('dpdp-chk-photos').checked = Boolean(c.photos);
    document.getElementById('dpdp-guardian-name').value = c.guardian_name || stu.father_name || stu.mother_name || stu.guardian_name || '';
    document.getElementById('dpdp-consented-on').value = c.consented_on || todayIso();
    showModal('dpdpConsentModal');
  }

  function openDpdpEraseModal(studentId) {
    if (!canEditAdminOrMgmt()) { showToast('DPDP Right-to-Erasure is restricted to Administrators and Management.', 'danger'); return; }
    const stu = state.students.find((s) => Number(s.id) === Number(studentId));
    if (!stu) return;
    document.getElementById('dpdp-erase-stu-id').value = String(stu.id);
    document.getElementById('dpdp-erase-subtitle').textContent = `${stu.full_name} (Roll #${stu.roll_no}, Class ${stu.grade})`;
    document.getElementById('dpdp-erase-reason').value = 'Student withdrawn / graduated — DPDP Right to Erasure';
    document.getElementById('dpdp-erase-confirm').checked = false;
    showModal('dpdpEraseModal');
  }

  function openManagementDetailsModal(m = null) {
    const canEdit = canEditAdminOrMgmt();
    const isEdit = Boolean(m);
    if (!isEdit && !canEdit) return;
    document.getElementById('md-member-id').value = isEdit ? String(m.id) : '';
    document.getElementById('md-modal-title').innerHTML = `<i class="bi bi-building-fill-gear text-primary me-2"></i>${isEdit ? (canEdit ? 'Edit Management Profile' : 'Management Profile (Read-Only)') : 'Add Management Member'}`;
    document.getElementById('md-modal-subtitle').textContent = isEdit
      ? `${m.emp_code || ''} ${m.designation ? '• ' + m.designation : ''}${canEdit && m.login_username ? ' • ' + m.login_username : ''}`.trim()
      : 'Auto-provisions school-domain management login account';

    const sv = (id, v) => { const el = document.getElementById(id); if (el) el.value = v ?? ''; };
    sv('md-emp-code', isEdit ? m.emp_code : '');
    sv('md-full-name', isEdit ? m.full_name : '');
    sv('md-designation', isEdit ? (m.designation || 'Principal') : 'Vice Principal');
    sv('md-email', isEdit ? m.email : '');
    sv('md-phone', isEdit ? m.phone : '');
    sv('md-alt-phone', isEdit ? m.alt_phone : '');
    sv('md-education', isEdit ? m.education : '');
    sv('md-experience', isEdit ? m.experience_years : '');
    sv('md-joining-date', isEdit ? m.joining_date : todayIso());
    sv('md-dob', isEdit ? m.dob : '');
    sv('md-emergency-contact', isEdit ? m.emergency_contact : '');
    sv('md-address', isEdit ? m.address : '');

    const form = document.getElementById('form-management-details');
    form.querySelectorAll('input:not([type="hidden"]):not([type="file"]), select').forEach((inp) => {
      inp.disabled = !canEdit;
    });
    document.getElementById('btn-save-mgmt-details').classList.toggle('d-none', !canEdit);
    ['md-alt-phone-wrap', 'md-dob-wrap', 'md-emergency-wrap', 'md-address-wrap'].forEach((wid) => {
      document.getElementById(wid)?.classList.toggle('d-none', !canEdit);
    });

    const pSec = document.getElementById('md-photo-section');
    const pWrap = document.getElementById('md-photo-preview-wrap');
    if (isEdit && canEdit) {
      pSec.classList.remove('d-none');
      document.getElementById('md-photo-file').value = '';
      pWrap.innerHTML = m.photo_data
        ? `<div class="d-flex align-items-center gap-2"><img src="${esc(m.photo_data)}" alt="" class="sl-avatar" /><span class="badge text-bg-success">Passport photo uploaded</span></div>`
        : '<span class="text-muted">No passport photo uploaded yet</span>';
    } else {
      pSec.classList.add('d-none');
    }
    showModal('managementDetailsModal');
  }

  function openTeacherDetailsModal(t = null) {
    const canEdit = canEditAdminOrMgmt();
    const isEdit = Boolean(t);
    if (!isEdit && !canEdit) return;
    const facSingle = getFacultyLabel(false);
    document.getElementById('td-teacher-id').value = isEdit ? String(t.id) : '';
    document.getElementById('td-modal-title').innerHTML = `<i class="bi bi-person-badge text-primary me-2"></i>${isEdit ? (canEdit ? `Edit ${esc(facSingle)} Profile` : `${esc(facSingle)} Profile (Read-Only)`) : `Add New ${esc(facSingle)}`}`;
    document.getElementById('td-modal-subtitle').textContent = isEdit
      ? `${t.emp_code || ''}${canEdit && t.login_username ? ' • ' + t.login_username : ''}${!canEdit ? ' • Edit & Delete restricted to Admin & Management' : ''}`.trim()
      : `Auto-provisions ${facSingle.toLowerCase()} timetable & domain login`;
    const saveTdBtn = document.getElementById('btn-save-teacher-details');
    if (saveTdBtn) saveTdBtn.textContent = `Save ${facSingle} Profile`;
    const delTdBtn = document.getElementById('btn-modal-del-teacher');
    if (delTdBtn) delTdBtn.innerHTML = `<i class="bi bi-trash me-1"></i>Delete ${esc(facSingle)}`;
    const sv = (id, v) => { const el = document.getElementById(id); if (el) el.value = v ?? ''; };
    sv('td-emp-code', isEdit ? t.emp_code : '');
    sv('td-full-name', isEdit ? t.full_name : '');
    sv('td-subject', isEdit ? t.subject : '');
    sv('td-assigned-classes', isEdit ? t.assigned_classes : state.activeGrade);
    sv('td-primary-class', isEdit ? t.primary_class_section : '');
    document.getElementById('td-is-primary').checked = isEdit ? Boolean(t.is_primary_teacher) : false;
    document.getElementById('td-is-subject').checked = isEdit ? (t.is_subject_teacher !== false) : true;
    const subCoordEl = document.getElementById('td-is-sub-coordinator');
    if (subCoordEl) subCoordEl.checked = isEdit ? Boolean(t.is_sub_coordinator) : false;
    sv('td-phone', isEdit ? t.phone : '');
    sv('td-alt-phone', isEdit ? t.alt_phone : '');
    sv('td-email', isEdit ? t.email : '');
    sv('td-login-pin', isEdit ? (t.login_pin || '1234') : '1234');
    sv('td-education', isEdit ? t.education : '');
    sv('td-experience', isEdit ? t.experience_years : '');
    sv('td-joining-date', isEdit ? t.joining_date : todayIso());
    sv('td-dob', isEdit ? t.dob : '');
    sv('td-emergency-contact', isEdit ? t.emergency_contact : '');
    sv('td-address', isEdit ? t.address : '');

    const form = document.getElementById('form-teacher-details');
    form.querySelectorAll('input:not([type="hidden"]):not([type="file"]), select').forEach((inp) => {
      inp.disabled = !canEdit;
    });
    document.getElementById('td-login-pin-wrap')?.classList.toggle('d-none', !canEdit);
    document.getElementById('btn-save-teacher-details')?.classList.toggle('d-none', !canEdit);
    const modalDelBtn = document.getElementById('btn-modal-del-teacher');
    if (modalDelBtn) {
      modalDelBtn.classList.toggle('d-none', !(isEdit && canEdit));
      modalDelBtn.dataset.teacherId = isEdit ? String(t.id) : '';
      modalDelBtn.dataset.name = isEdit ? (t.full_name || '') : '';
    }

    const pSec = document.getElementById('td-photo-section');
    const pWrap = document.getElementById('td-photo-preview-wrap');
    if (isEdit && canEdit) {
      pSec.classList.remove('d-none');
      document.getElementById('td-photo-file').value = '';
      pWrap.innerHTML = t.has_photo
        ? '<span class="badge text-bg-success"><i class="bi bi-check-circle me-1"></i>Passport photo on file (visible in Teacher View)</span>'
        : '<span class="text-muted">No passport photo uploaded yet</span>';
    } else {
      pSec.classList.add('d-none');
    }
    showModal('teacherDetailsModal');
  }

  async function loadTeacherAttendanceReportModal() {
    const mode = document.getElementById('tar-mode-select')?.value || 'month';
    const qs = new URLSearchParams();
    if (state.school?.id) qs.set('school_id', String(state.school.id));

    if (mode === 'range') {
      const sVal = document.getElementById('tar-start-input')?.value || todayIso().slice(0, 8) + '01';
      const eVal = document.getElementById('tar-end-input')?.value || todayIso();
      qs.set('start_date', sVal);
      qs.set('end_date', eVal);
    } else {
      const monthEl = document.getElementById('tar-month-input');
      const monthVal = monthEl.value || todayIso().slice(0, 7);
      monthEl.value = monthVal;
      qs.set('month', monthVal);
    }

    const tbody = document.getElementById('tar-tbody');
    tbody.innerHTML = '<tr><td colspan="8" class="text-center py-3 text-muted">Loading…</td></tr>';
    try {
      const res = await api(`/teachers/attendance-reports?${qs.toString()}`);
      document.getElementById('tar-subtitle').textContent = `Period: ${res.start_date} to ${res.end_date} • ${res.total_teachers} Faculty`;
      const recs = res.records || [];
      state.tarLastRecords = recs;
      state.tarLastMeta = { start_date: res.start_date, end_date: res.end_date };
      tbody.innerHTML = recs.length ? recs.map((r) => `
        <tr>
          <td class="font-monospace fw-bold">${esc(r.emp_code)}</td>
          <td><div class="fw-semibold">${esc(r.full_name)}</div><div class="text-muted">${esc(r.subject || '')}</div></td>
          <td class="text-center font-monospace">${r.total_days || 0}</td>
          <td class="text-center text-success fw-bold">${r.present_days}</td>
          <td class="text-center text-warning fw-bold">${r.half_days}</td>
          <td class="text-center text-danger fw-bold">${r.absent_days}</td>
          <td class="text-center text-info fw-bold">${r.leave_days}</td>
          <td class="text-end"><span class="badge ${Number(r.total_days || 0) === 0 ? 'text-bg-light border text-muted' : r.attendance_pct >= 85 ? 'text-bg-success' : r.attendance_pct >= 70 ? 'text-bg-warning' : 'text-bg-danger'}">${Number(r.total_days || 0) > 0 ? `${r.attendance_pct}%` : 'No Logs'}</span></td>
        </tr>`).join('') : '<tr><td colspan="8" class="text-center py-4 text-muted">No attendance records logged in this period yet.</td></tr>';
    } catch (err) {
      tbody.innerHTML = `<tr><td colspan="8" class="text-center text-danger py-3">${esc(err.message)}</td></tr>`;
    }
  }

  function exportAttendanceReportCsv(records, headers, rowMapper, filename) {
    if (!Array.isArray(records) || !records.length) {
      showToast('No report rows to export.', 'warning');
      return;
    }
    const escCell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csvLines = ['\uFEFF' + headers.map(escCell).join(',')];
    records.forEach((r) => csvLines.push(rowMapper(r).map(escCell).join(',')));
    const blob = new Blob([csvLines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  async function openStudentAttendanceWaModal(studentId, statusOverride = null) {
    if (!canSendParentAttendanceWa()) {
      showToast('Only Administrators, Management, and Teachers can send parent WhatsApp alerts.', 'danger');
      return;
    }
    const stu = state.students.find((s) => Number(s.id) === Number(studentId));
    if (!stu) return;
    const statusVal = String(statusOverride || stu.status || 'ABSENT').toUpperCase();
    if (statusVal !== 'HALF-DAY' && statusVal !== 'ABSENT') {
      showToast('Parent WhatsApp alerts are only triggered for HALF-DAY or ABSENT students.', 'info');
      return;
    }

    document.getElementById('sawa-subtitle').textContent = `${stu.full_name} (Roll #${stu.roll_no} • Class ${stu.grade})`;
    const banner = document.getElementById('sawa-status-banner');
    banner.className = `alert ${statusVal === 'ABSENT' ? 'alert-danger' : 'alert-warning'} rounded-3 small py-2 mb-3`;
    banner.innerHTML = `<i class="bi bi-exclamation-triangle-fill me-1"></i>Marked <strong>${esc(statusVal)}</strong> on <strong>${esc(todayIso())}</strong>`;
    document.getElementById('sawa-message').value = 'Preparing parent/guardian WhatsApp alert…';
    document.getElementById('sawa-recipients').innerHTML = '<div class="text-muted small">Loading contacts…</div>';
    showModal('studentAttendanceWaModal');

    try {
      const res = await api(`/students/${studentId}/attendance-whatsapp-alert`, {
        method: 'POST',
        body: JSON.stringify({ status: statusVal, att_date: todayIso() }),
      });
      const msgBox = document.getElementById('sawa-message');
      msgBox.value = res.message_text || '';
      const recBox = document.getElementById('sawa-recipients');
      const renderLinks = () => {
        const currentText = msgBox.value.trim() || res.message_text || '';
        recBox.innerHTML = (res.recipients || []).map((r) => {
          const href = `https://wa.me/${r.wa_phone}?text=${encodeURIComponent(currentText)}`;
          return `
            <div class="d-flex justify-content-between align-items-center gap-2 p-2 rounded-3 border bg-light">
              <div>
                <div class="fw-semibold small">${esc(r.name)} <span class="badge text-bg-white border text-dark">${esc(r.label)}</span></div>
                <div class="small font-monospace text-muted">${esc(r.phone)}</div>
              </div>
              <a href="${href}" target="_blank" rel="noopener noreferrer" class="btn btn-success btn-sm fw-semibold">
                <i class="bi bi-whatsapp me-1"></i>Send WhatsApp
              </a>
            </div>`;
        }).join('');
      };
      renderLinks();
      msgBox.oninput = renderLinks;
    } catch (err) {
      document.getElementById('sawa-message').value = '';
      document.getElementById('sawa-recipients').innerHTML = `<div class="alert alert-danger small mb-0">${esc(err.message)}</div>`;
    }
  }

  function openSubmitReviewModal() {
    const tests = state.reportsData?.tests || [];
    const tSel = document.getElementById('rev-test-id');
    tSel.innerHTML = tests.length
      ? tests.map((t) => `<option value="${t.id}" data-name="${esc(t.name)}">${esc(t.name)}</option>`).join('')
      : '<option value="" data-name="General Exam">General Exam</option>';
    const trSel = document.getElementById('rev-teacher-id');
    trSel.innerHTML = '<option value="">General Exam Feedback</option>' +
      (state.teachers || []).map((t) => `<option value="${t.id}">${esc(t.full_name)}${t.subject ? ` (${esc(t.subject)})` : ''}</option>`).join('');
    document.getElementById('rev-rating').value = '5';
    document.getElementById('rev-feedback').value = '';
    document.getElementById('rev-anonymous').checked = true;
    showModal('submitReviewModal');
  }


  async function downloadUdiseCsv(scope = 'grade') {
    if (!canEditAdminOrMgmt()) {
      showToast('UDISE+ CSV export is restricted to Administrators and Management.', 'danger');
      return;
    }
    const qs = new URLSearchParams();
    if (state.school?.id != null) qs.set('school_id', String(state.school.id));
    if (scope === 'grade') qs.set('grade', state.activeGrade);
    if (state.activeTestId) qs.set('test_id', String(state.activeTestId));
    try {
      const res = await fetch(`${API_BASE}/export/udise?${qs.toString()}`, {
        headers: { Authorization: `Bearer ${getToken()}` },
      });
      if (!res.ok) throw new Error(`UDISE+ CSV export failed (HTTP ${res.status})`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = scope === 'grade' ? `udise_export_${state.activeGrade.replace(/[^A-Za-z0-9_-]+/g, '_')}.csv` : 'udise_export.csv';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast('UDISE+ CSV exported!');
    } catch (err) {
      showToast(err.message, 'danger');
    }
  }

  async function openUdiseStudentFix(studentId, mode = 'profile') {
    if (!canEditAdminOrMgmt()) { showToast('UDISE+ Validator is restricted to Administrators and Management.', 'danger'); return; }
    let stu = state.students.find((s) => Number(s.id) === Number(studentId));
    if (!stu) {
      try {
        stu = await api(`/students/${studentId}`);
      } catch (err) {
        showToast(err.message, 'danger');
        return;
      }
    }
    if (!stu) return;
    if (mode === 'dpdp') {
      // Ensure openDpdpConsentModal finds it even across classes
      if (!state.students.some((s) => Number(s.id) === Number(stu.id))) {
        state.students.push(stu);
      }
      openDpdpConsentModal(stu.id);
    } else {
      openStudentDetailsModal(stu);
    }
  }

  function openActivityDetailModal(logId) {
    const lg = (state.activityData?.logs || []).find((x) => Number(x.id) === Number(logId));
    if (!lg) return;
    document.getElementById('activity-detail-body').innerHTML = `
      <dl class="row mb-0">
        <dt class="col-4 text-muted">Log ID</dt><dd class="col-8 font-monospace">#${lg.id}</dd>
        <dt class="col-4 text-muted">Date &amp; Time</dt><dd class="col-8 font-monospace">${esc(lg.logged_date)} • ${esc(lg.logged_time)}</dd>
        <dt class="col-4 text-muted">School</dt><dd class="col-8">${esc(lg.school_name)}</dd>
        <dt class="col-4 text-muted">Actor</dt><dd class="col-8 fw-semibold">${esc(lg.actor_name)} (${esc(String(lg.actor_role || '').toUpperCase())})</dd>
        <dt class="col-4 text-muted">Action</dt><dd class="col-8"><span class="badge text-bg-dark">${esc(lg.action_type)}</span></dd>
        <dt class="col-4 text-muted">Module</dt><dd class="col-8">${esc(lg.module)}${lg.grade ? ` • Class ${esc(lg.grade)}` : ''}</dd>
        <dt class="col-4 text-muted">Target</dt><dd class="col-8">${esc(lg.target_name || '—')}</dd>
        <dt class="col-4 text-muted">Description</dt><dd class="col-8">${esc(lg.description)}</dd>
      </dl>`;
    showModal('activityDetailModal');
  }

  async function downloadActivityLogsCsv() {
    const qs = new URLSearchParams();
    if (state.school?.id != null) qs.set('school_id', String(state.school.id));
    const af = state.activityFilters || {};
    if (af.actor_role) qs.set('actor_role', af.actor_role);
    if (af.action_type) qs.set('action_type', af.action_type);
    if (af.module && af.module !== 'ALL') qs.set('module', af.module);
    if (af.search) qs.set('search', af.search);
    if (af.start_date) qs.set('start_date', af.start_date);
    if (af.end_date) qs.set('end_date', af.end_date);

    try {
      const res = await fetch(`${API_BASE}/activity-logs/export.csv?${qs.toString()}`, {
        headers: { Authorization: `Bearer ${getToken()}` },
      });
      if (!res.ok) throw new Error(`Export failed (HTTP ${res.status})`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `shikshalite_activity_logs_${todayIso()}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast('Activity logs CSV downloaded!');
    } catch (err) {
      showToast(err.message, 'danger');
    }
  }


  function formatClassTierBadge(c) {
    const lvl = String(c.program_level || '').toUpperCase();
    const g = Number(c.grade_num || 0);
    if (lvl === 'PU' || g === 11 || g === 12) {
      const yr = g === 12 ? '2nd PUC' : '1st PUC';
      return `<span class="badge text-bg-info-subtle text-info-emphasis border border-info-subtle">${yr}${c.stream ? ` • ${esc(c.stream)}` : ''}</span>`;
    }
    if (lvl === 'DEGREE' || g >= 13) {
      const sem = Number(c.semester_no || (g - 12));
      return `<span class="badge text-bg-primary-subtle text-primary-emphasis border border-primary-subtle">Sem ${sem}${c.stream ? ` • ${esc(c.stream)}` : ''}</span>`;
    }
    return `Std. ${esc(c.grade_num ?? '')}`;
  }

  function refreshClassManagerCollegeSelects() {
    const cat = state.collegeCatalog || { pu_streams: {}, degree_programs: {} };
    const lvl = document.getElementById('cm-col-level')?.value || 'PU';
    const yrSel = document.getElementById('cm-col-year-sem');
    const stSel = document.getElementById('cm-col-stream');
    const cbSel = document.getElementById('cm-col-comb');
    const langWrap = document.getElementById('cm-col-lang-wrap');
    const yrLbl = document.getElementById('cm-col-year-label');
    const stLbl = document.getElementById('cm-col-stream-label');
    const subBtn = document.getElementById('cm-col-submit-btn');

    if (langWrap) langWrap.classList.toggle('d-none', lvl !== 'PU');
    if (yrLbl) yrLbl.textContent = lvl === 'PU' ? 'PU Class *' : 'Semester *';
    if (stLbl) stLbl.textContent = lvl === 'PU' ? 'PU Stream *' : 'Degree Program *';
    if (subBtn) subBtn.innerHTML = `<i class="bi bi-plus-lg me-1"></i>${lvl === 'PU' ? 'Add PU Class & Section' : 'Add Degree Semester Batch'}`;

    if (yrSel) {
      const prevY = yrSel.value;
      if (lvl === 'PU') {
        yrSel.innerHTML = '<option value="1">1st PUC</option><option value="2">2nd PUC</option>';
        if (prevY === '1' || prevY === '2') yrSel.value = prevY;
      } else {
        yrSel.innerHTML = Array.from({ length: 8 }, (_, i) => `<option value="${i + 1}">Semester ${i + 1}</option>`).join('');
        if (Number(prevY) >= 1 && Number(prevY) <= 8) yrSel.value = prevY;
      }
    }

    const catObj = lvl === 'PU' ? (cat.pu_streams || {}) : (cat.degree_programs || {});
    const streams = Object.keys(catObj);
    if (stSel) {
      const prevS = stSel.value;
      stSel.innerHTML = streams.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join('');
      if (streams.includes(prevS)) stSel.value = prevS;
    }
    const activeStream = stSel?.value || streams[0] || '';
    const combs = Object.keys(catObj[activeStream]?.combinations || {});
    if (cbSel) {
      const prevC = cbSel.value;
      cbSel.innerHTML = combs.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
      if (combs.includes(prevC)) cbSel.value = prevC;
    }
  }

  function applyClassManagerTrackUI() {
    const el = getEducationLevel();
    const trackTabs = document.getElementById('cm-track-tabs');
    const schoolForm = document.getElementById('form-add-class');
    const colForm = document.getElementById('form-add-college-class');
    const titleEl = document.getElementById('cm-modal-title');
    const subEl = document.getElementById('cm-modal-subtitle');
    const listHdr = document.getElementById('cm-list-heading');

    let track = state.cmTrack || 'SCHOOL';
    if (el === 'PU_COLLEGE') track = 'PU';
    else if (el === 'DEGREE_COLLEGE') track = 'DEGREE';
    else if (el === 'K10_SCHOOL') track = 'SCHOOL';
    state.cmTrack = track;

    if (trackTabs) {
      trackTabs.classList.toggle('d-none', el !== 'COMPOSITE');
      trackTabs.querySelectorAll('.btn-cm-track').forEach((b) => {
        const active = b.dataset.track === track;
        b.classList.toggle('btn-primary', active);
        b.classList.toggle('btn-outline-primary', !active);
      });
    }

    if (el === 'PU_COLLEGE') {
      if (titleEl) titleEl.innerHTML = '<i class="bi bi-mortarboard-fill text-primary me-2"></i>PU Classes, Streams &amp; Sections';
      if (subEl) subEl.textContent = '1st PUC & 2nd PUC across Science, Commerce & Arts — auto-seeds PU stream subjects & exams';
      if (listHdr) listHdr.textContent = 'Configured PU Classes & Sections';
    } else if (el === 'DEGREE_COLLEGE') {
      if (titleEl) titleEl.innerHTML = '<i class="bi bi-bank2 text-primary me-2"></i>Degree Programs, Semesters &amp; Sections';
      if (subEl) subEl.textContent = 'UG Programs (B.Sc, B.Com, BBA, BCA, B.A., B.Tech) Semesters 1–8 — auto-seeds CBCS subjects & credits';
      if (listHdr) listHdr.textContent = 'Configured Degree Batches & Sections';
    } else if (el === 'COMPOSITE') {
      if (titleEl) titleEl.innerHTML = '<i class="bi bi-collection text-primary me-2"></i>Composite Campus Class &amp; Batch Manager';
      if (subEl) subEl.textContent = 'Switch tabs below to add School (Std. 1–10), PU College (1st–2nd PUC), or Degree (Sem 1–8) sections';
      if (listHdr) listHdr.textContent = 'Configured Classes & Batches';
    } else {
      if (titleEl) titleEl.innerHTML = '<i class="bi bi-collection text-primary me-2"></i>Class &amp; Section Manager';
      if (subEl) subEl.textContent = 'Create custom sections (Std. 1–10) — automatically seeds starter subjects & tests';
      if (listHdr) listHdr.textContent = 'Configured Classes & Sections';
    }

    const showCollege = (track === 'PU' || track === 'DEGREE');
    if (schoolForm) schoolForm.classList.toggle('d-none', showCollege);
    if (colForm) colForm.classList.toggle('d-none', !showCollege);
    if (showCollege) {
      const lvlInp = document.getElementById('cm-col-level');
      if (lvlInp) lvlInp.value = track;
      refreshClassManagerCollegeSelects();
    }
  }

  function renderClassManagerModalBody() {
    const tbody = document.getElementById('cm-classes-tbody');
    const cntEl = document.getElementById('cm-total-count');
    const el = getEducationLevel();
    const noun = el === 'PU_COLLEGE' ? 'PU Class' : (el === 'DEGREE_COLLEGE' ? 'Batch' : 'Class');
    if (cntEl) cntEl.textContent = `${state.classes.length} ${noun}${state.classes.length === 1 ? '' : (noun.endsWith('s') || noun.endsWith('h') ? 'es' : 's')}`;
    if (!tbody) return;
    if (!state.classes.length) {
      tbody.innerHTML = '<tr><td colspan="4" class="text-center py-4 text-muted">No classes configured yet.</td></tr>';
      return;
    }
    tbody.innerHTML = state.classes.map((c) => {
      const isCur = c.label === state.activeGrade;
      return `
        <tr class="${isCur ? 'table-primary' : ''}">
          <td class="fw-bold">
            ${esc(formatClassLabel(c))}
            ${isCur ? '<span class="badge text-bg-primary ms-1">Active</span>' : ''}
          </td>
          <td>${formatClassTierBadge(c)}</td>
          <td><span class="badge text-bg-light border text-dark">${esc(c.section ?? '')}</span></td>
          <td class="text-end">
            <div class="btn-group btn-group-sm">
              <button type="button" class="btn btn-outline-primary btn-cm-select" data-label="${esc(c.label)}" ${isCur ? 'disabled' : ''}>Open</button>
              <button type="button" class="btn btn-outline-danger btn-cm-delete" data-class-id="${c.id}" data-label="${esc(c.label)}" ${state.classes.length <= 1 ? 'disabled' : ''}>
                <i class="bi bi-trash"></i>
              </button>
            </div>
          </td>
        </tr>`;
    }).join('');

    tbody.querySelectorAll('.btn-cm-select').forEach((b) => {
      b.addEventListener('click', async () => {
        state.activeGrade = b.dataset.label;
        state.activeTestId = null;
        const sel = document.getElementById('active-class-select');
        if (sel) sel.value = state.activeGrade;
        hideModal('classManagerModal');
        await loadAllData();
      });
    });

    tbody.querySelectorAll('.btn-cm-delete').forEach((b) => {
      b.addEventListener('click', async () => {
        if (!window.confirm(`Delete Class ${b.dataset.label}? (Only empty classes can be deleted.)`)) return;
        try {
          await api(`/classes/${b.dataset.classId}`, { method: 'DELETE' });
          showToast(`Deleted Class ${b.dataset.label}`, 'warning');
          await loadClasses();
          await loadAllData();
          renderClassManagerModalBody();
        } catch (err) {
          showToast(err.message, 'danger');
        }
      });
    });
  }

  async function openClassManagerModal() {
    document.getElementById('cm-section').value = '';
    const el = getEducationLevel();
    if ((el === 'PU_COLLEGE' || el === 'DEGREE_COLLEGE' || el === 'COMPOSITE') && !state.collegeCatalog) {
      const sid = state.school?.id;
      state.collegeCatalog = await api(`/college/catalog${sid ? `?school_id=${sid}` : ''}`).catch(() => null);
    }
    state.cmTrack = el === 'PU_COLLEGE' ? 'PU' : (el === 'DEGREE_COLLEGE' ? 'DEGREE' : 'SCHOOL');
    applyClassManagerTrackUI();
    renderClassManagerModalBody();
    showModal('classManagerModal');
  }


  // ---------- Client-Side CSV Parser & Bulk Import Preview Helpers ----------
  function parseCsvPreview(rawText) {
    const text = String(rawText || '').replace(/^\uFEFF/, '');
    if (!text.trim()) return { headers: [], rows: [] };
    const matrix = [];
    let row = [];
    let field = '';
    let inQuotes = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (inQuotes) {
        if (ch === '"') {
          if (text[i + 1] === '"') { field += '"'; i += 1; }
          else { inQuotes = false; }
        } else {
          field += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(field.trim());
        field = '';
      } else if (ch === '\r') {
        if (text[i + 1] === '\n') i += 1;
        row.push(field.trim());
        if (row.some((cell) => cell !== '')) matrix.push(row);
        row = [];
        field = '';
      } else if (ch === '\n') {
        row.push(field.trim());
        if (row.some((cell) => cell !== '')) matrix.push(row);
        row = [];
        field = '';
      } else {
        field += ch;
      }
    }
    row.push(field.trim());
    if (row.some((cell) => cell !== '')) matrix.push(row);
    if (!matrix.length) return { headers: [], rows: [] };
    return { headers: matrix[0], rows: matrix.slice(1) };
  }

  function renderCsvPreview(prefix, csvText) {
    const box = document.getElementById(`${prefix}-preview-box`);
    const cntEl = document.getElementById(`${prefix}-preview-count`);
    const tbl = document.getElementById(`${prefix}-preview-table`);
    if (!box || !tbl) return;
    const { headers, rows } = parseCsvPreview(csvText);
    if (!headers.length || !rows.length) {
      box.classList.add('d-none');
      tbl.innerHTML = '';
      return;
    }
    const maxCols = Math.min(headers.length, 8);
    const visHeaders = headers.slice(0, maxCols);
    if (cntEl) cntEl.textContent = `${rows.length} row${rows.length === 1 ? '' : 's'} detected • ${headers.length} columns`;
    tbl.innerHTML = `
      <thead class="table-light">
        <tr>
          <th>#</th>
          ${visHeaders.map((h) => `<th class="text-nowrap">${esc(h)}</th>`).join('')}
          ${headers.length > maxCols ? '<th class="text-muted">…</th>' : ''}
        </tr>
      </thead>
      <tbody>
        ${rows.slice(0, 5).map((r, idx) => `
          <tr>
            <td class="text-muted font-monospace">${idx + 1}</td>
            ${visHeaders.map((_, ci) => `<td class="text-truncate" style="max-width: 150px;">${esc(r[ci] || '')}</td>`).join('')}
            ${headers.length > maxCols ? '<td class="text-muted">…</td>' : ''}
          </tr>`).join('')}
      </tbody>`;
    box.classList.remove('d-none');
  }

  function renderBulkImportResult(boxId, res, entityLabel) {
    const box = document.getElementById(boxId);
    if (!box || !res) return;
    const errs = Array.isArray(res.errors) ? res.errors : [];
    const tone = (res.created + res.updated) > 0 ? (errs.length ? 'alert-warning' : 'alert-success') : 'alert-danger';
    box.className = `alert ${tone} rounded-3 small mb-0`;
    box.innerHTML = `
      <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
        <div class="fw-bold"><i class="bi bi-check2-circle me-1"></i>${esc(entityLabel)} Import Finished (${res.total_rows || 0} rows scanned)</div>
        <div class="d-flex flex-wrap gap-1">
          <span class="badge text-bg-success">${res.created || 0} Added</span>
          <span class="badge text-bg-primary">${res.updated || 0} Updated</span>
          <span class="badge text-bg-warning">${res.skipped || 0} Skipped</span>
          <span class="badge text-bg-danger">${res.error_count || 0} Issues</span>
        </div>
      </div>
      ${errs.length ? `
        <div class="bg-white border rounded-2 p-2" style="max-height: 150px; overflow-y: auto;">
          <div class="fw-bold text-danger mb-1">Row Issues:</div>
          <ul class="mb-0 ps-3">
            ${errs.map((e) => `<li><strong>Row ${e.row}</strong> (${esc(e.identifier)}): ${esc(e.error)}</li>`).join('')}
          </ul>
        </div>` : '<div>All rows imported cleanly into PostgreSQL!</div>'}`;
    box.classList.remove('d-none');
  }

  function openBulkStudentImportModal() {
    if (!canEditStaff()) return;
    state.bsiUpload = null;
    document.getElementById('form-bulk-students')?.reset();
    const sel = document.getElementById('bsi-default-grade');
    if (sel) sel.value = state.activeGrade;
    const badgeEl = document.getElementById('bsi-file-badge');
    if (badgeEl) { badgeEl.classList.add('d-none'); badgeEl.textContent = ''; }
    const tplLink = document.getElementById('bsi-template-link');
    if (tplLink) tplLink.href = `${API_BASE}/students/import-template.csv${state.school?.id ? `?school_id=${state.school.id}` : ''}`;
    const el = getEducationLevel();
    const lblEl = document.getElementById('bsi-default-grade-label');
    if (lblEl) {
      lblEl.textContent = el === 'PU_COLLEGE'
        ? 'Default PU Class / Stream (if blank)'
        : (el === 'DEGREE_COLLEGE' ? 'Default Program / Semester (if blank)' : 'Default Class (if blank)');
    }
    const hintEl = document.getElementById('bsi-format-hint');
    if (hintEl) {
      hintEl.innerHTML = el === 'PU_COLLEGE'
        ? 'Required: <strong>Full Name</strong> only. Optional: Student Mobile, Student Email, Register/Roll No (auto-assigned if blank), PU Class, Second Language, Prep Track &amp; parent phones.'
        : (el === 'DEGREE_COLLEGE'
          ? 'Required: <strong>Full Name</strong> only. Optional: Student Mobile, Student Email, USN/Roll No (auto-assigned if blank), Program/Semester, Open Elective, Skill Course &amp; Mentor.'
          : 'Required: <strong>Full Name</strong> only. Optional: Roll No (auto-assigned if blank), Class/Section, DOB, parent phones, address &amp; commute.');
    }
    document.getElementById('bsi-preview-box')?.classList.add('d-none');
    document.getElementById('bsi-result-box')?.classList.add('d-none');
    showModal('bulkStudentImportModal');
  }

  function renderServerStudentPreview(res) {
    const box = document.getElementById('bsi-preview-box');
    const hdr = document.getElementById('bsi-preview-heading');
    const cnt = document.getElementById('bsi-preview-count');
    const tbl = document.getElementById('bsi-preview-table');
    if (!box || !tbl || !res) return;
    const rows = Array.isArray(res.preview) ? res.preview : [];
    if (!rows.length) {
      box.classList.add('d-none');
      return;
    }
    if (hdr) hdr.innerHTML = `<i class="bi bi-table me-1"></i>Live Preview — <span class="badge text-bg-primary-subtle text-primary-emphasis">${esc(res.source_format || 'File')}</span>`;
    if (cnt) cnt.textContent = `${res.valid_rows || 0} valid of ${res.total_rows || 0} row(s)`;
    tbl.innerHTML = `
      <thead class="table-light">
        <tr><th>#</th><th>Full Name *</th><th>Roll / Reg No</th><th>Class / Batch</th><th>Phone</th><th>Email</th></tr>
      </thead>
      <tbody>
        ${rows.map((r, i) => `
          <tr>
            <td class="text-muted font-monospace">${i + 1}</td>
            <td class="fw-semibold ${r.full_name ? 'text-dark' : 'text-danger'}">${esc(r.full_name || '(Missing Name)')}</td>
            <td class="font-monospace small">${esc(r.roll_no || '(Auto)')}</td>
            <td class="small">${esc(r.grade || state.activeGrade)}</td>
            <td class="font-monospace small">${esc(r.phone || '—')}</td>
            <td class="small text-truncate" style="max-width:160px;">${esc(r.email || '—')}</td>
          </tr>`).join('')}
      </tbody>`;
    box.classList.remove('d-none');
  }

  function openBulkTeacherImportModal() {
    const facPlural = getFacultyLabel(true);
    if (!canEditAdminOrMgmt()) {
      showToast(`Only Admin & Management can import ${facPlural.toLowerCase()}.`, 'danger');
      return;
    }
    const btiTitle = document.getElementById('bti-modal-title');
    if (btiTitle) btiTitle.innerHTML = `<i class="bi bi-file-earmark-arrow-up text-info me-2"></i>Bulk CSV Import — ${esc(facPlural)}`;
    document.getElementById('form-bulk-teachers')?.reset();
    document.getElementById('bti-preview-box')?.classList.add('d-none');
    document.getElementById('bti-result-box')?.classList.add('d-none');
    showModal('bulkTeacherImportModal');
  }


  function openBulkMarksImportModal() {
    if (!canEditStaff()) return;
    const rd = state.reportsData || {};
    const tests = rd.tests || [];
    const subjects = rd.subjects || [];
    if (!tests.length) {
      showToast('Create at least one Exam / Test before importing marks.', 'warning');
      return;
    }
    document.getElementById('form-bulk-marks')?.reset();
    document.getElementById('bmi-modal-subtitle').textContent = `Class ${state.activeGrade} • ${state.students.length} enrolled student(s) • ${subjects.length} configured subject(s)`;

    const tSel = document.getElementById('bmi-test-id');
    if (tSel) {
      const curTid = rd.active_test?.id || state.activeTestId || tests[0]?.id;
      tSel.innerHTML = tests.map((t) => `<option value="${t.id}" ${Number(t.id) === Number(curTid) ? 'selected' : ''}>${esc(t.name)}${t.test_date ? ` (${esc(t.test_date)})` : ''}</option>`).join('');
    }
    const hintEl = document.getElementById('bmi-subjects-hint');
    if (hintEl) {
      hintEl.innerHTML = subjects.length
        ? subjects.map((s) => `<span class="badge text-bg-white border text-dark">${esc(s.name)} (${s.default_total_marks})</span>`).join('')
        : '<span class="text-danger small">No subjects configured for this class yet.</span>';
    }
    document.getElementById('bmi-preview-box')?.classList.add('d-none');
    document.getElementById('bmi-result-box')?.classList.add('d-none');
    showModal('bulkMarksImportModal');
  }

  async function downloadMarksTemplateCsv() {
    const qs = new URLSearchParams({ grade: state.activeGrade });
    if (state.school?.id != null) qs.set('school_id', String(state.school.id));
    const tid = document.getElementById('bmi-test-id')?.value || state.activeTestId;
    if (tid) qs.set('test_id', String(tid));
    try {
      const res = await fetch(`${API_BASE}/reports/import-template.csv?${qs.toString()}`, {
        headers: { Authorization: `Bearer ${getToken()}` },
      });
      if (!res.ok) throw new Error(`Template download failed (HTTP ${res.status})`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `marks_template_${state.activeGrade.replace(/[^A-Za-z0-9_-]+/g, '_')}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast('Pre-filled class marks CSV template downloaded!');
    } catch (err) {
      showToast(err.message, 'danger');
    }
  }

  function renderBulkMarksResult(res) {
    const box = document.getElementById('bmi-result-box');
    if (!box || !res) return;
    const errs = Array.isArray(res.errors) ? res.errors : [];
    const unmatched = Array.isArray(res.unmatched_columns) ? res.unmatched_columns : [];
    const matched = Array.isArray(res.matched_subjects) ? res.matched_subjects : [];
    const tone = res.students_updated > 0 ? (errs.length ? 'alert-warning' : 'alert-success') : 'alert-danger';
    box.className = `alert ${tone} rounded-3 small mb-0`;
    box.innerHTML = `
      <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
        <div class="fw-bold"><i class="bi bi-check2-circle me-1"></i>${esc(res.test_name || 'Exam')} (Class ${esc(res.grade || state.activeGrade)}) — ${res.total_rows || 0} row(s) processed</div>
        <div class="d-flex flex-wrap gap-1">
          <span class="badge text-bg-success">${res.students_updated || 0} Students Updated</span>
          <span class="badge text-bg-primary">${res.marks_saved || 0} Marks Saved</span>
          ${res.marks_cleared ? `<span class="badge text-bg-secondary">${res.marks_cleared} Cleared</span>` : ''}
          <span class="badge text-bg-warning">${res.skipped || 0} Skipped</span>
          <span class="badge text-bg-danger">${res.error_count || 0} Issues</span>
        </div>
      </div>
      ${matched.length ? `<div class="mb-1"><strong>Matched Subjects:</strong> ${matched.map((s) => `<span class="badge text-bg-light border text-dark me-1">${esc(s)}</span>`).join('')}</div>` : ''}
      ${unmatched.length ? `<div class="text-warning-emphasis mb-2"><strong>Ignored Unrecognized Columns:</strong> ${unmatched.map((c) => `<code>${esc(c)}</code>`).join(', ')}</div>` : ''}
      ${errs.length ? `
        <div class="bg-white border rounded-2 p-2" style="max-height: 150px; overflow-y: auto;">
          <div class="fw-bold text-danger mb-1">Row Issues:</div>
          <ul class="mb-0 ps-3">
            ${errs.map((e) => `<li><strong>Row ${e.row}</strong> (${esc(e.identifier)}): ${esc(e.error)}</li>`).join('')}
          </ul>
        </div>` : '<div>All exam marks imported cleanly and grades recalculated!</div>'}`;
    box.classList.remove('d-none');
  }


  function openBulkAttendanceImportModal() {
    if (!canEditStaff()) return;
    document.getElementById('form-bulk-attendance')?.reset();
    document.getElementById('bai-modal-subtitle').textContent = `Class ${state.activeGrade} • ${state.students.length} enrolled student(s) • Syncs straight to attendance history & drop-off alerts`;
    const mEl = document.getElementById('bai-template-month');
    if (mEl) mEl.value = state.analyticsMonth || todayIso().slice(0, 7);
    const ov = document.getElementById('bai-overwrite');
    if (ov) ov.checked = true;
    document.getElementById('bai-preview-box')?.classList.add('d-none');
    document.getElementById('bai-result-box')?.classList.add('d-none');
    showModal('bulkAttendanceImportModal');
  }

  async function downloadAttendanceTemplateCsv() {
    const monthVal = document.getElementById('bai-template-month')?.value || '';
    const fmtVal = document.getElementById('bai-template-format')?.value || 'matrix';
    const qs = new URLSearchParams({ grade: state.activeGrade, template_format: fmtVal });
    if (state.school?.id != null) qs.set('school_id', String(state.school.id));
    if (monthVal) qs.set('month', monthVal);
    try {
      const res = await fetch(`${API_BASE}/attendance/import-template.csv?${qs.toString()}`, {
        headers: { Authorization: `Bearer ${getToken()}` },
      });
      if (!res.ok) throw new Error(`Template download failed (HTTP ${res.status})`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `attendance_${fmtVal}_${state.activeGrade.replace(/[^A-Za-z0-9_-]+/g, '_')}_${monthVal || 'recent'}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast('Pre-filled attendance CSV template downloaded!');
    } catch (err) {
      showToast(err.message, 'danger');
    }
  }

  function renderBulkAttendanceResult(res) {
    const box = document.getElementById('bai-result-box');
    if (!box || !res) return;
    const errs = Array.isArray(res.errors) ? res.errors : [];
    const tone = res.records_saved > 0 ? (errs.length ? 'alert-warning' : 'alert-success') : 'alert-danger';
    box.className = `alert ${tone} rounded-3 small mb-0`;
    box.innerHTML = `
      <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
        <div class="fw-bold">
          <i class="bi bi-check2-circle me-1"></i>Attendance Import Complete
          <span class="badge text-bg-light border text-dark ms-1 text-uppercase">${esc(res.format_detected || 'matrix')}</span>
        </div>
        <div class="d-flex flex-wrap gap-1">
          <span class="badge text-bg-success">${res.inserted || 0} New</span>
          <span class="badge text-bg-primary">${res.updated || 0} Updated</span>
          <span class="badge text-bg-info">${res.students_updated || 0} Students</span>
          <span class="badge text-bg-warning">${res.skipped || 0} Skipped</span>
          <span class="badge text-bg-danger">${res.error_count || 0} Issues</span>
        </div>
      </div>
      <div class="mb-1"><strong>Date Range Covered:</strong> <span class="font-monospace">${esc(res.date_range || '—')}</span> (${res.date_count || 0} day(s))</div>
      ${errs.length ? `
        <div class="bg-white border rounded-2 p-2 mt-2" style="max-height: 150px; overflow-y: auto;">
          <div class="fw-bold text-danger mb-1">Row Issues:</div>
          <ul class="mb-0 ps-3">
            ${errs.map((e) => `<li><strong>Row ${e.row}</strong> (${esc(e.identifier)}): ${esc(e.error)}</li>`).join('')}
          </ul>
        </div>` : '<div>All attendance history rows saved and monthly analytics refreshed!</div>'}`;
    box.classList.remove('d-none');
  }


  function openBulkScheduleImportModal() {
    const canManage = canEditAdminOrMgmt();
    const canTeacherEdit = state.session?.role === 'teacher' && state.school?.role_permissions?.teacher?.sections?.schedule === 'edit';
    if (!canManage && !canTeacherEdit) {
      showToast('You do not have edit access to import schedules.', 'danger');
      return;
    }
    document.getElementById('form-bulk-schedule')?.reset();
    const schTeachers = state.schedule.teachers || state.teachers || [];
    const activeTid = state.schedule.active_teacher?.id || state.activeScheduleTeacherId || schTeachers[0]?.id || '';
    const sel = document.getElementById('bsch-default-teacher');
    if (sel) {
      if (canManage) {
        sel.disabled = false;
        sel.innerHTML = schTeachers.length
          ? schTeachers.map((t) => `<option value="${t.id}" ${Number(t.id) === Number(activeTid) ? 'selected' : ''}>${esc(t.emp_code ? `${t.emp_code} — ` : '')}${esc(t.full_name)}</option>`).join('')
          : '<option value="">No teachers found</option>';
      } else {
        const own = schTeachers.find((t) => Number(t.id) === Number(activeTid)) || schTeachers[0];
        sel.innerHTML = own ? `<option value="${own.id}" selected>${esc(own.emp_code ? `${own.emp_code} — ` : '')}${esc(own.full_name)}</option>` : '<option value="">My Schedule</option>';
        sel.disabled = true;
      }
    }
    const scopeSel = document.getElementById('bsch-template-scope');
    if (scopeSel) {
      scopeSel.value = 'teacher';
      scopeSel.disabled = !canManage;
    }
    const ov = document.getElementById('bsch-overwrite');
    if (ov) ov.checked = true;
    document.getElementById('bsch-modal-subtitle').textContent = `${schTeachers.length} faculty member(s) in school • Checks class double-booking automatically`;
    document.getElementById('bsch-preview-box')?.classList.add('d-none');
    document.getElementById('bsch-result-box')?.classList.add('d-none');
    showModal('bulkScheduleImportModal');
  }

  async function downloadScheduleTemplateCsv() {
    const scopeVal = document.getElementById('bsch-template-scope')?.value || 'teacher';
    const tid = document.getElementById('bsch-default-teacher')?.value || state.activeScheduleTeacherId;
    const qs = new URLSearchParams({ scope: scopeVal });
    if (state.school?.id != null) qs.set('school_id', String(state.school.id));
    if (scopeVal !== 'all' && tid) qs.set('teacher_id', String(tid));
    try {
      const res = await fetch(`${API_BASE}/teacher-schedules/import-template.csv?${qs.toString()}`, {
        headers: { Authorization: `Bearer ${getToken()}` },
      });
      if (!res.ok) throw new Error(`Template download failed (HTTP ${res.status})`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `teacher_schedule_template_${scopeVal}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showToast('Pre-filled weekly schedule CSV template downloaded!');
    } catch (err) {
      showToast(err.message, 'danger');
    }
  }

  function renderBulkScheduleResult(res) {
    const box = document.getElementById('bsch-result-box');
    if (!box || !res) return;
    const errs = Array.isArray(res.errors) ? res.errors : [];
    const tone = res.slots_saved > 0 ? (errs.length ? 'alert-warning' : 'alert-success') : 'alert-danger';
    box.className = `alert ${tone} rounded-3 small mb-0`;
    box.innerHTML = `
      <div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
        <div class="fw-bold"><i class="bi bi-check2-circle me-1"></i>Weekly Schedule Import Complete (${res.total_rows || 0} row(s) scanned)</div>
        <div class="d-flex flex-wrap gap-1">
          <span class="badge text-bg-success">${res.inserted || 0} Added</span>
          <span class="badge text-bg-primary">${res.updated || 0} Updated</span>
          <span class="badge text-bg-info">${res.teachers_updated || 0} Teacher(s)</span>
          ${res.cleared ? `<span class="badge text-bg-secondary">${res.cleared} Replaced</span>` : ''}
          <span class="badge text-bg-warning">${res.skipped || 0} Skipped</span>
          <span class="badge text-bg-danger">${res.error_count || 0} Issues</span>
        </div>
      </div>
      ${errs.length ? `
        <div class="bg-white border rounded-2 p-2" style="max-height: 150px; overflow-y: auto;">
          <div class="fw-bold text-danger mb-1">Row Issues / Conflicts:</div>
          <ul class="mb-0 ps-3">
            ${errs.map((e) => `<li><strong>Row ${e.row}</strong> (${esc(e.identifier)}): ${esc(e.error)}</li>`).join('')}
          </ul>
        </div>` : '<div>All period slots imported cleanly with zero class double-booking conflicts!</div>'}`;
    box.classList.remove('d-none');
  }

  // ---------- Dynamic View Event Binding ----------
  function bindJumpTabButtons(scopeEl = document) {
    scopeEl.querySelectorAll('[data-jump-tab]').forEach((b) => {
      const go = () => {
        state.activeTab = b.dataset.jumpTab;
        renderNav();
        renderView();
      };
      b.addEventListener('click', go);
      if (b.getAttribute('role') === 'button') {
        b.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            go();
          }
        });
      }
    });
  }

  function bindViewEvents() {
    bindJumpTabButtons(document);

    // Dashboard Hub live Workspace Modules filter search & category filter pills
    const modSearchInp = document.getElementById('module-search-input');
    const modClearBtn = document.getElementById('btn-clear-module-search');
    const modGridEl = document.getElementById('workspace-modules-grid');
    const modCountEl = document.getElementById('module-search-count');
    const modCatWrap = document.getElementById('workspace-category-pills');

    const updateModuleGridLive = (val = state.moduleSearch, nextCat = state.moduleCategory) => {
      state.moduleSearch = val;
      state.moduleCategory = nextCat || 'ALL';
      const q = String(val || '').trim();
      const { allVisible, filtered, activeCategory } = getFilteredWorkspaceModules(q, state.moduleCategory);
      if (modClearBtn) modClearBtn.classList.toggle('d-none', !q);
      if (modCatWrap) {
        modCatWrap.querySelectorAll('[data-ws-cat]').forEach((btn) => {
          btn.classList.toggle('active', btn.dataset.wsCat === activeCategory);
        });
      }
      if (modCountEl) {
        modCountEl.textContent = (q || activeCategory !== 'ALL')
          ? `${filtered.length} / ${allVisible.length} Modules`
          : `${allVisible.length} Modules`;
        window.SL_I18N?.apply(modCountEl);
      }
      if (modGridEl) {
        modGridEl.innerHTML = renderWorkspaceModuleCategories(filtered, q, activeCategory);
        bindJumpTabButtons(modGridEl);
        modGridEl.querySelectorAll('.btn-reset-module-search').forEach((rb) => {
          rb.addEventListener('click', () => {
            if (modSearchInp) {
              modSearchInp.value = '';
              modSearchInp.focus();
            }
            updateModuleGridLive('', 'ALL');
          });
        });
        window.SL_I18N?.apply(modGridEl);
      }
    };

    if (modCatWrap) {
      modCatWrap.querySelectorAll('[data-ws-cat]').forEach((btn) => {
        btn.addEventListener('click', () => {
          updateModuleGridLive(modSearchInp ? modSearchInp.value : state.moduleSearch, btn.dataset.wsCat);
        });
      });
    }

    if (modSearchInp) {
      modSearchInp.addEventListener('input', (e) => updateModuleGridLive(e.target.value, state.moduleCategory));
      modSearchInp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          const q = modSearchInp.value.trim();
          const { filtered } = getFilteredWorkspaceModules(q, state.moduleCategory);
          if (filtered.length > 0) {
            e.preventDefault();
            state.activeTab = filtered[0].id;
            renderNav();
            renderView();
          }
        } else if (e.key === 'Escape' && modSearchInp.value) {
          e.preventDefault();
          modSearchInp.value = '';
          updateModuleGridLive('', state.moduleCategory);
        }
      });
    }
    if (modClearBtn) {
      modClearBtn.addEventListener('click', () => {
        if (modSearchInp) {
          modSearchInp.value = '';
          modSearchInp.focus();
        }
        updateModuleGridLive('', state.moduleCategory);
      });
    }
    document.querySelectorAll('.btn-reset-module-search').forEach((rb) => {
      rb.addEventListener('click', () => {
        if (modSearchInp) {
          modSearchInp.value = '';
          modSearchInp.focus();
        }
        updateModuleGridLive('', 'ALL');
      });
    });


    // Management Details bindings
    const mgmtSearchInp = document.getElementById('mgmt-search-input');
    if (mgmtSearchInp) {
      mgmtSearchInp.addEventListener('input', (e) => {
        state.mgmtSearch = e.target.value;
        renderView();
        const fresh = document.getElementById('mgmt-search-input');
        if (fresh) { fresh.focus(); fresh.setSelectionRange(fresh.value.length, fresh.value.length); }
      });
    }
    document.getElementById('btn-open-add-mgmt')?.addEventListener('click', () => openManagementDetailsModal(null));
    document.querySelectorAll('.btn-edit-mgmt').forEach((b) => {
      b.addEventListener('click', () => {
        const m = (state.managementMembers || []).find((x) => Number(x.id) === Number(b.dataset.mgmtId));
        if (m) openManagementDetailsModal(m);
      });
    });
    document.querySelectorAll('.btn-del-mgmt').forEach((b) => {
      b.addEventListener('click', async () => {
        if (!canEditAdminOrMgmt()) return;
        if (!window.confirm(`Delete management member "${b.dataset.name}"?`)) return;
        try {
          await api(`/management-details/${b.dataset.mgmtId}`, { method: 'DELETE' });
          showToast('Management member removed', 'warning');
          await loadAllData();
        } catch (err) { showToast(err.message, 'danger'); }
      });
    });

    // Teacher Details tab search & add button (btn-edit-teacher / btn-del-teacher shared below)
    const teacherSearchInp = document.getElementById('teacher-search-input');
    if (teacherSearchInp) {
      teacherSearchInp.addEventListener('input', (e) => {
        state.teacherSearch = e.target.value;
        renderView();
        const fresh = document.getElementById('teacher-search-input');
        if (fresh) { fresh.focus(); fresh.setSelectionRange(fresh.value.length, fresh.value.length); }
      });
    }
    document.getElementById('btn-open-bulk-teachers')?.addEventListener('click', openBulkTeacherImportModal);
    document.getElementById('sch-teacher-select')?.addEventListener('change', (e) => {
      state.activeScheduleTeacherId = Number(e.target.value) || null;
      loadAllData();
    });
    document.getElementById('btn-open-bulk-schedule')?.addEventListener('click', openBulkScheduleImportModal);
    document.getElementById('btn-td-add-teacher')?.addEventListener('click', () => openTeacherDetailsModal(null));

    const searchInp = document.getElementById('student-search-input');
    if (searchInp) {
      searchInp.addEventListener('input', (e) => {
        state.studentSearch = e.target.value;
        renderView();
        const fresh = document.getElementById('student-search-input');
        if (fresh) { fresh.focus(); fresh.setSelectionRange(fresh.value.length, fresh.value.length); }
      });
    }

    document.getElementById('btn-open-bulk-students')?.addEventListener('click', openBulkStudentImportModal);
    document.getElementById('btn-open-add-student')?.addEventListener('click', () => openStudentDetailsModal(null));
    document.getElementById('btn-open-bulk-attendance')?.addEventListener('click', openBulkAttendanceImportModal);
    document.getElementById('btn-att-add-student')?.addEventListener('click', () => openStudentDetailsModal(null));

    document.querySelectorAll('.btn-edit-student').forEach((b) => {
      b.addEventListener('click', () => {
        const stu = state.students.find((s) => Number(s.id) === Number(b.dataset.stuId));
        if (stu) openStudentDetailsModal(stu);
      });
    });

    document.querySelectorAll('.btn-att-subtab').forEach((b) => {
      b.addEventListener('click', () => {
        state.attSubTab = b.dataset.subtab || 'daily';
        renderView();
      });
    });

    document.querySelectorAll('.btn-att-toggle').forEach((b) => {
      b.addEventListener('click', async () => {
        const nextStatus = String(b.dataset.status || '').toUpperCase();
        const stuId = b.dataset.stuId;
        try {
          await api(`/students/${stuId}/attendance`, { method: 'PATCH', body: JSON.stringify({ status: nextStatus }) });
          showToast(`Marked ${nextStatus}`);
          await loadAllData();
          if (canSendParentAttendanceWa() && (nextStatus === 'HALF-DAY' || nextStatus === 'ABSENT')) {
            openStudentAttendanceWaModal(stuId, nextStatus);
          }
        } catch (err) { showToast(err.message, 'danger'); }
      });
    });

    document.querySelectorAll('.btn-att-wa-notify').forEach((b) => {
      b.addEventListener('click', () => {
        openStudentAttendanceWaModal(b.dataset.stuId, b.dataset.status);
      });
    });

    document.getElementById('btn-load-att-monthly')?.addEventListener('click', () => {
      state.attReportMonth = document.getElementById('att-rep-month')?.value || todayIso().slice(0, 7);
      state.attReportGrade = document.getElementById('att-rep-grade-scope')?.value || 'CURRENT';
      loadAllData();
    });

    document.getElementById('btn-export-att-monthly-csv')?.addEventListener('click', () => {
      const d = state.attReportData || {};
      exportAttendanceReportCsv(
        d.records || [],
        ['Class', 'Roll No', 'Student Name', 'Logged Days', 'Present', 'Half-Day', 'Absent', 'Attendance %'],
        (r) => [r.class_section, r.roll_no, r.full_name, r.total_days, r.present_days, r.half_days, r.absent_days, `${r.attendance_pct}%`],
        `student_attendance_monthly_${d.start_date || 'report'}.csv`,
      );
    });

    document.getElementById('btn-load-att-custom')?.addEventListener('click', () => {
      const sVal = document.getElementById('att-custom-start')?.value;
      const eVal = document.getElementById('att-custom-end')?.value;
      if (!sVal || !eVal) { showToast('Select both From Date and To Date.', 'warning'); return; }
      state.attCustomStart = sVal;
      state.attCustomEnd = eVal;
      state.attCustomGrade = document.getElementById('att-custom-grade-scope')?.value || 'CURRENT';
      loadAllData();
    });

    document.getElementById('btn-export-att-custom-csv')?.addEventListener('click', () => {
      const d = state.attCustomReportData || {};
      exportAttendanceReportCsv(
        d.records || [],
        ['Class', 'Roll No', 'Student Name', 'Logged Days', 'Present', 'Half-Day', 'Absent', 'Attendance %'],
        (r) => [r.class_section, r.roll_no, r.full_name, r.total_days, r.present_days, r.half_days, r.absent_days, `${r.attendance_pct}%`],
        `student_attendance_custom_${d.start_date || 'from'}_to_${d.end_date || 'to'}.csv`,
      );
    });

    document.getElementById('btn-mark-all-present')?.addEventListener('click', async () => {
      const pending = state.students.filter((s) => (s.status || '').toUpperCase() !== 'PRESENT');
      await Promise.all(pending.map((s) => api(`/students/${s.id}/attendance`, { method: 'PATCH', body: JSON.stringify({ status: 'PRESENT' }) })));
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
        } catch (err) { showToast(err.message, 'danger'); }
      });
    });

    document.getElementById('report-test-select')?.addEventListener('change', (e) => {
      state.activeTestId = Number(e.target.value) || null;
      loadAllData();
    });
    document.getElementById('btn-del-active-test')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      const tid = btn.dataset.testId;
      const tname = btn.dataset.testName || 'this exam';
      if (!tid || !window.confirm(`Delete exam "${tname}" and all marks recorded for it?`)) return;
      try {
        await api(`/tests/${tid}`, { method: 'DELETE' });
        state.activeTestId = null;
        showToast(`Deleted exam "${tname}"`, 'warning');
        await loadAllData();
      } catch (err) { showToast(err.message, 'danger'); }
    });
    document.getElementById('btn-open-marks-grid')?.addEventListener('click', () => openMarksGridModal('auto'));
    document.getElementById('btn-col-open-marks-grid')?.addEventListener('click', () => openMarksGridModal('split'));
    document.getElementById('btn-open-bulk-marks')?.addEventListener('click', openBulkMarksImportModal);
    document.getElementById('btn-open-new-notice')?.addEventListener('click', () => openNoticeModal(null));
    document.querySelectorAll('.btn-notice-filter').forEach((b) => {
      b.addEventListener('click', () => {
        state.noticeFilter = b.dataset.filter || 'LIVE';
        renderView();
      });
    });
    document.querySelectorAll('.btn-edit-notice').forEach((b) => {
      b.addEventListener('click', () => {
        const n = (state.notices || []).find((x) => String(x.id) === String(b.dataset.id));
        if (n) openNoticeModal(n);
      });
    });
    document.querySelectorAll('.btn-publish-notice-now').forEach((b) => {
      b.addEventListener('click', async () => {
        try {
          await api(`/notices/${b.dataset.id}`, { method: 'PATCH', body: JSON.stringify({ publish_at: '' }) });
          showToast('Notice is now LIVE!');
          await loadAllData();
        } catch (err) { showToast(err.message, 'danger'); }
      });
    });
    document.getElementById('digest-week-end')?.addEventListener('change', (e) => {
      state.digestWeekEnd = e.target.value || '';
      fetchPrincipalDigest();
    });
    document.getElementById('btn-refresh-digest')?.addEventListener('click', () => fetchPrincipalDigest());
    document.getElementById('btn-print-digest')?.addEventListener('click', () => {
      const sheet = document.getElementById('principal-digest-sheet');
      if (!sheet) return;
      const w = window.open('', '_blank', 'width=920,height=1050');
      if (!w) return;
      w.document.write(`<!doctype html><html><head><title>Monday-Morning Principal Digest</title>
        <link rel="stylesheet" href="/static/vendor/bootstrap.min.css" onerror="this.onerror=null;this.href='https://cdn.jsdelivr.net/npm/bootstrap@5.3.9/dist/css/bootstrap.min.css';" />
        <link rel="stylesheet" href="/static/dashboard.css?v=75" />
        <style>
          @page { size: A4 portrait; margin: 9mm; }
          body { background: #fff !important; margin: 0; padding: 0; font-size: 11px; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
          #principal-digest-sheet { border: none !important; box-shadow: none !important; padding: 0 !important; }
          .sl-digest-bar-track { height: 54px !important; }
          table { font-size: 10px !important; }
          td, th { padding: 3px 5px !important; }
        </style>
        </head><body>${sheet.outerHTML}<script>window.onload=function(){setTimeout(function(){window.print();},280);};<\/script></body></html>`);
      w.document.close();
    });

    document.querySelectorAll('.btn-open-marks').forEach((b) => {
      b.addEventListener('click', () => openEditMarksModal(b.dataset.stuId));
    });

    document.querySelectorAll('.btn-del-subject').forEach((b) => {
      b.addEventListener('click', async () => {
        if (!window.confirm(`Delete subject "${b.dataset.subName}" from Class ${state.activeGrade}?`)) return;
        try {
          await api(`/subjects/${b.dataset.subId}`, { method: 'DELETE' });
          showToast('Subject deleted', 'warning');
          await loadAllData();
        } catch (err) { showToast(err.message, 'danger'); }
      });
    });

    document.getElementById('btn-open-school-upi')?.addEventListener('click', () => {
      document.getElementById('upi-id-input').value = state.school?.upi_id || '';
      document.getElementById('upi-payee-input').value = state.school?.upi_payee_name || state.school?.short_name || '';
      showModal('schoolUpiModal');
    });

    document.getElementById('btn-open-fee-structure')?.addEventListener('click', () => {
      renderFeeStructureModalBody();
      showModal('feeStructureModal');
    });

    document.querySelectorAll('.btn-open-stu-fee').forEach((b) => {
      b.addEventListener('click', () => openStudentFeeModal(b.dataset.stuId));
    });





    // PU & Degree College Suite dynamic bindings
    document.querySelectorAll('.btn-college-subtab').forEach((b) => {
      b.addEventListener('click', () => {
        state.collegeSubTab = b.dataset.subtab || 'streams';
        renderView();
      });
    });
    document.querySelectorAll('.btn-col-cat-mode').forEach((b) => {
      b.addEventListener('click', () => {
        state.collegeCatalogMode = b.dataset.mode || 'PU';
        const cat = state.collegeCatalog || {};
        const keys = Object.keys(state.collegeCatalogMode === 'PU' ? (cat.pu_streams || {}) : (cat.degree_programs || {}));
        state.collegeCatalogStream = keys[0] || '';
        renderView();
      });
    });
    document.querySelectorAll('.btn-col-cat-stream').forEach((b) => {
      b.addEventListener('click', () => {
        state.collegeCatalogStream = b.dataset.stream || '';
        renderView();
      });
    });
    document.getElementById('btn-open-college-cohort')?.addEventListener('click', openCollegeCohortModal);
    document.querySelectorAll('.btn-switch-college-cohort').forEach((b) => {
      b.addEventListener('click', async () => {
        state.activeGrade = b.dataset.grade;
        state.activeTestId = null;
        const sel = document.getElementById('active-class-select');
        if (sel) sel.value = state.activeGrade;
        await loadAllData();
      });
    });
    document.querySelectorAll('.btn-apply-stream-subs').forEach((b) => {
      b.addEventListener('click', async () => {
        const lvl = b.dataset.level;
        const stream = b.dataset.stream;
        const comb = b.dataset.comb;
        const sem = Number(b.dataset.sem || 0);
        if (!window.confirm(`Apply ${stream} — ${comb} subjects to active batch "${state.activeGrade}"?`)) return;
        try {
          const res = await api('/college/seed-stream-subjects', {
            method: 'POST',
            body: JSON.stringify({
              school_id: state.school?.id,
              grade: state.activeGrade,
              program_level: lvl,
              stream,
              combination: comb,
              semester_no: sem,
              replace_existing: true,
            }),
          });
          showToast(`Applied ${res.subjects_applied || 0} stream subjects to ${state.activeGrade}!`);
          await loadClasses();
          await loadAllData();
        } catch (err) { showToast(err.message, 'danger'); }
      });
    });
    document.getElementById('col-exam-select')?.addEventListener('change', (e) => {
      state.activeTestId = Number(e.target.value) || null;
      loadAllData();
    });
    document.querySelectorAll('.btn-edit-college-rec').forEach((b) => {
      b.addEventListener('click', () => openCollegeStudentRecordModal(b.dataset.stuId));
    });
    document.querySelectorAll('.btn-preview-hall-ticket').forEach((b) => {
      b.addEventListener('click', () => openHallTicketModal(b.dataset.stuId));
    });

    // Graphical Analysis bindings
    document.getElementById('analytics-test-select')?.addEventListener('change', (e) => {
      state.activeTestId = Number(e.target.value) || null;
      loadAllData();
    });
    document.getElementById('analytics-att-month')?.addEventListener('change', (e) => {
      state.analyticsMonth = e.target.value || todayIso().slice(0, 7);
      loadAllData();
    });
    document.getElementById('btn-print-analytics')?.addEventListener('click', () => window.print());
    document.getElementById('btn-analytics-class-mgr')?.addEventListener('click', openClassManagerModal);

    // Role Permissions Manager bindings
    document.querySelectorAll('.btn-perm-roletab').forEach((b) => {
      b.addEventListener('click', () => {
        state.permsRoleTab = b.dataset.prole || 'teacher';
        renderView();
      });
    });
    document.querySelectorAll('.btn-perm-sec').forEach((b) => {
      b.addEventListener('click', () => {
        if (!state.permsDraft) return;
        const rk = state.permsRoleTab === 'student' ? 'student' : 'teacher';
        state.permsDraft[rk].sections[b.dataset.secKey] = b.dataset.secVal;
        renderView();
      });
    });
    document.querySelectorAll('.chk-perm-feat').forEach((chk) => {
      chk.addEventListener('change', () => {
        if (!state.permsDraft) return;
        const rk = state.permsRoleTab === 'student' ? 'student' : 'teacher';
        state.permsDraft[rk].features[chk.dataset.featKey] = chk.checked;
      });
    });
    document.querySelectorAll('.chk-perm-field').forEach((chk) => {
      chk.addEventListener('change', () => {
        if (!state.permsDraft) return;
        const rk = state.permsRoleTab === 'student' ? 'student' : 'teacher';
        state.permsDraft[rk].details_fields[chk.dataset.fieldKey] = chk.checked;
      });
    });
    document.getElementById('btn-save-perms')?.addEventListener('click', async () => {
      if (!state.school?.id || !state.permsDraft) return;
      try {
        const updatedSchool = await api(`/schools/${state.school.id}/permissions`, {
          method: 'PUT',
          body: JSON.stringify({
            teacher: state.permsDraft.teacher,
            student: state.permsDraft.student,
          }),
        });
        if (updatedSchool?.role_permissions) {
          state.rolePermissions = updatedSchool.role_permissions;
          state.permsDraft = JSON.parse(JSON.stringify(updatedSchool.role_permissions));
        }
        showToast('Role permissions saved!');
        await loadAllData();
      } catch (err) { showToast(err.message, 'danger'); }
    });

    // UDISE+ Pre-Flight Validator bindings
    document.querySelectorAll('.btn-udise-scope').forEach((b) => {
      b.addEventListener('click', () => {
        state.udiseScope = b.dataset.scope === 'all' ? 'all' : 'grade';
        loadAllData();
      });
    });
    document.getElementById('btn-revalidate-udise')?.addEventListener('click', async () => {
      await loadAllData();
      showToast('UDISE+ validation refreshed!');
    });
    document.getElementById('btn-export-udise-csv')?.addEventListener('click', () => downloadUdiseCsv(state.udiseScope));
    document.getElementById('btn-reports-export-udise')?.addEventListener('click', () => downloadUdiseCsv('grade'));
    document.querySelectorAll('.btn-udise-fix-stu').forEach((b) => {
      b.addEventListener('click', () => openUdiseStudentFix(b.dataset.stuId, 'profile'));
    });
    document.querySelectorAll('.btn-udise-fix-dpdp').forEach((b) => {
      b.addEventListener('click', () => openUdiseStudentFix(b.dataset.stuId, 'dpdp'));
    });

    // Activity Logs bindings
    document.getElementById('btn-refresh-activity')?.addEventListener('click', async () => {
      await loadAllData();
      showToast('Activity logs refreshed!');
    });
    document.getElementById('btn-export-activity-csv')?.addEventListener('click', downloadActivityLogsCsv);
    document.getElementById('form-activity-filters')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      state.activityFilters = {
        actor_role: document.getElementById('af-role').value,
        action_type: document.getElementById('af-action').value,
        module: document.getElementById('af-module').value || 'ALL',
        start_date: document.getElementById('af-start').value,
        end_date: document.getElementById('af-end').value,
        search: document.getElementById('af-search').value.trim(),
      };
      await loadAllData();
    });
    document.getElementById('btn-reset-activity-filters')?.addEventListener('click', async () => {
      state.activityFilters = { actor_role: '', action_type: '', module: 'ALL', search: '', start_date: '', end_date: '' };
      await loadAllData();
    });
    document.querySelectorAll('.btn-view-act-log').forEach((b) => {
      b.addEventListener('click', () => openActivityDetailModal(b.dataset.logId));
    });

    // PARAKH HPC bindings
    document.getElementById('hpc-student-select')?.addEventListener('change', async (e) => {
      state.hpcStudentId = Number(e.target.value) || null;
      if (state.hpcStudentId) {
        state.parakhData = await api(`/students/${state.hpcStudentId}/parakh`).catch(() => ({ student_id: state.hpcStudentId, parakh_voices: null, micro_logs: [] }));
      }
      renderView();
    });
    document.getElementById('btn-print-hpc')?.addEventListener('click', printParakhHpcCard);
    document.getElementById('btn-open-add-microlog')?.addEventListener('click', () => {
      const stu = state.students.find((s) => Number(s.id) === Number(state.hpcStudentId));
      document.getElementById('ml-modal-subtitle').textContent = stu ? `${stu.full_name} (Roll #${stu.roll_no}, Class ${stu.grade})` : '';
      document.getElementById('form-add-microlog')?.reset();
      document.getElementById('ml-date').value = todayIso();
      showModal('addMicroLogModal');
    });
    document.getElementById('hpc-quick-voice')?.addEventListener('change', (e) => { state.quickLogVoice = e.target.value; });
    document.getElementById('hpc-quick-level')?.addEventListener('change', (e) => { state.quickLogLevel = e.target.value; });
    document.querySelectorAll('.btn-quick-chip').forEach((b) => {
      b.addEventListener('click', async () => {
        if (!state.hpcStudentId) return;
        try {
          await api(`/students/${state.hpcStudentId}/micro-logs`, {
            method: 'POST',
            body: JSON.stringify({
              voice: state.quickLogVoice || 'TEACHER',
              domain: b.dataset.domain || 'Cognitive',
              level: state.quickLogLevel || 'Proficient',
              tag: b.dataset.tag,
              note: '',
              logged_date: todayIso(),
            }),
          });
          showToast(`Logged "${b.dataset.tag}"`);
          await loadAllData();
        } catch (err) { showToast(err.message, 'danger'); }
      });
    });
    document.querySelectorAll('.btn-del-microlog').forEach((b) => {
      b.addEventListener('click', async () => {
        try {
          await api(`/micro-logs/${b.dataset.logId}`, { method: 'DELETE' });
          showToast('Micro-log removed', 'warning');
          await loadAllData();
        } catch (err) { showToast(err.message, 'danger'); }
      });
    });
    document.getElementById('form-parakh-voices')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!state.hpcStudentId) return;
      try {
        await api(`/students/${state.hpcStudentId}/parakh`, {
          method: 'PUT',
          body: JSON.stringify({
            stage: document.getElementById('hpc-stage').value,
            self_reflection: document.getElementById('hpc-self-ref').value.trim(),
            peer_feedback: document.getElementById('hpc-peer-fb').value.trim(),
            parent_input: document.getElementById('hpc-parent-inp').value.trim(),
            domains: {
              cognitive: document.getElementById('hpc-dom-cog').value,
              socio_emotional: document.getElementById('hpc-dom-soc').value,
              physical_art: document.getElementById('hpc-dom-phy').value,
            },
          }),
        });
        showToast('4-Voice PARAKH HPC saved!');
        await loadAllData();
      } catch (err) { showToast(err.message, 'danger'); }
    });

    // DPDP Vault bindings
    document.querySelectorAll('.btn-edit-dpdp').forEach((b) => {
      b.addEventListener('click', () => openDpdpConsentModal(b.dataset.stuId));
    });
    document.querySelectorAll('.btn-erase-dpdp').forEach((b) => {
      b.addEventListener('click', () => openDpdpEraseModal(b.dataset.stuId));
    });

    // Teachers & Reviews bindings
    document.querySelectorAll('.btn-teacher-subtab').forEach((b) => {
      b.addEventListener('click', () => {
        state.teacherSubTab = b.dataset.subtab || 'attendance';
        renderView();
      });
    });
    document.getElementById('teacher-att-date')?.addEventListener('change', (e) => {
      state.teacherAttDate = e.target.value || todayIso();
      loadAllData();
    });
    document.getElementById('btn-open-add-teacher')?.addEventListener('click', () => openTeacherDetailsModal(null));
    document.getElementById('btn-open-tar')?.addEventListener('click', () => {
      const modeSel = document.getElementById('tar-mode-select');
      if (modeSel) modeSel.value = 'month';
      document.getElementById('tar-month-wrap')?.classList.remove('d-none');
      document.getElementById('tar-range-wrap')?.classList.add('d-none');
      document.getElementById('tar-month-input').value = todayIso().slice(0, 7);
      document.getElementById('tar-start-input').value = todayIso().slice(0, 8) + '01';
      document.getElementById('tar-end-input').value = todayIso();
      showModal('teacherAttReportModal');
      loadTeacherAttendanceReportModal();
    });
    document.getElementById('btn-mark-all-teachers')?.addEventListener('click', async () => {
      try {
        await api('/teachers/mark-all-present', {
          method: 'POST',
          body: JSON.stringify({ school_id: state.school?.id, att_date: state.teacherAttDate || todayIso() }),
        });
        showToast('All teachers marked PRESENT');
        await loadAllData();
      } catch (err) { showToast(err.message, 'danger'); }
    });
    document.querySelectorAll('.btn-teacher-att').forEach((b) => {
      b.addEventListener('click', async () => {
        try {
          await api(`/teachers/${b.dataset.teacherId}/attendance`, {
            method: 'POST',
            body: JSON.stringify({ att_date: state.teacherAttDate || todayIso(), status: b.dataset.status, note: '' }),
          });
          showToast(`Teacher marked ${b.dataset.status}`);
          await loadAllData();
        } catch (err) { showToast(err.message, 'danger'); }
      });
    });
    document.querySelectorAll('.btn-edit-teacher').forEach((b) => {
      b.addEventListener('click', () => {
        const t = state.teachers.find((x) => Number(x.id) === Number(b.dataset.teacherId));
        if (t) openTeacherDetailsModal(t);
      });
    });
    document.querySelectorAll('.btn-del-teacher').forEach((b) => {
      b.addEventListener('click', async () => {
        if (!canEditAdminOrMgmt()) { showToast('Only Admin & Management can delete teacher details.', 'danger'); return; }
        if (!window.confirm(`Delete teacher "${b.dataset.name}"?`)) return;
        try {
          await api(`/teachers/${b.dataset.teacherId}`, { method: 'DELETE' });
          showToast('Teacher removed', 'warning');
          await loadAllData();
        } catch (err) { showToast(err.message, 'danger'); }
      });
    });
    document.getElementById('rev-filter-teacher')?.addEventListener('change', (e) => {
      state.reviewFilterTeacherId = e.target.value || '';
      loadAllData();
    });
    document.querySelectorAll('.btn-del-review').forEach((b) => {
      b.addEventListener('click', async () => {
        if (!window.confirm('Delete this confidential review?')) return;
        try {
          await api(`/teacher-reviews/${b.dataset.reviewId}`, { method: 'DELETE' });
          showToast('Review deleted', 'warning');
          await loadAllData();
        } catch (err) { showToast(err.message, 'danger'); }
      });
    });
    document.getElementById('btn-open-submit-review')?.addEventListener('click', openSubmitReviewModal);

    // Certificates bindings
    document.getElementById('btn-open-issue-cert')?.addEventListener('click', openIssueCertModal);
    document.getElementById('btn-open-verify-cert')?.addEventListener('click', () => {
      document.getElementById('verify-serial-input').value = '';
      document.getElementById('verify-cert-result').innerHTML = '';
      showModal('verifyCertModal');
    });
    document.querySelectorAll('.btn-preview-cert').forEach((b) => {
      b.addEventListener('click', () => {
        const cert = state.certificates.find((c) => Number(c.id) === Number(b.dataset.certId));
        if (cert) openPreviewCertModal(cert);
      });
    });
    document.querySelectorAll('.btn-del-cert').forEach((b) => {
      b.addEventListener('click', async () => {
        if (!window.confirm(`Delete certificate ${b.dataset.serial}?`)) return;
        try {
          await api(`/certificates/${b.dataset.certId}`, { method: 'DELETE' });
          showToast('Certificate deleted', 'warning');
          await loadAllData();
        } catch (err) { showToast(err.message, 'danger'); }
      });
    });

    // PTM bindings
    document.getElementById('btn-open-generate-ptm')?.addEventListener('click', () => {
      document.getElementById('ptm-gen-date').value = todayIso();
      document.getElementById('ptm-gen-room').value = `Room ${state.activeGrade}`;
      showModal('generatePtmModal');
    });
    document.getElementById('btn-clear-ptm')?.addEventListener('click', async () => {
      if (!window.confirm(`Clear all PTM slots for Class ${state.activeGrade}?`)) return;
      try {
        const qs = new URLSearchParams({ grade: state.activeGrade });
        if (state.school?.id) qs.set('school_id', String(state.school.id));
        await api(`/ptm-slots?${qs.toString()}`, { method: 'DELETE' });
        showToast('PTM slots cleared', 'warning');
        await loadAllData();
      } catch (err) { showToast(err.message, 'danger'); }
    });
    document.querySelectorAll('.btn-edit-ptm').forEach((b) => {
      b.addEventListener('click', () => openEditPtmSlotModal(b.dataset.slotId));
    });
    document.querySelectorAll('.btn-wa-ptm').forEach((b) => {
      b.addEventListener('click', async () => {
        const sl = state.ptmSlots.find((x) => Number(x.id) === Number(b.dataset.slotId));
        if (!sl) return;
        const stu = state.students.find((s) => Number(s.id) === Number(sl.student_id));
        const rec = stu?.alert_contacts?.recipients?.[0] || null;
        const msg = `Namaste! PTM slot for ${sl.full_name} (Class ${sl.grade}, Roll #${sl.roll_no}) at ${state.school?.short_name || 'School'}: Date ${sl.ptm_date}, Time ${sl.start_time}-${sl.end_time}, ${sl.room || 'Classroom'}.`;
        const waUrl = rec?.wa_phone
          ? `https://wa.me/${rec.wa_phone}?text=${encodeURIComponent(msg)}`
          : `https://wa.me/?text=${encodeURIComponent(msg)}`;
        window.open(waUrl, '_blank', 'noopener,noreferrer');
        if (sl.status === 'SCHEDULED') {
          try {
            await api(`/ptm-slots/${sl.id}`, { method: 'PATCH', body: JSON.stringify({ status: 'SENT' }) });
            await loadAllData();
          } catch (_) {}
        }
      });
    });

    // Calendar & WhatsApp Group bindings
    document.getElementById('btn-open-add-cal-event')?.addEventListener('click', () => openCalendarEventModal(null));
    document.getElementById('btn-config-wa-group')?.addEventListener('click', openWaGroupModal);
    document.getElementById('btn-toggle-wa-members')?.addEventListener('click', () => {
      state.showWaMembers = !state.showWaMembers;
      renderView();
    });
    document.getElementById('btn-sync-wa-group')?.addEventListener('click', async (e) => {
      const gid = e.currentTarget.dataset.groupId;
      try {
        await api(`/whatsapp-groups/${gid}/sync`, { method: 'POST' });
        showToast('WhatsApp Group roster synced!');
        await loadAllData();
      } catch (err) { showToast(err.message, 'danger'); }
    });
    document.getElementById('btn-run-due-reminders')?.addEventListener('click', async () => {
      try {
        const qs = new URLSearchParams({ grade: state.activeGrade });
        if (state.school?.id) qs.set('school_id', String(state.school.id));
        const res = await api(`/calendar/reminders/run-due?${qs.toString()}`, { method: 'POST' });
        showToast(`Dispatched ${res?.dispatched_count || 0} due reminder(s)!`);
        await loadAllData();
      } catch (err) { showToast(err.message, 'danger'); }
    });
    document.querySelectorAll('.btn-cal-filter').forEach((b) => {
      b.addEventListener('click', () => {
        state.calendarTypeFilter = b.dataset.calType || 'ALL';
        renderView();
      });
    });
    document.querySelectorAll('.btn-edit-cal-event').forEach((b) => {
      b.addEventListener('click', () => {
        const ev = (state.calendarData?.events || []).find((x) => Number(x.id) === Number(b.dataset.eventId));
        if (ev) openCalendarEventModal(ev);
      });
    });
    document.querySelectorAll('.btn-open-send-rem').forEach((b) => {
      b.addEventListener('click', () => openSendReminderModal(b.dataset.eventId));
    });
    document.querySelectorAll('.btn-del-cal-event').forEach((b) => {
      b.addEventListener('click', async () => {
        if (!window.confirm(`Delete event "${b.dataset.title}"?`)) return;
        try {
          await api(`/calendar/events/${b.dataset.eventId}`, { method: 'DELETE' });
          showToast('Event deleted', 'warning');
          await loadAllData();
        } catch (err) { showToast(err.message, 'danger'); }
      });
    });


    document.querySelectorAll('.btn-toggle-diary').forEach((b) => {
      b.addEventListener('click', async () => {
        try {
          await api(`/diary/${b.dataset.id}`, { method: 'PATCH', body: JSON.stringify({ done: b.dataset.done !== '1' }) });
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
          await api(`/notices/${b.dataset.id}`, { method: 'PATCH', body: JSON.stringify({ pinned: b.dataset.pinned !== '1' }) });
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

    document.querySelectorAll('.btn-clear-task').forEach((b) => {
      b.addEventListener('click', () => {
        const key = b.dataset.taskKey;
        if (!key) return;
        dismissCompletedMainTasks([key]);
        showToast('Completed task cleared from main page', 'info');
      });
    });

    document.getElementById('btn-clear-completed-leaves')?.addEventListener('click', () => {
      const keys = (state.leaves || []).filter(isCompletedLeave).map((lv) => `leave:${lv.id}`);
      if (!keys.length) return;
      dismissCompletedMainTasks(keys);
      showToast('Completed leave notifications cleared from main page', 'info');
    });

    document.querySelectorAll('.btn-leave-act').forEach((b) => {
      b.addEventListener('click', async () => {
        try {
          const resLv = await api(`/leaves/${b.dataset.id}/action`, { method: 'PATCH', body: JSON.stringify({ action: b.dataset.act, remarks: '' }) });
          const msg = resLv.status === 'RECOMMENDED'
            ? 'Leave approved & forwarded to next approver!'
            : (resLv.status === 'APPROVED' ? 'Leave approved!' : (resLv.status === 'CANCELLED' ? 'Leave cancelled' : 'Leave rejected'));
          showToast(msg, resLv.status === 'REJECTED' || resLv.status === 'CANCELLED' ? 'warning' : 'success');
          await loadAllData();
        } catch (err) { showToast(err.message, 'danger'); }
      });
    });
  }

  // ---------- Image Compressor for Passport Photo Upload ----------
  function compressImageToDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Could not read selected file.'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('Invalid image file.'));
        img.onload = () => {
          const maxDim = 360;
          const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
          const canvas = document.createElement('canvas');
          canvas.width = Math.round(img.width * scale);
          canvas.height = Math.round(img.height * scale);
          canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL('image/jpeg', 0.8));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  // ---------- Global Static Listeners (Modals & Navbar) ----------
  function bindStaticListeners() {
    document.getElementById('diary-due').value = todayIso();
    document.getElementById('leave-start').value = todayIso();
    document.getElementById('leave-end').value = todayIso();
    ['leave-type', 'leave-start', 'leave-end'].forEach((lid) => {
      document.getElementById(lid)?.addEventListener('change', refreshLeaveFlowPreview);
    });
    document.getElementById('applyLeaveModal')?.addEventListener('show.bs.modal', refreshLeaveFlowPreview);

    document.getElementById('brand-reload-link')?.addEventListener('click', (e) => {
      e.preventDefault();
      state.activeTab = 'overview';
      renderNav();
      loadAllData();
    });

    document.getElementById('active-class-select')?.addEventListener('change', (e) => {
      state.activeGrade = e.target.value;
      state.activeTestId = null;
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

    // Save Student Details (Add or Edit)
    document.getElementById('form-student-details')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const stuId = document.getElementById('sd-student-id').value.trim();
      const payload = {
        school_id: state.school?.id,
        roll_no: document.getElementById('sd-roll').value.trim(),
        full_name: document.getElementById('sd-name').value.trim(),
        grade: document.getElementById('sd-grade').value || state.activeGrade,
        admission_date: document.getElementById('sd-admission-date').value.trim(),
        dob: document.getElementById('sd-dob').value.trim(),
        student_phone: document.getElementById('sd-student-phone')?.value.trim() || '',
        email: document.getElementById('sd-email').value.trim(),
        parent_email: document.getElementById('sd-parent-email').value.trim(),
        father_name: document.getElementById('sd-father-name').value.trim(),
        father_phone: document.getElementById('sd-father-phone').value.trim(),
        father_occupation: document.getElementById('sd-father-occ').value.trim(),
        mother_name: document.getElementById('sd-mother-name').value.trim(),
        mother_phone: document.getElementById('sd-mother-phone').value.trim(),
        mother_occupation: document.getElementById('sd-mother-occ').value.trim(),
        guardian_name: document.getElementById('sd-guardian-name').value.trim(),
        guardian_relation: document.getElementById('sd-guardian-rel').value.trim(),
        guardian_phone: document.getElementById('sd-guardian-phone').value.trim(),
        address_line1: document.getElementById('sd-addr1').value.trim(),
        address_line2: document.getElementById('sd-addr2').value.trim(),
        city: document.getElementById('sd-city').value.trim(),
        state: document.getElementById('sd-state').value.trim(),
        pincode: document.getElementById('sd-pincode').value.trim(),
        commute_mode: document.getElementById('sd-commute-mode').value.trim(),
        commute_details: document.getElementById('sd-commute-details').value.trim(),
      };
      try {
        if (stuId) {
          delete payload.school_id;
          await api(`/students/${stuId}`, { method: 'PATCH', body: JSON.stringify(payload) });
          showToast('Student profile updated!');
        } else {
          await api('/students', { method: 'POST', body: JSON.stringify(payload) });
          showToast('Student added!');
        }
        hideModal('studentDetailsModal');
        await loadAllData();
      } catch (err) { showToast(err.message, 'danger'); }
    });

    // Student Passport Photo Upload / Remove
    document.getElementById('btn-upload-stu-photo')?.addEventListener('click', async () => {
      const stuId = document.getElementById('sd-student-id').value.trim();
      const file = document.getElementById('sd-photo-file').files?.[0];
      if (!stuId || !file) { showToast('Choose a JPEG, PNG, or WebP photo first.', 'warning'); return; }
      try {
        const dataUrl = await compressImageToDataUrl(file);
        await api(`/students/${stuId}/photo`, { method: 'PATCH', body: JSON.stringify({ photo_data: dataUrl }) });
        document.getElementById('sd-photo-preview-wrap').innerHTML = '<span class="badge text-bg-success"><i class="bi bi-check-circle me-1"></i>Passport photo uploaded</span>';
        showToast('Passport photo saved!');
        await loadAllData();
      } catch (err) { showToast(err.message, 'danger'); }
    });

    document.getElementById('btn-remove-stu-photo')?.addEventListener('click', async () => {
      const stuId = document.getElementById('sd-student-id').value.trim();
      if (!stuId) return;
      try {
        await api(`/students/${stuId}/photo`, { method: 'PATCH', body: JSON.stringify({ photo_data: '' }) });
        document.getElementById('sd-photo-preview-wrap').innerHTML = '<span class="text-muted">Photo removed</span>';
        showToast('Passport photo removed', 'warning');
        await loadAllData();
      } catch (err) { showToast(err.message, 'danger'); }
    });

    // Add Test
    document.getElementById('form-add-test')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const created = await api('/tests', {
          method: 'POST',
          body: JSON.stringify({
            school_id: state.school?.id,
            grade: state.activeGrade,
            name: document.getElementById('test-name').value.trim(),
            test_date: document.getElementById('test-date').value,
          }),
        });
        if (created?.id) state.activeTestId = created.id;
        e.target.reset();
        hideModal('addTestModal');
        showToast('Exam / Test created!');
        await loadAllData();
      } catch (err) { showToast(err.message, 'danger'); }
    });

    // Add Subject
    document.getElementById('form-add-subject')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const totM = Number(document.getElementById('subject-max-marks').value || 100);
        const imax = Number(document.getElementById('subject-internal-max')?.value || 0);
        const emaxRaw = document.getElementById('subject-external-max')?.value;
        await api('/subjects', {
          method: 'POST',
          body: JSON.stringify({
            school_id: state.school?.id,
            grade: state.activeGrade,
            name: document.getElementById('subject-name').value.trim(),
            default_total_marks: totM,
            subject_code: document.getElementById('subject-code')?.value?.trim() || '',
            subject_type: document.getElementById('subject-type')?.value || 'CORE',
            credits: Number(document.getElementById('subject-credits')?.value || 0),
            internal_max: imax,
            external_max: emaxRaw !== undefined && emaxRaw !== '' ? Number(emaxRaw) : Math.max(0, totM - imax),
          }),
        });
        e.target.reset();
        document.getElementById('subject-max-marks').value = '100';
        hideModal('addSubjectModal');
        showToast('Subject added!');
        await loadAllData();
      } catch (err) { showToast(err.message, 'danger'); }
    });

    // Save Student Marks & Remarks
    document.getElementById('form-edit-marks')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const stuId = document.getElementById('marks-student-id').value;
      const testId = Number(document.getElementById('marks-test-id').value);
      const marks = Array.from(document.querySelectorAll('#marks-subjects-tbody tr')).map((tr) => {
        const rawObt = tr.querySelector('.inp-mark-obt').value.trim();
        const rawIa = tr.querySelector('.inp-mark-ia')?.value?.trim();
        const rawSee = tr.querySelector('.inp-mark-see')?.value?.trim();
        return {
          subject_id: Number(tr.dataset.subjectId),
          obtained_marks: rawObt === '' ? null : Number(rawObt),
          total_marks: Number(tr.querySelector('.inp-mark-tot').value || 100),
          internal_marks: rawIa !== undefined && rawIa !== '' ? Number(rawIa) : null,
          external_marks: rawSee !== undefined && rawSee !== '' ? Number(rawSee) : null,
        };
      });
      try {
        await api(`/students/${stuId}/report`, {
          method: 'PUT',
          body: JSON.stringify({
            test_id: testId,
            marks,
            remark: document.getElementById('marks-remark').value.trim(),
          }),
        });
        hideModal('editMarksModal');
        showToast('Marks & remarks saved!');
        await loadAllData();
      } catch (err) { showToast(err.message, 'danger'); }
    });

    document.getElementById('btn-clear-marks')?.addEventListener('click', async () => {
      const stuId = document.getElementById('marks-student-id').value;
      const testId = document.getElementById('marks-test-id').value;
      if (!stuId || !testId || !window.confirm('Clear all marks and remarks for this student in this test?')) return;
      try {
        await api(`/students/${stuId}/report?test_id=${encodeURIComponent(testId)}`, { method: 'DELETE' });
        hideModal('editMarksModal');
        showToast('Marks cleared', 'warning');
        await loadAllData();
      } catch (err) { showToast(err.message, 'danger'); }
    });

    // Save School UPI ID
    document.getElementById('form-school-upi')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!state.school?.id) return;
      try {
        const updated = await api(`/schools/${state.school.id}/upi`, {
          method: 'PATCH',
          body: JSON.stringify({
            upi_id: document.getElementById('upi-id-input').value.trim(),
            upi_payee_name: document.getElementById('upi-payee-input').value.trim(),
          }),
        });
        state.school = updated;
        hideModal('schoolUpiModal');
        showToast('School UPI settings updated!');
        renderView();
      } catch (err) { showToast(err.message, 'danger'); }
    });

    // Add Fee Head
    document.getElementById('form-add-fee-head')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await api('/fee-structure', {
          method: 'POST',
          body: JSON.stringify({
            school_id: state.school?.id,
            grade: document.getElementById('fh-grade').value || 'ALL',
            name: document.getElementById('fh-name').value.trim(),
            amount: Number(document.getElementById('fh-amount').value || 0),
            frequency: document.getElementById('fh-freq').value,
            mandatory: document.getElementById('fh-mandatory').checked,
          }),
        });
        e.target.reset();
        document.getElementById('fh-amount').value = '500';
        document.getElementById('fh-mandatory').checked = true;
        showToast('Fee head added!');
        await loadAllData();
        renderFeeStructureModalBody();
      } catch (err) { showToast(err.message, 'danger'); }
    });

    // Student Fee Modal live triggers & save
    document.getElementById('sf-rte-waiver')?.addEventListener('change', refreshStudentFeeModalUI);
    document.getElementById('sf-new-payment')?.addEventListener('input', refreshStudentFeeModalUI);
    document.getElementById('btn-print-fee-slip')?.addEventListener('click', printCurrentFeeSlip);
    document.getElementById('btn-copy-upi-link')?.addEventListener('click', () => {
      if (!state.lastUpiLink) { showToast('No active UPI link to copy.', 'warning'); return; }
      navigator.clipboard?.writeText(state.lastUpiLink).then(
        () => showToast('UPI payment link copied!'),
        () => showToast('Could not copy link automatically.', 'warning')
      );
    });

    document.getElementById('form-student-fee')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const draft = state.feeDraft;
      if (!draft) return;
      const isWaiver = document.getElementById('sf-rte-waiver').checked;
      const selectedIds = Array.from(document.querySelectorAll('.sf-head-chk:checked')).map((c) => Number(c.value));
      const items = state.feeStructure
        .filter((h) => selectedIds.includes(Number(h.id)))
        .map((h) => ({ id: h.id, name: h.name, amount: Number(h.amount || 0), frequency: h.frequency }));
      const totalFee = isWaiver ? 0 : items.reduce((sum, x) => sum + x.amount, 0);
      const addPay = isWaiver ? 0 : Math.max(0, Number(document.getElementById('sf-new-payment').value || 0));
      const payments = [...draft.payments];
      if (addPay > 0) {
        payments.push({
          date: todayIso(),
          amount: addPay,
          mode: document.getElementById('sf-pay-mode').value,
          ref: document.getElementById('sf-pay-ref').value.trim(),
        });
      }
      const paidAmount = isWaiver ? 0 : Math.round((draft.basePaid + addPay) * 100) / 100;
      const balanceDue = isWaiver ? 0 : Math.max(0, Math.round((totalFee - paidAmount) * 100) / 100);
      const status = isWaiver ? 'RTE_WAIVER' : (paidAmount > 0 && balanceDue > 0 ? 'PARTIAL' : (paidAmount > 0 && balanceDue === 0 ? 'PAID' : 'PENDING'));

      try {
        await api(`/students/${draft.student.id}/fee`, {
          method: 'PATCH',
          body: JSON.stringify({
            fee: { rteWaiver: isWaiver, items, selectedItemIds: selectedIds, totalFee, paidAmount, balanceDue, status, payments },
          }),
        });
        hideModal('studentFeeModal');
        showToast(addPay > 0 ? `Recorded ${formatINR(addPay)} payment!` : 'Fee record saved!');
        await loadAllData();
      } catch (err) { showToast(err.message, 'danger'); }
    });





    // Universal Student Import: Word (.docx), PDF (.pdf), Excel (.xlsx/.xls), & CSV/Text
    document.getElementById('bsi-file')?.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      const badgeEl = document.getElementById('bsi-file-badge');
      if (!file) {
        state.bsiUpload = null;
        if (badgeEl) badgeEl.classList.add('d-none');
        return;
      }
      const lower = (file.name || '').toLowerCase();
      const isBinaryDoc = /\.(docx|pdf|xlsx|xls)$/.test(lower);
      const reader = new FileReader();
      if (isBinaryDoc) {
        reader.onload = async () => {
          const dataUrl = String(reader.result || '');
          const b64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
          state.bsiUpload = { file_name: file.name, file_base64: b64 };
          document.getElementById('bsi-csv-text').value = '';
          if (badgeEl) {
            badgeEl.innerHTML = `<i class="bi bi-file-earmark-check me-1"></i>Loaded: ${esc(file.name)} (${Math.max(1, Math.round(file.size / 1024))} KB)`;
            badgeEl.classList.remove('d-none');
          }
          try {
            const prev = await api('/students/bulk-import/preview', {
              method: 'POST',
              body: JSON.stringify({
                school_id: state.school?.id,
                default_grade: document.getElementById('bsi-default-grade')?.value || state.activeGrade,
                file_name: file.name,
                file_base64: b64,
              }),
            });
            renderServerStudentPreview(prev);
          } catch (err) {
            document.getElementById('bsi-preview-box')?.classList.add('d-none');
            showToast(err.message || 'Could not parse file preview.', 'warning');
          }
        };
        reader.readAsDataURL(file);
      } else {
        reader.onload = () => {
          state.bsiUpload = null;
          const text = String(reader.result || '');
          document.getElementById('bsi-csv-text').value = text;
          if (badgeEl) {
            badgeEl.innerHTML = `<i class="bi bi-file-earmark-text me-1"></i>Loaded: ${esc(file.name)}`;
            badgeEl.classList.remove('d-none');
          }
          renderCsvPreview('bsi', text);
        };
        reader.readAsText(file);
      }
    });
    document.getElementById('bsi-csv-text')?.addEventListener('input', (e) => {
      if (e.target.value.trim()) {
        state.bsiUpload = null;
        document.getElementById('bsi-file-badge')?.classList.add('d-none');
      }
      renderCsvPreview('bsi', e.target.value);
    });
    document.getElementById('form-bulk-students')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!canEditStaff()) return;
      const csvText = document.getElementById('bsi-csv-text').value.trim();
      const upload = state.bsiUpload;
      if (!upload && !csvText) {
        showToast('Upload a Word (.docx), PDF (.pdf), Excel (.xlsx), or CSV file — or paste student names first.', 'warning');
        return;
      }
      const btn = document.getElementById('btn-run-bulk-students');
      const prevHtml = btn.innerHTML;
      btn.disabled = true;
      btn.innerHTML = '<span class="spinner-border spinner-border-sm me-1"></span>Importing…';
      try {
        const res = await api('/students/bulk-import', {
          method: 'POST',
          body: JSON.stringify({
            school_id: state.school?.id,
            default_grade: document.getElementById('bsi-default-grade').value || state.activeGrade,
            csv_text: upload ? '' : csvText,
            file_name: upload ? upload.file_name : '',
            file_base64: upload ? upload.file_base64 : '',
            update_existing: document.getElementById('bsi-update-existing').checked,
          }),
        });
        renderBulkImportResult('bsi-result-box', res, `Students (${res.source_format || 'Import'})`);
        showToast(`Imported ${res.created || 0} added, ${res.updated || 0} updated`, (res.created + res.updated) > 0 ? 'success' : 'warning');
        await loadClasses();
        await loadAllData();
      } catch (err) {
        showToast(err.message, 'danger');
      } finally {
        btn.disabled = false;
        btn.innerHTML = prevHtml;
      }
    });

    // Bulk CSV Import: Teachers (Admin & Management Only)
    document.getElementById('bti-file')?.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const text = String(reader.result || '');
        document.getElementById('bti-csv-text').value = text;
        renderCsvPreview('bti', text);
      };
      reader.readAsText(file);
    });
    document.getElementById('bti-csv-text')?.addEventListener('input', (e) => {
      renderCsvPreview('bti', e.target.value);
    });
    document.getElementById('form-bulk-teachers')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!canEditAdminOrMgmt()) { showToast('Only Admin & Management can import teachers.', 'danger'); return; }
      const csvText = document.getElementById('bti-csv-text').value.trim();
      if (!csvText) { showToast('Choose a CSV file or paste CSV rows first.', 'warning'); return; }
      const btn = document.getElementById('btn-run-bulk-teachers');
      const prevHtml = btn.innerHTML;
      btn.disabled = true;
      btn.innerHTML = '<span class="spinner-border spinner-border-sm me-1"></span>Importing…';
      try {
        const res = await api('/teachers/bulk-import', {
          method: 'POST',
          body: JSON.stringify({
            school_id: state.school?.id,
            csv_text: csvText,
            update_existing: document.getElementById('bti-update-existing').checked,
          }),
        });
        renderBulkImportResult('bti-result-box', res, 'Teachers');
        showToast(`Imported ${res.created || 0} added, ${res.updated || 0} updated`, (res.created + res.updated) > 0 ? 'success' : 'warning');
        await loadAllData();
      } catch (err) {
        showToast(err.message, 'danger');
      } finally {
        btn.disabled = false;
        btn.innerHTML = prevHtml;
      }
    });


    // Bulk CSV Import: Exam Marks (Template download + File reader + preview + submit)
    document.getElementById('btn-download-marks-template')?.addEventListener('click', downloadMarksTemplateCsv);
    document.getElementById('bmi-file')?.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const text = String(reader.result || '');
        document.getElementById('bmi-csv-text').value = text;
        renderCsvPreview('bmi', text);
      };
      reader.readAsText(file);
    });
    document.getElementById('bmi-csv-text')?.addEventListener('input', (e) => {
      renderCsvPreview('bmi', e.target.value);
    });
    document.getElementById('form-bulk-marks')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!canEditStaff()) return;
      const testId = Number(document.getElementById('bmi-test-id').value);
      const csvText = document.getElementById('bmi-csv-text').value.trim();
      if (!testId) { showToast('Select a target Exam / Test first.', 'warning'); return; }
      if (!csvText) { showToast('Choose a marks CSV file or paste CSV rows first.', 'warning'); return; }
      const btn = document.getElementById('btn-run-bulk-marks');
      const prevHtml = btn.innerHTML;
      btn.disabled = true;
      btn.innerHTML = '<span class="spinner-border spinner-border-sm me-1"></span>Importing Marks…';
      try {
        const res = await api('/reports/bulk-import', {
          method: 'POST',
          body: JSON.stringify({
            school_id: state.school?.id,
            grade: state.activeGrade,
            test_id: testId,
            csv_text: csvText,
            clear_blank_marks: document.getElementById('bmi-clear-blank').checked,
          }),
        });
        state.activeTestId = testId;
        renderBulkMarksResult(res);
        showToast(`Saved ${res.marks_saved || 0} mark(s) across ${res.students_updated || 0} student(s)`, res.students_updated > 0 ? 'success' : 'warning');
        await loadAllData();
      } catch (err) {
        showToast(err.message, 'danger');
      } finally {
        btn.disabled = false;
        btn.innerHTML = prevHtml;
      }
    });


    // Bulk CSV Import: Historical Attendance (Template download + File reader + preview + submit)
    document.getElementById('btn-download-att-template')?.addEventListener('click', downloadAttendanceTemplateCsv);
    document.getElementById('bai-file')?.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const text = String(reader.result || '');
        document.getElementById('bai-csv-text').value = text;
        renderCsvPreview('bai', text);
      };
      reader.readAsText(file);
    });
    document.getElementById('bai-csv-text')?.addEventListener('input', (e) => {
      renderCsvPreview('bai', e.target.value);
    });
    document.getElementById('form-bulk-attendance')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!canEditStaff()) return;
      const csvText = document.getElementById('bai-csv-text').value.trim();
      if (!csvText) { showToast('Choose an attendance CSV file or paste CSV rows first.', 'warning'); return; }
      const btn = document.getElementById('btn-run-bulk-attendance');
      const prevHtml = btn.innerHTML;
      btn.disabled = true;
      btn.innerHTML = '<span class="spinner-border spinner-border-sm me-1"></span>Importing…';
      try {
        const res = await api('/attendance/bulk-import', {
          method: 'POST',
          body: JSON.stringify({
            school_id: state.school?.id,
            grade: state.activeGrade,
            csv_text: csvText,
            overwrite_existing: document.getElementById('bai-overwrite').checked,
          }),
        });
        renderBulkAttendanceResult(res);
        showToast(`Saved ${res.records_saved || 0} attendance record(s) across ${res.students_updated || 0} student(s)`, res.records_saved > 0 ? 'success' : 'warning');
        await loadAllData();
      } catch (err) {
        showToast(err.message, 'danger');
      } finally {
        btn.disabled = false;
        btn.innerHTML = prevHtml;
      }
    });


    // Bulk CSV Import: Teacher Weekly Schedule (Template download + File reader + preview + submit)
    document.getElementById('btn-download-schedule-template')?.addEventListener('click', downloadScheduleTemplateCsv);
    document.getElementById('bsch-file')?.addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const text = String(reader.result || '');
        document.getElementById('bsch-csv-text').value = text;
        renderCsvPreview('bsch', text);
      };
      reader.readAsText(file);
    });
    document.getElementById('bsch-csv-text')?.addEventListener('input', (e) => {
      renderCsvPreview('bsch', e.target.value);
    });
    document.getElementById('form-bulk-schedule')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const csvText = document.getElementById('bsch-csv-text').value.trim();
      if (!csvText) { showToast('Choose a schedule CSV file or paste CSV rows first.', 'warning'); return; }
      const defTid = Number(document.getElementById('bsch-default-teacher')?.value) || null;
      const btn = document.getElementById('btn-run-bulk-schedule');
      const prevHtml = btn.innerHTML;
      btn.disabled = true;
      btn.innerHTML = '<span class="spinner-border spinner-border-sm me-1"></span>Importing Schedule…';
      try {
        const res = await api('/teacher-schedules/bulk-import', {
          method: 'POST',
          body: JSON.stringify({
            school_id: state.school?.id,
            default_teacher_id: defTid,
            csv_text: csvText,
            overwrite_existing: document.getElementById('bsch-overwrite').checked,
            clear_before_import: document.getElementById('bsch-clear-before').checked,
          }),
        });
        renderBulkScheduleResult(res);
        showToast(`Saved ${res.slots_saved || 0} period slot(s) across ${res.teachers_updated || 0} teacher(s)`, res.slots_saved > 0 ? 'success' : 'warning');
        await loadAllData();
      } catch (err) {
        showToast(err.message, 'danger');
      } finally {
        btn.disabled = false;
        btn.innerHTML = prevHtml;
      }
    });


    // PU & Degree College static modal listeners & institution-aware Class Manager form
    document.querySelectorAll('.btn-cm-track').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.cmTrack = btn.dataset.track || 'SCHOOL';
        applyClassManagerTrackUI();
      });
    });
    ['cm-col-year-sem', 'cm-col-stream'].forEach((id) => {
      document.getElementById(id)?.addEventListener('change', refreshClassManagerCollegeSelects);
    });
    document.getElementById('form-add-college-class')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const lvl = document.getElementById('cm-col-level')?.value || 'PU';
        const created = await api('/college/cohorts', {
          method: 'POST',
          body: JSON.stringify({
            school_id: state.school?.id,
            program_level: lvl,
            year_or_sem: Number(document.getElementById('cm-col-year-sem')?.value || 1),
            stream: document.getElementById('cm-col-stream')?.value || (lvl === 'PU' ? 'Science' : 'B.Sc'),
            combination: document.getElementById('cm-col-comb')?.value || (lvl === 'PU' ? 'PCMB' : 'General Commerce'),
            section: document.getElementById('cm-col-section')?.value?.trim() || 'A',
            second_language: document.getElementById('cm-col-lang2')?.value || 'Kannada',
            seed_subjects: true,
          }),
        });
        document.getElementById('cm-col-section').value = 'A';
        await loadClasses();
        if (created?.label) {
          state.activeGrade = created.label;
          state.activeTestId = null;
          const sel = document.getElementById('active-class-select');
          if (sel) sel.value = created.label;
        }
        showToast(`Created ${created?.label || 'batch'} with ${created?.seeded_subjects_count || 0} stream subjects!`);
        await loadAllData();
        renderClassManagerModalBody();
      } catch (err) {
        showToast(err.message, 'danger');
      }
    });
    ['cc-level', 'cc-year-sem', 'cc-stream', 'cc-combination'].forEach((cid) => {
      document.getElementById(cid)?.addEventListener('change', refreshCollegeCohortModalFields);
    });
    document.getElementById('form-college-cohort')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const created = await api('/college/cohorts', {
          method: 'POST',
          body: JSON.stringify({
            school_id: state.school?.id,
            program_level: document.getElementById('cc-level').value,
            year_or_sem: Number(document.getElementById('cc-year-sem').value || 1),
            stream: document.getElementById('cc-stream').value,
            combination: document.getElementById('cc-combination').value,
            section: document.getElementById('cc-section').value.trim() || 'A',
            second_language: document.getElementById('cc-second-lang')?.value || 'Kannada',
            seed_subjects: document.getElementById('cc-seed-subjects').checked,
          }),
        });
        hideModal('collegeCohortModal');
        await loadClasses();
        if (created?.label) {
          state.activeGrade = created.label;
          state.activeTestId = null;
          const sel = document.getElementById('active-class-select');
          if (sel) sel.value = created.label;
        }
        showToast(`Created ${created?.label || 'college batch'} with ${created?.seeded_subjects_count || 0} stream subjects!`);
        await loadAllData();
      } catch (err) { showToast(err.message, 'danger'); }
    });
    document.getElementById('form-college-student-record')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const stuId = document.getElementById('csr-student-id').value;
      if (!stuId) return;
      try {
        await api(`/college/students/${stuId}/record`, {
          method: 'PUT',
          body: JSON.stringify({
            grade: state.activeGrade,
            program_level: document.getElementById('csr-level').value,
            stream: state.collegeOverview?.active_cohort?.stream || '',
            combination: state.collegeOverview?.active_cohort?.combination || '',
            semester_no: Number(state.collegeOverview?.active_cohort?.semester_no || 0),
            second_language: document.getElementById('csr-lang2').value.trim(),
            open_elective: document.getElementById('csr-elective').value.trim(),
            skill_course: document.getElementById('csr-skill').value.trim(),
            mentor_name: document.getElementById('csr-mentor').value.trim(),
            project_title: document.getElementById('csr-project').value.trim(),
            internship_org: document.getElementById('csr-internship').value.trim(),
            exam_prep_track: document.getElementById('csr-prep').value.trim(),
            placement_status: document.getElementById('csr-placement').value,
            hall_ticket_status: document.getElementById('csr-hall-ticket').value,
            remarks: document.getElementById('csr-remarks').value.trim(),
          }),
        });
        hideModal('collegeStudentRecordModal');
        showToast('College student record updated!');
        await loadAllData();
      } catch (err) { showToast(err.message, 'danger'); }
    });
    document.getElementById('btn-print-hall-ticket')?.addEventListener('click', () => {
      const bodyEl = document.getElementById('cht-body');
      if (!bodyEl) return;
      const w = window.open('', '_blank', 'width=840,height=720');
      if (!w) return;
      w.document.write(`<!doctype html><html><head><title>Exam Hall Ticket</title>
        <link rel="stylesheet" href="/static/vendor/bootstrap.min.css" onerror="this.onerror=null;this.href='https://cdn.jsdelivr.net/npm/bootstrap@5.3.9/dist/css/bootstrap.min.css';" />
        <style>body{background:#fff;padding:28px;}</style></head>
        <body>${bodyEl.innerHTML}<script>window.onload=function(){setTimeout(function(){window.print();},250);};<\/script></body></html>`);
      w.document.close();
    });

    // Open & Submit Class & Section Manager Modal
    document.getElementById('btn-open-class-manager')?.addEventListener('click', openClassManagerModal);
    document.getElementById('form-add-class')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const gradeNum = Number(document.getElementById('cm-grade-num').value || 5);
      const section = document.getElementById('cm-section').value.trim();
      if (!section) { showToast('Enter a section name.', 'warning'); return; }
      try {
        const created = await api('/classes', {
          method: 'POST',
          body: JSON.stringify({
            school_id: state.school?.id,
            grade_num: gradeNum,
            section,
          }),
        });
        document.getElementById('cm-section').value = '';
        await loadClasses();
        if (created?.label) {
          state.activeGrade = created.label;
          state.activeTestId = null;
          const sel = document.getElementById('active-class-select');
          if (sel) sel.value = created.label;
        }
        showToast(`Created Class ${created?.label || `${gradeNum}-${section}`}!`);
        await loadAllData();
        renderClassManagerModalBody();
      } catch (err) {
        showToast(err.message, 'danger');
      }
    });

    // Confirm Reset Role Permissions to Defaults
    document.getElementById('btn-confirm-reset-perms')?.addEventListener('click', async () => {
      if (!state.school?.id) return;
      try {
        const updatedSchool = await api(`/schools/${state.school.id}/permissions/reset`, { method: 'POST' });
        if (updatedSchool?.role_permissions) {
          state.rolePermissions = updatedSchool.role_permissions;
          state.permsDraft = JSON.parse(JSON.stringify(updatedSchool.role_permissions));
        }
        hideModal('resetPermsModal');
        showToast('Role permissions reset to defaults!', 'warning');
        await loadAllData();
      } catch (err) { showToast(err.message, 'danger'); }
    });

    // Add Custom PARAKH Micro-Log
    document.getElementById('form-add-microlog')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!state.hpcStudentId) return;
      try {
        await api(`/students/${state.hpcStudentId}/micro-logs`, {
          method: 'POST',
          body: JSON.stringify({
            voice: document.getElementById('ml-voice').value,
            domain: document.getElementById('ml-domain').value,
            level: document.getElementById('ml-level').value,
            tag: document.getElementById('ml-tag').value.trim(),
            note: document.getElementById('ml-note').value.trim(),
            logged_date: document.getElementById('ml-date').value || todayIso(),
          }),
        });
        hideModal('addMicroLogModal');
        showToast('Micro-observation logged!');
        await loadAllData();
      } catch (err) { showToast(err.message, 'danger'); }
    });

    // Save DPDP Consent
    document.getElementById('form-dpdp-consent')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const stuId = document.getElementById('dpdp-stu-id').value;
      if (!stuId) return;
      try {
        await api(`/students/${stuId}/dpdp-consent`, {
          method: 'PATCH',
          body: JSON.stringify({
            academic: document.getElementById('dpdp-chk-academic').checked,
            whatsapp: document.getElementById('dpdp-chk-whatsapp').checked,
            photos: document.getElementById('dpdp-chk-photos').checked,
            guardian_name: document.getElementById('dpdp-guardian-name').value.trim(),
            consented_on: document.getElementById('dpdp-consented-on').value || todayIso(),
          }),
        });
        hideModal('dpdpConsentModal');
        showToast('DPDP parental consent updated!');
        await loadAllData();
      } catch (err) { showToast(err.message, 'danger'); }
    });

    // Execute DPDP Right-to-Erasure
    document.getElementById('form-dpdp-erase')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const stuId = document.getElementById('dpdp-erase-stu-id').value;
      if (!stuId) return;
      try {
        await api(`/students/${stuId}/dpdp-erase`, {
          method: 'POST',
          body: JSON.stringify({
            reason: document.getElementById('dpdp-erase-reason').value.trim(),
            actor: state.session?.display_name || 'School Management',
          }),
        });
        hideModal('dpdpEraseModal');
        showToast('Student PII permanently erased & audit logged', 'warning');
        await loadAllData();
      } catch (err) { showToast(err.message, 'danger'); }
    });

    // Save Management Profile (Admin & Management Only)
    document.getElementById('form-management-details')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!canEditAdminOrMgmt()) { showToast('Only Admin & Management can edit management details.', 'danger'); return; }
      const mid = document.getElementById('md-member-id').value.trim();
      const payload = {
        school_id: state.school?.id,
        emp_code: document.getElementById('md-emp-code').value.trim(),
        full_name: document.getElementById('md-full-name').value.trim(),
        designation: document.getElementById('md-designation').value.trim() || 'Principal',
        email: document.getElementById('md-email').value.trim(),
        phone: document.getElementById('md-phone').value.trim(),
        alt_phone: document.getElementById('md-alt-phone').value.trim(),
        education: document.getElementById('md-education').value.trim(),
        experience_years: document.getElementById('md-experience').value.trim(),
        joining_date: document.getElementById('md-joining-date').value,
        dob: document.getElementById('md-dob').value.trim(),
        emergency_contact: document.getElementById('md-emergency-contact').value.trim(),
        address: document.getElementById('md-address').value.trim(),
      };
      try {
        if (mid) {
          delete payload.school_id;
          await api(`/management-details/${mid}`, { method: 'PATCH', body: JSON.stringify(payload) });
          showToast('Management profile updated!');
        } else {
          await api('/management-details', { method: 'POST', body: JSON.stringify(payload) });
          showToast('Management member added!');
        }
        hideModal('managementDetailsModal');
        await loadAllData();
      } catch (err) { showToast(err.message, 'danger'); }
    });

    document.getElementById('btn-upload-mgmt-photo')?.addEventListener('click', async () => {
      if (!canEditAdminOrMgmt()) return;
      const mid = document.getElementById('md-member-id').value.trim();
      const file = document.getElementById('md-photo-file').files?.[0];
      if (!mid || !file) { showToast('Choose a JPEG, PNG, or WebP photo first.', 'warning'); return; }
      try {
        const dataUrl = await compressImageToDataUrl(file);
        await api(`/management-details/${mid}/photo`, { method: 'PATCH', body: JSON.stringify({ photo_data: dataUrl }) });
        document.getElementById('md-photo-preview-wrap').innerHTML = `<div class="d-flex align-items-center gap-2"><img src="${dataUrl}" alt="" class="sl-avatar" /><span class="badge text-bg-success">Passport photo uploaded</span></div>`;
        showToast('Management photo saved!');
        await loadAllData();
      } catch (err) { showToast(err.message, 'danger'); }
    });

    document.getElementById('btn-remove-mgmt-photo')?.addEventListener('click', async () => {
      if (!canEditAdminOrMgmt()) return;
      const mid = document.getElementById('md-member-id').value.trim();
      if (!mid) return;
      try {
        await api(`/management-details/${mid}/photo`, { method: 'PATCH', body: JSON.stringify({ photo_data: '' }) });
        document.getElementById('md-photo-preview-wrap').innerHTML = '<span class="text-muted">Photo removed</span>';
        showToast('Management photo removed', 'warning');
        await loadAllData();
      } catch (err) { showToast(err.message, 'danger'); }
    });

    // Delete Teacher from Edit Modal (Admin & Management Only)
    document.getElementById('btn-modal-del-teacher')?.addEventListener('click', async (e) => {
      if (!canEditAdminOrMgmt()) { showToast('Only Admin & Management can delete teacher details.', 'danger'); return; }
      const btn = e.currentTarget;
      const tid = btn.dataset.teacherId;
      const tname = btn.dataset.name || 'this teacher';
      if (!tid || !window.confirm(`Delete teacher "${tname}"?`)) return;
      try {
        await api(`/teachers/${tid}`, { method: 'DELETE' });
        hideModal('teacherDetailsModal');
        showToast('Teacher removed', 'warning');
        await loadAllData();
      } catch (err) { showToast(err.message, 'danger'); }
    });

    // Save Teacher Profile (Admin & Management Only)
    document.getElementById('form-teacher-details')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!canEditAdminOrMgmt()) { showToast('Only Admin & Management can edit teacher details.', 'danger'); return; }
      const tid = document.getElementById('td-teacher-id').value.trim();
      const payload = {
        school_id: state.school?.id,
        emp_code: document.getElementById('td-emp-code').value.trim(),
        full_name: document.getElementById('td-full-name').value.trim(),
        subject: document.getElementById('td-subject').value.trim(),
        assigned_classes: document.getElementById('td-assigned-classes').value.trim(),
        primary_class_section: document.getElementById('td-primary-class').value,
        is_primary_teacher: document.getElementById('td-is-primary').checked,
        is_subject_teacher: document.getElementById('td-is-subject').checked,
        is_sub_coordinator: Boolean(document.getElementById('td-is-sub-coordinator')?.checked),
        phone: document.getElementById('td-phone').value.trim(),
        alt_phone: document.getElementById('td-alt-phone').value.trim(),
        email: document.getElementById('td-email').value.trim(),
        login_pin: document.getElementById('td-login-pin').value.trim() || '1234',
        education: document.getElementById('td-education').value.trim(),
        experience_years: document.getElementById('td-experience').value.trim(),
        joining_date: document.getElementById('td-joining-date').value,
        dob: document.getElementById('td-dob').value.trim(),
        emergency_contact: document.getElementById('td-emergency-contact').value.trim(),
        address: document.getElementById('td-address').value.trim(),
      };
      try {
        if (tid) {
          delete payload.school_id;
          await api(`/teachers/${tid}`, { method: 'PATCH', body: JSON.stringify(payload) });
          showToast('Teacher profile updated!');
        } else {
          await api('/teachers', { method: 'POST', body: JSON.stringify(payload) });
          showToast('Teacher added!');
        }
        hideModal('teacherDetailsModal');
        await loadAllData();
      } catch (err) { showToast(err.message, 'danger'); }
    });

    // Teacher Passport Photo Upload / Remove
    document.getElementById('btn-upload-teacher-photo')?.addEventListener('click', async () => {
      const tid = document.getElementById('td-teacher-id').value.trim();
      const file = document.getElementById('td-photo-file').files?.[0];
      if (!tid || !file) { showToast('Choose a JPEG, PNG, or WebP photo first.', 'warning'); return; }
      try {
        const dataUrl = await compressImageToDataUrl(file);
        await api(`/teachers/${tid}/photo`, { method: 'PATCH', body: JSON.stringify({ photo_data: dataUrl }) });
        document.getElementById('td-photo-preview-wrap').innerHTML = '<span class="badge text-bg-success"><i class="bi bi-check-circle me-1"></i>Passport photo uploaded</span>';
        showToast('Teacher photo saved!');
        await loadAllData();
      } catch (err) { showToast(err.message, 'danger'); }
    });

    document.getElementById('btn-remove-teacher-photo')?.addEventListener('click', async () => {
      const tid = document.getElementById('td-teacher-id').value.trim();
      if (!tid) return;
      try {
        await api(`/teachers/${tid}/photo`, { method: 'PATCH', body: JSON.stringify({ photo_data: '' }) });
        document.getElementById('td-photo-preview-wrap').innerHTML = '<span class="text-muted">Photo removed</span>';
        showToast('Teacher photo removed', 'warning');
        await loadAllData();
      } catch (err) { showToast(err.message, 'danger'); }
    });

    document.getElementById('tar-mode-select')?.addEventListener('change', (e) => {
      const isRange = e.target.value === 'range';
      document.getElementById('tar-month-wrap')?.classList.toggle('d-none', isRange);
      document.getElementById('tar-range-wrap')?.classList.toggle('d-none', !isRange);
    });
    document.getElementById('btn-refresh-tar')?.addEventListener('click', loadTeacherAttendanceReportModal);
    document.getElementById('btn-export-tar-csv')?.addEventListener('click', () => {
      const meta = state.tarLastMeta || {};
      exportAttendanceReportCsv(
        state.tarLastRecords || [],
        ['Emp Code', 'Teacher Name', 'Subject', 'Logged Days', 'Present', 'Half-Day', 'Absent', 'Leave', 'Attendance %'],
        (r) => [r.emp_code, r.full_name, r.subject, r.total_days, r.present_days, r.half_days, r.absent_days, r.leave_days, `${r.attendance_pct}%`],
        `staff_attendance_${meta.start_date || 'from'}_to_${meta.end_date || 'to'}.csv`,
      );
    });

    // Submit Confidential Student Post-Exam Review
    document.getElementById('form-submit-review')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const testSel = document.getElementById('rev-test-id');
      const opt = testSel.options[testSel.selectedIndex];
      const testId = testSel.value ? Number(testSel.value) : null;
      const testName = opt?.dataset?.name || opt?.textContent || 'Exam';
      const teacherVal = document.getElementById('rev-teacher-id').value;
      const stuId = state.session?.student_id || state.session?.meta?.student_id || (state.students[0]?.id ?? null);
      try {
        await api('/teacher-reviews', {
          method: 'POST',
          body: JSON.stringify({
            school_id: state.school?.id,
            grade: state.activeGrade,
            test_id: testId,
            test_name: testName,
            teacher_id: teacherVal ? Number(teacherVal) : null,
            student_id: stuId,
            student_name: state.session?.display_name || '',
            is_anonymous: document.getElementById('rev-anonymous').checked,
            rating: Number(document.getElementById('rev-rating').value || 5),
            feedback: document.getElementById('rev-feedback').value.trim(),
          }),
        });
        hideModal('submitReviewModal');
        showToast('Confidential feedback submitted to School Management!');
        await loadAllData();
      } catch (err) { showToast(err.message, 'danger'); }
    });

    // Issue Official Certificate
    document.getElementById('form-issue-cert')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const stuId = Number(document.getElementById('cert-student-id').value);
      if (!stuId) { showToast('Select a student first.', 'warning'); return; }
      try {
        const created = await api('/certificates', {
          method: 'POST',
          body: JSON.stringify({
            school_id: state.school?.id,
            student_id: stuId,
            cert_type: document.getElementById('cert-type').value,
            conduct: document.getElementById('cert-conduct').value,
            purpose: document.getElementById('cert-purpose').value.trim(),
            leaving_reason: document.getElementById('cert-leaving-reason').value.trim(),
          }),
        });
        hideModal('issueCertModal');
        showToast(`Issued ${created.serial_no}!`);
        await loadAllData();
        openPreviewCertModal(created);
      } catch (err) { showToast(err.message, 'danger'); }
    });

    // Verify Certificate Serial
    document.getElementById('form-verify-cert')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const serial = document.getElementById('verify-serial-input').value.trim();
      const out = document.getElementById('verify-cert-result');
      if (!serial || !out) return;
      try {
        const res = await api(`/certificates/verify/${encodeURIComponent(serial)}`);
        if (res.valid) {
          out.innerHTML = `
            <div class="alert alert-success mb-0 small">
              <div class="fw-bold mb-1"><i class="bi bi-check-circle-fill me-1"></i>VALID OFFICIAL CERTIFICATE</div>
              <div><strong>Serial:</strong> <span class="font-monospace">${esc(res.serial_no)}</span></div>
              <div><strong>Type:</strong> ${esc(certTypeLabel(res.cert_type))}</div>
              <div><strong>Student:</strong> ${esc(res.student_name)} (Class ${esc(res.grade)})</div>
              <div><strong>School:</strong> ${esc(res.school_name)} (UDISE: ${esc(res.school_udise)})</div>
              <div><strong>Issued:</strong> ${esc(res.issued_date)}</div>
            </div>`;
        } else {
          out.innerHTML = `<div class="alert alert-danger mb-0 small"><i class="bi bi-x-circle-fill me-1"></i>${esc(res.detail || 'Certificate not found or invalid.')}</div>`;
        }
      } catch (err) {
        out.innerHTML = `<div class="alert alert-danger mb-0 small">${esc(err.message)}</div>`;
      }
    });

    document.getElementById('btn-print-cert')?.addEventListener('click', printPreviewCertificate);

    // Generate PTM Slots
    document.getElementById('form-generate-ptm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const created = await api('/ptm-slots/generate', {
          method: 'POST',
          body: JSON.stringify({
            school_id: state.school?.id,
            grade: state.activeGrade,
            ptm_date: document.getElementById('ptm-gen-date').value,
            start_time: document.getElementById('ptm-gen-start').value,
            duration_mins: Number(document.getElementById('ptm-gen-duration').value || 10),
            room: document.getElementById('ptm-gen-room').value.trim(),
          }),
        });
        hideModal('generatePtmModal');
        showToast(`Generated ${Array.isArray(created) ? created.length : 0} PTM slot(s)!`);
        await loadAllData();
      } catch (err) { showToast(err.message, 'danger'); }
    });

    // Edit PTM Slot
    document.getElementById('form-edit-ptm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const id = document.getElementById('edit-ptm-id').value;
      if (!id) return;
      try {
        await api(`/ptm-slots/${id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            start_time: document.getElementById('edit-ptm-start').value,
            end_time: document.getElementById('edit-ptm-end').value,
            room: document.getElementById('edit-ptm-room').value.trim(),
            status: document.getElementById('edit-ptm-status').value,
          }),
        });
        hideModal('editPtmSlotModal');
        showToast('PTM slot updated!');
        await loadAllData();
      } catch (err) { showToast(err.message, 'danger'); }
    });

    // Save Calendar Event (Add or Edit)
    document.getElementById('form-calendar-event')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const evId = document.getElementById('cal-event-id').value.trim();
      const payload = {
        school_id: state.school?.id,
        grade: document.getElementById('cal-grade').value || 'ALL',
        event_type: document.getElementById('cal-type').value,
        title: document.getElementById('cal-title').value.trim(),
        description: document.getElementById('cal-desc').value.trim(),
        event_date: document.getElementById('cal-date').value,
        event_time: document.getElementById('cal-start-time').value,
        end_time: document.getElementById('cal-end-time').value,
        venue: document.getElementById('cal-venue').value.trim(),
        remind_days_before: Number(document.getElementById('cal-remind-days').value || 1),
      };
      try {
        if (evId) {
          delete payload.school_id;
          await api(`/calendar/events/${evId}`, { method: 'PATCH', body: JSON.stringify(payload) });
          showToast('Calendar event updated!');
        } else {
          payload.send_reminder_now = document.getElementById('cal-send-now').checked;
          await api('/calendar/events', { method: 'POST', body: JSON.stringify(payload) });
          showToast('Calendar event added!');
        }
        hideModal('calendarEventModal');
        await loadAllData();
      } catch (err) { showToast(err.message, 'danger'); }
    });

    // Send WhatsApp Group Reminder
    document.getElementById('form-send-reminder')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const evId = document.getElementById('rem-event-id').value;
      if (!evId) return;
      try {
        const res = await api(`/calendar/events/${evId}/send-reminder`, {
          method: 'POST',
          body: JSON.stringify({
            custom_message: document.getElementById('rem-message').value.trim(),
            actor: state.session?.display_name || 'School Management',
          }),
        });
        const box = document.getElementById('rem-dispatch-result');
        const links = res.member_dispatch_links || [];
        box.classList.remove('d-none');
        box.innerHTML = `
          <div class="alert alert-success small mb-2">
            <div class="fw-bold mb-1"><i class="bi bi-check-circle-fill me-1"></i>Reminder Logged (${esc(res.delivery_status)})</div>
            <div>Group: <strong>${esc(res.group?.group_name || 'Class Group')}</strong> • ${links.length} reachable member(s)</div>
            <div class="mt-2 d-flex flex-wrap gap-2">
              <a href="${esc(res.whatsapp_share_url)}" target="_blank" rel="noopener noreferrer" class="btn btn-success btn-sm fw-semibold">
                <i class="bi bi-whatsapp me-1"></i>Share to WhatsApp Group ↗
              </a>
              ${res.group?.invite_link ? `<a href="${esc(res.group.invite_link)}" target="_blank" rel="noopener noreferrer" class="btn btn-outline-success btn-sm">Open Group Link ↗</a>` : ''}
            </div>
          </div>
          ${links.length ? `
            <div class="border rounded-3 p-2 bg-light" style="max-height: 170px; overflow-y: auto;">
              <div class="small fw-bold text-muted mb-1">1-Tap Individual Member Dispatch:</div>
              <div class="d-flex flex-wrap gap-1">
                ${links.slice(0, 24).map((m) => `<a href="${esc(m.wa_url)}" target="_blank" rel="noopener noreferrer" class="btn btn-outline-success btn-sm py-0 px-2" style="font-size: 0.72rem;">${esc(m.name.slice(0, 28))} ↗</a>`).join('')}
              </div>
            </div>` : ''}`;
        showToast('Reminder logged & WhatsApp links ready!');
        await loadAllData();
      } catch (err) { showToast(err.message, 'danger'); }
    });

    // Save WhatsApp Group Config
    document.getElementById('form-wa-group')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const gid = document.getElementById('wag-id').value;
      if (!gid) return;
      try {
        await api(`/whatsapp-groups/${gid}`, {
          method: 'PATCH',
          body: JSON.stringify({
            group_name: document.getElementById('wag-name').value.trim(),
            invite_link: document.getElementById('wag-invite').value.trim(),
            webhook_url: document.getElementById('wag-webhook').value.trim(),
            auto_remind_enabled: document.getElementById('wag-auto-remind').checked,
          }),
        });
        hideModal('waGroupModal');
        showToast('WhatsApp Group settings saved!');
        await loadAllData();
      } catch (err) { showToast(err.message, 'danger'); }
    });

    // Diary, Notice, Leave submits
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

    document.querySelectorAll('.btn-notice-exp-preset').forEach((btn) => {
      btn.addEventListener('click', () => {
        const days = Number(btn.dataset.days || 0);
        const expEl = document.getElementById('notice-expires-at');
        if (!expEl) return;
        if (days <= 0) {
          expEl.value = '';
          return;
        }
        const pubVal = document.getElementById('notice-publish-at')?.value;
        const baseDt = pubVal ? new Date(pubVal) : new Date();
        baseDt.setDate(baseDt.getDate() + days);
        const pad = (n) => String(n).padStart(2, '0');
        expEl.value = `${baseDt.getFullYear()}-${pad(baseDt.getMonth() + 1)}-${pad(baseDt.getDate())}T23:59`;
      });
    });

    document.getElementById('form-add-notice')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const editId = document.getElementById('notice-edit-id')?.value?.trim();
      const pubAt = document.getElementById('notice-publish-at')?.value?.trim() || '';
      const expAt = document.getElementById('notice-expires-at')?.value?.trim() || '';
      const payload = {
        school_id: state.school?.id,
        grade: state.activeGrade,
        category: document.getElementById('notice-category').value,
        title: document.getElementById('notice-title').value.trim(),
        body: document.getElementById('notice-body').value.trim(),
        notice_date: pubAt ? pubAt.slice(0, 10) : todayIso(),
        pinned: document.getElementById('notice-pinned').checked,
        publish_at: pubAt,
        expires_at: expAt,
      };
      try {
        const saved = editId
          ? await api(`/notices/${editId}`, { method: 'PATCH', body: JSON.stringify(payload) })
          : await api('/notices', { method: 'POST', body: JSON.stringify(payload) });
        e.target.reset();
        document.getElementById('notice-edit-id').value = '';
        hideModal('addNoticeModal');
        const st = saved?.schedule_status || 'LIVE';
        if (st === 'SCHEDULED') {
          state.noticeFilter = 'SCHEDULED';
          showToast(`Notice scheduled for ${fmtNoticeScheduleDt(saved.publish_at)}!`, 'info');
        } else {
          state.noticeFilter = 'LIVE';
          showToast(editId ? 'Notice updated!' : 'Notice published!');
        }
        await loadAllData();
      } catch (err) { showToast(err.message, 'danger'); }
    });

    // Excel Marks Grid static modal listeners
    document.querySelectorAll('.btn-mg-mode').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.marksGridMode = btn.dataset.mode || 'auto';
        renderMarksGridModalBody();
      });
    });
    document.getElementById('btn-mg-jump-error')?.addEventListener('click', () => {
      const bad = document.querySelector('#mg-grid-tbody .mg-cell.mg-invalid');
      if (bad) {
        bad.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'center' });
        bad.focus();
        bad.select();
      }
    });
    document.getElementById('btn-mg-save-all')?.addEventListener('click', async () => {
      const rd = state.reportsData || {};
      const activeTest = rd.active_test;
      if (!activeTest) return;
      const allInputs = Array.from(document.querySelectorAll('#mg-grid-tbody .mg-cell'));
      let badInput = null;
      allInputs.forEach((inp) => {
        const err = validateMarksGridCell(inp);
        if (err && !badInput) badInput = inp;
      });
      refreshMarksGridStatus();
      if (badInput) {
        badInput.scrollIntoView({ behavior: 'smooth', block: 'center' });
        badInput.focus();
        showToast(badInput.dataset.error || 'Fix highlighted invalid marks before saving.', 'danger');
        return;
      }

      const dirtySet = new Set(Object.keys(state.marksGridDirtyKeys || {}));
      if (dirtySet.size === 0) {
        showToast('No marks were modified in the grid.', 'info');
        return;
      }

      const cells = [];
      dirtySet.forEach((pairKey) => {
        const [stuIdStr, subIdStr] = pairKey.split(':');
        const tr = document.querySelector(`#mg-grid-tbody tr[data-stu-id="${stuIdStr}"]`);
        if (!tr) return;
        const iaEl = tr.querySelector(`.mg-cell[data-sub-id="${subIdStr}"][data-kind="ia"]`);
        const seeEl = tr.querySelector(`.mg-cell[data-sub-id="${subIdStr}"][data-kind="see"]`);
        const obtEl = tr.querySelector(`.mg-cell[data-sub-id="${subIdStr}"][data-kind="obt"]`);
        const totMax = Number((iaEl || obtEl)?.dataset.totalMax || 100);
        if (iaEl && seeEl) {
          const ir = iaEl.value.trim();
          const sr = seeEl.value.trim();
          cells.push({
            student_id: Number(stuIdStr),
            subject_id: Number(subIdStr),
            internal_marks: ir === '' ? null : Number(ir),
            external_marks: sr === '' ? null : Number(sr),
            obtained_marks: (ir === '' && sr === '') ? null : Math.round(((Number(ir || 0) + Number(sr || 0)) * 100)) / 100,
            total_marks: totMax,
          });
        } else if (obtEl) {
          const oraw = obtEl.value.trim();
          cells.push({
            student_id: Number(stuIdStr),
            subject_id: Number(subIdStr),
            obtained_marks: oraw === '' ? null : Number(oraw),
            total_marks: totMax,
          });
        }
      });

      const btn = document.getElementById('btn-mg-save-all');
      const prevHtml = btn.innerHTML;
      btn.disabled = true;
      btn.innerHTML = '<span class="spinner-border spinner-border-sm me-1"></span>Saving…';
      try {
        const res = await api('/reports/grid', {
          method: 'PUT',
          body: JSON.stringify({
            school_id: state.school?.id,
            grade: state.activeGrade,
            test_id: activeTest.id,
            cells,
          }),
        });
        state.marksGridDirtyKeys = {};
        hideModal('marksGridModal');
        showToast(`Saved ${res.saved_count || 0} mark(s) across ${res.students_updated || 0} student(s)!`);
        await loadAllData();
      } catch (err) {
        showToast(err.message, 'danger');
      } finally {
        btn.disabled = false;
        btn.innerHTML = prevHtml;
      }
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
