import { useEffect, useState } from 'react';

const HOST = window.location.hostname || 'localhost';
const IS_VITE_DEV = ['5173', '5174', '4173'].includes(window.location.port);
// Use same-origin /api/v1 everywhere (works natively on port 80, port 8000, custom domains, and Vite proxy on 5173)
const BACKEND_ORIGIN = '';
const API_BASE = '/api/v1';
const LANG_STORAGE_KEY = 'shikshalite_react_lang';
const AUTH_STORAGE_KEY = 'shikshalite_auth_session';
const PENDING_TOKEN_KEY = 'shikshalite_pending_url_token';

function extractOrgSlugFromPath(pathname = window.location.pathname) {
  const m = String(pathname || '').match(/^\/([a-z0-9][a-z0-9-]*)\/(dashboard|app)\/?$/i);
  if (!m) return '';
  const slug = m[1].toLowerCase();
  if (['api', 'admin', 'login', 'prototype', 'website', 'assets', 'app'].includes(slug)) return '';
  return slug;
}

// Capture URL auth_token & /:orgSlug/dashboard synchronously BEFORE React StrictMode runs useEffect twice
const INITIAL_URL_AUTH = (() => {
  try {
    const params = new URLSearchParams(window.location.search);
    const tok = (params.get('auth_token') || '').trim();
    const roleHint = (params.get('role') || '').trim().toLowerCase();
    const gradeHint = (params.get('grade') || '').trim();
    const orgSlug = extractOrgSlugFromPath(window.location.pathname);
    if (tok) {
      sessionStorage.setItem(PENDING_TOKEN_KEY, tok);
    }
    return { token: tok, roleHint, gradeHint, orgSlug };
  } catch {
    return { token: '', roleHint: '', gradeHint: '', orgSlug: '' };
  }
})();

// Wrap global fetch (HMR-safe) so every /api/v1/* request:
//  1) Routes directly to FastAPI on port 8000 when running on Vite (localhost:5173/5174) without relying on a Vite proxy
//  2) Automatically attaches Authorization: Bearer <token>
if (typeof window !== 'undefined') {
  if (!window.__shikshaliteOrigFetch) {
    window.__shikshaliteOrigFetch = window.fetch.bind(window);
  }
  const _origFetch = window.__shikshaliteOrigFetch;
  window.fetch = (input, init = {}) => {
    try {
      let targetInput = input;
      const urlStr = typeof input === 'string' ? input : (input && input.url ? input.url : '');
      if (typeof input === 'string' && input.startsWith('/api/v1/') && BACKEND_ORIGIN) {
        targetInput = `${BACKEND_ORIGIN}${input}`;
      }
      if (urlStr.includes('/api/v1/')) {
        const raw = localStorage.getItem(AUTH_STORAGE_KEY);
        const parsed = raw ? JSON.parse(raw) : null;
        const tok = (parsed && parsed.token) || sessionStorage.getItem(PENDING_TOKEN_KEY) || INITIAL_URL_AUTH.token || '';
        if (tok) {
          const headers = new Headers(init.headers || (typeof input !== 'string' && input.headers ? input.headers : undefined));
          if (!headers.has('Authorization')) {
            headers.set('Authorization', `Bearer ${tok}`);
          }
          if (!headers.has('X-Actor-View') && window.__shikshaliteRoleView) {
            headers.set('X-Actor-View', String(window.__shikshaliteRoleView));
          }
          return _origFetch(targetInput, { ...init, headers });
        }
      }
      return _origFetch(targetInput, init);
    } catch {
      /* ignore storage errors */
    }
    return _origFetch(input, init);
  };
}

const DEFAULT_CLASSES = Array.from({ length: 10 }, (_, i) => ({
  id: null,
  grade_num: i + 1,
  section: 'A',
  label: `${i + 1}-A`,
}));

function compressPassportPhoto(file) {
  return new Promise((resolve, reject) => {
    if (!file || !file.type.startsWith('image/')) {
      return reject(new Error('Please select a valid JPEG, PNG, or WebP image file.'));
    }
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const targetW = 350;
        const targetH = 450; // 35mm x 45mm passport ratio
        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        const targetRatio = targetW / targetH;
        const srcRatio = img.width / img.height;
        let sx = 0, sy = 0, sw = img.width, sh = img.height;
        if (srcRatio > targetRatio) {
          sw = img.height * targetRatio;
          sx = (img.width - sw) / 2;
        } else {
          sh = img.width / targetRatio;
          sy = (img.height - sh) / 2;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, targetW, targetH);
        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, targetW, targetH);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = () => reject(new Error('Could not decode image.'));
      img.src = reader.result;
    };
    reader.onerror = () => reject(new Error('Could not read file.'));
    reader.readAsDataURL(file);
  });
}

function downloadCsvFile(filename, headers, rows) {
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function emptyMgmtMember(m = null) {
  return {
    id: m?.id || null,
    emp_code: m?.emp_code || '',
    full_name: m?.full_name || '',
    designation: m?.designation || 'Principal',
    email: m?.email || '',
    phone: m?.phone || '',
    alt_phone: m?.alt_phone || '',
    education: m?.education || '',
    experience_years: m?.experience_years || '',
    joining_date: m?.joining_date || '',
    dob: m?.dob || '',
    address: m?.address || '',
    emergency_contact: m?.emergency_contact || '',
    photo_data: m?.photo_data || '',
  };
}

function emptyTeacherDetail(t = null, fallbackGrade = '5-A') {
  return {
    id: t?.id || null,
    emp_code: t?.emp_code || '',
    full_name: t?.full_name || '',
    subject: t?.subject || '',
    primary_class_section: t?.primary_class_section || fallbackGrade,
    assigned_classes: t?.assigned_classes || fallbackGrade,
    is_primary_teacher: Boolean(t?.is_primary_teacher),
    is_subject_teacher: t ? (t.is_subject_teacher !== false) : true,
    experience_years: t?.experience_years || '',
    education: t?.education || '',
    email: t?.email || '',
    phone: t?.phone || '',
    alt_phone: t?.alt_phone || '',
    dob: t?.dob || '',
    joining_date: t?.joining_date || '',
    address: t?.address || '',
    emergency_contact: t?.emergency_contact || '',
    login_pin: t?.login_pin || '1234',
    has_photo: Boolean(t?.has_photo),
  };
}


// Pure-JS Offline ISO/IEC 18004 Byte-Mode QR Code SVG Generator (Versions 1..10, ECC Level L)
const QR_L_PARAMS = {
  1: [26, 7, 1, 19, 0, 0],
  2: [44, 10, 1, 34, 0, 0],
  3: [70, 15, 1, 55, 0, 0],
  4: [100, 20, 1, 80, 0, 0],
  5: [134, 26, 1, 108, 0, 0],
  6: [172, 18, 2, 68, 0, 0],
  7: [196, 20, 2, 78, 0, 0],
  8: [242, 24, 2, 97, 0, 0],
  9: [292, 30, 2, 116, 0, 0],
  10: [346, 18, 2, 68, 2, 69],
};
const QR_ALIGN = {
  1: [], 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30],
  6: [6, 34], 7: [6, 22, 38], 8: [6, 24, 42], 9: [6, 26, 46], 10: [6, 28, 50],
};
const QR_EXP = new Uint8Array(512);
const QR_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    QR_EXP[i] = x;
    QR_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) QR_EXP[i] = QR_EXP[i - 255];
})();

function qrMul(a, b) {
  return a === 0 || b === 0 ? 0 : QR_EXP[QR_LOG[a] + QR_LOG[b]];
}
function qrRsEncode(data, ecLen) {
  let poly = [1];
  for (let i = 0; i < ecLen; i++) {
    const nxt = new Array(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j++) {
      nxt[j] ^= poly[j];
      nxt[j + 1] ^= qrMul(poly[j], QR_EXP[i]);
    }
    poly = nxt;
  }
  const buf = data.concat(new Array(ecLen).fill(0));
  for (let i = 0; i < data.length; i++) {
    const coef = buf[i];
    if (coef !== 0) {
      for (let j = 1; j < poly.length; j++) buf[i + j] ^= qrMul(poly[j], coef);
    }
  }
  return buf.slice(data.length);
}
function buildQrMatrix(text) {
  const bytes = Array.from(new TextEncoder().encode(String(text || '')));
  let ver = 10;
  for (let v = 1; v <= 10; v++) {
    const [, , b1, d1, b2, d2] = QR_L_PARAMS[v];
    const lenBits = v < 10 ? 8 : 16;
    if (4 + lenBits + bytes.length * 8 <= (b1 * d1 + b2 * d2) * 8) { ver = v; break; }
  }
  const raw = bytes.slice(0, 270);
  const [, ecCw, b1, d1, b2, d2] = QR_L_PARAMS[ver];
  const dataCap = b1 * d1 + b2 * d2;
  const lenBits = ver < 10 ? 8 : 16;
  const bits = [];
  const push = (val, n) => { for (let i = n - 1; i >= 0; i--) bits.push((val >> i) & 1); };
  push(0b0100, 4);
  push(raw.length, lenBits);
  raw.forEach((b) => push(b, 8));
  push(0, Math.min(4, dataCap * 8 - bits.length));
  while (bits.length % 8 !== 0) bits.push(0);
  const cw = [];
  for (let i = 0; i < bits.length; i += 8) {
    let v = 0;
    for (let j = 0; j < 8; j++) v = (v << 1) | bits[i + j];
    cw.push(v);
  }
  const pad = [0xec, 0x11];
  let pi = 0;
  while (cw.length < dataCap) cw.push(pad[pi++ & 1]);

  const dBlocks = [];
  const eBlocks = [];
  let idx = 0;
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
  const pos = QR_ALIGN[ver];
  for (const r0 of pos) for (const c0 of pos) {
    if (fn[r0][c0]) continue;
    for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) setFn(r0 + dr, c0 + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
  }
  for (let i = 8; i < size - 8; i++) {
    if (!fn[6][i]) setFn(6, i, i % 2 === 0);
    if (!fn[i][6]) setFn(i, 6, i % 2 === 0);
  }
  setFn(size - 8, 8, 1);
  for (let i = 0; i < 9; i++) { if (!fn[8][i]) setFn(8, i, 0); if (!fn[i][8]) setFn(i, 8, 0); }
  for (let i = 0; i < 8; i++) { setFn(8, size - 1 - i, 0); setFn(size - 1 - i, 8, 0); }
  if (ver >= 7) {
    let remV = ver;
    for (let i = 0; i < 12; i++) remV = (remV << 1) ^ ((remV >> 11) * 0x1f25);
    const vbits = (ver << 12) | remV;
    for (let i = 0; i < 18; i++) {
      const bit = (vbits >> i) & 1;
      setFn(size - 11 + (i % 3), Math.floor(i / 3), bit);
      setFn(Math.floor(i / 3), size - 11 + (i % 3), bit);
    }
  }
  const dBits = [];
  finalCw.forEach((c) => { for (let i = 7; i >= 0; i--) dBits.push((c >> i) & 1); });
  let bi = 0; let up = true;
  for (let col = size - 1; col > 0; col -= 2) {
    if (col === 6) col--;
    for (let step = 0; step < size; step++) {
      const r = up ? size - 1 - step : step;
      for (const dc of [0, -1]) {
        const c = col + dc;
        if (!fn[r][c]) mat[r][c] = bi < dBits.length ? dBits[bi++] : 0;
      }
    }
    up = !up;
  }
  for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) if (!fn[r][c] && (r + c) % 2 === 0) mat[r][c] ^= 1;
  let remF = 0b01000;
  for (let i = 0; i < 10; i++) remF = (remF << 1) ^ ((remF >> 9) * 0x537);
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
  const n = mat.length;
  const q = 4;
  const total = n + q * 2;
  let paths = '';
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (mat[r][c]) paths += `M${c + q},${r + q}h1v1h-1z`;
    }
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges"><rect width="${total}" height="${total}" fill="#fff"/><path d="${paths}" fill="#0f172a"/></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

const PARAKH_MICRO_TAGS = [
  { tag: 'Shows Curiosity', domain: 'Cognitive' },
  { tag: 'Helps Classmates', domain: 'Socio-Emotional' },
  { tag: 'Neat & Regular Work', domain: 'Values & Teamwork' },
  { tag: 'Strong Oral Reading', domain: 'Language & Literacy' },
  { tag: 'Active in Sports / Art', domain: 'Physical & Art' },
  { tag: 'Needs Math Practice', domain: 'Numeracy' },
];
const PARAKH_LEVELS_STD = ['Beginning', 'Progressing', 'Proficient', 'Exemplary'];
const PARAKH_LEVELS_MIDDLE = ['Stream', 'Mountain', 'Sky'];

const DEFAULT_ROLE_PERMISSIONS = {
  teacher: {
    sections: {
      details: 'edit',
      attendance: 'edit',
      reports: 'edit',
      diary: 'edit',
      notices: 'edit',
      analytics: 'view',
      hpc: 'edit',
      fees: 'view',
      certs: 'none',
      ptm: 'edit',
      calendar: 'view',
      leaves: 'edit',
      schedule: 'view',
    },
    details_fields: {
      basic_birth: true,
      address: true,
      parents: true,
      contacts: true,
      guardian: true,
      commute: true,
      dpdp: false,
    },
    features: {
      show_raw_marks: true,
      manage_classes: false,
      manage_tests_subjects: true,
      export_udise: true,
      whatsapp_alerts: true,
      delete_students: false,
    },
  },
  student: {
    sections: {
      details: 'view',
      attendance: 'none',
      reports: 'view',
      diary: 'view',
      notices: 'view',
      analytics: 'view',
      hpc: 'view',
      fees: 'view',
      certs: 'none',
      ptm: 'view',
      calendar: 'view',
      leaves: 'edit',
      schedule: 'none',
    },
    details_fields: {
      basic_birth: true,
      address: true,
      parents: true,
      contacts: true,
      guardian: true,
      commute: true,
      dpdp: false,
    },
    features: {
      show_raw_marks: false,
      manage_classes: false,
      manage_tests_subjects: false,
      export_udise: false,
      whatsapp_alerts: false,
      delete_students: false,
    },
  },
};

function normalizeRolePermissions(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const out = {};
  ['teacher', 'student'].forEach((role) => {
    const def = DEFAULT_ROLE_PERMISSIONS[role];
    const rSrc = src[role] && typeof src[role] === 'object' ? src[role] : {};
    const sSrc = rSrc.sections && typeof rSrc.sections === 'object' ? rSrc.sections : {};
    const fSrc = rSrc.details_fields && typeof rSrc.details_fields === 'object' ? rSrc.details_fields : {};
    const ftSrc = rSrc.features && typeof rSrc.features === 'object' ? rSrc.features : {};
    const sections = {};
    Object.keys(def.sections).forEach((k) => {
      const v = String(sSrc[k] ?? def.sections[k]).toLowerCase();
      let resolved = ['none', 'view', 'edit'].includes(v) ? v : def.sections[k];
      if (role === 'student' && k === 'calendar' && resolved === 'edit') resolved = 'view';
      sections[k] = resolved;
    });
    const details_fields = {};
    Object.keys(def.details_fields).forEach((k) => {
      details_fields[k] = fSrc[k] !== undefined ? Boolean(fSrc[k]) : def.details_fields[k];
    });
    const features = {};
    Object.keys(def.features).forEach((k) => {
      features[k] = ftSrc[k] !== undefined ? Boolean(ftSrc[k]) : def.features[k];
    });
    out[role] = { sections, details_fields, features };
  });
  return out;
}


const HI_DIGITS = ['०', '१', '२', '३', '४', '५', '६', '७', '८', '९'];
const KN_DIGITS = ['೦', '೧', '೨', '೩', '೪', '೫', '೬', '೭', '೮', '೯'];

function localizeDigits(val, lang) {
  const s = String(val ?? '');
  if (lang === 'hi') return s.replace(/\d/g, (d) => HI_DIGITS[Number(d)]);
  if (lang === 'kn') return s.replace(/\d/g, (d) => KN_DIGITS[Number(d)]);
  return s;
}

const SECTION_LETTER_MAP = {
  hi: {
    A: 'ए', B: 'बी', C: 'सी', D: 'डी', E: 'ई', F: 'एफ', G: 'जी', H: 'एच',
    I: 'आई', J: 'जे', K: 'के', L: 'एल', M: 'एम', N: 'एन', O: 'ओ', P: 'पी',
    Q: 'क्यू', R: 'आर', S: 'एस', T: 'टी', U: 'यू', V: 'वी', W: 'डब्ल्यू', X: 'एक्स', Y: 'वाई', Z: 'ज़ेड',
    LOTUS: 'कमल', ROSE: 'गुलाब', SCIENCE: 'विज्ञान', COMMERCE: 'वाणिज्य', ARTS: 'कला', KANNADA: 'कन्नड़', ENGLISH: 'अंग्रेज़ी', HINDI: 'हिन्दी',
  },
  kn: {
    A: 'ಎ', B: 'ಬಿ', C: 'ಸಿ', D: 'ಡಿ', E: 'ಇ', F: 'ಎಫ್', G: 'ಜಿ', H: 'ಎಚ್',
    I: 'ಐ', J: 'ಜೆ', K: 'ಕೆ', L: 'ಎಲ್', M: 'ಎಂ', N: 'ಎನ್', O: 'ಒ', P: 'ಪಿ',
    Q: 'ಕ್ಯೂ', R: 'ಆರ್', S: 'ಎಸ್', T: 'ಟಿ', U: 'ಯು', V: 'ವಿ', W: 'ಡಬ್ಲ್ಯೂ', X: 'ಎಕ್ಸ್', Y: 'ವೈ', Z: 'ಝೆಡ್',
    LOTUS: 'ಕಮಲ', ROSE: 'ಗುಲಾಬಿ', SCIENCE: 'ವಿಜ್ಞಾನ', COMMERCE: 'ವಾಣಿಜ್ಯ', ARTS: 'ಕಲೆ', KANNADA: 'ಕನ್ನಡ', ENGLISH: 'ಇಂಗ್ಲಿಷ್', HINDI: 'ಹಿಂದಿ',
  },
};

const KNOWN_SUBJECTS = {
  hi: {
    english: 'अंग्रेज़ी',
    mathematics: 'गणित',
    math: 'गणित',
    science: 'विज्ञान',
    'social studies': 'सामाजिक विज्ञान',
    'social science': 'सामाजिक विज्ञान',
    kannada: 'कन्नड़',
    hindi: 'हिन्दी',
    sanskrit: 'संस्कृत',
    computer: 'कंप्यूटर',
    'computer science': 'कंप्यूटर विज्ञान',
    general: 'सामान्य',
    evs: 'पर्यावरण अध्ययन',
  },
  kn: {
    english: 'ಇಂಗ್ಲಿಷ್',
    mathematics: 'ಗಣಿತ',
    math: 'ಗಣಿತ',
    science: 'ವಿಜ್ಞಾನ',
    'social studies': 'ಸಮಾಜ ವಿಜ್ಞಾನ',
    'social science': 'ಸಮಾಜ ವಿಜ್ಞಾನ',
    kannada: 'ಕನ್ನಡ',
    hindi: 'ಹಿಂದಿ',
    sanskrit: 'ಸಂಸ್ಕೃತ',
    computer: 'ಕಂಪ್ಯೂಟರ್',
    'computer science': 'ಕಂಪ್ಯೂಟರ್ ವಿಜ್ಞಾನ',
    general: 'ಸಾಮಾನ್ಯ',
    evs: 'ಪರಿಸರ ಅಧ್ಯಯನ',
  },
};

const KNOWN_TESTS = {
  hi: {
    'unit test 1': 'इकाई परीक्षा १',
    'unit test 2': 'इकाई परीक्षा २',
    'unit test 3': 'इकाई परीक्षा ३',
    'mid-term exam': 'अर्धवार्षिक परीक्षा',
    'final exam': 'वार्षिक परीक्षा',
    'term 1': 'सत्र १ परीक्षा',
    'term 2': 'सत्र २ परीक्षा',
  },
  kn: {
    'unit test 1': 'ಘಟಕ ಪರೀಕ್ಷೆ ೧',
    'unit test 2': 'ಘಟಕ ಪರೀಕ್ಷೆ ೨',
    'unit test 3': 'ಘಟಕ ಪರೀಕ್ಷೆ ೩',
    'mid-term exam': 'ಮಧ್ಯಂತರ ಪರೀಕ್ಷೆ',
    'final exam': 'ವಾರ್ಷಿಕ ಪರೀಕ್ಷೆ',
    'term 1': 'ಅವಧಿ ೧ ಪರೀಕ್ಷೆ',
    'term 2': 'ಅವಧಿ ೨ ಪರೀಕ್ಷೆ',
  },
};

const KNOWN_SCHOOLS = {
  '29200104502': {
    hi: {
      name: 'शासकीय उच्च प्राथमिक विद्यालय, इंदिरानगर',
      short_name: 'शासकीय उच्च प्राथमिक विद्यालय',
      address: 'बेंगलुरु उत्तर ब्लॉक, कर्नाटक — ५६००३८',
    },
    kn: {
      name: 'ಸರ್ಕಾರಿ ಹಿರಿಯ ಪ್ರಾಥಮಿಕ ಶಾಲೆ, ಇಂದಿರಾನಗರ',
      short_name: 'ಸರ್ಕಾರಿ ಹಿರಿಯ ಪ್ರಾಥಮಿಕ ಶಾಲೆ',
      address: 'ಬೆಂಗಳೂರು ಉತ್ತರ ಬ್ಲಾಕ್, ಕರ್ನಾಟಕ — ೫೬೦೦೩೮',
    },
  },
  '29200108814': {
    hi: {
      name: 'विद्या ज्योति अल्प-शुल्क निजी विद्यालय',
      short_name: 'विद्या ज्योति निजी विद्यालय',
      address: 'केआर पुरम क्लस्टर, बेंगलुरु, कर्नाटक — ५६००३६',
    },
    kn: {
      name: 'ವಿದ್ಯಾ ಜ್ಯೋತಿ ಕಡಿಮೆ ಶುಲ್ಕದ ಖಾಸಗಿ ಶಾಲೆ',
      short_name: 'ವಿದ್ಯಾ ಜ್ಯೋತಿ ಖಾಸಗಿ ಶಾಲೆ',
      address: 'ಕೆಆರ್ ಪುರಂ ಕ್ಲಸ್ಟರ್, ಬೆಂಗಳೂರು, ಕರ್ನಾಟಕ — ೫೬೦೦೩೬',
    },
  },
};

const GRADE_DISPLAY = {
  en: { 'A+': 'A+', A: 'A', 'B+': 'B+', B: 'B', 'C+': 'C+', C: 'C', F: 'F', 'N/A': 'N/A' },
  hi: { 'A+': 'ए+', A: 'ए', 'B+': 'बी+', B: 'बी', 'C+': 'सी+', C: 'सी', F: 'एफ', 'N/A': 'अप्राप्त' },
  kn: { 'A+': 'ಎ+', A: 'ಎ', 'B+': 'ಬಿ+', B: 'ಬಿ', 'C+': 'ಸಿ+', C: 'ಸಿ', F: 'ಎಫ್', 'N/A': 'ಲಭ್ಯವಿಲ್ಲ' },
};

const I18N = {
  en: {
    pageTitle: 'ShikshaLite by Rabsen — Teacher & Student Portal',
    languageAria: 'Language',
    brandName: 'ShikshaLite by Rabsen',
    reloadDashboard: 'Reload Dashboard',
    udiseShort: 'UDISE',
    udiseCodeUpper: 'UDISE+ CODE',
    management: 'Management',
    studentView: 'Student View',
    prototype: 'Prototype',
    support: 'Support',
    supportTitle: 'ShikshaLite Support',
    supportDesc: (api) => `All Attendance, Student Reports (Tests, Subjects, Marks, Grades & Remarks), Class Diary, and Notice Board records are backed by your local PostgreSQL API at ${api}.`,
    done: 'Done',
    cancel: 'Cancel',
    save: 'Save',
    saveChanges: 'Save Changes',
    saving: 'Saving…',
    add: '+ Add',
    edit: 'Edit',
    delete: 'Delete',
    remove: 'Remove',
    marksBtn: 'Marks',
    pin: 'Pin',
    unpin: 'Unpin',
    pinnedBadge: '📌 PINNED',
    copyWhatsApp: 'Copy WhatsApp',
    copiedNotice: 'Notice copied for WhatsApp!',
    backToHub: '← Back to Dashboard Hub',
    activeClassLabel: 'Active Class:',
    classWord: 'Class',
    sectionsBtn: '+ Sections',
    studentsCount: (n) => `${n} Students`,
    studentPortalTitle: 'SHIKSHALITE STUDENT PORTAL',
    defaultTeacherName: 'SHIKSHALITE CLASS TEACHER',
    defaultSchoolName: 'ShikshaLite School',
    editProfile: '✎ Edit Profile',
    editProfilePrompt: 'Customize teacher display name:',
    hubSubtitle: (school, isStudent) => `${school} • Select a module below to pick a class & manage records${isStudent ? ' • Grade-Only Privacy Active' : ''}`,
    greetingMorning: 'Good Morning!',
    greetingAfternoon: 'Good Afternoon!',
    greetingEvening: 'Good Evening!',
    greetingNight: 'Good Night!',
    navHome: 'Dashboard Hub',
    navAttendance: 'Attendance',
    navReports: 'Reports & Marks',
    navDiary: 'Assignments & Diary',
    navNotices: 'Notice Board',
    navAnalytics: 'Graphical Analysis',
    navHpc: 'Progress Card & UDISE+',
    navFees: 'Fees & UPI',
    tileFees: 'Fees & UPI Ledger',
    pillFeesPaid: (p, t) => `${p}/${t} Paid`,
    feesHeading: (g) => `Class ${g} Fee & UPI Ledger`,
    feesSubheading: (school, typeLbl) => `${school} (${typeLbl}) • School-defined fee structure & zero-commission UPI/Cash ledger`,
    schoolTypeGovt: 'Government School',
    schoolTypePrivate: 'Private School',
    designFeeStructureBtn: '⚙ Design Fee Structure',
    feeStructureCardTitle: (school) => `${school} — Defined Fee Structure`,
    feeCompulsoryTotal: 'Compulsory Total',
    feeWithOptionalTotal: 'With Optional Heads',
    feeNoHeadsYet: 'No fee heads defined for this school yet. Click "Design Fee Structure" to add components.',
    feeScopeAll: 'All Classes',
    feeScopeClass: (g) => `Class ${g}`,
    feeMandatory: 'Mandatory',
    feeOptional: 'Optional',
    feeFreqMonthly: 'Monthly',
    feeFreqQuarterly: 'Quarterly',
    feeFreqTerm: 'Term-wise',
    feeFreqAnnual: 'Annual',
    feeFreqOneTime: 'One-Time',
    kpiExpected: 'Expected (Net Waivers)',
    kpiCollected: 'Total Collected',
    kpiPending: 'Pending Dues',
    kpiWaivers: 'Waivers / RTE Free',
    kpiBillableCount: (n) => `${n} billable student${n === 1 ? '' : 's'}`,
    kpiCollectedPct: (p) => `${p}% collected`,
    kpiPendingCount: (n) => `${n} pending`,
    kpiWaiversDesc: 'RTE / Full Waiver',
    colFeeStatus: 'Fee Status & Breakdown',
    colFeeActions: 'Payment / Receipt',
    statusPaid: (mode) => `✓ Paid (${mode})`,
    statusWaived: 'RTE / Fee Waiver',
    statusPendingAmt: (amt) => `Pending ₹${amt}`,
    recordPaymentBtn: '+ Record Payment',
    receiptBtn: '🧾 Receipt',
    waiverSlipBtn: 'Waiver Slip',
    markPendingBtn: 'Reset',
    confirmResetFee: (name) => `Reset fee status for ${name} back to Pending?`,
    feeStructureModalTitle: (school) => `Design Fee Structure — ${school}`,
    feeHeadNamePlaceholder: 'Fee Head (e.g. Tuition, Exam, Lab, Transport)',
    feeAmountPlaceholder: 'Amount (₹)',
    feeAppliesToAll: 'All Classes (School-Wide)',
    feeAppliesToCurr: (g) => `Only Class ${g}`,
    errFeeNameAmt: 'Enter a fee head name and valid amount (≥ 0).',
    errSaveFeeItem: 'Could not save fee structure item.',
    confirmDeleteFeeItem: (name) => `Delete fee head "${name}" from this school's fee structure?`,
    promptFeeName: 'Fee head name:',
    promptFeeAmount: 'Amount (₹):',
    recordPayModalTitle: 'Record Fee Payment',
    selectFeeHeadsLabel: 'Select Fee Structure Components',
    waiverToggleLabel: 'Apply Full / RTE Fee Waiver (₹0 payable)',
    billingCycleLabel: 'Billing Cycle / Period',
    billingCyclePlaceholder: 'e.g. December 2026 / Term 1',
    finalAmountLabel: 'Total Payable Amount (₹)',
    paymentModeLabel: 'Payment Mode',
    modeUpi: 'UPI (GPay / PhonePe / Paytm)',
    modeCash: 'Cash at Office',
    modeBank: 'Bank Transfer / NEFT',
    upiRefLabel: 'UPI Reference / UTR Number',
    useSampleUtr: 'Use Sample UTR',
    confirmPayBtn: 'Confirm & Generate Receipt',
    receiptModalTitle: 'Official Fee Receipt',
    receiptNoLabel: 'Receipt No.',
    paidOnLabel: 'Date',
    paymentModeShort: 'Payment Mode',
    itemizedBreakdownLabel: 'Itemized Fee Breakdown',
    amountPaidLabel: 'Amount Paid',
    waivedLabel: 'Waived (RTE / Concession)',
    printReceiptBtn: '🖨️ Print / Save Receipt',
    errSaveFeePayment: 'Could not save fee record.',
    addStudentDetailsTitle: 'Add Student Details',
    addStudentDetailsBtn: '+ Add Student Details',
    deleteStudentBtn: 'Delete Student',
    attendanceContactsMappedNote: 'Contact details are hidden here and automatically mapped from Student Details for WhatsApp alerts.',
    waBothParentsBtn: 'WhatsApp (Both Parents)',
    waFatherBtn: 'WhatsApp (Father)',
    waMotherBtn: 'WhatsApp (Mother)',
    waGuardianBtn: 'WhatsApp (Guardian)',
    waParentBtn: 'WhatsApp (Parent)',
    waNoContactBtn: 'Add Contact in Details →',
    waModalTitle: 'WhatsApp Attendance Alert',
    waModalSubtitle: 'Contacts mapped automatically from Student Details (zero SMS cost)',
    waRecipientsLabel: 'Mapped Recipients (from Student Details)',
    waNoContactsMsg: 'No parent or guardian contact number is listed in Student Details for this student.',
    waOpenDetailsBtn: 'Open Student Details to Add Contacts',
    waSendBothParentsBtn: 'Send to Both Parents ↗',
    waSendToRecipient: (role) => `Send to ${role} ↗`,
    waOpenedTag: '✓ Opened',
    waCopyMessageBtn: 'Copy Message',
    waCopiedMsg: 'WhatsApp message copied!',
    waMessageLabel: 'Alert Message',
    waOptionalGuardianLabel: 'Optional Guardian Contact (also listed in Student Details)',
    waPopupHint: 'If your browser blocks the second WhatsApp tab, click each parent button individually above.',
    waRoleFather: 'Father',
    waRoleMother: 'Mother',
    waRoleBothParents: 'Father & Mother',
    waRoleGuardian: 'Guardian',
    waRoleParent: 'Parent',
    classSectionFieldLabel: 'Class & Section',
    navCerts: 'Certificates',
    navPtm: 'PTM Scheduler',
    tileCerts: 'Official Certificates (QR)',
    tilePtm: 'PTM Slot Scheduler',
    pillCertsCount: (n) => `${n} Issued`,
    pillPtmSlots: (n) => `${n} Slot${n === 1 ? '' : 's'}`,
    parakhTitle: '4-Voice PARAKH Holistic Progress Card (HPC)',
    parakhStageLabel: 'NEP Stage:',
    parakhMicroLogTitle: '10-Second Micro-Observation Log (2-Tap Tagging)',
    parakhVoiceTeacher: 'Teacher',
    parakhVoiceStudent: 'Student Self',
    parakhVoicePeer: 'Peer Feedback',
    parakhVoiceParent: 'Parent Home Input',
    parakhAddLogBtn: '+ Log Observation',
    parakhSaveVoicesBtn: '💾 Save 4-Voice PARAKH',
    parakhAskParentWa: 'Request Parent Input via WhatsApp ↗',
    parakhSelfLabel: 'Student Self-Reflection ("What I enjoyed / want to improve")',
    parakhPeerLabel: 'Peer Feedback ("How my classmate helps our group")',
    parakhParentLabel: 'Parent Home Input ("Observations at home")',
    parakhNoLogs: 'No micro-logs recorded yet. Tap any chip above to log an observation in 10 seconds.',
    dropoffBannerTitle: 'Supportive Attendance Check-In Alerts',
    dropoffBannerSub: 'Non-punitive outreach trigger (≥3 consecutive absences or <75% attendance) — no automated child risk profiling',
    dropoffAllGood: '✓ All students have healthy attendance — no drop-off check-ins needed.',
    dropoffCheckInBtn: 'Supportive WhatsApp Check-In ↗',
    dropoffConsentPaused: 'DPDP WhatsApp Consent OFF',
    attDateLabel: 'Register Date:',
    schoolUpiLabel: 'School UPI ID (₹0 MDR):',
    saveUpiBtn: 'Save UPI',
    upiQrSlipBtn: '📱 UPI QR Slip',
    upiSlipModalTitle: 'Zero-MDR Dynamic UPI QR Fee Slip',
    upiSlipSub: 'Direct school UPI payment — 0% gateway commission',
    upiScanNote: 'Scan with GPay, PhonePe, Paytm, or BHIM UPI',
    upiSendWaReminder: 'Send Fee Slip via WhatsApp ↗',
    upiNoIdWarning: 'Set a School UPI ID in the bar above to generate a live UPI payment QR.',
    udisePreflightTitle: 'UDISE+ & State-Portal Pre-Flight Validator',
    udiseReadyBadge: (pct, r, t) => `${pct}% Portal-Ready (${r}/${t} Students)`,
    udiseAllReady: '✓ All students passed UDISE+ & SATS pre-flight checks — safe to export CSV.',
    udiseFixNowBtn: 'Fix in Student Details →',
    certsHeading: (g) => `Class ${g} Official Certificates (QR Verified)`,
    certsSub: 'Auto-filled from Student Details with tamper-evident offline QR verification serials',
    certTypeTC: 'Transfer Certificate (TC)',
    certTypeBonafide: 'Bonafide Certificate',
    certTypeStudy: 'Study Certificate',
    certTypeFee: 'Fee Clearance Letter',
    certPurposePlaceholder: 'Purpose (e.g. Scholarship, Bus Pass, Bank Account)',
    certConductPlaceholder: 'Conduct (e.g. Good / Exemplary)',
    certIssueBtn: 'Generate & Issue Certificate',
    certVerifyPlaceholder: 'Verify Serial No. (e.g. SL-BF-2026-0001-1)',
    certVerifyBtn: 'Verify QR / Serial',
    certIssuedRegistry: 'Issued Certificate Registry',
    certPrintBtn: '🖨️ Print Certificate',
    ptmHeading: (g) => `Class ${g} 1-Tap PTM Slot Scheduler`,
    ptmSub: 'Generate sequential 10-minute slots and invite Both Parents or Guardian via WhatsApp',
    ptmDateLabel: 'PTM Date',
    ptmStartLabel: 'Start Time',
    ptmDurationLabel: 'Slot (min)',
    ptmRoomLabel: 'Room / Venue',
    ptmGenerateBtn: '⚡ Generate Class Slots',
    ptmSendInviteBtn: 'WhatsApp Slot ↗',
    ptmNoSlots: 'No PTM slots generated yet. Choose a date and click Generate Class Slots.',
    dpdpVaultTitle: 'DPDP Act 2023 Parental Consent & Erasure Vault',
    dpdpConsentAcademic: 'Academic & Assessment Records Consent',
    dpdpConsentWa: 'WhatsApp Attendance / PTM / Fee Alerts Consent',
    dpdpConsentPhotos: 'School Event & Activity Photos Consent',
    dpdpGuardianSignLabel: 'Consenting Parent / Guardian Name',
    dpdpSaveConsentBtn: 'Save DPDP Consent',
    dpdpEraseBtn: 'Withdraw & Erase Personal Data (DPDP)',
    dpdpAuditBtn: '🛡️ View DPDP Audit Log',
    dpdpErasedBanner: 'This record was anonymized under DPDP Right-to-Erasure while preserving statutory aggregates.',
    dpdpConfirmErase: (name) => `DPDP Right-to-Erasure: Permanently anonymize personal identity & contact details for ${name}? Attendance/grade aggregates remain intact.`,
    dpdpAuditModalTitle: 'DPDP Act 2023 Compliance Audit Trail',
    teacherView: 'Teacher View',
    teacherPortalTitle: 'SHIKSHALITE TEACHER PORTAL',
    permissionsBtn: '🔐 Permissions',
    permissionsModalTitle: 'Role Access & Permissions Manager',
    permissionsModalSub: (school) => `Configure what Teacher View and Student View can access, view, or edit in ${school}`,
    permTabTeacher: '👩‍🏫 Teacher View',
    permTabStudent: '🎓 Student View',
    permSectionsHeading: '1. Section Access Permissions',
    permFieldsHeading: '2. Student Details Field Visibility',
    permFeaturesHeading: '3. Feature & Privacy Controls',
    permNone: 'No Access',
    permView: 'View Only',
    permEdit: 'View & Edit',
    permPresetDefaults: 'Reset Defaults',
    permPresetViewAll: 'All View Only',
    permPresetEditAll: 'Full Edit',
    permPresetLockAll: 'Lock All',
    permSaveBtn: '💾 Save Permissions',
    permSavedToast: 'Role permissions saved!',
    permFieldBasicBirth: 'Admission Date & Date of Birth (DOB)',
    permFieldAddress: 'Residential Address',
    permFieldParents: 'Parent Names & Occupations (Father / Mother)',
    permFieldContacts: 'Phone Numbers / Contact Details',
    permFieldGuardian: 'Optional Guardian Details',
    permFieldCommute: 'Commute Mode & Route Details',
    permFieldDpdp: 'DPDP Consent & Erasure Vault',
    permFeatRawMarks: 'Show Raw Marks & Percentages (Uncheck for Grades Only)',
    permFeatManageClasses: 'Manage Classes & Custom Sections',
    permFeatManageTests: 'Manage Tests & Subjects',
    permFeatExportUdise: 'UDISE+ Pre-Flight Validator & CSV Export',
    permFeatWhatsapp: 'Send WhatsApp Alerts & Invites',
    permFeatDeleteStu: 'Delete Student Records',
    readOnlyModePill: '🔒 View Only Mode',
    accessRestrictedTitle: 'Section Access Restricted',
    accessRestrictedDesc: 'School Management has disabled access to this section for the current view.',
    contactsHiddenNote: 'Hidden by Management permissions',
    noVisibleDetailsNote: 'No Student Detail fields are enabled for this view by Management.',
    navTeachers: 'Staff & Reviews',
    tileTeachers: 'Teacher Attendance & Reviews',
    pillTeachersPresent: (p, t) => `${p}/${t} Staff Present`,
    navExamFeedback: 'Exam Feedback',
    tileExamFeedback: 'Post-Exam Teacher Feedback',
    pillConfidentialMgmt: 'Management Only 🔒',
    teachersHeading: 'Teacher Attendance & Confidential Reviews',
    teachersSub: 'Track daily staff attendance and review confidential post-exam student feedback (visible only to Management)',
    subTabTeacherAtt: '📋 Teacher Attendance',
    subTabTeacherRev: '⭐ Post-Exam Reviews (Mgmt Only)',
    teacherEmpPlaceholder: 'Code (T-05)',
    teacherNamePlaceholder: 'Teacher Full Name',
    teacherSubPlaceholder: 'Subject (e.g. Math)',
    teacherClassesPlaceholder: 'Classes (e.g. 5-A, 6-A)',
    teacherPhonePlaceholder: 'Phone (Optional)',
    addTeacherBtn: '+ Add Teacher',
    statusLeave: 'On Leave',
    teacherNotePlaceholder: 'Optional note (e.g. Sick leave, Workshop)...',
    colTeacher: 'Teacher & Subject',
    colNote: 'Daily Note',
    reviewsConfidentialBanner: '🔒 Strictly Confidential: Post-exam teacher reviews are visible ONLY to School Management (hidden from Teachers & Students).',
    filterAllTeachers: 'All Teachers',
    filterAllExams: 'All Exams',
    noReviewsYet: 'No post-exam teacher reviews submitted yet.',
    reviewCountLabel: (n) => `${n} review${n === 1 ? '' : 's'}`,
    anonymousStudent: 'Anonymous Student',
    studentFeedbackTitle: 'Post-Exam Teacher Review & Feedback',
    studentFeedbackSub: 'Share confidential feedback for your teacher after an exam — visible ONLY to School Management.',
    selectExamLabel: 'Select Exam / Test',
    selectTeacherLabel: 'Select Teacher',
    ratingLabel: 'Star Rating (1–5)',
    feedbackInputLabel: 'Your Feedback / Suggestions',
    feedbackPlaceholder: 'What did you enjoy in class? Any suggestions to help you learn better after this exam?',
    submitAnonLabel: 'Submit anonymously (hide my name from Management review card)',
    submitFeedbackBtn: '🔒 Submit Confidential Feedback',
    feedbackSubmittedToast: 'Thank you! Your confidential feedback has been sent to School Management.',
    feedbackAlreadyTag: '✓ Submitted',
    errSelectTeacher: 'Please select a teacher and rating (1–5 stars).',
    statusPartialAmt: (paid, bal) => `Partial ₹${paid} (Bal ₹${bal})`,
    collectBalanceBtn: '+ Collect Balance',
    setBalancePayBtn: '+ Pay / Set Balance',
    selectedFeeTotalLabel: 'Selected Fee Structure Total',
    alreadyPaidLabel: 'Already Paid',
    currentBalanceLabel: 'Remaining Balance Due',
    payingNowLabel: 'Amount Paying Now (₹) — enter 0 to register selected balance only',
    newBalanceAfterLabel: 'Balance Remaining After Save',
    registerBalanceOnlyBtn: '💾 Register Selected Balance',
    balanceDueLabel: 'Balance Due',
    totalFeeLabel: 'Total Selected Fee',
    paymentHistoryLabel: 'Payment History',
    navCalendar: 'Calendar & WA Group',
    tileCalendar: 'Calendar & WhatsApp Group',
    pillCalendarEvents: (n) => `${n} Event${n === 1 ? '' : 's'}`,
    calHeading: (g) => `Academic Calendar & WhatsApp Group — Class ${g}`,
    calSubMgmt: 'Manage exams, school events & holidays — auto-synced with Class WhatsApp Group reminders',
    calSubReadOnly: 'Read-only academic calendar of upcoming exams, holidays & school events (managed by School Management)',
    calReadOnlyPill: '🔒 Read-Only Calendar',
    calAddEventTitle: 'Add Event / Exam to Calendar',
    calEditEventTitle: 'Edit Calendar Event',
    calTypeExam: 'Exam / Test',
    calTypeEvent: 'School Event',
    calTypeHoliday: 'Holiday',
    calTypePtm: 'PTM',
    calTypeAssignment: 'Assignment Due',
    calTypeSports: 'Sports / Activity',
    calTypeOther: 'Other',
    calScopeClass: (g) => `Class ${g} Only`,
    calScopeAll: 'All Classes (School-Wide)',
    calTitlePlaceholder: 'Event or Exam title (e.g. Science Mid-Term / Annual Day)',
    calVenuePlaceholder: 'Venue / Room (optional)',
    calDescPlaceholder: 'Instructions, syllabus, or details for students & parents...',
    calRemindDaysLabel: 'Remind before (days)',
    calSendNowCheck: 'Send WhatsApp Group reminder immediately on save',
    calSaveEventBtn: '+ Add to Calendar',
    calUpdateEventBtn: '💾 Update Event',
    calNoEvents: 'No events or exams scheduled for this filter yet.',
    calSendWaReminderBtn: '📲 Send WA Group Reminder',
    calRemindedTag: (dt) => `✓ Reminded ${dt}`,
    calDueBannerTitle: (n) => `🔔 ${n} Upcoming Event Reminder${n === 1 ? '' : 's'} Due for WhatsApp Group`,
    calRunAllDueBtn: '⚡ Send All Due Reminders',
    waGroupCardTitle: 'Auto-Synced Class WhatsApp Group',
    waGroupCardSub: 'Automatically updated whenever Teachers & Students are entered',
    waGroupStats: (t, s, r) => `${t} Teachers • ${s} Students • ${r} WhatsApp Contacts`,
    waGroupNamePlaceholder: 'WhatsApp Group Name',
    waGroupLinkPlaceholder: 'WhatsApp Group Invite Link (https://chat.whatsapp.com/...)',
    waGroupWebhookPlaceholder: 'Optional Auto-Dispatch Webhook URL (WATI / Cloud API)',
    waGroupSaveBtn: '💾 Save Group',
    waGroupSyncBtn: '🔄 Sync Members',
    waGroupVcfBtn: '⬇ Download .VCF Contacts',
    waGroupJoinBtn: '💬 Open WhatsApp Group ↗',
    waGroupShowMembers: 'View Synced Members',
    waGroupHideMembers: 'Hide Members',
    waGroupSavedToast: 'WhatsApp Group settings saved & synced!',
    waReminderModalTitle: 'WhatsApp Group Event Reminder Dispatched',
    waReminderOpenGroupBtn: 'Open Class WhatsApp Group ↗',
    waReminderShareBtn: 'Share via WhatsApp ↗',
    waReminderMembersTitle: 'Direct Member Fallback Links (Students/Parents & Teachers)',
    calDispatchLogTitle: 'Recent WhatsApp Reminder Dispatch Log',
    tileAttendance: 'Student Attendance',
    tileReportsMgmt: 'Student Reports',
    tileReportsStu: 'My Grade Reports',
    tileDiary: 'Assignments & Class Diary',
    tileNotices: 'Notice Board',
    tileAnalytics: 'Graphical Analysis',
    tileHpc: 'Progress Card & UDISE+',
    pillPresent: (p, t) => `${p}/${t} Present`,
    pillReports: 'Reports',
    pillActive: (n) => `${n} Active`,
    pillNotices: (n) => `${n} Notice${n === 1 ? '' : 's'}`,
    pillLiveCharts: 'Live Charts',
    pillNepPdf: 'NEP 2020 PDF',
    attendanceHeading: (g) => `Class ${g} Daily Attendance`,
    presentSummary: (p, t, dt) => `Present: ${p} / ${t} • ${dt}`,
    markAllPresent: '✓ Mark All Present',
    rollPlaceholder: 'Roll (07)',
    studentNamePlaceholder: (g) => `Student Full Name (Class ${g})`,
    parentPhonePlaceholder: 'Parent Phone',
    addStudentBtn: '+ Add Student',
    loadingClass: (g) => `Loading Class ${g}...`,
    noStudentsInClass: (g) => `No students in Class ${g} yet.`,
    noStudentsAddFirst: (g) => `No students in Class ${g} yet. Add students in Attendance first.`,
    colRoll: 'Roll',
    colStudent: 'Student',
    colAttendance: 'Attendance',
    colAlert: 'Alert',
    colActions: 'Actions',
    statusPresent: 'Present',
    statusHalf: 'Half-Day',
    statusAbsent: 'Absent',
    whatsappBtn: 'WhatsApp',
    onTime: 'On Time',
    reportsHeading: (g) => `Class ${g} Student Reports & Marks`,
    gradingScaleLegend: 'Scale: ≥90 A+ • ≥80 A • ≥70 B+ • ≥60 B • ≥50 C+ • ≥40 C • ≤39 F',
    manageTests: '📝 Manage Tests',
    manageSubjects: '📚 Manage Subjects',
    studentPrivacyPill: '🔒 Student Privacy Mode: Grades & Remarks Only',
    activeTestLabel: 'Active Test:',
    noTestsYet: 'No tests yet',
    subjectsConfigured: (n) => `${n} Subject(s) configured`,
    colStudentUpper: 'STUDENT',
    colGradeUpper: 'GRADE',
    colMarksGradeUpper: 'MARKS & GRADE',
    studentSelectLabel: 'Student:',
    rollHash: (r) => `Roll #${r}`,
    overallGradeTitle: (test) => `Overall Grade (${test})`,
    testWord: 'Test',
    marksConfidentialNote: 'Individual marks are kept confidential by school management.',
    colSubject: 'Subject',
    colObtained: 'Obtained',
    colTotal: 'Total',
    colPercent: '%',
    colGrade: 'Grade',
    overallMarksLabel: 'Overall Marks',
    overallPercentLabel: 'Overall %',
    studentGradeLabel: 'Student Grade',
    individualRemarksLabel: 'Individual Student Remarks',
    remarksPlaceholder: (name) => `Write remarks for ${name}...`,
    teacherRemarksTitle: 'Teacher Remarks',
    teacherQualRemarksTitle: 'Teacher Qualitative Remarks',
    noRemarksYet: 'No remarks recorded yet.',
    clearMarksBtn: 'Clear Marks',
    saveMarksRemarksBtn: '💾 Save Marks & Remarks',
    diaryHeading: (g) => `Class ${g} Assignments & Class Diary`,
    diarySubheading: 'Saved directly to PostgreSQL per school and class',
    typeAssignment: 'Assignment',
    typeDiary: 'Class Diary',
    diaryTitlePlaceholder: 'Title (e.g. Ex 4.2 Fractions)',
    diaryDetailsPlaceholder: 'Homework instructions or daily classroom notes...',
    postEntryBtn: '+ Post Entry',
    noDiaryYet: (g) => `No diary or assignment entries for Class ${g} yet.`,
    datePrefix: 'Date:',
    markDoneBtn: 'Mark Done',
    doneCheckBtn: '✓ Done',
    noticesHeading: 'Notice Board & Announcements',
    noticesSubheading: (g) => `Class ${g} circulars & newsletters saved to PostgreSQL`,
    catAnnouncement: 'Announcement',
    catNotice: 'Notice Board',
    catNewsletter: 'Newsletter',
    noticeHeadlinePlaceholder: 'Headline (e.g. PTM Schedule / Holiday Notice)',
    noticeBodyPlaceholder: 'Notice details...',
    publishNoticeBtn: '📢 Publish Notice',
    noNoticesYet: (g) => `No notices posted for Class ${g} yet.`,
    analyticsHeading: (g) => `Class ${g} Graphical Analysis`,
    analyticsSubheading: (test) => `Live attendance ring and ${test} grade distribution`,
    todaysAttendance: "Today's Attendance",
    gradeDistribution: (test) => `Grade Distribution (${test})`,
    subjectAvgHeading: 'Subject-Wise Class Average % (Management Only)',
    noMarksShort: 'No marks',
    analyticsPrivacyNote: '🔒 Student Privacy Mode: Subject average percentages are hidden — only grade counts are visible.',
    hpcHeading: 'NEP 2020 Progress Card & UDISE+',
    hpcSubheading: (g) => `Class ${g} printable Holistic Progress Card + UDISE+ export`,
    exportUdiseCsv: '⬇ Export UDISE+ CSV',
    printSavePdf: '🖨️ Print / Save PDF',
    selectStudentLabel: 'Select Student:',
    hpcBannerTop: 'NEP 2020 • HOLISTIC PROGRESS CARD',
    fieldStudentName: 'Student Name',
    fieldClassRoll: 'Class & Roll',
    navDetails: 'Student Details',
    tileDetails: 'Student Details',
    pillProfiles: (n) => `${n} Profile${n === 1 ? '' : 's'}`,
    detailsBtn: 'Details',
    detailsHeading: (g) => `Class ${g} Student Details`,
    detailsSubheading: 'Teacher-defined admission, DOB (DDMMYYYY), address, parents, optional guardian & commute details',
    detailsReadOnlyPill: '🔒 Student View: Read-Only Profile Details',
    sectionBasicBirth: 'Admission & Birth Details',
    sectionAddress: 'Residential Address',
    sectionParents: 'Parent Details (Father & Mother)',
    sectionGuardian: 'Guardian Details (Optional)',
    sectionCommute: 'Commute Details',
    admissionDateLabel: 'Admission Date',
    dobLabel: 'Date of Birth (DDMMYYYY)',
    dobPlaceholder: 'DDMMYYYY (e.g. 15082016)',
    dobInvalidErr: 'Date of birth must be a valid 8-digit date in DDMMYYYY format (e.g. 15082016).',
    pincodeInvalidErr: 'Pincode must be exactly 6 digits.',
    addrLine1Label: 'Address Line 1',
    addrLine1Placeholder: 'House / Flat No., Street, Locality',
    addrLine2Label: 'Address Line 2 (Optional)',
    addrLine2Placeholder: 'Landmark, Area (Optional)',
    cityLabel: 'City',
    cityPlaceholder: 'e.g. Bengaluru',
    stateLabel: 'State',
    statePlaceholder: 'e.g. Karnataka',
    pincodeLabel: 'Pincode',
    pincodePlaceholder: '6-digit pincode',
    fatherNameLabel: 'Father Name',
    fatherPhoneLabel: 'Father Phone',
    fatherOccLabel: 'Father Occupation (Optional)',
    motherNameLabel: 'Mother Name',
    motherPhoneLabel: 'Mother Phone',
    motherOccLabel: 'Mother Occupation (Optional)',
    guardianNameLabel: 'Guardian Name (Optional)',
    guardianRelLabel: 'Relationship (Optional)',
    guardianRelPlaceholder: 'e.g. Uncle, Grandfather',
    guardianPhoneLabel: 'Guardian Phone (Optional)',
    commuteModeLabel: 'Commute Mode (Teacher-Defined)',
    commuteModePlaceholder: 'e.g. School Bus, Van, Parent Drop, Walk',
    commuteDetailsLabel: 'Commute Notes / Route / Pickup Point',
    commuteDetailsPlaceholder: 'Bus/Van no., pickup point, driver contact, or drop-off notes...',
    commutePresets: ['School Bus', 'Private Van', 'Parent Drop/Pickup', 'Walk', 'Auto', 'Bicycle'],
    saveDetailsBtn: '💾 Save Student Details',
    detailsSavedMsg: 'Student details saved!',
    fieldDobAdmission: 'DOB / Admission',
    fieldParents: 'Parents (Father / Mother)',
    fieldAddressCommute: 'Address & Commute',
    notSet: 'Not set',
    guardianDefault: 'Guardian',
    academicReportTitle: (test) => `Academic Report — ${test}`,
    activeTestDefault: 'Active Test',
    overallGradeBadge: (g) => `Overall Grade: ${g}`,
    sigTeacher: 'Class Teacher',
    sigParent: 'Parent / Guardian',
    sigPrincipal: 'Headmaster / Principal',
    editStudentTitle: 'Edit Student',
    rollNoLabel: 'Roll No',
    fullNameLabel: 'Full Name',
    parentNamePlaceholder: 'Parent / Guardian Name',
    manageClassesTitle: 'Classes 1–10 & Personalised Sections',
    sectionPlaceholder: 'Section (B, Lotus, Science)',
    activeTag: '(Active)',
    manageTestsTitle: (g) => `Manage Tests — Class ${g}`,
    testNamePlaceholder: 'Test name (e.g. Unit Test 2)',
    manageSubjectsTitle: (g) => `Manage Subjects — Class ${g}`,
    subjectNamePlaceholder: 'Subject name',
    totalShortPlaceholder: 'Total',
    totalBracket: (t) => `(Total: ${t})`,
    errAddStudent: 'Could not add student',
    errUpdateStudent: 'Could not update student',
    confirmDeleteStudent: (name, roll) => `Delete ${name} (Roll ${roll})?`,
    errEnterSection: 'Enter a section name (e.g. B, Lotus, Science).',
    errCreateSection: 'Could not create section',
    confirmRemoveClass: (lbl) => `Remove Class ${lbl}?`,
    errRemoveSection: 'Could not remove section',
    errTotalGtZero: (sub) => `Total marks for ${sub} must be > 0.`,
    errObtRange: (sub, tot) => `Obtained marks for ${sub} must be between 0 and ${tot}.`,
    errSaveReport: 'Could not save report',
    confirmClearReport: 'Clear marks and test remarks for this student?',
    errEnterTestName: 'Enter a test name.',
    errCreateTest: 'Could not create test',
    promptRenameTest: 'Rename test:',
    confirmDeleteTest: (name) => `Delete test "${name}" and its marks?`,
    errSubjectValid: 'Enter subject name and valid total marks.',
    errAddSubject: 'Could not add subject',
    promptSubjectName: 'Subject name:',
    promptDefaultTotal: 'Default total marks:',
    confirmDeleteSubject: (name) => `Delete subject "${name}"?`,
    waAlertMsg: (school, name, roll, grade, status) =>
      `Namaskara! Notice from ${school}: Your child ${name} (Roll ${roll}, Class ${grade}) is marked ${status} today. - ShikshaLite`,
  },

  hi: {
    pageTitle: 'शिक्षालाइट — शिक्षक एवं छात्र पोर्टल',
    languageAria: 'भाषा',
    brandName: 'शिक्षालाइट',
    reloadDashboard: 'डैशबोर्ड पुनः लोड करें',
    udiseShort: 'यूडीआईएसई',
    udiseCodeUpper: 'यूडीआईएसई+ कोड',
    management: 'प्रबंधन',
    studentView: 'छात्र दृश्य',
    prototype: 'प्रोटोटाइप',
    support: 'सहायता',
    supportTitle: 'शिक्षालाइट सहायता',
    supportDesc: (api) => `सभी उपस्थिति, छात्र रिपोर्ट (परीक्षा, विषय, अंक, ग्रेड व टिप्पणी), क्लास डायरी और सूचना पट्ट के रिकॉर्ड आपके स्थानीय पोस्टग्रेएसक्यूएल डेटाबेस सर्वर (${api}) में सुरक्षित रहते हैं।`,
    done: 'पूर्ण',
    cancel: 'रद्द करें',
    save: 'सहेजें',
    saveChanges: 'परिवर्तन सहेजें',
    saving: 'सहेजा जा रहा है…',
    add: '+ जोड़ें',
    edit: 'संपादित करें',
    delete: 'हटाएं',
    remove: 'हटाएं',
    marksBtn: 'अंक',
    pin: 'पिन करें',
    unpin: 'पिन हटाएं',
    pinnedBadge: '📌 पिन किया गया',
    copyWhatsApp: 'व्हाट्सएप कॉपी',
    copiedNotice: 'सूचना व्हाट्सएप के लिए कॉपी हो गई!',
    backToHub: '← मुख्य डैशबोर्ड पर लौटें',
    activeClassLabel: 'सक्रिय कक्षा:',
    classWord: 'कक्षा',
    sectionsBtn: '+ अनुभाग',
    studentsCount: (n) => `${n} छात्र`,
    studentPortalTitle: 'शिक्षालाइट छात्र पोर्टल',
    defaultTeacherName: 'शिक्षालाइट कक्षा अध्यापक',
    defaultSchoolName: 'शिक्षालाइट विद्यालय',
    editProfile: '✎ प्रोफ़ाइल बदलें',
    editProfilePrompt: 'शिक्षक का प्रदर्शित नाम लिखें:',
    hubSubtitle: (school, isStudent) => `${school} • कक्षा चुनने व रिकॉर्ड प्रबंधित करने के लिए नीचे विकल्प चुनें${isStudent ? ' • केवल ग्रेड गोपनीयता सक्रिय' : ''}`,
    greetingMorning: 'सुप्रभात!',
    greetingAfternoon: 'शुभ दोपहर!',
    greetingEvening: 'शुभ संध्या!',
    greetingNight: 'शुभ रात्रि!',
    navHome: 'मुख्य डैशबोर्ड',
    navAttendance: 'उपस्थिति',
    navReports: 'रिपोर्ट व अंक',
    navDiary: 'गृहकार्य व डायरी',
    navNotices: 'सूचना पट्ट',
    navAnalytics: 'ग्राफिकल विश्लेषण',
    navHpc: 'प्रगति कार्ड व यूडीआईएसई+',
    navFees: 'शुल्क व यूपीआई',
    tileFees: 'शुल्क व यूपीआई खाता',
    pillFeesPaid: (p, t) => `${p}/${t} भुगतान`,
    feesHeading: (g) => `कक्षा ${g} शुल्क एवं यूपीआई खाता`,
    feesSubheading: (school, typeLbl) => `${school} (${typeLbl}) • विद्यालय द्वारा निर्धारित शुल्क संरचना व यूपीआई/नकद रिकॉर्ड`,
    schoolTypeGovt: 'शासकीय विद्यालय',
    schoolTypePrivate: 'निजी विद्यालय',
    designFeeStructureBtn: '⚙ शुल्क संरचना बनाएं',
    feeStructureCardTitle: (school) => `${school} — निर्धारित शुल्क संरचना`,
    feeCompulsoryTotal: 'अनिवार्य कुल शुल्क',
    feeWithOptionalTotal: 'वैकल्पिक सहित कुल',
    feeNoHeadsYet: 'इस विद्यालय के लिए अभी कोई शुल्क मद नहीं है। जोड़ने के लिए "शुल्क संरचना बनाएं" पर क्लिक करें।',
    feeScopeAll: 'सभी कक्षाएं',
    feeScopeClass: (g) => `कक्षा ${g}`,
    feeMandatory: 'अनिवार्य',
    feeOptional: 'वैकल्पिक',
    feeFreqMonthly: 'मासिक',
    feeFreqQuarterly: 'त्रैमासिक',
    feeFreqTerm: 'सत्रवार',
    feeFreqAnnual: 'वार्षिक',
    feeFreqOneTime: 'एकमुश्त',
    kpiExpected: 'कुल अपेक्षित शुल्क',
    kpiCollected: 'कुल प्राप्त राशि',
    kpiPending: 'बकाया राशि',
    kpiWaivers: 'छूट / RTE निःशुल्क',
    kpiBillableCount: (n) => `${n} शुल्क-देय छात्र`,
    kpiCollectedPct: (p) => `${p}% प्राप्त`,
    kpiPendingCount: (n) => `${n} बकाया`,
    kpiWaiversDesc: 'RTE / पूर्ण छूट',
    colFeeStatus: 'शुल्क स्थिति व विवरण',
    colFeeActions: 'भुगतान / रसीद',
    statusPaid: (mode) => `✓ भुगतान (${mode})`,
    statusWaived: 'RTE / शुल्क छूट',
    statusPendingAmt: (amt) => `बकाया ₹${amt}`,
    recordPaymentBtn: '+ भुगतान दर्ज करें',
    receiptBtn: '🧾 रसीद',
    waiverSlipBtn: 'छूट पर्ची',
    markPendingBtn: 'रीसेट',
    confirmResetFee: (name) => `क्या ${name} की शुल्क स्थिति वापस बकाया (Pending) करें?`,
    feeStructureModalTitle: (school) => `शुल्क संरचना प्रबंधन — ${school}`,
    feeHeadNamePlaceholder: 'शुल्क मद (जैसे: ट्यूशन, परीक्षा, लैब, बस)',
    feeAmountPlaceholder: 'राशि (₹)',
    feeAppliesToAll: 'सभी कक्षाएं (संपूर्ण विद्यालय)',
    feeAppliesToCurr: (g) => `केवल कक्षा ${g}`,
    errFeeNameAmt: 'कृपया शुल्क मद का नाम और मान्य राशि (≥ 0) दर्ज करें।',
    errSaveFeeItem: 'शुल्क मद सहेजा नहीं जा सका।',
    confirmDeleteFeeItem: (name) => `क्या "${name}" शुल्क मद को हटा दें?`,
    promptFeeName: 'शुल्क मद का नाम:',
    promptFeeAmount: 'राशि (₹):',
    recordPayModalTitle: 'शुल्क भुगतान दर्ज करें',
    selectFeeHeadsLabel: 'शुल्क संरचना के मद चुनें',
    waiverToggleLabel: 'पूर्ण / RTE शुल्क छूट लागू करें (₹0 देय)',
    billingCycleLabel: 'बिलिंग अवधि',
    billingCyclePlaceholder: 'जैसे: दिसंबर २०२६ / सत्र १',
    finalAmountLabel: 'कुल देय राशि (₹)',
    paymentModeLabel: 'भुगतान का माध्यम',
    modeUpi: 'यूपीआई (GPay / PhonePe / Paytm)',
    modeCash: 'कार्यालय में नकद',
    modeBank: 'बैंक ट्रांसफर / NEFT',
    upiRefLabel: 'यूपीआई संदर्भ / UTR संख्या',
    useSampleUtr: 'नमूना UTR भरें',
    confirmPayBtn: 'पुष्टि करें व रसीद बनाएं',
    receiptModalTitle: 'आधिकारिक शुल्क रसीद',
    receiptNoLabel: 'रसीद संख्या',
    paidOnLabel: 'तिथि',
    paymentModeShort: 'भुगतान माध्यम',
    itemizedBreakdownLabel: 'शुल्क विवरण तालिका',
    amountPaidLabel: 'प्राप्त राशि',
    waivedLabel: 'छूट (RTE / रियायत)',
    printReceiptBtn: '🖨️ रसीद प्रिंट / सहेजें',
    errSaveFeePayment: 'शुल्क रिकॉर्ड सहेजा नहीं जा सका।',
    addStudentDetailsTitle: 'नया छात्र विवरण जोड़ें',
    addStudentDetailsBtn: '+ छात्र विवरण जोड़ें',
    deleteStudentBtn: 'छात्र हटाएं',
    attendanceContactsMappedNote: 'संपर्क विवरण यहाँ छिपाए गए हैं और व्हाट्सएप अलर्ट के लिए छात्र विवरण से स्वतः मैप होते हैं।',
    waBothParentsBtn: 'व्हाट्सएप (माता-पिता दोनों)',
    waFatherBtn: 'व्हाट्सएप (पिता)',
    waMotherBtn: 'व्हाट्सएप (माता)',
    waGuardianBtn: 'व्हाट्सएप (अभिभावक)',
    waParentBtn: 'व्हाट्सएप (अभिभावक)',
    waNoContactBtn: 'विवरण में संपर्क जोड़ें →',
    waModalTitle: 'व्हाट्सएप उपस्थिति संदेश',
    waModalSubtitle: 'संपर्क छात्र विवरण से स्वतः मैप किए गए (शून्य एसएमएस शुल्क)',
    waRecipientsLabel: 'मैप किए गए प्राप्तकर्ता (छात्र विवरण से)',
    waNoContactsMsg: 'इस छात्र के लिए छात्र विवरण में माता-पिता या अभिभावक का कोई संपर्क नंबर दर्ज नहीं है।',
    waOpenDetailsBtn: 'संपर्क जोड़ने हेतु छात्र विवरण खोलें',
    waSendBothParentsBtn: 'दोनों अभिभावकों (माता-पिता) को भेजें ↗',
    waSendToRecipient: (role) => `${role} को भेजें ↗`,
    waOpenedTag: '✓ खोला गया',
    waCopyMessageBtn: 'संदेश कॉपी करें',
    waCopiedMsg: 'व्हाट्सएप संदेश कॉपी हो गया!',
    waMessageLabel: 'अलर्ट संदेश',
    waOptionalGuardianLabel: 'वैकल्पिक अभिभावक संपर्क (छात्र विवरण में दर्ज)',
    waPopupHint: 'यदि ब्राउज़र दूसरा व्हाट्सएप टैब रोकता है, तो ऊपर प्रत्येक अभिभावक बटन पर अलग-अलग क्लिक करें।',
    waRoleFather: 'पिता',
    waRoleMother: 'माता',
    waRoleBothParents: 'पिता एवं माता',
    waRoleGuardian: 'अभिभावक',
    waRoleParent: 'माता-पिता',
    classSectionFieldLabel: 'कक्षा व अनुभाग',
    navCerts: 'प्रमाण-पत्र (QR)',
    navPtm: 'पीटीएम स्लॉट',
    tileCerts: 'आधिकारिक प्रमाण-पत्र (QR)',
    tilePtm: 'पीटीएम स्लॉट शेड्यूलर',
    pillCertsCount: (n) => `${n} जारी`,
    pillPtmSlots: (n) => `${n} स्लॉट`,
    parakhTitle: '४-आवाज़ परख (PARAKH) समग्र प्रगति कार्ड',
    parakhStageLabel: 'एनईपी स्तर:',
    parakhMicroLogTitle: '१०-सेकंड सूक्ष्म अवलोकन लॉग (२-टैप टैगिंग)',
    parakhVoiceTeacher: 'शिक्षक',
    parakhVoiceStudent: 'छात्र स्व-मूल्यांकन',
    parakhVoicePeer: 'सहपाठी प्रतिक्रिया',
    parakhVoiceParent: 'अभिभावक इनपुट',
    parakhAddLogBtn: '+ अवलोकन जोड़ें',
    parakhSaveVoicesBtn: '💾 ४-आवाज़ सहेजें',
    parakhAskParentWa: 'अभिभावक इनपुट व्हाट्सएप पर मांगें ↗',
    parakhSelfLabel: 'छात्र स्व-चिंतन ("मुझे क्या पसंद आया / क्या सुधारना है")',
    parakhPeerLabel: 'सहपाठी प्रतिक्रिया ("मेरे सहपाठी ने समूह में कैसे मदद की")',
    parakhParentLabel: 'घर पर अभिभावक अवलोकन',
    parakhNoLogs: 'अभी कोई सूक्ष्म लॉग नहीं है। १० सेकंड में दर्ज करने के लिए ऊपर किसी टैग पर क्लिक करें।',
    dropoffBannerTitle: 'सहायक उपस्थिति ड्रॉप-ऑफ़ अलर्ट',
    dropoffBannerSub: 'गैर-दंडात्मक अभिभावक संपर्क (लगातार ≥३ अनुपस्थिति या <७५% उपस्थिति)',
    dropoffAllGood: '✓ सभी छात्रों की उपस्थिति नियमित है — किसी चेक-इन की आवश्यकता नहीं।',
    dropoffCheckInBtn: 'सहायक व्हाट्सएप संदेश ↗',
    dropoffConsentPaused: 'DPDP व्हाट्सएप सहमति बंद',
    attDateLabel: 'रजिस्टर तिथि:',
    schoolUpiLabel: 'विद्यालय यूपीआई आईडी (₹0 MDR):',
    saveUpiBtn: 'UPI सहेजें',
    upiQrSlipBtn: '📱 UPI QR पर्ची',
    upiSlipModalTitle: 'शून्य-कमीशन डायनामिक UPI QR शुल्क पर्ची',
    upiSlipSub: 'सीधा विद्यालय UPI भुगतान — ०% गेटवे शुल्क',
    upiScanNote: 'GPay, PhonePe, Paytm या BHIM UPI से स्कैन करें',
    upiSendWaReminder: 'व्हाट्सएप पर शुल्क पर्ची भेजें ↗',
    upiNoIdWarning: 'लाइव UPI QR बनाने के लिए ऊपर विद्यालय की UPI आईडी सहेजें।',
    udisePreflightTitle: 'UDISE+ और राज्य-पोर्टल प्री-फ़्लाइट सत्यापन',
    udiseReadyBadge: (pct, r, t) => `${pct}% पोर्टल-तैयार (${r}/${t} छात्र)`,
    udiseAllReady: '✓ सभी छात्र UDISE+ और SATS जांच में उत्तीर्ण — CSV निर्यात हेतु तैयार।',
    udiseFixNowBtn: 'छात्र विवरण में सुधारें →',
    certsHeading: (g) => `कक्षा ${g} आधिकारिक प्रमाण-पत्र (QR सत्यापित)`,
    certsSub: 'छात्र विवरण से स्वतः भरे गए प्रमाण-पत्र और क्यूआर सत्यापन संख्या',
    certTypeTC: 'स्थानांतरण प्रमाण-पत्र (TC)',
    certTypeBonafide: 'बोनाफाइड प्रमाण-पत्र',
    certTypeStudy: 'अध्ययन प्रमाण-पत्र',
    certTypeFee: 'शुल्क चुकता प्रमाण-पत्र',
    certPurposePlaceholder: 'उद्देश्य (जैसे: छात्रवृत्ति, बस पास, बैंक खाता)',
    certConductPlaceholder: 'आचरण (जैसे: उत्तम)',
    certIssueBtn: 'प्रमाण-पत्र जारी करें',
    certVerifyPlaceholder: 'सीरियल नंबर सत्यापित करें (जैसे: SL-BF-2026-0001-1)',
    certVerifyBtn: 'QR / सीरियल जांचें',
    certIssuedRegistry: 'जारी प्रमाण-पत्र रजिस्टर',
    certPrintBtn: '🖨️ प्रमाण-पत्र प्रिंट करें',
    ptmHeading: (g) => `कक्षा ${g} १-टैप पीटीएम स्लॉट शेड्यूलर`,
    ptmSub: '१०-मिनट के क्रमिक स्लॉट बनाएं और व्हाट्सएप द्वारा माता-पिता को समय भेजें',
    ptmDateLabel: 'पीटीएम तिथि',
    ptmStartLabel: 'प्रारंभ समय',
    ptmDurationLabel: 'अवधि (मिनट)',
    ptmRoomLabel: 'कक्ष / स्थान',
    ptmGenerateBtn: '⚡ कक्षा स्लॉट बनाएं',
    ptmSendInviteBtn: 'व्हाट्सएप स्लॉट ↗',
    ptmNoSlots: 'अभी कोई पीटीएम स्लॉट नहीं बने हैं। तिथि चुनें और स्लॉट बनाएं।',
    dpdpVaultTitle: 'DPDP अधिनियम २०२३ अभिभावक सहमति व डेटा विलोपन वॉल्ट',
    dpdpConsentAcademic: 'शैक्षणिक व मूल्यांकन रिकॉर्ड सहमति',
    dpdpConsentWa: 'व्हाट्सएप उपस्थिति / पीटीएम / शुल्क अलर्ट सहमति',
    dpdpConsentPhotos: 'विद्यालय कार्यक्रम व गतिविधि फ़ोटो सहमति',
    dpdpGuardianSignLabel: 'सहमति देने वाले माता-पिता / अभिभावक का नाम',
    dpdpSaveConsentBtn: 'DPDP सहमति सहेजें',
    dpdpEraseBtn: 'व्यक्तिगत डेटा मिटाएं (DPDP Erasure)',
    dpdpAuditBtn: '🛡️ DPDP ऑडिट लॉग देखें',
    dpdpErasedBanner: 'DPDP विलोपन अधिकार के अंतर्गत इस छात्र का व्यक्तिगत संपर्क डेटा अनाम कर दिया गया है।',
    dpdpConfirmErase: (name) => `DPDP डेटा विलोपन: क्या ${name} का व्यक्तिगत पहचान व संपर्क विवरण स्थायी रूप से मिटा दें? वैधानिक आंकड़े सुरक्षित रहेंगे।`,
    dpdpAuditModalTitle: 'DPDP अधिनियम २०२३ अनुपालन ऑडिट लॉग',
    teacherView: 'शिक्षक दृश्य',
    teacherPortalTitle: 'शिक्षालाइट शिक्षक पोर्टल',
    permissionsBtn: '🔐 अनुमतियाँ',
    permissionsModalTitle: 'भूमिका पहुँच एवं अनुमति प्रबंधक',
    permissionsModalSub: (school) => `${school} में शिक्षक दृश्य और छात्र दृश्य के लिए अनुभाग व विवरण अनुमतियाँ नियंत्रित करें`,
    permTabTeacher: '👩‍🏫 शिक्षक दृश्य',
    permTabStudent: '🎓 छात्र दृश्य',
    permSectionsHeading: '१. अनुभाग पहुँच अनुमतियाँ',
    permFieldsHeading: '२. छात्र विवरण फ़ील्ड दृश्यता',
    permFeaturesHeading: '३. सुविधा एवं गोपनीयता नियंत्रण',
    permNone: 'कोई पहुँच नहीं',
    permView: 'केवल देखें',
    permEdit: 'देखें व संपादित करें',
    permPresetDefaults: 'डिफ़ॉल्ट रीसेट',
    permPresetViewAll: 'सभी केवल देखें',
    permPresetEditAll: 'पूर्ण संपादन',
    permPresetLockAll: 'सभी बंद करें',
    permSaveBtn: '💾 अनुमतियाँ सहेजें',
    permSavedToast: 'अनुमतियाँ सहेजी गईं!',
    permFieldBasicBirth: 'प्रवेश तिथि एवं जन्म तिथि (DOB)',
    permFieldAddress: 'आवासीय पता',
    permFieldParents: 'माता-पिता के नाम व व्यवसाय',
    permFieldContacts: 'फ़ोन नंबर / संपर्क विवरण',
    permFieldGuardian: 'वैकल्पिक अभिभावक विवरण',
    permFieldCommute: 'आवागमन माध्यम व मार्ग',
    permFieldDpdp: 'DPDP सहमति व डेटा विलोपन वॉल्ट',
    permFeatRawMarks: 'अंक व प्रतिशत दिखाएं (केवल ग्रेड के लिए बंद करें)',
    permFeatManageClasses: 'कक्षा व अनुभाग प्रबंधित करें',
    permFeatManageTests: 'परीक्षा व विषय प्रबंधित करें',
    permFeatExportUdise: 'UDISE+ सत्यापन व CSV निर्यात',
    permFeatWhatsapp: 'व्हाट्सएप संदेश व निमंत्रण भेजें',
    permFeatDeleteStu: 'छात्र रिकॉर्ड हटाएं',
    readOnlyModePill: '🔒 केवल पढ़ने योग्य मोड',
    accessRestrictedTitle: 'अनुभाग पहुँच प्रतिबंधित',
    accessRestrictedDesc: 'विद्यालय प्रबंधन ने इस दृश्य के लिए इस अनुभाग की पहुँच बंद कर रखी है।',
    contactsHiddenNote: 'प्रबंधन अनुमति द्वारा छिपाया गया',
    noVisibleDetailsNote: 'प्रबंधन द्वारा इस दृश्य के लिए कोई छात्र विवरण फ़ील्ड सक्षम नहीं किया गया है।',
    navTeachers: 'शिक्षक व समीक्षा',
    tileTeachers: 'शिक्षक उपस्थिति व समीक्षा',
    pillTeachersPresent: (p, t) => `${p}/${t} शिक्षक उपस्थित`,
    navExamFeedback: 'परीक्षा फ़ीडबैक',
    tileExamFeedback: 'परीक्षा उपरांत शिक्षक फ़ीडबैक',
    pillConfidentialMgmt: 'केवल प्रबंधन 🔒',
    teachersHeading: 'शिक्षक उपस्थिति एवं गोपनीय समीक्षाएँ',
    teachersSub: 'दैनिक शिक्षक उपस्थिति दर्ज करें और छात्रों के गोपनीय परीक्षा फ़ीडबैक देखें (केवल प्रबंधन हेतु)',
    subTabTeacherAtt: '📋 शिक्षक उपस्थिति',
    subTabTeacherRev: '⭐ शिक्षक समीक्षाएँ (केवल प्रबंधन)',
    teacherEmpPlaceholder: 'कोड (T-05)',
    teacherNamePlaceholder: 'शिक्षक का पूरा नाम',
    teacherSubPlaceholder: 'विषय (जैसे: गणित)',
    teacherClassesPlaceholder: 'कक्षाएं (जैसे: 5-A, 6-A)',
    teacherPhonePlaceholder: 'फ़ोन (वैकल्पिक)',
    addTeacherBtn: '+ शिक्षक जोड़ें',
    statusLeave: 'अवकाश पर',
    teacherNotePlaceholder: 'टिप्पणी (जैसे: चिकित्सा अवकाश)...',
    colTeacher: 'शिक्षक व विषय',
    colNote: 'दैनिक टिप्पणी',
    reviewsConfidentialBanner: '🔒 पूर्णतः गोपनीय: परीक्षा के बाद की शिक्षक समीक्षाएँ केवल विद्यालय प्रबंधन को दिखाई देती हैं (शिक्षकों व छात्रों से छिपी हुई)।',
    filterAllTeachers: 'सभी शिक्षक',
    filterAllExams: 'सभी परीक्षाएं',
    noReviewsYet: 'अभी तक कोई शिक्षक समीक्षा प्राप्त नहीं हुई है।',
    reviewCountLabel: (n) => `${n} समीक्षाएं`,
    anonymousStudent: 'अनाम छात्र',
    studentFeedbackTitle: 'परीक्षा उपरांत शिक्षक समीक्षा एवं फ़ीडबैक',
    studentFeedbackSub: 'परीक्षा के बाद अपने शिक्षक के लिए गोपनीय फ़ीडबैक भेजें — यह केवल विद्यालय प्रबंधन को दिखेगा।',
    selectExamLabel: 'परीक्षा चुनें',
    selectTeacherLabel: 'शिक्षक चुनें',
    ratingLabel: 'स्टार रेटिंग (१–५)',
    feedbackInputLabel: 'आपकी प्रतिक्रिया / सुझाव',
    feedbackPlaceholder: 'कक्षा में क्या अच्छा लगा? इस परीक्षा के बाद बेहतर सीखने के लिए कोई सुझाव लिखें...',
    submitAnonLabel: 'अनाम रूप से भेजें (मेरा नाम न दिखाएं)',
    submitFeedbackBtn: '🔒 गोपनीय फ़ीडबैक भेजें',
    feedbackSubmittedToast: 'धन्यवाद! आपका गोपनीय फ़ीडबैक विद्यालय प्रबंधन को भेज दिया गया है।',
    feedbackAlreadyTag: '✓ भेजा गया',
    errSelectTeacher: 'कृपया शिक्षक और स्टार रेटिंग (१–५) चुनें।',
    statusPartialAmt: (paid, bal) => `आंशिक ₹${paid} (शेष ₹${bal})`,
    collectBalanceBtn: '+ शेष राशि लें',
    setBalancePayBtn: '+ भुगतान / शेष दर्ज करें',
    selectedFeeTotalLabel: 'चयनित शुल्क संरचना कुल',
    alreadyPaidLabel: 'पहले भुगतान किया गया',
    currentBalanceLabel: 'वर्तमान शेष बकाया',
    payingNowLabel: 'अभी भुगतान राशि (₹) — केवल चयनित बकाया दर्ज करने के लिए 0 लिखें',
    newBalanceAfterLabel: 'सहेजने के बाद शेष बकाया',
    registerBalanceOnlyBtn: '💾 चयनित बकाया सहेजें',
    balanceDueLabel: 'शेष बकाया',
    totalFeeLabel: 'कुल चयनित शुल्क',
    paymentHistoryLabel: 'भुगतान इतिहास',
    navCalendar: 'कैलेंडर व व्हाट्सएप ग्रुप',
    tileCalendar: 'कैलेंडर एवं व्हाट्सएप ग्रुप',
    pillCalendarEvents: (n) => `${n} कार्यक्रम`,
    calHeading: (g) => `शैक्षणिक कैलेंडर व व्हाट्सएप ग्रुप — कक्षा ${g}`,
    calSubMgmt: 'परीक्षाएं, कार्यक्रम व अवकाश दर्ज करें — कक्षा व्हाट्सएप ग्रुप में स्वचालित रिमाइंडर भेजें',
    calSubReadOnly: 'आगामी परीक्षाओं, अवकाश और कार्यक्रमों का केवल-पढ़ने योग्य कैलेंडर (प्रबंधन द्वारा संचालित)',
    calReadOnlyPill: '🔒 केवल पढ़ने योग्य कैलेंडर',
    calAddEventTitle: 'कैलेंडर में कार्यक्रम / परीक्षा जोड़ें',
    calEditEventTitle: 'कार्यक्रम संपादित करें',
    calTypeExam: 'परीक्षा / टेस्ट',
    calTypeEvent: 'विद्यालय कार्यक्रम',
    calTypeHoliday: 'अवकाश',
    calTypePtm: 'पीटीएम बैठक',
    calTypeAssignment: 'गृहकार्य अंतिम तिथि',
    calTypeSports: 'खेल / गतिविधि',
    calTypeOther: 'अन्य',
    calScopeClass: (g) => `केवल कक्षा ${g}`,
    calScopeAll: 'सभी कक्षाएं (संपूर्ण विद्यालय)',
    calTitlePlaceholder: 'कार्यक्रम या परीक्षा का शीर्षक (जैसे: विज्ञान अर्धवार्षिक परीक्षा)',
    calVenuePlaceholder: 'स्थान / कक्ष (वैकल्पिक)',
    calDescPlaceholder: 'छात्रों व अभिभावकों के लिए पाठ्यक्रम या विवरण...',
    calRemindDaysLabel: 'रिमाइंडर (दिन पूर्व)',
    calSendNowCheck: 'सहेजते ही व्हाट्सएप ग्रुप में रिमाइंडर भेजें',
    calSaveEventBtn: '+ कैलेंडर में जोड़ें',
    calUpdateEventBtn: '💾 कार्यक्रम अपडेट करें',
    calNoEvents: 'इस फ़िल्टर में अभी कोई कार्यक्रम या परीक्षा दर्ज नहीं है।',
    calSendWaReminderBtn: '📲 व्हाट्सएप ग्रुप रिमाइंडर भेजें',
    calRemindedTag: (dt) => `✓ भेजा गया ${dt}`,
    calDueBannerTitle: (n) => `🔔 व्हाट्सएप ग्रुप के लिए ${n} आगामी रिमाइंडर देय`,
    calRunAllDueBtn: '⚡ सभी देय रिमाइंडर भेजें',
    waGroupCardTitle: 'ऑटो-सिंक कक्षा व्हाट्सएप ग्रुप',
    waGroupCardSub: 'शिक्षक व छात्र जोड़ने पर स्वतः अपडेट होता है',
    waGroupStats: (t, s, r) => `${t} शिक्षक • ${s} छात्र • ${r} व्हाट्सएप संपर्क`,
    waGroupNamePlaceholder: 'व्हाट्सएप ग्रुप का नाम',
    waGroupLinkPlaceholder: 'व्हाट्सएप ग्रुप इनवाइट लिंक (https://chat.whatsapp.com/...)',
    waGroupWebhookPlaceholder: 'वैकल्पिक ऑटो-डिस्पैच वेबहुक URL',
    waGroupSaveBtn: '💾 ग्रुप सहेजें',
    waGroupSyncBtn: '🔄 सदस्य सिंक करें',
    waGroupVcfBtn: '⬇ .VCF संपर्क डाउनलोड',
    waGroupJoinBtn: '💬 व्हाट्सएप ग्रुप खोलें ↗',
    waGroupShowMembers: 'सिंक सदस्य देखें',
    waGroupHideMembers: 'सदस्य छिपाएं',
    waGroupSavedToast: 'व्हाट्सएप ग्रुप सेटिंग्स सहेजी और सिंक की गईं!',
    waReminderModalTitle: 'व्हाट्सएप ग्रुप रिमाइंडर तैयार / भेजा गया',
    waReminderOpenGroupBtn: 'कक्षा व्हाट्सएप ग्रुप खोलें ↗',
    waReminderShareBtn: 'व्हाट्सएप पर शेयर करें ↗',
    waReminderMembersTitle: 'सदस्यों को सीधे भेजने के लिंक (छात्र/अभिभावक व शिक्षक)',
    calDispatchLogTitle: 'हाल के व्हाट्सएप रिमाइंडर लॉग',
    tileAttendance: 'छात्र उपस्थिति',
    tileReportsMgmt: 'छात्र रिपोर्ट',
    tileReportsStu: 'मेरी ग्रेड रिपोर्ट',
    tileDiary: 'गृहकार्य व क्लास डायरी',
    tileNotices: 'सूचना पट्ट',
    tileAnalytics: 'ग्राफिकल विश्लेषण',
    tileHpc: 'प्रगति कार्ड व यूडीआईएसई+',
    pillPresent: (p, t) => `${p}/${t} उपस्थित`,
    pillReports: 'रिपोर्ट',
    pillActive: (n) => `${n} सक्रिय`,
    pillNotices: (n) => `${n} सूचनाएं`,
    pillLiveCharts: 'लाइव चार्ट',
    pillNepPdf: 'एनईपी २०२० पीडीएफ',
    attendanceHeading: (g) => `कक्षा ${g} दैनिक उपस्थिति`,
    presentSummary: (p, t, dt) => `उपस्थित: ${p} / ${t} • ${dt}`,
    markAllPresent: '✓ सभी को उपस्थित करें',
    rollPlaceholder: 'रोल (०७)',
    studentNamePlaceholder: (g) => `छात्र का पूरा नाम (कक्षा ${g})`,
    parentPhonePlaceholder: 'अभिभावक का फ़ोन',
    addStudentBtn: '+ छात्र जोड़ें',
    loadingClass: (g) => `कक्षा ${g} लोड हो रही है...`,
    noStudentsInClass: (g) => `कक्षा ${g} में अभी कोई छात्र नहीं है।`,
    noStudentsAddFirst: (g) => `कक्षा ${g} में अभी कोई छात्र नहीं है। पहले उपस्थिति में छात्र जोड़ें।`,
    colRoll: 'रोल',
    colStudent: 'छात्र',
    colAttendance: 'उपस्थिति',
    colAlert: 'संदेश',
    colActions: 'विकल्प',
    statusPresent: 'उपस्थित',
    statusHalf: 'आधा दिन',
    statusAbsent: 'अनुपस्थित',
    whatsappBtn: 'व्हाट्सएप',
    onTime: 'समय पर',
    reportsHeading: (g) => `कक्षा ${g} छात्र रिपोर्ट व अंक`,
    gradingScaleLegend: 'ग्रेड मानक: ≥९० ए+ • ≥८० ए • ≥७० बी+ • ≥६० बी • ≥५० सी+ • ≥४० सी • ≤३९ एफ',
    manageTests: '📝 परीक्षा प्रबंधित करें',
    manageSubjects: '📚 विषय प्रबंधित करें',
    studentPrivacyPill: '🔒 छात्र गोपनीयता मोड: केवल ग्रेड और टिप्पणी दृश्यमान',
    activeTestLabel: 'सक्रिय परीक्षा:',
    noTestsYet: 'अभी कोई परीक्षा नहीं',
    subjectsConfigured: (n) => `${n} विषय निर्धारित`,
    colStudentUpper: 'छात्र',
    colGradeUpper: 'ग्रेड',
    colMarksGradeUpper: 'अंक व ग्रेड',
    studentSelectLabel: 'छात्र:',
    rollHash: (r) => `रोल #${r}`,
    overallGradeTitle: (test) => `समग्र ग्रेड (${test})`,
    testWord: 'परीक्षा',
    marksConfidentialNote: 'व्यक्तिगत अंक विद्यालय प्रबंधन द्वारा गोपनीय रखे जाते हैं।',
    colSubject: 'विषय',
    colObtained: 'प्राप्तांक',
    colTotal: 'पूर्णांक',
    colPercent: '%',
    colGrade: 'ग्रेड',
    overallMarksLabel: 'कुल अंक',
    overallPercentLabel: 'कुल प्रतिशत',
    studentGradeLabel: 'छात्र ग्रेड',
    individualRemarksLabel: 'व्यक्तिगत छात्र टिप्पणी',
    remarksPlaceholder: (name) => `${name} के लिए टिप्पणी लिखें...`,
    teacherRemarksTitle: 'शिक्षक की टिप्पणी',
    teacherQualRemarksTitle: 'शिक्षक की गुणात्मक टिप्पणी',
    noRemarksYet: 'अभी कोई टिप्पणी दर्ज नहीं है।',
    clearMarksBtn: 'अंक मिटाएं',
    saveMarksRemarksBtn: '💾 अंक व टिप्पणी सहेजें',
    diaryHeading: (g) => `कक्षा ${g} गृहकार्य व क्लास डायरी`,
    diarySubheading: 'विद्यालय और कक्षा के अनुसार सीधे डेटाबेस में सुरक्षित',
    typeAssignment: 'गृहकार्य',
    typeDiary: 'क्लास डायरी',
    diaryTitlePlaceholder: 'शीर्षक (जैसे: अभ्यास ४.२ भिन्न)',
    diaryDetailsPlaceholder: 'गृहकार्य के निर्देश या दैनिक कक्षा नोट्स लिखें...',
    postEntryBtn: '+ प्रविष्टि जोड़ें',
    noDiaryYet: (g) => `कक्षा ${g} के लिए अभी कोई डायरी या गृहकार्य नहीं है।`,
    datePrefix: 'तिथि:',
    markDoneBtn: 'पूर्ण चिह्नित करें',
    doneCheckBtn: '✓ पूर्ण',
    noticesHeading: 'सूचना पट्ट व घोषणाएं',
    noticesSubheading: (g) => `कक्षा ${g} के परिपत्र व समाचार-पत्र डेटाबेस में सुरक्षित`,
    catAnnouncement: 'घोषणा',
    catNotice: 'सूचना पट्ट',
    catNewsletter: 'समाचार-पत्र',
    noticeHeadlinePlaceholder: 'शीर्षक (जैसे: अभिभावक बैठक / अवकाश सूचना)',
    noticeBodyPlaceholder: 'सूचना का विवरण लिखें...',
    publishNoticeBtn: '📢 सूचना प्रकाशित करें',
    noNoticesYet: (g) => `कक्षा ${g} के लिए अभी कोई सूचना प्रकाशित नहीं है।`,
    analyticsHeading: (g) => `कक्षा ${g} ग्राफिकल विश्लेषण`,
    analyticsSubheading: (test) => `दैनिक उपस्थिति चक्र और ${test} ग्रेड वितरण`,
    todaysAttendance: 'आज की उपस्थिति',
    gradeDistribution: (test) => `ग्रेड वितरण (${test})`,
    subjectAvgHeading: 'विषयवार कक्षा औसत % (केवल प्रबंधन हेतु)',
    noMarksShort: 'अंक नहीं',
    analyticsPrivacyNote: '🔒 छात्र गोपनीयता मोड: विषयवार औसत प्रतिशत छिपाए गए हैं — केवल ग्रेड संख्या दिखाई जाती है।',
    hpcHeading: 'एनईपी २०२० समग्र प्रगति कार्ड व यूडीआईएसई+',
    hpcSubheading: (g) => `कक्षा ${g} प्रिंट करने योग्य प्रगति कार्ड व यूडीआईएसई+ निर्यात`,
    exportUdiseCsv: '⬇ यूडीआईएसई+ सीएसवी डाउनलोड',
    printSavePdf: '🖨️ प्रिंट / पीडीएफ सहेजें',
    selectStudentLabel: 'छात्र चुनें:',
    hpcBannerTop: 'एनईपी २०२० • समग्र प्रगति कार्ड',
    fieldStudentName: 'छात्र का नाम',
    fieldClassRoll: 'कक्षा व रोल नं.',
    navDetails: 'छात्र विवरण',
    tileDetails: 'छात्र विवरण',
    pillProfiles: (n) => `${n} प्रोफ़ाइल`,
    detailsBtn: 'विवरण',
    detailsHeading: (g) => `कक्षा ${g} छात्र विवरण`,
    detailsSubheading: 'शिक्षक द्वारा निर्धारित प्रवेश तिथि, जन्म तिथि (DDMMYYYY), पता, माता-पिता, वैकल्पिक अभिभावक व आवागमन विवरण',
    detailsReadOnlyPill: '🔒 छात्र दृश्य: केवल पढ़ने योग्य विवरण',
    sectionBasicBirth: 'प्रवेश एवं जन्म विवरण',
    sectionAddress: 'आवासीय पता',
    sectionParents: 'माता-पिता का विवरण',
    sectionGuardian: 'अभिभावक विवरण (वैकल्पिक)',
    sectionCommute: 'आवागमन विवरण',
    admissionDateLabel: 'प्रवेश तिथि',
    dobLabel: 'जन्म तिथि (दिन-माह-वर्ष ८ अंक)',
    dobPlaceholder: '१५०८२०१६ (DDMMYYYY)',
    dobInvalidErr: 'जन्म तिथि मान्य ८ अंकों के DDMMYYYY प्रारूप में होनी चाहिए (जैसे: 15082016)।',
    pincodeInvalidErr: 'पिनकोड ठीक ६ अंकों का होना चाहिए।',
    addrLine1Label: 'पता पंक्ति १',
    addrLine1Placeholder: 'मकान / फ्लैट नं., गली, मोहल्ला',
    addrLine2Label: 'पता पंक्ति २ (वैकल्पिक)',
    addrLine2Placeholder: 'पहचान चिह्न, क्षेत्र (वैकल्पिक)',
    cityLabel: 'शहर',
    cityPlaceholder: 'जैसे: बेंगलुरु',
    stateLabel: 'राज्य',
    statePlaceholder: 'जैसे: कर्नाटक',
    pincodeLabel: 'पिनकोड',
    pincodePlaceholder: '६ अंकों का पिनकोड',
    fatherNameLabel: 'पिता का नाम',
    fatherPhoneLabel: 'पिता का फ़ोन',
    fatherOccLabel: 'पिता का व्यवसाय (वैकल्पिक)',
    motherNameLabel: 'माता का नाम',
    motherPhoneLabel: 'माता का फ़ोन',
    motherOccLabel: 'माता का व्यवसाय (वैकल्पिक)',
    guardianNameLabel: 'अभिभावक का नाम (वैकल्पिक)',
    guardianRelLabel: 'संबंध (वैकल्पिक)',
    guardianRelPlaceholder: 'जैसे: चाचा, दादा',
    guardianPhoneLabel: 'अभिभावक का फ़ोन (वैकल्पिक)',
    commuteModeLabel: 'आवागमन का माध्यम (शिक्षक द्वारा निर्धारित)',
    commuteModePlaceholder: 'जैसे: स्कूल बस, वैन, माता-पिता, पैदल',
    commuteDetailsLabel: 'आवागमन मार्ग / पिकअप बिंदु / विवरण',
    commuteDetailsPlaceholder: 'बस/वैन नंबर, पिकअप स्थान, चालक का फ़ोन आदि...',
    commutePresets: ['स्कूल बस', 'निजी वैन', 'माता-पिता द्वारा', 'पैदल', 'ऑटो', 'साइकिल'],
    saveDetailsBtn: '💾 छात्र विवरण सहेजें',
    detailsSavedMsg: 'छात्र विवरण सहेजा गया!',
    fieldDobAdmission: 'जन्म तिथि / प्रवेश',
    fieldParents: 'माता-पिता (पिता / माता)',
    fieldAddressCommute: 'पता एवं आवागमन',
    notSet: 'दर्ज नहीं',
    guardianDefault: 'अभिभावक',
    academicReportTitle: (test) => `शैक्षणिक रिपोर्ट — ${test}`,
    activeTestDefault: 'सक्रिय परीक्षा',
    overallGradeBadge: (g) => `समग्र ग्रेड: ${g}`,
    sigTeacher: 'कक्षा अध्यापक',
    sigParent: 'अभिभावक',
    sigPrincipal: 'प्रधानाचार्य',
    editStudentTitle: 'छात्र विवरण संपादित करें',
    rollNoLabel: 'रोल नंबर',
    fullNameLabel: 'पूरा नाम',
    parentNamePlaceholder: 'अभिभावक का नाम',
    manageClassesTitle: 'कक्षा १–१० व व्यक्तिगत अनुभाग',
    sectionPlaceholder: 'अनुभाग (बी, कमल, विज्ञान)',
    activeTag: '(सक्रिय)',
    manageTestsTitle: (g) => `परीक्षा प्रबंधन — कक्षा ${g}`,
    testNamePlaceholder: 'परीक्षा का नाम (जैसे: इकाई परीक्षा २)',
    manageSubjectsTitle: (g) => `विषय प्रबंधन — कक्षा ${g}`,
    subjectNamePlaceholder: 'विषय का नाम',
    totalShortPlaceholder: 'पूर्णांक',
    totalBracket: (t) => `(पूर्णांक: ${t})`,
    errAddStudent: 'छात्र नहीं जोड़ा जा सका',
    errUpdateStudent: 'छात्र विवरण अपडेट नहीं हो सका',
    confirmDeleteStudent: (name, roll) => `क्या आप ${name} (रोल ${roll}) को हटाना चाहते हैं?`,
    errEnterSection: 'कृपया अनुभाग का नाम दर्ज करें (जैसे: बी, कमल, विज्ञान)।',
    errCreateSection: 'अनुभाग नहीं बनाया जा सका',
    confirmRemoveClass: (lbl) => `क्या आप कक्षा ${lbl} को हटाना चाहते हैं?`,
    errRemoveSection: 'अनुभाग हटाया नहीं जा सका',
    errTotalGtZero: (sub) => `${sub} के पूर्णांक ० से अधिक होने चाहिए।`,
    errObtRange: (sub, tot) => `${sub} के प्राप्तांक ० और ${tot} के बीच होने चाहिए।`,
    errSaveReport: 'रिपोर्ट सहेजी नहीं जा सकी',
    confirmClearReport: 'क्या इस छात्र के सभी अंक और परीक्षा टिप्पणी मिटा दें?',
    errEnterTestName: 'कृपया परीक्षा का नाम दर्ज करें।',
    errCreateTest: 'परीक्षा नहीं बनाई जा सकी',
    promptRenameTest: 'परीक्षा का नया नाम लिखें:',
    confirmDeleteTest: (name) => `क्या "${name}" परीक्षा और उसके सभी अंक हटा दें?`,
    errSubjectValid: 'कृपया विषय का नाम और मान्य पूर्णांक दर्ज करें।',
    errAddSubject: 'विषय जोड़ा नहीं जा सका',
    promptSubjectName: 'विषय का नाम:',
    promptDefaultTotal: 'डिफ़ॉल्ट पूर्णांक:',
    confirmDeleteSubject: (name) => `क्या "${name}" विषय को हटा दें?`,
    waAlertMsg: (school, name, roll, grade, status) =>
      `नमस्ते! ${school} से सूचना: आपका बच्चा ${name} (रोल ${roll}, कक्षा ${grade}) आज ${status} है। - शिक्षालाइट`,
  },

  kn: {
    pageTitle: 'ಶಿಕ್ಷಾಲೈಟ್ — ಶಿಕ್ಷಕರ ಮತ್ತು ವಿದ್ಯಾರ್ಥಿಗಳ ಪೋರ್ಟಲ್',
    languageAria: 'ಭಾಷೆ',
    brandName: 'ಶಿಕ್ಷಾಲೈಟ್',
    reloadDashboard: 'ಡ್ಯಾಶ್‌ಬೋರ್ಡ್ ಮರುಲೋಡ್ ಮಾಡಿ',
    udiseShort: 'ಯುಡೈಸ್',
    udiseCodeUpper: 'ಯುಡೈಸ್+ ಕೋಡ್',
    management: 'ನಿರ್ವಹಣೆ',
    studentView: 'ವಿದ್ಯಾರ್ಥಿ ನೋಟ',
    prototype: 'ಪ್ರೋಟೋಟೈಪ್',
    support: 'ಸಹಾಯ',
    supportTitle: 'ಶಿಕ್ಷಾಲೈಟ್ ಸಹಾಯ ಕೇಂದ್ರ',
    supportDesc: (api) => `ಎಲ್ಲಾ ಹಾಜರಾತಿ, ವಿದ್ಯಾರ್ಥಿ ವರದಿಗಳು (ಪರೀಕ್ಷೆಗಳು, ವಿಷಯಗಳು, ಅಂಕಗಳು, ಗ್ರೇಡ್ ಮತ್ತು ಟಿಪ್ಪಣಿಗಳು), ತರಗತಿ ಡೈರಿ ಮತ್ತು ಸೂಚನಾ ಫಲಕದ ದಾಖಲೆಗಳು ನಿಮ್ಮ ಸ್ಥಳೀಯ ಪೋಸ್ಟ್‌ಗ್ರೆಎಸ್‌ಕ್ಯೂಎಲ್ ಡೇಟಾಬೇಸ್ ಸರ್ವರ್ (${api}) ನಲ್ಲಿ ಸುರಕ್ಷಿತವಾಗಿ ಸಂಗ್ರಹವಾಗುತ್ತವೆ.`,
    done: 'ಮುಗಿದಿದೆ',
    cancel: 'ರದ್ದುಮಾಡಿ',
    save: 'ಉಳಿಸಿ',
    saveChanges: 'ಬದಲಾವಣೆಗಳನ್ನು ಉಳಿಸಿ',
    saving: 'ಉಳಿಸಲಾಗುತ್ತಿದೆ…',
    add: '+ ಸೇರಿಸಿ',
    edit: 'ತಿದ್ದುಪಡಿ',
    delete: 'ಅಳಿಸಿ',
    remove: 'ತೆಗೆದುಹಾಕಿ',
    marksBtn: 'ಅಂಕಗಳು',
    pin: 'ಪಿನ್ ಮಾಡಿ',
    unpin: 'ಪಿನ್ ತೆಗೆಯಿರಿ',
    pinnedBadge: '📌 ಪಿನ್ ಮಾಡಲಾಗಿದೆ',
    copyWhatsApp: 'ವಾಟ್ಸಾಪ್ ಕಾಪಿ',
    copiedNotice: 'ಸೂಚನೆ ವಾಟ್ಸಾಪ್‌ಗಾಗಿ ಕಾಪಿ ಆಗಿದೆ!',
    backToHub: '← ಮುಖ್ಯ ಡ್ಯಾಶ್‌ಬೋರ್ಡ್‌ಗೆ ಹಿಂತಿರುಗಿ',
    activeClassLabel: 'ಸಕ್ರಿಯ ತರಗತಿ:',
    classWord: 'ತರಗತಿ',
    sectionsBtn: '+ ವಿಭಾಗಗಳು',
    studentsCount: (n) => `${n} ವಿದ್ಯಾರ್ಥಿಗಳು`,
    studentPortalTitle: 'ಶಿಕ್ಷಾಲೈಟ್ ವಿದ್ಯಾರ್ಥಿ ಪೋರ್ಟಲ್',
    defaultTeacherName: 'ಶಿಕ್ಷಾಲೈಟ್ ತರಗತಿ ಶಿಕ್ಷಕರು',
    defaultSchoolName: 'ಶಿಕ್ಷಾಲೈಟ್ ಶಾಲೆ',
    editProfile: '✎ ಪ್ರೊಫೈಲ್ ಬದಲಿಸಿ',
    editProfilePrompt: 'ಶಿಕ್ಷಕರ ಪ್ರದರ್ಶನ ಹೆಸರನ್ನು ನಮೂದಿಸಿ:',
    hubSubtitle: (school, isStudent) => `${school} • ತರಗತಿ ಆಯ್ಕೆ ಮಾಡಲು ಮತ್ತು ದಾಖಲೆ ನಿರ್ವಹಿಸಲು ಕೆಳಗಿನ ವಿಭಾಗವನ್ನು ಆಯ್ಕೆಮಾಡಿ${isStudent ? ' • ಗ್ರೇಡ್-ಮಾತ್ರ ಗೌಪ್ಯತೆ ಸಕ್ರಿಯವಾಗಿದೆ' : ''}`,
    greetingMorning: 'ಶುಭೋದಯ!',
    greetingAfternoon: 'ಶುಭ ಮಧ್ಯಾಹ್ನ!',
    greetingEvening: 'ಶುಭ ಸಂಜೆ!',
    greetingNight: 'ಶುಭ ರಾತ್ರಿ!',
    navHome: 'ಮುಖ್ಯ ಡ್ಯಾಶ್‌ಬೋರ್ಡ್',
    navAttendance: 'ಹಾಜರಾತಿ',
    navReports: 'ವರದಿ & ಅಂಕಗಳು',
    navDiary: 'ಮನೆಕೆಲಸ & ಡೈರಿ',
    navNotices: 'ಸೂಚನಾ ಫಲಕ',
    navAnalytics: 'ಗ್ರಾಫಿಕಲ್ ವಿಶ್ಲೇಷಣೆ',
    navHpc: 'ಪ್ರಗತಿ ಪತ್ರ & ಯುಡೈಸ್+',
    navFees: 'ಶುಲ್ಕ & ಯುಪಿಐ',
    tileFees: 'ಶುಲ್ಕ ಮತ್ತು ಯುಪಿಐ ಲೆಡ್ಜರ್',
    pillFeesPaid: (p, t) => `${p}/${t} ಪಾವತಿ`,
    feesHeading: (g) => `ತರಗತಿ ${g} ಶುಲ್ಕ ಮತ್ತು ಯುಪಿಐ ಲೆಡ್ಜರ್`,
    feesSubheading: (school, typeLbl) => `${school} (${typeLbl}) • ಶಾಲೆಯಿಂದ ನಿಗದಿಪಡಿಸಿದ ಶುಲ್ಕ ರಚನೆ ಮತ್ತು UPI/ನಗದು ದಾಖಲೆ`,
    schoolTypeGovt: 'ಸರ್ಕಾರಿ ಶಾಲೆ',
    schoolTypePrivate: 'ಖಾಸಗಿ ಶಾಲೆ',
    designFeeStructureBtn: '⚙ ಶುಲ್ಕ ರಚನೆ ವಿನ್ಯಾಸಗೊಳಿಸಿ',
    feeStructureCardTitle: (school) => `${school} — ನಿಗದಿತ ಶುಲ್ಕ ರಚನೆ`,
    feeCompulsoryTotal: 'ಕಡ್ಡಾಯ ಒಟ್ಟು ಶುಲ್ಕ',
    feeWithOptionalTotal: 'ಐಚ್ಛಿಕ ಸೇರಿ ಒಟ್ಟು',
    feeNoHeadsYet: 'ಈ ಶಾಲೆಗೆ ಇನ್ನೂ ಯಾವುದೇ ಶುಲ್ಕ ವಿಭಾಗಗಳನ್ನು ನಿಗದಿಪಡಿಸಿಲ್ಲ. ಸೇರಿಸಲು "ಶುಲ್ಕ ರಚನೆ ವಿನ್ಯಾಸಗೊಳಿಸಿ" ಕ್ಲಿಕ್ ಮಾಡಿ.',
    feeScopeAll: 'ಎಲ್ಲಾ ತರಗತಿಗಳು',
    feeScopeClass: (g) => `ತರಗತಿ ${g}`,
    feeMandatory: 'ಕಡ್ಡಾಯ',
    feeOptional: 'ಐಚ್ಛಿಕ',
    feeFreqMonthly: 'ತಿಂಗಳ',
    feeFreqQuarterly: 'ತ್ರೈಮಾಸಿಕ',
    feeFreqTerm: 'ಅವಧಿವಾರು',
    feeFreqAnnual: 'ವಾರ್ಷಿಕ',
    feeFreqOneTime: 'ಒಂದು ಬಾರಿ',
    kpiExpected: 'ನಿರೀಕ್ಷಿತ ಶುಲ್ಕ',
    kpiCollected: 'ಸಂಗ್ರಹವಾದ ಮೊತ್ತ',
    kpiPending: 'ಬಾಕಿ ಮೊತ್ತ',
    kpiWaivers: 'ವಿನಾಯಿತಿ / RTE ಉಚಿತ',
    kpiBillableCount: (n) => `${n} ಶುಲ್ಕ-ಪಾವತಿಸುವ ವಿದ್ಯಾರ್ಥಿಗಳು`,
    kpiCollectedPct: (p) => `${p}% ಸಂಗ್ರಹವಾಗಿದೆ`,
    kpiPendingCount: (n) => `${n} ಬಾಕಿ`,
    kpiWaiversDesc: 'RTE / ಪೂರ್ಣ ವಿನಾಯಿತಿ',
    colFeeStatus: 'ಶುಲ್ಕ ಸ್ಥಿತಿ ಮತ್ತು ವಿವರ',
    colFeeActions: 'ಪಾವತಿ / ರಶೀದಿ',
    statusPaid: (mode) => `✓ ಪಾವತಿ (${mode})`,
    statusWaived: 'RTE / ಶುಲ್ಕ ವಿನಾಯಿತಿ',
    statusPendingAmt: (amt) => `ಬಾಕಿ ₹${amt}`,
    recordPaymentBtn: '+ ಪಾವತಿ ದಾಖಲಿಸಿ',
    receiptBtn: '🧾 ರಶೀದಿ',
    waiverSlipBtn: 'ವಿನಾಯಿತಿ ಚೀಟಿ',
    markPendingBtn: 'ರೀಸೆಟ್',
    confirmResetFee: (name) => `${name} ಅವರ ಶುಲ್ಕ ಸ್ಥಿತಿಯನ್ನು ಬಾಕಿ (Pending) ಎಂದು ಮರುಹೊಂದಿಸಬೇಕೆ?`,
    feeStructureModalTitle: (school) => `ಶುಲ್ಕ ರಚನೆ ನಿರ್ವಹಣೆ — ${school}`,
    feeHeadNamePlaceholder: 'ಶುಲ್ಕದ ಹೆಸರು (ಉದಾ: ಬೋಧನಾ, ಪರೀಕ್ಷೆ, ಲ್ಯಾಬ್, ಬಸ್)',
    feeAmountPlaceholder: 'ಮೊತ್ತ (₹)',
    feeAppliesToAll: 'ಎಲ್ಲಾ ತರಗತಿಗಳು (ಶಾಲೆ ಪೂರ್ತಿ)',
    feeAppliesToCurr: (g) => `ಕೇವಲ ತರಗತಿ ${g}`,
    errFeeNameAmt: 'ಶುಲ್ಕದ ಹೆಸರು ಮತ್ತು ಮಾನ್ಯ ಮೊತ್ತ (≥ 0) ನಮೂದಿಸಿ.',
    errSaveFeeItem: 'ಶುಲ್ಕ ವಿಭಾಗವನ್ನು ಉಳಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
    confirmDeleteFeeItem: (name) => `"${name}" ಶುಲ್ಕ ವಿಭಾಗವನ್ನು ಅಳಿಸಬೇಕೆ?`,
    promptFeeName: 'ಶುಲ್ಕ ವಿಭಾಗದ ಹೆಸರು:',
    promptFeeAmount: 'ಮೊತ್ತ (₹):',
    recordPayModalTitle: 'ಶುಲ್ಕ ಪಾವತಿ ದಾಖಲಿಸಿ',
    selectFeeHeadsLabel: 'ಶುಲ್ಕ ರಚನೆಯ ವಿಭಾಗಗಳನ್ನು ಆಯ್ಕೆಮಾಡಿ',
    waiverToggleLabel: 'ಪೂರ್ಣ / RTE ಶುಲ್ಕ ವಿನಾಯಿತಿ ಅನ್ವಯಿಸಿ (₹0 ಪಾವತಿ)',
    billingCycleLabel: 'ಬಿಲ್ಲಿಂಗ್ ಅವಧಿ',
    billingCyclePlaceholder: 'ಉದಾ: ಡಿಸೆಂಬರ್ ೨೦೨೬ / ಅವಧಿ ೧',
    finalAmountLabel: 'ಒಟ್ಟು ಪಾವತಿಸಬೇಕಾದ ಮೊತ್ತ (₹)',
    paymentModeLabel: 'ಪಾವತಿ ವಿಧಾನ',
    modeUpi: 'ಯುಪಿಐ (GPay / PhonePe / Paytm)',
    modeCash: 'ಕಚೇರಿಯಲ್ಲಿ ನಗದು',
    modeBank: 'ಬ್ಯಾಂಕ್ ವರ್ಗಾವಣೆ / NEFT',
    upiRefLabel: 'ಯುಪಿಐ ಉಲ್ಲೇಖ / UTR ಸಂಖ್ಯೆ',
    useSampleUtr: 'ಮಾದರಿ UTR ಬಳಸಿ',
    confirmPayBtn: 'ದೃಢೀಕರಿಸಿ ಮತ್ತು ರಶೀದಿ ಪಡೆಯಿರಿ',
    receiptModalTitle: 'ಅಧಿಕೃತ ಶುಲ್ಕ ರಶೀದಿ',
    receiptNoLabel: 'ರಶೀದಿ ಸಂಖ್ಯೆ',
    paidOnLabel: 'ದಿನಾಂಕ',
    paymentModeShort: 'ಪಾವತಿ ವಿಧಾನ',
    itemizedBreakdownLabel: 'ಶುಲ್ಕದ ವಿವರವಾದ ಪಟ್ಟಿ',
    amountPaidLabel: 'ಪಾವತಿಸಿದ ಮೊತ್ತ',
    waivedLabel: 'ವಿನಾಯಿತಿ (RTE / ರಿಯಾಯಿತಿ)',
    printReceiptBtn: '🖨️ ರಶೀದಿ ಪ್ರಿಂಟ್ / ಉಳಿಸಿ',
    errSaveFeePayment: 'ಶುಲ್ಕ ದಾಖಲೆಯನ್ನು ಉಳಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ.',
    addStudentDetailsTitle: 'ಹೊಸ ವಿದ್ಯಾರ್ಥಿ ವಿವರ ಸೇರಿಸಿ',
    addStudentDetailsBtn: '+ ವಿದ್ಯಾರ್ಥಿ ವಿವರ ಸೇರಿಸಿ',
    deleteStudentBtn: 'ವಿದ್ಯಾರ್ಥಿ ಅಳಿಸಿ',
    attendanceContactsMappedNote: 'ಸಂಪರ್ಕ ವಿವರಗಳನ್ನು ಇಲ್ಲಿ ಮರೆಮಾಡಲಾಗಿದೆ ಮತ್ತು ವಾಟ್ಸಾಪ್ ಸಂದೇಶಕ್ಕಾಗಿ ವಿದ್ಯಾರ್ಥಿ ವಿವರಗಳಿಂದ ಸ್ವಯಂಚಾಲಿತವಾಗಿ ಪಡೆಯಲಾಗುತ್ತದೆ.',
    waBothParentsBtn: 'ವಾಟ್ಸಾಪ್ (ತಂದೆ-ತಾಯಿ ಇಬ್ಬರಿಗೂ)',
    waFatherBtn: 'ವಾಟ್ಸಾಪ್ (ತಂದೆ)',
    waMotherBtn: 'ವಾಟ್ಸಾಪ್ (ತಾಯಿ)',
    waGuardianBtn: 'ವಾಟ್ಸಾಪ್ (ಪಾಲಕರು)',
    waParentBtn: 'ವಾಟ್ಸಾಪ್ (ಪೋಷಕರು)',
    waNoContactBtn: 'ವಿವರಗಳಲ್ಲಿ ಸಂಪರ್ಕ ಸೇರಿಸಿ →',
    waModalTitle: 'ವಾಟ್ಸಾಪ್ ಹಾಜರಾತಿ ಸಂದೇಶ',
    waModalSubtitle: 'ವಿದ್ಯಾರ್ಥಿ ವಿವರಗಳಿಂದ ಸ್ವಯಂಚಾಲಿತವಾಗಿ ಮ್ಯಾಪ್ ಮಾಡಲಾದ ಸಂಪರ್ಕಗಳು (ಶೂನ್ಯ SMS ವೆಚ್ಚ)',
    waRecipientsLabel: 'ಮ್ಯಾಪ್ ಮಾಡಲಾದ ಸ್ವೀಕೃತದಾರರು (ವಿದ್ಯಾರ್ಥಿ ವಿವರಗಳಿಂದ)',
    waNoContactsMsg: 'ಈ ವಿದ್ಯಾರ್ಥಿಗೆ ವಿದ್ಯಾರ್ಥಿ ವಿವರಗಳಲ್ಲಿ ತಂದೆ-ತಾಯಿ ಅಥವಾ ಪಾಲಕರ ಯಾವುದೇ ಫೋನ್ ಸಂಖ್ಯೆ ದಾಖಲಾಗಿಲ್ಲ.',
    waOpenDetailsBtn: 'ಸಂಪರ್ಕ ಸೇರಿಸಲು ವಿದ್ಯಾರ್ಥಿ ವಿವರ ತೆರೆಯಿರಿ',
    waSendBothParentsBtn: 'ತಂದೆ-ತಾಯಿ ಇಬ್ಬರಿಗೂ ಕಳುಹಿಸಿ ↗',
    waSendToRecipient: (role) => `${role} ಅವರಿಗೆ ಕಳುಹಿಸಿ ↗`,
    waOpenedTag: '✓ ತೆರೆಯಲಾಗಿದೆ',
    waCopyMessageBtn: 'ಸಂದೇಶ ಕಾಪಿ ಮಾಡಿ',
    waCopiedMsg: 'ವಾಟ್ಸಾಪ್ ಸಂದೇಶ ಕಾಪಿ ಆಗಿದೆ!',
    waMessageLabel: 'ಸಂದೇಶದ ಪಠ್ಯ',
    waOptionalGuardianLabel: 'ಐಚ್ಛಿಕ ಪಾಲಕರ ಸಂಪರ್ಕ (ವಿದ್ಯಾರ್ಥಿ ವಿವರಗಳಲ್ಲಿ ದಾಖಲಾಗಿದೆ)',
    waPopupHint: 'ನಿಮ್ಮ ಬ್ರೌಸರ್ ಎರಡನೇ ವಾಟ್ಸಾಪ್ ಟ್ಯಾಬ್ ಅನ್ನು ನಿರ್ಬಂಧಿಸಿದರೆ, ಮೇಲಿನ ಪ್ರತಿಯೊಬ್ಬರ ಬಟನ್ ಅನ್ನು ಪ್ರತ್ಯೇಕವಾಗಿ ಕ್ಲಿಕ್ ಮಾಡಿ.',
    waRoleFather: 'ತಂದೆ',
    waRoleMother: 'ತಾಯಿ',
    waRoleBothParents: 'ತಂದೆ ಮತ್ತು ತಾಯಿ',
    waRoleGuardian: 'ಪಾಲಕರು',
    waRoleParent: 'ಪೋಷಕರು',
    classSectionFieldLabel: 'ತರಗತಿ ಮತ್ತು ವಿಭಾಗ',
    navCerts: 'ಪ್ರಮಾಣಪತ್ರಗಳು (QR)',
    navPtm: 'ಪಿಟಿಎಂ ಸ್ಲಾಟ್',
    tileCerts: 'ಅಧಿಕೃತ ಪ್ರಮಾಣಪತ್ರಗಳು (QR)',
    tilePtm: 'ಪಿಟಿಎಂ ಸ್ಲಾಟ್ ಶೆಡ್ಯೂಲರ್',
    pillCertsCount: (n) => `${n} ವಿತರಣೆ`,
    pillPtmSlots: (n) => `${n} ಸ್ಲಾಟ್`,
    parakhTitle: '೪-ಧ್ವನಿ ಪರಖ್ (PARAKH) ಸಮಗ್ರ ಪ್ರಗತಿ ಪತ್ರ',
    parakhStageLabel: 'NEP ಹಂತ:',
    parakhMicroLogTitle: '೧೦-ಸೆಕೆಂಡ್ ಸೂಕ್ಷ್ಮ ಅವಲೋಕನ ಲಾಗ್ (೨-ಟ್ಯಾಪ್)',
    parakhVoiceTeacher: 'ಶಿಕ್ಷಕರು',
    parakhVoiceStudent: 'ವಿದ್ಯಾರ್ಥಿ ಸ್ವಯಂ',
    parakhVoicePeer: 'ಸಹಪಾಠಿ ಅಭಿಪ್ರಾಯ',
    parakhVoiceParent: 'ಪೋಷಕರ ಅಭಿಪ್ರಾಯ',
    parakhAddLogBtn: '+ ಅವಲೋಕನ ಸೇರಿಸಿ',
    parakhSaveVoicesBtn: '💾 ೪-ಧ್ವನಿ ಉಳಿಸಿ',
    parakhAskParentWa: 'ವಾಟ್ಸಾಪ್‌ನಲ್ಲಿ ಪೋಷಕರ ಅಭಿಪ್ರಾಯ ಕೇಳಿ ↗',
    parakhSelfLabel: 'ವಿದ್ಯಾರ್ಥಿ ಸ್ವ-ಪ್ರತಿಬಿಂಬ ("ನನಗೆ ಇಷ್ಟವಾದದ್ದು / ಸುಧಾರಿಸಬೇಕಾದ್ದು")',
    parakhPeerLabel: 'ಸಹಪಾಠಿ ಅಭಿಪ್ರಾಯ ("ಗುಂಪಿನಲ್ಲಿ ನನ್ನ ಸ್ನೇಹಿತ ಹೇಗೆ ಸಹಾಯ ಮಾಡುತ್ತಾರೆ")',
    parakhParentLabel: 'ಮನೆಯಲ್ಲಿ ಪೋಷಕರ ಅವಲೋಕನ',
    parakhNoLogs: 'ಇನ್ನೂ ಯಾವುದೇ ಸೂಕ್ಷ್ಮ ಲಾಗ್ ದಾಖಲಾಗಿಲ್ಲ. ೧೦ ಸೆಕೆಂಡಿನಲ್ಲಿ ಸೇರಿಸಲು ಮೇಲಿನ ಟ್ಯಾಗ್ ಕ್ಲಿಕ್ ಮಾಡಿ.',
    dropoffBannerTitle: 'ಬೆಂಬಲಿತ ಹಾಜರಾತಿ ಡ್ರಾಪ್-ಆಫ್ ಎಚ್ಚರಿಕೆ',
    dropoffBannerSub: 'ಪೋಷಕರೊಂದಿಗೆ ಸಕಾರಾತ್ಮಕ ಸಂಪರ್ಕ (ಸತತ ≥೩ ಗೈರು ಅಥವಾ <೭೫% ಹಾಜರಾತಿ)',
    dropoffAllGood: '✓ ಎಲ್ಲಾ ವಿದ್ಯಾರ್ಥಿಗಳ ಹಾಜರಾತಿ ಉತ್ತಮವಾಗಿದೆ — ಯಾವುದೇ ಎಚ್ಚರಿಕೆ ಇಲ್ಲ.',
    dropoffCheckInBtn: 'ವಾಟ್ಸಾಪ್ ವಿಚಾರಣೆ ↗',
    dropoffConsentPaused: 'DPDP ವಾಟ್ಸಾಪ್ ಅನುಮತಿ ಬಂದ್',
    attDateLabel: 'ದಿನಾಂಕ:',
    schoolUpiLabel: 'ಶಾಲಾ UPI ID (₹0 MDR):',
    saveUpiBtn: 'UPI ಉಳಿಸಿ',
    upiQrSlipBtn: '📱 UPI QR ಚೀಟಿ',
    upiSlipModalTitle: 'ಶೂನ್ಯ-ಶುಲ್ಕ ಡೈನಾಮಿಕ್ UPI QR ಚೀಟಿ',
    upiSlipSub: 'ನೇರ ಶಾಲಾ UPI ಪಾವತಿ — ೦% ಗೇಟ್‌ವೇ ಶುಲ್ಕ',
    upiScanNote: 'GPay, PhonePe, Paytm ಅಥವಾ BHIM UPI ಮೂಲಕ ಸ್ಕ್ಯಾನ್ ಮಾಡಿ',
    upiSendWaReminder: 'ವಾಟ್ಸಾಪ್‌ನಲ್ಲಿ ಶುಲ್ಕ ಚೀಟಿ ಕಳುಹಿಸಿ ↗',
    upiNoIdWarning: 'ಲೈವ್ UPI QR ಪಡೆಯಲು ಮೇಲೆ ಶಾಲಾ UPI ID ಉಳಿಸಿ.',
    udisePreflightTitle: 'UDISE+ & ರಾಜ್ಯ-ಪೋರ್ಟಲ್ ಪೂರ್ವ-ಪರಿಶೀಲನೆ',
    udiseReadyBadge: (pct, r, t) => `${pct}% ಸಿದ್ಧವಾಗಿದೆ (${r}/${t} ವಿದ್ಯಾರ್ಥಿಗಳು)`,
    udiseAllReady: '✓ ಎಲ್ಲಾ ವಿದ್ಯಾರ್ಥಿಗಳು UDISE+ ಪರಿಶೀಲನೆಯಲ್ಲಿ ಉತ್ತೀರ್ಣ — CSV ಡೌನ್‌ಲೋಡ್‌ಗೆ ಸಿದ್ಧ.',
    udiseFixNowBtn: 'ವಿದ್ಯಾರ್ಥಿ ವಿವರದಲ್ಲಿ ಸರಿಪಡಿಸಿ →',
    certsHeading: (g) => `ತರಗತಿ ${g} ಅಧಿಕೃತ ಪ್ರಮಾಣಪತ್ರಗಳು (QR ಪರಿಶೀಲಿತ)`,
    certsSub: 'ವಿದ್ಯಾರ್ಥಿ ವಿವರಗಳಿಂದ ಸ್ವಯಂ-ಭರ್ತಿ ಮತ್ತು QR ಪರಿಶೀಲನೆ ಸಂಖ್ಯೆ',
    certTypeTC: 'ವರ್ಗಾವಣೆ ಪ್ರಮಾಣಪತ್ರ (TC)',
    certTypeBonafide: 'ಬೋನಫೈಡ್ ಪ್ರಮಾಣಪತ್ರ',
    certTypeStudy: 'ವ್ಯಾಸಂಗ ಪ್ರಮಾಣಪತ್ರ',
    certTypeFee: 'ಶುಲ್ಕ ಪಾವತಿ ದೃಢೀಕರಣ ಪತ್ರ',
    certPurposePlaceholder: 'ಉದ್ದೇಶ (ಉದಾ: ವಿದ್ಯಾರ್ಥಿವೇತನ, ಬಸ್ ಪಾಸ್, ಬ್ಯಾಂಕ್)',
    certConductPlaceholder: 'ನಡತೆ (ಉದಾ: ಉತ್ತಮ)',
    certIssueBtn: 'ಪ್ರಮಾಣಪತ್ರ ವಿತರಿಸಿ',
    certVerifyPlaceholder: 'ಸೀರಿಯಲ್ ಸಂಖ್ಯೆ ಪರಿಶೀಲಿಸಿ (ಉದಾ: SL-BF-2026-0001-1)',
    certVerifyBtn: 'QR / ಸೀರಿಯಲ್ ಪರಿಶೀಲಿಸಿ',
    certIssuedRegistry: 'ವಿತರಿಸಿದ ಪ್ರಮಾಣಪತ್ರಗಳ ಪಟ್ಟಿ',
    certPrintBtn: '🖨️ ಪ್ರಮಾಣಪತ್ರ ಪ್ರಿಂಟ್ ಮಾಡಿ',
    ptmHeading: (g) => `ತರಗತಿ ${g} ೧-ಟ್ಯಾಪ್ ಪಿಟಿಎಂ ಸ್ಲಾಟ್ ಶೆಡ್ಯೂಲರ್`,
    ptmSub: '೧೦ ನಿಮಿಷಗಳ ಸ್ಲಾಟ್ ರಚಿಸಿ ಮತ್ತು ವಾಟ್ಸಾಪ್ ಮೂಲಕ ಪೋಷಕರಿಗೆ ಸಮಯ ಕಳುಹಿಸಿ',
    ptmDateLabel: 'ಪಿಟಿಎಂ ದಿನಾಂಕ',
    ptmStartLabel: 'ಆರಂಭದ ಸಮಯ',
    ptmDurationLabel: 'ಅವಧಿ (ನಿಮಿಷ)',
    ptmRoomLabel: 'ಕೊಠಡಿ / ಸ್ಥಳ',
    ptmGenerateBtn: '⚡ ತರಗತಿ ಸ್ಲಾಟ್ ರಚಿಸಿ',
    ptmSendInviteBtn: 'ವಾಟ್ಸಾಪ್ ಸ್ಲಾಟ್ ↗',
    ptmNoSlots: 'ಇನ್ನೂ ಪಿಟಿಎಂ ಸ್ಲಾಟ್ ರಚಿಸಿಲ್ಲ. ದಿನಾಂಕ ಆರಿಸಿ ಸ್ಲಾಟ್ ರಚಿಸಿ.',
    dpdpVaultTitle: 'DPDP ಕಾಯ್ದೆ ೨೦೨೩ ಪೋಷಕರ ಸಮ್ಮತಿ ಮತ್ತು ಅಳಿಸುವಿಕೆ ವಾಲ್ಟ್',
    dpdpConsentAcademic: 'ಶೈಕ್ಷಣಿಕ ಮತ್ತು ಮೌಲ್ಯಮಾಪನ ದಾಖಲೆಗಳ ಸಮ್ಮತಿ',
    dpdpConsentWa: 'ವಾಟ್ಸಾಪ್ ಹಾಜರಾತಿ / ಪಿಟಿಎಂ / ಶುಲ್ಕ ಸಂದೇಶ ಸಮ್ಮತಿ',
    dpdpConsentPhotos: 'ಶಾಲಾ ಕಾರ್ಯಕ್ರಮದ ಫೋಟೋಗಳ ಸಮ್ಮತಿ',
    dpdpGuardianSignLabel: 'ಸಮ್ಮತಿ ನೀಡಿದ ಪೋಷಕರ ಹೆಸರು',
    dpdpSaveConsentBtn: 'DPDP ಸಮ್ಮತಿ ಉಳಿಸಿ',
    dpdpEraseBtn: 'ವೈಯಕ್ತಿಕ ಡೇಟಾ ಅಳಿಸಿ (DPDP Erasure)',
    dpdpAuditBtn: '🛡️ DPDP ಆಡಿಟ್ ಲಾಗ್ ನೋಡಿ',
    dpdpErasedBanner: 'DPDP ಅಳಿಸುವಿಕೆ ಹಕ್ಕಿನಡಿ ವೈಯಕ್ತಿಕ ಸಂಪರ್ಕ ಮಾಹಿತಿಯನ್ನು ಅಳಿಸಲಾಗಿದೆ.',
    dpdpConfirmErase: (name) => `DPDP ಡೇಟಾ ಅಳಿಸುವಿಕೆ: ${name} ಅವರ ವೈಯಕ್ತಿಕ ಸಂಪರ್ಕ ವಿವರಗಳನ್ನು ಶಾಶ್ವತವಾಗಿ ಅಳಿಸಬೇಕೆ?`,
    dpdpAuditModalTitle: 'DPDP ಕಾಯ್ದೆ ೨೦೨೩ ಅನುಸರಣಾ ಆಡಿಟ್ ದಾಖಲೆ',
    teacherView: 'ಶಿಕ್ಷಕರ ನೋಟ',
    teacherPortalTitle: 'ಶಿಕ್ಷಾಲೈಟ್ ಶಿಕ್ಷಕರ ಪೋರ್ಟಲ್',
    permissionsBtn: '🔐 ಅನುಮತಿಗಳು',
    permissionsModalTitle: 'ಪಾತ್ರ ಪ್ರವೇಶ ಮತ್ತು ಅನುಮತಿ ನಿರ್ವಾಹಕ',
    permissionsModalSub: (school) => `${school} ನಲ್ಲಿ ಶಿಕ್ಷಕರ ನೋಟ ಮತ್ತು ವಿದ್ಯಾರ್ಥಿ ನೋಟದ ಪ್ರವೇಶ ಹಾಗೂ ತಿದ್ದುಪಡಿ ಅನುಮತಿಗಳನ್ನು ನಿಯಂತ್ರಿಸಿ`,
    permTabTeacher: '👩‍🏫 ಶಿಕ್ಷಕರ ನೋಟ',
    permTabStudent: '🎓 ವಿದ್ಯಾರ್ಥಿ ನೋಟ',
    permSectionsHeading: '೧. ವಿಭಾಗ ಪ್ರವೇಶ ಅನುಮತಿಗಳು',
    permFieldsHeading: '೨. ವಿದ್ಯಾರ್ಥಿ ವಿವರ ಕ್ಷೇತ್ರ ಗೋಚರತೆ',
    permFeaturesHeading: '೩. ವೈಶಿಷ್ಟ್ಯ ಮತ್ತು ಗೌಪ್ಯತೆ ನಿಯಂತ್ರಣಗಳು',
    permNone: 'ಪ್ರವೇಶವಿಲ್ಲ',
    permView: 'ನೋಡಲು ಮಾತ್ರ',
    permEdit: 'ನೋಡಿ & ತಿದ್ದುಪಡಿ',
    permPresetDefaults: 'ಡೀಫಾಲ್ಟ್ ರೀಸೆಟ್',
    permPresetViewAll: 'ಎಲ್ಲಾ ನೋಡಲು ಮಾತ್ರ',
    permPresetEditAll: 'ಪೂರ್ಣ ತಿದ್ದುಪಡಿ',
    permPresetLockAll: 'ಎಲ್ಲಾ ಲಾಕ್ ಮಾಡಿ',
    permSaveBtn: '💾 ಅನುಮತಿ ಉಳಿಸಿ',
    permSavedToast: 'ಅನುಮತಿಗಳನ್ನು ಉಳಿಸಲಾಗಿದೆ!',
    permFieldBasicBirth: 'ಪ್ರವೇಶ ದಿನಾಂಕ ಮತ್ತು ಜನ್ಮ ದಿನಾಂಕ (DOB)',
    permFieldAddress: 'ವಾಸದ ವಿಳಾಸ',
    permFieldParents: 'ಪೋಷಕರ ಹೆಸರು ಮತ್ತು ಉದ್ಯೋಗ',
    permFieldContacts: 'ಫೋನ್ ಸಂಖ್ಯೆಗಳು / ಸಂಪರ್ಕ ವಿವರ',
    permFieldGuardian: 'ಐಚ್ಛಿಕ ಪಾಲಕರ ವಿವರಗಳು',
    permFieldCommute: 'ಪ್ರಯಾಣದ ವಿಧಾನ ಮತ್ತು ಮಾರ್ಗ',
    permFieldDpdp: 'DPDP ಸಮ್ಮತಿ ಮತ್ತು ಅಳಿಸುವಿಕೆ ವಾಲ್ಟ್',
    permFeatRawMarks: 'ಅಂಕಗಳು ಮತ್ತು % ತೋರಿಸಿ (ಗ್ರೇಡ್ ಮಾತ್ರ ಬೇಕಾದರೆ ಆಫ್ ಮಾಡಿ)',
    permFeatManageClasses: 'ತರಗತಿ ಮತ್ತು ವಿಭಾಗಗಳನ್ನು ನಿರ್ವಹಿಸಿ',
    permFeatManageTests: 'ಪರೀಕ್ಷೆ ಮತ್ತು ವಿಷಯಗಳನ್ನು ನಿರ್ವಹಿಸಿ',
    permFeatExportUdise: 'UDISE+ ಪರಿಶೀಲನೆ ಮತ್ತು CSV ರಫ್ತು',
    permFeatWhatsapp: 'ವಾಟ್ಸಾಪ್ ಸಂದೇಶ ಮತ್ತು ಆಹ್ವಾನ ಕಳುಹಿಸಿ',
    permFeatDeleteStu: 'ವಿದ್ಯಾರ್ಥಿ ದಾಖಲೆಗಳನ್ನು ಅಳಿಸಿ',
    readOnlyModePill: '🔒 ನೋಡಲು ಮಾತ್ರ ಮೋಡ್',
    accessRestrictedTitle: 'ವಿಭಾಗದ ಪ್ರವೇಶ ನಿರ್ಬಂಧಿಸಲಾಗಿದೆ',
    accessRestrictedDesc: 'ಶಾಲಾ ಆಡಳಿತ ಮಂಡಳಿಯು ಈ ನೋಟಕ್ಕೆ ಈ ವಿಭಾಗದ ಪ್ರವೇಶವನ್ನು ನಿಷ್ಕ್ರಿಯಗೊಳಿಸಿದೆ.',
    contactsHiddenNote: 'ಆಡಳಿತ ಅನುಮತಿಯಿಂದ ಮರೆಮಾಡಲಾಗಿದೆ',
    noVisibleDetailsNote: 'ಈ ನೋಟಕ್ಕಾಗಿ ಆಡಳಿತದಿಂದ ಯಾವುದೇ ವಿದ್ಯಾರ್ಥಿ ವಿವರ ಕ್ಷೇತ್ರವನ್ನು ಸಕ್ರಿಯಗೊಳಿಸಲಾಗಿಲ್ಲ.',
    navTeachers: 'ಶಿಕ್ಷಕರು & ವಿಮರ್ಶೆ',
    tileTeachers: 'ಶಿಕ್ಷಕರ ಹಾಜರಾತಿ & ವಿಮರ್ಶೆಗಳು',
    pillTeachersPresent: (p, t) => `${p}/${t} ಶಿಕ್ಷಕರು ಹಾಜರು`,
    navExamFeedback: 'ಪರೀಕ್ಷಾ ಪ್ರತಿಕ್ರಿಯೆ',
    tileExamFeedback: 'ಪರೀಕ್ಷೆಯ ನಂತರದ ಶಿಕ್ಷಕರ ಪ್ರತಿಕ್ರಿಯೆ',
    pillConfidentialMgmt: 'ಆಡಳಿತಕ್ಕೆ ಮಾತ್ರ 🔒',
    teachersHeading: 'ಶಿಕ್ಷಕರ ಹಾಜರಾತಿ ಮತ್ತು ಗೌಪ್ಯ ವಿಮರ್ಶೆಗಳು',
    teachersSub: 'ದೈನಂದಿನ ಶಿಕ್ಷಕರ ಹಾಜರಾತಿ ದಾಖಲಿಸಿ ಮತ್ತು ವಿದ್ಯಾರ್ಥಿಗಳ ಪರೀಕ್ಷಾ ಪ್ರತಿಕ್ರಿಯೆಗಳನ್ನು ನೋಡಿ (ಆಡಳಿತಕ್ಕೆ ಮಾತ್ರ)',
    subTabTeacherAtt: '📋 ಶಿಕ್ಷಕರ ಹಾಜರಾತಿ',
    subTabTeacherRev: '⭐ ಶಿಕ್ಷಕರ ವಿಮರ್ಶೆಗಳು (ಆಡಳಿತ ಮಾತ್ರ)',
    teacherEmpPlaceholder: 'ಕೋಡ್ (T-05)',
    teacherNamePlaceholder: 'ಶಿಕ್ಷಕರ ಪೂರ್ಣ ಹೆಸರು',
    teacherSubPlaceholder: 'ವಿಷಯ (ಉದಾ: ಗಣಿತ)',
    teacherClassesPlaceholder: 'ತರಗತಿಗಳು (ಉದಾ: 5-A, 6-A)',
    teacherPhonePlaceholder: 'ಫೋನ್ (ಐಚ್ಛಿಕ)',
    addTeacherBtn: '+ ಶಿಕ್ಷಕರನ್ನು ಸೇರಿಸಿ',
    statusLeave: 'ರಜೆ',
    teacherNotePlaceholder: 'ಟಿಪ್ಪಣಿ (ಉದಾ: ವೈದ್ಯಕೀಯ ರಜೆ)...',
    colTeacher: 'ಶಿಕ್ಷಕರು ಮತ್ತು ವಿಷಯ',
    colNote: 'ದೈನಂದಿನ ಟಿಪ್ಪಣಿ',
    reviewsConfidentialBanner: '🔒 ಸಂಪೂರ್ಣ ಗೌಪ್ಯ: ಪರೀಕ್ಷೆಯ ನಂತರದ ಶಿಕ್ಷಕರ ವಿಮರ್ಶೆಗಳು ಶಾಲಾ ಆಡಳಿತ ಮಂಡಳಿಗೆ ಮಾತ್ರ ಗೋಚರಿಸುತ್ತವೆ (ಶಿಕ್ಷಕರು ಮತ್ತು ವಿದ್ಯಾರ್ಥಿಗಳಿಗೆ ಕಾಣುವುದಿಲ್ಲ).',
    filterAllTeachers: 'ಎಲ್ಲಾ ಶಿಕ್ಷಕರು',
    filterAllExams: 'ಎಲ್ಲಾ ಪರೀಕ್ಷೆಗಳು',
    noReviewsYet: 'ಇನ್ನೂ ಯಾವುದೇ ಶಿಕ್ಷಕರ ವಿಮರ್ಶೆಗಳು ಬಂದಿಲ್ಲ.',
    reviewCountLabel: (n) => `${n} ವಿಮರ್ಶೆಗಳು`,
    anonymousStudent: 'ಅನಾಮಧೇಯ ವಿದ್ಯಾರ್ಥಿ',
    studentFeedbackTitle: 'ಪರೀಕ್ಷೆಯ ನಂತರದ ಶಿಕ್ಷಕರ ವಿಮರ್ಶೆ ಮತ್ತು ಪ್ರತಿಕ್ರಿಯೆ',
    studentFeedbackSub: 'ಪರೀಕ್ಷೆಯ ನಂತರ ನಿಮ್ಮ ಶಿಕ್ಷಕರ ಬಗ್ಗೆ ಗೌಪ್ಯ ಪ್ರತಿಕ್ರಿಯೆ ನೀಡಿ — ಇದು ಶಾಲಾ ಆಡಳಿತ ಮಂಡಳಿಗೆ ಮಾತ್ರ ಕಾಣಿಸುತ್ತದೆ.',
    selectExamLabel: 'ಪರೀಕ್ಷೆ ಆಯ್ಕೆಮಾಡಿ',
    selectTeacherLabel: 'ಶಿಕ್ಷಕರನ್ನು ಆಯ್ಕೆಮಾಡಿ',
    ratingLabel: 'ಸ್ಟಾರ್ ರೇಟಿಂಗ್ (೧–೫)',
    feedbackInputLabel: 'ನಿಮ್ಮ ಪ್ರತಿಕ್ರಿಯೆ / ಸಲಹೆಗಳು',
    feedbackPlaceholder: 'ತರಗತಿಯಲ್ಲಿ ನಿಮಗೆ ಏನು ಇಷ್ಟವಾಯಿತು? ಇನ್ನಷ್ಟು ಚೆನ್ನಾಗಿ ಕಲಿಯಲು ನಿಮ್ಮ ಸಲಹೆ ಬರೆಯಿರಿ...',
    submitAnonLabel: 'ಅನಾಮಧೇಯವಾಗಿ ಸಲ್ಲಿಸಿ (ನನ್ನ ಹೆಸರು ಮರೆಮಾಡಿ)',
    submitFeedbackBtn: '🔒 ಗೌಪ್ಯ ಪ್ರತಿಕ್ರಿಯೆ ಸಲ್ಲಿಸಿ',
    feedbackSubmittedToast: 'ಧನ್ಯವಾದಗಳು! ನಿಮ್ಮ ಗೌಪ್ಯ ಪ್ರತಿಕ್ರಿಯೆಯನ್ನು ಶಾಲಾ ಆಡಳಿತ ಮಂಡಳಿಗೆ ಕಳುಹಿಸಲಾಗಿದೆ.',
    feedbackAlreadyTag: '✓ ಸಲ್ಲಿಸಲಾಗಿದೆ',
    errSelectTeacher: 'ದಯವಿಟ್ಟು ಶಿಕ್ಷಕರು ಮತ್ತು ಸ್ಟಾರ್ ರೇಟಿಂಗ್ (೧–೫) ಆಯ್ಕೆಮಾಡಿ.',
    statusPartialAmt: (paid, bal) => `ಭಾಗಶಃ ₹${paid} (ಬಾಕಿ ₹${bal})`,
    collectBalanceBtn: '+ ಬಾಕಿ ಸಂಗ್ರಹಿಸಿ',
    setBalancePayBtn: '+ ಪಾವತಿ / ಬಾಕಿ ನಮೂದಿಸಿ',
    selectedFeeTotalLabel: 'ಆಯ್ಕೆಮಾಡಿದ ಶುಲ್ಕ ಒಟ್ಟು',
    alreadyPaidLabel: 'ಈಗಾಗಲೇ ಪಾವತಿಸಿದ ಮೊತ್ತ',
    currentBalanceLabel: 'ಉಳಿದ ಬಾಕಿ ಮೊತ್ತ',
    payingNowLabel: 'ಈಗ ಪಾವತಿಸುತ್ತಿರುವ ಮೊತ್ತ (₹) — ಕೇವಲ ಆಯ್ಕೆಮಾಡಿದ ಬಾಕಿ ಉಳಿಸಲು 0 ನಮೂದಿಸಿ',
    newBalanceAfterLabel: 'ಉಳಿಸಿದ ನಂತರದ ಬಾಕಿ',
    registerBalanceOnlyBtn: '💾 ಆಯ್ಕೆಮಾಡಿದ ಬಾಕಿ ಉಳಿಸಿ',
    balanceDueLabel: 'ಉಳಿದ ಬಾಕಿ',
    totalFeeLabel: 'ಒಟ್ಟು ಆಯ್ಕೆಮಾಡಿದ ಶುಲ್ಕ',
    paymentHistoryLabel: 'ಪಾವತಿ ಇತಿಹಾಸ',
    navCalendar: 'ಕ್ಯಾಲೆಂಡರ್ & WA ಗುಂಪು',
    tileCalendar: 'ಕ್ಯಾಲೆಂಡರ್ ಮತ್ತು ವಾಟ್ಸಾಪ್ ಗುಂಪು',
    pillCalendarEvents: (n) => `${n} ಕಾರ್ಯಕ್ರಮಗಳು`,
    calHeading: (g) => `ಶೈಕ್ಷಣಿಕ ಕ್ಯಾಲೆಂಡರ್ ಮತ್ತು ವಾಟ್ಸಾಪ್ ಗುಂಪು — ತರಗತಿ ${g}`,
    calSubMgmt: 'ಪರೀಕ್ಷೆಗಳು, ಕಾರ್ಯಕ್ರಮಗಳು ಮತ್ತು ರಜೆಗಳನ್ನು ನಮೂದಿಸಿ — ವಾಟ್ಸಾಪ್ ಗುಂಪಿಗೆ ಜ್ಞಾಪನೆ ಕಳುಹಿಸಿ',
    calSubReadOnly: 'ಮುಂಬರುವ ಪರೀಕ್ಷೆಗಳು, ರಜೆಗಳು ಮತ್ತು ಕಾರ್ಯಕ್ರಮಗಳ ಓದಲು-ಮಾತ್ರ ಕ್ಯಾಲೆಂಡರ್ (ಆಡಳಿತದಿಂದ ನಿರ್ವಹಿಸಲ್ಪಡುತ್ತದೆ)',
    calReadOnlyPill: '🔒 ಓದಲು ಮಾತ್ರ ಕ್ಯಾಲೆಂಡರ್',
    calAddEventTitle: 'ಕ್ಯಾಲೆಂಡರ್‌ಗೆ ಕಾರ್ಯಕ್ರಮ / ಪರೀಕ್ಷೆ ಸೇರಿಸಿ',
    calEditEventTitle: 'ಕಾರ್ಯಕ್ರಮ ತಿದ್ದುಪಡಿ',
    calTypeExam: 'ಪರೀಕ್ಷೆ / ಟೆಸ್ಟ್',
    calTypeEvent: 'ಶಾಲಾ ಕಾರ್ಯಕ್ರಮ',
    calTypeHoliday: 'ರಜೆ',
    calTypePtm: 'ಪಿಟಿಎಂ ಸಭೆ',
    calTypeAssignment: 'ಮನೆಕೆಲಸ ಕೊನೆಯ ದಿನಾಂಕ',
    calTypeSports: 'ಕ್ರೀಡೆ / ಚಟುವಟಿಕೆ',
    calTypeOther: 'ಇತರೆ',
    calScopeClass: (g) => `ಕೇವಲ ತರಗತಿ ${g}`,
    calScopeAll: 'ಎಲ್ಲಾ ತರಗತಿಗಳು (ಶಾಲೆ ಪೂರ್ತಿ)',
    calTitlePlaceholder: 'ಕಾರ್ಯಕ್ರಮ ಅಥವಾ ಪರೀಕ್ಷೆಯ ಶೀರ್ಷಿಕೆ',
    calVenuePlaceholder: 'ಸ್ಥಳ / ಕೊಠಡಿ (ಐಚ್ಛಿಕ)',
    calDescPlaceholder: 'ವಿದ್ಯಾರ್ಥಿಗಳು ಮತ್ತು ಪೋಷಕರಿಗೆ ಪಠ್ಯಕ್ರಮ ಅಥವಾ ವಿವರಗಳು...',
    calRemindDaysLabel: 'ಜ್ಞಾಪನೆ (ದಿನಗಳ ಮೊದಲು)',
    calSendNowCheck: 'ಉಳಿಸಿದ ತಕ್ಷಣ ವಾಟ್ಸಾಪ್ ಗುಂಪಿಗೆ ಜ್ಞಾಪನೆ ಕಳುಹಿಸಿ',
    calSaveEventBtn: '+ ಕ್ಯಾಲೆಂಡರ್‌ಗೆ ಸೇರಿಸಿ',
    calUpdateEventBtn: '💾 ಕಾರ್ಯಕ್ರಮ ಉಳಿಸಿ',
    calNoEvents: 'ಈ ಫಿಲ್ಟರ್‌ನಲ್ಲಿ ಇನ್ನೂ ಯಾವುದೇ ಕಾರ್ಯಕ್ರಮ ಅಥವಾ ಪರೀಕ್ಷೆ ಇಲ್ಲ.',
    calSendWaReminderBtn: '📲 WA ಗುಂಪಿಗೆ ಜ್ಞಾಪನೆ ಕಳುಹಿಸಿ',
    calRemindedTag: (dt) => `✓ ಕಳುಹಿಸಲಾಗಿದೆ ${dt}`,
    calDueBannerTitle: (n) => `🔔 ವಾಟ್ಸಾಪ್ ಗುಂಪಿಗೆ ${n} ಮುಂಬರುವ ಜ್ಞಾಪನೆಗಳು ಬಾಕಿ ಇವೆ`,
    calRunAllDueBtn: '⚡ ಎಲ್ಲಾ ಜ್ಞಾಪನೆ ಕಳುಹಿಸಿ',
    waGroupCardTitle: 'ಆಟೋ-ಸಿಂಕ್ ತರಗತಿ ವಾಟ್ಸಾಪ್ ಗುಂಪು',
    waGroupCardSub: 'ಶಿಕ್ಷಕರು ಮತ್ತು ವಿದ್ಯಾರ್ಥಿಗಳನ್ನು ಸೇರಿಸಿದಾಗ ಸ್ವಯಂ ಅಪ್‌ಡೇಟ್ ಆಗುತ್ತದೆ',
    waGroupStats: (t, s, r) => `${t} ಶಿಕ್ಷಕರು • ${s} ವಿದ್ಯಾರ್ಥಿಗಳು • ${r} ವಾಟ್ಸಾಪ್ ಸಂಪರ್ಕಗಳು`,
    waGroupNamePlaceholder: 'ವಾಟ್ಸಾಪ್ ಗುಂಪಿನ ಹೆಸರು',
    waGroupLinkPlaceholder: 'ವಾಟ್ಸಾಪ್ ಗುಂಪಿನ ಆಹ್ವಾನ ಲಿಂಕ್ (https://chat.whatsapp.com/...)',
    waGroupWebhookPlaceholder: 'ಐಚ್ಛಿಕ ಆಟೋ-ಡಿಶ್ಪ್ಯಾಚ್ ವೆಬ್‌ಹುಕ್ URL',
    waGroupSaveBtn: '💾 ಗುಂಪು ಉಳಿಸಿ',
    waGroupSyncBtn: '🔄 ಸದಸ್ಯರನ್ನು ಸಿಂಕ್ ಮಾಡಿ',
    waGroupVcfBtn: '⬇ .VCF ಸಂಪರ್ಕ ಡೌನ್‌ಲೋಡ್',
    waGroupJoinBtn: '💬 ವಾಟ್ಸಾಪ್ ಗುಂಪು ತೆರೆಯಿರಿ ↗',
    waGroupShowMembers: 'ಸದಸ್ಯರನ್ನು ನೋಡಿ',
    waGroupHideMembers: 'ಸದಸ್ಯರನ್ನು ಮರೆಮಾಡಿ',
    waGroupSavedToast: 'ವಾಟ್ಸಾಪ್ ಗುಂಪು ಉಳಿಸಲಾಗಿದೆ ಮತ್ತು ಸಿಂಕ್ ಆಗಿದೆ!',
    waReminderModalTitle: 'ವಾಟ್ಸಾಪ್ ಗುಂಪಿನ ಜ್ಞಾಪನೆ ಸಿದ್ಧ / ಕಳುಹಿಸಲಾಗಿದೆ',
    waReminderOpenGroupBtn: 'ತರಗತಿ ವಾಟ್ಸಾಪ್ ಗುಂಪು ತೆರೆಯಿರಿ ↗',
    waReminderShareBtn: 'ವಾಟ್ಸಾಪ್ ಮೂಲಕ ಹಂಚಿಕೊಳ್ಳಿ ↗',
    waReminderMembersTitle: 'ಸದಸ್ಯರಿಗೆ ನೇರ ಕಳುಹಿಸುವ ಲಿಂಕ್‌ಗಳು (ವಿದ್ಯಾರ್ಥಿಗಳು/ಪೋಷಕರು & ಶಿಕ್ಷಕರು)',
    calDispatchLogTitle: 'ಇತ್ತೀಚಿನ ವಾಟ್ಸಾಪ್ ಜ್ಞಾಪನೆ ದಾಖಲೆಗಳು',
    tileAttendance: 'ವಿದ್ಯಾರ್ಥಿ ಹಾಜರಾತಿ',
    tileReportsMgmt: 'ವಿದ್ಯಾರ್ಥಿ ವರದಿಗಳು',
    tileReportsStu: 'ನನ್ನ ಗ್ರೇಡ್ ವರದಿಗಳು',
    tileDiary: 'ಮನೆಕೆಲಸ ಮತ್ತು ತರಗತಿ ಡೈರಿ',
    tileNotices: 'ಸೂಚನಾ ಫಲಕ',
    tileAnalytics: 'ಗ್ರಾಫಿಕಲ್ ವಿಶ್ಲೇಷಣೆ',
    tileHpc: 'ಪ್ರಗತಿ ಪತ್ರ ಮತ್ತು ಯುಡೈಸ್+',
    pillPresent: (p, t) => `${p}/${t} ಹಾಜರು`,
    pillReports: 'ವರದಿಗಳು',
    pillActive: (n) => `${n} ಸಕ್ರಿಯ`,
    pillNotices: (n) => `${n} ಸೂಚನೆಗಳು`,
    pillLiveCharts: 'ಲೈವ್ ಚಾರ್ಟ್‌ಗಳು',
    pillNepPdf: 'ಎನ್‌ಇಪಿ ೨೦೨೦ ಪಿಡಿಎಫ್',
    attendanceHeading: (g) => `ತರಗತಿ ${g} ದೈನಂದಿನ ಹಾಜರಾತಿ`,
    presentSummary: (p, t, dt) => `ಹಾಜರು: ${p} / ${t} • ${dt}`,
    markAllPresent: '✓ ಎಲ್ಲರೂ ಹಾಜರು',
    rollPlaceholder: 'ರೋಲ್ (೦೭)',
    studentNamePlaceholder: (g) => `ವಿದ್ಯಾರ್ಥಿಯ ಪೂರ್ಣ ಹೆಸರು (ತರಗತಿ ${g})`,
    parentPhonePlaceholder: 'ಪೋಷಕರ ಫೋನ್',
    addStudentBtn: '+ ವಿದ್ಯಾರ್ಥಿ ಸೇರಿಸಿ',
    loadingClass: (g) => `ತರಗತಿ ${g} ಲೋಡ್ ಆಗುತ್ತಿದೆ...`,
    noStudentsInClass: (g) => `ತರಗತಿ ${g} ರಲ್ಲಿ ಇನ್ನೂ ಯಾವುದೇ ವಿದ್ಯಾರ್ಥಿಗಳಿಲ್ಲ.`,
    noStudentsAddFirst: (g) => `ತರಗತಿ ${g} ರಲ್ಲಿ ಇನ್ನೂ ಯಾವುದೇ ವಿದ್ಯಾರ್ಥಿಗಳಿಲ್ಲ. ಮೊದಲು ಹಾಜರಾತಿ ವಿಭಾಗದಲ್ಲಿ ವಿದ್ಯಾರ್ಥಿಗಳನ್ನು ಸೇರಿಸಿ.`,
    colRoll: 'ರೋಲ್',
    colStudent: 'ವಿದ್ಯಾರ್ಥಿ',
    colAttendance: 'ಹಾಜರಾತಿ',
    colAlert: 'ಸಂದೇಶ',
    colActions: 'ಕ್ರಿಯೆಗಳು',
    statusPresent: 'ಹಾಜರು',
    statusHalf: 'ಅರ್ಧ ದಿನದ',
    statusAbsent: 'ಗೈರು',
    whatsappBtn: 'ವಾಟ್ಸಾಪ್',
    onTime: 'ಸಮಯಕ್ಕೆ ಸರಿಯಾಗಿ',
    reportsHeading: (g) => `ತರಗತಿ ${g} ವಿದ್ಯಾರ್ಥಿ ವರದಿ ಮತ್ತು ಅಂಕಗಳು`,
    gradingScaleLegend: 'ಗ್ರೇಡ್ ಮಾನದಂಡ: ≥೯೦ ಎ+ • ≥೮೦ ಎ • ≥೭೦ ಬಿ+ • ≥೬೦ ಬಿ • ≥೫೦ ಸಿ+ • ≥೪೦ ಸಿ • ≤೩೯ ಎಫ್',
    manageTests: '📝 ಪರೀಕ್ಷೆಗಳನ್ನು ನಿರ್ವಹಿಸಿ',
    manageSubjects: '📚 ವಿಷಯಗಳನ್ನು ನಿರ್ವಹಿಸಿ',
    studentPrivacyPill: '🔒 ವಿದ್ಯಾರ್ಥಿ ಗೌಪ್ಯತೆ ಮೋಡ್: ಗ್ರೇಡ್ ಮತ್ತು ಟಿಪ್ಪಣಿಗಳು ಮಾತ್ರ ಗೋಚರಿಸುತ್ತವೆ',
    activeTestLabel: 'ಸಕ್ರಿಯ ಪರೀಕ್ಷೆ:',
    noTestsYet: 'ಇನ್ನೂ ಯಾವುದೇ ಪರೀಕ್ಷೆ ಇಲ್ಲ',
    subjectsConfigured: (n) => `${n} ವಿಷಯಗಳನ್ನು ನಿಗದಿಪಡಿಸಲಾಗಿದೆ`,
    colStudentUpper: 'ವಿದ್ಯಾರ್ಥಿ',
    colGradeUpper: 'ಗ್ರೇಡ್',
    colMarksGradeUpper: 'ಅಂಕಗಳು & ಗ್ರೇಡ್',
    studentSelectLabel: 'ವಿದ್ಯಾರ್ಥಿ:',
    rollHash: (r) => `ರೋಲ್ #${r}`,
    overallGradeTitle: (test) => `ಒಟ್ಟಾರೆ ಗ್ರೇಡ್ (${test})`,
    testWord: 'ಪರೀಕ್ಷೆ',
    marksConfidentialNote: 'ವೈಯಕ್ತಿಕ ಅಂಕಗಳನ್ನು ಶಾಲಾ ಆಡಳಿತ ಮಂಡಳಿಯು ಗೌಪ್ಯವಾಗಿ ಇರಿಸುತ್ತದೆ.',
    colSubject: 'ವಿಷಯ',
    colObtained: 'ಪಡೆದ ಅಂಕ',
    colTotal: 'ಒಟ್ಟು ಅಂಕ',
    colPercent: '%',
    colGrade: 'ಗ್ರೇಡ್',
    overallMarksLabel: 'ಒಟ್ಟು ಅಂಕಗಳು',
    overallPercentLabel: 'ಒಟ್ಟಾರೆ ಶೇಕಡಾವಾರು',
    studentGradeLabel: 'ವಿದ್ಯಾರ್ಥಿ ಗ್ರೇಡ್',
    individualRemarksLabel: 'ವೈಯಕ್ತಿಕ ವಿದ್ಯಾರ್ಥಿ ಟಿಪ್ಪಣಿಗಳು',
    remarksPlaceholder: (name) => `${name} ಅವರಿಗಾಗಿ ಟಿಪ್ಪಣಿ ಬರೆಯಿರಿ...`,
    teacherRemarksTitle: 'ಶಿಕ್ಷಕರ ಟಿಪ್ಪಣಿ',
    teacherQualRemarksTitle: 'ಶಿಕ್ಷಕರ ಗುಣಾತ್ಮಕ ಟಿಪ್ಪಣಿ',
    noRemarksYet: 'ಇನ್ನೂ ಯಾವುದೇ ಟಿಪ್ಪಣಿ ದಾಖಲಾಗಿಲ್ಲ.',
    clearMarksBtn: 'ಅಂಕ ಅಳಿಸಿ',
    saveMarksRemarksBtn: '💾 ಅಂಕ ಮತ್ತು ಟಿಪ್ಪಣಿ ಉಳಿಸಿ',
    diaryHeading: (g) => `ತರಗತಿ ${g} ಮನೆಕೆಲಸ ಮತ್ತು ತರಗತಿ ಡೈರಿ`,
    diarySubheading: 'ಶಾಲೆ ಮತ್ತು ತರಗತಿವಾರು ನೇರವಾಗಿ ಡೇಟಾಬೇಸ್‌ನಲ್ಲಿ ಉಳಿಸಲಾಗುತ್ತದೆ',
    typeAssignment: 'ಮನೆಕೆಲಸ',
    typeDiary: 'ತರಗತಿ ಡೈರಿ',
    diaryTitlePlaceholder: 'ಶೀರ್ಷಿಕೆ (ಉದಾ: ಅಭ್ಯಾಸ ೪.೨ ಭಿನ್ನರಾಶಿಗಳು)',
    diaryDetailsPlaceholder: 'ಮನೆಕೆಲಸದ ಸೂಚನೆಗಳು ಅಥವಾ ದೈನಂದಿನ ತರಗತಿ ಟಿಪ್ಪಣಿಗಳು...',
    postEntryBtn: '+ ದಾಖಲೆ ಸೇರಿಸಿ',
    noDiaryYet: (g) => `ತರಗತಿ ${g} ಗೆ ಇನ್ನೂ ಯಾವುದೇ ಡೈರಿ ಅಥವಾ ಮನೆಕೆಲಸ ಇಲ್ಲ.`,
    datePrefix: 'ದಿನಾಂಕ:',
    markDoneBtn: 'ಪೂರ್ಣಗೊಂಡಿದೆ',
    doneCheckBtn: '✓ ಮುಗಿದಿದೆ',
    noticesHeading: 'ಸೂಚನಾ ಫಲಕ ಮತ್ತು ಪ್ರಕಟಣೆಗಳು',
    noticesSubheading: (g) => `ತರಗತಿ ${g} ಸುತ್ತೋಲೆಗಳು ಮತ್ತು ಸುದ್ದಿಪತ್ರಗಳು ಡೇಟಾಬೇಸ್‌ನಲ್ಲಿ ಉಳಿಯುತ್ತವೆ`,
    catAnnouncement: 'ಪ್ರಕಟಣೆ',
    catNotice: 'ಸೂಚನಾ ಫಲಕ',
    catNewsletter: 'ಸುದ್ದಿಪತ್ರ',
    noticeHeadlinePlaceholder: 'ಶೀರ್ಷಿಕೆ (ಉದಾ: ಪೋಷಕರ ಸಭೆ / ರಜಾ ಸೂಚನೆ)',
    noticeBodyPlaceholder: 'ಸೂಚನೆಯ ವಿವರಗಳನ್ನು ಬರೆಯಿರಿ...',
    publishNoticeBtn: '📢 ಸೂಚನೆ ಪ್ರಕಟಿಸಿ',
    noNoticesYet: (g) => `ತರಗತಿ ${g} ಗೆ ಇನ್ನೂ ಯಾವುದೇ ಸೂಚನೆ ಪ್ರಕಟವಾಗಿಲ್ಲ.`,
    analyticsHeading: (g) => `ತರಗತಿ ${g} ಗ್ರಾಫಿಕಲ್ ವಿಶ್ಲೇಷಣೆ`,
    analyticsSubheading: (test) => `ಇಂದಿನ ಹಾಜರಾತಿ ವೃತ್ತ ಮತ್ತು ${test} ಗ್ರೇಡ್ ಹಂಚಿಕೆ`,
    todaysAttendance: 'ಇಂದಿನ ಹಾಜರಾತಿ',
    gradeDistribution: (test) => `ಗ್ರೇಡ್ ಹಂಚಿಕೆ (${test})`,
    subjectAvgHeading: 'ವಿಷಯವಾರು ತರಗತಿ ಸರಾಸರಿ % (ನಿರ್ವಹಣೆಗೆ ಮಾತ್ರ)',
    noMarksShort: 'ಅಂಕಗಳಿಲ್ಲ',
    analyticsPrivacyNote: '🔒 ವಿದ್ಯಾರ್ಥಿ ಗೌಪ್ಯತೆ ಮೋಡ್: ವಿಷಯವಾರು ಸರಾಸರಿ ಶೇಕಡಾವಾರು ಮರೆಮಾಡಲಾಗಿದೆ — ಗ್ರೇಡ್ ಸಂಖ್ಯೆ ಮಾತ್ರ ಕಾಣಿಸುತ್ತದೆ.',
    hpcHeading: 'ಎನ್‌ಇಪಿ ೨೦೨೦ ಪ್ರಗತಿ ಪತ್ರ ಮತ್ತು ಯುಡೈಸ್+',
    hpcSubheading: (g) => `ತರಗತಿ ${g} ಮುದ್ರಿಸಬಹುದಾದ ಸಮಗ್ರ ಪ್ರಗತಿ ಪತ್ರ ಮತ್ತು ಯುಡೈಸ್+ ರಫ್ತು`,
    exportUdiseCsv: '⬇ ಯುಡೈಸ್+ ಸಿಎಸ್‌ವಿ ಡೌನ್‌ಲೋಡ್',
    printSavePdf: '🖨️ ಪ್ರಿಂಟ್ / ಪಿಡಿಎಫ್ ಉಳಿಸಿ',
    selectStudentLabel: 'ವಿದ್ಯಾರ್ಥಿಯನ್ನು ಆಯ್ಕೆಮಾಡಿ:',
    hpcBannerTop: 'ಎನ್‌ಇಪಿ ೨೦೨೦ • ಸಮಗ್ರ ಪ್ರಗತಿ ಪತ್ರ',
    fieldStudentName: 'ವಿದ್ಯಾರ್ಥಿಯ ಹೆಸರು',
    fieldClassRoll: 'ತರಗತಿ ಮತ್ತು ರೋಲ್ ಸಂ.',
    navDetails: 'ವಿದ್ಯಾರ್ಥಿ ವಿವರಗಳು',
    tileDetails: 'ವಿದ್ಯಾರ್ಥಿ ವಿವರಗಳು',
    pillProfiles: (n) => `${n} ಪ್ರೊಫೈಲ್‌ಗಳು`,
    detailsBtn: 'ವಿವರಗಳು',
    detailsHeading: (g) => `ತರಗತಿ ${g} ವಿದ್ಯಾರ್ಥಿ ವಿವರಗಳು`,
    detailsSubheading: 'ಶಿಕ್ಷಕರು ನಮೂದಿಸುವ ಪ್ರವೇಶ ದಿನಾಂಕ, ಜನ್ಮ ದಿನಾಂಕ (DDMMYYYY), ವಿಳಾಸ, ತಂದೆ-ತಾಯಿ, ಐಚ್ಛಿಕ ಪೋಷಕರು ಮತ್ತು ಪ್ರಯಾಣದ ವಿವರಗಳು',
    detailsReadOnlyPill: '🔒 ವಿದ್ಯಾರ್ಥಿ ನೋಟ: ಓದಲು ಮಾತ್ರ ವಿವರಗಳು',
    sectionBasicBirth: 'ಪ್ರವೇಶ ಮತ್ತು ಜನ್ಮ ವಿವರಗಳು',
    sectionAddress: 'ವಾಸದ ವಿಳಾಸ',
    sectionParents: 'ಪೋಷಕರ ವಿವರಗಳು (ತಂದೆ ಮತ್ತು ತಾಯಿ)',
    sectionGuardian: 'ಪಾಲಕರ ವಿವರಗಳು (ಐಚ್ಛಿಕ)',
    sectionCommute: 'ಪ್ರಯಾಣದ ವಿವರಗಳು',
    admissionDateLabel: 'ಪ್ರವೇಶ ದಿನಾಂಕ',
    dobLabel: 'ಜನ್ಮ ದಿನಾಂಕ (ದಿನ-ತಿಂಗಳು-ವರ್ಷ ೮ ಅಂಕಿ)',
    dobPlaceholder: '೧೫೦೮೨೦೧೬ (DDMMYYYY)',
    dobInvalidErr: 'ಜನ್ಮ ದಿನಾಂಕವು ಮಾನ್ಯವಾದ ೮ ಅಂಕಿಗಳ DDMMYYYY ಸ್ವರೂಪದಲ್ಲಿರಬೇಕು (ಉದಾ: 15082016).',
    pincodeInvalidErr: 'ಪಿನ್‌ಕೋಡ್ ನಿಖರವಾಗಿ ೬ ಅಂಕಿಗಳಿರಬೇಕು.',
    addrLine1Label: 'ವಿಳಾಸ ಸಾಲು ೧',
    addrLine1Placeholder: 'ಮನೆ / ಫ್ಲಾಟ್ ಸಂ., ಬೀದಿ, ಬಡಾವಣೆ',
    addrLine2Label: 'ವಿಳಾಸ ಸಾಲು ೨ (ಐಚ್ಛಿಕ)',
    addrLine2Placeholder: 'ಗುರುತು, ಪ್ರದೇಶ (ಐಚ್ಛಿಕ)',
    cityLabel: 'ನಗರ',
    cityPlaceholder: 'ಉದಾ: ಬೆಂಗಳೂರು',
    stateLabel: 'ರಾಜ್ಯ',
    statePlaceholder: 'ಉದಾ: ಕರ್ನಾಟಕ',
    pincodeLabel: 'ಪಿನ್‌ಕೋಡ್',
    pincodePlaceholder: '೬ ಅಂಕಿಗಳ ಪಿನ್‌ಕೋಡ್',
    fatherNameLabel: 'ತಂದೆಯ ಹೆಸರು',
    fatherPhoneLabel: 'ತಂದೆಯ ಫೋನ್',
    fatherOccLabel: 'ತಂದೆಯ ಉದ್ಯೋಗ (ಐಚ್ಛಿಕ)',
    motherNameLabel: 'ತಾಯಿಯ ಹೆಸರು',
    motherPhoneLabel: 'ತಾಯಿಯ ಫೋನ್',
    motherOccLabel: 'ತಾಯಿಯ ಉದ್ಯೋಗ (ಐಚ್ಛಿಕ)',
    guardianNameLabel: 'ಪಾಲಕರ ಹೆಸರು (ಐಚ್ಛಿಕ)',
    guardianRelLabel: 'ಸಂಬಂಧ (ಐಚ್ಛಿಕ)',
    guardianRelPlaceholder: 'ಉದಾ: ಚಿಕ್ಕಪ್ಪ, ಅಜ್ಜ',
    guardianPhoneLabel: 'ಪಾಲಕರ ಫೋನ್ (ಐಚ್ಛಿಕ)',
    commuteModeLabel: 'ಪ್ರಯಾಣದ ವಿಧಾನ (ಶಿಕ್ಷಕರು ನಮೂದಿಸುವುದು)',
    commuteModePlaceholder: 'ಉದಾ: ಶಾಲಾ ಬಸ್, ವ್ಯಾನ್, ಪೋಷಕರು, ಕಾಲ್ನಡಿಗೆ',
    commuteDetailsLabel: 'ಪ್ರಯಾಣದ ಮಾರ್ಗ / ಪಿಕಪ್ ಸ್ಥಳ / ವಿವರಗಳು',
    commuteDetailsPlaceholder: 'ಬಸ್/ವ್ಯಾನ್ ಸಂಖ್ಯೆ, ಪಿಕಪ್ ಸ್ಥಳ, ಚಾಲಕರ ಫೋನ್ ಇತ್ಯಾದಿ...',
    commutePresets: ['ಶಾಲಾ ಬಸ್', 'ಖಾಸಗಿ ವ್ಯಾನ್', 'ಪೋಷಕರೊಂದಿಗೆ', 'ಕಾಲ್ನಡಿಗೆ', 'ಆಟೋ', 'ಸೈಕಲ್'],
    saveDetailsBtn: '💾 ವಿದ್ಯಾರ್ಥಿ ವಿವರ ಉಳಿಸಿ',
    detailsSavedMsg: 'ವಿದ್ಯಾರ್ಥಿ ವಿವರಗಳನ್ನು ಉಳಿಸಲಾಗಿದೆ!',
    fieldDobAdmission: 'ಜನ್ಮ ದಿನಾಂಕ / ಪ್ರವೇಶ',
    fieldParents: 'ಪೋಷಕರು (ತಂದೆ / ತಾಯಿ)',
    fieldAddressCommute: 'ವಿಳಾಸ ಮತ್ತು ಪ್ರಯಾಣ',
    notSet: 'ದಾಖಲಾಗಿಲ್ಲ',
    guardianDefault: 'ಪೋಷಕರು',
    academicReportTitle: (test) => `ಶೈಕ್ಷಣಿಕ ವರದಿ — ${test}`,
    activeTestDefault: 'ಸಕ್ರಿಯ ಪರೀಕ್ಷೆ',
    overallGradeBadge: (g) => `ಒಟ್ಟಾರೆ ಗ್ರೇಡ್: ${g}`,
    sigTeacher: 'ತರಗತಿ ಶಿಕ್ಷಕರು',
    sigParent: 'ಪೋಷಕರು',
    sigPrincipal: 'ಮುಖ್ಯೋಪಾಧ್ಯಾಯರು',
    editStudentTitle: 'ವಿದ್ಯಾರ್ಥಿ ಮಾಹಿತಿ ತಿದ್ದುಪಡಿ',
    rollNoLabel: 'ರೋಲ್ ಸಂಖ್ಯೆ',
    fullNameLabel: 'ಪೂರ್ಣ ಹೆಸರು',
    parentNamePlaceholder: 'ಪೋಷಕರ ಹೆಸರು',
    manageClassesTitle: 'ತರಗತಿ ೧–೧೦ ಮತ್ತು ವೈಯಕ್ತಿಕ ವಿಭಾಗಗಳು',
    sectionPlaceholder: 'ವಿಭಾಗ (ಬಿ, ಕಮಲ, ವಿಜ್ಞಾನ)',
    activeTag: '(ಸಕ್ರಿಯ)',
    manageTestsTitle: (g) => `ಪರೀಕ್ಷೆಗಳ ನಿರ್ವಹಣೆ — ತರಗತಿ ${g}`,
    testNamePlaceholder: 'ಪರೀಕ್ಷೆಯ ಹೆಸರು (ಉದಾ: ಘಟಕ ಪರೀಕ್ಷೆ ೨)',
    manageSubjectsTitle: (g) => `ವಿಷಯಗಳ ನಿರ್ವಹಣೆ — ತರಗತಿ ${g}`,
    subjectNamePlaceholder: 'ವಿಷಯದ ಹೆಸರು',
    totalShortPlaceholder: 'ಒಟ್ಟು',
    totalBracket: (t) => `(ಒಟ್ಟು: ${t})`,
    errAddStudent: 'ವಿದ್ಯಾರ್ಥಿಯನ್ನು ಸೇರಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ',
    errUpdateStudent: 'ವಿದ್ಯಾರ್ಥಿ ಮಾಹಿತಿಯನ್ನು ನವೀಕರಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ',
    confirmDeleteStudent: (name, roll) => `${name} (ರೋಲ್ ${roll}) ಅವರನ್ನು ಅಳಿಸಬೇಕೆ?`,
    errEnterSection: 'ವಿಭಾಗದ ಹೆಸರನ್ನು ನಮೂದಿಸಿ (ಉದಾ: ಬಿ, ಕಮಲ, ವಿಜ್ಞಾನ).',
    errCreateSection: 'ವಿಭಾಗವನ್ನು ರಚಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ',
    confirmRemoveClass: (lbl) => `ತರಗತಿ ${lbl} ಅನ್ನು ತೆಗೆದುಹಾಕಬೇಕೆ?`,
    errRemoveSection: 'ವಿಭಾಗವನ್ನು ತೆಗೆದುಹಾಕಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ',
    errTotalGtZero: (sub) => `${sub} ಗಾಗಿ ಒಟ್ಟು ಅಂಕಗಳು ೦ ಗಿಂತ ಹೆಚ್ಚಿರಬೇಕು.`,
    errObtRange: (sub, tot) => `${sub} ಗಾಗಿ ಪಡೆದ ಅಂಕಗಳು ೦ ಮತ್ತು ${tot} ನಡುವೆ ಇರಬೇಕು.`,
    errSaveReport: 'ವರದಿಯನ್ನು ಉಳಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ',
    confirmClearReport: 'ಈ ವಿದ್ಯಾರ್ಥಿಯ ಎಲ್ಲಾ ಅಂಕಗಳು ಮತ್ತು ಟಿಪ್ಪಣಿಗಳನ್ನು ಅಳಿಸಬೇಕೆ?',
    errEnterTestName: 'ಪರೀಕ್ಷೆಯ ಹೆಸರನ್ನು ನಮೂದಿಸಿ.',
    errCreateTest: 'ಪರೀಕ್ಷೆಯನ್ನು ರಚಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ',
    promptRenameTest: 'ಪರೀಕ್ಷೆಯ ಹೊಸ ಹೆಸರನ್ನು ನಮೂದಿಸಿ:',
    confirmDeleteTest: (name) => `"${name}" ಪರೀಕ್ಷೆ ಮತ್ತು ಅದರ ಅಂಕಗಳನ್ನು ಅಳಿಸಬೇಕೆ?`,
    errSubjectValid: 'ವಿಷಯದ ಹೆಸರು ಮತ್ತು ಮಾನ್ಯ ಒಟ್ಟು ಅಂಕಗಳನ್ನು ನಮೂದಿಸಿ.',
    errAddSubject: 'ವಿಷಯವನ್ನು ಸೇರಿಸಲು ಸಾಧ್ಯವಾಗಲಿಲ್ಲ',
    promptSubjectName: 'ವಿಷಯದ ಹೆಸರು:',
    promptDefaultTotal: 'ಡೀಫಾಲ್ಟ್ ಒಟ್ಟು ಅಂಕಗಳು:',
    confirmDeleteSubject: (name) => `"${name}" ವಿಷಯವನ್ನು ಅಳಿಸಬೇಕೆ?`,
    waAlertMsg: (school, name, roll, grade, status) =>
      `ನಮಸ್ಕಾರ! ${school} ನಿಂದ ಸೂಚನೆ: ನಿಮ್ಮ ಮಗು ${name} (ರೋಲ್ ${roll}, ತರಗತಿ ${grade}) ಇಂದು ${status} ಎಂದು ದಾಖಲಾಗಿದೆ. - ಶಿಕ್ಷಾಲೈಟ್`,
  },
};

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

function gradeColors(grade) {
  switch (grade) {
    case 'A+': return { bg: '#dcfce7', color: '#166534', border: '#bbf7d0' };
    case 'A':  return { bg: '#ccfbf1', color: '#115e59', border: '#99f6e4' };
    case 'B+': return { bg: '#dbeafe', color: '#1e40af', border: '#bfdbfe' };
    case 'B':  return { bg: '#e0f2fe', color: '#075985', border: '#bae6fd' };
    case 'C+': return { bg: '#fef3c7', color: '#92400e', border: '#fde68a' };
    case 'C':  return { bg: '#ffedd5', color: '#9a3412', border: '#fed7aa' };
    case 'F':  return { bg: '#fee2e2', color: '#991b1b', border: '#fecaca' };
    default:   return { bg: '#f1f5f9', color: '#475569', border: '#e2e8f0' };
  }
}

function formatGrade(grade, lang) {
  return (GRADE_DISPLAY[lang] && GRADE_DISPLAY[lang][grade]) || grade;
}

function isValidDobDDMMYYYY(raw) {
  const s = String(raw || '').trim();
  if (!s) return true;
  if (!/^\d{8}$/.test(s)) return false;
  const dd = parseInt(s.slice(0, 2), 10);
  const mm = parseInt(s.slice(2, 4), 10);
  const yyyy = parseInt(s.slice(4, 8), 10);
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31 || yyyy < 1950 || yyyy > 2100) return false;
  const d = new Date(yyyy, mm - 1, dd);
  return d.getFullYear() === yyyy && d.getMonth() === mm - 1 && d.getDate() === dd;
}

function formatAddressOneLine(stu) {
  if (!stu) return '';
  const parts = [stu.address_line1, stu.address_line2, stu.city, stu.state].filter((x) => x && String(x).trim());
  const base = parts.join(', ');
  return stu.pincode ? (base ? `${base} - ${stu.pincode}` : stu.pincode) : base;
}

function normalizeWaPhone(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 10) return '91' + digits;
  if (digits.length >= 11 && digits.length <= 15) return digits;
  return '';
}

function resolveStudentAlertContacts(stu, dict) {
  if (!stu) return { targetType: 'NONE', recipients: [], guardianFallback: null };
  const fatherWa = normalizeWaPhone(stu.father_phone);
  const motherWa = normalizeWaPhone(stu.mother_phone);
  const guardianWa = normalizeWaPhone(stu.guardian_phone);
  const legacyWa = normalizeWaPhone(stu.parent_phone);

  const fatherName = String(stu.father_name || '').trim();
  const motherName = String(stu.mother_name || '').trim();
  const guardianName = String(stu.guardian_name || '').trim();
  const guardianRel = String(stu.guardian_relation || '').trim();
  const legacyName = String(stu.parent_name || '').trim();

  const guardianContact = guardianWa
    ? {
        key: 'guardian',
        role: 'GUARDIAN',
        roleLabel: guardianRel ? `${dict.waRoleGuardian} (${guardianRel})` : dict.waRoleGuardian,
        name: guardianName || dict.waRoleGuardian,
        waPhone: guardianWa,
      }
    : null;

  if (fatherWa || motherWa) {
    const recipients = [];
    if (fatherWa && motherWa && fatherWa === motherWa) {
      recipients.push({
        key: 'both',
        role: 'BOTH_PARENTS',
        roleLabel: dict.waRoleBothParents,
        name: [fatherName, motherName].filter(Boolean).join(' & ') || dict.waRoleBothParents,
        waPhone: fatherWa,
      });
      return { targetType: 'BOTH_PARENTS', recipients, guardianFallback: guardianContact };
    }
    if (fatherWa) {
      recipients.push({
        key: 'father',
        role: 'FATHER',
        roleLabel: dict.waRoleFather,
        name: fatherName || dict.waRoleFather,
        waPhone: fatherWa,
      });
    }
    if (motherWa) {
      recipients.push({
        key: 'mother',
        role: 'MOTHER',
        roleLabel: dict.waRoleMother,
        name: motherName || dict.waRoleMother,
        waPhone: motherWa,
      });
    }
    return {
      targetType: recipients.length === 2 ? 'BOTH_PARENTS' : recipients[0].role,
      recipients,
      guardianFallback: guardianContact,
    };
  }

  if (guardianContact) {
    return { targetType: 'GUARDIAN', recipients: [guardianContact], guardianFallback: null };
  }

  if (legacyWa) {
    return {
      targetType: 'PARENT',
      recipients: [
        {
          key: 'parent',
          role: 'PARENT',
          roleLabel: dict.waRoleParent,
          name: legacyName || dict.waRoleParent,
          waPhone: legacyWa,
        },
      ],
      guardianFallback: null,
    };
  }

  return { targetType: 'NONE', recipients: [], guardianFallback: null };
}

function emptyStudentDetails(stu = null, fallbackGrade = '5-A') {
  return {
    roll_no: stu?.roll_no || '',
    full_name: stu?.full_name || '',
    grade: stu?.grade || fallbackGrade,
    parent_name: stu?.parent_name || '',
    parent_phone: stu?.parent_phone || '',
    admission_date: stu?.admission_date || '',
    dob: stu?.dob || '',
    address_line1: stu?.address_line1 || '',
    address_line2: stu?.address_line2 || '',
    city: stu?.city || '',
    state: stu?.state || '',
    pincode: stu?.pincode || '',
    father_name: stu?.father_name || '',
    father_phone: stu?.father_phone || '',
    father_occupation: stu?.father_occupation || '',
    mother_name: stu?.mother_name || '',
    mother_phone: stu?.mother_phone || '',
    mother_occupation: stu?.mother_occupation || '',
    guardian_name: stu?.guardian_name || '',
    guardian_relation: stu?.guardian_relation || '',
    guardian_phone: stu?.guardian_phone || '',
    email: stu?.email || '',
    parent_email: stu?.parent_email || '',
    commute_mode: stu?.commute_mode || '',
    commute_details: stu?.commute_details || '',
  };
}

function formatClassLabel(label, lang) {
  if (!label) return '';
  if (lang === 'en') return label;
  const parts = String(label).split('-');
  if (parts.length >= 2) {
    const numPart = localizeDigits(parts[0], lang);
    const secRaw = parts.slice(1).join('-').trim();
    const secMapped = (SECTION_LETTER_MAP[lang] && SECTION_LETTER_MAP[lang][secRaw.toUpperCase()]) || localizeDigits(secRaw, lang);
    return `${numPart}-${secMapped}`;
  }
  return localizeDigits(label, lang);
}

function formatSubjectName(name, lang) {
  if (!name) return '';
  if (lang === 'en') return name;
  const mapped = KNOWN_SUBJECTS[lang] && KNOWN_SUBJECTS[lang][name.trim().toLowerCase()];
  return mapped || localizeDigits(name, lang);
}

function formatTestName(name, lang) {
  if (!name) return '';
  if (lang === 'en') return name;
  const mapped = KNOWN_TESTS[lang] && KNOWN_TESTS[lang][name.trim().toLowerCase()];
  return mapped || localizeDigits(name, lang);
}

function formatSchoolField(school, field, lang) {
  if (!school) return '';
  if (lang !== 'en' && school.udise && KNOWN_SCHOOLS[school.udise] && KNOWN_SCHOOLS[school.udise][lang]) {
    const localized = KNOWN_SCHOOLS[school.udise][lang][field];
    if (localized) return localized;
  }
  return localizeDigits(school[field] || '', lang);
}

function getGreeting(date, dict) {
  const h = date.getHours();
  if (h >= 5 && h < 12) return dict.greetingMorning;
  if (h >= 12 && h < 17) return dict.greetingAfternoon;
  if (h >= 17 && h < 21) return dict.greetingEvening;
  return dict.greetingNight;
}

function todayFormatted(date, lang) {
  const locale = lang === 'hi' ? 'hi-IN' : lang === 'kn' ? 'kn-IN' : 'en-IN';
  const raw = date.toLocaleDateString(locale, { day: '2-digit', month: 'short', year: 'numeric' });
  return localizeDigits(raw, lang);
}

function formatClock(date, lang) {
  const locale = lang === 'hi' ? 'hi-IN' : lang === 'kn' ? 'kn-IN' : 'en-IN';
  const raw = date.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', hour12: true });
  return localizeDigits(raw, lang);
}

/* ---- Bespoke Illustrated SVG Icons for Hub Tiles ---- */
function HubIcon({ type, lang = 'en' }) {
  if (type === 'attendance') {
    return (
      <svg width="52" height="52" viewBox="0 0 64 64" fill="none">
        <rect x="10" y="10" width="44" height="44" rx="10" fill="#EFF6FF" stroke="#1E293B" strokeWidth="2.2" />
        <path d="M18 22l3 3 5-5" stroke="#16A34A" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="33" cy="22" r="3.5" fill="#60A5FA" stroke="#1E293B" strokeWidth="1.8" />
        <path d="M40 22h8" stroke="#1E293B" strokeWidth="2.2" strokeLinecap="round" />
        <path d="M18 33l3 3 5-5" stroke="#16A34A" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="33" cy="33" r="3.5" fill="#F87171" stroke="#1E293B" strokeWidth="1.8" />
        <path d="M40 33h8" stroke="#1E293B" strokeWidth="2.2" strokeLinecap="round" />
        <path d="M18 44l3 3 5-5" stroke="#16A34A" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="33" cy="44" r="3.5" fill="#FBBF24" stroke="#1E293B" strokeWidth="1.8" />
        <path d="M40 44h8" stroke="#1E293B" strokeWidth="2.2" strokeLinecap="round" />
      </svg>
    );
  }
  if (type === 'details') {
    return (
      <svg width="52" height="52" viewBox="0 0 64 64" fill="none">
        <rect x="8" y="12" width="48" height="40" rx="8" fill="#EEF2FF" stroke="#1E293B" strokeWidth="2.2" />
        <circle cx="23" cy="28" r="6" fill="#818CF8" stroke="#1E293B" strokeWidth="2" />
        <path d="M14 43c1.5-5 5-7 9-7s7.5 2 9 7" stroke="#1E293B" strokeWidth="2.2" strokeLinecap="round" />
        <path d="M36 25h13M36 33h13M36 41h9" stroke="#1E293B" strokeWidth="2.2" strokeLinecap="round" />
      </svg>
    );
  }
  if (type === 'reports') {
    return (
      <svg width="52" height="52" viewBox="0 0 64 64" fill="none">
        <rect x="13" y="8" width="38" height="48" rx="6" fill="#ECFDF5" stroke="#1E293B" strokeWidth="2.2" />
        <path d="M23 18h18M23 26h18M23 34h10" stroke="#1E293B" strokeWidth="2.2" strokeLinecap="round" />
        <circle cx="42" cy="41" r="10" fill="#22C55E" stroke="#1E293B" strokeWidth="2.2" />
        <text x="42" y="45" textAnchor="middle" fill="#FFFFFF" fontSize="10.5" fontWeight="800">{formatGrade('A+', lang)}</text>
      </svg>
    );
  }
  if (type === 'diary') {
    return (
      <svg width="52" height="52" viewBox="0 0 64 64" fill="none">
        <rect x="15" y="10" width="32" height="44" rx="5" fill="#C26D32" stroke="#1E293B" strokeWidth="2.2" />
        <rect x="21" y="10" width="26" height="44" rx="4" fill="#D97736" stroke="#1E293B" strokeWidth="2.2" />
        <rect x="26" y="18" width="15" height="9" rx="2" fill="#FEF3C7" stroke="#1E293B" strokeWidth="1.8" />
        <path d="M12 18h6M12 28h6M12 38h6M12 46h6" stroke="#1E293B" strokeWidth="2.2" strokeLinecap="round" />
        <path d="M45 34l9-9 4 4-9 9-5 1 1-5z" fill="#FACC15" stroke="#1E293B" strokeWidth="2" strokeLinejoin="round" />
      </svg>
    );
  }
  if (type === 'notices') {
    return (
      <svg width="52" height="52" viewBox="0 0 64 64" fill="none">
        <path d="M16 28l26-10v26L16 34V28z" fill="#EF4444" stroke="#1E293B" strokeWidth="2.2" strokeLinejoin="round" />
        <rect x="11" y="27" width="6" height="9" rx="2" fill="#94A3B8" stroke="#1E293B" strokeWidth="2" />
        <path d="M21 36l3 11h6l-3-10" fill="#3B82F6" stroke="#1E293B" strokeWidth="2" strokeLinejoin="round" />
        <path d="M47 22c3 2.5 5 5.5 5 9s-2 6.5-5 9" stroke="#1E293B" strokeWidth="2.2" strokeLinecap="round" />
      </svg>
    );
  }
  if (type === 'certs') {
    return (
      <svg width="52" height="52" viewBox="0 0 64 64" fill="none">
        <rect x="10" y="10" width="44" height="36" rx="6" fill="#FEF9C3" stroke="#1E293B" strokeWidth="2.2" />
        <path d="M18 20h28M18 28h18M18 36h12" stroke="#1E293B" strokeWidth="2.2" strokeLinecap="round" />
        <circle cx="44" cy="40" r="9" fill="#4F46E5" stroke="#1E293B" strokeWidth="2" />
        <path d="M40 48l-3 9 7-4 7 4-3-9" fill="#F59E0B" stroke="#1E293B" strokeWidth="1.8" strokeLinejoin="round" />
      </svg>
    );
  }
  if (type === 'teachers') {
    return (
      <svg width="52" height="52" viewBox="0 0 64 64" fill="none">
        <rect x="8" y="10" width="48" height="44" rx="10" fill="#EEF2FF" stroke="#1E293B" strokeWidth="2.2" />
        <circle cx="25" cy="25" r="6" fill="#6366F1" stroke="#1E293B" strokeWidth="2" />
        <path d="M15 42c1.5-5.5 5-8 10-8s8.5 2.5 10 8" stroke="#1E293B" strokeWidth="2.2" strokeLinecap="round" />
        <path d="M40 24l4 4 8-8" stroke="#16A34A" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M40 36l2 2.5 3.5-1.5-1.5 3.5 2.5 2-3.5.5-.5 3.5-2-2.5-3.5 1.5 1.5-3.5-2.5-2 3.5-.5.5-3.5z" fill="#F59E0B" stroke="#1E293B" strokeWidth="1.2" />
      </svg>
    );
  }
  if (type === 'exam_feedback') {
    return (
      <svg width="52" height="52" viewBox="0 0 64 64" fill="none">
        <rect x="10" y="10" width="44" height="44" rx="10" fill="#FEF3C7" stroke="#1E293B" strokeWidth="2.2" />
        <path d="M32 18l4.2 8.5 9.3 1.4-6.7 6.6 1.6 9.3L32 39.4 23.6 43.8l1.6-9.3-6.7-6.6 9.3-1.4L32 18z" fill="#F59E0B" stroke="#1E293B" strokeWidth="2" strokeLinejoin="round" />
      </svg>
    );
  }
  if (type === 'calendar') {
    return (
      <svg width="52" height="52" viewBox="0 0 64 64" fill="none">
        <rect x="10" y="13" width="44" height="40" rx="8" fill="#ECFDF5" stroke="#1E293B" strokeWidth="2.2" />
        <rect x="10" y="13" width="44" height="12" rx="4" fill="#10B981" stroke="#1E293B" strokeWidth="2" />
        <path d="M21 9v8M43 9v8" stroke="#1E293B" strokeWidth="2.4" strokeLinecap="round" />
        <rect x="18" y="31" width="7" height="6" rx="1.5" fill="#6366F1" />
        <rect x="28.5" y="31" width="7" height="6" rx="1.5" fill="#F59E0B" />
        <rect x="39" y="31" width="7" height="6" rx="1.5" fill="#25D366" />
        <rect x="18" y="41" width="16" height="5" rx="1.5" fill="#94A3B8" />
        <circle cx="43" cy="43" r="5" fill="#25D366" stroke="#1E293B" strokeWidth="1.6" />
      </svg>
    );
  }
  if (type === 'ptm') {
    return (
      <svg width="52" height="52" viewBox="0 0 64 64" fill="none">
        <rect x="10" y="14" width="44" height="40" rx="7" fill="#EDE9FE" stroke="#1E293B" strokeWidth="2.2" />
        <rect x="10" y="14" width="44" height="11" rx="4" fill="#7C3AED" stroke="#1E293B" strokeWidth="2" />
        <path d="M22 10v8M42 10v8" stroke="#1E293B" strokeWidth="2.4" strokeLinecap="round" />
        <circle cx="32" cy="39" r="9" fill="#FFFFFF" stroke="#1E293B" strokeWidth="2" />
        <path d="M32 34v5l4 2" stroke="#16A34A" strokeWidth="2.2" strokeLinecap="round" />
      </svg>
    );
  }
  if (type === 'fees') {
    return (
      <svg width="52" height="52" viewBox="0 0 64 64" fill="none">
        <rect x="10" y="16" width="44" height="32" rx="6" fill="#CCFBF1" stroke="#1E293B" strokeWidth="2.2" />
        <rect x="10" y="23" width="44" height="7" fill="#14B8A6" stroke="#1E293B" strokeWidth="2" />
        <text x="23" y="42" fill="#0F172A" fontSize="13" fontWeight="800">₹</text>
        <rect x="34" y="36" width="14" height="6" rx="2" fill="#FFFFFF" stroke="#1E293B" strokeWidth="1.8" />
      </svg>
    );
  }
  if (type === 'analytics') {
    return (
      <svg width="52" height="52" viewBox="0 0 64 64" fill="none">
        <rect x="10" y="12" width="44" height="36" rx="6" fill="#F0FDF4" stroke="#1E293B" strokeWidth="2.2" />
        <rect x="18" y="31" width="7" height="11" rx="1.5" fill="#60A5FA" stroke="#1E293B" strokeWidth="1.8" />
        <rect x="28.5" y="23" width="7" height="19" rx="1.5" fill="#F59E0B" stroke="#1E293B" strokeWidth="1.8" />
        <rect x="39" y="18" width="7" height="24" rx="1.5" fill="#22C55E" stroke="#1E293B" strokeWidth="1.8" />
        <path d="M24 54h16M32 48v6" stroke="#1E293B" strokeWidth="2.2" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg width="52" height="52" viewBox="0 0 64 64" fill="none">
      <path d="M12 22l20-10 20 10v28a4 4 0 01-4 4H16a4 4 0 01-4-4V22z" fill="#FDE68A" stroke="#1E293B" strokeWidth="2.2" strokeLinejoin="round" />
      <rect x="19" y="14" width="26" height="22" rx="3" fill="#FFFFFF" stroke="#1E293B" strokeWidth="2" />
      <path d="M24 21h16M24 27h11" stroke="#3B82F6" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M12 24l20 14 20-14" stroke="#1E293B" strokeWidth="2.2" strokeLinejoin="round" />
    </svg>
  );
}

const APP_CSS = `
  * { box-sizing: border-box; }
  body { margin: 0; background: #f2f4f7; color: #0f172a; font-family: 'Inter', 'Noto Sans Devanagari', 'Noto Sans Kannada', system-ui, -apple-system, sans-serif; }
  .sl-shell { min-height: 100vh; display: flex; flex-direction: column; }
  .sl-header { position: sticky; top: 0; z-index: 30; background: rgba(255,255,255,0.96); backdrop-filter: blur(8px); border-bottom: 1px solid #e2e8f0; padding: 10px 20px; display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 10px; }
  .sl-logo-btn { width: 38px; height: 38px; border-radius: 12px; border: none; background: linear-gradient(135deg,#4f46e5,#10b981); color: #fff; display: inline-flex; align-items: center; justify-content: center; cursor: pointer; box-shadow: 0 2px 8px rgba(79,70,229,0.22); transition: opacity 0.15s ease, transform 0.15s ease; padding: 0; }
  .sl-logo-btn:hover { opacity: 0.9; }
  .sl-logo-btn:active { transform: scale(0.95); }
  .sl-body { flex: 1; display: flex; min-height: calc(100vh - 58px); }
  .sl-sidebar { width: 256px; flex-shrink: 0; background: #ffffff; border-right: 1px solid #e2e8f0; padding: 14px 12px 16px 14px; display: flex; flex-direction: column; justify-content: space-between; }
  .sl-sidebar.sl-sidebar-sticky { position: sticky; top: var(--sl-header-h, 64px); height: calc(100vh - var(--sl-header-h, 64px)); max-height: calc(100vh - var(--sl-header-h, 64px)); overflow: hidden; }
  .sl-sidebar-scroll { flex: 1; min-height: 0; overflow-y: auto; padding-right: 6px; scrollbar-width: thin; scrollbar-color: #cbd5e1 #f8fafc; }
  .sl-sidebar-scroll::-webkit-scrollbar { width: 7px; }
  .sl-sidebar-scroll::-webkit-scrollbar-track { background: #f8fafc; border-radius: 9999px; }
  .sl-sidebar-scroll::-webkit-scrollbar-thumb { background: #cbd5e1; border-radius: 9999px; border: 1px solid #f8fafc; }
  .sl-sidebar-scroll::-webkit-scrollbar-thumb:hover { background: #94a3b8; }
  .sl-main { flex: 1; min-width: 0; max-width: 1120px; width: 100%; margin: 0 auto; padding: 24px 28px 60px; }
  .sl-nav-btn { width: 100%; display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 9px 11px; border-radius: 12px; border: none; background: transparent; color: #334155; font-size: 13.5px; font-weight: 500; cursor: pointer; margin-bottom: 4px; transition: background 0.15s, color 0.15s; text-align: left; }
  .sl-nav-btn:hover { background: #f8fafc; color: #0f172a; }
  .sl-nav-btn.active { background: #eff4ff; color: #16a34a; font-weight: 700; box-shadow: inset 0 0 0 1px rgba(99,102,241,0.14); }
  .sl-nav-icon { width: 32px; height: 32px; border-radius: 9px; display: inline-flex; align-items: center; justify-content: center; color: #fff; font-size: 15px; flex-shrink: 0; }
  .sl-hub-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 22px; margin-top: 22px; }
  .sl-tile { background: #fff; border: 1px solid #e2e8f0; border-radius: 16px; overflow: hidden; cursor: pointer; box-shadow: 0 4px 18px rgba(15,23,42,0.05); transition: transform 0.18s ease, box-shadow 0.18s ease, border-color 0.18s ease; padding: 0; text-align: left; display: flex; flex-direction: column; }
  .sl-tile:hover { transform: translateY(-3px); box-shadow: 0 14px 28px -8px rgba(15,23,42,0.12); border-color: #c7d2fe; }
  .sl-tile-top { position: relative; background: #f8fafc; border-bottom: 1px solid #f1f5f9; padding: 26px 16px; display: flex; align-items: center; justify-content: center; width: 100%; }
  .sl-tile-pill { position: absolute; top: 10px; right: 12px; font-size: 11px; font-weight: 700; padding: 3px 9px; border-radius: 999px; border: 1px solid #e2e8f0; background: #fff; color: #334155; }
  .sl-tile-bottom { padding: 16px; text-align: center; font-size: 16px; font-weight: 700; color: #1e293b; width: 100%; }
  .sl-card { background: #fff; border: 1px solid #e2e8f0; border-radius: 16px; padding: 18px; box-shadow: 0 1px 3px rgba(15,23,42,0.04); }
  .sl-subbar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 16px; }
  .sl-class-pill { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 8px; background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 6px 12px; box-shadow: 0 1px 2px rgba(15,23,42,0.04); }
  .sl-btn { padding: 8px 13px; border-radius: 9px; border: 1px solid #cbd5e1; background: #fff; color: #1e293b; font-size: 13px; font-weight: 600; cursor: pointer; }
  .sl-btn-primary { padding: 8px 14px; border-radius: 9px; border: none; background: #4f46e5; color: #fff; font-size: 13px; font-weight: 700; cursor: pointer; }
  .sl-btn-danger { padding: 6px 10px; border-radius: 8px; border: 1px solid #fecaca; background: #fef2f2; color: #dc2626; font-size: 12px; font-weight: 700; cursor: pointer; }
  .sl-input { padding: 8px 11px; border-radius: 9px; border: 1px solid #cbd5e1; font-size: 13.5px; color: #0f172a; background: #fff; }
  .sl-support-btn { display: inline-flex; align-items: center; gap: 8px; padding: 10px 18px; border-radius: 999px; border: none; background: #22c55e; color: #fff; font-size: 14px; font-weight: 700; cursor: pointer; box-shadow: 0 6px 18px rgba(34,197,94,0.34); }
  .sl-support-btn:hover { background: #16a34a; }
  .sl-mobile-nav { display: none; }
  .sl-modal-bg { position: fixed; inset: 0; background: rgba(15,23,42,0.52); display: flex; align-items: center; justify-content: center; z-index: 1000; padding: 16px; }
  .sl-modal { background: #fff; border-radius: 16px; padding: 22px; width: 100%; max-width: 540px; max-height: 90vh; overflow-y: auto; box-shadow: 0 22px 45px rgba(15,23,42,0.22); }
  @media (max-width: 960px) {
    .sl-hub-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  }
  @media (max-width: 760px) {
    .sl-sidebar { display: none; }
    .sl-main { padding: 16px 14px 86px; }
    .sl-hub-grid { grid-template-columns: 1fr; gap: 14px; }
    .sl-mobile-nav { display: flex; position: fixed; bottom: 0; left: 0; right: 0; z-index: 30; background: #fff; border-top: 1px solid #e2e8f0; padding: 6px 6px; justify-content: space-around; box-shadow: 0 -4px 16px rgba(15,23,42,0.06); }
  }
  @media print {
    .no-print { display: none !important; }
    body { background: #fff !important; }
    .sl-main { max-width: 100% !important; padding: 0 !important; }
  }
`;

export default function App() {
  const [lang, setLang] = useState(() => {
    try {
      const saved = localStorage.getItem(LANG_STORAGE_KEY);
      return saved && I18N[saved] ? saved : 'en';
    } catch {
      return 'en';
    }
  });
  const [activeTab, setActiveTab] = useState('home'); // home | attendance | reports | diary | notices | analytics | hpc
  const [authSession, setAuthSession] = useState(null);
  const [realtimeConnected, setRealtimeConnected] = useState(false);
  const [authChecking, setAuthChecking] = useState(true);
  const [authError, setAuthError] = useState('');
  const [roleView, setRoleView] = useState('management'); // management | teacher | student
  const canSwitchViews = Boolean(authSession && (authSession.role === 'admin' || authSession.role === 'management'));
  const isRoleLocked = !canSwitchViews;
  const isStudentSession = Boolean(authSession && authSession.role === 'student');
  const isStudentView = roleView === 'student';
  const loggedInStudentId = isStudentSession
    ? Number(authSession?.meta?.student_id || authSession?.subject_id || 0)
    : null;
  const [customTeacherName, setCustomTeacherName] = useState('');
  const [now, setNow] = useState(() => new Date());

  const [schools, setSchools] = useState([]);
  const [activeSchoolId, setActiveSchoolId] = useState(null);
  const [classes, setClasses] = useState(DEFAULT_CLASSES);
  const [activeGrade, setActiveGrade] = useState('5-A');
  const [students, setStudents] = useState([]);
  const [loading, setLoading] = useState(false);

  // Reports, Tests & Subjects state
  const [tests, setTests] = useState([]);
  const [activeTestId, setActiveTestId] = useState(null);
  const [subjects, setSubjects] = useState([]);
  const [reportsByStudent, setReportsByStudent] = useState({});
  const [selectedReportStuId, setSelectedReportStuId] = useState(null);
  const [markDraft, setMarkDraft] = useState({});
  const [remarkDraft, setRemarkDraft] = useState('');
  const [savingReport, setSavingReport] = useState(false);
  const [reportError, setReportError] = useState('');

  // Diary & Notices state (synced to PostgreSQL)
  const [diaryEntries, setDiaryEntries] = useState([]);
  const [diaryType, setDiaryType] = useState('ASSIGNMENT');
  const [diarySubject, setDiarySubject] = useState('Mathematics');
  const [diaryTitle, setDiaryTitle] = useState('');
  const [diaryDetails, setDiaryDetails] = useState('');
  const [diaryDue, setDiaryDue] = useState(new Date().toISOString().slice(0, 10));

  const [notices, setNotices] = useState([]);
  const [noticeCat, setNoticeCat] = useState('ANNOUNCEMENT');
  const [noticeTitle, setNoticeTitle] = useState('');
  const [noticeBody, setNoticeBody] = useState('');

  // HPC & Student Details selected student
  const [selectedHpcStuId, setSelectedHpcStuId] = useState(null);
  const [selectedDetailStuId, setSelectedDetailStuId] = useState(null);
  const [detailForm, setDetailForm] = useState(() => emptyStudentDetails(null, '5-A'));
  const [savingDetails, setSavingDetails] = useState(false);
  const [detailError, setDetailError] = useState('');
  const [detailSavedNotice, setDetailSavedNotice] = useState('');

  // Quick add student form in Attendance (no contact input here — contacts are managed in Student Details)
  const [rollNo, setRollNo] = useState('');
  const [fullName, setFullName] = useState('');

  // Add Student Details modal (full profile fields in Student Details section)
  const [showAddDetailModal, setShowAddDetailModal] = useState(false);
  const [addDetailForm, setAddDetailForm] = useState(() => emptyStudentDetails(null, '5-A'));
  const [addDetailError, setAddDetailError] = useState('');
  const [savingNewDetail, setSavingNewDetail] = useState(false);

  // WhatsApp Alert modal (maps both parents or guardian from Student Details)
  const [waAlertStudent, setWaAlertStudent] = useState(null);
  const [waDraftMsg, setWaDraftMsg] = useState('');
  const [waOpenedKeys, setWaOpenedKeys] = useState({});

  // Modals
  const [editingStudent, setEditingStudent] = useState(null);
  const [editForm, setEditForm] = useState(() => emptyStudentDetails(null, '5-A'));
  const [editError, setEditError] = useState('');
  const [showClassModal, setShowClassModal] = useState(false);
  const [newGradeNum, setNewGradeNum] = useState(5);
  const [newSection, setNewSection] = useState('');
  const [classError, setClassError] = useState('');

  const [showTestModal, setShowTestModal] = useState(false);
  const [newTestName, setNewTestName] = useState('');
  const [newTestDate, setNewTestDate] = useState('');
  const [testError, setTestError] = useState('');

  const [showSubjectModal, setShowSubjectModal] = useState(false);
  const [newSubName, setNewSubName] = useState('');
  const [newSubTotal, setNewSubTotal] = useState('100');
  const [subError, setSubError] = useState('');

  // School-Defined Fee Structure & Student Fee Ledger state
  const [feeStructure, setFeeStructure] = useState([]);
  const [showFeeStructureModal, setShowFeeStructureModal] = useState(false);
  const [newFeeName, setNewFeeName] = useState('');
  const [newFeeAmount, setNewFeeAmount] = useState('');
  const [newFeeFreq, setNewFeeFreq] = useState('MONTHLY');
  const [newFeeScope, setNewFeeScope] = useState('ALL');
  const [newFeeMandatory, setNewFeeMandatory] = useState(true);
  const [feeStructError, setFeeStructError] = useState('');

  const [payingStudent, setPayingStudent] = useState(null);
  const [paySelectedIds, setPaySelectedIds] = useState([]);
  const [payWaiver, setPayWaiver] = useState(false);
  const [payAmount, setPayAmount] = useState('0');
  const [payMode, setPayMode] = useState('UPI');
  const [payUpiRef, setPayUpiRef] = useState('');
  const [payCycle, setPayCycle] = useState('December 2026');
  const [payError, setPayError] = useState('');
  const [savingPayment, setSavingPayment] = useState(false);
  const [receiptStudent, setReceiptStudent] = useState(null);

  // Feature 1: 4-Voice PARAKH HPC & 10-Second Micro-Logs
  const [parakhVoices, setParakhVoices] = useState({ stage: 'PREPARATORY', self_reflection: '', peer_feedback: '', parent_input: '', domains: { cognitive: 'Proficient', socio_emotional: 'Proficient', physical_art: 'Proficient' } });
  const [microLogs, setMicroLogs] = useState([]);
  const [microVoice, setMicroVoice] = useState('TEACHER');
  const [microLevel, setMicroLevel] = useState('Proficient');
  const [microNote, setMicroNote] = useState('');
  const [savingParakh, setSavingParakh] = useState(false);

  // Feature 2: Supportive Attendance Drop-Off Alerts & Register Date
  const [attDate, setAttDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [dropoffAlerts, setDropoffAlerts] = useState([]);

  // Feature 3: School UPI ID & Zero-MDR Dynamic UPI QR Slip
  const [schoolUpiDraft, setSchoolUpiDraft] = useState('');
  const [schoolPayeeDraft, setSchoolPayeeDraft] = useState('');
  const [upiSlipStudent, setUpiSlipStudent] = useState(null);

  // Feature 4: Official Certificates with QR Verification
  const [certificates, setCertificates] = useState([]);
  const [certStuId, setCertStuId] = useState(null);
  const [certType, setCertType] = useState('BONAFIDE');
  const [certPurpose, setCertPurpose] = useState('');
  const [certConduct, setCertConduct] = useState('Good');
  const [certLeavingReason, setCertLeavingReason] = useState('');
  const [previewCert, setPreviewCert] = useState(null);
  const [verifySerialInput, setVerifySerialInput] = useState('');
  const [verifyResult, setVerifyResult] = useState(null);

  // Feature 5: UDISE+ Pre-Flight Validator
  const [udiseReport, setUdiseReport] = useState(null);

  // Feature 6: 1-Tap PTM Slot Scheduler
  const [ptmSlots, setPtmSlots] = useState([]);
  const [ptmDate, setPtmDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [ptmStart, setPtmStart] = useState('10:00');
  const [ptmDuration, setPtmDuration] = useState(10);
  const [ptmRoom, setPtmRoom] = useState('');

  // Feature 7: DPDP Consent & Erasure Vault
  const [dpdpConsentDraft, setDpdpConsentDraft] = useState({ academic: true, whatsapp: true, photos: false, guardian_name: '', consented_on: '' });
  const [savingDpdp, setSavingDpdp] = useState(false);
  const [showDpdpAuditModal, setShowDpdpAuditModal] = useState(false);
  const [dpdpAuditLogs, setDpdpAuditLogs] = useState([]);

  // Role Permissions Manager modal (Management controls Teacher View & Student View)
  const [showPermissionsModal, setShowPermissionsModal] = useState(false);
  const [permModalRole, setPermModalRole] = useState('teacher');
  const [permDraft, setPermDraft] = useState(() => normalizeRolePermissions(null));
  const [savingPerms, setSavingPerms] = useState(false);

  // Management: Teacher Attendance & Confidential Reviews
  const [teachers, setTeachers] = useState([]);
  const [teacherAttDate, setTeacherAttDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [teacherSubTab, setTeacherSubTab] = useState('attendance'); // attendance | reviews
  const [newTeacherEmp, setNewTeacherEmp] = useState('');
  const [newTeacherName, setNewTeacherName] = useState('');
  const [newTeacherSub, setNewTeacherSub] = useState('');
  const [newTeacherClasses, setNewTeacherClasses] = useState('');
  const [newTeacherPhone, setNewTeacherPhone] = useState('');
  const [teacherNotesDraft, setTeacherNotesDraft] = useState({});

  // Confidential Reviews (ONLY fetched & shown in Management view)
  const [teacherReviews, setTeacherReviews] = useState([]);
  const [teacherReviewSummaries, setTeacherReviewSummaries] = useState([]);
  const [reviewFilterTeacherId, setReviewFilterTeacherId] = useState('');
  const [reviewFilterTestId, setReviewFilterTestId] = useState('');

  // Student Post-Exam Feedback state (students submit only — never view reviews)
  const [fbTeacherId, setFbTeacherId] = useState('');
  const [fbTestId, setFbTestId] = useState('');
  const [fbRating, setFbRating] = useState(5);
  const [fbText, setFbText] = useState('');
  const [fbAnon, setFbAnon] = useState(false);
  const [fbSubmitting, setFbSubmitting] = useState(false);
  const [fbSuccessMsg, setFbSuccessMsg] = useState('');
  const [fbErrorMsg, setFbErrorMsg] = useState('');
  const [submittedReviewKeys, setSubmittedReviewKeys] = useState([]);

  // Academic Calendar & Auto-Synced WhatsApp Group
  const [waGroup, setWaGroup] = useState(null);
  const [waGroupNameDraft, setWaGroupNameDraft] = useState('');
  const [waGroupLinkDraft, setWaGroupLinkDraft] = useState('');
  const [waGroupWebhookDraft, setWaGroupWebhookDraft] = useState('');
  const [waGroupAutoRemind, setWaGroupAutoRemind] = useState(true);
  const [showWaMembers, setShowWaMembers] = useState(false);

  const [calendarEvents, setCalendarEvents] = useState([]);
  const [dueCalendarReminders, setDueCalendarReminders] = useState([]);
  const [calendarReminderLogs, setCalendarReminderLogs] = useState([]);
  const [calMonth, setCalMonth] = useState(() => new Date().toISOString().slice(0, 7)); // YYYY-MM
  const [calSelectedDate, setCalSelectedDate] = useState('');
  const [calFilterType, setCalFilterType] = useState('');
  const [editingCalId, setEditingCalId] = useState(null);
  const [calFormScope, setCalFormScope] = useState('CLASS'); // CLASS | ALL
  const [calFormType, setCalFormType] = useState('EXAM');
  const [calFormTitle, setCalFormTitle] = useState('');
  const [calFormDate, setCalFormDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [calFormStart, setCalFormStart] = useState('09:30');
  const [calFormEnd, setCalFormEnd] = useState('');
  const [calFormVenue, setCalFormVenue] = useState('');
  const [calFormDesc, setCalFormDesc] = useState('');
  const [calFormRemindDays, setCalFormRemindDays] = useState(1);
  const [calFormSendNow, setCalFormSendNow] = useState(false);
  const [savingCalEvent, setSavingCalEvent] = useState(false);
  const [calReminderDispatch, setCalReminderDispatch] = useState(null);

  const [showSupportModal, setShowSupportModal] = useState(false);

  // Management Details (Admin & Management ONLY)
  const [mgmtMembers, setMgmtMembers] = useState([]);
  const [selectedMgmtId, setSelectedMgmtId] = useState(null);
  const [mgmtForm, setMgmtForm] = useState(() => emptyMgmtMember(null));
  const [savingMgmt, setSavingMgmt] = useState(false);
  const [mgmtErr, setMgmtErr] = useState('');
  const [mgmtNotice, setMgmtNotice] = useState('');

  // Teacher Details (Admin & Management ONLY; synced across Teacher, Student, Admin & DB)
  const [selectedTeacherId, setSelectedTeacherId] = useState(null);
  const [teacherDetailForm, setTeacherDetailForm] = useState(() => emptyTeacherDetail(null, '5-A'));
  const [savingTeacherDetail, setSavingTeacherDetail] = useState(false);
  const [teacherDetailErr, setTeacherDetailErr] = useState('');
  const [teacherDetailNotice, setTeacherDetailNotice] = useState('');
  const [uploadingPhoto, setUploadingPhoto] = useState(false);

  // Student Attendance Reports subsection (Admin, Management, Teacher)
  const [attendanceSubTab, setAttendanceSubTab] = useState('register'); // register | reports
  const [attRepMode, setAttRepMode] = useState('month'); // month | range
  const [attRepMonth, setAttRepMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [attRepStart, setAttRepStart] = useState(() => new Date().toISOString().slice(0, 8) + '01');
  const [attRepEnd, setAttRepEnd] = useState(() => new Date().toISOString().slice(0, 10));
  const [attRepGrade, setAttRepGrade] = useState('ALL');
  const [attReportData, setAttReportData] = useState(null);
  const [loadingAttReport, setLoadingAttReport] = useState(false);

  // Teacher Attendance Reports under Staff & Reviews (Admin & Management ONLY)
  const [teacherAttViewMode, setTeacherAttViewMode] = useState('daily'); // daily | report
  const [tAttRepMode, setTAttRepMode] = useState('month'); // month | range
  const [tAttRepMonth, setTAttRepMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [tAttRepStart, setTAttRepStart] = useState(() => new Date().toISOString().slice(0, 8) + '01');
  const [tAttRepEnd, setTAttRepEnd] = useState(() => new Date().toISOString().slice(0, 10));
  const [teacherAttReportData, setTeacherAttReportData] = useState(null);
  const [loadingTeacherAttReport, setLoadingTeacherAttReport] = useState(false);

  // Activity Log Status (STRICTLY Admin & Management Only — Tracks Teacher & Student actions)
  const [activityLogs, setActivityLogs] = useState([]);
  const [activityLogSummary, setActivityLogSummary] = useState({ total: 0, teacher_count: 0, student_count: 0, add_count: 0, update_count: 0, entry_count: 0, delete_count: 0 });
  const [activityLogModules, setActivityLogModules] = useState([]);
  const [logFilterRole, setLogFilterRole] = useState('ALL');
  const [logFilterAction, setLogFilterAction] = useState('ALL');
  const [logFilterModule, setLogFilterModule] = useState('ALL');
  const [logFilterSearch, setLogFilterSearch] = useState('');
  const [logFilterStartDate, setLogFilterStartDate] = useState('');
  const [logFilterEndDate, setLogFilterEndDate] = useState('');
  const [loadingActivityLogs, setLoadingActivityLogs] = useState(false);

  // Hierarchical Leave Management (Student -> Teacher -> Management -> Admin)
  const [leaveRequests, setLeaveRequests] = useState([]);
  const [leaveSummary, setLeaveSummary] = useState({ total: 0, pending: 0, recommended: 0, approved: 0, rejected: 0, student_pending: 0, teacher_pending: 0, management_pending: 0 });
  const [leaveUsage, setLeaveUsage] = useState({ CASUAL: 0, SICK: 0, MEDICAL: 0, EARNED: 0, TOTAL: 0 });
  const [leaveQuotas, setLeaveQuotas] = useState({ CASUAL: 12, SICK: 10, MEDICAL: 15, EARNED: 15 });
  const [leaveSubTab, setLeaveSubTab] = useState('queue'); // queue | apply | all
  const [leaveFilterRole, setLeaveFilterRole] = useState('ALL');
  const [leaveFilterStatus, setLeaveFilterStatus] = useState('ALL');
  const [leaveTypeDraft, setLeaveTypeDraft] = useState('CASUAL');
  const [leaveStartDraft, setLeaveStartDraft] = useState(() => new Date().toISOString().slice(0, 10));
  const [leaveEndDraft, setLeaveEndDraft] = useState(() => new Date().toISOString().slice(0, 10));
  const [leaveReasonDraft, setLeaveReasonDraft] = useState('');
  const [leaveSubTeacherId, setLeaveSubTeacherId] = useState('');
  const [leaveHandoverDraft, setLeaveHandoverDraft] = useState('');
  const [leaveAttachNote, setLeaveAttachNote] = useState('');
  const [leaveRemarksMap, setLeaveRemarksMap] = useState({});
  const [leaveFormErr, setLeaveFormErr] = useState('');
  const [leaveFormOk, setLeaveFormOk] = useState('');
  const [savingLeave, setSavingLeave] = useState(false);
  const [loadingLeaves, setLoadingLeaves] = useState(false);
  const [leaveViewerInfo, setLeaveViewerInfo] = useState({ memberId: null, designation: '', tier: 'ADMIN' });
  const [leaveMgmtApplicantId, setLeaveMgmtApplicantId] = useState('');

  // Teacher Weekly Schedule / Timetable (Mon-Sat)
  const [scheduleData, setScheduleData] = useState({
    active_teacher: null,
    teachers: [],
    days: ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'],
    periods: [
      { period_no: 1, start_time: '09:00', end_time: '09:45' },
      { period_no: 2, start_time: '09:45', end_time: '10:30' },
      { period_no: 3, start_time: '10:45', end_time: '11:30' },
      { period_no: 4, start_time: '11:30', end_time: '12:15' },
      { period_no: 5, start_time: '13:00', end_time: '13:45' },
      { period_no: 6, start_time: '13:45', end_time: '14:30' },
      { period_no: 7, start_time: '14:30', end_time: '15:15' },
      { period_no: 8, start_time: '15:15', end_time: '16:00' },
    ],
    today_day: 'MONDAY',
    slots: [],
    substitutions: [],
    summary: { total_slots: 0, teaching_periods: 0, free_periods: 0, today_periods: 0, classes_covered: [], substitution_count: 0 },
  });
  const [scheduleTeacherId, setScheduleTeacherId] = useState('');
  const [scheduleViewMode, setScheduleViewMode] = useState('grid'); // grid | agenda
  const [scheduleFilterDay, setScheduleFilterDay] = useState('ALL');
  const [scheduleSlotForm, setScheduleSlotForm] = useState({
    id: null,
    day_of_week: 'MONDAY',
    period_no: 1,
    start_time: '09:00',
    end_time: '09:45',
    grade: '5-A',
    subject: '',
    room: '',
    slot_type: 'CLASS',
    notes: '',
  });
  const [scheduleErr, setScheduleErr] = useState('');
  const [scheduleOk, setScheduleOk] = useState('');
  const [savingSchedule, setSavingSchedule] = useState(false);
  const [loadingSchedule, setLoadingSchedule] = useState(false);

  const L = I18N[lang] || I18N.en;
  const num = (v) => localizeDigits(v, lang);
  const displayGrade = formatClassLabel(activeGrade, lang);
  const teacherDisplayName = customTeacherName || L.defaultTeacherName;

  const handleLanguageChange = (nextLang) => {
    setLang(nextLang);
    try {
      localStorage.setItem(LANG_STORAGE_KEY, nextLang);
    } catch {
      /* ignore storage restrictions */
    }
  };

  useEffect(() => {
    document.documentElement.lang = lang;
    document.title = (I18N[lang] || I18N.en).pageTitle;
  }, [lang]);

  useEffect(() => {
    window.__shikshaliteRoleView = roleView;
  }, [roleView]);

  useEffect(() => {
    const updateHeaderHeight = () => {
      const hdr = document.querySelector('.sl-header');
      if (hdr) {
        const h = Math.ceil(hdr.getBoundingClientRect().height);
        if (h > 20) document.documentElement.style.setProperty('--sl-header-h', `${h}px`);
      }
    };
    updateHeaderHeight();
    window.addEventListener('resize', updateHeaderHeight);
    let ro = null;
    try {
      const hdr = document.querySelector('.sl-header');
      if (hdr && typeof ResizeObserver !== 'undefined') {
        ro = new ResizeObserver(updateHeaderHeight);
        ro.observe(hdr);
      }
    } catch { /* ignore */ }
    return () => {
      window.removeEventListener('resize', updateHeaderHeight);
      if (ro) ro.disconnect();
    };
  }, [authSession, roleView, lang, activeSchoolId]);

  const schoolQuery = (sid = activeSchoolId) => (sid != null ? `school_id=${sid}` : '');

  const fetchSchools = async (sessionOverride = authSession) => {
    try {
      const res = await fetch('/api/v1/schools');
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data) && data.length > 0) {
        setSchools(data);
        const lockedSid = (sessionOverride && sessionOverride.role !== 'admin' && sessionOverride.school_id != null)
          ? String(sessionOverride.school_id)
          : null;
        const lockedMatched = lockedSid && data.find((s) => String(s.id) === lockedSid);
        const urlParams = new URLSearchParams(window.location.search);
        const urlSid = urlParams.get('school_id');
        const urlSlug = extractOrgSlugFromPath(window.location.pathname) || (urlParams.get('school') || '').trim().toLowerCase();
        const urlMatched = (urlSid && data.find((s) => String(s.id) === String(urlSid)))
          || (urlSlug && data.find((s) => String(s.slug || '').toLowerCase() === urlSlug));
        const defaultSchool = data.find((s) => s.is_default) || data[0];
        setActiveSchoolId((prev) => {
          if (lockedMatched) return lockedMatched.id;
          if (urlMatched) return urlMatched.id;
          if (prev != null && data.some((s) => s.id === prev)) return prev;
          return defaultSchool.id;
        });
      }
    } catch (e) {
      console.error('Failed to load schools:', e);
    }
  };

  const fetchClasses = async (sid = activeSchoolId) => {
    try {
      const qs = sid != null ? `?school_id=${sid}` : '';
      const res = await fetch(`/api/v1/classes${qs}`);
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data) && data.length > 0) {
        setClasses(data);
        if (!isStudentSession) {
          setActiveGrade((curr) => (data.some((c) => c.label === curr) ? curr : data[0].label));
        }
      }
    } catch (e) {
      console.error('Failed to load classes:', e);
    }
  };

  const fetchClassData = async (grade = activeGrade, testId = activeTestId, view = roleView, sid = activeSchoolId) => {
    setLoading(true);
    try {
      const baseParams = new URLSearchParams({ grade });
      if (sid != null) baseParams.set('school_id', String(sid));

      const feeParams = new URLSearchParams({ include_all: 'true' });
      if (sid != null) feeParams.set('school_id', String(sid));

      const teacherParams = new URLSearchParams({ att_date: teacherAttDate, view });
      if (sid != null) teacherParams.set('school_id', String(sid));
      const canLoadMgmt = Boolean(authSession && (authSession.role === 'admin' || authSession.role === 'management'));

      const [stuRes, repRes, diaryRes, noticeRes, feeRes, dropRes, certRes, udiseRes, ptmRes, teachRes, revRes, waGrpRes, calRes, mgmtRes] = await Promise.all([
        fetch(`/api/v1/students?${baseParams.toString()}&view=${view}`),
        fetch(`/api/v1/reports?${baseParams.toString()}&view=${view}${testId ? `&test_id=${testId}` : ''}`),
        fetch(`/api/v1/diary?${baseParams.toString()}`),
        fetch(`/api/v1/notices?${baseParams.toString()}`),
        fetch(`/api/v1/fee-structure?${feeParams.toString()}`),
        fetch(`/api/v1/attendance/dropoff-alerts?${baseParams.toString()}`).catch(() => ({ ok: false })),
        fetch(`/api/v1/certificates?${baseParams.toString()}`).catch(() => ({ ok: false })),
        fetch(`/api/v1/export/udise/validate?${baseParams.toString()}`).catch(() => ({ ok: false })),
        fetch(`/api/v1/ptm-slots?${baseParams.toString()}`).catch(() => ({ ok: false })),
        fetch(`/api/v1/teachers?${teacherParams.toString()}`).catch(() => ({ ok: false })),
        view === 'management' && canLoadMgmt
          ? fetch(`/api/v1/teacher-reviews?${sid != null ? `school_id=${sid}&` : ''}view=management`).catch(() => ({ ok: false }))
          : Promise.resolve({ ok: false }),
        view === 'management' && canLoadMgmt
          ? fetch(`/api/v1/whatsapp-groups?${baseParams.toString()}&view=management`).catch(() => ({ ok: false }))
          : Promise.resolve({ ok: false }),
        fetch(`/api/v1/calendar/events?${baseParams.toString()}`).catch(() => ({ ok: false })),
        canLoadMgmt
          ? fetch(`/api/v1/management-details${sid != null ? `?school_id=${sid}` : ''}`).catch(() => ({ ok: false }))
          : Promise.resolve({ ok: false }),
      ]);

      if (stuRes.ok) {
        const sData = await stuRes.json();
        const list = Array.isArray(sData) ? sData : [];
        setStudents(list);
        if (list.length > 0) {
          setSelectedReportStuId((prev) => (list.some((x) => x.id === prev) ? prev : list[0].id));
          setSelectedHpcStuId((prev) => (list.some((x) => x.id === prev) ? prev : list[0].id));
          setSelectedDetailStuId((prev) => (list.some((x) => x.id === prev) ? prev : list[0].id));
          setCertStuId((prev) => (list.some((x) => x.id === prev) ? prev : list[0].id));
        } else {
          setSelectedReportStuId(null);
          setSelectedHpcStuId(null);
          setSelectedDetailStuId(null);
        }
      }

      if (repRes.ok) {
        const rData = await repRes.json();
        setTests(rData.tests || []);
        setSubjects(rData.subjects || []);
        const resolvedId = rData.active_test ? rData.active_test.id : null;
        setActiveTestId(resolvedId);
        const map = {};
        (rData.reports || []).forEach((r) => { map[r.student_id] = r; });
        setReportsByStudent(map);
      }

      if (diaryRes.ok) {
        const dData = await diaryRes.json();
        setDiaryEntries(Array.isArray(dData) ? dData : []);
      }

      if (noticeRes.ok) {
        const nData = await noticeRes.json();
        setNotices(Array.isArray(nData) ? nData : []);
      }

      if (feeRes.ok) {
        const fData = await feeRes.json();
        setFeeStructure(Array.isArray(fData) ? fData : []);
      }
      if (dropRes.ok) {
        const drData = await dropRes.json();
        setDropoffAlerts(Array.isArray(drData.alerts) ? drData.alerts : []);
      }
      if (certRes.ok) {
        const cData = await certRes.json();
        setCertificates(Array.isArray(cData) ? cData : []);
      }
      if (udiseRes.ok) {
        const uData = await udiseRes.json();
        setUdiseReport(uData);
      }
      if (ptmRes.ok) {
        const pData = await ptmRes.json();
        setPtmSlots(Array.isArray(pData) ? pData : []);
      }
      if (teachRes.ok) {
        const tData = await teachRes.json();
        const tList = Array.isArray(tData) ? tData : [];
        setTeachers(tList);
        const notesMap = {};
        tList.forEach((t) => { notesMap[t.id] = t.date_note || ''; });
        setTeacherNotesDraft(notesMap);
        if (tList.length > 0) {
          setFbTeacherId((prev) => (prev && tList.some((x) => String(x.id) === String(prev)) ? prev : String(tList[0].id)));
        }
      }
      if (view === 'management' && revRes.ok) {
        const rvData = await revRes.json();
        setTeacherReviews(Array.isArray(rvData.reviews) ? rvData.reviews : []);
        setTeacherReviewSummaries(Array.isArray(rvData.teacher_summaries) ? rvData.teacher_summaries : []);
      } else if (view !== 'management') {
        setTeacherReviews([]);
        setTeacherReviewSummaries([]);
      }
      if (view === 'management' && waGrpRes.ok) {
        const wgData = await waGrpRes.json();
        const ag = wgData.active_group || null;
        setWaGroup(ag);
        if (ag) {
          setWaGroupNameDraft(ag.group_name || '');
          setWaGroupLinkDraft(ag.invite_link || '');
          setWaGroupWebhookDraft(ag.webhook_url || '');
          setWaGroupAutoRemind(ag.auto_remind_enabled !== false);
        }
      } else if (view !== 'management') {
        setWaGroup(null);
      }
      if (calRes.ok) {
        const cData = await calRes.json();
        setCalendarEvents(Array.isArray(cData.events) ? cData.events : []);
        setDueCalendarReminders(Array.isArray(cData.due_reminders) ? cData.due_reminders : []);
        setCalendarReminderLogs(Array.isArray(cData.reminder_logs) ? cData.reminder_logs : []);
      }
      if (mgmtRes && mgmtRes.ok) {
        const mData = await mgmtRes.json();
        const mList = Array.isArray(mData) ? mData : [];
        setMgmtMembers(mList);
        if (mList.length > 0) {
          setSelectedMgmtId((prev) => (mList.some((x) => x.id === prev) ? prev : mList[0].id));
        }
      }
    } catch (e) {
      console.error('Failed to load class data:', e);
    } finally {
      setLoading(false);
    }
  };

  const getLoginPageUrl = (roleHint, slugOverride = '') => {
    const r = ['admin', 'management', 'teacher', 'student'].includes(String(roleHint || '').toLowerCase())
      ? String(roleHint).toLowerCase()
      : 'management';
    const targetSuffix = IS_VITE_DEV ? '?target=app' : '';
    if (r === 'admin') return `/login/admin${targetSuffix}`;
    let slug = slugOverride || extractOrgSlugFromPath(window.location.pathname) || INITIAL_URL_AUTH.orgSlug || authSession?.school_slug || authSession?.meta?.school_slug || '';
    if (!slug) {
      try {
        const raw = localStorage.getItem(AUTH_STORAGE_KEY);
        const parsed = raw ? JSON.parse(raw) : null;
        slug = parsed?.school_slug || parsed?.meta?.school_slug || '';
      } catch {
        /* ignore */
      }
    }
    return slug ? `/${slug}/login/${r}${targetSuffix}` : `/login/${r}${targetSuffix}`;
  };

  useEffect(() => {
    let cancelled = false;
    const verifySession = async () => {
      setAuthError('');
      const params = new URLSearchParams(window.location.search);
      const urlTok = (params.get('auth_token') || '').trim() || INITIAL_URL_AUTH.token || (sessionStorage.getItem(PENDING_TOKEN_KEY) || '').trim();
      const urlRoleHint = (params.get('role') || '').trim().toLowerCase() || INITIAL_URL_AUTH.roleHint;
      let token = urlTok;
      let cachedSession = null;

      try {
        const raw = localStorage.getItem(AUTH_STORAGE_KEY);
        if (raw) {
          cachedSession = JSON.parse(raw);
          if (!token && cachedSession?.token) token = String(cachedSession.token);
        }
      } catch {
        /* ignore */
      }

      const fallbackRole = urlRoleHint || cachedSession?.role || 'management';
      if (!token) {
        if (/^\/([^/]+\/)?login(\/|$)/i.test(window.location.pathname)) {
          setAuthError('Vite dev proxy is not active yet. Copy frontend/vite.config.js and restart "npm run dev -- --host" (or run start_no_port.bat and open http://localhost/login/management).');
          setAuthChecking(false);
          return;
        }
        window.location.replace(getLoginPageUrl(fallbackRole));
        return;
      }

      try {
        const res = await fetch(`${API_BASE}/auth/me`, {
          cache: 'no-store',
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.status === 401 || res.status === 403) {
          localStorage.removeItem(AUTH_STORAGE_KEY);
          sessionStorage.removeItem(PENDING_TOKEN_KEY);
          window.location.replace(getLoginPageUrl(fallbackRole));
          return;
        }
        const contentType = (res.headers.get('content-type') || '').toLowerCase();
        if (!res.ok || !contentType.includes('application/json')) {
          throw new Error(`Unexpected response from ${API_BASE}/auth/me (HTTP ${res.status})`);
        }
        const session = await res.json();
        // Save session & clean auth_token from URL BEFORE checking `cancelled` so StrictMode Mount 2 always sees it
        localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(session));
        sessionStorage.removeItem(PENDING_TOKEN_KEY);
        if (params.has('auth_token')) {
          params.delete('auth_token');
          const qs = params.toString();
          window.history.replaceState({}, '', window.location.pathname + (qs ? `?${qs}` : '') + window.location.hash);
        }
        // Step 3 & Step 4: Verify /:orgSlug/dashboard membership on backend before rendering
        const routeSlug = extractOrgSlugFromPath(window.location.pathname) || INITIAL_URL_AUTH.orgSlug;
        let verifiedSlugSchool = null;
        if (routeSlug) {
          const slugRes = await fetch(`${API_BASE}/schools/by-slug/${encodeURIComponent(routeSlug)}`, {
            cache: 'no-store',
            headers: { Authorization: `Bearer ${token}` },
          });
          if (slugRes.status === 403) {
            const errBody = await slugRes.json().catch(() => ({}));
            const det = errBody?.detail || {};
            const ownSlug = (typeof det === 'object' && det.redirect_slug) || session.school_slug || session.meta?.school_slug || '';
            if (ownSlug) {
              const suffix = window.location.pathname.endsWith('/app') ? '/app' : '/dashboard';
              window.location.replace(`/${ownSlug}${suffix}`);
              return;
            }
            window.location.replace(getLoginPageUrl(session.role || fallbackRole));
            return;
          }
          if (slugRes.status === 404) {
            const ownSlug = session.school_slug || session.meta?.school_slug || '';
            if (ownSlug) {
              const suffix = window.location.pathname.endsWith('/app') ? '/app' : '/dashboard';
              window.location.replace(`/${ownSlug}${suffix}`);
              return;
            }
          }
          if (slugRes.ok) {
            verifiedSlugSchool = await slugRes.json();
            session.school_id = verifiedSlugSchool.id;
            session.school_slug = verifiedSlugSchool.slug;
            session.school_name = verifiedSlugSchool.short_name;
            localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(session));
          }
        } else if (session.school_slug || session.meta?.school_slug) {
          const ownSlug = session.school_slug || session.meta?.school_slug;
          const suffix = window.location.pathname.startsWith('/app') ? '/app' : '/dashboard';
          window.history.replaceState({}, '', `/${ownSlug}${suffix}${window.location.search}`);
        }

        if (cancelled) return;
        setAuthSession(session);
        if (session.role === 'admin' || session.role === 'management') {
          const nextRole = ['management', 'teacher', 'student'].includes(urlRoleHint) ? urlRoleHint : 'management';
          setRoleView(nextRole);
        } else {
          setRoleView(session.role);
        }
        if (verifiedSlugSchool) {
          setActiveSchoolId(verifiedSlugSchool.id);
        } else if (session.school_id != null && session.role !== 'admin') {
          setActiveSchoolId(session.school_id);
        }
        if (session.role === 'student') {
          const sGrade = session.grade || session.meta?.grade || params.get('grade') || INITIAL_URL_AUTH.gradeHint;
          if (sGrade) setActiveGrade(sGrade);
          const sid = session.meta?.student_id || session.subject_id;
          if (sid) {
            setSelectedReportStuId(sid);
            setSelectedHpcStuId(sid);
            setSelectedDetailStuId(sid);
          }
        }
        setAuthChecking(false);
        fetchSchools(session);
      } catch (err) {
        if ((!urlTok || cachedSession?.token === urlTok) && cachedSession && cachedSession.role && (!cachedSession.expires_at || Date.parse(cachedSession.expires_at) > Date.now())) {
          if (cancelled) return;
          setAuthSession(cachedSession);
          setRoleView(cachedSession.role === 'admin' ? 'management' : cachedSession.role);
          if (cachedSession.school_id != null && cachedSession.role !== 'admin') {
            setActiveSchoolId(cachedSession.school_id);
          }
          setAuthChecking(false);
          fetchSchools(cachedSession);
          return;
        }
        if (cancelled) return;
        setAuthError(err?.message || `Could not reach backend at ${API_BASE}/auth/me. Make sure FastAPI is running on port 8000.`);
        setAuthChecking(false);
      }
    };
    verifySession();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    const tick = () => setNow(new Date());
    const id = setInterval(() => {
      if (!document.hidden) tick();
    }, 15000);
    const onVis = () => {
      if (!document.hidden) tick();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  useEffect(() => {
    if (!authSession) return;
    fetchClasses(activeSchoolId);
  }, [activeSchoolId, authSession]);

  const broadcastClassroomSync = (detail = {}) => {
    try {
      const ch = new BroadcastChannel('shikshalite_sync');
      ch.postMessage({ type: 'CLASSROOM_SYNC', ts: Date.now(), ...detail });
      ch.close();
    } catch {
      /* BroadcastChannel unavailable */
    }
  };

  useEffect(() => {
    if (!authSession) return;
    fetchClassData(activeGrade, null, roleView, activeSchoolId);
  }, [activeGrade, roleView, activeSchoolId, authSession]);

  // Dynamic classroom & roster synchronization across Admin, Management, Teacher, and Student views
  useEffect(() => {
    if (!authSession) return;
    let ch = null;

    const syncLiveClassroom = async () => {
      if (document.hidden || savingDetails || savingReport || savingMgmt || savingTeacherDetail || editingStudent || showAddDetailModal) return;
      try {
        const res = await fetch('/api/v1/auth/me', { cache: 'no-store' });
        if (res.ok) {
          const fresh = await res.json();
          const changedSession = (
            fresh.display_name !== authSession.display_name
            || (fresh.photo_data || '') !== (authSession.photo_data || '')
            || JSON.stringify(fresh.meta || {}) !== JSON.stringify(authSession.meta || {})
          );
          if (changedSession) {
            localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(fresh));
            setAuthSession(fresh);
          }
          if (fresh.role === 'student') {
            const liveGrade = fresh.grade || fresh.meta?.grade;
            if (liveGrade && liveGrade !== activeGrade) {
              localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(fresh));
              setAuthSession(fresh);
              setActiveGrade(liveGrade);
              return;
            }
          }
        }
      } catch {
        /* ignore transient offline error */
      }
      if (authSession.role !== 'student') {
        fetchClasses(activeSchoolId);
      }
      fetchClassData(activeGrade, activeTestId, roleView, activeSchoolId);
      if (canView('schedule') && !savingSchedule && (activeTab === 'schedule' || activeTab === 'home')) {
        fetchWeeklySchedule({ silent: true });
      }
    };

    try {
      ch = new BroadcastChannel('shikshalite_sync');
      ch.onmessage = () => syncLiveClassroom();
    } catch {
      /* ignore */
    }

    let es = null;
    let rtTimer = null;
    if (authSession?.token && typeof EventSource !== 'undefined') {
      try {
        es = new EventSource(`${API_BASE}/realtime/stream?token=${encodeURIComponent(authSession.token)}`);
        es.addEventListener('connected', () => setRealtimeConnected(true));
        es.addEventListener('sync', () => {
          clearTimeout(rtTimer);
          rtTimer = setTimeout(() => {
            if (document.hidden) return;
            fetchSchools(authSession);
            syncLiveClassroom();
            if (activeTab === 'leaves' || activeTab === 'home') fetchLeaves();
            if (activeTab === 'log_status' && canManageStaffDetails) fetchActivityLogs();
          }, 250);
        });
        es.onerror = () => setRealtimeConnected(false);
      } catch {
        setRealtimeConnected(false);
      }
    }

    const intervalId = setInterval(syncLiveClassroom, 15000);
    const onFocus = () => syncLiveClassroom();
    window.addEventListener('focus', onFocus);

    return () => {
      clearTimeout(rtTimer);
      clearInterval(intervalId);
      window.removeEventListener('focus', onFocus);
      if (ch) ch.close();
      if (es) {
        try { es.close(); } catch { /* ignore */ }
      }
    };
  }, [authSession, activeSchoolId, activeGrade, activeTestId, roleView, activeTab, scheduleTeacherId, savingSchedule, savingDetails, savingReport, editingStudent, showAddDetailModal]);

  useEffect(() => {
    if (!selectedReportStuId) return;
    const rep = reportsByStudent[selectedReportStuId];
    const draft = {};
    subjects.forEach((sub) => {
      const existing = rep?.subjects?.find((x) => x.subject_id === sub.id);
      draft[sub.id] = {
        obtained: existing && existing.obtained_marks != null ? String(existing.obtained_marks) : '',
        total: existing && existing.total_marks != null ? String(existing.total_marks) : String(sub.default_total_marks ?? 100),
      };
    });
    setMarkDraft(draft);
    setRemarkDraft(rep?.remark || '');
    setReportError('');
  }, [selectedReportStuId, reportsByStudent, subjects]);

  useEffect(() => {
    const stu = students.find((s) => s.id === selectedDetailStuId) || students[0] || null;
    if (!stu) return;
    setDetailForm(emptyStudentDetails(stu, activeGrade));
    setDpdpConsentDraft({
      academic: stu.dpdp_consent?.academic ?? true,
      whatsapp: stu.dpdp_consent?.whatsapp ?? true,
      photos: stu.dpdp_consent?.photos ?? false,
      guardian_name: stu.dpdp_consent?.guardian_name || stu.father_name || stu.mother_name || stu.guardian_name || '',
      consented_on: stu.dpdp_consent?.consented_on || '',
    });
    setDetailError('');
    setDetailSavedNotice('');
  }, [selectedDetailStuId, students, activeGrade]);

  useEffect(() => {
    const sc = schools.find((s) => s.id === activeSchoolId);
    if (sc) {
      setSchoolUpiDraft(sc.upi_id || '');
      setSchoolPayeeDraft(sc.upi_payee_name || sc.short_name || '');
    }
  }, [schools, activeSchoolId]);

  useEffect(() => {
    if (!selectedHpcStuId) { setMicroLogs([]); return; }
    fetch(`/api/v1/students/${selectedHpcStuId}/parakh`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d) return;
        if (d.parakh_voices) setParakhVoices(d.parakh_voices);
        setMicroLogs(Array.isArray(d.micro_logs) ? d.micro_logs : []);
      })
      .catch(() => {});
  }, [selectedHpcStuId, students]);

  const activeSchool = schools.find((s) => s.id === activeSchoolId) || {
    name: L.defaultSchoolName,
    short_name: L.defaultSchoolName,
    udise: '29200104502',
    address: '',
  };
  const activeSchoolName = formatSchoolField(activeSchool, 'name', lang);
  const activeSchoolShort = formatSchoolField(activeSchool, 'short_name', lang);
  const activeSchoolAddress = formatSchoolField(activeSchool, 'address', lang);

  const activePermissions = normalizeRolePermissions(activeSchool.role_permissions);
  const uiPrefs = {
    scrollable_sidebar: activeSchool?.ui_preferences?.scrollable_sidebar !== false,
    hide_active_class_in_leaves: activeSchool?.ui_preferences?.hide_active_class_in_leaves !== false,
    hide_active_class_in_schedule: activeSchool?.ui_preferences?.hide_active_class_in_schedule !== false,
    hide_active_class_all_views: Boolean(activeSchool?.ui_preferences?.hide_active_class_all_views),
  };
  const schoolFeatureAccess = activeSchool.feature_access || { platforms: { app: true, prototype: true, main_system: true, database: true }, modules: {} };
  const isAppAccessGranted = (activeSchool.status || 'ACTIVE') === 'ACTIVE'
    && schoolFeatureAccess?.platforms?.app !== false
    && schoolFeatureAccess?.platforms?.main_system !== false;
  const isModuleGrantedByAdmin = (sec) => schoolFeatureAccess?.modules?.[sec] !== false;
  const isMgmt = roleView === 'management';
  const isAdminOrMgmtSession = Boolean(authSession && (authSession.role === 'admin' || authSession.role === 'management'));
  const canManageStaffDetails = isAdminOrMgmtSession && isMgmt;
  const canUploadStudentPhoto = Boolean(authSession && ['admin', 'management', 'teacher'].includes(authSession.role) && !isStudentView);
  const canViewAttendanceReports = Boolean(authSession && ['admin', 'management', 'teacher'].includes(authSession.role) && !isStudentView);

  const sectionLevel = (sec) => {
    if (sec === 'management_details' || sec === 'teacher_details' || sec === 'log_status') return canManageStaffDetails ? 'edit' : 'none';
    if (!isModuleGrantedByAdmin(sec)) return 'none';
    if (sec === 'teachers') return canManageStaffDetails ? 'edit' : 'none';
    if (sec === 'exam_feedback') return roleView === 'student' ? 'edit' : 'none';
    return isMgmt ? 'edit' : (activePermissions[roleView]?.sections?.[sec] || 'none');
  };
  const canView = (sec) => {
    if (sec === 'management_details' || sec === 'teacher_details' || sec === 'log_status') return canManageStaffDetails;
    if (!isModuleGrantedByAdmin(sec)) return false;
    if (sec === 'teachers') return canManageStaffDetails;
    if (sec === 'exam_feedback') return roleView === 'student';
    return isMgmt || sectionLevel(sec) !== 'none';
  };
  const canEdit = (sec) => isMgmt || sectionLevel(sec) === 'edit';
  const canField = (fld) => isMgmt || Boolean(activePermissions[roleView]?.details_fields?.[fld]);
  const canFeature = (feat) => isMgmt || Boolean(activePermissions[roleView]?.features?.[feat]);

  useEffect(() => {
    const params = new URLSearchParams({ att_date: teacherAttDate });
    if (activeSchoolId != null) params.set('school_id', String(activeSchoolId));
    fetch(`/api/v1/teachers?${params.toString()}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((tData) => {
        if (!Array.isArray(tData)) return;
        setTeachers(tData);
        const notesMap = {};
        tData.forEach((t) => { notesMap[t.id] = t.date_note || ''; });
        setTeacherNotesDraft(notesMap);
      })
      .catch(() => {});
  }, [teacherAttDate, activeSchoolId]);

  useEffect(() => {
    if (roleView !== 'student' || !selectedReportStuId) {
      setSubmittedReviewKeys([]);
      return;
    }
    const p = new URLSearchParams({ grade: activeGrade, student_id: String(selectedReportStuId) });
    if (activeSchoolId != null) p.set('school_id', String(activeSchoolId));
    fetch(`/api/v1/teacher-reviews/submitted?${p.toString()}`)
      .then((r) => (r.ok ? r.json() : []))
      .then((d) => setSubmittedReviewKeys(Array.isArray(d) ? d : []))
      .catch(() => {});
  }, [roleView, selectedReportStuId, activeGrade, activeSchoolId]);

  useEffect(() => {
    if (activeTestId != null) {
      setFbTestId((prev) => (prev && tests.some((t) => String(t.id) === String(prev)) ? prev : String(activeTestId)));
    }
  }, [activeTestId, tests]);

  useEffect(() => {
    if (activeTab !== 'home' && !canView(activeTab)) {
      setActiveTab('home');
    }
  }, [roleView, activeSchoolId, schools, activeTab]);

  useEffect(() => {
    const m = mgmtMembers.find((x) => x.id === selectedMgmtId) || mgmtMembers[0] || null;
    if (m) {
      setMgmtForm(emptyMgmtMember(m));
      setMgmtErr('');
    }
  }, [selectedMgmtId, mgmtMembers]);

  useEffect(() => {
    if (teachers.length > 0 && !teachers.some((t) => t.id === selectedTeacherId)) {
      setSelectedTeacherId(teachers[0].id);
    }
    const tr = teachers.find((t) => t.id === selectedTeacherId) || teachers[0] || null;
    if (tr && teacherDetailForm.id !== null) {
      setTeacherDetailForm(emptyTeacherDetail(tr, activeGrade));
    } else if (tr && !teacherDetailForm.full_name && teacherDetailForm.id === null) {
      setTeacherDetailForm(emptyTeacherDetail(tr, activeGrade));
    }
  }, [selectedTeacherId, teachers]);

  const fetchStudentAttendanceReport = async (
    mode = attRepMode,
    monthVal = attRepMonth,
    sVal = attRepStart,
    eVal = attRepEnd,
    gVal = attRepGrade,
    sid = activeSchoolId,
  ) => {
    if (!canViewAttendanceReports) return;
    setLoadingAttReport(true);
    try {
      const p = new URLSearchParams({ grade: gVal || 'ALL' });
      if (sid != null) p.set('school_id', String(sid));
      if (mode === 'range') {
        p.set('start_date', sVal);
        p.set('end_date', eVal);
      } else {
        p.set('month', monthVal);
      }
      const res = await fetch(`/api/v1/attendance/reports?${p.toString()}`);
      if (res.ok) setAttReportData(await res.json());
    } finally {
      setLoadingAttReport(false);
    }
  };

  const fetchTeacherAttendanceReport = async (
    mode = tAttRepMode,
    monthVal = tAttRepMonth,
    sVal = tAttRepStart,
    eVal = tAttRepEnd,
    sid = activeSchoolId,
  ) => {
    if (!canManageStaffDetails) return;
    setLoadingTeacherAttReport(true);
    try {
      const p = new URLSearchParams();
      if (sid != null) p.set('school_id', String(sid));
      if (mode === 'range') {
        p.set('start_date', sVal);
        p.set('end_date', eVal);
      } else {
        p.set('month', monthVal);
      }
      const res = await fetch(`/api/v1/teachers/attendance-reports?${p.toString()}`);
      if (res.ok) setTeacherAttReportData(await res.json());
    } finally {
      setLoadingTeacherAttReport(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'attendance' && attendanceSubTab === 'reports' && canViewAttendanceReports) {
      fetchStudentAttendanceReport();
    }
  }, [activeTab, attendanceSubTab, attRepMode, attRepMonth, attRepStart, attRepEnd, attRepGrade, activeSchoolId]);

  useEffect(() => {
    if (activeTab === 'teachers' && teacherSubTab === 'attendance' && teacherAttViewMode === 'report' && canManageStaffDetails) {
      fetchTeacherAttendanceReport();
    }
  }, [activeTab, teacherSubTab, teacherAttViewMode, tAttRepMode, tAttRepMonth, tAttRepStart, tAttRepEnd, activeSchoolId]);

  const fetchActivityLogs = async (overrides = {}) => {
    if (!canManageStaffDetails) return;
    setLoadingActivityLogs(true);
    try {
      const p = new URLSearchParams();
      const sid = overrides.school_id !== undefined ? overrides.school_id : activeSchoolId;
      if (sid != null) p.set('school_id', String(sid));
      const rRole = overrides.actor_role !== undefined ? overrides.actor_role : logFilterRole;
      const rAct = overrides.action_type !== undefined ? overrides.action_type : logFilterAction;
      const rMod = overrides.module !== undefined ? overrides.module : logFilterModule;
      const rQ = overrides.search !== undefined ? overrides.search : logFilterSearch;
      const rS = overrides.start_date !== undefined ? overrides.start_date : logFilterStartDate;
      const rE = overrides.end_date !== undefined ? overrides.end_date : logFilterEndDate;
      if (rRole && rRole !== 'ALL') p.set('actor_role', rRole);
      if (rAct && rAct !== 'ALL') p.set('action_type', rAct);
      if (rMod && rMod !== 'ALL') p.set('module', rMod);
      if (rQ && rQ.trim()) p.set('search', rQ.trim());
      if (rS) p.set('start_date', rS);
      if (rE) p.set('end_date', rE);
      const res = await fetch(`/api/v1/activity-logs?${p.toString()}`);
      if (res.ok) {
        const data = await res.json();
        setActivityLogs(Array.isArray(data.logs) ? data.logs : []);
        if (data.summary) setActivityLogSummary(data.summary);
        if (Array.isArray(data.modules)) setActivityLogModules(data.modules);
      }
    } catch (_) {
      /* ignore transient fetch error */
    } finally {
      setLoadingActivityLogs(false);
    }
  };

  useEffect(() => {
    if (canManageStaffDetails && (activeTab === 'log_status' || activeTab === 'home')) {
      fetchActivityLogs();
    }
  }, [activeTab, activeSchoolId, canManageStaffDetails, logFilterRole, logFilterAction, logFilterModule, logFilterStartDate, logFilterEndDate]);

  const fetchLeaves = async (overrides = {}) => {
    if (!authSession) return;
    setLoadingLeaves(true);
    try {
      const p = new URLSearchParams({ view: roleView });
      const sid = overrides.school_id !== undefined ? overrides.school_id : activeSchoolId;
      if (sid != null) p.set('school_id', String(sid));
      const fRole = overrides.applicant_role !== undefined ? overrides.applicant_role : leaveFilterRole;
      const fSt = overrides.status !== undefined ? overrides.status : leaveFilterStatus;
      if (fRole && fRole !== 'ALL') p.set('applicant_role', fRole);
      if (fSt && fSt !== 'ALL') p.set('status', fSt);
      const res = await fetch(`/api/v1/leaves?${p.toString()}`);
      if (res.ok) {
        const data = await res.json();
        setLeaveRequests(Array.isArray(data.leaves) ? data.leaves : []);
        if (data.summary) setLeaveSummary(data.summary);
        if (data.my_usage) setLeaveUsage(data.my_usage);
        if (data.quotas) setLeaveQuotas(data.quotas);
        setLeaveViewerInfo({
          memberId: data.viewer_member_id ?? null,
          designation: data.viewer_designation || '',
          tier: data.viewer_tier || (authSession?.role === 'admin' ? 'ADMIN' : 'PRINCIPAL'),
        });
        if (!leaveMgmtApplicantId && data.viewer_member_id) {
          setLeaveMgmtApplicantId(String(data.viewer_member_id));
        }
      }
    } catch (_) {
      /* ignore transient fetch error */
    } finally {
      setLoadingLeaves(false);
    }
  };

  useEffect(() => {
    if (authSession && (activeTab === 'leaves' || activeTab === 'home')) {
      fetchLeaves();
    }
  }, [activeTab, activeSchoolId, roleView, authSession, leaveFilterRole, leaveFilterStatus]);

  const handleSubmitLeave = async (e) => {
    e.preventDefault();
    setLeaveFormErr('');
    setLeaveFormOk('');
    if (!leaveReasonDraft.trim() || leaveReasonDraft.trim().length < 3) {
      return setLeaveFormErr('Please enter a reason for leave (min 3 characters).');
    }
    setSavingLeave(true);
    try {
      const appRole = roleView === 'student' ? 'student' : roleView === 'teacher' ? 'teacher' : 'management';
      const stuForLeave = appRole === 'student' ? (ownStudent || students[0] || null) : null;
      const teacherForLeave = appRole === 'teacher'
        ? (teachers.find((t) => Number(t.id) === Number(authSession?.subject_id || authSession?.meta?.teacher_id)) || teachers[0] || null)
        : null;
      const mgmtForLeave = appRole === 'management'
        ? (mgmtMembers.find((m) => String(m.id) === String(leaveMgmtApplicantId || leaveViewerInfo.memberId || authSession?.subject_id)) || mgmtMembers[0] || null)
        : null;
      const body = {
        school_id: activeSchoolId,
        applicant_role: appRole,
        applicant_id: appRole === 'student' ? stuForLeave?.id : appRole === 'teacher' ? teacherForLeave?.id : (mgmtForLeave?.id ?? null),
        applicant_name: appRole === 'student' ? (stuForLeave?.full_name || authSession?.display_name || '') : appRole === 'teacher' ? (teacherForLeave?.full_name || authSession?.display_name || '') : (mgmtForLeave?.full_name || authSession?.display_name || 'School Management'),
        applicant_designation: appRole === 'management' ? (mgmtForLeave?.designation || leaveViewerInfo.designation || 'Management Staff') : '',
        grade: appRole === 'student' ? (stuForLeave?.grade || activeGrade) : (teacherForLeave?.primary_class_section || activeGrade),
        leave_type: leaveTypeDraft,
        start_date: leaveStartDraft,
        end_date: leaveEndDraft,
        reason: leaveReasonDraft.trim(),
        substitute_teacher_id: leaveSubTeacherId ? Number(leaveSubTeacherId) : null,
        handover_to: leaveHandoverDraft.trim(),
        attachment_note: leaveAttachNote.trim(),
      };
      const res = await fetch('/api/v1/leaves', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return setLeaveFormErr(data.detail || 'Could not submit leave request.');
      setLeaveReasonDraft('');
      setLeaveAttachNote('');
      setLeaveHandoverDraft('');
      setLeaveSubTeacherId('');
      setLeaveFormOk(`Leave request submitted (${data.total_days} day${data.total_days === 1 ? '' : 's'}) — routed to ${String(data.approval_stage || '').replace('L1_TEACHER', 'Class Teacher (L1)').replace('L2_PRINCIPAL_VP', 'Principal / Vice Principal (L2)').replace('L2_PRINCIPAL', 'Principal (L2)').replace('L2_MANAGEMENT', 'Principal / Vice Principal (L2)').replace('L3_ADMIN', 'Main Admin Team (L3)')}.`);
      broadcastClassroomSync({ type: 'LEAVE_SYNC', school_id: activeSchoolId });
      await fetchLeaves();
      setTimeout(() => setLeaveFormOk(''), 4500);
    } finally {
      setSavingLeave(false);
    }
  };

  const handleLeaveAction = async (leaveId, action) => {
    const remarks = (leaveRemarksMap[leaveId] || '').trim();
    const res = await fetch(`/api/v1/leaves/${leaveId}/action`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, remarks }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      alert(data.detail || 'Could not update leave request.');
      return;
    }
    setLeaveRemarksMap((prev) => ({ ...prev, [leaveId]: '' }));
    broadcastClassroomSync({ type: 'LEAVE_SYNC', school_id: activeSchoolId });
    await fetchLeaves();
    if (action === 'APPROVE') {
      fetchClassData(activeGrade, activeTestId, roleView, activeSchoolId);
    }
  };

  const fetchWeeklySchedule = async (overrides = {}) => {
    if (!authSession || !canView('schedule')) return;
    const silent = Boolean(overrides.silent);
    if (!silent) setLoadingSchedule(true);
    try {
      const p = new URLSearchParams({ view: roleView });
      const sid = overrides.school_id !== undefined ? overrides.school_id : activeSchoolId;
      if (sid != null) p.set('school_id', String(sid));
      const tid = overrides.teacher_id !== undefined ? overrides.teacher_id : scheduleTeacherId;
      if (tid) p.set('teacher_id', String(tid));
      const res = await fetch(`/api/v1/teacher-schedules?${p.toString()}`, { cache: 'no-store' });
      if (res.ok) {
        const data = await res.json();
        setScheduleData(data);
        if (data.active_teacher && (!tid || !(data.teachers || []).some((t) => String(t.id) === String(tid)))) {
          setScheduleTeacherId(String(data.active_teacher.id));
        }
      }
    } catch (_) {
      /* ignore transient fetch error */
    } finally {
      if (!silent) setLoadingSchedule(false);
    }
  };

  useEffect(() => {
    setScheduleTeacherId('');
  }, [activeSchoolId]);

  useEffect(() => {
    if (authSession && canView('schedule') && (activeTab === 'schedule' || activeTab === 'home')) {
      fetchWeeklySchedule();
    }
  }, [activeTab, activeSchoolId, roleView, authSession, scheduleTeacherId]);

  const handleSaveScheduleSlot = async (e) => {
    e.preventDefault();
    setScheduleErr('');
    setScheduleOk('');
    const targetTid = Number(scheduleTeacherId || scheduleData.active_teacher?.id || teachers[0]?.id || 0);
    if (!targetTid) return setScheduleErr('Select a teacher first.');
    if (scheduleSlotForm.slot_type !== 'FREE' && !scheduleSlotForm.subject.trim()) {
      return setScheduleErr('Enter a subject or activity name.');
    }
    setSavingSchedule(true);
    try {
      const payload = {
        school_id: activeSchoolId,
        teacher_id: targetTid,
        day_of_week: scheduleSlotForm.day_of_week,
        period_no: Number(scheduleSlotForm.period_no) || 1,
        start_time: scheduleSlotForm.start_time.trim(),
        end_time: scheduleSlotForm.end_time.trim(),
        grade: scheduleSlotForm.slot_type === 'FREE' ? '' : scheduleSlotForm.grade.trim(),
        subject: scheduleSlotForm.subject.trim(),
        room: scheduleSlotForm.room.trim(),
        slot_type: scheduleSlotForm.slot_type,
        notes: scheduleSlotForm.notes.trim(),
      };
      const res = await fetch('/api/v1/teacher-schedules', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return setScheduleErr(data.detail || 'Could not save period slot.');
      setScheduleOk(`Saved ${payload.day_of_week.slice(0, 3)} Period ${payload.period_no} (${data.subject}).`);
      setScheduleSlotForm((prev) => ({ ...prev, id: data.id }));
      broadcastClassroomSync({ type: 'SCHEDULE_SYNC', school_id: activeSchoolId, teacher_id: targetTid });
      await fetchWeeklySchedule({ teacher_id: targetTid });
      setTimeout(() => setScheduleOk(''), 3500);
    } finally {
      setSavingSchedule(false);
    }
  };

  const handleDeleteScheduleSlot = async (slotId) => {
    if (!slotId || !window.confirm('Remove this period slot from the weekly schedule?')) return;
    const res = await fetch(`/api/v1/teacher-schedules/${slotId}`, { method: 'DELETE' });
    if (res.ok) {
      setScheduleSlotForm((prev) => ({ ...prev, id: null, subject: '', notes: '' }));
      broadcastClassroomSync({ type: 'SCHEDULE_SYNC', school_id: activeSchoolId });
      await fetchWeeklySchedule();
    }
  };

  const handleAutoSeedSchedule = async () => {
    const targetTid = Number(scheduleTeacherId || scheduleData.active_teacher?.id || 0);
    if (!targetTid) return;
    if (!window.confirm('Auto-generate a fresh Mon–Sat weekly schedule for this teacher based on their assigned classes & subject? Existing slots for this teacher will be replaced.')) return;
    const res = await fetch('/api/v1/teacher-schedules/seed-default', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ school_id: activeSchoolId, teacher_id: targetTid, overwrite: true }),
    });
    if (res.ok) {
      setScheduleOk('Generated balanced Mon–Sat timetable!');
      broadcastClassroomSync({ type: 'SCHEDULE_SYNC', school_id: activeSchoolId, teacher_id: targetTid });
      await fetchWeeklySchedule({ teacher_id: targetTid });
      setTimeout(() => setScheduleOk(''), 3500);
    }
  };

  const normalizeStatus = (st) => {
    const val = String(st || 'PRESENT').trim().toUpperCase();
    if (val === 'HALF-DAY' || val === 'HALF_DAY' || val === 'HALF DAY' || val === 'LATE') return 'HALF-DAY';
    return val === 'ABSENT' ? 'ABSENT' : 'PRESENT';
  };

  const presentCount = students.filter((s) => {
    const st = normalizeStatus(s.status);
    return st === 'PRESENT' || st === 'HALF-DAY';
  }).length;
  const activeTestObj = tests.find((t) => t.id === activeTestId) || null;
  const activeTestLabel = activeTestObj ? formatTestName(activeTestObj.name, lang) : L.activeTestDefault;
  const gradedCount = students.filter((s) => {
    const r = reportsByStudent[s.id];
    return r && r.overall_grade && r.overall_grade !== 'N/A';
  }).length;

  const statusLabel = (st) => {
    const norm = normalizeStatus(st);
    if (norm === 'PRESENT') return L.statusPresent;
    if (norm === 'HALF-DAY') return L.statusHalf;
    return L.statusAbsent;
  };

  const noticeCategoryLabel = (cat) => {
    if (cat === 'NOTICE') return L.catNotice;
    if (cat === 'NEWSLETTER') return L.catNewsletter;
    return L.catAnnouncement;
  };

  const feeFreqLabel = (freq) => {
    const f = String(freq || 'MONTHLY').toUpperCase();
    if (f === 'QUARTERLY') return L.feeFreqQuarterly;
    if (f === 'TERM') return L.feeFreqTerm;
    if (f === 'ANNUAL') return L.feeFreqAnnual;
    if (f === 'ONE_TIME') return L.feeFreqOneTime;
    return L.feeFreqMonthly;
  };

  const applicableFeeHeads = feeStructure.filter(
    (item) => String(item.grade || 'ALL').toUpperCase() === 'ALL' || item.grade === activeGrade
  );
  const compulsoryFeeTotal = applicableFeeHeads
    .filter((item) => item.mandatory)
    .reduce((acc, item) => acc + Number(item.amount || 0), 0);
  const fullFeeTotal = applicableFeeHeads.reduce((acc, item) => acc + Number(item.amount || 0), 0);

  const getStudentFeeInfo = (stu) => {
    const f = stu?.fee && typeof stu.fee === 'object' ? stu.fee : {};
    const rteWaiver = Boolean(f.rteWaiver || f.status === 'RTE_WAIVER');
    const items = Array.isArray(f.items) ? f.items : [];
    const selectedItemIds = Array.isArray(f.selectedItemIds)
      ? f.selectedItemIds
      : items.map((i) => i.id).filter((x) => x != null);
    const itemsSum = items.length > 0
      ? items.reduce((acc, i) => acc + Number(i.amount || 0), 0)
      : null;

    if (rteWaiver) {
      return {
        status: 'RTE_WAIVER',
        rteWaiver: true,
        totalFee: 0,
        paidAmount: 0,
        balanceDue: 0,
        amount: 0,
        paymentMode: f.paymentMode || 'RTE_WAIVER',
        upiRef: f.upiRef || '',
        receiptNo: f.receiptNo || '',
        paidOn: f.paidOn || '',
        billingCycle: f.billingCycle || '',
        items,
        selectedItemIds,
        payments: Array.isArray(f.payments) ? f.payments : [],
      };
    }

    const totalFee = f.totalFee != null
      ? Number(f.totalFee)
      : (itemsSum != null
        ? itemsSum
        : (f.monthlyFee != null && (f.status === 'PAID' || f.status === 'PARTIAL' || f.balanceDue != null)
          ? Number(f.monthlyFee)
          : compulsoryFeeTotal));
    const paidAmount = f.paidAmount != null
      ? Number(f.paidAmount)
      : (f.status === 'PAID' ? totalFee : 0);
    const balanceDue = Math.max(0, Math.round((totalFee - paidAmount) * 100) / 100);
    const status = (paidAmount > 0 && balanceDue > 0)
      ? 'PARTIAL'
      : ((paidAmount > 0 && balanceDue === 0) || (totalFee === 0 && f.status === 'PAID') ? 'PAID' : 'PENDING');

    return {
      status,
      rteWaiver: false,
      totalFee,
      paidAmount,
      balanceDue,
      amount: balanceDue > 0 ? balanceDue : totalFee,
      paymentMode: f.paymentMode || '',
      upiRef: f.upiRef || '',
      receiptNo: f.receiptNo || '',
      paidOn: f.paidOn || '',
      billingCycle: f.billingCycle || '',
      items,
      selectedItemIds,
      payments: Array.isArray(f.payments) ? f.payments : [],
    };
  };

  const feePaidCount = students.filter((s) => getStudentFeeInfo(s).status === 'PAID').length;
  const feeBillableCount = students.filter((s) => !getStudentFeeInfo(s).rteWaiver).length;

  // ---------- Handlers ----------
  const handleRoleSwitch = (nextRole) => {
    if (isRoleLocked) return;
    setRoleView(nextRole);
    if (nextRole !== 'management' && activeTab !== 'home') {
      const nextLv = activePermissions[nextRole]?.sections?.[activeTab] || 'none';
      if (nextLv === 'none') setActiveTab('home');
    }
  };

  const handleSignOut = async () => {
    const roleToRedirect = authSession?.role || 'management';
    const slugToRedirect = authSession?.school_slug || authSession?.meta?.school_slug || extractOrgSlugFromPath(window.location.pathname) || '';
    const tok = authSession?.token || '';
    if (tok) {
      try {
        await fetch('/api/v1/auth/logout', {
          method: 'POST',
          headers: { Authorization: `Bearer ${tok}` },
        });
      } catch {
        /* ignore */
      }
    }
    localStorage.removeItem(AUTH_STORAGE_KEY);
    sessionStorage.removeItem(PENDING_TOKEN_KEY);
    window.location.replace(getLoginPageUrl(roleToRedirect, slugToRedirect));
  };

  const openPermissionsModal = () => {
    setPermDraft(normalizeRolePermissions(activeSchool.role_permissions));
    setPermModalRole('teacher');
    setShowPermissionsModal(true);
  };

  const setDraftSection = (role, sec, level) => {
    setPermDraft((prev) => ({
      ...prev,
      [role]: {
        ...prev[role],
        sections: { ...prev[role].sections, [sec]: level },
      },
    }));
  };

  const setDraftField = (role, fld, val) => {
    setPermDraft((prev) => ({
      ...prev,
      [role]: {
        ...prev[role],
        details_fields: { ...prev[role].details_fields, [fld]: val },
      },
    }));
  };

  const setDraftFeature = (role, feat, val) => {
    setPermDraft((prev) => ({
      ...prev,
      [role]: {
        ...prev[role],
        features: { ...prev[role].features, [feat]: val },
      },
    }));
  };

  const applyPermPreset = (role, preset) => {
    if (preset === 'defaults') {
      const def = normalizeRolePermissions(null)[role];
      setPermDraft((prev) => ({ ...prev, [role]: def }));
      return;
    }
    const targetLevel = preset === 'edit_all' ? 'edit' : preset === 'view_all' ? 'view' : 'none';
    const boolVal = preset !== 'lock_all';
    setPermDraft((prev) => {
      const curr = prev[role];
      const nextSections = Object.fromEntries(Object.keys(curr.sections).map((k) => [k, targetLevel]));
      const nextFields = Object.fromEntries(Object.keys(curr.details_fields).map((k) => [k, k === 'dpdp' ? (preset === 'edit_all') : boolVal]));
      const nextFeatures = Object.fromEntries(Object.keys(curr.features).map((k) => [k, preset === 'edit_all' ? true : (preset === 'view_all' ? (k === 'show_raw_marks' && role === 'teacher') : false)]));
      return { ...prev, [role]: { sections: nextSections, details_fields: nextFields, features: nextFeatures } };
    });
  };

  const handleSavePermissions = async () => {
    if (!activeSchoolId) return;
    setSavingPerms(true);
    try {
      const res = await fetch(`/api/v1/schools/${activeSchoolId}/permissions`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(permDraft),
      });
      if (res.ok) {
        await fetchSchools();
        await fetchClassData(activeGrade, activeTestId, roleView, activeSchoolId);
        setShowPermissionsModal(false);
        alert(L.permSavedToast);
      }
    } finally {
      setSavingPerms(false);
    }
  };

  const handleAddStudent = async (e) => {
    e.preventDefault();
    if (!rollNo.trim() || !fullName.trim()) return;
    const res = await fetch('/api/v1/students', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        school_id: activeSchoolId,
        roll_no: rollNo.trim(),
        full_name: fullName.trim(),
        grade: activeGrade,
      }),
    });
    if (res.ok) {
      setRollNo('');
      setFullName('');
      broadcastClassroomSync({ school_id: activeSchoolId, grade: activeGrade });
      fetchClassData(activeGrade, activeTestId, roleView, activeSchoolId);
    } else {
      const err = await res.json().catch(() => ({}));
      alert(err.detail || L.errAddStudent);
    }
  };

  const buildStudentDetailsPayload = (form) => ({
    roll_no: form.roll_no.trim(),
    full_name: form.full_name.trim(),
    grade: form.grade.trim() || activeGrade,
    parent_name: (form.father_name || form.mother_name || form.guardian_name || form.parent_name || '').trim() || null,
    parent_phone: (form.father_phone || form.mother_phone || form.guardian_phone || form.parent_phone || '').trim(),
    admission_date: (form.admission_date || '').trim(),
    dob: (form.dob || '').replace(/\D/g, '').slice(0, 8),
    address_line1: (form.address_line1 || '').trim(),
    address_line2: (form.address_line2 || '').trim(),
    city: (form.city || '').trim(),
    state: (form.state || '').trim(),
    pincode: (form.pincode || '').replace(/\D/g, '').slice(0, 6),
    father_name: (form.father_name || '').trim(),
    father_phone: (form.father_phone || '').trim(),
    father_occupation: (form.father_occupation || '').trim(),
    mother_name: (form.mother_name || '').trim(),
    mother_phone: (form.mother_phone || '').trim(),
    mother_occupation: (form.mother_occupation || '').trim(),
    guardian_name: (form.guardian_name || '').trim(),
    guardian_relation: (form.guardian_relation || '').trim(),
    guardian_phone: (form.guardian_phone || '').trim(),
    email: (form.email || '').trim().toLowerCase(),
    parent_email: (form.parent_email || '').trim().toLowerCase(),
    commute_mode: (form.commute_mode || '').trim(),
    commute_details: (form.commute_details || '').trim(),
  });

  const associatedSchools = Array.isArray(authSession?.meta?.associated_schools)
    ? authSession.meta.associated_schools
    : [];

  const handleSwitchAssociatedSchool = async (nextSchoolId) => {
    const sidNum = Number(nextSchoolId);
    if (!sidNum || sidNum === activeSchoolId) return;
    try {
      const res = await fetch('/api/v1/auth/switch-school', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ school_id: sidNum }),
      });
      if (!res.ok) return;
      const swData = await res.json().catch(() => ({}));
      setActiveSchoolId(sidNum);
      const nextSlug = swData.school_slug || (associatedSchools.find((s) => Number(s.id) === sidNum)?.slug) || '';
      if (nextSlug) {
        const suffix = window.location.pathname.endsWith('/app') ? '/app' : '/dashboard';
        window.history.replaceState({}, '', `/${nextSlug}${suffix}`);
      }
      if (authSession) {
        const updatedSess = { ...authSession, school_id: sidNum, school_slug: nextSlug || authSession.school_slug };
        setAuthSession(updatedSess);
        try { localStorage.setItem('shikshalite_auth_session', JSON.stringify(updatedSess)); } catch (_) {}
      }
      await fetchClasses(sidNum);
      await fetchClassData(activeGrade, null, roleView, sidNum);
    } catch (_) {}
  };

  const openAddStudentDetailsModal = () => {
    const nextRollNum = students.reduce((m, s) => Math.max(m, parseInt(s.roll_no, 10) || 0), 0) + 1;
    const nextRoll = String(nextRollNum).padStart(2, '0');
    setAddDetailForm({ ...emptyStudentDetails(null, activeGrade), roll_no: nextRoll, grade: activeGrade });
    setAddDetailError('');
    setShowAddDetailModal(true);
  };

  const handleCreateStudentDetails = async (e) => {
    e.preventDefault();
    setAddDetailError('');
    if (!addDetailForm.roll_no.trim() || !addDetailForm.full_name.trim()) {
      return setAddDetailError(L.errAddStudent);
    }
    const dobClean = (addDetailForm.dob || '').replace(/\D/g, '');
    if (dobClean && !isValidDobDDMMYYYY(dobClean)) return setAddDetailError(L.dobInvalidErr);
    const pinClean = (addDetailForm.pincode || '').replace(/\D/g, '');
    if (pinClean && pinClean.length !== 6) return setAddDetailError(L.pincodeInvalidErr);

    setSavingNewDetail(true);
    try {
      const res = await fetch('/api/v1/students', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          school_id: activeSchoolId,
          ...buildStudentDetailsPayload(addDetailForm),
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setAddDetailError(err.detail || L.errAddStudent);
        return;
      }
      const created = await res.json();
      setShowAddDetailModal(false);
      const targetGrade = created.grade || activeGrade;
      broadcastClassroomSync({ school_id: activeSchoolId, grade: targetGrade, student_id: created?.id });
      if (targetGrade !== activeGrade) {
        setActiveGrade(targetGrade);
      } else {
        await fetchClassData(activeGrade, activeTestId, roleView, activeSchoolId);
      }
      if (created?.id) setSelectedDetailStuId(created.id);
    } finally {
      setSavingNewDetail(false);
    }
  };

  const handleAttendance = async (id, status) => {
    const todayIso = new Date().toISOString().slice(0, 10);
    const url = attDate === todayIso ? `/api/v1/students/${id}/attendance` : `/api/v1/students/${id}/attendance-log`;
    const method = attDate === todayIso ? 'PATCH' : 'POST';
    const body = attDate === todayIso ? { status } : { att_date: attDate, status };
    const res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      alert(err.detail || L.errUpdateStudent);
      return;
    }
    fetchClassData(activeGrade, activeTestId, roleView, activeSchoolId);
  };

  const handleMarkAllPresent = async () => {
    const targets = students.filter((s) => s.status !== 'PRESENT');
    await Promise.all(
      targets.map((s) =>
        fetch(`/api/v1/students/${s.id}/attendance`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: 'PRESENT' }),
        })
      )
    );
    fetchClassData(activeGrade, activeTestId, roleView, activeSchoolId);
  };

  const handleSaveStudentEdit = async (e) => {
    e.preventDefault();
    if (!editingStudent) return;
    setEditError('');
    const dobClean = (editForm.dob || '').replace(/\D/g, '');
    if (dobClean && !isValidDobDDMMYYYY(dobClean)) return setEditError(L.dobInvalidErr);
    const pinClean = (editForm.pincode || '').replace(/\D/g, '');
    if (pinClean && pinClean.length !== 6) return setEditError(L.pincodeInvalidErr);

    const res = await fetch(`/api/v1/students/${editingStudent.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(buildStudentDetailsPayload(editForm)),
    });
    if (res.ok) {
      broadcastClassroomSync({ school_id: activeSchoolId, grade: editForm.grade || activeGrade, student_id: editingStudent.id });
      setEditingStudent(null);
      setEditError('');
      fetchClassData(activeGrade, activeTestId, roleView, activeSchoolId);
    } else {
      const err = await res.json().catch(() => ({}));
      setEditError(err.detail || L.errUpdateStudent);
    }
  };

  const handleSaveStudentDetails = async (e) => {
    e.preventDefault();
    if (!selectedDetailStuId) return;
    setDetailError('');
    setDetailSavedNotice('');
    const dobClean = (detailForm.dob || '').replace(/\D/g, '');
    if (dobClean && !isValidDobDDMMYYYY(dobClean)) return setDetailError(L.dobInvalidErr);
    const pinClean = (detailForm.pincode || '').replace(/\D/g, '');
    if (pinClean && pinClean.length !== 6) return setDetailError(L.pincodeInvalidErr);

    setSavingDetails(true);
    try {
      const res = await fetch(`/api/v1/students/${selectedDetailStuId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildStudentDetailsPayload(detailForm)),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setDetailError(err.detail || L.errUpdateStudent);
        return;
      }
      broadcastClassroomSync({ school_id: activeSchoolId, grade: detailForm.grade || activeGrade, student_id: selectedDetailStuId });
      await fetchClassData(activeGrade, activeTestId, roleView, activeSchoolId);
      setDetailSavedNotice(L.detailsSavedMsg);
      setTimeout(() => setDetailSavedNotice(''), 3000);
    } finally {
      setSavingDetails(false);
    }
  };

  const handleDeleteStudent = async (stu) => {
    if (!window.confirm(L.confirmDeleteStudent(stu.full_name, num(stu.roll_no)))) return;
    const res = await fetch(`/api/v1/students/${stu.id}`, { method: 'DELETE' });
    if (res.ok) {
      broadcastClassroomSync({ school_id: activeSchoolId, grade: activeGrade });
      fetchClassData(activeGrade, activeTestId, roleView, activeSchoolId);
    }
  };

  const handleAddClass = async (e) => {
    e.preventDefault();
    setClassError('');
    if (!newSection.trim()) return setClassError(L.errEnterSection);
    const res = await fetch('/api/v1/classes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ school_id: activeSchoolId, grade_num: Number(newGradeNum), section: newSection.trim() }),
    });
    if (res.ok) {
      const created = await res.json();
      setNewSection('');
      broadcastClassroomSync({ school_id: activeSchoolId, grade: created.label });
      await fetchClasses(activeSchoolId);
      setActiveGrade(created.label);
      setShowClassModal(false);
    } else {
      const err = await res.json().catch(() => ({}));
      setClassError(err.detail || L.errCreateSection);
    }
  };

  const handleDeleteClass = async (cls) => {
    if (!cls.id || !window.confirm(L.confirmRemoveClass(formatClassLabel(cls.label, lang)))) return;
    setClassError('');
    const res = await fetch(`/api/v1/classes/${cls.id}`, { method: 'DELETE' });
    if (res.ok) {
      broadcastClassroomSync({ school_id: activeSchoolId });
      await fetchClasses(activeSchoolId);
    }
    else {
      const err = await res.json().catch(() => ({}));
      setClassError(err.detail || L.errRemoveSection);
    }
  };

  const handleSaveReport = async (e) => {
    e.preventDefault();
    if (!selectedReportStuId || !activeTestId) return;
    const marksPayload = [];
    for (const sub of subjects) {
      const entry = markDraft[sub.id] || { obtained: '', total: String(sub.default_total_marks ?? 100) };
      const obtStr = String(entry.obtained ?? '').trim();
      const totVal = parseFloat(entry.total);
      if (obtStr === '') {
        marksPayload.push({ subject_id: sub.id, obtained_marks: null, total_marks: Number.isFinite(totVal) && totVal > 0 ? totVal : 100 });
        continue;
      }
      const obtVal = parseFloat(obtStr);
      if (!Number.isFinite(totVal) || totVal <= 0) return setReportError(L.errTotalGtZero(formatSubjectName(sub.name, lang)));
      if (!Number.isFinite(obtVal) || obtVal < 0 || obtVal > totVal) {
        return setReportError(L.errObtRange(formatSubjectName(sub.name, lang), num(totVal)));
      }
      marksPayload.push({ subject_id: sub.id, obtained_marks: obtVal, total_marks: totVal });
    }
    setSavingReport(true);
    setReportError('');
    try {
      const res = await fetch(`/api/v1/students/${selectedReportStuId}/report`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ test_id: activeTestId, marks: marksPayload, remark: remarkDraft }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setReportError(err.detail || L.errSaveReport);
        return;
      }
      await fetchClassData(activeGrade, activeTestId, roleView, activeSchoolId);
    } finally {
      setSavingReport(false);
    }
  };

  const handleClearReport = async () => {
    if (!selectedReportStuId || !activeTestId) return;
    if (!window.confirm(L.confirmClearReport)) return;
    const res = await fetch(`/api/v1/students/${selectedReportStuId}/report?test_id=${activeTestId}`, { method: 'DELETE' });
    if (res.ok) fetchClassData(activeGrade, activeTestId, roleView, activeSchoolId);
  };

  const handleCreateTest = async (e) => {
    e.preventDefault();
    setTestError('');
    if (!newTestName.trim()) return setTestError(L.errEnterTestName);
    const res = await fetch('/api/v1/tests', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ school_id: activeSchoolId, grade: activeGrade, name: newTestName.trim(), test_date: newTestDate }),
    });
    if (res.ok) {
      const created = await res.json();
      setNewTestName('');
      setNewTestDate('');
      fetchClassData(activeGrade, created.id, roleView, activeSchoolId);
    } else {
      const err = await res.json().catch(() => ({}));
      setTestError(err.detail || L.errCreateTest);
    }
  };

  const handleRenameTest = async (t) => {
    const next = prompt(L.promptRenameTest, t.name);
    if (!next || !next.trim()) return;
    const res = await fetch(`/api/v1/tests/${t.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: next.trim() }),
    });
    if (res.ok) fetchClassData(activeGrade, activeTestId, roleView, activeSchoolId);
  };

  const handleDeleteTest = async (t) => {
    if (!window.confirm(L.confirmDeleteTest(formatTestName(t.name, lang)))) return;
    const res = await fetch(`/api/v1/tests/${t.id}`, { method: 'DELETE' });
    if (res.ok) fetchClassData(activeGrade, activeTestId === t.id ? null : activeTestId, roleView, activeSchoolId);
  };

  const handleCreateSubject = async (e) => {
    e.preventDefault();
    setSubError('');
    const tot = parseFloat(newSubTotal);
    if (!newSubName.trim() || !Number.isFinite(tot) || tot <= 0) return setSubError(L.errSubjectValid);
    const res = await fetch('/api/v1/subjects', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ school_id: activeSchoolId, grade: activeGrade, name: newSubName.trim(), default_total_marks: tot }),
    });
    if (res.ok) {
      setNewSubName('');
      setNewSubTotal('100');
      fetchClassData(activeGrade, activeTestId, roleView, activeSchoolId);
    } else {
      const err = await res.json().catch(() => ({}));
      setSubError(err.detail || L.errAddSubject);
    }
  };

  const handleEditSubject = async (sub) => {
    const nextName = prompt(L.promptSubjectName, sub.name);
    if (!nextName || !nextName.trim()) return;
    const nextTot = parseFloat(prompt(L.promptDefaultTotal, String(sub.default_total_marks)));
    if (!Number.isFinite(nextTot) || nextTot <= 0) return;
    const res = await fetch(`/api/v1/subjects/${sub.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: nextName.trim(), default_total_marks: nextTot }),
    });
    if (res.ok) fetchClassData(activeGrade, activeTestId, roleView, activeSchoolId);
  };

  const handleDeleteSubject = async (sub) => {
    if (!window.confirm(L.confirmDeleteSubject(formatSubjectName(sub.name, lang)))) return;
    const res = await fetch(`/api/v1/subjects/${sub.id}`, { method: 'DELETE' });
    if (res.ok) fetchClassData(activeGrade, activeTestId, roleView, activeSchoolId);
  };

  // ---------- Diary & Notices PostgreSQL Handlers ----------
  const handleAddDiary = async (e) => {
    e.preventDefault();
    if (!diaryTitle.trim()) return;
    const res = await fetch('/api/v1/diary', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        school_id: activeSchoolId,
        grade: activeGrade,
        entry_type: diaryType,
        subject: diarySubject,
        title: diaryTitle.trim(),
        details: diaryDetails.trim(),
        due_date: diaryDue,
      }),
    });
    if (res.ok) {
      setDiaryTitle('');
      setDiaryDetails('');
      fetchClassData(activeGrade, activeTestId, roleView, activeSchoolId);
    }
  };

  const handleToggleDiaryDone = async (entry) => {
    const res = await fetch(`/api/v1/diary/${entry.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ done: !entry.done }),
    });
    if (res.ok) fetchClassData(activeGrade, activeTestId, roleView, activeSchoolId);
  };

  const handleDeleteDiary = async (entry) => {
    const res = await fetch(`/api/v1/diary/${entry.id}`, { method: 'DELETE' });
    if (res.ok) fetchClassData(activeGrade, activeTestId, roleView, activeSchoolId);
  };

  const handleAddNotice = async (e) => {
    e.preventDefault();
    if (!noticeTitle.trim() || !noticeBody.trim()) return;
    const res = await fetch('/api/v1/notices', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        school_id: activeSchoolId,
        grade: activeGrade,
        category: noticeCat,
        title: noticeTitle.trim(),
        body: noticeBody.trim(),
        notice_date: new Date().toISOString().slice(0, 10),
        pinned: false,
      }),
    });
    if (res.ok) {
      setNoticeTitle('');
      setNoticeBody('');
      fetchClassData(activeGrade, activeTestId, roleView, activeSchoolId);
    }
  };

  const handleTogglePinNotice = async (n) => {
    const res = await fetch(`/api/v1/notices/${n.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pinned: !n.pinned }),
    });
    if (res.ok) fetchClassData(activeGrade, activeTestId, roleView, activeSchoolId);
  };

  const handleDeleteNotice = async (n) => {
    const res = await fetch(`/api/v1/notices/${n.id}`, { method: 'DELETE' });
    if (res.ok) fetchClassData(activeGrade, activeTestId, roleView, activeSchoolId);
  };

  // ---------- School-Defined Fee Structure & Student Payment Handlers ----------
  const handleAddFeeHead = async (e) => {
    e.preventDefault();
    setFeeStructError('');
    const amt = parseFloat(newFeeAmount);
    if (!newFeeName.trim() || !Number.isFinite(amt) || amt < 0) {
      return setFeeStructError(L.errFeeNameAmt);
    }
    const res = await fetch('/api/v1/fee-structure', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        school_id: activeSchoolId,
        grade: newFeeScope === 'CLASS' ? activeGrade : 'ALL',
        name: newFeeName.trim(),
        amount: amt,
        frequency: newFeeFreq,
        mandatory: newFeeMandatory,
      }),
    });
    if (res.ok) {
      setNewFeeName('');
      setNewFeeAmount('');
      fetchClassData(activeGrade, activeTestId, roleView, activeSchoolId);
    } else {
      const err = await res.json().catch(() => ({}));
      setFeeStructError(err.detail || L.errSaveFeeItem);
    }
  };

  const handleEditFeeHead = async (item) => {
    const nextName = prompt(L.promptFeeName, item.name);
    if (nextName === null || !nextName.trim()) return;
    const nextAmtStr = prompt(L.promptFeeAmount, String(item.amount));
    if (nextAmtStr === null) return;
    const nextAmt = parseFloat(nextAmtStr);
    if (!Number.isFinite(nextAmt) || nextAmt < 0) return;
    const res = await fetch(`/api/v1/fee-structure/${item.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: nextName.trim(), amount: nextAmt }),
    });
    if (res.ok) fetchClassData(activeGrade, activeTestId, roleView, activeSchoolId);
  };

  const handleToggleFeeMandatory = async (item) => {
    const res = await fetch(`/api/v1/fee-structure/${item.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mandatory: !item.mandatory }),
    });
    if (res.ok) fetchClassData(activeGrade, activeTestId, roleView, activeSchoolId);
  };

  const handleDeleteFeeHead = async (item) => {
    if (!window.confirm(L.confirmDeleteFeeItem(item.name))) return;
    const res = await fetch(`/api/v1/fee-structure/${item.id}`, { method: 'DELETE' });
    if (res.ok) fetchClassData(activeGrade, activeTestId, roleView, activeSchoolId);
  };

  const openPayModalForStudent = (stu) => {
    const existingInfo = getStudentFeeInfo(stu);
    const validIds = new Set(applicableFeeHeads.map((h) => h.id));
    const prevSelected = existingInfo.selectedItemIds.filter((id) => validIds.has(id));
    const defaultSelected = prevSelected.length > 0
      ? prevSelected
      : applicableFeeHeads.filter((h) => h.mandatory).map((h) => h.id);
    const selectedTotal = applicableFeeHeads
      .filter((h) => defaultSelected.includes(h.id))
      .reduce((acc, h) => acc + Number(h.amount || 0), 0);
    const remaining = Math.max(0, Math.round((selectedTotal - existingInfo.paidAmount) * 100) / 100);
    const sampleUtr = 'UTR' + Math.floor(632900000000 + Math.random() * 99999999);
    const monthLabel = existingInfo.billingCycle || new Date().toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
    setPayingStudent(stu);
    setPaySelectedIds(defaultSelected);
    setPayWaiver(existingInfo.rteWaiver);
    setPayAmount(String(remaining));
    setPayMode('UPI');
    setPayUpiRef(sampleUtr);
    setPayCycle(monthLabel);
    setPayError('');
  };

  const togglePayHeadId = (headId) => {
    const nextIds = paySelectedIds.includes(headId)
      ? paySelectedIds.filter((id) => id !== headId)
      : [...paySelectedIds, headId];
    setPaySelectedIds(nextIds);
    if (!payWaiver && payingStudent) {
      const existingPaid = getStudentFeeInfo(payingStudent).paidAmount;
      const sum = applicableFeeHeads
        .filter((h) => nextIds.includes(h.id))
        .reduce((acc, h) => acc + Number(h.amount || 0), 0);
      setPayAmount(String(Math.max(0, Math.round((sum - existingPaid) * 100) / 100)));
    }
  };

  const handleConfirmPayment = async (e) => {
    e.preventDefault();
    if (!payingStudent) return;
    setPayError('');
    const existingInfo = getStudentFeeInfo(payingStudent);
    const payingNow = payWaiver ? 0 : parseFloat(payAmount);
    if (!Number.isFinite(payingNow) || payingNow < 0) return setPayError(L.errFeeNameAmt);

    const initials = String(activeSchool.short_name || activeSchool.name || 'SCH')
      .split(/\s+/)
      .map((w) => w[0])
      .filter((c) => /[A-Za-z]/.test(c))
      .join('')
      .toUpperCase()
      .slice(0, 3) || 'SCH';
    const todayStr = new Date().toISOString().slice(0, 10);
    const chosenItems = applicableFeeHeads
      .filter((h) => paySelectedIds.includes(h.id))
      .map((h) => ({ id: h.id, name: h.name, amount: Number(h.amount || 0), frequency: h.frequency }));
    const selectedTotal = chosenItems.length > 0
      ? chosenItems.reduce((acc, h) => acc + Number(h.amount || 0), 0)
      : Math.max(existingInfo.paidAmount + payingNow, compulsoryFeeTotal);

    let feePayload;
    if (payWaiver) {
      feePayload = {
        totalFee: 0,
        monthlyFee: 0,
        paidAmount: 0,
        balanceDue: 0,
        rteWaiver: true,
        status: 'RTE_WAIVER',
        paymentMode: 'RTE_WAIVER',
        upiRef: `WAIVER-${todayStr.replace(/-/g, '')}`,
        receiptNo: `WV-${todayStr.slice(0, 4)}-${payingStudent.roll_no}`,
        paidOn: todayStr,
        billingCycle: payCycle.trim(),
        selectedItemIds: paySelectedIds,
        items: chosenItems,
        payments: existingInfo.payments,
      };
    } else {
      const nextPaid = Math.round((existingInfo.paidAmount + payingNow) * 100) / 100;
      const effectiveTotal = Math.max(selectedTotal, nextPaid);
      const nextBalance = Math.max(0, Math.round((effectiveTotal - nextPaid) * 100) / 100);
      const nextStatus = nextPaid > 0 && nextBalance > 0
        ? 'PARTIAL'
        : ((nextPaid > 0 && nextBalance === 0) || (effectiveTotal === 0 && payingNow === 0) ? 'PAID' : 'PENDING');
      const nextReceiptNo = payingNow > 0
        ? `${initials}-${todayStr.slice(0, 7).replace('-', '')}-${payingStudent.roll_no}${existingInfo.payments.length > 0 ? `-P${existingInfo.payments.length + 1}` : ''}`
        : (existingInfo.receiptNo || '');
      const nextPayments = payingNow > 0
        ? [
            ...existingInfo.payments,
            {
              amount: payingNow,
              mode: payMode,
              upiRef: payMode === 'CASH' ? '' : payUpiRef.trim(),
              receiptNo: nextReceiptNo,
              paidOn: todayStr,
              billingCycle: payCycle.trim(),
            },
          ]
        : existingInfo.payments;

      feePayload = {
        totalFee: effectiveTotal,
        monthlyFee: effectiveTotal,
        paidAmount: nextPaid,
        balanceDue: nextBalance,
        rteWaiver: false,
        status: nextStatus,
        paymentMode: payingNow > 0 ? payMode : existingInfo.paymentMode,
        upiRef: payingNow > 0 ? (payMode === 'CASH' ? '' : payUpiRef.trim()) : existingInfo.upiRef,
        receiptNo: nextReceiptNo,
        paidOn: payingNow > 0 ? todayStr : existingInfo.paidOn,
        billingCycle: payCycle.trim(),
        selectedItemIds: paySelectedIds,
        items: chosenItems,
        payments: nextPayments,
      };
    }

    setSavingPayment(true);
    try {
      const res = await fetch(`/api/v1/students/${payingStudent.id}/fee`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fee: feePayload }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setPayError(err.detail || L.errSaveFeePayment);
        return;
      }
      setPayingStudent(null);
      await fetchClassData(activeGrade, activeTestId, roleView, activeSchoolId);
    } finally {
      setSavingPayment(false);
    }
  };

  const handleResetStudentFee = async (stu) => {
    if (!window.confirm(L.confirmResetFee(stu.full_name))) return;
    const res = await fetch(`/api/v1/students/${stu.id}/fee`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fee: {
          totalFee: compulsoryFeeTotal,
          monthlyFee: compulsoryFeeTotal,
          paidAmount: 0,
          balanceDue: compulsoryFeeTotal,
          rteWaiver: false,
          status: 'PENDING',
          paymentMode: '',
          upiRef: '',
          receiptNo: '',
          paidOn: '',
          billingCycle: '',
          selectedItemIds: [],
          items: [],
          payments: [],
        },
      }),
    });
    if (res.ok) fetchClassData(activeGrade, activeTestId, roleView, activeSchoolId);
  };

  // ---------- 7 Unique Feature Handlers ----------
  const handleAddMicroLog = async (tagObj) => {
    if (!selectedHpcStuId) return;
    const res = await fetch(`/api/v1/students/${selectedHpcStuId}/micro-logs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        voice: microVoice,
        domain: tagObj.domain,
        level: microLevel,
        tag: tagObj.tag,
        note: microNote.trim(),
        logged_date: new Date().toISOString().slice(0, 10),
      }),
    });
    if (res.ok) {
      const created = await res.json();
      setMicroLogs((prev) => [created, ...prev]);
      setMicroNote('');
    }
  };

  const handleDeleteMicroLog = async (logId) => {
    const res = await fetch(`/api/v1/micro-logs/${logId}`, { method: 'DELETE' });
    if (res.ok) setMicroLogs((prev) => prev.filter((l) => l.id !== logId));
  };

  const handleSaveParakhVoices = async () => {
    if (!selectedHpcStuId) return;
    setSavingParakh(true);
    try {
      const res = await fetch(`/api/v1/students/${selectedHpcStuId}/parakh`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(parakhVoices),
      });
      if (res.ok) await fetchClassData(activeGrade, activeTestId, roleView, activeSchoolId);
    } finally {
      setSavingParakh(false);
    }
  };

  const handleSaveSchoolUpi = async (e) => {
    e.preventDefault();
    if (!activeSchoolId) return;
    const res = await fetch(`/api/v1/schools/${activeSchoolId}/upi`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ upi_id: schoolUpiDraft.trim(), upi_payee_name: schoolPayeeDraft.trim() }),
    });
    if (res.ok) {
      await fetchSchools();
    } else {
      const err = await res.json().catch(() => ({}));
      alert(err.detail || 'Invalid UPI ID');
    }
  };

  const buildUpiUriForStudent = (stu) => {
    const info = getStudentFeeInfo(stu);
    const pa = (activeSchool.upi_id || '').trim();
    if (!pa) return '';
    const pn = (activeSchool.upi_payee_name || activeSchool.short_name || 'School').trim();
    const tn = `Roll ${stu.roll_no} ${stu.full_name} Class ${stu.grade || activeGrade}`;
    const am = Number((info.balanceDue > 0 ? info.balanceDue : info.totalFee) || 0).toFixed(2);
    return `upi://pay?pa=${encodeURIComponent(pa)}&pn=${encodeURIComponent(pn)}&am=${am}&cu=INR&tn=${encodeURIComponent(tn)}`;
  };

  const handleIssueCertificate = async (e) => {
    e.preventDefault();
    if (!certStuId) return;
    const res = await fetch('/api/v1/certificates', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        school_id: activeSchoolId,
        student_id: Number(certStuId),
        cert_type: certType,
        purpose: certPurpose.trim(),
        conduct: certConduct.trim() || 'Good',
        leaving_reason: certLeavingReason.trim(),
      }),
    });
    if (res.ok) {
      const created = await res.json();
      setPreviewCert(created);
      setCertPurpose('');
      setCertLeavingReason('');
      fetchClassData(activeGrade, activeTestId, roleView, activeSchoolId);
    }
  };

  const handleVerifyCertificate = async (e) => {
    e.preventDefault();
    if (!verifySerialInput.trim()) return;
    const res = await fetch(`/api/v1/certificates/verify/${encodeURIComponent(verifySerialInput.trim())}`);
    if (res.ok) setVerifyResult(await res.json());
  };

  const handleDeleteCertificate = async (certId) => {
    const res = await fetch(`/api/v1/certificates/${certId}`, { method: 'DELETE' });
    if (res.ok) {
      if (previewCert?.id === certId) setPreviewCert(null);
      fetchClassData(activeGrade, activeTestId, roleView, activeSchoolId);
    }
  };

  const handleGeneratePtmSlots = async (e) => {
    e.preventDefault();
    const res = await fetch('/api/v1/ptm-slots/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        school_id: activeSchoolId,
        grade: activeGrade,
        ptm_date: ptmDate,
        start_time: ptmStart,
        duration_mins: Number(ptmDuration) || 10,
        room: ptmRoom.trim() || `Room ${activeGrade}`,
      }),
    });
    if (res.ok) fetchClassData(activeGrade, activeTestId, roleView, activeSchoolId);
  };

  const handleUpdatePtmSlotStatus = async (slotId, status) => {
    const res = await fetch(`/api/v1/ptm-slots/${slotId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status }),
    });
    if (res.ok) fetchClassData(activeGrade, activeTestId, roleView, activeSchoolId);
  };

  const openCustomWhatsAppForStudent = (stu, customMsg) => {
    setWaDraftMsg(customMsg);
    setWaOpenedKeys({});
    setWaAlertStudent(stu);
  };

  const handleSaveDpdpConsent = async () => {
    if (!selectedDetailStuId) return;
    setSavingDpdp(true);
    try {
      const res = await fetch(`/api/v1/students/${selectedDetailStuId}/dpdp-consent`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(dpdpConsentDraft),
      });
      if (res.ok) {
        await fetchClassData(activeGrade, activeTestId, roleView, activeSchoolId);
        setDetailSavedNotice('DPDP Parental Consent saved!');
        setTimeout(() => setDetailSavedNotice(''), 3000);
      }
    } finally {
      setSavingDpdp(false);
    }
  };

  const handleDpdpErase = async (stu) => {
    if (!window.confirm(L.dpdpConfirmErase(stu.full_name))) return;
    const res = await fetch(`/api/v1/students/${stu.id}/dpdp-erase`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason: 'Student withdrawn / graduated — DPDP Right to Erasure' }),
    });
    if (res.ok) fetchClassData(activeGrade, activeTestId, roleView, activeSchoolId);
  };

  const openDpdpAuditModal = async () => {
    setShowDpdpAuditModal(true);
    try {
      const res = await fetch(`/api/v1/dpdp/audit?${schoolQuery()}`);
      if (res.ok) setDpdpAuditLogs(await res.json());
    } catch (_) {}
  };

  // ---------- Management: Teacher Attendance & Confidential Reviews Handlers ----------
  const handleAddTeacher = async (e) => {
    e.preventDefault();
    if (!newTeacherName.trim()) return;
    const res = await fetch('/api/v1/teachers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        school_id: activeSchoolId,
        emp_code: newTeacherEmp.trim(),
        full_name: newTeacherName.trim(),
        subject: newTeacherSub.trim(),
        assigned_classes: newTeacherClasses.trim(),
        phone: newTeacherPhone.trim(),
      }),
    });
    if (res.ok) {
      setNewTeacherEmp('');
      setNewTeacherName('');
      setNewTeacherSub('');
      setNewTeacherClasses('');
      setNewTeacherPhone('');
      fetchClassData(activeGrade, activeTestId, roleView, activeSchoolId);
    }
  };

  const handleMarkTeacherAttendance = async (teacherId, status, noteOverride = null) => {
    const note = noteOverride !== null ? noteOverride : (teacherNotesDraft[teacherId] || '');
    const res = await fetch(`/api/v1/teachers/${teacherId}/attendance`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ att_date: teacherAttDate, status, note }),
    });
    if (res.ok) {
      const params = new URLSearchParams({ att_date: teacherAttDate });
      if (activeSchoolId != null) params.set('school_id', String(activeSchoolId));
      const r2 = await fetch(`/api/v1/teachers?${params.toString()}`);
      if (r2.ok) setTeachers(await r2.json());
    }
  };

  const handleMarkAllTeachersPresent = async () => {
    const res = await fetch('/api/v1/teachers/mark-all-present', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ school_id: activeSchoolId, att_date: teacherAttDate }),
    });
    if (res.ok) {
      const params = new URLSearchParams({ att_date: teacherAttDate });
      if (activeSchoolId != null) params.set('school_id', String(activeSchoolId));
      const r2 = await fetch(`/api/v1/teachers?${params.toString()}`);
      if (r2.ok) setTeachers(await r2.json());
    }
  };

  const handleDeleteTeacher = async (t) => {
    if (!window.confirm(`Delete teacher ${t.full_name}?`)) return;
    const res = await fetch(`/api/v1/teachers/${t.id}`, { method: 'DELETE' });
    if (res.ok) fetchClassData(activeGrade, activeTestId, roleView, activeSchoolId);
  };

  const handleDeleteTeacherReview = async (reviewId) => {
    if (!isMgmt) return;
    const res = await fetch(`/api/v1/teacher-reviews/${reviewId}?view=management`, { method: 'DELETE' });
    if (res.ok) fetchClassData(activeGrade, activeTestId, roleView, activeSchoolId);
  };

  // ---------- Management Details, Teacher Details & Passport Photo Upload Handlers ----------
  const handleSaveManagementMember = async (e) => {
    e.preventDefault();
    setMgmtErr('');
    setMgmtNotice('');
    if (!mgmtForm.full_name.trim() || mgmtForm.full_name.trim().length < 2) {
      return setMgmtErr('Full name is required.');
    }
    const dobClean = (mgmtForm.dob || '').replace(/\D/g, '');
    if (dobClean && !isValidDobDDMMYYYY(dobClean)) return setMgmtErr(L.dobInvalidErr);
    setSavingMgmt(true);
    try {
      const payload = {
        school_id: activeSchoolId,
        emp_code: mgmtForm.emp_code.trim(),
        full_name: mgmtForm.full_name.trim(),
        designation: mgmtForm.designation.trim() || 'Principal',
        email: mgmtForm.email.trim(),
        phone: mgmtForm.phone.trim(),
        alt_phone: mgmtForm.alt_phone.trim(),
        education: mgmtForm.education.trim(),
        experience_years: mgmtForm.experience_years.trim(),
        joining_date: mgmtForm.joining_date.trim(),
        dob: dobClean,
        address: mgmtForm.address.trim(),
        emergency_contact: mgmtForm.emergency_contact.trim(),
        photo_data: mgmtForm.photo_data || '',
      };
      const isNew = !mgmtForm.id;
      const res = await fetch(isNew ? '/api/v1/management-details' : `/api/v1/management-details/${mgmtForm.id}`, {
        method: isNew ? 'POST' : 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return setMgmtErr(data.detail || 'Could not save management details.');
      broadcastClassroomSync({ type: 'MGMT_SYNC', school_id: activeSchoolId });
      await fetchClassData(activeGrade, activeTestId, roleView, activeSchoolId);
      if (data.id) setSelectedMgmtId(data.id);
      setMgmtNotice('Management details saved!');
      setTimeout(() => setMgmtNotice(''), 3000);
    } finally {
      setSavingMgmt(false);
    }
  };

  const handleDeleteManagementMember = async (m) => {
    if (!window.confirm(`Delete management record for ${m.full_name}?`)) return;
    const res = await fetch(`/api/v1/management-details/${m.id}`, { method: 'DELETE' });
    if (res.ok) {
      setSelectedMgmtId(null);
      setMgmtForm(emptyMgmtMember(null));
      broadcastClassroomSync({ type: 'MGMT_SYNC', school_id: activeSchoolId });
      fetchClassData(activeGrade, activeTestId, roleView, activeSchoolId);
    }
  };

  const handleUploadManagementPhoto = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setMgmtErr('');
    setUploadingPhoto(true);
    try {
      const dataUrl = await compressPassportPhoto(file);
      setMgmtForm((prev) => ({ ...prev, photo_data: dataUrl }));
      if (mgmtForm.id) {
        const res = await fetch(`/api/v1/management-details/${mgmtForm.id}/photo`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ photo_data: dataUrl }),
        });
        if (!res.ok) throw new Error('Photo upload failed');
        broadcastClassroomSync({ type: 'MGMT_SYNC', school_id: activeSchoolId });
        await fetchClassData(activeGrade, activeTestId, roleView, activeSchoolId);
        setMgmtNotice('Passport photo uploaded!');
        setTimeout(() => setMgmtNotice(''), 3000);
      }
    } catch (err) {
      setMgmtErr(err.message || 'Could not process passport photo.');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleSaveTeacherDetails = async (e) => {
    e.preventDefault();
    setTeacherDetailErr('');
    setTeacherDetailNotice('');
    if (!teacherDetailForm.full_name.trim() || teacherDetailForm.full_name.trim().length < 2) {
      return setTeacherDetailErr('Teacher full name is required.');
    }
    const dobClean = (teacherDetailForm.dob || '').replace(/\D/g, '');
    if (dobClean && !isValidDobDDMMYYYY(dobClean)) return setTeacherDetailErr(L.dobInvalidErr);
    setSavingTeacherDetail(true);
    try {
      const payload = {
        school_id: activeSchoolId,
        emp_code: teacherDetailForm.emp_code.trim(),
        full_name: teacherDetailForm.full_name.trim(),
        subject: teacherDetailForm.subject.trim(),
        primary_class_section: teacherDetailForm.primary_class_section.trim(),
        assigned_classes: teacherDetailForm.assigned_classes.trim(),
        is_primary_teacher: Boolean(teacherDetailForm.is_primary_teacher),
        is_subject_teacher: Boolean(teacherDetailForm.is_subject_teacher),
        experience_years: teacherDetailForm.experience_years.trim(),
        education: teacherDetailForm.education.trim(),
        email: teacherDetailForm.email.trim(),
        phone: teacherDetailForm.phone.trim(),
        alt_phone: teacherDetailForm.alt_phone.trim(),
        dob: dobClean,
        joining_date: teacherDetailForm.joining_date.trim(),
        address: teacherDetailForm.address.trim(),
        emergency_contact: teacherDetailForm.emergency_contact.trim(),
        login_pin: teacherDetailForm.login_pin.trim() || '1234',
      };
      const isNew = !teacherDetailForm.id;
      const res = await fetch(isNew ? '/api/v1/teachers' : `/api/v1/teachers/${teacherDetailForm.id}`, {
        method: isNew ? 'POST' : 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return setTeacherDetailErr(data.detail || 'Could not save teacher details.');
      broadcastClassroomSync({ type: 'TEACHER_SYNC', school_id: activeSchoolId, teacher_id: data.id });
      await fetchClassData(activeGrade, activeTestId, roleView, activeSchoolId);
      if (data.id) {
        setSelectedTeacherId(data.id);
        setTeacherDetailForm(emptyTeacherDetail(data, activeGrade));
      }
      setTeacherDetailNotice('Teacher details saved & synced across Teacher, Student, Admin & DB!');
      setTimeout(() => setTeacherDetailNotice(''), 3500);
    } finally {
      setSavingTeacherDetail(false);
    }
  };

  const handleUploadTeacherPhoto = async (teacherId, file) => {
    if (!teacherId || !file) return;
    setTeacherDetailErr('');
    setUploadingPhoto(true);
    try {
      const dataUrl = await compressPassportPhoto(file);
      const res = await fetch(`/api/v1/teachers/${teacherId}/photo`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ photo_data: dataUrl }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'Could not upload teacher passport photo.');
      setTeacherDetailForm((prev) => ({ ...prev, has_photo: true }));
      broadcastClassroomSync({ type: 'TEACHER_SYNC', school_id: activeSchoolId, teacher_id: teacherId });
      await fetchClassData(activeGrade, activeTestId, roleView, activeSchoolId);
      setTeacherDetailNotice('Passport photo uploaded (viewable only in Teacher View).');
      setTimeout(() => setTeacherDetailNotice(''), 3500);
    } catch (err) {
      setTeacherDetailErr(err.message || 'Could not upload photo.');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleRemoveTeacherPhoto = async (teacherId) => {
    if (!teacherId) return;
    const res = await fetch(`/api/v1/teachers/${teacherId}/photo`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ photo_data: '' }),
    });
    if (res.ok) {
      setTeacherDetailForm((prev) => ({ ...prev, has_photo: false }));
      broadcastClassroomSync({ type: 'TEACHER_SYNC', school_id: activeSchoolId, teacher_id: teacherId });
      await fetchClassData(activeGrade, activeTestId, roleView, activeSchoolId);
      setTeacherDetailNotice('Teacher passport photo removed.');
      setTimeout(() => setTeacherDetailNotice(''), 3000);
    }
  };

  const handleUploadStudentPhoto = async (studentId, file) => {
    if (!studentId || !file) return;
    setDetailError('');
    setUploadingPhoto(true);
    try {
      const dataUrl = await compressPassportPhoto(file);
      const res = await fetch(`/api/v1/students/${studentId}/photo`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ photo_data: dataUrl }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || 'Could not upload student passport photo.');
      broadcastClassroomSync({ type: 'STUDENT_SYNC', school_id: activeSchoolId, student_id: studentId });
      await fetchClassData(activeGrade, activeTestId, roleView, activeSchoolId);
      setDetailSavedNotice('Passport photo uploaded (viewable only in Student View).');
      setTimeout(() => setDetailSavedNotice(''), 3500);
    } catch (err) {
      setDetailError(err.message || 'Could not upload photo.');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleRemoveStudentPhoto = async (studentId) => {
    if (!studentId) return;
    const res = await fetch(`/api/v1/students/${studentId}/photo`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ photo_data: '' }),
    });
    if (res.ok) {
      broadcastClassroomSync({ type: 'STUDENT_SYNC', school_id: activeSchoolId, student_id: studentId });
      await fetchClassData(activeGrade, activeTestId, roleView, activeSchoolId);
      setDetailSavedNotice('Student passport photo removed.');
      setTimeout(() => setDetailSavedNotice(''), 3000);
    }
  };

  const handleSubmitStudentFeedback = async (e, forcedTestId = null) => {
    e.preventDefault();
    setFbErrorMsg('');
    setFbSuccessMsg('');
    const targetTestId = forcedTestId != null ? Number(forcedTestId) : (fbTestId ? Number(fbTestId) : (activeTestId ? Number(activeTestId) : null));
    if (!(fbRating >= 1 && fbRating <= 5)) {
      return setFbErrorMsg('Please select a star rating (1–5).');
    }
    const targetTest = tests.find((t) => Number(t.id) === Number(targetTestId));
    const stuObj = ownStudent || students.find((s) => s.id === selectedReportStuId) || students[0] || null;
    setFbSubmitting(true);
    try {
      const res = await fetch('/api/v1/teacher-reviews', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          school_id: activeSchoolId,
          grade: activeGrade,
          test_id: targetTestId,
          test_name: targetTest ? targetTest.name : activeTestLabel,
          teacher_id: null,
          student_id: stuObj ? stuObj.id : null,
          student_name: stuObj ? stuObj.full_name : '',
          is_anonymous: fbAnon,
          rating: Number(fbRating),
          feedback: fbText.trim(),
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setFbErrorMsg(err.detail || 'Could not submit feedback');
        return;
      }
      setFbText('');
      setFbSuccessMsg(L.feedbackSubmittedToast);
      if (stuObj) {
        const p = new URLSearchParams({ grade: activeGrade, student_id: String(stuObj.id) });
        if (activeSchoolId != null) p.set('school_id', String(activeSchoolId));
        const rSub = await fetch(`/api/v1/teacher-reviews/submitted?${p.toString()}`);
        if (rSub.ok) setSubmittedReviewKeys(await rSub.json());
      }
      setTimeout(() => setFbSuccessMsg(''), 5000);
    } finally {
      setFbSubmitting(false);
    }
  };

  // ---------- Academic Calendar & WhatsApp Group Handlers ----------
  const handleSaveWaGroup = async (e) => {
    e.preventDefault();
    if (!isMgmt || !waGroup?.id) return;
    const res = await fetch(`/api/v1/whatsapp-groups/${waGroup.id}?view=management`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        group_name: waGroupNameDraft.trim(),
        invite_link: waGroupLinkDraft.trim(),
        webhook_url: waGroupWebhookDraft.trim(),
        auto_remind_enabled: waGroupAutoRemind,
      }),
    });
    if (res.ok) {
      const updated = await res.json();
      setWaGroup(updated);
      alert(L.waGroupSavedToast);
    }
  };

  const handleSyncWaGroup = async () => {
    if (!isMgmt || !waGroup?.id) return;
    const res = await fetch(`/api/v1/whatsapp-groups/${waGroup.id}/sync?view=management`, { method: 'POST' });
    if (res.ok) {
      const synced = await res.json();
      setWaGroup(synced);
    }
  };

  const handleSaveCalendarEvent = async (e) => {
    e.preventDefault();
    if (!isMgmt || !calFormTitle.trim() || !calFormDate) return;
    setSavingCalEvent(true);
    try {
      const targetGrade = calFormScope === 'ALL' ? 'ALL' : activeGrade;
      const bodyPayload = {
        school_id: activeSchoolId,
        grade: targetGrade,
        event_type: calFormType,
        title: calFormTitle.trim(),
        description: calFormDesc.trim(),
        event_date: calFormDate,
        event_time: calFormStart.trim(),
        end_time: calFormEnd.trim(),
        venue: calFormVenue.trim(),
        remind_days_before: Number(calFormRemindDays) || 0,
        send_reminder_now: Boolean(calFormSendNow),
      };
      const url = editingCalId
        ? `/api/v1/calendar/events/${editingCalId}?view=management`
        : '/api/v1/calendar/events?view=management';
      const method = editingCalId ? 'PATCH' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(bodyPayload),
      });
      if (res.ok) {
        const data = await res.json();
        setEditingCalId(null);
        setCalFormTitle('');
        setCalFormDesc('');
        setCalFormVenue('');
        setCalFormSendNow(false);
        await fetchClassData(activeGrade, activeTestId, roleView, activeSchoolId);
        if (data?.reminder_dispatch) {
          setCalReminderDispatch(data.reminder_dispatch);
        }
      }
    } finally {
      setSavingCalEvent(false);
    }
  };

  const handleEditCalendarEvent = (ev) => {
    if (!isMgmt) return;
    setEditingCalId(ev.id);
    setCalFormScope(String(ev.grade || 'ALL').toUpperCase() === 'ALL' ? 'ALL' : 'CLASS');
    setCalFormType(ev.event_type || 'EVENT');
    setCalFormTitle(ev.title || '');
    setCalFormDate(ev.event_date || new Date().toISOString().slice(0, 10));
    setCalFormStart(ev.event_time || '');
    setCalFormEnd(ev.end_time || '');
    setCalFormVenue(ev.venue || '');
    setCalFormDesc(ev.description || '');
    setCalFormRemindDays(ev.remind_days_before ?? 1);
    setCalFormSendNow(false);
  };

  const handleDeleteCalendarEvent = async (ev) => {
    if (!isMgmt || !window.confirm(`Delete "${ev.title}" from the calendar?`)) return;
    const res = await fetch(`/api/v1/calendar/events/${ev.id}?view=management`, { method: 'DELETE' });
    if (res.ok) fetchClassData(activeGrade, activeTestId, roleView, activeSchoolId);
  };

  const handleSendCalendarReminder = async (ev) => {
    if (!isMgmt) return;
    const res = await fetch(`/api/v1/calendar/events/${ev.id}/send-reminder?view=management`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ actor: teacherDisplayName }),
    });
    if (res.ok) {
      const dispatchData = await res.json();
      setCalReminderDispatch(dispatchData);
      await fetchClassData(activeGrade, activeTestId, roleView, activeSchoolId);
    }
  };

  const handleRunAllDueReminders = async () => {
    if (!isMgmt) return;
    const p = new URLSearchParams({ grade: activeGrade, view: 'management' });
    if (activeSchoolId != null) p.set('school_id', String(activeSchoolId));
    const res = await fetch(`/api/v1/calendar/reminders/run-due?${p.toString()}`, { method: 'POST' });
    if (res.ok) {
      const data = await res.json();
      await fetchClassData(activeGrade, activeTestId, roleView, activeSchoolId);
      if (data.results && data.results.length > 0) {
        setCalReminderDispatch(data.results[0]);
      }
    }
  };

  const openWhatsAppAlert = (stu) => {
    const initialMsg = L.waAlertMsg(
      activeSchoolShort,
      stu.full_name,
      num(stu.roll_no),
      formatClassLabel(stu.grade || activeGrade, lang),
      statusLabel(stu.status)
    );
    setWaDraftMsg(initialMsg);
    setWaOpenedKeys({});
    setWaAlertStudent(stu);
  };

  const launchWaForRecipient = (rec, messageText) => {
    const url = `https://wa.me/${rec.waPhone}?text=${encodeURIComponent(messageText)}`;
    window.open(url, '_blank', 'noopener,noreferrer');
    setWaOpenedKeys((prev) => ({ ...prev, [rec.key]: true }));
  };

  const launchWaForAll = (recipients, messageText) => {
    recipients.forEach((rec, idx) => {
      if (idx === 0) {
        launchWaForRecipient(rec, messageText);
      } else {
        setTimeout(() => launchWaForRecipient(rec, messageText), 250 * idx);
      }
    });
  };

  // Live preview calculations inside Student Reports editor
  const liveCalc = (() => {
    let obtSum = 0;
    let totSum = 0;
    let count = 0;
    subjects.forEach((sub) => {
      const entry = markDraft[sub.id];
      if (!entry) return;
      const o = parseFloat(entry.obtained);
      const t = parseFloat(entry.total);
      if (String(entry.obtained).trim() !== '' && Number.isFinite(o) && Number.isFinite(t) && t > 0) {
        obtSum += o;
        totSum += t;
        count += 1;
      }
    });
    const pct = totSum > 0 ? Math.round((obtSum / totSum) * 10000) / 100 : null;
    return { obtSum: Math.round(obtSum * 100) / 100, totSum: Math.round(totSum * 100) / 100, count, pct, grade: computeGrade(pct) };
  })();

  const navItems = [
    { id: 'home', label: L.navHome, bg: 'linear-gradient(135deg,#8b5cf6,#6d28d9)', emoji: '🏠' },
    ...(canManageStaffDetails ? [
      { id: 'management_details', label: 'Management Details', bg: 'linear-gradient(135deg,#1e3a8a,#312e81)', emoji: '🏛️' },
      { id: 'teacher_details', label: 'Teacher Details', bg: 'linear-gradient(135deg,#0284c7,#0369a1)', emoji: '👩‍🏫' },
    ] : []),
    { id: 'details', label: L.navDetails, bg: 'linear-gradient(135deg,#6366f1,#4338ca)', emoji: '🪪' },
    { id: 'attendance', label: L.navAttendance, bg: 'linear-gradient(135deg,#38bdf8,#2563eb)', emoji: '📋' },
    { id: 'reports', label: L.navReports, bg: 'linear-gradient(135deg,#34d399,#16a34a)', emoji: '📊' },
    { id: 'diary', label: L.navDiary, bg: 'linear-gradient(135deg,#f59e0b,#ea580c)', emoji: '📓' },
    { id: 'notices', label: L.navNotices, bg: 'linear-gradient(135deg,#fb7185,#dc2626)', emoji: '📢' },
    { id: 'analytics', label: L.navAnalytics, bg: 'linear-gradient(135deg,#84cc16,#16a34a)', emoji: '📈' },
    { id: 'hpc', label: L.navHpc, bg: 'linear-gradient(135deg,#475569,#0f172a)', emoji: '🎓' },
    { id: 'fees', label: L.navFees, bg: 'linear-gradient(135deg,#14b8a6,#0891b2)', emoji: '💳' },
    { id: 'certs', label: L.navCerts, bg: 'linear-gradient(135deg,#eab308,#ca8a04)', emoji: '📜' },
    { id: 'calendar', label: L.navCalendar, bg: 'linear-gradient(135deg,#10b981,#047857)', emoji: '📅' },
    { id: 'ptm', label: L.navPtm, bg: 'linear-gradient(135deg,#a855f7,#7c3aed)', emoji: '🗓️' },
    { id: 'schedule', label: 'Weekly Schedule', bg: 'linear-gradient(135deg,#2563eb,#0d9488)', emoji: '🗓️' },
    { id: 'leaves', label: 'Leave Management', bg: 'linear-gradient(135deg,#0ea5e9,#4f46e5)', emoji: '📝' },
    { id: 'teachers', label: L.navTeachers, bg: 'linear-gradient(135deg,#ec4899,#be185d)', emoji: '👩‍🏫' },
    ...(canManageStaffDetails ? [
      { id: 'log_status', label: 'Log Status', bg: 'linear-gradient(135deg,#0f172a,#334155)', emoji: '📜' },
    ] : []),
    { id: 'exam_feedback', label: L.navExamFeedback, bg: 'linear-gradient(135deg,#f59e0b,#d97706)', emoji: '⭐' },
  ].filter((item) => item.id === 'home' || canView(item.id));

  // Strict single-student isolation in Student View (never expose other students)
  const scopedStudents = isStudentSession
    ? students.filter((s) => Number(s.id) === loggedInStudentId)
    : isStudentView
      ? students.filter((s) => s.id === (selectedDetailStuId || selectedReportStuId || students[0]?.id)).slice(0, 1)
      : students;
  const ownStudent = scopedStudents[0] || null;
  const studentDisplayGrade = formatClassLabel(ownStudent?.grade || activeGrade, lang);
  const scopedDropoffAlerts = isStudentView
    ? dropoffAlerts.filter((al) => ownStudent && Number(al.student_id) === Number(ownStudent.id))
    : dropoffAlerts;
  const scopedPtmSlots = isStudentView
    ? ptmSlots.filter((sl) => ownStudent && Number(sl.student_id) === Number(ownStudent.id))
    : ptmSlots;
  const scopedCertificates = isStudentView
    ? certificates.filter((c) => ownStudent && Number(c.student_id) === Number(ownStudent.id))
    : certificates;

  // Reusable Sub-Section Top Bar — classroom pill is hidden in Student View and on school-wide tabs (Leave Management & Weekly Schedule)
  const renderSubSectionBar = (includeActiveClass = true) => {
    const hideByPref = uiPrefs.hide_active_class_all_views
      || (activeTab === 'leaves' && uiPrefs.hide_active_class_in_leaves)
      || (activeTab === 'schedule' && uiPrefs.hide_active_class_in_schedule);
    const showClassPill = includeActiveClass && !isStudentView && !hideByPref;
    return (
    <div className="sl-subbar no-print">
      <button type="button" onClick={() => setActiveTab('home')} className="sl-btn" style={{ borderRadius: '999px', fontSize: '12.5px' }}>
        {L.backToHub}
      </button>
      {showClassPill && (
        <div className="sl-class-pill">
          <span style={{ fontSize: '11px', fontWeight: 800, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
            {L.activeClassLabel}
          </span>
          <select
            value={activeGrade}
            onChange={(e) => setActiveGrade(e.target.value)}
            className="sl-input"
            style={{ padding: '5px 9px', fontWeight: 700, fontSize: '13px', background: '#f8fafc' }}
          >
            {classes.map((c) => (
              <option key={c.label} value={c.label}>
                {L.classWord} {formatClassLabel(c.label, lang)}
              </option>
            ))}
          </select>
          {canFeature('manage_classes') && (
            <button
              type="button"
              onClick={() => { setClassError(''); setShowClassModal(true); }}
              style={{ padding: '5px 10px', borderRadius: '8px', border: '1px solid #c7d2fe', background: '#eef2ff', color: '#3730a3', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}
            >
              {L.sectionsBtn}
            </button>
          )}

        </div>
      )}
    </div>
    );
  };

  const selectedHpcStu = isStudentView ? ownStudent : (students.find((s) => s.id === selectedHpcStuId) || students[0] || null);
  const selectedDetailStu = isStudentView ? ownStudent : (students.find((s) => s.id === selectedDetailStuId) || students[0] || null);
  const selectedHpcRep = selectedHpcStu ? reportsByStudent[selectedHpcStu.id] : null;
  const selectedReportStu = isStudentView ? ownStudent : (students.find((s) => s.id === selectedReportStuId) || students[0] || null);
  const selectedReportObj = selectedReportStu ? reportsByStudent[selectedReportStu.id] : null;

  if (authChecking || !authSession) {
    const fallbackLoginRole = INITIAL_URL_AUTH.roleHint || 'management';
    return (
      <div style={{ minHeight: '100vh', background: '#090e1a', color: '#ffffff', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '24px', textAlign: 'center', fontFamily: 'Inter, system-ui, sans-serif' }}>
        <div style={{ width: '48px', height: '48px', borderRadius: '14px', background: 'linear-gradient(135deg, #4f46e5, #10b981)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800, fontSize: '18px', marginBottom: '12px' }}>SL</div>
        {authError ? (
          <div style={{ maxWidth: '440px', background: '#111827', border: '1px solid #374151', borderRadius: '16px', padding: '20px' }}>
            <div style={{ fontSize: '16px', fontWeight: 800, color: '#fca5a5' }}>Unable to Verify Session</div>
            <div style={{ fontSize: '12.5px', color: '#cbd5e1', marginTop: '8px', lineHeight: 1.5 }}>{authError}</div>
            <div style={{ display: 'flex', justifyContent: 'center', gap: '10px', marginTop: '16px', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => window.location.reload()}
                style={{ padding: '8px 16px', borderRadius: '10px', border: 'none', background: '#4f46e5', color: '#fff', fontWeight: 700, fontSize: '12.5px', cursor: 'pointer' }}
              >
                Retry Connection
              </button>
              <a
                href={getLoginPageUrl(fallbackLoginRole)}
                style={{ padding: '8px 16px', borderRadius: '10px', border: '1px solid #475569', color: '#e2e8f0', textDecoration: 'none', fontWeight: 700, fontSize: '12.5px' }}
              >
                Back to Login
              </a>
            </div>
          </div>
        ) : (
          <>
            <div style={{ fontSize: '16px', fontWeight: 800 }}>Verifying ShikshaLite Session…</div>
            <div style={{ fontSize: '12.5px', color: '#94a3b8', marginTop: '4px' }}>Locking workspace to your verified role and school</div>
          </>
        )}
      </div>
    );
  }

  const authRoleMeta = {
    admin: { icon: '🛡️', bg: '#0f172a', fg: '#6ee7b7' },
    management: { icon: '🏫', bg: '#e0e7ff', fg: '#3730a3' },
    teacher: { icon: '👩‍🏫', bg: '#e0f2fe', fg: '#075985' },
    student: { icon: '🎓', bg: '#d1fae5', fg: '#065f46' },
  }[authSession.role] || { icon: '🔒', bg: '#e2e8f0', fg: '#334155' };

  return (
    <div className="sl-shell">
      <style>{APP_CSS}</style>

      {/* Top Header Bar */}
      <header className="sl-header no-print">
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
          <button
            type="button"
            title={L.reloadDashboard}
            aria-label={L.reloadDashboard}
            className="sl-logo-btn"
            style={{
              background: activeSchool.primary_color
                ? `linear-gradient(135deg, ${activeSchool.primary_color}, #10b981)`
                : undefined,
              overflow: 'hidden',
            }}
            onClick={() => {
              setActiveTab('home');
              window.location.reload();
            }}
          >
            {activeSchool.logo_url ? (
              <img src={activeSchool.logo_url} alt={activeSchoolShort} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
            ) : (
              <svg width="20" height="20" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.2">
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
              </svg>
            )}
          </button>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <div style={{ fontWeight: 800, fontSize: '17px', lineHeight: 1.1 }}>{activeSchoolShort || L.brandName}</div>
              {associatedSchools.length > 1 && (
                <select
                  aria-label="Switch School"
                  value={activeSchoolId || ''}
                  onChange={(e) => handleSwitchAssociatedSchool(e.target.value)}
                  style={{ fontSize: '11.5px', fontWeight: 700, padding: '2px 8px', borderRadius: '8px', border: '1px solid #c7d2fe', background: '#eef2ff', color: '#3730a3', cursor: 'pointer' }}
                >
                  {associatedSchools.map((sc) => (
                    <option key={sc.id} value={sc.id}>{sc.short_name}{sc.branch ? ` (${sc.branch})` : ''}</option>
                  ))}
                </select>
              )}
            </div>
            <div style={{ marginTop: '3px', display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '11.5px', fontWeight: 700, color: '#475569', flexWrap: 'wrap' }}>
              <span>{L.brandName}</span>
              {activeSchool.branch && (<><span>•</span><span>{activeSchool.branch}</span></>)}
              <span>•</span>
              <span style={{ fontFamily: 'monospace', background: '#f1f5f9', border: '1px solid #e2e8f0', borderRadius: '6px', padding: '1px 6px' }}>
                {L.udiseShort}: {num(activeSchool.udise)}
              </span>
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          {/* Language Switcher: EN | हिन्दी | ಕನ್ನಡ */}
          <div style={{ display: 'inline-flex', background: '#f1f5f9', padding: '3px', borderRadius: '9px', border: '1px solid #e2e8f0' }} role="group" aria-label={L.languageAria}>
            {[
              { code: 'en', label: 'EN' },
              { code: 'hi', label: 'हिन्दी' },
              { code: 'kn', label: 'ಕನ್ನಡ' },
            ].map((opt) => (
              <button
                key={opt.code}
                type="button"
                onClick={() => handleLanguageChange(opt.code)}
                style={{
                  padding: '5px 10px',
                  borderRadius: '7px',
                  border: 'none',
                  fontSize: '12.5px',
                  fontWeight: 700,
                  cursor: 'pointer',
                  background: lang === opt.code ? '#ffffff' : 'transparent',
                  color: lang === opt.code ? '#4f46e5' : '#475569',
                  boxShadow: lang === opt.code ? '0 1px 2px rgba(15,23,42,0.08)' : 'none',
                }}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Role View Switcher (Unlocked ONLY for Main Admin) */}
          {!isRoleLocked && (
            <div style={{ display: 'inline-flex', background: '#f1f5f9', padding: '3px', borderRadius: '9px', border: '1px solid #e2e8f0' }}>
              <button
                type="button"
                onClick={() => handleRoleSwitch('management')}
                style={{ padding: '6px 11px', borderRadius: '7px', border: 'none', fontSize: '12.5px', fontWeight: 700, cursor: 'pointer', background: roleView === 'management' ? '#4f46e5' : 'transparent', color: roleView === 'management' ? '#fff' : '#475569' }}
              >
                {L.management}
              </button>
              <button
                type="button"
                onClick={() => handleRoleSwitch('teacher')}
                style={{ padding: '6px 11px', borderRadius: '7px', border: 'none', fontSize: '12.5px', fontWeight: 700, cursor: 'pointer', background: roleView === 'teacher' ? '#0284c7' : 'transparent', color: roleView === 'teacher' ? '#fff' : '#475569' }}
              >
                {L.teacherView}
              </button>
              <button
                type="button"
                onClick={() => handleRoleSwitch('student')}
                style={{ padding: '6px 11px', borderRadius: '7px', border: 'none', fontSize: '12.5px', fontWeight: 700, cursor: 'pointer', background: roleView === 'student' ? '#10b981' : 'transparent', color: roleView === 'student' ? '#fff' : '#475569' }}
              >
                {L.studentView}
              </button>
            </div>
          )}

          {/* Real-Time Sync Indicator */}
          <span
            title={realtimeConnected ? 'Real-Time Server-Sent Events sync active across Admin, Prototype, App & DB' : 'Reconnecting real-time sync…'}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '4px 10px',
              borderRadius: '999px',
              fontSize: '11.5px',
              fontWeight: 700,
              background: realtimeConnected ? '#ecfdf5' : '#fffbeb',
              border: `1px solid ${realtimeConnected ? '#a7f3d0' : '#fde68a'}`,
              color: realtimeConnected ? '#047857' : '#92400e',
            }}
          >
            <span style={{ width: '7px', height: '7px', borderRadius: '999px', background: realtimeConnected ? '#10b981' : '#f59e0b' }} />
            <span>{realtimeConnected ? '⚡ Real-Time' : 'Syncing…'}</span>
          </span>

          {/* Signed-in User Badge */}
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '999px', padding: '4px 11px', fontSize: '12px', fontWeight: 700, color: '#0f172a' }}>
            {authSession.photo_data && ((authSession.role === 'teacher' && roleView === 'teacher') || (authSession.role === 'student' && roleView === 'student') || (authSession.role === 'management' && roleView === 'management')) ? (
              <img
                src={authSession.photo_data}
                alt={authSession.display_name}
                style={{ width: '22px', height: '28px', objectFit: 'cover', borderRadius: '4px', border: '1px solid #cbd5e1' }}
              />
            ) : (
              <span>{authRoleMeta.icon}</span>
            )}
            <span style={{ maxWidth: '150px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{authSession.display_name || authSession.role}</span>
            <span style={{ padding: '2px 6px', borderRadius: '6px', fontSize: '10px', fontWeight: 800, textTransform: 'uppercase', background: authRoleMeta.bg, color: authRoleMeta.fg }}>
              {authSession.role}
            </span>
          </div>

          {isMgmt && (
            <button
              type="button"
              onClick={openPermissionsModal}
              className="sl-btn"
              style={{ background: '#eef2ff', borderColor: '#c7d2fe', color: '#3730a3', fontWeight: 700 }}
            >
              {L.permissionsBtn}
            </button>
          )}
          {authSession.role === 'admin' && (
            <a
              href={`/admin?auth_token=${encodeURIComponent(authSession.token)}`}
              className="sl-btn"
              style={{ textDecoration: 'none', background: '#0f172a', color: '#6ee7b7', borderColor: '#334155', fontWeight: 700 }}
            >
              ← Main Admin
            </a>
          )}
          <a
            href={`/${activeSchool.slug ? `${encodeURIComponent(activeSchool.slug)}/dashboard` : 'prototype'}?${new URLSearchParams({ ...(activeSchoolId != null ? { school_id: String(activeSchoolId) } : {}), role: roleView, auth_token: authSession.token }).toString()}`}
            target="_blank"
            rel="noreferrer"
            className="sl-btn"
            style={{ textDecoration: 'none' }}
          >
            {L.prototype}
          </a>
          <button
            type="button"
            onClick={handleSignOut}
            className="sl-btn"
            style={{ background: '#fff1f2', borderColor: '#fecdd3', color: '#be123c', fontWeight: 700 }}
          >
            Sign Out
          </button>
        </div>
      </header>

      {!isAppAccessGranted ? (
        <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '32px' }}>
          <div className="sl-card" style={{ maxWidth: '480px', textAlign: 'center', padding: '32px 26px' }}>
            <div style={{ fontSize: '36px', marginBottom: '10px' }}>🔒</div>
            <h2 style={{ margin: '0 0 8px', fontSize: '20px', fontWeight: 800, color: '#0f172a' }}>{activeSchoolName}</h2>
            <p style={{ margin: '0 0 14px', fontSize: '13.5px', color: '#475569', lineHeight: 1.55 }}>
              App &amp; Main System access for this school is currently paused by the Main Admin Team. Please contact your ShikshaLite Main Administrator to grant access.
            </p>
            <div style={{ fontSize: '12px', fontFamily: 'monospace', color: '#64748b' }}>
              {L.udiseShort}: {num(activeSchool.udise)}
            </div>
          </div>
        </div>
      ) : (
      /* Main Body: Crisp White Sidebar + Soft Gray Workspace */
      <div className="sl-body">
        <aside className={`sl-sidebar ${uiPrefs.scrollable_sidebar ? 'sl-sidebar-sticky' : ''} no-print`}>
          <nav className="sl-sidebar-scroll">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`sl-nav-btn ${activeTab === item.id ? 'active' : ''}`}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: '11px', minWidth: 0 }}>
                  <span className="sl-nav-icon" style={{ background: item.bg }}>{item.emoji}</span>
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.label}</span>
                </span>
                <span style={{ fontSize: '16px', opacity: 0.65 }}>›</span>
              </button>
            ))}
          </nav>

          <div style={{ paddingTop: '14px', borderTop: '1px solid #f1f5f9' }}>
            <button type="button" onClick={() => setShowSupportModal(true)} className="sl-support-btn">
              <span>🎧</span>
              <span>{L.support}</span>
            </button>
          </div>
        </aside>

        <main className="sl-main">
          {/* ================= 1. DASHBOARD HUB (NO ACTIVE CLASS ON MAIN PAGE) ================= */}
          {activeTab === 'home' && (
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: '12px' }}>
                <div>
                  <div style={{ fontSize: '14px', color: '#64748b', fontWeight: 500 }}>{getGreeting(now, L)}</div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', marginTop: '3px' }}>
                    <h1 style={{ margin: 0, fontSize: '26px', fontWeight: 700, color: '#1e293b', textTransform: 'uppercase' }}>
                      {authSession?.display_name || activeSchoolShort}
                    </h1>
                  </div>
                  {activeSchool.welcome_message && (
                    <div style={{ marginTop: '4px', fontSize: '13.5px', fontWeight: 700, color: activeSchool.primary_color || '#4f46e5' }}>
                      {activeSchool.welcome_message}
                    </div>
                  )}
                  <p style={{ margin: '5px 0 0', fontSize: '13.5px', color: '#64748b' }}>
                    {L.hubSubtitle(activeSchoolName, !canFeature('show_raw_marks'))}
                  </p>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  {isStudentView && (
                    <div className="sl-class-pill" style={{ borderRadius: '999px', padding: '5px 14px' }}>
                      <span style={{ fontSize: '11px', fontWeight: 800, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                        {L.activeClassLabel}
                      </span>
                      <span style={{ padding: '4px 11px', borderRadius: '999px', background: '#f8fafc', border: '1px solid #e2e8f0', fontWeight: 800, fontSize: '13px', color: '#0f172a' }}>
                        {L.classWord} {studentDisplayGrade}
                      </span>
                    </div>
                  )}
                  <span style={{ padding: '6px 13px', borderRadius: '999px', background: '#fff', border: '1px solid #e2e8f0', fontSize: '12.5px', fontWeight: 600, color: '#475569' }}>
                    🕒 {formatClock(now, lang)}
                  </span>
                  <span style={{ padding: '6px 13px', borderRadius: '999px', background: '#fff', border: '1px solid #e2e8f0', fontSize: '12.5px', fontWeight: 600, color: '#475569' }}>
                    📅 {todayFormatted(now, lang)}
                  </span>
                </div>
              </div>

              {/* Read-only Teacher Profile Card with Passport Photo (Viewable ONLY in Teacher View) */}
              {roleView === 'teacher' && (() => {
                const loggedTeacher = (authSession.role === 'teacher'
                  ? teachers.find((t) => Number(t.id) === Number(authSession.subject_id || authSession.meta?.teacher_id))
                  : teachers[0]) || null;
                const photoSrc = (authSession.role === 'teacher' ? authSession.photo_data : '') || loggedTeacher?.photo_data || '';
                if (!loggedTeacher && !photoSrc) return null;
                return (
                  <div className="sl-card" style={{ marginTop: '16px', display: 'flex', alignItems: 'center', gap: '16px', flexWrap: 'wrap', background: 'linear-gradient(135deg,#f0f9ff,#ffffff)', borderColor: '#bae6fd' }}>
                    <div style={{ width: '78px', height: '100px', borderRadius: '10px', border: '2px solid #cbd5e1', background: '#f8fafc', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                      {photoSrc ? (
                        <img src={photoSrc} alt={loggedTeacher?.full_name || authSession.display_name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                      ) : (
                        <span style={{ fontSize: '28px' }}>👩‍🏫</span>
                      )}
                    </div>
                    <div style={{ flex: 1, minWidth: '200px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <strong style={{ fontSize: '17px', color: '#0f172a' }}>{loggedTeacher?.full_name || authSession.display_name}</strong>
                        {loggedTeacher?.emp_code && <span style={{ fontSize: '11px', fontFamily: 'monospace', fontWeight: 700, padding: '2px 7px', borderRadius: '6px', background: '#e0f2fe', color: '#0369a1' }}>{loggedTeacher.emp_code}</span>}
                        {loggedTeacher?.is_primary_teacher && <span style={{ fontSize: '11px', fontWeight: 800, padding: '2px 8px', borderRadius: '999px', background: '#dcfce7', color: '#166534' }}>Primary / Class Teacher</span>}
                        {loggedTeacher?.is_subject_teacher && <span style={{ fontSize: '11px', fontWeight: 800, padding: '2px 8px', borderRadius: '999px', background: '#eef2ff', color: '#3730a3' }}>Subject Teacher</span>}
                      </div>
                      <div style={{ fontSize: '12.5px', color: '#475569', marginTop: '5px', display: 'flex', flexWrap: 'wrap', gap: '12px' }}>
                        {loggedTeacher?.primary_class_section && <span>🏫 Class &amp; Section: <strong>{loggedTeacher.primary_class_section}</strong></span>}
                        {loggedTeacher?.subject && <span>📚 Subject: <strong>{loggedTeacher.subject}</strong></span>}
                        {loggedTeacher?.education && <span>🎓 Education: <strong>{loggedTeacher.education}</strong></span>}
                        {loggedTeacher?.experience_years && <span>⏱️ Experience: <strong>{loggedTeacher.experience_years}</strong></span>}
                      </div>
                    </div>
                  </div>
                );
              })()}

              <div className="sl-hub-grid">
                {canManageStaffDetails && (
                  <button type="button" className="sl-tile" onClick={() => setActiveTab('management_details')}>
                    <div className="sl-tile-top">
                      <span className="sl-tile-pill" style={{ background: '#e0e7ff', color: '#1e3a8a', borderColor: '#c7d2fe' }}>
                        {num(mgmtMembers.length)} Member{mgmtMembers.length === 1 ? '' : 's'}
                      </span>
                      <span style={{ fontSize: '42px' }}>🏛️</span>
                    </div>
                    <div className="sl-tile-bottom">Management Details</div>
                  </button>
                )}

                {canManageStaffDetails && (
                  <button type="button" className="sl-tile" onClick={() => setActiveTab('teacher_details')}>
                    <div className="sl-tile-top">
                      <span className="sl-tile-pill" style={{ background: '#e0f2fe', color: '#0369a1', borderColor: '#bae6fd' }}>
                        {num(teachers.length)} Teacher{teachers.length === 1 ? '' : 's'}
                      </span>
                      <HubIcon type="teachers" lang={lang} />
                    </div>
                    <div className="sl-tile-bottom">Teacher Details</div>
                  </button>
                )}

                {canView('details') && (
                  <button type="button" className="sl-tile" onClick={() => setActiveTab('details')}>
                    <div className="sl-tile-top">
                      <span className="sl-tile-pill" style={{ background: '#eef2ff', color: '#4338ca', borderColor: '#c7d2fe' }}>
                        {isStudentView ? (ownStudent ? L.rollHash(num(ownStudent.roll_no)) : L.detailsBtn) : L.pillProfiles(num(students.length))}
                      </span>
                      <HubIcon type="details" lang={lang} />
                    </div>
                    <div className="sl-tile-bottom">{L.tileDetails}</div>
                  </button>
                )}

                {canView('attendance') && (
                  <button type="button" className="sl-tile" onClick={() => setActiveTab('attendance')}>
                    <div className="sl-tile-top">
                      <span className="sl-tile-pill" style={{ background: '#ecfdf5', color: '#047857', borderColor: '#a7f3d0' }}>
                        {isStudentView ? (ownStudent ? statusLabel(ownStudent.status) : L.navAttendance) : L.pillPresent(num(presentCount), num(students.length))}
                      </span>
                      <HubIcon type="attendance" lang={lang} />
                    </div>
                    <div className="sl-tile-bottom">{L.tileAttendance}</div>
                  </button>
                )}

                {canView('reports') && (
                  <button type="button" className="sl-tile" onClick={() => setActiveTab('reports')}>
                    <div className="sl-tile-top">
                      <span className="sl-tile-pill" style={{ background: '#eef2ff', color: '#3730a3', borderColor: '#c7d2fe' }}>
                        {isStudentView
                          ? (activeTestObj
                              ? `${activeTestLabel}${ownStudent && reportsByStudent[ownStudent.id]?.overall_grade ? ` • ${formatGrade(reportsByStudent[ownStudent.id].overall_grade, lang)}` : ''}`
                              : L.pillReports)
                          : (activeTestObj ? `${activeTestLabel} • ${num(gradedCount)}/${num(students.length)}` : L.pillReports)}
                      </span>
                      <HubIcon type="reports" lang={lang} />
                    </div>
                    <div className="sl-tile-bottom">{!canFeature('show_raw_marks') ? L.tileReportsStu : L.tileReportsMgmt}</div>
                  </button>
                )}

                {canView('diary') && (
                  <button type="button" className="sl-tile" onClick={() => setActiveTab('diary')}>
                    <div className="sl-tile-top">
                      <span className="sl-tile-pill" style={{ background: '#fffbeb', color: '#92400e', borderColor: '#fde68a' }}>
                        {L.pillActive(num(diaryEntries.filter((d) => !d.done).length))}
                      </span>
                      <HubIcon type="diary" lang={lang} />
                    </div>
                    <div className="sl-tile-bottom">{L.tileDiary}</div>
                  </button>
                )}

                {canView('notices') && (
                  <button type="button" className="sl-tile" onClick={() => setActiveTab('notices')}>
                    <div className="sl-tile-top">
                      <span className="sl-tile-pill" style={{ background: '#fff1f2', color: '#be123c', borderColor: '#fecdd3' }}>
                        {L.pillNotices(num(notices.length))}
                      </span>
                      <HubIcon type="notices" lang={lang} />
                    </div>
                    <div className="sl-tile-bottom">{L.tileNotices}</div>
                  </button>
                )}

                {canView('analytics') && (
                  <button type="button" className="sl-tile" onClick={() => setActiveTab('analytics')}>
                    <div className="sl-tile-top">
                      <span className="sl-tile-pill" style={{ background: '#f7fee7', color: '#3f6212', borderColor: '#d9f99d' }}>
                        {L.pillLiveCharts}
                      </span>
                      <HubIcon type="analytics" lang={lang} />
                    </div>
                    <div className="sl-tile-bottom">{L.tileAnalytics}</div>
                  </button>
                )}

                {canView('hpc') && (
                  <button type="button" className="sl-tile" onClick={() => setActiveTab('hpc')}>
                    <div className="sl-tile-top">
                      <span className="sl-tile-pill">{L.pillNepPdf}</span>
                      <HubIcon type="hpc" lang={lang} />
                    </div>
                    <div className="sl-tile-bottom">{L.tileHpc}</div>
                  </button>
                )}

                {canView('fees') && (
                  <button type="button" className="sl-tile" onClick={() => setActiveTab('fees')}>
                    <div className="sl-tile-top">
                      <span className="sl-tile-pill" style={{ background: '#f0fdfa', color: '#0f766e', borderColor: '#99f6e4' }}>
                        {isStudentView
                          ? (ownStudent ? getStudentFeeInfo(ownStudent).status : L.navFees)
                          : L.pillFeesPaid(num(feePaidCount), num(feeBillableCount))}
                      </span>
                      <HubIcon type="fees" lang={lang} />
                    </div>
                    <div className="sl-tile-bottom">{L.tileFees}</div>
                  </button>
                )}

                {canView('certs') && (
                  <button type="button" className="sl-tile" onClick={() => setActiveTab('certs')}>
                    <div className="sl-tile-top">
                      <span className="sl-tile-pill" style={{ background: '#fefce8', color: '#854d0e', borderColor: '#fde047' }}>
                        {L.pillCertsCount(num(scopedCertificates.length))}
                      </span>
                      <HubIcon type="certs" lang={lang} />
                    </div>
                    <div className="sl-tile-bottom">{L.tileCerts}</div>
                  </button>
                )}

                {canView('calendar') && (
                  <button type="button" className="sl-tile" onClick={() => setActiveTab('calendar')}>
                    <div className="sl-tile-top">
                      <span className="sl-tile-pill" style={{ background: '#ecfdf5', color: '#047857', borderColor: '#a7f3d0' }}>
                        {L.pillCalendarEvents(num(calendarEvents.length))}
                      </span>
                      <HubIcon type="calendar" lang={lang} />
                    </div>
                    <div className="sl-tile-bottom">{L.tileCalendar}</div>
                  </button>
                )}

                {canView('ptm') && (
                  <button type="button" className="sl-tile" onClick={() => setActiveTab('ptm')}>
                    <div className="sl-tile-top">
                      <span className="sl-tile-pill" style={{ background: '#f5f3ff', color: '#6d28d9', borderColor: '#ddd6fe' }}>
                        {isStudentView ? (scopedPtmSlots.length ? `${num(scopedPtmSlots[0].start_time)}` : '—') : L.pillPtmSlots(num(ptmSlots.length))}
                      </span>
                      <HubIcon type="ptm" lang={lang} />
                    </div>
                    <div className="sl-tile-bottom">{L.tilePtm}</div>
                  </button>
                )}

                {canView('schedule') && (
                  <button type="button" className="sl-tile" onClick={() => setActiveTab('schedule')}>
                    <div className="sl-tile-top">
                      <span className="sl-tile-pill" style={{ background: '#e0f2fe', color: '#0f766e', borderColor: '#99f6e4' }}>
                        {num(scheduleData.summary?.today_periods || 0)} Today • {num(scheduleData.summary?.teaching_periods || 0)}/wk
                      </span>
                      <span style={{ fontSize: '42px' }}>🗓️</span>
                    </div>
                    <div className="sl-tile-bottom">Weekly Schedule</div>
                  </button>
                )}

                {canView('leaves') && (
                  <button type="button" className="sl-tile" onClick={() => setActiveTab('leaves')}>
                    <div className="sl-tile-top">
                      <span className="sl-tile-pill" style={{ background: '#e0f2fe', color: '#0369a1', borderColor: '#bae6fd' }}>
                        {num((leaveSummary.pending || 0) + (leaveSummary.recommended || 0))} Pending
                      </span>
                      <span style={{ fontSize: '42px' }}>📝</span>
                    </div>
                    <div className="sl-tile-bottom">Leave Management</div>
                  </button>
                )}

                {canManageStaffDetails && (
                  <button type="button" className="sl-tile" onClick={() => setActiveTab('teachers')}>
                    <div className="sl-tile-top">
                      <span className="sl-tile-pill" style={{ background: '#fdf2f8', color: '#be185d', borderColor: '#fbcfe8' }}>
                        {L.pillTeachersPresent(num(teachers.filter((t) => t.date_status === 'PRESENT' || t.date_status === 'HALF-DAY').length), num(teachers.length))}
                      </span>
                      <HubIcon type="teachers" lang={lang} />
                    </div>
                    <div className="sl-tile-bottom">{L.tileTeachers}</div>
                  </button>
                )}

                {canManageStaffDetails && (
                  <button type="button" className="sl-tile" onClick={() => setActiveTab('log_status')}>
                    <div className="sl-tile-top">
                      <span className="sl-tile-pill" style={{ background: '#f1f5f9', color: '#0f172a', borderColor: '#cbd5e1' }}>
                        {num(activityLogSummary.total || 0)} Log{(activityLogSummary.total || 0) === 1 ? '' : 's'}
                      </span>
                      <span style={{ fontSize: '42px' }}>📜</span>
                    </div>
                    <div className="sl-tile-bottom">Log Status</div>
                  </button>
                )}

                {roleView === 'student' && (
                  <button type="button" className="sl-tile" onClick={() => setActiveTab('exam_feedback')}>
                    <div className="sl-tile-top">
                      <span className="sl-tile-pill" style={{ background: '#fffbeb', color: '#b45309', borderColor: '#fde68a' }}>
                        {L.pillConfidentialMgmt}
                      </span>
                      <HubIcon type="exam_feedback" lang={lang} />
                    </div>
                    <div className="sl-tile-bottom">{L.tileExamFeedback}</div>
                  </button>
                )}
              </div>
            </div>
          )}


          {/* ================= 1b. MANAGEMENT DETAILS (ADMIN & MANAGEMENT ONLY) ================= */}
          {activeTab === 'management_details' && canManageStaffDetails && (
            <div>
              <div className="sl-subbar no-print">
                <button type="button" onClick={() => setActiveTab('home')} className="sl-btn" style={{ borderRadius: '999px', fontSize: '12.5px' }}>
                  {L.backToHub}
                </button>
                <button
                  type="button"
                  onClick={() => { setSelectedMgmtId(null); setMgmtForm(emptyMgmtMember(null)); setMgmtErr(''); setMgmtNotice(''); }}
                  className="sl-btn-primary"
                >
                  + Add Management Member
                </button>
              </div>
              <div style={{ marginBottom: '16px' }}>
                <h2 style={{ margin: 0, fontSize: '23px', fontWeight: 800 }}>🏛️ Management Details</h2>
                <p style={{ margin: '4px 0 0', fontSize: '13px', color: '#64748b' }}>
                  Principal, Vice Principal &amp; Management leadership profiles with passport-size photo — restricted to Admin &amp; Management
                </p>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(240px, 0.9fr) minmax(360px, 1.7fr)', gap: '18px', alignItems: 'start' }}>
                <div className="sl-card" style={{ padding: 0, overflow: 'hidden' }}>
                  <div style={{ padding: '11px 14px', background: '#f8fafc', borderBottom: '1px solid #e2e8f0', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                    MANAGEMENT ROSTER ({num(mgmtMembers.length)})
                  </div>
                  <div style={{ maxHeight: '600px', overflowY: 'auto' }}>
                    {mgmtMembers.length === 0 ? (
                      <div style={{ padding: '24px', textAlign: 'center', fontSize: '13px', color: '#64748b' }}>No management members yet.</div>
                    ) : mgmtMembers.map((m) => {
                      const active = mgmtForm.id === m.id;
                      return (
                        <div
                          key={m.id}
                          onClick={() => { setSelectedMgmtId(m.id); setMgmtForm(emptyMgmtMember(m)); setMgmtErr(''); setMgmtNotice(''); }}
                          style={{
                            padding: '11px 14px', borderBottom: '1px solid #f1f5f9', cursor: 'pointer',
                            background: active ? '#eff4ff' : '#fff',
                            borderLeft: active ? '4px solid #1e3a8a' : '4px solid transparent',
                            display: 'flex', alignItems: 'center', gap: '10px',
                          }}
                        >
                          <div style={{ width: '36px', height: '46px', borderRadius: '6px', background: '#f1f5f9', border: '1px solid #cbd5e1', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                            {m.photo_data ? <img src={m.photo_data} alt={m.full_name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <span>🏛️</span>}
                          </div>
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontWeight: 700, fontSize: '13.5px' }}>{m.full_name}</div>
                            <div style={{ fontSize: '11.5px', color: '#64748b' }}>{m.designation || 'Management'} {m.emp_code ? `• ${m.emp_code}` : ''}</div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <form onSubmit={handleSaveManagementMember} className="sl-card" style={{ display: 'grid', gap: '14px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', paddingBottom: '12px', borderBottom: '1px solid #e2e8f0', flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                      <div style={{ width: '82px', height: '105px', borderRadius: '10px', border: '2px dashed #cbd5e1', background: '#f8fafc', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                        {mgmtForm.photo_data ? (
                          <img src={mgmtForm.photo_data} alt="Passport" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                        ) : (
                          <span style={{ fontSize: '11px', color: '#64748b', textAlign: 'center', padding: '4px' }}>35×45 mm<br />Passport</span>
                        )}
                      </div>
                      <div style={{ display: 'grid', gap: '6px' }}>
                        <strong style={{ fontSize: '14px' }}>{mgmtForm.id ? 'Edit Management Profile' : 'New Management Profile'}</strong>
                        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                          <label className="sl-btn" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', background: '#eef2ff', borderColor: '#c7d2fe', color: '#3730a3', fontSize: '12px' }}>
                            <span>📷 {uploadingPhoto ? 'Uploading…' : 'Upload Passport Photo'}</span>
                            <input type="file" accept="image/*" onChange={handleUploadManagementPhoto} style={{ display: 'none' }} />
                          </label>
                          {mgmtForm.photo_data && (
                            <button
                              type="button"
                              onClick={async () => {
                                setMgmtForm((prev) => ({ ...prev, photo_data: '' }));
                                if (mgmtForm.id) {
                                  await fetch(`/api/v1/management-details/${mgmtForm.id}/photo`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ photo_data: '' }) });
                                  fetchClassData(activeGrade, activeTestId, roleView, activeSchoolId);
                                }
                              }}
                              className="sl-btn-danger"
                            >
                              Remove Photo
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                    {mgmtForm.id && (
                      <button type="button" onClick={() => handleDeleteManagementMember(mgmtForm)} className="sl-btn-danger">Delete Member</button>
                    )}
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '10px' }}>
                    <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                      Staff / Emp Code
                      <input className="sl-input" placeholder="M-01" value={mgmtForm.emp_code} onChange={(e) => setMgmtForm({ ...mgmtForm, emp_code: e.target.value })} />
                    </label>
                    <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                      Full Name *
                      <input className="sl-input" required placeholder="e.g. Dr. Kavitha Nair" value={mgmtForm.full_name} onChange={(e) => setMgmtForm({ ...mgmtForm, full_name: e.target.value })} />
                    </label>
                    <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                      Designation *
                      <input className="sl-input" list="mgmt-designation-presets" placeholder="Principal / Vice Principal / HR Manager / Admin Officer" value={mgmtForm.designation} onChange={(e) => setMgmtForm({ ...mgmtForm, designation: e.target.value })} />
                      <datalist id="mgmt-designation-presets">
                        <option value="Principal" />
                        <option value="Vice Principal" />
                        <option value="HR Manager" />
                        <option value="HR Executive" />
                        <option value="Admin Officer" />
                        <option value="Office Manager" />
                        <option value="Accountant" />
                        <option value="Operations Coordinator" />
                      </datalist>
                    </label>
                    <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                      Email
                      <input className="sl-input" type="email" placeholder="principal@school.in" value={mgmtForm.email} onChange={(e) => setMgmtForm({ ...mgmtForm, email: e.target.value })} />
                    </label>
                    <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                      Primary Phone
                      <input className="sl-input" inputMode="numeric" maxLength={15} value={mgmtForm.phone} onChange={(e) => setMgmtForm({ ...mgmtForm, phone: e.target.value })} />
                    </label>
                    <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                      Alternate Phone
                      <input className="sl-input" inputMode="numeric" maxLength={15} value={mgmtForm.alt_phone} onChange={(e) => setMgmtForm({ ...mgmtForm, alt_phone: e.target.value })} />
                    </label>
                    <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                      Education / Qualification
                      <input className="sl-input" placeholder="e.g. M.Ed., M.A." value={mgmtForm.education} onChange={(e) => setMgmtForm({ ...mgmtForm, education: e.target.value })} />
                    </label>
                    <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                      Experience (Years)
                      <input className="sl-input" placeholder="e.g. 12 Years" value={mgmtForm.experience_years} onChange={(e) => setMgmtForm({ ...mgmtForm, experience_years: e.target.value })} />
                    </label>
                    <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                      Joining Date
                      <input className="sl-input" type="date" value={mgmtForm.joining_date} onChange={(e) => setMgmtForm({ ...mgmtForm, joining_date: e.target.value })} />
                    </label>
                    <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                      DOB (DDMMYYYY)
                      <input className="sl-input" maxLength={8} placeholder="15081980" value={mgmtForm.dob} onChange={(e) => setMgmtForm({ ...mgmtForm, dob: e.target.value.replace(/\D/g, '').slice(0, 8) })} />
                    </label>
                    <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                      Emergency Contact
                      <input className="sl-input" placeholder="Name & phone" value={mgmtForm.emergency_contact} onChange={(e) => setMgmtForm({ ...mgmtForm, emergency_contact: e.target.value })} />
                    </label>
                  </div>
                  <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                    Residential Address
                    <textarea rows={2} className="sl-input" value={mgmtForm.address} onChange={(e) => setMgmtForm({ ...mgmtForm, address: e.target.value })} />
                  </label>

                  {mgmtErr && <div style={{ color: '#dc2626', fontSize: '13px', fontWeight: 700 }}>{mgmtErr}</div>}
                  {mgmtNotice && <div style={{ color: '#15803d', fontSize: '13px', fontWeight: 700 }}>✓ {mgmtNotice}</div>}

                  <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                    <button type="submit" disabled={savingMgmt} className="sl-btn-primary">
                      {savingMgmt ? L.saving : '💾 Save Management Details'}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}

          {/* ================= 1c. TEACHER DETAILS (ADMIN & MANAGEMENT ONLY — SYNCED EVERYWHERE) ================= */}
          {activeTab === 'teacher_details' && canManageStaffDetails && (
            <div>
              <div className="sl-subbar no-print">
                <button type="button" onClick={() => setActiveTab('home')} className="sl-btn" style={{ borderRadius: '999px', fontSize: '12.5px' }}>
                  {L.backToHub}
                </button>
                <button
                  type="button"
                  onClick={() => { setSelectedTeacherId(null); setTeacherDetailForm(emptyTeacherDetail(null, activeGrade)); setTeacherDetailErr(''); setTeacherDetailNotice(''); }}
                  className="sl-btn-primary"
                >
                  + Add Teacher Details
                </button>
              </div>
              <div style={{ marginBottom: '16px' }}>
                <h2 style={{ margin: 0, fontSize: '23px', fontWeight: 800 }}>👩‍🏫 Teacher Details</h2>
                <p style={{ margin: '4px 0 0', fontSize: '13px', color: '#64748b' }}>
                  Class &amp; Section, Primary / Subject Teacher role, Education, Experience &amp; Passport Photo — changes sync live across Teacher View, Student View, Admin &amp; PostgreSQL
                </p>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(250px, 0.92fr) minmax(360px, 1.68fr)', gap: '18px', alignItems: 'start' }}>
                <div className="sl-card" style={{ padding: 0, overflow: 'hidden' }}>
                  <div style={{ padding: '11px 14px', background: '#f8fafc', borderBottom: '1px solid #e2e8f0', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                    TEACHER ROSTER ({num(teachers.length)})
                  </div>
                  <div style={{ maxHeight: '640px', overflowY: 'auto' }}>
                    {teachers.map((tr) => {
                      const active = teacherDetailForm.id === tr.id;
                      return (
                        <div
                          key={tr.id}
                          onClick={() => { setSelectedTeacherId(tr.id); setTeacherDetailForm(emptyTeacherDetail(tr, activeGrade)); setTeacherDetailErr(''); setTeacherDetailNotice(''); }}
                          style={{
                            padding: '11px 14px', borderBottom: '1px solid #f1f5f9', cursor: 'pointer',
                            background: active ? '#eff4ff' : '#fff',
                            borderLeft: active ? '4px solid #0284c7' : '4px solid transparent',
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                            <strong style={{ fontSize: '13.5px' }}>{tr.emp_code ? `${tr.emp_code} • ` : ''}{tr.full_name}</strong>
                            {tr.has_photo && <span title="Photo uploaded (Viewable in Teacher View)" style={{ fontSize: '11px', fontWeight: 700, color: '#0369a1' }}>📷</span>}
                          </div>
                          <div style={{ fontSize: '11.5px', color: '#64748b', marginTop: '3px' }}>
                            {tr.subject || 'Faculty'}{tr.primary_class_section ? ` • Class ${tr.primary_class_section}` : ''}
                          </div>
                          <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap', marginTop: '4px' }}>
                            {tr.is_primary_teacher && <span style={{ fontSize: '10px', fontWeight: 800, padding: '1px 7px', borderRadius: '999px', background: '#dcfce7', color: '#166534' }}>Primary Teacher</span>}
                            {tr.is_subject_teacher !== false && <span style={{ fontSize: '10px', fontWeight: 800, padding: '1px 7px', borderRadius: '999px', background: '#e0f2fe', color: '#0369a1' }}>Subject Teacher</span>}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <form onSubmit={handleSaveTeacherDetails} className="sl-card" style={{ display: 'grid', gap: '14px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', paddingBottom: '12px', borderBottom: '1px solid #e2e8f0', flexWrap: 'wrap' }}>
                    <div>
                      <strong style={{ fontSize: '15px' }}>{teacherDetailForm.id ? `Edit Teacher: ${teacherDetailForm.full_name}` : 'Add New Teacher'}</strong>
                      <div style={{ fontSize: '11.5px', color: '#64748b', marginTop: '2px' }}>
                        🔒 Teacher passport photos can be uploaded by Admin &amp; Management and are viewable strictly in Teacher View.
                      </div>
                    </div>
                    {teacherDetailForm.id && (
                      <button type="button" onClick={() => handleDeleteTeacher(teacherDetailForm)} className="sl-btn-danger">Delete Teacher</button>
                    )}
                  </div>

                  {/* Teacher Passport Photo Upload Control (Upload Only — Photo viewable strictly in Teacher View) */}
                  {teacherDetailForm.id && (
                    <div style={{ padding: '11px 14px', borderRadius: '11px', background: '#f0f9ff', border: '1px solid #bae6fd', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
                      <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#0369a1' }}>
                        📷 Passport-Size Photo (35×45 mm):{' '}
                        <span style={{ color: teacherDetailForm.has_photo ? '#15803d' : '#64748b' }}>
                          {teacherDetailForm.has_photo ? '✓ Uploaded (Viewable in Teacher View only)' : 'Not uploaded yet'}
                        </span>
                      </div>
                      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                        <label className="sl-btn" style={{ background: '#0284c7', color: '#fff', borderColor: '#0284c7', fontSize: '12px', cursor: 'pointer' }}>
                          <span>{uploadingPhoto ? 'Uploading…' : (teacherDetailForm.has_photo ? 'Replace Photo' : 'Upload Passport Photo')}</span>
                          <input type="file" accept="image/*" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) handleUploadTeacherPhoto(teacherDetailForm.id, f); }} style={{ display: 'none' }} />
                        </label>
                        {teacherDetailForm.has_photo && (
                          <button type="button" onClick={() => handleRemoveTeacherPhoto(teacherDetailForm.id)} className="sl-btn-danger">Remove</button>
                        )}
                      </div>
                    </div>
                  )}

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '10px' }}>
                    <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                      Employee Code
                      <input className="sl-input" placeholder="T-05" value={teacherDetailForm.emp_code} onChange={(e) => setTeacherDetailForm({ ...teacherDetailForm, emp_code: e.target.value })} />
                    </label>
                    <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                      Full Name *
                      <input className="sl-input" required placeholder="e.g. Meenakshi Rao" value={teacherDetailForm.full_name} onChange={(e) => setTeacherDetailForm({ ...teacherDetailForm, full_name: e.target.value })} />
                    </label>
                    <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                      Class &amp; Section (Primary)
                      <select className="sl-input" value={teacherDetailForm.primary_class_section} onChange={(e) => setTeacherDetailForm({ ...teacherDetailForm, primary_class_section: e.target.value })}>
                        <option value="">— Select Class &amp; Section —</option>
                        {classes.map((c) => <option key={c.label} value={c.label}>Class {c.label}</option>)}
                      </select>
                    </label>
                    <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                      All Assigned Classes
                      <input className="sl-input" placeholder="e.g. 4-A, 5-A, 6-A" value={teacherDetailForm.assigned_classes} onChange={(e) => setTeacherDetailForm({ ...teacherDetailForm, assigned_classes: e.target.value })} />
                    </label>
                    <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                      Subject(s) Taught
                      <input className="sl-input" placeholder="e.g. Mathematics, Science" value={teacherDetailForm.subject} onChange={(e) => setTeacherDetailForm({ ...teacherDetailForm, subject: e.target.value })} />
                    </label>
                    <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                      Experience (Years)
                      <input className="sl-input" placeholder="e.g. 8 Years" value={teacherDetailForm.experience_years} onChange={(e) => setTeacherDetailForm({ ...teacherDetailForm, experience_years: e.target.value })} />
                    </label>
                    <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                      Education / Qualification
                      <input className="sl-input" placeholder="e.g. M.Sc., B.Ed" value={teacherDetailForm.education} onChange={(e) => setTeacherDetailForm({ ...teacherDetailForm, education: e.target.value })} />
                    </label>
                    <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                      Email
                      <input className="sl-input" type="email" placeholder="teacher@school.in" value={teacherDetailForm.email} onChange={(e) => setTeacherDetailForm({ ...teacherDetailForm, email: e.target.value })} />
                    </label>
                    <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                      Phone
                      <input className="sl-input" inputMode="numeric" maxLength={15} value={teacherDetailForm.phone} onChange={(e) => setTeacherDetailForm({ ...teacherDetailForm, phone: e.target.value })} />
                    </label>
                    <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                      Alternate Phone
                      <input className="sl-input" inputMode="numeric" maxLength={15} value={teacherDetailForm.alt_phone} onChange={(e) => setTeacherDetailForm({ ...teacherDetailForm, alt_phone: e.target.value })} />
                    </label>
                    <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                      DOB (DDMMYYYY)
                      <input className="sl-input" maxLength={8} placeholder="12041988" value={teacherDetailForm.dob} onChange={(e) => setTeacherDetailForm({ ...teacherDetailForm, dob: e.target.value.replace(/\D/g, '').slice(0, 8) })} />
                    </label>
                    <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                      Joining Date
                      <input className="sl-input" type="date" value={teacherDetailForm.joining_date} onChange={(e) => setTeacherDetailForm({ ...teacherDetailForm, joining_date: e.target.value })} />
                    </label>
                    <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                      Teacher Portal Login PIN
                      <input className="sl-input" maxLength={12} placeholder="1234" value={teacherDetailForm.login_pin} onChange={(e) => setTeacherDetailForm({ ...teacherDetailForm, login_pin: e.target.value })} style={{ fontFamily: 'monospace' }} />
                    </label>
                    <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                      Emergency Contact
                      <input className="sl-input" placeholder="Name & phone" value={teacherDetailForm.emergency_contact} onChange={(e) => setTeacherDetailForm({ ...teacherDetailForm, emergency_contact: e.target.value })} />
                    </label>
                  </div>

                  {/* Teacher Role Flags: Primary Teacher & Subject Teacher */}
                  <div style={{ padding: '12px', borderRadius: '11px', background: '#f8fafc', border: '1px solid #e2e8f0', display: 'flex', flexWrap: 'wrap', gap: '18px' }}>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '13px', fontWeight: 700, cursor: 'pointer' }}>
                      <input type="checkbox" checked={Boolean(teacherDetailForm.is_primary_teacher)} onChange={(e) => setTeacherDetailForm({ ...teacherDetailForm, is_primary_teacher: e.target.checked })} />
                      <span>⭐ Primary / Class Teacher</span>
                    </label>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '13px', fontWeight: 700, cursor: 'pointer' }}>
                      <input type="checkbox" checked={Boolean(teacherDetailForm.is_subject_teacher)} onChange={(e) => setTeacherDetailForm({ ...teacherDetailForm, is_subject_teacher: e.target.checked })} />
                      <span>📚 Subject Teacher</span>
                    </label>
                  </div>

                  <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                    Residential Address
                    <textarea rows={2} className="sl-input" value={teacherDetailForm.address} onChange={(e) => setTeacherDetailForm({ ...teacherDetailForm, address: e.target.value })} />
                  </label>

                  {teacherDetailErr && <div style={{ color: '#dc2626', fontSize: '13px', fontWeight: 700 }}>{teacherDetailErr}</div>}
                  {teacherDetailNotice && <div style={{ color: '#15803d', fontSize: '13px', fontWeight: 700 }}>✓ {teacherDetailNotice}</div>}

                  <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                    <button type="submit" disabled={savingTeacherDetail} className="sl-btn-primary">
                      {savingTeacherDetail ? L.saving : '💾 Save Teacher Details'}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}

          {/* ================= 2. ATTENDANCE SUB-SECTION ================= */}
          {activeTab === 'attendance' && canView('attendance') && (
            <div>
              {renderSubSectionBar()}
              {canViewAttendanceReports && (
                <div style={{ display: 'inline-flex', background: '#fff', padding: '4px', borderRadius: '11px', border: '1px solid #e2e8f0', marginBottom: '14px' }}>
                  <button
                    type="button"
                    onClick={() => setAttendanceSubTab('register')}
                    style={{ padding: '7px 14px', borderRadius: '8px', border: 'none', fontSize: '12.5px', fontWeight: 700, cursor: 'pointer', background: attendanceSubTab === 'register' ? '#4f46e5' : 'transparent', color: attendanceSubTab === 'register' ? '#fff' : '#475569' }}
                  >
                    📋 Daily Register
                  </button>
                  <button
                    type="button"
                    onClick={() => setAttendanceSubTab('reports')}
                    style={{ padding: '7px 14px', borderRadius: '8px', border: 'none', fontSize: '12.5px', fontWeight: 700, cursor: 'pointer', background: attendanceSubTab === 'reports' ? '#0f766e' : 'transparent', color: attendanceSubTab === 'reports' ? '#fff' : '#475569' }}
                  >
                    📊 Attendance Reports
                  </button>
                </div>
              )}

              {attendanceSubTab === 'reports' && canViewAttendanceReports ? (
                <div style={{ display: 'grid', gap: '14px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
                    <div>
                      <h2 style={{ margin: 0, fontSize: '23px', fontWeight: 800 }}>📊 Student Attendance Reports</h2>
                      <p style={{ margin: '4px 0 0', fontSize: '13px', color: '#64748b' }}>Monthly &amp; custom date range attendance summary across all students</p>
                    </div>
                    {attReportData?.records?.length > 0 && (
                      <button
                        type="button"
                        onClick={() => downloadCsvFile(
                          `attendance_report_${attReportData.start_date}_to_${attReportData.end_date}.csv`,
                          ['Roll No', 'Student Name', 'Class & Section', 'Present', 'Half-Day', 'Absent', 'Total Days', 'Attendance %'],
                          attReportData.records.map((r) => [r.roll_no, r.full_name, r.class_section, r.present_days, r.half_days, r.absent_days, r.total_days, `${r.attendance_pct}%`])
                        )}
                        className="sl-btn-primary"
                        style={{ background: '#0f766e' }}
                      >
                        ⬇ Export CSV
                      </button>
                    )}
                  </div>

                  <div className="sl-card" style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center' }}>
                    <div style={{ display: 'inline-flex', background: '#f1f5f9', padding: '3px', borderRadius: '9px' }}>
                      <button type="button" onClick={() => setAttRepMode('month')} style={{ padding: '6px 12px', borderRadius: '7px', border: 'none', fontSize: '12px', fontWeight: 700, cursor: 'pointer', background: attRepMode === 'month' ? '#4f46e5' : 'transparent', color: attRepMode === 'month' ? '#fff' : '#475569' }}>Monthly</button>
                      <button type="button" onClick={() => setAttRepMode('range')} style={{ padding: '6px 12px', borderRadius: '7px', border: 'none', fontSize: '12px', fontWeight: 700, cursor: 'pointer', background: attRepMode === 'range' ? '#4f46e5' : 'transparent', color: attRepMode === 'range' ? '#fff' : '#475569' }}>Custom Range</button>
                    </div>
                    {attRepMode === 'month' ? (
                      <input type="month" className="sl-input" value={attRepMonth} onChange={(e) => setAttRepMonth(e.target.value)} />
                    ) : (
                      <>
                        <input type="date" className="sl-input" value={attRepStart} onChange={(e) => setAttRepStart(e.target.value)} />
                        <span style={{ fontSize: '12px', fontWeight: 700, color: '#64748b' }}>to</span>
                        <input type="date" className="sl-input" value={attRepEnd} onChange={(e) => setAttRepEnd(e.target.value)} />
                      </>
                    )}
                    <select className="sl-input" value={attRepGrade} onChange={(e) => setAttRepGrade(e.target.value)}>
                      <option value="ALL">All Students (All Classes)</option>
                      {classes.map((c) => <option key={c.label} value={c.label}>Class {c.label}</option>)}
                    </select>
                    <button type="button" onClick={() => fetchStudentAttendanceReport()} className="sl-btn-primary">Refresh</button>
                  </div>

                  <div className="sl-card" style={{ padding: 0, overflowX: 'auto' }}>
                    {loadingAttReport ? (
                      <p style={{ padding: '20px' }}>Loading attendance report…</p>
                    ) : !attReportData || attReportData.records.length === 0 ? (
                      <p style={{ padding: '28px', textAlign: 'center', color: '#64748b' }}>No students found for this filter.</p>
                    ) : (
                      <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '13.5px' }}>
                        <thead>
                          <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#475569', fontSize: '12px' }}>
                            <th style={{ padding: '11px 14px' }}>Roll</th>
                            <th style={{ padding: '11px 14px' }}>Student</th>
                            <th style={{ padding: '11px 14px' }}>Class &amp; Section</th>
                            <th style={{ padding: '11px 14px', textAlign: 'center' }}>Present</th>
                            <th style={{ padding: '11px 14px', textAlign: 'center' }}>Half-Day</th>
                            <th style={{ padding: '11px 14px', textAlign: 'center' }}>Absent</th>
                            <th style={{ padding: '11px 14px', textAlign: 'center' }}>Recorded Days</th>
                            <th style={{ padding: '11px 14px', textAlign: 'right' }}>Attendance %</th>
                          </tr>
                        </thead>
                        <tbody>
                          {attReportData.records.map((r) => (
                            <tr key={r.student_id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                              <td style={{ padding: '10px 14px', fontWeight: 700 }}>{num(r.roll_no)}</td>
                              <td style={{ padding: '10px 14px', fontWeight: 700 }}>{r.full_name}</td>
                              <td style={{ padding: '10px 14px', color: '#475569' }}>Class {r.class_section}</td>
                              <td style={{ padding: '10px 14px', textAlign: 'center', fontWeight: 700, color: '#16a34a' }}>{num(r.present_days)}</td>
                              <td style={{ padding: '10px 14px', textAlign: 'center', fontWeight: 700, color: '#d97706' }}>{num(r.half_days)}</td>
                              <td style={{ padding: '10px 14px', textAlign: 'center', fontWeight: 700, color: '#dc2626' }}>{num(r.absent_days)}</td>
                              <td style={{ padding: '10px 14px', textAlign: 'center', fontWeight: 600 }}>{num(r.total_days)}</td>
                              <td style={{ padding: '10px 14px', textAlign: 'right', fontWeight: 800, color: r.attendance_pct < 75 && r.total_days > 0 ? '#dc2626' : '#0f766e' }}>
                                {num(r.attendance_pct)}%
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                </div>
              ) : (
                <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '16px' }}>
                <div>
                  <h2 style={{ margin: 0, fontSize: '23px', fontWeight: 800 }}>{L.attendanceHeading(displayGrade)}</h2>
                  <p style={{ margin: '4px 0 0', fontSize: '13px', color: '#64748b' }}>
                    {isStudentView
                      ? `${ownStudent ? `${ownStudent.full_name} • ${statusLabel(ownStudent.status)}` : ''} • ${todayFormatted(now, lang)}`
                      : L.presentSummary(num(presentCount), num(students.length), todayFormatted(now, lang))}
                  </p>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: 700, color: '#475569', background: '#fff', padding: '5px 10px', borderRadius: '9px', border: '1px solid #e2e8f0' }}>
                    <span>{L.attDateLabel}</span>
                    <input type="date" value={attDate} onChange={(e) => setAttDate(e.target.value)} style={{ border: 'none', fontWeight: 700, fontSize: '12.5px', color: '#0f172a', background: 'transparent' }} />
                  </label>
                  {canEdit('attendance') ? (
                    <button type="button" onClick={handleMarkAllPresent} className="sl-btn-primary" style={{ background: '#16a34a' }}>
                      {L.markAllPresent}
                    </button>
                  ) : (!isStudentView && (
                    <span style={{ padding: '6px 12px', borderRadius: '999px', background: '#ecfdf5', color: '#047857', border: '1px solid #a7f3d0', fontSize: '12px', fontWeight: 700 }}>
                      {L.readOnlyModePill}
                    </span>
                  ))}
                </div>
              </div>

              {/* Feature 2: Supportive Attendance Drop-Off Alerts */}
              <div className="sl-card" style={{ marginBottom: '14px', background: scopedDropoffAlerts.length > 0 ? '#fffbeb' : '#f0fdf4', borderColor: scopedDropoffAlerts.length > 0 ? '#fde68a' : '#bbf7d0' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
                  <div>
                    <strong style={{ fontSize: '13.5px', color: scopedDropoffAlerts.length > 0 ? '#92400e' : '#166534' }}>
                      💛 {L.dropoffBannerTitle} ({num(scopedDropoffAlerts.length)})
                    </strong>
                    <div style={{ fontSize: '11.5px', color: '#64748b' }}>{L.dropoffBannerSub}</div>
                  </div>
                </div>
                {scopedDropoffAlerts.length === 0 ? (
                  <div style={{ fontSize: '12.5px', color: '#166534', fontWeight: 600, marginTop: '6px' }}>{L.dropoffAllGood}</div>
                ) : (
                  <div style={{ display: 'grid', gap: '8px', marginTop: '10px' }}>
                    {scopedDropoffAlerts.map((al) => {
                      const stuObj = students.find((x) => x.id === al.student_id);
                      const checkInMsg = `Namaskara! This is a supportive check-in from ${activeSchoolShort}. We missed ${al.full_name} (Class ${displayGrade}) — ${al.reasons.join(', ')}. Please let us know if everything is alright or if the school can support in any way. - Class Teacher`;
                      return (
                        <div key={al.student_id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', background: '#fff', padding: '9px 12px', borderRadius: '10px', border: '1px solid #fde68a' }}>
                          <div>
                            <strong style={{ fontSize: '13px' }}>#{num(al.roll_no)} {al.full_name}</strong>
                            <div style={{ fontSize: '12px', color: '#b45309', fontWeight: 600 }}>{al.reasons.join(' • ')}</div>
                          </div>
                          {al.whatsapp_consent === false ? (
                            <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#991b1b', background: '#fee2e2', padding: '4px 9px', borderRadius: '999px' }}>
                              🔒 {L.dropoffConsentPaused}
                            </span>
                          ) : stuObj && canFeature('whatsapp_alerts') ? (
                            <button type="button" onClick={() => openCustomWhatsAppForStudent(stuObj, checkInMsg)} style={{ padding: '6px 11px', borderRadius: '8px', border: 'none', background: '#25d366', color: '#fff', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}>
                              {L.dropoffCheckInBtn}
                            </button>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {canEdit('attendance') && canEdit('details') && (
                <form onSubmit={handleAddStudent} className="sl-card" style={{ display: 'grid', gap: '8px', marginBottom: '16px' }}>
                  <div style={{ display: 'grid', gridTemplateColumns: '115px 1fr auto', gap: '10px' }}>
                    <input className="sl-input" placeholder={L.rollPlaceholder} value={rollNo} onChange={(e) => setRollNo(e.target.value)} />
                    <input className="sl-input" placeholder={L.studentNamePlaceholder(displayGrade)} value={fullName} onChange={(e) => setFullName(e.target.value)} />
                    <button type="submit" className="sl-btn-primary">{L.addStudentBtn}</button>
                  </div>
                  <div style={{ fontSize: '12px', color: '#64748b' }}>
                    🔒 {L.attendanceContactsMappedNote}
                  </div>
                </form>
              )}

              <div className="sl-card" style={{ padding: 0, overflowX: 'auto' }}>
                {loading ? (
                  <p style={{ padding: '20px' }}>{L.loadingClass(displayGrade)}</p>
                ) : students.length === 0 ? (
                  <p style={{ padding: '32px', textAlign: 'center', color: '#64748b' }}>{L.noStudentsInClass(displayGrade)}</p>
                ) : (
                  <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '13.5px' }}>
                    <thead>
                      <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#475569', fontSize: '12px' }}>
                        <th style={{ padding: '12px 14px' }}>{L.colRoll}</th>
                        <th style={{ padding: '12px 14px' }}>{L.colStudent}</th>
                        <th style={{ padding: '12px 14px' }}>{L.colAttendance}</th>
                        <th style={{ padding: '12px 14px' }}>{L.colAlert}</th>
                        <th style={{ padding: '12px 14px' }}>{L.colActions}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {scopedStudents.map((s) => {
                        const alertInfo = resolveStudentAlertContacts(s, L);
                        const alertBtnLabel = alertInfo.targetType === 'BOTH_PARENTS'
                          ? L.waBothParentsBtn
                          : alertInfo.targetType === 'FATHER'
                            ? L.waFatherBtn
                            : alertInfo.targetType === 'MOTHER'
                              ? L.waMotherBtn
                              : alertInfo.targetType === 'GUARDIAN'
                                ? L.waGuardianBtn
                                : L.waParentBtn;
                        return (
                        <tr key={s.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                          <td style={{ padding: '12px 14px', fontWeight: 700 }}>{num(s.roll_no)}</td>
                          <td style={{ padding: '12px 14px' }}>
                            <strong>{s.full_name}</strong>
                            {s.commute_mode && (
                              <span style={{ marginLeft: '6px', fontSize: '11px', fontWeight: 700, padding: '2px 7px', borderRadius: '999px', background: '#eef2ff', color: '#3730a3' }}>
                                {num(s.commute_mode)}
                              </span>
                            )}
                            {s.dob && (
                              <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>
                                🎂 {num(s.dob)}
                              </div>
                            )}
                          </td>
                          <td style={{ padding: '12px 14px' }}>
                            <div style={{ display: 'flex', gap: '5px' }}>
                              {['PRESENT', 'HALF-DAY', 'ABSENT'].map((st) => {
                                const current = normalizeStatus(s.status);
                                return (
                                  <button
                                    key={st}
                                    type="button"
                                    disabled={!canEdit('attendance')}
                                    onClick={() => canEdit('attendance') && handleAttendance(s.id, st)}
                                    style={{
                                      padding: '5px 9px', borderRadius: '7px', border: 'none', fontSize: '12px', fontWeight: 700, cursor: canEdit('attendance') ? 'pointer' : 'default', opacity: !canEdit('attendance') && current !== st ? 0.45 : 1,
                                      background: current === st ? (st === 'PRESENT' ? '#16a34a' : st === 'HALF-DAY' ? '#d97706' : '#dc2626') : '#e2e8f0',
                                      color: current === st ? '#fff' : '#475569',
                                    }}
                                  >
                                    {statusLabel(st)}
                                  </button>
                                );
                              })}
                            </div>
                          </td>
                          <td style={{ padding: '12px 14px' }}>
                            {!canFeature('whatsapp_alerts') ? (
                              <span style={{ fontSize: '11.5px', color: '#94a3b8' }}>—</span>
                            ) : normalizeStatus(s.status) === 'ABSENT' || normalizeStatus(s.status) === 'HALF-DAY' ? (
                              alertInfo.recipients.length > 0 ? (
                                <button type="button" onClick={() => openWhatsAppAlert(s)} style={{ padding: '5px 10px', borderRadius: '7px', border: 'none', background: '#25d366', color: '#fff', fontSize: '12px', fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' }}>
                                  {alertBtnLabel}
                                </button>
                              ) : canView('details') ? (
                                <button
                                  type="button"
                                  onClick={() => { setSelectedDetailStuId(s.id); setActiveTab('details'); }}
                                  style={{ padding: '5px 10px', borderRadius: '7px', border: '1px solid #fcd34d', background: '#fffbeb', color: '#92400e', fontSize: '11.5px', fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' }}
                                >
                                  {L.waNoContactBtn}
                                </button>
                              ) : <span style={{ fontSize: '11.5px', color: '#94a3b8' }}>—</span>
                            ) : <span style={{ fontSize: '12px', color: '#94a3b8' }}>{L.onTime}</span>}
                          </td>
                          <td style={{ padding: '12px 14px' }}>
                            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                              {canView('details') && (
                                <button type="button" onClick={() => { setSelectedDetailStuId(s.id); setActiveTab('details'); }} className="sl-btn" style={{ padding: '5px 9px', fontSize: '12px', color: '#047857', borderColor: '#a7f3d0', background: '#ecfdf5' }}>
                                  {L.detailsBtn}
                                </button>
                              )}
                              {/* Grade/Marks removed from Student Attendance */}
                              {canEdit('details') && (
                                <button type="button" onClick={() => { setEditError(''); setEditingStudent(s); setEditForm(emptyStudentDetails(s, activeGrade)); }} className="sl-btn" style={{ padding: '5px 9px', fontSize: '12px' }}>
                                  {L.edit}
                                </button>
                              )}
                              {canEdit('attendance') && canFeature('delete_students') && (
                                <button type="button" onClick={() => handleDeleteStudent(s)} className="sl-btn-danger">
                                  {L.delete}
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
                </>
              )}
            </div>
          )}

          {/* ================= 2b. STUDENT DETAILS SUB-SECTION (TEACHER-DEFINED) ================= */}
          {activeTab === 'details' && canView('details') && (
            <div>
              {renderSubSectionBar()}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '16px' }}>
                <div>
                  <h2 style={{ margin: 0, fontSize: '23px', fontWeight: 800 }}>{L.detailsHeading(displayGrade)}</h2>
                  <p style={{ margin: '4px 0 0', fontSize: '13px', color: '#64748b' }}>{L.detailsSubheading}</p>
                </div>
                {!canEdit('details') ? (
                  <span style={{ padding: '6px 12px', borderRadius: '999px', background: '#ecfdf5', color: '#047857', border: '1px solid #a7f3d0', fontSize: '12px', fontWeight: 700 }}>
                    {L.readOnlyModePill}
                  </span>
                ) : (
                  <button type="button" onClick={openAddStudentDetailsModal} className="sl-btn-primary">
                    {L.addStudentDetailsBtn}
                  </button>
                )}
              </div>

              {students.length === 0 ? (
                <div className="sl-card" style={{ textAlign: 'center', padding: '36px', color: '#64748b' }}>
                  <div>{L.noStudentsInClass(displayGrade)}</div>
                  {canEdit('details') && (
                    <button type="button" onClick={openAddStudentDetailsModal} className="sl-btn-primary" style={{ marginTop: '14px' }}>
                      {L.addStudentDetailsBtn}
                    </button>
                  )}
                </div>
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: isStudentView ? '1fr' : 'minmax(240px, 0.95fr) minmax(360px, 1.65fr)', gap: '18px', alignItems: 'start' }}>
                  {/* Left: Student Roster List (Hidden in Student View) */}
                  {!isStudentView && (
                    <div className="sl-card" style={{ padding: 0, overflow: 'hidden' }}>
                      <div style={{ padding: '11px 14px', background: '#f8fafc', borderBottom: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                        <span>{L.colStudentUpper}</span>
                        <span>{L.detailsBtn}</span>
                      </div>
                      <div style={{ maxHeight: '640px', overflowY: 'auto' }}>
                        {students.map((stu) => {
                          const active = selectedDetailStu && stu.id === selectedDetailStu.id;
                          return (
                            <div
                              key={stu.id}
                              onClick={() => setSelectedDetailStuId(stu.id)}
                              style={{
                                padding: '11px 14px', borderBottom: '1px solid #f1f5f9', cursor: 'pointer',
                                background: active ? '#eff4ff' : '#fff',
                                borderLeft: active ? '4px solid #4f46e5' : '4px solid transparent',
                                display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px',
                              }}
                            >
                              <div style={{ minWidth: 0 }}>
                                <div style={{ fontWeight: 700, fontSize: '13.5px' }}>#{num(stu.roll_no)} {stu.full_name}</div>
                                <div style={{ fontSize: '11.5px', color: '#64748b', marginTop: '2px' }}>
                                  {stu.dob ? `🎂 ${num(stu.dob)}` : L.notSet}
                                  {stu.admission_date ? ` • 📅 ${num(stu.admission_date)}` : ''}
                                </div>
                              </div>
                              {stu.commute_mode && (
                                <span style={{ padding: '2px 8px', borderRadius: '999px', fontSize: '11px', fontWeight: 700, background: '#eef2ff', color: '#3730a3', border: '1px solid #c7d2fe', flexShrink: 0 }}>
                                  {num(stu.commute_mode)}
                                </span>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Right: Selected Student Full Details Form (Teacher) or Read-Only Card (Student View) */}
                  <div className="sl-card">
                    {selectedDetailStu && (
                      <>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', paddingBottom: '12px', borderBottom: '1px solid #e2e8f0', marginBottom: '16px', flexWrap: 'wrap' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flex: 1, minWidth: '220px' }}>
                            <strong style={{ fontSize: '12.5px', color: '#475569' }}>{L.studentSelectLabel}</strong>
                            {isStudentView ? (
                              <span style={{ fontWeight: 800, fontSize: '15px', color: '#0f172a' }}>
                                {L.rollHash(num(selectedDetailStu.roll_no))} — {selectedDetailStu.full_name}
                              </span>
                            ) : (
                              <select
                                className="sl-input"
                                style={{ flex: 1, fontWeight: 700 }}
                                value={selectedDetailStu.id}
                                onChange={(e) => setSelectedDetailStuId(Number(e.target.value))}
                              >
                                {students.map((st) => (
                                  <option key={st.id} value={st.id}>{L.rollHash(num(st.roll_no))} — {st.full_name}</option>
                                ))}
                              </select>
                            )}
                          </div>
                          {canEdit('details') && (
                            <div style={{ display: 'flex', gap: '6px', flexShrink: 0 }}>
                              <button
                                type="button"
                                onClick={() => { setEditError(''); setEditingStudent(selectedDetailStu); setEditForm(emptyStudentDetails(selectedDetailStu, activeGrade)); }}
                                className="sl-btn"
                                style={{ padding: '6px 11px', fontSize: '12px' }}
                              >
                                ✎ {L.edit}
                              </button>
                              {canFeature('delete_students') && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteStudent(selectedDetailStu)}
                                  className="sl-btn-danger"
                                  style={{ padding: '6px 11px', fontSize: '12px' }}
                                >
                                  {L.deleteStudentBtn}
                                </button>
                              )}
                            </div>
                          )}
                        </div>

                        {!canEdit('details') ? (
                          <div style={{ display: 'grid', gap: '14px', fontSize: '13.5px' }}>
                            {isStudentView && (
                              <div style={{ padding: '12px', borderRadius: '11px', background: '#f8fafc', border: '1px solid #e2e8f0', display: 'flex', alignItems: 'center', gap: '14px' }}>
                                <div style={{ width: '88px', height: '112px', borderRadius: '10px', border: '2px solid #cbd5e1', background: '#fff', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                                  {selectedDetailStu.photo_data ? (
                                    <img src={selectedDetailStu.photo_data} alt={selectedDetailStu.full_name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                                  ) : (
                                    <span style={{ fontSize: '11px', color: '#94a3b8', textAlign: 'center', padding: '4px' }}>No Photo</span>
                                  )}
                                </div>
                                <div>
                                  <div style={{ fontSize: '11.5px', fontWeight: 800, color: '#4f46e5', textTransform: 'uppercase' }}>Student Passport Photo</div>
                                  <div style={{ fontSize: '15px', fontWeight: 800, marginTop: '2px' }}>{selectedDetailStu.full_name}</div>
                                  <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>Class {formatClassLabel(selectedDetailStu.grade || activeGrade, lang)} • {L.rollHash(num(selectedDetailStu.roll_no))}</div>
                                </div>
                              </div>
                            )}
                            {canField('basic_birth') && (
                              <div style={{ padding: '12px', borderRadius: '11px', background: '#f8fafc', border: '1px solid #e2e8f0' }}>
                                <div style={{ fontSize: '11.5px', fontWeight: 800, color: '#4f46e5', textTransform: 'uppercase', marginBottom: '8px' }}>{L.sectionBasicBirth}</div>
                                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '10px' }}>
                                  <div><span style={{ color: '#64748b', fontSize: '12px' }}>{L.admissionDateLabel}</span><div style={{ fontWeight: 700 }}>{selectedDetailStu.admission_date ? num(selectedDetailStu.admission_date) : L.notSet}</div></div>
                                  <div><span style={{ color: '#64748b', fontSize: '12px' }}>{L.dobLabel}</span><div style={{ fontWeight: 700, fontFamily: 'monospace' }}>{selectedDetailStu.dob ? num(selectedDetailStu.dob) : L.notSet}</div></div>
                                  <div><span style={{ color: '#64748b', fontSize: '12px' }}>Student Email (Login Username)</span><div style={{ fontWeight: 700, fontFamily: 'monospace', fontSize: '12.5px', color: '#3730a3' }}>{selectedDetailStu.email || L.notSet}</div></div>
                                  <div><span style={{ color: '#64748b', fontSize: '12px' }}>Parent / Guardian Recovery Email</span><div style={{ fontWeight: 700, fontFamily: 'monospace', fontSize: '12.5px' }}>{selectedDetailStu.parent_email || L.notSet}</div></div>
                                </div>
                              </div>
                            )}

                            {canField('address') && (
                              <div style={{ padding: '12px', borderRadius: '11px', background: '#f8fafc', border: '1px solid #e2e8f0' }}>
                                <div style={{ fontSize: '11.5px', fontWeight: 800, color: '#4f46e5', textTransform: 'uppercase', marginBottom: '6px' }}>{L.sectionAddress}</div>
                                <div style={{ fontWeight: 600 }}>{formatAddressOneLine(selectedDetailStu) ? num(formatAddressOneLine(selectedDetailStu)) : L.notSet}</div>
                              </div>
                            )}

                            {canField('parents') && (
                              <div style={{ padding: '12px', borderRadius: '11px', background: '#f8fafc', border: '1px solid #e2e8f0' }}>
                                <div style={{ fontSize: '11.5px', fontWeight: 800, color: '#4f46e5', textTransform: 'uppercase', marginBottom: '8px' }}>{L.sectionParents}</div>
                                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '10px' }}>
                                  <div>
                                    <span style={{ color: '#64748b', fontSize: '12px' }}>{L.fatherNameLabel}</span>
                                    <div style={{ fontWeight: 700 }}>{selectedDetailStu.father_name || L.notSet}</div>
                                    {canField('contacts') && selectedDetailStu.father_phone && <div style={{ fontSize: '12px', color: '#475569' }}>📞 {num(selectedDetailStu.father_phone)}</div>}
                                    {selectedDetailStu.father_occupation && <div style={{ fontSize: '12px', color: '#64748b' }}>{selectedDetailStu.father_occupation}</div>}
                                  </div>
                                  <div>
                                    <span style={{ color: '#64748b', fontSize: '12px' }}>{L.motherNameLabel}</span>
                                    <div style={{ fontWeight: 700 }}>{selectedDetailStu.mother_name || L.notSet}</div>
                                    {canField('contacts') && selectedDetailStu.mother_phone && <div style={{ fontSize: '12px', color: '#475569' }}>📞 {num(selectedDetailStu.mother_phone)}</div>}
                                    {selectedDetailStu.mother_occupation && <div style={{ fontSize: '12px', color: '#64748b' }}>{selectedDetailStu.mother_occupation}</div>}
                                  </div>
                                </div>
                              </div>
                            )}

                            {canField('guardian') && (selectedDetailStu.guardian_name || (canField('contacts') && selectedDetailStu.guardian_phone)) && (
                              <div style={{ padding: '12px', borderRadius: '11px', background: '#f8fafc', border: '1px solid #e2e8f0' }}>
                                <div style={{ fontSize: '11.5px', fontWeight: 800, color: '#4f46e5', textTransform: 'uppercase', marginBottom: '6px' }}>{L.sectionGuardian}</div>
                                <div style={{ fontWeight: 700 }}>
                                  {selectedDetailStu.guardian_name || L.notSet}
                                  {selectedDetailStu.guardian_relation ? ` (${selectedDetailStu.guardian_relation})` : ''}
                                </div>
                                {canField('contacts') && selectedDetailStu.guardian_phone && <div style={{ fontSize: '12px', color: '#475569' }}>📞 {num(selectedDetailStu.guardian_phone)}</div>}
                              </div>
                            )}

                            {canField('commute') && (
                              <div style={{ padding: '12px', borderRadius: '11px', background: '#f8fafc', border: '1px solid #e2e8f0' }}>
                                <div style={{ fontSize: '11.5px', fontWeight: 800, color: '#4f46e5', textTransform: 'uppercase', marginBottom: '6px' }}>{L.sectionCommute}</div>
                                <div style={{ fontWeight: 700 }}>{selectedDetailStu.commute_mode ? num(selectedDetailStu.commute_mode) : L.notSet}</div>
                                {selectedDetailStu.commute_details && <div style={{ fontSize: '13px', color: '#475569', marginTop: '3px' }}>{num(selectedDetailStu.commute_details)}</div>}
                              </div>
                            )}

                            {canField('dpdp') && selectedDetailStu.dpdp_consent && (
                              <div style={{ padding: '12px', borderRadius: '11px', background: '#f0fdf4', border: '1px solid #bbf7d0' }}>
                                <div style={{ fontSize: '11.5px', fontWeight: 800, color: '#166534', textTransform: 'uppercase', marginBottom: '6px' }}>🛡️ {L.dpdpVaultTitle}</div>
                                <div style={{ fontSize: '12.5px', color: '#334155' }}>
                                  Academic: <strong>{selectedDetailStu.dpdp_consent.academic ? 'ON' : 'OFF'}</strong> • WhatsApp: <strong>{selectedDetailStu.dpdp_consent.whatsapp ? 'ON' : 'OFF'}</strong> • Photos: <strong>{selectedDetailStu.dpdp_consent.photos ? 'ON' : 'OFF'}</strong>
                                  {selectedDetailStu.dpdp_consent.consented_on ? ` • ${selectedDetailStu.dpdp_consent.consented_on}` : ''}
                                </div>
                              </div>
                            )}

                            {!['basic_birth', 'address', 'parents', 'guardian', 'commute', 'dpdp'].some((k) => canField(k)) && (
                              <div style={{ padding: '18px', textAlign: 'center', color: '#64748b', fontSize: '13px' }}>{L.noVisibleDetailsNote}</div>
                            )}
                          </div>
                        ) : (
                          /* EDITABLE STUDENT DETAILS (honors granular field visibility permissions) */
                          <form onSubmit={handleSaveStudentDetails} style={{ display: 'grid', gap: '16px' }}>
                            {canUploadStudentPhoto && (
                              <div style={{ padding: '12px 14px', borderRadius: '12px', background: '#eef2ff', border: '1px solid #c7d2fe', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
                                <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#3730a3' }}>
                                  📷 Student Passport-Size Photo (35×45 mm):{' '}
                                  <span style={{ color: selectedDetailStu.has_photo ? '#15803d' : '#64748b' }}>
                                    {selectedDetailStu.has_photo ? '✓ Uploaded (Viewable in Student View only)' : 'Not uploaded yet'}
                                  </span>
                                </div>
                                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                                  <label className="sl-btn-primary" style={{ fontSize: '12px', padding: '6px 12px', cursor: 'pointer' }}>
                                    <span>{uploadingPhoto ? 'Uploading…' : (selectedDetailStu.has_photo ? 'Replace Passport Photo' : 'Upload Passport Photo')}</span>
                                    <input type="file" accept="image/*" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) handleUploadStudentPhoto(selectedDetailStu.id, f); }} style={{ display: 'none' }} />
                                  </label>
                                  {selectedDetailStu.has_photo && (
                                    <button type="button" onClick={() => handleRemoveStudentPhoto(selectedDetailStu.id)} className="sl-btn-danger">Remove</button>
                                  )}
                                </div>
                              </div>
                            )}
                            {/* 1. Core Identity + Optional Admission & Birth */}
                            <div style={{ padding: '14px', borderRadius: '12px', background: '#f8fafc', border: '1px solid #e2e8f0', display: 'grid', gap: '10px' }}>
                              <div style={{ fontSize: '12px', fontWeight: 800, color: '#4f46e5', textTransform: 'uppercase' }}>{L.sectionBasicBirth}</div>
                              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '10px' }}>
                                <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                                  {L.rollNoLabel}
                                  <input className="sl-input" required value={detailForm.roll_no} onChange={(e) => setDetailForm({ ...detailForm, roll_no: e.target.value })} />
                                </label>
                                <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                                  {L.fullNameLabel}
                                  <input className="sl-input" required value={detailForm.full_name} onChange={(e) => setDetailForm({ ...detailForm, full_name: e.target.value })} />
                                </label>
                                <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                                  {L.classSectionFieldLabel}
                                  <select className="sl-input" value={detailForm.grade} onChange={(e) => setDetailForm({ ...detailForm, grade: e.target.value })}>
                                    {classes.map((c) => <option key={c.label} value={c.label}>{L.classWord} {formatClassLabel(c.label, lang)}</option>)}
                                  </select>
                                </label>
                                {canField('basic_birth') && (
                                  <>
                                    <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                                      {L.admissionDateLabel}
                                      <input className="sl-input" type="date" value={detailForm.admission_date} onChange={(e) => setDetailForm({ ...detailForm, admission_date: e.target.value })} />
                                    </label>
                                    <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                                      {L.dobLabel}
                                      <input
                                        className="sl-input"
                                        inputMode="numeric"
                                        maxLength={8}
                                        placeholder={L.dobPlaceholder}
                                        value={detailForm.dob}
                                        onChange={(e) => setDetailForm({ ...detailForm, dob: e.target.value.replace(/\D/g, '').slice(0, 8) })}
                                        style={{ fontFamily: 'monospace' }}
                                      />
                                    </label>
                                    <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                                      Student Email (Login Username)
                                      <input
                                        className="sl-input"
                                        type="email"
                                        maxLength={160}
                                        placeholder="student@school-domain"
                                        value={detailForm.email}
                                        onChange={(e) => setDetailForm({ ...detailForm, email: e.target.value })}
                                        style={{ fontFamily: 'monospace' }}
                                      />
                                    </label>
                                    <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                                      Parent / Guardian Email (Password Reset)
                                      <input
                                        className="sl-input"
                                        type="email"
                                        maxLength={160}
                                        placeholder="parent@email.com"
                                        value={detailForm.parent_email}
                                        onChange={(e) => setDetailForm({ ...detailForm, parent_email: e.target.value })}
                                        style={{ fontFamily: 'monospace' }}
                                      />
                                    </label>
                                  </>
                                )}
                              </div>
                            </div>

                            {/* 2. Residential Address */}
                            {canField('address') && (
                              <div style={{ padding: '14px', borderRadius: '12px', background: '#f8fafc', border: '1px solid #e2e8f0', display: 'grid', gap: '10px' }}>
                                <div style={{ fontSize: '12px', fontWeight: 800, color: '#4f46e5', textTransform: 'uppercase' }}>{L.sectionAddress}</div>
                                <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                                  {L.addrLine1Label}
                                  <input className="sl-input" maxLength={200} placeholder={L.addrLine1Placeholder} value={detailForm.address_line1} onChange={(e) => setDetailForm({ ...detailForm, address_line1: e.target.value })} />
                                </label>
                                <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                                  {L.addrLine2Label}
                                  <input className="sl-input" maxLength={200} placeholder={L.addrLine2Placeholder} value={detailForm.address_line2} onChange={(e) => setDetailForm({ ...detailForm, address_line2: e.target.value })} />
                                </label>
                                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '10px' }}>
                                  <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                                    {L.cityLabel}
                                    <input className="sl-input" maxLength={80} placeholder={L.cityPlaceholder} value={detailForm.city} onChange={(e) => setDetailForm({ ...detailForm, city: e.target.value })} />
                                  </label>
                                  <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                                    {L.stateLabel}
                                    <input className="sl-input" maxLength={80} placeholder={L.statePlaceholder} value={detailForm.state} onChange={(e) => setDetailForm({ ...detailForm, state: e.target.value })} />
                                  </label>
                                  <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                                    {L.pincodeLabel}
                                    <input
                                      className="sl-input"
                                      inputMode="numeric"
                                      maxLength={6}
                                      placeholder={L.pincodePlaceholder}
                                      value={detailForm.pincode}
                                      onChange={(e) => setDetailForm({ ...detailForm, pincode: e.target.value.replace(/\D/g, '').slice(0, 6) })}
                                      style={{ fontFamily: 'monospace' }}
                                    />
                                  </label>
                                </div>
                              </div>
                            )}

                            {/* 3. Parent Details (Father & Mother) */}
                            {canField('parents') && (
                              <div style={{ padding: '14px', borderRadius: '12px', background: '#f8fafc', border: '1px solid #e2e8f0', display: 'grid', gap: '10px' }}>
                                <div style={{ fontSize: '12px', fontWeight: 800, color: '#4f46e5', textTransform: 'uppercase' }}>{L.sectionParents}</div>
                                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '10px' }}>
                                  <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                                    {L.fatherNameLabel}
                                    <input className="sl-input" maxLength={120} value={detailForm.father_name} onChange={(e) => setDetailForm({ ...detailForm, father_name: e.target.value })} />
                                  </label>
                                  {canField('contacts') && (
                                    <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                                      {L.fatherPhoneLabel}
                                      <input className="sl-input" maxLength={15} inputMode="numeric" value={detailForm.father_phone} onChange={(e) => setDetailForm({ ...detailForm, father_phone: e.target.value })} style={{ fontFamily: 'monospace' }} />
                                    </label>
                                  )}
                                  <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                                    {L.fatherOccLabel}
                                    <input className="sl-input" maxLength={100} value={detailForm.father_occupation} onChange={(e) => setDetailForm({ ...detailForm, father_occupation: e.target.value })} />
                                  </label>
                                </div>
                                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '10px' }}>
                                  <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                                    {L.motherNameLabel}
                                    <input className="sl-input" maxLength={120} value={detailForm.mother_name} onChange={(e) => setDetailForm({ ...detailForm, mother_name: e.target.value })} />
                                  </label>
                                  {canField('contacts') && (
                                    <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                                      {L.motherPhoneLabel}
                                      <input className="sl-input" maxLength={15} inputMode="numeric" value={detailForm.mother_phone} onChange={(e) => setDetailForm({ ...detailForm, mother_phone: e.target.value })} style={{ fontFamily: 'monospace' }} />
                                    </label>
                                  )}
                                  <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                                    {L.motherOccLabel}
                                    <input className="sl-input" maxLength={100} value={detailForm.mother_occupation} onChange={(e) => setDetailForm({ ...detailForm, mother_occupation: e.target.value })} />
                                  </label>
                                </div>
                              </div>
                            )}

                            {/* 4. Optional Guardian Details */}
                            {canField('guardian') && (
                              <div style={{ padding: '14px', borderRadius: '12px', background: '#f8fafc', border: '1px solid #e2e8f0', display: 'grid', gap: '10px' }}>
                                <div style={{ fontSize: '12px', fontWeight: 800, color: '#4f46e5', textTransform: 'uppercase' }}>{L.sectionGuardian}</div>
                                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '10px' }}>
                                  <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                                    {L.guardianNameLabel}
                                    <input className="sl-input" maxLength={120} value={detailForm.guardian_name} onChange={(e) => setDetailForm({ ...detailForm, guardian_name: e.target.value })} />
                                  </label>
                                  <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                                    {L.guardianRelLabel}
                                    <input className="sl-input" maxLength={60} placeholder={L.guardianRelPlaceholder} value={detailForm.guardian_relation} onChange={(e) => setDetailForm({ ...detailForm, guardian_relation: e.target.value })} />
                                  </label>
                                  {canField('contacts') && (
                                    <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                                      {L.guardianPhoneLabel}
                                      <input className="sl-input" maxLength={15} inputMode="numeric" value={detailForm.guardian_phone} onChange={(e) => setDetailForm({ ...detailForm, guardian_phone: e.target.value })} style={{ fontFamily: 'monospace' }} />
                                    </label>
                                  )}
                                </div>
                              </div>
                            )}

                            {/* 5. Commute Details */}
                            {canField('commute') && (
                              <div style={{ padding: '14px', borderRadius: '12px', background: '#f8fafc', border: '1px solid #e2e8f0', display: 'grid', gap: '10px' }}>
                                <div style={{ fontSize: '12px', fontWeight: 800, color: '#4f46e5', textTransform: 'uppercase' }}>{L.sectionCommute}</div>
                                <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                                  {L.commuteModeLabel}
                                  <input className="sl-input" maxLength={60} placeholder={L.commuteModePlaceholder} value={detailForm.commute_mode} onChange={(e) => setDetailForm({ ...detailForm, commute_mode: e.target.value })} />
                                </label>
                                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                                  {L.commutePresets.map((preset) => (
                                    <button
                                      key={preset}
                                      type="button"
                                      onClick={() => setDetailForm({ ...detailForm, commute_mode: preset })}
                                      style={{
                                        padding: '4px 10px', borderRadius: '999px', fontSize: '11.5px', fontWeight: 700, cursor: 'pointer',
                                        border: detailForm.commute_mode === preset ? '1px solid #4f46e5' : '1px solid #cbd5e1',
                                        background: detailForm.commute_mode === preset ? '#eef2ff' : '#fff',
                                        color: detailForm.commute_mode === preset ? '#3730a3' : '#475569',
                                      }}
                                    >
                                      {preset}
                                    </button>
                                  ))}
                                </div>
                                <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                                  {L.commuteDetailsLabel}
                                  <input className="sl-input" maxLength={240} placeholder={L.commuteDetailsPlaceholder} value={detailForm.commute_details} onChange={(e) => setDetailForm({ ...detailForm, commute_details: e.target.value })} />
                                </label>
                              </div>
                            )}

                            {detailError && <p style={{ color: '#dc2626', fontSize: '13px', fontWeight: 700, margin: 0 }}>{detailError}</p>}
                            {detailSavedNotice && <p style={{ color: '#16a34a', fontSize: '13px', fontWeight: 700, margin: 0 }}>✓ {detailSavedNotice}</p>}

                            <div style={{ display: 'flex', justifyContent: canFeature('delete_students') ? 'space-between' : 'flex-end', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                              {canFeature('delete_students') && (
                                <button type="button" onClick={() => handleDeleteStudent(selectedDetailStu)} className="sl-btn-danger" style={{ padding: '8px 13px', fontSize: '12.5px' }}>
                                  {L.deleteStudentBtn}
                                </button>
                              )}
                              <button type="submit" disabled={savingDetails} className="sl-btn-primary">
                                {savingDetails ? L.saving : L.saveDetailsBtn}
                              </button>
                            </div>

                            {/* Feature 7: DPDP Act 2023 Parental Consent & Erasure Vault */}
                            {canField('dpdp') && (
                              <div style={{ padding: '14px', borderRadius: '12px', background: selectedDetailStu.erased ? '#fef2f2' : '#f0fdf4', border: `1px solid ${selectedDetailStu.erased ? '#fecaca' : '#bbf7d0'}`, display: 'grid', gap: '10px', marginTop: '6px' }}>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                                  <div style={{ fontSize: '12px', fontWeight: 800, color: selectedDetailStu.erased ? '#991b1b' : '#166534', textTransform: 'uppercase' }}>
                                    🛡️ {L.dpdpVaultTitle}
                                  </div>
                                  <button type="button" onClick={openDpdpAuditModal} className="sl-btn" style={{ padding: '4px 10px', fontSize: '11.5px' }}>
                                    {L.dpdpAuditBtn}
                                  </button>
                                </div>
                                {selectedDetailStu.erased && (
                                  <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#991b1b' }}>{L.dpdpErasedBanner}</div>
                                )}
                                <div style={{ display: 'grid', gap: '6px', fontSize: '12.5px', fontWeight: 600 }}>
                                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                                    <input type="checkbox" checked={Boolean(dpdpConsentDraft.academic)} onChange={(e) => setDpdpConsentDraft({ ...dpdpConsentDraft, academic: e.target.checked })} />
                                    <span>{L.dpdpConsentAcademic}</span>
                                  </label>
                                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                                    <input type="checkbox" checked={Boolean(dpdpConsentDraft.whatsapp)} onChange={(e) => setDpdpConsentDraft({ ...dpdpConsentDraft, whatsapp: e.target.checked })} />
                                    <span>{L.dpdpConsentWa}</span>
                                  </label>
                                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                                    <input type="checkbox" checked={Boolean(dpdpConsentDraft.photos)} onChange={(e) => setDpdpConsentDraft({ ...dpdpConsentDraft, photos: e.target.checked })} />
                                    <span>{L.dpdpConsentPhotos}</span>
                                  </label>
                                </div>
                                <div style={{ display: 'grid', gridTemplateColumns: '1fr 160px', gap: '8px' }}>
                                  <input className="sl-input" placeholder={L.dpdpGuardianSignLabel} value={dpdpConsentDraft.guardian_name || ''} onChange={(e) => setDpdpConsentDraft({ ...dpdpConsentDraft, guardian_name: e.target.value })} />
                                  <input className="sl-input" type="date" value={dpdpConsentDraft.consented_on || ''} onChange={(e) => setDpdpConsentDraft({ ...dpdpConsentDraft, consented_on: e.target.value })} />
                                </div>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                                  {isMgmt ? (
                                    <button type="button" onClick={() => handleDpdpErase(selectedDetailStu)} className="sl-btn-danger">
                                      {L.dpdpEraseBtn}
                                    </button>
                                  ) : <span />}
                                  <button type="button" disabled={savingDpdp} onClick={handleSaveDpdpConsent} className="sl-btn-primary" style={{ background: '#15803d' }}>
                                    {savingDpdp ? L.saving : L.dpdpSaveConsentBtn}
                                  </button>
                                </div>
                              </div>
                            )}
                          </form>
                        )}
                      </>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ================= 3. STUDENT REPORTS SUB-SECTION ================= */}
          {activeTab === 'reports' && canView('reports') && (
            <div>
              {renderSubSectionBar()}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '14px' }}>
                <div>
                  <h2 style={{ margin: 0, fontSize: '23px', fontWeight: 800 }}>{L.reportsHeading(displayGrade)}</h2>
                  <p style={{ margin: '4px 0 0', fontSize: '12.5px', color: '#64748b' }}>
                    {L.gradingScaleLegend}
                  </p>
                </div>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                  {canFeature('manage_tests_subjects') && (
                    <>
                      <button type="button" onClick={() => { setTestError(''); setShowTestModal(true); }} className="sl-btn">{L.manageTests}</button>
                      <button type="button" onClick={() => { setSubError(''); setShowSubjectModal(true); }} className="sl-btn">{L.manageSubjects}</button>
                    </>
                  )}
                  {!canEdit('reports') && !isStudentView && (
                    <span style={{ padding: '6px 12px', borderRadius: '999px', background: '#ecfdf5', color: '#047857', border: '1px solid #a7f3d0', fontSize: '12px', fontWeight: 700 }}>
                      {!canFeature('show_raw_marks') ? L.studentPrivacyPill : L.readOnlyModePill}
                    </span>
                  )}
                </div>
              </div>

              {/* Active Test selector */}
              <div className="sl-card" style={{ marginBottom: '16px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px', padding: '12px 16px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                  <strong style={{ fontSize: '13px', color: '#475569' }}>{L.activeTestLabel}</strong>
                  <select
                    className="sl-input"
                    value={activeTestId || ''}
                    onChange={(e) => {
                      const nextId = e.target.value ? Number(e.target.value) : null;
                      setActiveTestId(nextId);
                      fetchClassData(activeGrade, nextId, roleView, activeSchoolId);
                    }}
                    style={{ fontWeight: 700, minWidth: '190px' }}
                  >
                    {tests.length === 0 ? <option value="">{L.noTestsYet}</option> : tests.map((t) => (
                      <option key={t.id} value={t.id}>
                        {formatTestName(t.name, lang)}{t.test_date ? ` (${num(t.test_date)})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <span style={{ fontSize: '12.5px', color: '#64748b' }}>{L.subjectsConfigured(num(subjects.length))}</span>
              </div>

              {students.length === 0 ? (
                <div className="sl-card" style={{ textAlign: 'center', padding: '36px', color: '#64748b' }}>
                  {L.noStudentsAddFirst(displayGrade)}
                </div>
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: isStudentView ? '1fr' : 'minmax(260px, 1fr) minmax(340px, 1.5fr)', gap: '18px', alignItems: 'start' }}>
                  {/* Left: Student List with Marks/Grade Column (Hidden in Student View) */}
                  {!isStudentView && (
                    <div className="sl-card" style={{ padding: 0, overflow: 'hidden' }}>
                      <div style={{ padding: '11px 14px', background: '#f8fafc', borderBottom: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                        <span>{L.colStudentUpper}</span>
                        <span>{!canFeature('show_raw_marks') ? L.colGradeUpper : L.colMarksGradeUpper}</span>
                      </div>
                      <div style={{ maxHeight: '560px', overflowY: 'auto' }}>
                        {students.map((stu) => {
                          const rep = reportsByStudent[stu.id];
                          const grd = rep?.overall_grade || 'N/A';
                          const gc = gradeColors(grd);
                          const active = stu.id === selectedReportStuId;
                          return (
                            <div
                              key={stu.id}
                              onClick={() => setSelectedReportStuId(stu.id)}
                              style={{
                                padding: '11px 14px', borderBottom: '1px solid #f1f5f9', cursor: 'pointer',
                                background: active ? '#eff4ff' : '#fff',
                                borderLeft: active ? '4px solid #4f46e5' : '4px solid transparent',
                                display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px',
                              }}
                            >
                              <div style={{ minWidth: 0 }}>
                                <div style={{ fontWeight: 700, fontSize: '13.5px' }}>#{num(stu.roll_no)} {stu.full_name}</div>
                                {(rep?.remark || stu.remarks) && (
                                  <div style={{ fontSize: '11.5px', color: '#64748b', fontStyle: 'italic', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '210px' }}>
                                    “{rep?.remark || stu.remarks}”
                                  </div>
                                )}
                              </div>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                                {canFeature('show_raw_marks') && rep?.overall_percentage != null && (
                                  <span style={{ fontSize: '12px', fontWeight: 700, color: '#475569' }}>{num(rep.overall_percentage)}%</span>
                                )}
                                <span style={{ padding: '3px 9px', borderRadius: '999px', fontSize: '12px', fontWeight: 800, background: gc.bg, color: gc.color, border: `1px solid ${gc.border}` }}>
                                  {formatGrade(grd, lang)}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Right: Selected Student Marks Editor / Grade Card */}
                  <div className="sl-card">
                    {selectedReportStu && (
                      <>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', paddingBottom: '12px', borderBottom: '1px solid #e2e8f0', marginBottom: '14px', flexWrap: 'wrap' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flex: 1 }}>
                            <strong style={{ fontSize: '12.5px', color: '#475569' }}>{L.studentSelectLabel}</strong>
                            {isStudentView ? (
                              <span style={{ fontWeight: 800, fontSize: '15px', color: '#0f172a' }}>
                                {L.rollHash(num(selectedReportStu.roll_no))} — {selectedReportStu.full_name}
                              </span>
                            ) : (
                              <select
                                className="sl-input"
                                style={{ flex: 1, fontWeight: 700 }}
                                value={selectedReportStu.id}
                                onChange={(e) => setSelectedReportStuId(Number(e.target.value))}
                              >
                                {students.map((st) => (
                                  <option key={st.id} value={st.id}>{L.rollHash(num(st.roll_no))} — {st.full_name}</option>
                                ))}
                              </select>
                            )}
                          </div>
                          <span style={{ fontSize: '12.5px', fontWeight: 600, color: '#64748b' }}>{activeTestObj ? activeTestLabel : ''}</span>
                        </div>

                        {!canEdit('reports') ? (
                          /* READ-ONLY REPORT VIEW (Grades Only or Marks+Grades per Management permission) */
                          <div>
                            <div style={{ background: '#ecfdf5', border: '1px solid #a7f3d0', borderRadius: '12px', padding: '14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
                              <div>
                                <div style={{ fontSize: '12px', fontWeight: 800, color: '#065f46', textTransform: 'uppercase' }}>
                                  {L.overallGradeTitle(activeTestObj ? activeTestLabel : L.testWord)}
                                </div>
                                <div style={{ fontSize: '12px', color: '#047857', marginTop: '2px' }}>
                                  {canFeature('show_raw_marks') && selectedReportObj?.overall_percentage != null
                                    ? `${num(selectedReportObj.overall_obtained)} / ${num(selectedReportObj.overall_total)} (${num(selectedReportObj.overall_percentage)}%)`
                                    : L.marksConfidentialNote}
                                </div>
                              </div>
                              <span style={{ padding: '6px 15px', borderRadius: '999px', fontSize: '18px', fontWeight: 800, ...gradeColors(selectedReportObj?.overall_grade || 'N/A') }}>
                                {formatGrade(selectedReportObj?.overall_grade || 'N/A', lang)}
                              </span>
                            </div>

                            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13.5px', marginBottom: '14px' }}>
                              <thead>
                                <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0' }}>
                                  <th style={{ padding: '9px 12px', textAlign: 'left' }}>{L.colSubject}</th>
                                  {canFeature('show_raw_marks') && <th style={{ padding: '9px 12px', textAlign: 'right' }}>{L.colObtained} / {L.colTotal}</th>}
                                  <th style={{ padding: '9px 12px', textAlign: 'right' }}>{L.colGrade}</th>
                                </tr>
                              </thead>
                              <tbody>
                                {(selectedReportObj?.subjects || []).map((sub) => {
                                  const gc = gradeColors(sub.grade);
                                  return (
                                    <tr key={sub.subject_id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                                      <td style={{ padding: '9px 12px', fontWeight: 600 }}>{formatSubjectName(sub.subject_name, lang)}</td>
                                      {canFeature('show_raw_marks') && (
                                        <td style={{ padding: '9px 12px', textAlign: 'right', color: '#475569', fontWeight: 600 }}>
                                          {sub.obtained_marks != null ? `${num(sub.obtained_marks)} / ${num(sub.total_marks)} (${num(sub.percentage)}%)` : '—'}
                                        </td>
                                      )}
                                      <td style={{ padding: '9px 12px', textAlign: 'right' }}>
                                        <span style={{ padding: '3px 10px', borderRadius: '999px', fontSize: '12px', fontWeight: 800, background: gc.bg, color: gc.color, border: `1px solid ${gc.border}` }}>
                                          {formatGrade(sub.grade, lang)}
                                        </span>
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>

                            <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '10px', padding: '12px', marginBottom: roleView === 'student' ? '14px' : 0 }}>
                              <div style={{ fontSize: '11.5px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', marginBottom: '4px' }}>{L.teacherRemarksTitle}</div>
                              <p style={{ margin: 0, fontSize: '13.5px' }}>{selectedReportObj?.remark || selectedReportStu.remarks || L.noRemarksYet}</p>
                            </div>

                            {roleView === 'student' && activeTestObj && (
                              <form onSubmit={(e) => handleSubmitStudentFeedback(e, activeTestObj.id)} style={{ padding: '14px', borderRadius: '12px', background: '#fffbeb', border: '1px solid #fde68a', display: 'grid', gap: '10px' }}>
                                <div>
                                  <div style={{ fontSize: '13px', fontWeight: 800, color: '#92400e' }}>⭐ {L.studentFeedbackTitle} ({activeTestLabel})</div>
                                  <div style={{ fontSize: '11.5px', color: '#78350f', marginTop: '2px' }}>{L.studentFeedbackSub}</div>
                                </div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                                  <span style={{ fontSize: '12px', fontWeight: 700, color: '#92400e' }}>{L.ratingLabel}:</span>
                                  <div style={{ display: 'inline-flex', gap: '3px', background: '#fff', padding: '5px 8px', borderRadius: '9px', border: '1px solid #fcd34d' }}>
                                    {[1, 2, 3, 4, 5].map((star) => (
                                      <button
                                        key={star}
                                        type="button"
                                        onClick={() => setFbRating(star)}
                                        style={{ border: 'none', background: 'transparent', fontSize: '18px', cursor: 'pointer', color: star <= fbRating ? '#f59e0b' : '#cbd5e1', padding: '0 2px' }}
                                      >
                                        ★
                                      </button>
                                    ))}
                                  </div>
                                </div>
                                <textarea
                                  rows={2}
                                  className="sl-input"
                                  placeholder={L.feedbackPlaceholder}
                                  value={fbText}
                                  onChange={(e) => setFbText(e.target.value)}
                                />
                                <label style={{ display: 'flex', alignItems: 'center', gap: '7px', fontSize: '12px', fontWeight: 600, color: '#78350f', cursor: 'pointer' }}>
                                  <input type="checkbox" checked={fbAnon} onChange={(e) => setFbAnon(e.target.checked)} />
                                  <span>{L.submitAnonLabel}</span>
                                </label>
                                {fbErrorMsg && <div style={{ fontSize: '12px', fontWeight: 700, color: '#dc2626' }}>{fbErrorMsg}</div>}
                                {fbSuccessMsg && <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#15803d', background: '#dcfce7', padding: '7px 10px', borderRadius: '8px' }}>✓ {fbSuccessMsg}</div>}
                                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                                  <button type="submit" disabled={fbSubmitting} className="sl-btn-primary" style={{ background: '#d97706' }}>
                                    {fbSubmitting ? L.saving : L.submitFeedbackBtn}
                                  </button>
                                </div>
                              </form>
                            )}
                          </div>
                        ) : (
                          /* MANAGEMENT VIEW: Marks Entry + Auto % & Grade + Remarks */
                          <form onSubmit={handleSaveReport}>
                            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px', marginBottom: '14px' }}>
                              <thead>
                                <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', fontSize: '12px', color: '#475569' }}>
                                  <th style={{ padding: '8px', textAlign: 'left' }}>{L.colSubject}</th>
                                  <th style={{ padding: '8px', textAlign: 'left', width: '95px' }}>{L.colObtained}</th>
                                  <th style={{ padding: '8px', textAlign: 'left', width: '95px' }}>{L.colTotal}</th>
                                  <th style={{ padding: '8px', textAlign: 'center', width: '70px' }}>{L.colPercent}</th>
                                  <th style={{ padding: '8px', textAlign: 'center', width: '74px' }}>{L.colGrade}</th>
                                </tr>
                              </thead>
                              <tbody>
                                {subjects.map((sub) => {
                                  const row = markDraft[sub.id] || { obtained: '', total: String(sub.default_total_marks ?? 100) };
                                  const o = parseFloat(row.obtained);
                                  const t = parseFloat(row.total);
                                  const valid = String(row.obtained).trim() !== '' && Number.isFinite(o) && Number.isFinite(t) && t > 0;
                                  const pct = valid ? Math.round((o / t) * 10000) / 100 : null;
                                  const grd = computeGrade(pct);
                                  const gc = gradeColors(grd);
                                  return (
                                    <tr key={sub.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                                      <td style={{ padding: '7px 8px', fontWeight: 600 }}>{formatSubjectName(sub.name, lang)}</td>
                                      <td style={{ padding: '7px 8px' }}>
                                        <input
                                          type="number" step="any" min="0" placeholder="—" value={row.obtained}
                                          onChange={(e) => setMarkDraft((prev) => ({ ...prev, [sub.id]: { ...row, obtained: e.target.value } }))}
                                          className="sl-input" style={{ width: '100%', padding: '6px 8px' }}
                                        />
                                      </td>
                                      <td style={{ padding: '7px 8px' }}>
                                        <input
                                          type="number" step="any" min="1" value={row.total}
                                          onChange={(e) => setMarkDraft((prev) => ({ ...prev, [sub.id]: { ...row, total: e.target.value } }))}
                                          className="sl-input" style={{ width: '100%', padding: '6px 8px' }}
                                        />
                                      </td>
                                      <td style={{ padding: '7px 8px', textAlign: 'center', fontWeight: 600, color: '#475569' }}>{pct != null ? `${num(pct)}%` : '—'}</td>
                                      <td style={{ padding: '7px 8px', textAlign: 'center' }}>
                                        <span style={{ padding: '2px 8px', borderRadius: '999px', fontSize: '12px', fontWeight: 800, background: gc.bg, color: gc.color, border: `1px solid ${gc.border}` }}>
                                          {formatGrade(grd, lang)}
                                        </span>
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>

                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '10px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '11px', padding: '12px', marginBottom: '14px' }}>
                              <div>
                                <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>{L.overallMarksLabel}</div>
                                <div style={{ fontSize: '16px', fontWeight: 800, marginTop: '2px' }}>{liveCalc.count > 0 ? `${num(liveCalc.obtSum)} / ${num(liveCalc.totSum)}` : '—'}</div>
                              </div>
                              <div>
                                <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>{L.overallPercentLabel}</div>
                                <div style={{ fontSize: '16px', fontWeight: 800, color: '#4f46e5', marginTop: '2px' }}>{liveCalc.pct != null ? `${num(liveCalc.pct)}%` : '—'}</div>
                              </div>
                              <div>
                                <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>{L.studentGradeLabel}</div>
                                <span style={{ display: 'inline-block', marginTop: '3px', padding: '3px 11px', borderRadius: '999px', fontSize: '13.5px', fontWeight: 800, ...gradeColors(liveCalc.grade) }}>
                                  {formatGrade(liveCalc.grade, lang)}
                                </span>
                              </div>
                            </div>

                            <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#475569', marginBottom: '12px' }}>
                              {L.individualRemarksLabel}
                              <textarea
                                rows={3}
                                placeholder={L.remarksPlaceholder(selectedReportStu.full_name)}
                                value={remarkDraft}
                                onChange={(e) => setRemarkDraft(e.target.value)}
                                className="sl-input"
                                style={{ width: '100%', marginTop: '5px', fontFamily: 'inherit' }}
                              />
                            </label>

                            {reportError && <p style={{ color: '#dc2626', fontSize: '13px', fontWeight: 600, margin: '0 0 10px' }}>{reportError}</p>}

                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                              <button type="button" onClick={handleClearReport} className="sl-btn-danger">{L.clearMarksBtn}</button>
                              <button type="submit" disabled={savingReport} className="sl-btn-primary">
                                {savingReport ? L.saving : L.saveMarksRemarksBtn}
                              </button>
                            </div>
                          </form>
                        )}
                      </>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ================= 4. ASSIGNMENTS & CLASS DIARY SUB-SECTION ================= */}
          {activeTab === 'diary' && canView('diary') && (
            <div>
              {renderSubSectionBar()}
              <h2 style={{ margin: '0 0 4px', fontSize: '23px', fontWeight: 800 }}>{L.diaryHeading(displayGrade)}</h2>
              <p style={{ margin: '0 0 16px', fontSize: '13px', color: '#64748b' }}>{L.diarySubheading}</p>

              {canEdit('diary') && (
                <form onSubmit={handleAddDiary} className="sl-card" style={{ marginBottom: '16px', display: 'grid', gap: '10px' }}>
                  <div style={{ display: 'grid', gridTemplateColumns: '160px 160px 1fr 140px', gap: '10px' }}>
                    <select className="sl-input" value={diaryType} onChange={(e) => setDiaryType(e.target.value)}>
                      <option value="ASSIGNMENT">{L.typeAssignment}</option>
                      <option value="DIARY">{L.typeDiary}</option>
                    </select>
                    <select className="sl-input" value={diarySubject} onChange={(e) => setDiarySubject(e.target.value)}>
                      {subjects.map((s) => <option key={s.id} value={s.name}>{formatSubjectName(s.name, lang)}</option>)}
                      <option value="General">{formatSubjectName('General', lang)}</option>
                    </select>
                    <input className="sl-input" required placeholder={L.diaryTitlePlaceholder} value={diaryTitle} onChange={(e) => setDiaryTitle(e.target.value)} />
                    <input className="sl-input" type="date" value={diaryDue} onChange={(e) => setDiaryDue(e.target.value)} />
                  </div>
                  <div style={{ display: 'flex', gap: '10px' }}>
                    <input className="sl-input" style={{ flex: 1 }} placeholder={L.diaryDetailsPlaceholder} value={diaryDetails} onChange={(e) => setDiaryDetails(e.target.value)} />
                    <button type="submit" className="sl-btn-primary">{L.postEntryBtn}</button>
                  </div>
                </form>
              )}

              <div style={{ display: 'grid', gap: '12px' }}>
                {diaryEntries.length === 0 ? (
                  <div className="sl-card" style={{ textAlign: 'center', padding: '32px', color: '#64748b' }}>{L.noDiaryYet(displayGrade)}</div>
                ) : diaryEntries.map((item) => (
                  <div key={item.id} className="sl-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', opacity: item.done ? 0.72 : 1 }}>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
                        <span style={{ padding: '2px 9px', borderRadius: '999px', fontSize: '11px', fontWeight: 700, background: item.entry_type === 'ASSIGNMENT' ? '#fef3c7' : '#e0e7ff', color: item.entry_type === 'ASSIGNMENT' ? '#92400e' : '#3730a3' }}>
                          {item.entry_type === 'ASSIGNMENT' ? L.typeAssignment : L.typeDiary}
                        </span>
                        <span style={{ padding: '2px 8px', borderRadius: '6px', background: '#f1f5f9', fontSize: '11px', fontWeight: 700 }}>{formatSubjectName(item.subject, lang)}</span>
                        {item.due_date && <span style={{ fontSize: '12px', color: '#64748b' }}>{L.datePrefix} {num(item.due_date)}</span>}
                      </div>
                      <div style={{ fontWeight: 700, fontSize: '15px', textDecoration: item.done ? 'line-through' : 'none' }}>{num(item.title)}</div>
                      {item.details && <div style={{ fontSize: '13px', color: '#475569', marginTop: '3px' }}>{num(item.details)}</div>}
                    </div>
                    {canEdit('diary') && (
                      <div style={{ display: 'flex', gap: '6px', flexShrink: 0 }}>
                        <button type="button" onClick={() => handleToggleDiaryDone(item)} className="sl-btn" style={{ fontSize: '12px', padding: '6px 10px' }}>
                          {item.done ? L.doneCheckBtn : L.markDoneBtn}
                        </button>
                        <button type="button" onClick={() => handleDeleteDiary(item)} className="sl-btn-danger">{L.delete}</button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ================= 5. NOTICE BOARD SUB-SECTION ================= */}
          {activeTab === 'notices' && canView('notices') && (
            <div>
              {renderSubSectionBar()}
              <h2 style={{ margin: '0 0 4px', fontSize: '23px', fontWeight: 800 }}>{L.noticesHeading}</h2>
              <p style={{ margin: '0 0 16px', fontSize: '13px', color: '#64748b' }}>{L.noticesSubheading(displayGrade)}</p>

              {canEdit('notices') && (
                <form onSubmit={handleAddNotice} className="sl-card" style={{ marginBottom: '16px', display: 'grid', gap: '10px' }}>
                  <div style={{ display: 'grid', gridTemplateColumns: '170px 1fr', gap: '10px' }}>
                    <select className="sl-input" value={noticeCat} onChange={(e) => setNoticeCat(e.target.value)}>
                      <option value="ANNOUNCEMENT">{L.catAnnouncement}</option>
                      <option value="NOTICE">{L.catNotice}</option>
                      <option value="NEWSLETTER">{L.catNewsletter}</option>
                    </select>
                    <input className="sl-input" required placeholder={L.noticeHeadlinePlaceholder} value={noticeTitle} onChange={(e) => setNoticeTitle(e.target.value)} />
                  </div>
                  <textarea className="sl-input" rows={2} required placeholder={L.noticeBodyPlaceholder} value={noticeBody} onChange={(e) => setNoticeBody(e.target.value)} />
                  <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                    <button type="submit" className="sl-btn-primary" style={{ background: '#e11d48' }}>{L.publishNoticeBtn}</button>
                  </div>
                </form>
              )}

              <div style={{ display: 'grid', gap: '12px' }}>
                {notices.length === 0 ? (
                  <div className="sl-card" style={{ textAlign: 'center', padding: '32px', color: '#64748b' }}>{L.noNoticesYet(displayGrade)}</div>
                ) : notices.map((n) => (
                  <div key={n.id} className="sl-card" style={{ borderColor: n.pinned ? '#fcd34d' : '#e2e8f0' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '6px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        {n.pinned && <span style={{ padding: '2px 8px', borderRadius: '999px', background: '#fef3c7', color: '#92400e', fontSize: '11px', fontWeight: 800 }}>{L.pinnedBadge}</span>}
                        <span style={{ padding: '2px 9px', borderRadius: '999px', background: '#fff1f2', color: '#be123c', fontSize: '11px', fontWeight: 700 }}>{noticeCategoryLabel(n.category)}</span>
                        <span style={{ fontSize: '12px', color: '#64748b' }}>{num(n.notice_date)}</span>
                      </div>
                      <div style={{ display: 'flex', gap: '6px' }}>
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(`*${activeSchoolShort} — ${L.classWord} ${displayGrade}*\n*${n.title}*\n${n.body}`);
                            alert(L.copiedNotice);
                          }}
                          className="sl-btn"
                          style={{ padding: '5px 9px', fontSize: '12px', color: '#047857', borderColor: '#a7f3d0', background: '#ecfdf5' }}
                        >
                          {L.copyWhatsApp}
                        </button>
                        {canEdit('notices') && (
                          <>
                            <button type="button" onClick={() => handleTogglePinNotice(n)} className="sl-btn" style={{ padding: '5px 9px', fontSize: '12px' }}>{n.pinned ? L.unpin : L.pin}</button>
                            <button type="button" onClick={() => handleDeleteNotice(n)} className="sl-btn-danger">{L.delete}</button>
                          </>
                        )}
                      </div>
                    </div>
                    <h3 style={{ margin: '0 0 4px', fontSize: '16px', fontWeight: 700 }}>{num(n.title)}</h3>
                    <p style={{ margin: 0, fontSize: '13.5px', color: '#475569', lineHeight: 1.5 }}>{num(n.body)}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ================= 6. GRAPHICAL ANALYSIS SUB-SECTION ================= */}
          {activeTab === 'analytics' && canView('analytics') && (() => {
            const listForStats = isStudentView ? scopedStudents : students;
            const total = listForStats.length;
            const pCnt = listForStats.filter((s) => normalizeStatus(s.status) === 'PRESENT').length;
            const hCnt = listForStats.filter((s) => normalizeStatus(s.status) === 'HALF-DAY').length;
            const aCnt = listForStats.filter((s) => normalizeStatus(s.status) === 'ABSENT').length;
            const attPct = total ? Math.round(((pCnt + hCnt) / total) * 100) : 0;
            const circ = 2 * Math.PI * 44;
            const dashOffset = circ - (attPct / 100) * circ;

            const gradeOrder = ['A+', 'A', 'B+', 'B', 'C+', 'C', 'F'];
            const gCounts = Object.fromEntries(gradeOrder.map((g) => [g, 0]));
            const subTotals = Object.fromEntries(subjects.map((s) => [s.id, { name: s.name, sum: 0, count: 0 }]));

            listForStats.forEach((stu) => {
              const rep = reportsByStudent[stu.id];
              if (isStudentView && Array.isArray(rep?.subjects)) {
                rep.subjects.forEach((sub) => {
                  if (sub.entered && gCounts[sub.grade] !== undefined) gCounts[sub.grade] += 1;
                });
              } else if (rep?.overall_grade && gCounts[rep.overall_grade] !== undefined) {
                gCounts[rep.overall_grade] += 1;
              }
              if (canFeature('show_raw_marks') && rep?.subjects) {
                rep.subjects.forEach((s) => {
                  if (subTotals[s.subject_id] && s.entered && s.percentage != null) {
                    subTotals[s.subject_id].sum += Number(s.percentage);
                    subTotals[s.subject_id].count += 1;
                  }
                });
              }
            });
            const maxG = Math.max(1, ...Object.values(gCounts));
            const barHex = { 'A+': '#10b981', A: '#14b8a6', 'B+': '#3b82f6', B: '#0ea5e9', 'C+': '#f59e0b', C: '#f97316', F: '#ef4444' };

            return (
              <div>
                {renderSubSectionBar()}
                <h2 style={{ margin: '0 0 4px', fontSize: '23px', fontWeight: 800 }}>{L.analyticsHeading(displayGrade)}</h2>
                <p style={{ margin: '0 0 16px', fontSize: '13px', color: '#64748b' }}>
                  {L.analyticsSubheading(activeTestObj ? activeTestLabel : L.testWord)}
                </p>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', gap: '18px', marginBottom: '18px' }}>
                  <div className="sl-card" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                    <div style={{ width: '100%', fontSize: '12px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', marginBottom: '12px' }}>{L.todaysAttendance}</div>
                    <div style={{ position: 'relative', width: '140px', height: '140px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      <svg width="140" height="140" viewBox="0 0 100 100" style={{ transform: 'rotate(-90deg)' }}>
                        <circle cx="50" cy="50" r="44" fill="none" stroke="#e2e8f0" strokeWidth="10" />
                        <circle cx="50" cy="50" r="44" fill="none" stroke="#10b981" strokeWidth="10" strokeLinecap="round" strokeDasharray={circ.toFixed(1)} strokeDashoffset={dashOffset.toFixed(1)} />
                      </svg>
                      <div style={{ position: 'absolute', textAlign: 'center' }}>
                        <div style={{ fontSize: '24px', fontWeight: 800 }}>{num(attPct)}%</div>
                        <div style={{ fontSize: '11px', color: '#64748b', fontWeight: 600 }}>{L.statusPresent}</div>
                      </div>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px', width: '100%', marginTop: '16px', textAlign: 'center', fontSize: '12px' }}>
                      <div style={{ padding: '8px', borderRadius: '10px', background: '#ecfdf5', color: '#065f46', fontWeight: 700 }}><div>{num(pCnt)}</div>{L.statusPresent}</div>
                      <div style={{ padding: '8px', borderRadius: '10px', background: '#fffbeb', color: '#92400e', fontWeight: 700 }}><div>{num(hCnt)}</div>{L.statusHalf}</div>
                      <div style={{ padding: '8px', borderRadius: '10px', background: '#fef2f2', color: '#991b1b', fontWeight: 700 }}><div>{num(aCnt)}</div>{L.statusAbsent}</div>
                    </div>
                  </div>

                  <div className="sl-card">
                    <div style={{ fontSize: '12px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', marginBottom: '14px' }}>
                      {L.gradeDistribution(activeTestObj ? activeTestLabel : L.testWord)}
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: '8px', alignItems: 'end', height: '185px', paddingTop: '12px' }}>
                      {gradeOrder.map((g) => {
                        const cnt = gCounts[g];
                        const hPct = cnt > 0 ? Math.max(12, Math.round((cnt / maxG) * 100)) : 5;
                        return (
                          <div key={g} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-end', height: '100%', gap: '6px' }}>
                            <span style={{ fontSize: '12px', fontWeight: 800 }}>{num(cnt)}</span>
                            <div style={{ width: '100%', maxWidth: '38px', height: `${hPct}%`, borderRadius: '7px 7px 0 0', background: cnt > 0 ? barHex[g] : '#e2e8f0' }} />
                            <span style={{ fontSize: '12px', fontWeight: 700, color: '#475569' }}>{formatGrade(g, lang)}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {canFeature('show_raw_marks') ? (
                  <div className="sl-card">
                    <div style={{ fontSize: '12px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', marginBottom: '12px' }}>{L.subjectAvgHeading}</div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '12px' }}>
                      {Object.values(subTotals).map((sub) => {
                        const avg = sub.count > 0 ? Math.round((sub.sum / sub.count) * 10) / 10 : null;
                        return (
                          <div key={sub.name} style={{ padding: '11px', borderRadius: '10px', background: '#f8fafc', border: '1px solid #e2e8f0' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12.5px', fontWeight: 700, marginBottom: '6px' }}>
                              <span>{formatSubjectName(sub.name, lang)}</span>
                              <span>{avg != null ? `${num(avg)}% (${formatGrade(computeGrade(avg), lang)})` : L.noMarksShort}</span>
                            </div>
                            <div style={{ height: '8px', borderRadius: '999px', background: '#e2e8f0', overflow: 'hidden' }}>
                              <div style={{ height: '100%', width: `${avg || 0}%`, background: '#4f46e5', borderRadius: '999px' }} />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <div className="sl-card" style={{ background: '#ecfdf5', borderColor: '#a7f3d0', color: '#065f46', fontSize: '13px', fontWeight: 600 }}>
                    {L.analyticsPrivacyNote}
                  </div>
                )}
              </div>
            );
          })()}

          {/* ================= 7. PROGRESS CARD (HPC) & UDISE+ SUB-SECTION ================= */}
          {activeTab === 'hpc' && canView('hpc') && (
            <div>
              {renderSubSectionBar()}
              <div className="no-print" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '14px' }}>
                <div>
                  <h2 style={{ margin: 0, fontSize: '23px', fontWeight: 800 }}>{L.hpcHeading}</h2>
                  <p style={{ margin: '4px 0 0', fontSize: '13px', color: '#64748b' }}>{L.hpcSubheading(displayGrade)}</p>
                </div>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  {canFeature('export_udise') && (
                    <a
                      href={`${API_BASE}/export/udise?${schoolQuery()}&grade=${encodeURIComponent(activeGrade)}${activeTestId ? `&test_id=${activeTestId}` : ''}`}
                      className="sl-btn-primary"
                      style={{ background: '#0f766e', textDecoration: 'none' }}
                    >
                      {L.exportUdiseCsv}
                    </a>
                  )}
                  <button type="button" onClick={() => window.print()} className="sl-btn-primary">{L.printSavePdf}</button>
                </div>
              </div>

              {/* Feature 5: UDISE+ & State-Portal Pre-Flight Validator */}
              {canFeature('export_udise') && udiseReport && (
                <div className="sl-card no-print" style={{ marginBottom: '14px', background: udiseReport.issue_count === 0 ? '#f0fdf4' : '#fffbeb', borderColor: udiseReport.issue_count === 0 ? '#bbf7d0' : '#fde68a' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '6px' }}>
                    <strong style={{ fontSize: '13.5px', color: '#0f172a' }}>✅ {L.udisePreflightTitle}</strong>
                    <span style={{ padding: '3px 10px', borderRadius: '999px', fontSize: '12px', fontWeight: 800, background: udiseReport.issue_count === 0 ? '#dcfce7' : '#fef3c7', color: udiseReport.issue_count === 0 ? '#166534' : '#92400e' }}>
                      {L.udiseReadyBadge(num(udiseReport.readiness_pct), num(udiseReport.ready_count), num(udiseReport.total_students))}
                    </span>
                  </div>
                  {udiseReport.issue_count === 0 ? (
                    <div style={{ fontSize: '12.5px', fontWeight: 600, color: '#166534' }}>{L.udiseAllReady}</div>
                  ) : (
                    <div style={{ display: 'grid', gap: '6px', maxHeight: '170px', overflowY: 'auto', marginTop: '6px' }}>
                      {udiseReport.issues.map((iss) => (
                        <div key={iss.student_id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', background: '#fff', padding: '7px 10px', borderRadius: '9px', border: '1px solid #fde68a', fontSize: '12px' }}>
                          <div>
                            <strong>#{num(iss.roll_no)} {iss.full_name}</strong>:{' '}
                            <span style={{ color: '#b45309' }}>{iss.missing_fields.join(', ')}</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => { setSelectedDetailStuId(iss.student_id); setActiveTab('details'); }}
                            className="sl-btn"
                            style={{ padding: '4px 9px', fontSize: '11.5px', color: '#3730a3', borderColor: '#c7d2fe', background: '#eef2ff' }}
                          >
                            {L.udiseFixNowBtn}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {selectedHpcStu ? (
                <>
                  {!isStudentView && (
                    <div className="sl-card no-print" style={{ marginBottom: '14px', display: 'flex', alignItems: 'center', gap: '10px', padding: '12px 16px' }}>
                      <strong style={{ fontSize: '12.5px', color: '#475569' }}>{L.selectStudentLabel}</strong>
                      <select
                        className="sl-input"
                        style={{ fontWeight: 700, minWidth: '240px' }}
                        value={selectedHpcStu.id}
                        onChange={(e) => setSelectedHpcStuId(Number(e.target.value))}
                      >
                        {students.map((s) => (
                          <option key={s.id} value={s.id}>{L.rollHash(num(s.roll_no))} — {s.full_name}</option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div className="sl-card" style={{ border: '2px solid #cbd5e1', padding: 0, overflow: 'hidden' }}>
                    <div style={{ background: 'linear-gradient(90deg,#312e81,#1e293b)', color: '#fff', padding: '18px 22px', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
                      <div>
                        <div style={{ fontSize: '11px', fontWeight: 700, letterSpacing: '0.08em', color: '#c7d2fe' }}>{L.hpcBannerTop}</div>
                        <div style={{ fontSize: '20px', fontWeight: 800, marginTop: '3px' }}>{activeSchoolName}</div>
                        <div style={{ fontSize: '12px', color: '#cbd5e1' }}>{activeSchoolAddress}</div>
                      </div>
                      <div style={{ background: 'rgba(255,255,255,0.1)', padding: '8px 14px', borderRadius: '10px', textAlign: 'right' }}>
                        <div style={{ fontSize: '10px', color: '#c7d2fe' }}>{L.udiseCodeUpper}</div>
                        <div style={{ fontFamily: 'monospace', fontWeight: 800, fontSize: '14px' }}>{num(activeSchool.udise)}</div>
                      </div>
                    </div>

                    <div style={{ padding: '16px 22px', background: '#f8fafc', borderBottom: '1px solid #e2e8f0', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px', fontSize: '13px' }}>
                      <div>
                        <span style={{ color: '#64748b' }}>{L.fieldStudentName}</span>
                        <div style={{ fontWeight: 800, fontSize: '15px' }}>{selectedHpcStu.full_name}</div>
                        <div style={{ fontSize: '12px', color: '#475569' }}>
                          {L.classWord} {formatClassLabel(selectedHpcStu.grade || activeGrade, lang)} • {L.rollHash(num(selectedHpcStu.roll_no))}
                        </div>
                      </div>
                      <div>
                        <span style={{ color: '#64748b' }}>{L.fieldDobAdmission}</span>
                        <div style={{ fontWeight: 700 }}>{selectedHpcStu.dob ? num(selectedHpcStu.dob) : L.notSet}</div>
                        {selectedHpcStu.admission_date && <div style={{ fontSize: '12px', color: '#475569' }}>{L.admissionDateLabel}: {num(selectedHpcStu.admission_date)}</div>}
                      </div>
                      <div>
                        <span style={{ color: '#64748b' }}>{L.fieldParents}</span>
                        <div style={{ fontWeight: 700 }}>
                          {[selectedHpcStu.father_name, selectedHpcStu.mother_name].filter(Boolean).join(' / ') || selectedHpcStu.parent_name || L.guardianDefault}
                        </div>
                        {selectedHpcStu.guardian_name && (
                          <div style={{ fontSize: '12px', color: '#475569' }}>
                            {selectedHpcStu.guardian_name}{selectedHpcStu.guardian_relation ? ` (${selectedHpcStu.guardian_relation})` : ''}
                          </div>
                        )}
                      </div>
                      <div>
                        <span style={{ color: '#64748b' }}>{L.fieldAddressCommute}</span>
                        <div style={{ fontWeight: 600, fontSize: '12.5px' }}>{formatAddressOneLine(selectedHpcStu) ? num(formatAddressOneLine(selectedHpcStu)) : L.notSet}</div>
                        {selectedHpcStu.commute_mode && <div style={{ fontSize: '12px', color: '#4f46e5', fontWeight: 700 }}>{num(selectedHpcStu.commute_mode)}</div>}
                      </div>
                    </div>

                    <div style={{ padding: '18px 22px', display: 'grid', gap: '16px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
                        <strong style={{ fontSize: '14px', color: '#334155' }}>{L.academicReportTitle(activeTestLabel)}</strong>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                          {canFeature('show_raw_marks') && selectedHpcRep?.overall_percentage != null && (
                            <span style={{ fontSize: '13px', fontWeight: 700, color: '#475569' }}>
                              {num(selectedHpcRep.overall_obtained)}/{num(selectedHpcRep.overall_total)} ({num(selectedHpcRep.overall_percentage)}%)
                            </span>
                          )}
                          <span style={{ padding: '4px 12px', borderRadius: '999px', fontSize: '13px', fontWeight: 800, ...gradeColors(selectedHpcRep?.overall_grade || 'N/A') }}>
                            {L.overallGradeBadge(formatGrade(selectedHpcRep?.overall_grade || 'N/A', lang))}
                          </span>
                        </div>
                      </div>

                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '10px' }}>
                        {(selectedHpcRep?.subjects || []).filter((x) => x.entered).map((sub) => (
                          <div key={sub.subject_id} style={{ padding: '10px 12px', borderRadius: '10px', background: '#f8fafc', border: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '13px' }}>
                            <strong>{formatSubjectName(sub.subject_name, lang)}</strong>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                              {canFeature('show_raw_marks') && sub.obtained_marks != null && (
                                <span style={{ fontSize: '12px', color: '#64748b' }}>
                                  {num(sub.obtained_marks)}/{num(sub.total_marks)} ({num(sub.percentage)}%)
                                </span>
                              )}
                              <span style={{ padding: '2px 9px', borderRadius: '999px', fontSize: '12px', fontWeight: 800, ...gradeColors(sub.grade) }}>
                                {formatGrade(sub.grade, lang)}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>

                      <div style={{ padding: '14px', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
                        <div style={{ fontSize: '11.5px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', marginBottom: '4px' }}>{L.teacherQualRemarksTitle}</div>
                        <p style={{ margin: 0, fontSize: '14px', color: '#1e293b' }}>{selectedHpcRep?.remark || selectedHpcStu.remarks || L.noRemarksYet}</p>
                      </div>

                      {/* Feature 1: 4-Voice PARAKH HPC & 10-Second Micro-Logs */}
                      <div style={{ padding: '14px', borderRadius: '12px', border: '1px solid #c7d2fe', background: '#f8fafc', display: 'grid', gap: '12px' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                          <strong style={{ fontSize: '13.5px', color: '#312e81' }}>🌟 {L.parakhTitle}</strong>
                          <div className="no-print" style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: 700 }}>
                            <span>{L.parakhStageLabel}</span>
                            <select
                              className="sl-input"
                              style={{ padding: '4px 8px', fontSize: '12px' }}
                              disabled={!canEdit('hpc')}
                              value={parakhVoices.stage || 'PREPARATORY'}
                              onChange={(e) => {
                                const stg = e.target.value;
                                setParakhVoices((p) => ({ ...p, stage: stg }));
                                setMicroLevel(stg === 'MIDDLE' ? 'Mountain' : 'Proficient');
                              }}
                            >
                              <option value="FOUNDATIONAL">Foundational (1–2)</option>
                              <option value="PREPARATORY">Preparatory (3–5)</option>
                              <option value="MIDDLE">Middle (6–8: Stream/Mountain/Sky)</option>
                              <option value="SECONDARY">Secondary (9–10)</option>
                            </select>
                          </div>
                        </div>

                        {canEdit('hpc') && (
                          <div className="no-print" style={{ padding: '11px', borderRadius: '10px', background: '#fff', border: '1px solid #e2e8f0', display: 'grid', gap: '8px' }}>
                            <div style={{ fontSize: '11.5px', fontWeight: 800, color: '#475569', textTransform: 'uppercase' }}>{L.parakhMicroLogTitle}</div>
                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1.6fr', gap: '8px' }}>
                              <select className="sl-input" style={{ padding: '6px 8px', fontSize: '12px' }} value={microVoice} onChange={(e) => setMicroVoice(e.target.value)}>
                                <option value="TEACHER">{L.parakhVoiceTeacher}</option>
                                <option value="STUDENT">{L.parakhVoiceStudent}</option>
                                <option value="PEER">{L.parakhVoicePeer}</option>
                                <option value="PARENT">{L.parakhVoiceParent}</option>
                              </select>
                              <select className="sl-input" style={{ padding: '6px 8px', fontSize: '12px' }} value={microLevel} onChange={(e) => setMicroLevel(e.target.value)}>
                                {(parakhVoices.stage === 'MIDDLE' ? PARAKH_LEVELS_MIDDLE : PARAKH_LEVELS_STD).map((lv) => (
                                  <option key={lv} value={lv}>{lv}</option>
                                ))}
                              </select>
                              <input className="sl-input" style={{ padding: '6px 8px', fontSize: '12px' }} placeholder="Optional short note..." value={microNote} onChange={(e) => setMicroNote(e.target.value)} />
                            </div>
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                              {PARAKH_MICRO_TAGS.map((tObj) => (
                                <button
                                  key={tObj.tag}
                                  type="button"
                                  onClick={() => handleAddMicroLog(tObj)}
                                  style={{ padding: '5px 10px', borderRadius: '999px', border: '1px solid #c7d2fe', background: '#eef2ff', color: '#3730a3', fontSize: '11.5px', fontWeight: 700, cursor: 'pointer' }}
                                >
                                  + {tObj.tag}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}

                        {microLogs.length > 0 ? (
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                            {microLogs.slice(0, 12).map((ml) => (
                              <span key={ml.id} style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', padding: '4px 9px', borderRadius: '999px', background: '#fff', border: '1px solid #cbd5e1', fontSize: '11.5px', fontWeight: 600 }}>
                                <strong style={{ color: '#4f46e5' }}>[{ml.voice}]</strong> {ml.tag} ({ml.level})
                                {ml.note ? ` — ${ml.note}` : ''}
                                {canEdit('hpc') && (
                                  <button type="button" className="no-print" onClick={() => handleDeleteMicroLog(ml.id)} style={{ border: 'none', background: 'transparent', color: '#dc2626', cursor: 'pointer', fontWeight: 800 }}>×</button>
                                )}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <div style={{ fontSize: '12px', color: '#64748b' }}>{L.parakhNoLogs}</div>
                        )}

                        {/* 4-Voice Qualitative Inputs */}
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '10px' }}>
                          <div style={{ padding: '10px', borderRadius: '10px', background: '#fff', border: '1px solid #e2e8f0' }}>
                            <div style={{ fontSize: '11px', fontWeight: 800, color: '#0369a1', textTransform: 'uppercase', marginBottom: '4px' }}>2. {L.parakhSelfLabel}</div>
                            {!canEdit('hpc') ? (
                              <div style={{ fontSize: '13px', color: '#1e293b' }}>{parakhVoices.self_reflection || L.notSet}</div>
                            ) : (
                              <textarea rows={2} className="sl-input" style={{ width: '100%', fontSize: '12.5px' }} value={parakhVoices.self_reflection || ''} onChange={(e) => setParakhVoices((p) => ({ ...p, self_reflection: e.target.value }))} />
                            )}
                          </div>
                          <div style={{ padding: '10px', borderRadius: '10px', background: '#fff', border: '1px solid #e2e8f0' }}>
                            <div style={{ fontSize: '11px', fontWeight: 800, color: '#7c3aed', textTransform: 'uppercase', marginBottom: '4px' }}>3. {L.parakhPeerLabel}</div>
                            {!canEdit('hpc') ? (
                              <div style={{ fontSize: '13px', color: '#1e293b' }}>{parakhVoices.peer_feedback || L.notSet}</div>
                            ) : (
                              <textarea rows={2} className="sl-input" style={{ width: '100%', fontSize: '12.5px' }} value={parakhVoices.peer_feedback || ''} onChange={(e) => setParakhVoices((p) => ({ ...p, peer_feedback: e.target.value }))} />
                            )}
                          </div>
                          <div style={{ padding: '10px', borderRadius: '10px', background: '#fff', border: '1px solid #e2e8f0' }}>
                            <div style={{ fontSize: '11px', fontWeight: 800, color: '#047857', textTransform: 'uppercase', marginBottom: '4px' }}>4. {L.parakhParentLabel}</div>
                            {!canEdit('hpc') ? (
                              <div style={{ fontSize: '13px', color: '#1e293b' }}>{parakhVoices.parent_input || L.notSet}</div>
                            ) : (
                              <textarea rows={2} className="sl-input" style={{ width: '100%', fontSize: '12.5px' }} value={parakhVoices.parent_input || ''} onChange={(e) => setParakhVoices((p) => ({ ...p, parent_input: e.target.value }))} />
                            )}
                          </div>
                        </div>

                        {canEdit('hpc') && (
                          <div className="no-print" style={{ display: 'flex', justifyContent: canFeature('whatsapp_alerts') ? 'space-between' : 'flex-end', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                            {canFeature('whatsapp_alerts') && (
                              <button
                                type="button"
                                onClick={() => openCustomWhatsAppForStudent(selectedHpcStu, `Namaskara! For ${selectedHpcStu.full_name}'s NEP 2020 PARAKH Holistic Progress Card (Class ${displayGrade}), please reply with 1–2 lines on what your child enjoys learning or helps with at home. - ${activeSchoolShort}`)}
                                style={{ padding: '6px 11px', borderRadius: '8px', border: 'none', background: '#25d366', color: '#fff', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}
                              >
                                {L.parakhAskParentWa}
                              </button>
                            )}
                            <button type="button" disabled={savingParakh} onClick={handleSaveParakhVoices} className="sl-btn-primary">
                              {savingParakh ? L.saving : L.parakhSaveVoicesBtn}
                            </button>
                          </div>
                        )}
                      </div>

                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '16px', textAlign: 'center', paddingTop: '28px', borderTop: '1px solid #e2e8f0', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                        <div>{L.sigTeacher}</div>
                        <div>{L.sigParent}</div>
                        <div>{L.sigPrincipal}</div>
                      </div>
                    </div>
                  </div>
                </>
              ) : (
                <div className="sl-card" style={{ textAlign: 'center', padding: '32px', color: '#64748b' }}>{L.noStudentsInClass(displayGrade)}</div>
              )}
            </div>
          )}

          {/* ================= 8. FEES & SCHOOL-DEFINED FEE STRUCTURE SUB-SECTION ================= */}
          {activeTab === 'fees' && canView('fees') && (() => {
            const feeRows = scopedStudents.map((s) => ({ stu: s, info: getStudentFeeInfo(s) }));
            const billableRows = feeRows.filter((r) => !r.info.rteWaiver);
            const totalExpected = billableRows.reduce((acc, r) => acc + r.info.totalFee, 0);
            const totalCollected = billableRows.reduce((acc, r) => acc + r.info.paidAmount, 0);
            const totalPending = billableRows.reduce((acc, r) => acc + r.info.balanceDue, 0);
            const waiverCount = feeRows.filter((r) => r.info.rteWaiver).length;
            const collectedPct = totalExpected > 0 ? Math.round((totalCollected / totalExpected) * 100) : (billableRows.length && feePaidCount === billableRows.length ? 100 : 0);
            const schoolTypeLbl = (activeSchool.school_type || 'GOVERNMENT') === 'LOW_FEE_PRIVATE' ? L.schoolTypePrivate : L.schoolTypeGovt;

            return (
              <div>
                {renderSubSectionBar()}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '16px' }}>
                  <div>
                    <h2 style={{ margin: 0, fontSize: '23px', fontWeight: 800 }}>{L.feesHeading(displayGrade)}</h2>
                    <p style={{ margin: '4px 0 0', fontSize: '13px', color: '#64748b' }}>
                      {L.feesSubheading(activeSchoolName, schoolTypeLbl)}
                    </p>
                  </div>
                  {canEdit('fees') && (
                    <button
                      type="button"
                      onClick={() => { setFeeStructError(''); setShowFeeStructureModal(true); }}
                      className="sl-btn-primary"
                      style={{ background: '#0f766e' }}
                    >
                      {L.designFeeStructureBtn}
                    </button>
                  )}
                </div>

                {/* Feature 3: School Zero-MDR UPI ID Configuration */}
                {canEdit('fees') && (
                  <form onSubmit={handleSaveSchoolUpi} className="sl-card" style={{ marginBottom: '14px', display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '10px', background: '#f0fdfa', borderColor: '#99f6e4', padding: '12px 16px' }}>
                    <strong style={{ fontSize: '12.5px', color: '#0f766e' }}>📲 {L.schoolUpiLabel}</strong>
                    <input className="sl-input" style={{ minWidth: '200px', fontFamily: 'monospace', padding: '6px 10px' }} placeholder="schoolname@sbi" value={schoolUpiDraft} onChange={(e) => setSchoolUpiDraft(e.target.value)} />
                    <input className="sl-input" style={{ minWidth: '180px', padding: '6px 10px' }} placeholder="Payee Name" value={schoolPayeeDraft} onChange={(e) => setSchoolPayeeDraft(e.target.value)} />
                    <button type="submit" className="sl-btn-primary" style={{ background: '#0f766e', padding: '6px 12px', fontSize: '12.5px' }}>{L.saveUpiBtn}</button>
                  </form>
                )}

                {/* School-Defined Fee Structure Summary Card */}
                <div className="sl-card" style={{ marginBottom: '16px', background: '#f8fafc' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '10px' }}>
                    <strong style={{ fontSize: '13.5px', color: '#0f172a' }}>{L.feeStructureCardTitle(activeSchoolShort)}</strong>
                    <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', fontSize: '12.5px', fontWeight: 700 }}>
                      <span style={{ color: '#0f766e' }}>{L.feeCompulsoryTotal}: ₹{num(compulsoryFeeTotal.toLocaleString('en-IN'))}</span>
                      <span style={{ color: '#475569' }}>{L.feeWithOptionalTotal}: ₹{num(fullFeeTotal.toLocaleString('en-IN'))}</span>
                    </div>
                  </div>
                  {applicableFeeHeads.length === 0 ? (
                    <p style={{ margin: 0, fontSize: '13px', color: '#64748b' }}>{L.feeNoHeadsYet}</p>
                  ) : (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '10px' }}>
                      {applicableFeeHeads.map((head) => (
                        <div key={head.id} style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: '11px', padding: '10px 12px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontWeight: 700, fontSize: '13px', color: '#0f172a' }}>{head.name}</div>
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px', marginTop: '3px', fontSize: '11px', fontWeight: 700 }}>
                              <span style={{ padding: '1px 7px', borderRadius: '999px', background: head.mandatory ? '#ecfdf5' : '#fef3c7', color: head.mandatory ? '#047857' : '#92400e' }}>
                                {head.mandatory ? L.feeMandatory : L.feeOptional}
                              </span>
                              <span style={{ padding: '1px 7px', borderRadius: '999px', background: '#f1f5f9', color: '#475569' }}>
                                {feeFreqLabel(head.frequency)}
                              </span>
                              <span style={{ padding: '1px 7px', borderRadius: '999px', background: '#eef2ff', color: '#3730a3' }}>
                                {String(head.grade || 'ALL').toUpperCase() === 'ALL' ? L.feeScopeAll : L.feeScopeClass(formatClassLabel(head.grade, lang))}
                              </span>
                            </div>
                          </div>
                          <div style={{ fontWeight: 800, fontSize: '15px', color: '#0f766e', flexShrink: 0 }}>
                            ₹{num(Number(head.amount || 0).toLocaleString('en-IN'))}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* 4 KPI Cards */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '12px', marginBottom: '16px' }}>
                  <div className="sl-card">
                    <div style={{ fontSize: '11.5px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>{L.kpiExpected}</div>
                    <div style={{ fontSize: '26px', fontWeight: 800, marginTop: '4px' }}>₹{num(totalExpected.toLocaleString('en-IN'))}</div>
                    <div style={{ fontSize: '11.5px', color: '#64748b', marginTop: '2px' }}>{L.kpiBillableCount(num(billableRows.length))}</div>
                  </div>
                  <div className="sl-card" style={{ background: '#ecfdf5', borderColor: '#a7f3d0' }}>
                    <div style={{ fontSize: '11.5px', fontWeight: 700, color: '#065f46', textTransform: 'uppercase' }}>{L.kpiCollected}</div>
                    <div style={{ fontSize: '26px', fontWeight: 800, color: '#047857', marginTop: '4px' }}>₹{num(totalCollected.toLocaleString('en-IN'))}</div>
                    <div style={{ fontSize: '11.5px', color: '#047857', marginTop: '2px' }}>{L.kpiCollectedPct(num(collectedPct))}</div>
                  </div>
                  <div className="sl-card" style={{ background: '#fef2f2', borderColor: '#fecaca' }}>
                    <div style={{ fontSize: '11.5px', fontWeight: 700, color: '#991b1b', textTransform: 'uppercase' }}>{L.kpiPending}</div>
                    <div style={{ fontSize: '26px', fontWeight: 800, color: '#dc2626', marginTop: '4px' }}>₹{num(totalPending.toLocaleString('en-IN'))}</div>
                    <div style={{ fontSize: '11.5px', color: '#b91c1c', marginTop: '2px' }}>{L.kpiPendingCount(num(billableRows.filter((r) => r.info.status !== 'PAID').length))}</div>
                  </div>
                  <div className="sl-card" style={{ background: '#eef2ff', borderColor: '#c7d2fe' }}>
                    <div style={{ fontSize: '11.5px', fontWeight: 700, color: '#3730a3', textTransform: 'uppercase' }}>{L.kpiWaivers}</div>
                    <div style={{ fontSize: '26px', fontWeight: 800, color: '#4338ca', marginTop: '4px' }}>{num(waiverCount)}</div>
                    <div style={{ fontSize: '11.5px', color: '#4338ca', marginTop: '2px' }}>{L.kpiWaiversDesc}</div>
                  </div>
                </div>

                {/* Student Fee Ledger Table */}
                <div className="sl-card" style={{ padding: 0, overflowX: 'auto' }}>
                  {students.length === 0 ? (
                    <p style={{ padding: '32px', textAlign: 'center', color: '#64748b' }}>{L.noStudentsInClass(displayGrade)}</p>
                  ) : (
                    <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '13.5px' }}>
                      <thead>
                        <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#475569', fontSize: '12px' }}>
                          <th style={{ padding: '12px 14px' }}>{L.colRoll}</th>
                          <th style={{ padding: '12px 14px' }}>{L.colStudent}</th>
                          <th style={{ padding: '12px 14px' }}>{L.colFeeStatus}</th>
                          <th style={{ padding: '12px 14px' }}>{L.colFeeActions}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {feeRows.map(({ stu, info }) => (
                          <tr key={stu.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                            <td style={{ padding: '12px 14px', fontWeight: 700 }}>{num(stu.roll_no)}</td>
                            <td style={{ padding: '12px 14px' }}>
                              <strong>{stu.full_name}</strong>
                              <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>
                                {stu.father_name || stu.mother_name || stu.parent_name || L.guardianDefault}
                                {canField('contacts') && stu.parent_phone ? ` • 📞 ${num(stu.parent_phone)}` : ''}
                              </div>
                            </td>
                            <td style={{ padding: '12px 14px' }}>
                              <span
                                style={{
                                  display: 'inline-block',
                                  padding: '3px 9px',
                                  borderRadius: '999px',
                                  fontSize: '11.5px',
                                  fontWeight: 800,
                                  background: info.rteWaiver ? '#e0e7ff' : info.status === 'PAID' ? '#dcfce7' : info.status === 'PARTIAL' ? '#fef3c7' : '#fee2e2',
                                  color: info.rteWaiver ? '#3730a3' : info.status === 'PAID' ? '#166534' : info.status === 'PARTIAL' ? '#92400e' : '#991b1b',
                                }}
                              >
                                {info.rteWaiver
                                  ? L.statusWaived
                                  : info.status === 'PAID'
                                    ? L.statusPaid(info.paymentMode || 'PAID')
                                    : info.status === 'PARTIAL'
                                      ? L.statusPartialAmt(num(info.paidAmount.toLocaleString('en-IN')), num(info.balanceDue.toLocaleString('en-IN')))
                                      : L.statusPendingAmt(num(info.balanceDue.toLocaleString('en-IN')))}
                              </span>
                              <div style={{ fontSize: '12px', color: '#64748b', marginTop: '3px' }}>
                                {info.rteWaiver ? (
                                  <>₹0{info.billingCycle ? ` • ${info.billingCycle}` : ''}{info.receiptNo ? ` • ${info.receiptNo}` : ''}</>
                                ) : (
                                  <>
                                    {L.totalFeeLabel}: ₹{num(info.totalFee.toLocaleString('en-IN'))}
                                    {info.paidAmount > 0 ? ` • Paid ₹${num(info.paidAmount.toLocaleString('en-IN'))}` : ''}
                                    {info.balanceDue > 0 ? ` • ${L.balanceDueLabel}: ₹${num(info.balanceDue.toLocaleString('en-IN'))}` : ''}
                                    {info.items.length > 0 ? ` (${info.items.map((x) => x.name).join(', ')})` : ''}
                                    {info.receiptNo ? ` • ${info.receiptNo}` : ''}
                                  </>
                                )}
                              </div>
                            </td>
                            <td style={{ padding: '12px 14px' }}>
                              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                                {info.balanceDue > 0 && !info.rteWaiver && (
                                  <button type="button" onClick={() => setUpiSlipStudent(stu)} className="sl-btn" style={{ padding: '6px 10px', fontSize: '12px', color: '#0f766e', borderColor: '#99f6e4', background: '#f0fdfa' }}>
                                    {L.upiQrSlipBtn}
                                  </button>
                                )}
                                {canEdit('fees') && (info.status !== 'PAID' && !info.rteWaiver) && (
                                  <button type="button" onClick={() => openPayModalForStudent(stu)} className="sl-btn-primary" style={{ padding: '6px 11px', fontSize: '12px' }}>
                                    {info.status === 'PARTIAL' ? L.collectBalanceBtn : L.setBalancePayBtn}
                                  </button>
                                )}
                                {(info.paidAmount > 0 || info.status === 'PAID' || info.rteWaiver) && (
                                  <button type="button" onClick={() => setReceiptStudent(stu)} className="sl-btn" style={{ padding: '5px 10px', fontSize: '12px' }}>
                                    {info.rteWaiver ? L.waiverSlipBtn : L.receiptBtn}
                                  </button>
                                )}
                                {canEdit('fees') && (info.paidAmount > 0 || info.rteWaiver || info.items.length > 0) && (
                                  <button type="button" onClick={() => handleResetStudentFee(stu)} className="sl-btn-danger">
                                    {L.markPendingBtn}
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>
            );
          })()}

          {/* ================= 9. OFFICIAL CERTIFICATES WITH QR VERIFICATION ================= */}
          {activeTab === 'certs' && canView('certs') && (
            <div>
              {renderSubSectionBar()}
              <h2 style={{ margin: '0 0 4px', fontSize: '23px', fontWeight: 800 }}>{L.certsHeading(displayGrade)}</h2>
              <p style={{ margin: '0 0 16px', fontSize: '13px', color: '#64748b' }}>{L.certsSub}</p>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(310px, 1fr))', gap: '16px', marginBottom: '16px' }}>
                {canEdit('certs') && (
                <form onSubmit={handleIssueCertificate} className="sl-card" style={{ display: 'grid', gap: '10px' }}>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                    <select className="sl-input" value={certStuId || ''} onChange={(e) => setCertStuId(Number(e.target.value))}>
                      {students.map((s) => <option key={s.id} value={s.id}>#{num(s.roll_no)} — {s.full_name}</option>)}
                    </select>
                    <select className="sl-input" value={certType} onChange={(e) => setCertType(e.target.value)}>
                      <option value="BONAFIDE">{L.certTypeBonafide}</option>
                      <option value="STUDY">{L.certTypeStudy}</option>
                      <option value="TC">{L.certTypeTC}</option>
                      <option value="FEE_CLEARANCE">{L.certTypeFee}</option>
                    </select>
                  </div>
                  <input className="sl-input" placeholder={L.certPurposePlaceholder} value={certPurpose} onChange={(e) => setCertPurpose(e.target.value)} />
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                    <input className="sl-input" placeholder={L.certConductPlaceholder} value={certConduct} onChange={(e) => setCertConduct(e.target.value)} />
                    <input className="sl-input" placeholder="Leaving Reason (for TC)" value={certLeavingReason} onChange={(e) => setCertLeavingReason(e.target.value)} />
                  </div>
                  <button type="submit" disabled={!certStuId} className="sl-btn-primary">{L.certIssueBtn}</button>
                </form>
                )}

                {/* Public QR / Serial Verification Box */}
                <form onSubmit={handleVerifyCertificate} className="sl-card" style={{ display: 'grid', gap: '10px', alignContent: 'start', background: '#f8fafc' }}>
                  <strong style={{ fontSize: '13.5px' }}>🔍 {L.certVerifyBtn}</strong>
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <input className="sl-input" style={{ flex: 1, fontFamily: 'monospace' }} placeholder={L.certVerifyPlaceholder} value={verifySerialInput} onChange={(e) => setVerifySerialInput(e.target.value)} />
                    <button type="submit" className="sl-btn-primary" style={{ background: '#0f766e' }}>{L.certVerifyBtn}</button>
                  </div>
                  {verifyResult && (
                    <div style={{ padding: '10px 12px', borderRadius: '10px', background: verifyResult.valid ? '#dcfce7' : '#fee2e2', color: verifyResult.valid ? '#166534' : '#991b1b', fontSize: '12.5px', fontWeight: 700 }}>
                      {verifyResult.valid
                        ? `✓ AUTHENTIC: ${verifyResult.cert_type} for ${verifyResult.student_name} (${verifyResult.grade}) — Issued ${verifyResult.issued_date} by ${verifyResult.school_name}`
                        : `✕ ${verifyResult.detail || 'Not Found'}`}
                    </div>
                  )}
                </form>
              </div>

              {/* Printable Certificate Preview */}
              {previewCert && (() => {
                const p = previewCert.payload || {};
                const certTitle = previewCert.cert_type === 'TC' ? L.certTypeTC : previewCert.cert_type === 'STUDY' ? L.certTypeStudy : previewCert.cert_type === 'FEE_CLEARANCE' ? L.certTypeFee : L.certTypeBonafide;
                const qrPayload = `SHIKSHALITE|CERT:${previewCert.serial_no}|TYPE:${previewCert.cert_type}|UDISE:${p.school_udise || activeSchool.udise}|STU:${previewCert.student_name}|CLASS:${previewCert.grade}|ISSUED:${previewCert.issued_date}`;
                return (
                  <div className="sl-card" style={{ marginBottom: '16px', border: '2px solid #1e293b', padding: '24px' }}>
                    <div className="no-print" style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginBottom: '10px' }}>
                      <button type="button" onClick={() => setPreviewCert(null)} className="sl-btn">{L.done}</button>
                      <button type="button" onClick={() => window.print()} className="sl-btn-primary">{L.certPrintBtn}</button>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', borderBottom: '2px solid #1e293b', paddingBottom: '12px', gap: '12px' }}>
                      <div>
                        <div style={{ fontSize: '11px', fontWeight: 800, color: '#4f46e5', textTransform: 'uppercase' }}>{certTitle}</div>
                        <h3 style={{ margin: '2px 0 0', fontSize: '20px', fontWeight: 800 }}>{p.school_name || activeSchoolName}</h3>
                        <div style={{ fontSize: '12px', color: '#475569' }}>UDISE+: {p.school_udise || activeSchool.udise} • {p.school_address || activeSchoolAddress}</div>
                      </div>
                      <img src={qrToSvgDataUrl(qrPayload)} alt="Verification QR" style={{ width: '92px', height: '92px', border: '1px solid #cbd5e1', borderRadius: '8px' }} />
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', marginTop: '10px', color: '#475569' }}>
                      <span>Serial No: <strong style={{ fontFamily: 'monospace', color: '#0f172a' }}>{previewCert.serial_no}</strong></span>
                      <span>Issued On: <strong>{previewCert.issued_date}</strong></span>
                    </div>
                    <p style={{ fontSize: '14.5px', lineHeight: 1.75, marginTop: '16px', color: '#0f172a' }}>
                      This is to certify that <strong>{previewCert.student_name}</strong> (Roll #{previewCert.roll_no}), son/daughter of{' '}
                      <strong>{[p.father_name, p.mother_name].filter(Boolean).join(' & ') || p.guardian_name || 'Parent/Guardian'}</strong>, is/was a bonafide student of{' '}
                      <strong>Class {previewCert.grade}</strong> at <strong>{p.school_name || activeSchoolName}</strong>
                      {p.admission_date ? ` (Admitted on ${p.admission_date})` : ''}
                      {p.dob ? ` with Date of Birth (DDMMYYYY) ${p.dob}` : ''}.
                      {p.address ? ` Residential Address: ${p.address}.` : ''}
                      {previewCert.cert_type === 'FEE_CLEARANCE' ? ` Current Fee Status: ${p.fee_status || 'CLEARED'}.` : ''}
                      {p.purpose ? ` Purpose: ${p.purpose}.` : ''}
                      {p.leaving_reason ? ` Reason for leaving: ${p.leaving_reason}.` : ''}
                      {` Conduct & Character: ${p.conduct || 'Good'}.`}
                    </p>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '38px', paddingTop: '12px', borderTop: '1px dashed #cbd5e1', fontSize: '12px', fontWeight: 700, color: '#334155' }}>
                      <span>Scan QR to verify Serial #{previewCert.serial_no}</span>
                      <span>Headmaster / Principal Signature &amp; Seal</span>
                    </div>
                  </div>
                );
              })()}

              {/* Issued Registry */}
              <div className="sl-card no-print" style={{ padding: 0, overflowX: 'auto' }}>
                <div style={{ padding: '11px 14px', background: '#f8fafc', borderBottom: '1px solid #e2e8f0', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                  {L.certIssuedRegistry} ({num(scopedCertificates.length)})
                </div>
                {scopedCertificates.length === 0 ? (
                  <p style={{ padding: '24px', textAlign: 'center', color: '#64748b', fontSize: '13px' }}>No certificates issued yet.</p>
                ) : scopedCertificates.map((c) => (
                  <div key={c.id} style={{ padding: '11px 14px', borderBottom: '1px solid #f1f5f9', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                    <div>
                      <strong style={{ fontSize: '13.5px' }}>{c.student_name}</strong>{' '}
                      <span style={{ padding: '2px 8px', borderRadius: '999px', background: '#fef9c3', color: '#854d0e', fontSize: '11px', fontWeight: 800 }}>{c.cert_type}</span>
                      <div style={{ fontSize: '11.5px', color: '#64748b', fontFamily: 'monospace' }}>{c.serial_no} • {c.issued_date}</div>
                    </div>
                    <div style={{ display: 'flex', gap: '6px' }}>
                      <button type="button" onClick={() => setPreviewCert(c)} className="sl-btn" style={{ padding: '5px 10px', fontSize: '12px' }}>{L.certPrintBtn}</button>
                      {canEdit('certs') && <button type="button" onClick={() => handleDeleteCertificate(c.id)} className="sl-btn-danger">{L.delete}</button>}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ================= 10. 1-TAP PTM SLOT SCHEDULER VIA WHATSAPP ================= */}
          {activeTab === 'ptm' && canView('ptm') && (
            <div>
              {renderSubSectionBar()}
              <h2 style={{ margin: '0 0 4px', fontSize: '23px', fontWeight: 800 }}>{L.ptmHeading(displayGrade)}</h2>
              <p style={{ margin: '0 0 16px', fontSize: '13px', color: '#64748b' }}>{L.ptmSub}</p>

              {canEdit('ptm') && (
              <form onSubmit={handleGeneratePtmSlots} className="sl-card" style={{ marginBottom: '16px', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(145px, 1fr))', gap: '10px', alignItems: 'end' }}>
                <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                  {L.ptmDateLabel}
                  <input className="sl-input" type="date" required value={ptmDate} onChange={(e) => setPtmDate(e.target.value)} />
                </label>
                <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                  {L.ptmStartLabel}
                  <input className="sl-input" type="time" required value={ptmStart} onChange={(e) => setPtmStart(e.target.value)} />
                </label>
                <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                  {L.ptmDurationLabel}
                  <input className="sl-input" type="number" min="5" max="60" value={ptmDuration} onChange={(e) => setPtmDuration(e.target.value)} />
                </label>
                <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                  {L.ptmRoomLabel}
                  <input className="sl-input" placeholder={`Room ${activeGrade}`} value={ptmRoom} onChange={(e) => setPtmRoom(e.target.value)} />
                </label>
                <button type="submit" className="sl-btn-primary" style={{ background: '#7c3aed' }}>{L.ptmGenerateBtn}</button>
              </form>
              )}

              <div className="sl-card" style={{ padding: 0, overflowX: 'auto' }}>
                {scopedPtmSlots.length === 0 ? (
                  <p style={{ padding: '28px', textAlign: 'center', color: '#64748b', fontSize: '13.5px' }}>{L.ptmNoSlots}</p>
                ) : (
                  <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '13.5px' }}>
                    <thead>
                      <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#475569', fontSize: '12px' }}>
                        <th style={{ padding: '11px 14px' }}>{L.colRoll}</th>
                        <th style={{ padding: '11px 14px' }}>{L.colStudent}</th>
                        <th style={{ padding: '11px 14px' }}>Date &amp; Slot</th>
                        <th style={{ padding: '11px 14px' }}>Status</th>
                        <th style={{ padding: '11px 14px' }}>WhatsApp Invite</th>
                      </tr>
                    </thead>
                    <tbody>
                      {scopedPtmSlots.map((slot) => {
                        const stuObj = students.find((x) => x.id === slot.student_id);
                        const ptmMsg = `Namaskara! PTM Slot from ${activeSchoolShort}: Your 1-on-1 Parent-Teacher Meeting for ${slot.full_name} (Class ${displayGrade}) is scheduled on ${slot.ptm_date} from ${slot.start_time} to ${slot.end_time} in ${slot.room || 'Class ' + displayGrade}. Please arrive 5 minutes early. - Class Teacher`;
                        return (
                          <tr key={slot.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                            <td style={{ padding: '10px 14px', fontWeight: 700 }}>{num(slot.roll_no)}</td>
                            <td style={{ padding: '10px 14px', fontWeight: 700 }}>{slot.full_name}</td>
                            <td style={{ padding: '10px 14px' }}>
                              <strong>{num(slot.start_time)} – {num(slot.end_time)}</strong>
                              <div style={{ fontSize: '11.5px', color: '#64748b' }}>{num(slot.ptm_date)} • {slot.room}</div>
                            </td>
                            <td style={{ padding: '10px 14px' }}>
                              <select className="sl-input" disabled={!canEdit('ptm')} style={{ padding: '4px 8px', fontSize: '12px', fontWeight: 700 }} value={slot.status} onChange={(e) => handleUpdatePtmSlotStatus(slot.id, e.target.value)}>
                                <option value="SCHEDULED">Scheduled</option>
                                <option value="SENT">Invite Sent</option>
                                <option value="CONFIRMED">Confirmed</option>
                                <option value="COMPLETED">Completed</option>
                              </select>
                            </td>
                            <td style={{ padding: '10px 14px' }}>
                              {stuObj && canFeature('whatsapp_alerts') ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    openCustomWhatsAppForStudent(stuObj, ptmMsg);
                                    if (slot.status === 'SCHEDULED') handleUpdatePtmSlotStatus(slot.id, 'SENT');
                                  }}
                                  style={{ padding: '6px 11px', borderRadius: '8px', border: 'none', background: '#25d366', color: '#fff', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}
                                >
                                  {L.ptmSendInviteBtn}
                                </button>
                              ) : <span style={{ fontSize: '11.5px', color: '#94a3b8' }}>—</span>}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          )}
          {/* ================= 11. ADMIN & MANAGEMENT ONLY: TEACHER ATTENDANCE & CONFIDENTIAL REVIEWS ================= */}
          {activeTab === 'teachers' && canManageStaffDetails && (() => {
            const tPresent = teachers.filter((t) => t.date_status === 'PRESENT').length;
            const tHalf = teachers.filter((t) => t.date_status === 'HALF-DAY').length;
            const tAbsent = teachers.filter((t) => t.date_status === 'ABSENT').length;
            const tLeave = teachers.filter((t) => t.date_status === 'LEAVE').length;
            const filteredReviews = teacherReviews.filter((r) => {
              if (reviewFilterTeacherId && String(r.teacher_id) !== String(reviewFilterTeacherId)) return false;
              if (reviewFilterTestId && String(r.test_id) !== String(reviewFilterTestId)) return false;
              return true;
            });
            return (
              <div>
                <div className="sl-subbar no-print">
                  <button type="button" onClick={() => setActiveTab('home')} className="sl-btn" style={{ borderRadius: '999px', fontSize: '12.5px' }}>
                    {L.backToHub}
                  </button>
                  <div style={{ display: 'inline-flex', background: '#fff', padding: '4px', borderRadius: '11px', border: '1px solid #e2e8f0' }}>
                    <button
                      type="button"
                      onClick={() => setTeacherSubTab('attendance')}
                      style={{ padding: '7px 14px', borderRadius: '8px', border: 'none', fontSize: '12.5px', fontWeight: 700, cursor: 'pointer', background: teacherSubTab === 'attendance' ? '#4f46e5' : 'transparent', color: teacherSubTab === 'attendance' ? '#fff' : '#475569' }}
                    >
                      {L.subTabTeacherAtt}
                    </button>
                    <button
                      type="button"
                      onClick={() => setTeacherSubTab('reviews')}
                      style={{ padding: '7px 14px', borderRadius: '8px', border: 'none', fontSize: '12.5px', fontWeight: 700, cursor: 'pointer', background: teacherSubTab === 'reviews' ? '#be185d' : 'transparent', color: teacherSubTab === 'reviews' ? '#fff' : '#475569' }}
                    >
                      {L.subTabTeacherRev} ({num(teacherReviews.length)})
                    </button>
                  </div>
                </div>

                <div style={{ marginBottom: '16px' }}>
                  <h2 style={{ margin: 0, fontSize: '23px', fontWeight: 800 }}>{L.teachersHeading}</h2>
                  <p style={{ margin: '4px 0 0', fontSize: '13px', color: '#64748b' }}>{L.teachersSub}</p>
                </div>

                {teacherSubTab === 'attendance' ? (
                  <div>
                    <div style={{ display: 'inline-flex', background: '#fff', padding: '4px', borderRadius: '10px', border: '1px solid #e2e8f0', marginBottom: '14px' }}>
                      <button type="button" onClick={() => setTeacherAttViewMode('daily')} style={{ padding: '6px 12px', borderRadius: '7px', border: 'none', fontSize: '12px', fontWeight: 700, cursor: 'pointer', background: teacherAttViewMode === 'daily' ? '#4f46e5' : 'transparent', color: teacherAttViewMode === 'daily' ? '#fff' : '#475569' }}>📋 Daily Register</button>
                      <button type="button" onClick={() => setTeacherAttViewMode('report')} style={{ padding: '6px 12px', borderRadius: '7px', border: 'none', fontSize: '12px', fontWeight: 700, cursor: 'pointer', background: teacherAttViewMode === 'report' ? '#0f766e' : 'transparent', color: teacherAttViewMode === 'report' ? '#fff' : '#475569' }}>📊 Monthly / Custom Range Report</button>
                    </div>

                    {teacherAttViewMode === 'report' ? (
                      <div style={{ display: 'grid', gap: '14px' }}>
                        <div className="sl-card" style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center', justifyContent: 'space-between' }}>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
                            <div style={{ display: 'inline-flex', background: '#f1f5f9', padding: '3px', borderRadius: '9px' }}>
                              <button type="button" onClick={() => setTAttRepMode('month')} style={{ padding: '6px 11px', borderRadius: '7px', border: 'none', fontSize: '12px', fontWeight: 700, cursor: 'pointer', background: tAttRepMode === 'month' ? '#4f46e5' : 'transparent', color: tAttRepMode === 'month' ? '#fff' : '#475569' }}>Monthly</button>
                              <button type="button" onClick={() => setTAttRepMode('range')} style={{ padding: '6px 11px', borderRadius: '7px', border: 'none', fontSize: '12px', fontWeight: 700, cursor: 'pointer', background: tAttRepMode === 'range' ? '#4f46e5' : 'transparent', color: tAttRepMode === 'range' ? '#fff' : '#475569' }}>Custom Range</button>
                            </div>
                            {tAttRepMode === 'month' ? (
                              <input type="month" className="sl-input" value={tAttRepMonth} onChange={(e) => setTAttRepMonth(e.target.value)} />
                            ) : (
                              <>
                                <input type="date" className="sl-input" value={tAttRepStart} onChange={(e) => setTAttRepStart(e.target.value)} />
                                <span style={{ fontSize: '12px', fontWeight: 700, color: '#64748b' }}>to</span>
                                <input type="date" className="sl-input" value={tAttRepEnd} onChange={(e) => setTAttRepEnd(e.target.value)} />
                              </>
                            )}
                            <button type="button" onClick={() => fetchTeacherAttendanceReport()} className="sl-btn-primary">Refresh</button>
                          </div>
                          {teacherAttReportData?.records?.length > 0 && (
                            <button
                              type="button"
                              onClick={() => downloadCsvFile(
                                `teacher_attendance_${teacherAttReportData.start_date}_to_${teacherAttReportData.end_date}.csv`,
                                ['Code', 'Teacher Name', 'Subject', 'Class & Section', 'Present', 'Half-Day', 'Absent', 'On Leave', 'Total Days', 'Attendance %'],
                                teacherAttReportData.records.map((r) => [r.emp_code, r.full_name, r.subject, r.primary_class_section, r.present_days, r.half_days, r.absent_days, r.leave_days, r.total_days, `${r.attendance_pct}%`])
                              )}
                              className="sl-btn-primary"
                              style={{ background: '#0f766e' }}
                            >
                              ⬇ Export CSV
                            </button>
                          )}
                        </div>
                        <div className="sl-card" style={{ padding: 0, overflowX: 'auto' }}>
                          {loadingTeacherAttReport ? (
                            <p style={{ padding: '20px' }}>Loading teacher attendance report…</p>
                          ) : !teacherAttReportData || teacherAttReportData.records.length === 0 ? (
                            <p style={{ padding: '24px', textAlign: 'center', color: '#64748b' }}>No teachers found.</p>
                          ) : (
                            <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '13.5px' }}>
                              <thead>
                                <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#475569', fontSize: '12px' }}>
                                  <th style={{ padding: '11px 14px' }}>Teacher</th>
                                  <th style={{ padding: '11px 14px' }}>Class &amp; Role</th>
                                  <th style={{ padding: '11px 14px', textAlign: 'center' }}>Present</th>
                                  <th style={{ padding: '11px 14px', textAlign: 'center' }}>Half-Day</th>
                                  <th style={{ padding: '11px 14px', textAlign: 'center' }}>Absent</th>
                                  <th style={{ padding: '11px 14px', textAlign: 'center' }}>Leave</th>
                                  <th style={{ padding: '11px 14px', textAlign: 'center' }}>Days</th>
                                  <th style={{ padding: '11px 14px', textAlign: 'right' }}>Rate</th>
                                </tr>
                              </thead>
                              <tbody>
                                {teacherAttReportData.records.map((r) => (
                                  <tr key={r.teacher_id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                                    <td style={{ padding: '10px 14px' }}>
                                      <strong>{r.emp_code ? `${r.emp_code} • ` : ''}{r.full_name}</strong>
                                      <div style={{ fontSize: '11.5px', color: '#64748b' }}>{r.subject || 'Faculty'}</div>
                                    </td>
                                    <td style={{ padding: '10px 14px', fontSize: '12px', color: '#475569' }}>
                                      {r.primary_class_section ? `Class ${r.primary_class_section}` : '—'}
                                    </td>
                                    <td style={{ padding: '10px 14px', textAlign: 'center', fontWeight: 700, color: '#16a34a' }}>{num(r.present_days)}</td>
                                    <td style={{ padding: '10px 14px', textAlign: 'center', fontWeight: 700, color: '#d97706' }}>{num(r.half_days)}</td>
                                    <td style={{ padding: '10px 14px', textAlign: 'center', fontWeight: 700, color: '#dc2626' }}>{num(r.absent_days)}</td>
                                    <td style={{ padding: '10px 14px', textAlign: 'center', fontWeight: 700, color: '#4f46e5' }}>{num(r.leave_days)}</td>
                                    <td style={{ padding: '10px 14px', textAlign: 'center', fontWeight: 600 }}>{num(r.total_days)}</td>
                                    <td style={{ padding: '10px 14px', textAlign: 'right', fontWeight: 800, color: '#0f766e' }}>{num(r.attendance_pct)}%</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          )}
                        </div>
                      </div>
                    ) : (
                      <>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '14px' }}>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(95px, 1fr))', gap: '8px', flex: 1 }}>
                        <div className="sl-card" style={{ padding: '10px 12px', background: '#ecfdf5', borderColor: '#a7f3d0' }}>
                          <div style={{ fontSize: '11px', fontWeight: 700, color: '#065f46' }}>{L.statusPresent}</div>
                          <div style={{ fontSize: '22px', fontWeight: 800, color: '#047857' }}>{num(tPresent)}</div>
                        </div>
                        <div className="sl-card" style={{ padding: '10px 12px', background: '#fffbeb', borderColor: '#fde68a' }}>
                          <div style={{ fontSize: '11px', fontWeight: 700, color: '#92400e' }}>{L.statusHalf}</div>
                          <div style={{ fontSize: '22px', fontWeight: 800, color: '#d97706' }}>{num(tHalf)}</div>
                        </div>
                        <div className="sl-card" style={{ padding: '10px 12px', background: '#fef2f2', borderColor: '#fecaca' }}>
                          <div style={{ fontSize: '11px', fontWeight: 700, color: '#991b1b' }}>{L.statusAbsent}</div>
                          <div style={{ fontSize: '22px', fontWeight: 800, color: '#dc2626' }}>{num(tAbsent)}</div>
                        </div>
                        <div className="sl-card" style={{ padding: '10px 12px', background: '#eef2ff', borderColor: '#c7d2fe' }}>
                          <div style={{ fontSize: '11px', fontWeight: 700, color: '#3730a3' }}>{L.statusLeave}</div>
                          <div style={{ fontSize: '22px', fontWeight: 800, color: '#4338ca' }}>{num(tLeave)}</div>
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                        <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: 700, color: '#475569', background: '#fff', padding: '7px 11px', borderRadius: '9px', border: '1px solid #e2e8f0' }}>
                          <span>{L.attDateLabel}</span>
                          <input type="date" value={teacherAttDate} onChange={(e) => setTeacherAttDate(e.target.value)} style={{ border: 'none', fontWeight: 700, fontSize: '12.5px', background: 'transparent' }} />
                        </label>
                        <button type="button" onClick={handleMarkAllTeachersPresent} className="sl-btn-primary" style={{ background: '#16a34a' }}>
                          {L.markAllPresent}
                        </button>
                      </div>
                    </div>

                    <form onSubmit={handleAddTeacher} className="sl-card" style={{ marginBottom: '16px', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '8px', alignItems: 'center' }}>
                      <input className="sl-input" placeholder={L.teacherEmpPlaceholder} value={newTeacherEmp} onChange={(e) => setNewTeacherEmp(e.target.value)} />
                      <input className="sl-input" required placeholder={L.teacherNamePlaceholder} value={newTeacherName} onChange={(e) => setNewTeacherName(e.target.value)} />
                      <input className="sl-input" placeholder={L.teacherSubPlaceholder} value={newTeacherSub} onChange={(e) => setNewTeacherSub(e.target.value)} />
                      <input className="sl-input" placeholder={L.teacherClassesPlaceholder} value={newTeacherClasses} onChange={(e) => setNewTeacherClasses(e.target.value)} />
                      <input className="sl-input" placeholder={L.teacherPhonePlaceholder} value={newTeacherPhone} onChange={(e) => setNewTeacherPhone(e.target.value)} />
                      <button type="submit" className="sl-btn-primary">{L.addTeacherBtn}</button>
                    </form>

                    <div className="sl-card" style={{ padding: 0, overflowX: 'auto' }}>
                      <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '13.5px' }}>
                        <thead>
                          <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#475569', fontSize: '12px' }}>
                            <th style={{ padding: '12px 14px' }}>{L.colTeacher}</th>
                            <th style={{ padding: '12px 14px' }}>{L.colAttendance} ({num(teacherAttDate)})</th>
                            <th style={{ padding: '12px 14px' }}>{L.colNote}</th>
                            <th style={{ padding: '12px 14px' }}>{L.colActions}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {teachers.map((t) => {
                            const curr = t.date_status || 'PRESENT';
                            return (
                              <tr key={t.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                                <td style={{ padding: '11px 14px' }}>
                                  <div style={{ fontWeight: 800 }}>
                                    <span style={{ color: '#4f46e5', fontFamily: 'monospace', marginRight: '6px' }}>{t.emp_code}</span>
                                    {t.full_name}
                                  </div>
                                  <div style={{ fontSize: '11.5px', color: '#64748b', marginTop: '2px' }}>
                                    {t.subject || 'Faculty'}{t.assigned_classes ? ` • Classes: ${t.assigned_classes}` : ''}{t.phone ? ` • 📞 ${num(t.phone)}` : ''}
                                  </div>
                                </td>
                                <td style={{ padding: '11px 14px' }}>
                                  <div style={{ display: 'flex', gap: '5px', flexWrap: 'wrap' }}>
                                    {[
                                      { k: 'PRESENT', lbl: L.statusPresent, bg: '#16a34a' },
                                      { k: 'HALF-DAY', lbl: L.statusHalf, bg: '#d97706' },
                                      { k: 'ABSENT', lbl: L.statusAbsent, bg: '#dc2626' },
                                      { k: 'LEAVE', lbl: L.statusLeave, bg: '#4f46e5' },
                                    ].map((opt) => (
                                      <button
                                        key={opt.k}
                                        type="button"
                                        onClick={() => handleMarkTeacherAttendance(t.id, opt.k)}
                                        style={{
                                          padding: '5px 9px', borderRadius: '7px', border: 'none', fontSize: '11.5px', fontWeight: 700, cursor: 'pointer',
                                          background: curr === opt.k ? opt.bg : '#e2e8f0',
                                          color: curr === opt.k ? '#fff' : '#475569',
                                        }}
                                      >
                                        {opt.lbl}
                                      </button>
                                    ))}
                                  </div>
                                </td>
                                <td style={{ padding: '11px 14px' }}>
                                  <input
                                    className="sl-input"
                                    style={{ width: '100%', minWidth: '170px', padding: '5px 8px', fontSize: '12px' }}
                                    placeholder={L.teacherNotePlaceholder}
                                    value={teacherNotesDraft[t.id] ?? ''}
                                    onChange={(e) => setTeacherNotesDraft((prev) => ({ ...prev, [t.id]: e.target.value }))}
                                    onBlur={() => handleMarkTeacherAttendance(t.id, curr, teacherNotesDraft[t.id] ?? '')}
                                  />
                                </td>
                                <td style={{ padding: '11px 14px' }}>
                                  <button type="button" onClick={() => handleDeleteTeacher(t)} className="sl-btn-danger">{L.delete}</button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                      </>
                    )}
                  </div>
                ) : (
                  /* MANAGEMENT-ONLY CONFIDENTIAL TEACHER REVIEWS */
                  <div style={{ display: 'grid', gap: '14px' }}>
                    <div className="sl-card" style={{ background: '#fdf2f8', borderColor: '#fbcfe8', color: '#9d174d', fontSize: '13px', fontWeight: 700 }}>
                      {L.reviewsConfidentialBanner}
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '10px' }}>
                      {teacherReviewSummaries.map((ts) => (
                        <div key={ts.teacher_id} className="sl-card" style={{ padding: '12px 14px' }}>
                          <div style={{ fontWeight: 800, fontSize: '14px' }}>{ts.teacher_name}</div>
                          <div style={{ fontSize: '11.5px', color: '#64748b' }}>{ts.subject || 'Faculty'}</div>
                          <div style={{ marginTop: '8px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <span style={{ fontSize: '16px', fontWeight: 800, color: '#d97706' }}>
                              {ts.avg_rating != null ? `★ ${num(ts.avg_rating)} / 5` : '—'}
                            </span>
                            <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#475569', background: '#f1f5f9', padding: '2px 8px', borderRadius: '999px' }}>
                              {L.reviewCountLabel(num(ts.review_count))}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="sl-card" style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', padding: '12px 14px' }}>
                      <select className="sl-input" value={reviewFilterTeacherId} onChange={(e) => setReviewFilterTeacherId(e.target.value)}>
                        <option value="">{L.filterAllTeachers}</option>
                        {teachers.map((t) => <option key={t.id} value={t.id}>{t.full_name} ({t.subject})</option>)}
                      </select>
                      <select className="sl-input" value={reviewFilterTestId} onChange={(e) => setReviewFilterTestId(e.target.value)}>
                        <option value="">{L.filterAllExams}</option>
                        {tests.map((t) => <option key={t.id} value={t.id}>{formatTestName(t.name, lang)}</option>)}
                      </select>
                    </div>

                    {filteredReviews.length === 0 ? (
                      <div className="sl-card" style={{ textAlign: 'center', padding: '32px', color: '#64748b' }}>{L.noReviewsYet}</div>
                    ) : (
                      <div style={{ display: 'grid', gap: '10px' }}>
                        {filteredReviews.map((rev) => (
                          <div key={rev.id} className="sl-card" style={{ display: 'grid', gap: '6px' }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                <strong style={{ fontSize: '14.5px' }}>{rev.teacher_name}</strong>
                                <span style={{ padding: '2px 8px', borderRadius: '999px', background: '#eef2ff', color: '#3730a3', fontSize: '11px', fontWeight: 700 }}>
                                  {formatTestName(rev.test_name, lang)} • {L.classWord} {formatClassLabel(rev.grade, lang)}
                                </span>
                                <span style={{ color: '#f59e0b', fontSize: '14px', letterSpacing: '1px' }}>
                                  {'★'.repeat(rev.rating)}{'☆'.repeat(Math.max(0, 5 - rev.rating))}
                                </span>
                              </div>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                <span style={{ fontSize: '11.5px', color: '#64748b' }}>
                                  {rev.is_anonymous ? L.anonymousStudent : rev.display_student} • {num(rev.created_at)}
                                </span>
                                <button type="button" onClick={() => handleDeleteTeacherReview(rev.id)} className="sl-btn-danger">{L.delete}</button>
                              </div>
                            </div>
                            {rev.feedback && <p style={{ margin: 0, fontSize: '13.5px', color: '#334155', lineHeight: 1.5 }}>{rev.feedback}</p>}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })()}

          {/* ================= 12. STUDENT VIEW ONLY: POST-EXAM TEACHER FEEDBACK ================= */}
          {activeTab === 'exam_feedback' && roleView === 'student' && (
            <div>
              {renderSubSectionBar()}
              <div style={{ marginBottom: '16px' }}>
                <h2 style={{ margin: 0, fontSize: '23px', fontWeight: 800 }}>⭐ {L.studentFeedbackTitle}</h2>
                <p style={{ margin: '4px 0 0', fontSize: '13px', color: '#64748b' }}>{L.studentFeedbackSub}</p>
              </div>

              <form onSubmit={(e) => handleSubmitStudentFeedback(e, null)} className="sl-card" style={{ maxWidth: '640px', display: 'grid', gap: '14px' }}>
                <div style={{ padding: '10px 12px', borderRadius: '10px', background: '#ecfdf5', border: '1px solid #a7f3d0', color: '#065f46', fontSize: '12.5px', fontWeight: 700 }}>
                  🔒 {L.studentFeedbackSub}
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '10px' }}>
                  <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                    {L.studentSelectLabel}
                    {isStudentView && ownStudent ? (
                      <div className="sl-input" style={{ background: '#f8fafc', fontWeight: 700 }}>
                        {L.rollHash(num(ownStudent.roll_no))} — {ownStudent.full_name}
                      </div>
                    ) : (
                      <select className="sl-input" value={selectedReportStuId || ''} onChange={(e) => setSelectedReportStuId(Number(e.target.value))}>
                        {scopedStudents.map((st) => <option key={st.id} value={st.id}>{L.rollHash(num(st.roll_no))} — {st.full_name}</option>)}
                      </select>
                    )}
                  </label>
                  <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                    {L.selectExamLabel}
                    <select className="sl-input" value={fbTestId} onChange={(e) => setFbTestId(e.target.value)}>
                      {tests.map((t) => <option key={t.id} value={t.id}>{formatTestName(t.name, lang)}</option>)}
                    </select>
                  </label>
                </div>

                {/* Teacher column removed from Student View Exam Feedback */}

                <div>
                  <div style={{ fontSize: '12px', fontWeight: 700, color: '#475569', marginBottom: '6px' }}>{L.ratingLabel}</div>
                  <div style={{ display: 'inline-flex', gap: '6px', background: '#fffbeb', padding: '6px 12px', borderRadius: '10px', border: '1px solid #fde68a' }}>
                    {[1, 2, 3, 4, 5].map((star) => (
                      <button
                        key={star}
                        type="button"
                        onClick={() => setFbRating(star)}
                        style={{ border: 'none', background: 'transparent', fontSize: '26px', cursor: 'pointer', color: star <= fbRating ? '#f59e0b' : '#cbd5e1', padding: '0 3px' }}
                      >
                        ★
                      </button>
                    ))}
                  </div>
                </div>

                <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                  {L.feedbackInputLabel}
                  <textarea rows={3} className="sl-input" placeholder={L.feedbackPlaceholder} value={fbText} onChange={(e) => setFbText(e.target.value)} />
                </label>

                <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12.5px', fontWeight: 600, color: '#334155', cursor: 'pointer' }}>
                  <input type="checkbox" checked={fbAnon} onChange={(e) => setFbAnon(e.target.checked)} />
                  <span>{L.submitAnonLabel}</span>
                </label>

                {fbErrorMsg && <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#dc2626' }}>{fbErrorMsg}</div>}
                {fbSuccessMsg && <div style={{ fontSize: '13px', fontWeight: 700, color: '#15803d', background: '#dcfce7', padding: '9px 12px', borderRadius: '9px' }}>✓ {fbSuccessMsg}</div>}

                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <button type="submit" disabled={fbSubmitting} className="sl-btn-primary" style={{ background: '#d97706' }}>
                    {fbSubmitting ? L.saving : L.submitFeedbackBtn}
                  </button>
                </div>
              </form>
            </div>
          )}
          {/* ================= 13. ACADEMIC CALENDAR & AUTO-SYNCED WHATSAPP GROUP ================= */}
          {activeTab === 'calendar' && canView('calendar') && (() => {
            const [yStr, mStr] = calMonth.split('-');
            const yr = parseInt(yStr, 10) || new Date().getFullYear();
            const mo = (parseInt(mStr, 10) || (new Date().getMonth() + 1)) - 1;
            const firstDow = new Date(yr, mo, 1).getDay();
            const daysInMonth = new Date(yr, mo + 1, 0).getDate();
            const monthLabel = new Date(yr, mo, 1).toLocaleDateString(lang === 'hi' ? 'hi-IN' : lang === 'kn' ? 'kn-IN' : 'en-IN', { month: 'long', year: 'numeric' });
            const shiftMonth = (delta) => {
              const d = new Date(yr, mo + delta, 1);
              setCalMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
              setCalSelectedDate('');
            };
            const typeStyle = {
              EXAM: { bg: '#fee2e2', color: '#991b1b', emoji: '📝', lbl: L.calTypeExam },
              EVENT: { bg: '#dbeafe', color: '#1e40af', emoji: '🎉', lbl: L.calTypeEvent },
              HOLIDAY: { bg: '#dcfce7', color: '#166534', emoji: '🏖️', lbl: L.calTypeHoliday },
              PTM: { bg: '#f3e8ff', color: '#6b21a8', emoji: '🗓️', lbl: L.calTypePtm },
              ASSIGNMENT: { bg: '#fef3c7', color: '#92400e', emoji: '📓', lbl: L.calTypeAssignment },
              SPORTS: { bg: '#ffedd5', color: '#9a3412', emoji: '🏆', lbl: L.calTypeSports },
              OTHER: { bg: '#f1f5f9', color: '#334155', emoji: '📌', lbl: L.calTypeOther },
            };
            const eventsByDate = {};
            calendarEvents.forEach((ev) => {
              if (calFilterType && ev.event_type !== calFilterType) return;
              eventsByDate[ev.event_date] = eventsByDate[ev.event_date] || [];
              eventsByDate[ev.event_date].push(ev);
            });
            const visibleEvents = calendarEvents.filter((ev) => {
              if (calFilterType && ev.event_type !== calFilterType) return false;
              if (calSelectedDate && ev.event_date !== calSelectedDate) return false;
              return true;
            });
            const dayCells = [];
            for (let i = 0; i < firstDow; i++) dayCells.push(null);
            for (let d = 1; d <= daysInMonth; d++) dayCells.push(d);
            const todayIso = new Date().toISOString().slice(0, 10);

            return (
              <div>
                {renderSubSectionBar()}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '16px' }}>
                  <div>
                    <h2 style={{ margin: 0, fontSize: '23px', fontWeight: 800 }}>📅 {L.calHeading(displayGrade)}</h2>
                    <p style={{ margin: '4px 0 0', fontSize: '13px', color: '#64748b' }}>
                      {isMgmt ? L.calSubMgmt : L.calSubReadOnly}
                    </p>
                  </div>
                </div>

                {/* Auto-Synced Class WhatsApp Group Panel (Management View Only) */}
                {isMgmt && waGroup && (
                  <div className="sl-card" style={{ marginBottom: '16px', background: '#f0fdf4', borderColor: '#86efac' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '10px' }}>
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                          <strong style={{ fontSize: '15px', color: '#14532d' }}>💬 {waGroup.group_name || L.waGroupCardTitle}</strong>
                          {!isStudentView && (
                            <span style={{ padding: '2px 9px', borderRadius: '999px', background: '#dcfce7', color: '#166534', fontSize: '11.5px', fontWeight: 800 }}>
                              {L.waGroupStats(num(waGroup.teacher_count || 0), num(waGroup.student_count || 0), num(waGroup.wa_reachable_count || 0))}
                            </span>
                          )}
                        </div>
                        <div style={{ fontSize: '12px', color: '#166534', marginTop: '2px' }}>{L.waGroupCardSub}</div>
                      </div>
                      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                        {waGroup.invite_link && (
                          <a
                            href={waGroup.invite_link}
                            target="_blank"
                            rel="noreferrer"
                            className="sl-btn-primary"
                            style={{ background: '#16a34a', textDecoration: 'none', fontSize: '12px', padding: '7px 11px' }}
                          >
                            {L.waGroupJoinBtn}
                          </a>
                        )}
                        {isMgmt && (
                          <>
                            <button type="button" onClick={handleSyncWaGroup} className="sl-btn" style={{ padding: '6px 10px', fontSize: '12px' }}>
                              {L.waGroupSyncBtn}
                            </button>
                            <a
                              href={`${API_BASE}/whatsapp-groups/${waGroup.id}/contacts.vcf`}
                              className="sl-btn"
                              style={{ padding: '6px 10px', fontSize: '12px', textDecoration: 'none', color: '#0f766e', borderColor: '#99f6e4', background: '#fff' }}
                            >
                              {L.waGroupVcfBtn}
                            </a>
                          </>
                        )}
                        <button type="button" onClick={() => setShowWaMembers((v) => !v)} className="sl-btn" style={{ padding: '6px 10px', fontSize: '12px' }}>
                          {showWaMembers ? L.waGroupHideMembers : L.waGroupShowMembers} ({num((waGroup.members || []).length)})
                        </button>
                      </div>
                    </div>

                    {isMgmt && (
                      <form onSubmit={handleSaveWaGroup} style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '8px', marginTop: '12px', alignItems: 'center' }}>
                        <input className="sl-input" placeholder={L.waGroupNamePlaceholder} value={waGroupNameDraft} onChange={(e) => setWaGroupNameDraft(e.target.value)} />
                        <input className="sl-input" placeholder={L.waGroupLinkPlaceholder} value={waGroupLinkDraft} onChange={(e) => setWaGroupLinkDraft(e.target.value)} />
                        <input className="sl-input" placeholder={L.waGroupWebhookPlaceholder} value={waGroupWebhookDraft} onChange={(e) => setWaGroupWebhookDraft(e.target.value)} />
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                          <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: 700, color: '#166534', cursor: 'pointer' }}>
                            <input type="checkbox" checked={waGroupAutoRemind} onChange={(e) => setWaGroupAutoRemind(e.target.checked)} />
                            <span>Auto-Remind</span>
                          </label>
                          <button type="submit" className="sl-btn-primary" style={{ background: '#15803d', fontSize: '12px' }}>{L.waGroupSaveBtn}</button>
                        </div>
                      </form>
                    )}

                    {showWaMembers && (
                      <div style={{ marginTop: '12px', maxHeight: '210px', overflowY: 'auto', background: '#fff', borderRadius: '10px', border: '1px solid #bbf7d0', padding: '8px' }}>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: '6px' }}>
                          {(waGroup.members || []).filter((m) => !isStudentView || m.member_type === 'TEACHER' || (ownStudent && (Number(m.entity_id) === Number(ownStudent.id) || m.name === ownStudent.full_name))).map((m, idx) => (
                            <div key={idx} style={{ padding: '6px 9px', borderRadius: '8px', background: m.member_type === 'TEACHER' ? '#eef2ff' : '#f8fafc', border: '1px solid #e2e8f0', fontSize: '12px' }}>
                              <div style={{ fontWeight: 700, color: '#0f172a' }}>
                                {m.member_type === 'TEACHER' ? '👩‍🏫 ' : '🎓 '}{m.name}
                              </div>
                              <div style={{ fontSize: '11px', color: '#64748b' }}>
                                {m.subtitle}{m.phone ? ` • 📞 ${num(m.phone)}` : ''}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Management-Only Due Reminders Alert Banner */}
                {isMgmt && dueCalendarReminders.length > 0 && (
                  <div className="sl-card" style={{ marginBottom: '16px', background: '#fffbeb', borderColor: '#fde68a', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
                    <strong style={{ fontSize: '13.5px', color: '#92400e' }}>{L.calDueBannerTitle(num(dueCalendarReminders.length))}</strong>
                    <button type="button" onClick={handleRunAllDueReminders} className="sl-btn-primary" style={{ background: '#d97706', fontSize: '12.5px' }}>
                      {L.calRunAllDueBtn}
                    </button>
                  </div>
                )}

                {/* Management-Only Add/Edit Calendar Event Form */}
                {isMgmt && (
                  <form onSubmit={handleSaveCalendarEvent} className="sl-card" style={{ marginBottom: '16px', display: 'grid', gap: '10px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <strong style={{ fontSize: '14px', color: '#312e81' }}>{editingCalId ? L.calEditEventTitle : L.calAddEventTitle}</strong>
                      {editingCalId && (
                        <button type="button" onClick={() => { setEditingCalId(null); setCalFormTitle(''); setCalFormDesc(''); setCalFormVenue(''); }} className="sl-btn" style={{ padding: '4px 9px', fontSize: '11.5px' }}>
                          {L.cancel}
                        </button>
                      )}
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '8px' }}>
                      <select className="sl-input" value={calFormType} onChange={(e) => setCalFormType(e.target.value)}>
                        <option value="EXAM">📝 {L.calTypeExam}</option>
                        <option value="EVENT">🎉 {L.calTypeEvent}</option>
                        <option value="HOLIDAY">🏖️ {L.calTypeHoliday}</option>
                        <option value="PTM">🗓️ {L.calTypePtm}</option>
                        <option value="ASSIGNMENT">📓 {L.calTypeAssignment}</option>
                        <option value="SPORTS">🏆 {L.calTypeSports}</option>
                        <option value="OTHER">📌 {L.calTypeOther}</option>
                      </select>
                      <select className="sl-input" value={calFormScope} onChange={(e) => setCalFormScope(e.target.value)}>
                        <option value="CLASS">{L.calScopeClass(displayGrade)}</option>
                        <option value="ALL">{L.calScopeAll}</option>
                      </select>
                      <input className="sl-input" type="date" required value={calFormDate} onChange={(e) => setCalFormDate(e.target.value)} />
                      <input className="sl-input" type="time" value={calFormStart} onChange={(e) => setCalFormStart(e.target.value)} />
                      <input className="sl-input" type="time" value={calFormEnd} onChange={(e) => setCalFormEnd(e.target.value)} />
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 130px', gap: '8px' }}>
                      <input className="sl-input" required placeholder={L.calTitlePlaceholder} value={calFormTitle} onChange={(e) => setCalFormTitle(e.target.value)} />
                      <input className="sl-input" placeholder={L.calVenuePlaceholder} value={calFormVenue} onChange={(e) => setCalFormVenue(e.target.value)} />
                      <label style={{ display: 'grid', gap: '2px', fontSize: '11px', fontWeight: 700, color: '#64748b' }}>
                        {L.calRemindDaysLabel}
                        <input className="sl-input" type="number" min="0" max="30" style={{ padding: '6px 8px' }} value={calFormRemindDays} onChange={(e) => setCalFormRemindDays(e.target.value)} />
                      </label>
                    </div>
                    <textarea className="sl-input" rows={2} placeholder={L.calDescPlaceholder} value={calFormDesc} onChange={(e) => setCalFormDesc(e.target.value)} />
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                      {!editingCalId ? (
                        <label style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', fontSize: '12.5px', fontWeight: 700, color: '#15803d', cursor: 'pointer' }}>
                          <input type="checkbox" checked={calFormSendNow} onChange={(e) => setCalFormSendNow(e.target.checked)} />
                          <span>📲 {L.calSendNowCheck}</span>
                        </label>
                      ) : <span />}
                      <button type="submit" disabled={savingCalEvent} className="sl-btn-primary">
                        {savingCalEvent ? L.saving : (editingCalId ? L.calUpdateEventBtn : L.calSaveEventBtn)}
                      </button>
                    </div>
                  </form>
                )}

                {/* Two-Column Calendar Grid + Upcoming Events Agenda */}
                <div style={{ display: 'grid', gridTemplateColumns: 'minmax(300px, 1.15fr) minmax(300px, 1fr)', gap: '16px', alignItems: 'start' }}>
                  {/* Monthly Grid */}
                  <div className="sl-card">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', gap: '8px' }}>
                      <button type="button" onClick={() => shiftMonth(-1)} className="sl-btn" style={{ padding: '5px 10px' }}>←</button>
                      <strong style={{ fontSize: '15px' }}>{num(monthLabel)}</strong>
                      <button type="button" onClick={() => shiftMonth(1)} className="sl-btn" style={{ padding: '5px 10px' }}>→</button>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: '4px', textAlign: 'center', fontSize: '11px', fontWeight: 800, color: '#64748b', marginBottom: '6px' }}>
                      {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => <div key={d}>{d}</div>)}
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: '4px' }}>
                      {dayCells.map((day, idx) => {
                        if (!day) return <div key={`e-${idx}`} style={{ minHeight: '58px' }} />;
                        const iso = `${yr}-${String(mo + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
                        const dayEvs = eventsByDate[iso] || [];
                        const isSelected = calSelectedDate === iso;
                        const isToday = iso === todayIso;
                        return (
                          <button
                            key={iso}
                            type="button"
                            onClick={() => {
                              setCalSelectedDate(isSelected ? '' : iso);
                              if (isMgmt) setCalFormDate(iso);
                            }}
                            style={{
                              minHeight: '58px', padding: '5px 4px', borderRadius: '9px', textAlign: 'left', cursor: 'pointer',
                              border: isSelected ? '2px solid #4f46e5' : isToday ? '2px solid #10b981' : '1px solid #e2e8f0',
                              background: isSelected ? '#eef2ff' : dayEvs.length ? '#f8fafc' : '#fff',
                              display: 'flex', flexDirection: 'column', gap: '3px',
                            }}
                          >
                            <span style={{ fontSize: '11.5px', fontWeight: 800, color: isToday ? '#047857' : '#0f172a' }}>{num(day)}</span>
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '2px' }}>
                              {dayEvs.slice(0, 3).map((ev) => {
                                const st = typeStyle[ev.event_type] || typeStyle.OTHER;
                                return (
                                  <span key={ev.id} title={ev.title} style={{ fontSize: '10px', padding: '1px 4px', borderRadius: '4px', background: st.bg, color: st.color, fontWeight: 800, maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                    {st.emoji}
                                  </span>
                                );
                              })}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Upcoming Events & Exams List */}
                  <div style={{ display: 'grid', gap: '10px' }}>
                    <div className="sl-card" style={{ padding: '10px 12px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                      <select className="sl-input" style={{ padding: '5px 8px', fontSize: '12px' }} value={calFilterType} onChange={(e) => setCalFilterType(e.target.value)}>
                        <option value="">All Categories</option>
                        <option value="EXAM">📝 {L.calTypeExam}</option>
                        <option value="EVENT">🎉 {L.calTypeEvent}</option>
                        <option value="HOLIDAY">🏖️ {L.calTypeHoliday}</option>
                        <option value="PTM">🗓️ {L.calTypePtm}</option>
                        <option value="SPORTS">🏆 {L.calTypeSports}</option>
                      </select>
                      {calSelectedDate && (
                        <button type="button" onClick={() => setCalSelectedDate('')} className="sl-btn" style={{ padding: '4px 9px', fontSize: '11.5px' }}>
                          {num(calSelectedDate)} ✕
                        </button>
                      )}
                    </div>

                    {visibleEvents.length === 0 ? (
                      <div className="sl-card" style={{ textAlign: 'center', padding: '28px', color: '#64748b', fontSize: '13px' }}>{L.calNoEvents}</div>
                    ) : visibleEvents.map((ev) => {
                      const st = typeStyle[ev.event_type] || typeStyle.OTHER;
                      return (
                        <div key={ev.id} className="sl-card" style={{ display: 'grid', gap: '6px' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px', flexWrap: 'wrap' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                              <span style={{ padding: '2px 8px', borderRadius: '999px', background: st.bg, color: st.color, fontSize: '11px', fontWeight: 800 }}>
                                {st.emoji} {st.lbl}
                              </span>
                              <span style={{ padding: '2px 7px', borderRadius: '999px', background: '#f1f5f9', color: '#475569', fontSize: '11px', fontWeight: 700 }}>
                                {String(ev.grade || 'ALL').toUpperCase() === 'ALL' ? L.feeScopeAll : L.feeScopeClass(formatClassLabel(ev.grade, lang))}
                              </span>
                              {ev.reminder_sent_at && (
                                <span style={{ padding: '2px 7px', borderRadius: '999px', background: '#dcfce7', color: '#166534', fontSize: '10.5px', fontWeight: 800 }}>
                                  {L.calRemindedTag(num(ev.reminder_sent_at))}
                                </span>
                              )}
                            </div>
                            <span style={{ fontSize: '12px', fontWeight: 700, color: '#4f46e5' }}>
                              📅 {num(ev.event_date)}{ev.event_time ? ` • ${num(ev.event_time)}` : ''}
                            </span>
                          </div>
                          <div style={{ fontWeight: 800, fontSize: '15px', color: '#0f172a' }}>{ev.title}</div>
                          {ev.venue && <div style={{ fontSize: '12px', color: '#475569', fontWeight: 600 }}>📍 {ev.venue}</div>}
                          {ev.description && <p style={{ margin: 0, fontSize: '13px', color: '#475569', lineHeight: 1.45 }}>{ev.description}</p>}

                          {isMgmt && (
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px', paddingTop: '6px', borderTop: '1px solid #f1f5f9' }}>
                              <button
                                type="button"
                                onClick={() => handleSendCalendarReminder(ev)}
                                style={{ padding: '6px 11px', borderRadius: '8px', border: 'none', background: '#25d366', color: '#fff', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}
                              >
                                {L.calSendWaReminderBtn}
                              </button>
                              <div style={{ display: 'flex', gap: '6px' }}>
                                <button type="button" onClick={() => handleEditCalendarEvent(ev)} className="sl-btn" style={{ padding: '5px 9px', fontSize: '12px' }}>{L.edit}</button>
                                <button type="button" onClick={() => handleDeleteCalendarEvent(ev)} className="sl-btn-danger">{L.delete}</button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}

                    {/* Recent WhatsApp Reminder Dispatch Log (Management) */}
                    {isMgmt && calendarReminderLogs.length > 0 && (
                      <div className="sl-card" style={{ background: '#f8fafc', padding: '12px 14px' }}>
                        <div style={{ fontSize: '11.5px', fontWeight: 800, color: '#475569', textTransform: 'uppercase', marginBottom: '6px' }}>
                          {L.calDispatchLogTitle} ({num(calendarReminderLogs.length)})
                        </div>
                        <div style={{ display: 'grid', gap: '5px', maxHeight: '150px', overflowY: 'auto', fontSize: '12px' }}>
                          {calendarReminderLogs.slice(0, 8).map((lg) => (
                            <div key={lg.id} style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', borderBottom: '1px solid #e2e8f0', paddingBottom: '4px' }}>
                              <span><strong>{lg.event_title || 'Event'}</strong> ({lg.grade}) • {num(lg.recipient_count)} contacts</span>
                              <span style={{ color: '#64748b', flexShrink: 0 }}>{num(lg.sent_at)}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })()}


          {/* ================= 12b. HIERARCHICAL LEAVE MANAGEMENT ================= */}
          {activeTab === 'leaves' && canView('leaves') && (() => {
            const stBadge = (st) => ({
              PENDING: { bg: '#fef3c7', fg: '#92400e', bd: '#fde68a' },
              RECOMMENDED: { bg: '#e0e7ff', fg: '#3730a3', bd: '#c7d2fe' },
              APPROVED: { bg: '#dcfce7', fg: '#166534', bd: '#bbf7d0' },
              REJECTED: { bg: '#fee2e2', fg: '#991b1b', bd: '#fecaca' },
              CANCELLED: { bg: '#f1f5f9', fg: '#475569', bd: '#cbd5e1' },
            }[st] || { bg: '#f1f5f9', fg: '#334155', bd: '#cbd5e1' });

            const roleBadge = (r, desig = '') => ({
              student: { bg: '#d1fae5', fg: '#065f46', label: '🎓 Student' },
              teacher: { bg: '#e0f2fe', fg: '#0369a1', label: '👩‍🏫 Teacher' },
              management: { bg: '#e0e7ff', fg: '#312e81', label: `🏛️ ${desig || 'Management'}` },
            }[r] || { bg: '#f1f5f9', fg: '#334155', label: r });

            const stageLabel = (st) => ({
              L1_TEACHER: 'L1: Class Teacher',
              L2_MANAGEMENT: 'L2: Principal / Vice Principal',
              L2_PRINCIPAL_VP: 'L2: Principal / Vice Principal',
              L2_PRINCIPAL: 'L2: Principal',
              L3_ADMIN: 'L3: Main Admin',
              COMPLETED: 'Closed',
            }[st] || st);

            const classifyTierClient = (desig) => {
              const d = String(desig || '').trim().toLowerCase();
              if (!d) return 'MGMT_STAFF';
              if (d.includes('vice principal') || d.includes('vice-principal') || d.includes('assistant principal') || d.includes('asst. principal') || d.includes('asst principal') || d.includes('deputy principal') || /^v\.?p\.?$/.test(d) || /vp/.test(d)) return 'VICE_PRINCIPAL';
              if (['principal', 'headmaster', 'headmistress', 'head of school', 'director', 'correspondent', 'chairman', 'trustee'].some((k) => d.includes(k))) return 'PRINCIPAL';
              return 'MGMT_STAFF';
            };

            const calcDaysPreview = () => {
              if (!leaveStartDraft || !leaveEndDraft) return 1;
              const diff = Math.round((new Date(leaveEndDraft) - new Date(leaveStartDraft)) / 86400000) + 1;
              if (diff <= 0 || Number.isNaN(diff)) return 0;
              return leaveTypeDraft === 'HALF_DAY' && diff === 1 ? 0.5 : diff;
            };
            const previewDays = calcDaysPreview();

            const selectedMgmtApplicant = mgmtMembers.find((m) => String(m.id) === String(leaveMgmtApplicantId || leaveViewerInfo.memberId || authSession?.subject_id)) || mgmtMembers[0] || null;
            const mgmtApplicantTier = classifyTierClient(selectedMgmtApplicant?.designation || leaveViewerInfo.designation || 'Principal');
            const viewerTier = authSession?.role === 'admin' ? 'ADMIN' : (leaveViewerInfo.tier || classifyTierClient(authSession?.meta?.designation || 'Principal'));
            const viewerMid = leaveViewerInfo.memberId || authSession?.subject_id || null;

            const escalationNotice = roleView === 'student'
              ? (previewDays >= 3 || leaveTypeDraft === 'MEDICAL' || leaveTypeDraft === 'EXAM'
                ? 'Hierarchy: Class Teacher (L1 Review) → Principal / Vice Principal (L2 Final Approval)'
                : 'Hierarchy: Class Teacher (L1 Direct Approval)')
              : roleView === 'teacher'
                ? (previewDays >= 3 || ['MEDICAL', 'EARNED', 'MATERNITY'].includes(leaveTypeDraft)
                  ? 'Hierarchy: Principal / Vice Principal (L2 Review — can approve or escalate to Main Admin)'
                  : 'Hierarchy: Principal / Vice Principal (Direct Approval)')
                : mgmtApplicantTier === 'MGMT_STAFF'
                  ? 'Hierarchy: HR & Management Staff → Approved by Principal or Vice Principal (3+ days / Medical can escalate to Main Admin)'
                  : mgmtApplicantTier === 'VICE_PRINCIPAL'
                    ? 'Hierarchy: Vice Principal → Approved by Principal (or Main Admin Team)'
                    : 'Hierarchy: Principal / Director → Approved by Main Admin Team / School Trust (L3 — cannot self-approve)';

            const leaveTypesForRole = roleView === 'student'
              ? [['CASUAL', 'Casual Leave'], ['SICK', 'Sick Leave'], ['MEDICAL', 'Medical Leave (3+ days / Certificate)'], ['HALF_DAY', 'Half-Day / Early Exit'], ['EXAM', 'Exam Day Leave (Principal Approval)'], ['EMERGENCY', 'Family Emergency']]
              : [['CASUAL', 'Casual Leave (CL)'], ['SICK', 'Sick Leave'], ['MEDICAL', 'Medical Leave'], ['HALF_DAY', 'Half-Day Leave'], ['EARNED', 'Earned Leave (EL)'], ['MATERNITY', 'Maternity / Paternity Leave'], ['EMERGENCY', 'Emergency Leave']];

            const canApproveThisLeave = (lr) => {
              const isOpen = lr.status === 'PENDING' || lr.status === 'RECOMMENDED';
              if (!isOpen || !isMgmt) return false;
              if (authSession?.role === 'admin') return true;
              if (lr.applicant_role !== 'management') return true;
              // Management reviewing another management member's leave
              if (viewerMid && lr.applicant_id && Number(viewerMid) === Number(lr.applicant_id)) return false;
              const targetTier = lr.applicant_tier || classifyTierClient(lr.applicant_designation);
              if (targetTier === 'PRINCIPAL') return false;
              if (targetTier === 'VICE_PRINCIPAL') return viewerTier === 'PRINCIPAL';
              return viewerTier === 'PRINCIPAL' || viewerTier === 'VICE_PRINCIPAL';
            };

            const queueLeaves = leaveRequests.filter((l) => canApproveThisLeave(l));

            const activeList = (() => {
              if (roleView === 'student') return leaveRequests;
              if (roleView === 'teacher') {
                if (leaveSubTab === 'apply') return leaveRequests.filter((l) => l.applicant_role === 'teacher');
                return leaveRequests.filter((l) => l.applicant_role === 'student');
              }
              if (leaveSubTab === 'apply') return leaveRequests.filter((l) => l.applicant_role === 'management');
              if (leaveSubTab === 'queue') return queueLeaves;
              return leaveRequests;
            })();

            const renderLeaveCard = (lr) => {
              const sb = stBadge(lr.status);
              const rb = roleBadge(lr.applicant_role, lr.applicant_designation);
              const isOpen = lr.status === 'PENDING' || lr.status === 'RECOMMENDED';
              const canTeacherApproveDirect = roleView === 'teacher' && lr.applicant_role === 'student' && !lr.requires_l2 && isOpen;
              const canTeacherEscalate = roleView === 'teacher' && lr.applicant_role === 'student' && lr.requires_l2 && lr.status === 'PENDING';
              const canTeacherReject = roleView === 'teacher' && lr.applicant_role === 'student' && lr.status === 'PENDING';
              const canMgmtOrAdminApprove = canApproveThisLeave(lr);
              const canEscalateToAdmin = isMgmt && authSession?.role !== 'admin' && canMgmtOrAdminApprove && (lr.applicant_role === 'teacher' || lr.applicant_role === 'management') && lr.status === 'PENDING' && lr.requires_l2;
              const canCancelOwn = isOpen && (
                (roleView === 'student' && lr.applicant_role === 'student')
                || (roleView === 'teacher' && lr.applicant_role === 'teacher')
                || (isMgmt && lr.applicant_role === 'management' && (authSession?.role === 'admin' || !viewerMid || !lr.applicant_id || Number(viewerMid) === Number(lr.applicant_id)))
              );

              return (
                <div key={lr.id} className="sl-card" style={{ padding: '14px 16px', display: 'grid', gap: '10px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '8px' }}>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap' }}>
                        <span style={{ padding: '2px 8px', borderRadius: '999px', fontSize: '11px', fontWeight: 800, background: rb.bg, color: rb.fg }}>{rb.label}</span>
                        <strong style={{ fontSize: '14.5px', color: '#0f172a' }}>{lr.applicant_name}</strong>
                        {lr.grade && <span style={{ fontSize: '11.5px', color: '#64748b', fontWeight: 600 }}>• Class {lr.grade}</span>}
                        <span style={{ padding: '2px 8px', borderRadius: '6px', fontSize: '11px', fontWeight: 700, background: '#f1f5f9', color: '#334155' }}>
                          {lr.leave_type.replace('_', ' ')} • {num(lr.total_days)} day{lr.total_days === 1 ? '' : 's'}
                        </span>
                      </div>
                      <div style={{ fontSize: '12.5px', color: '#334155', marginTop: '5px', fontWeight: 600 }}>
                        📅 {lr.start_date}{lr.end_date !== lr.start_date ? ` → ${lr.end_date}` : ''}
                        {lr.substitute_teacher_name && <span style={{ marginLeft: '10px', color: '#0369a1' }}>🔄 Substitute: {lr.substitute_teacher_name}</span>}
                        {lr.handover_to && <span style={{ marginLeft: '10px', color: '#4338ca' }}>🤝 Acting-in-Charge: {lr.handover_to}</span>}
                      </div>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <span style={{ padding: '3px 10px', borderRadius: '999px', fontSize: '11.5px', fontWeight: 800, background: sb.bg, color: sb.fg, border: `1px solid ${sb.bd}` }}>
                        {lr.status}
                      </span>
                      <div style={{ fontSize: '10.5px', color: '#64748b', marginTop: '3px' }}>
                        Stage: <strong>{stageLabel(lr.approval_stage)}</strong>
                      </div>
                    </div>
                  </div>

                  <div style={{ fontSize: '13px', color: '#1e293b', background: '#f8fafc', padding: '9px 12px', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
                    <strong>Reason:</strong> {lr.reason}
                    {lr.attachment_note && <div style={{ fontSize: '11.5px', color: '#475569', marginTop: '4px' }}>📎 Supporting Note: {lr.attachment_note}</div>}
                  </div>

                  {(lr.l1_reviewer_name || lr.final_reviewer_name) && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', fontSize: '11.5px', color: '#475569' }}>
                      {lr.l1_reviewer_name && (
                        <span>✓ L1 ({lr.l1_action}): <strong>{lr.l1_reviewer_name}</strong>{lr.l1_remarks ? ` — "${lr.l1_remarks}"` : ''} ({lr.l1_at})</span>
                      )}
                      {lr.final_reviewer_name && (
                        <span>✓ Final ({lr.status}): <strong>{lr.final_reviewer_name}</strong>{lr.final_remarks ? ` — "${lr.final_remarks}"` : ''} ({lr.final_at})</span>
                      )}
                    </div>
                  )}

                  {(canTeacherApproveDirect || canTeacherEscalate || canTeacherReject || canMgmtOrAdminApprove || canCancelOwn) && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center', paddingTop: '6px', borderTop: '1px solid #f1f5f9' }}>
                      {(canTeacherApproveDirect || canTeacherEscalate || canMgmtOrAdminApprove) && (
                        <input
                          className="sl-input"
                          style={{ flex: 1, minWidth: '180px', padding: '6px 10px', fontSize: '12.5px' }}
                          placeholder="Add approval / rejection remarks (optional)..."
                          value={leaveRemarksMap[lr.id] || ''}
                          onChange={(e) => setLeaveRemarksMap((prev) => ({ ...prev, [lr.id]: e.target.value }))}
                        />
                      )}
                      {canTeacherApproveDirect && (
                        <button type="button" onClick={() => handleLeaveAction(lr.id, 'APPROVE')} className="sl-btn-primary" style={{ background: '#16a34a', fontSize: '12px' }}>
                          ✓ Approve (L1)
                        </button>
                      )}
                      {canTeacherEscalate && (
                        <button type="button" onClick={() => handleLeaveAction(lr.id, 'RECOMMEND')} className="sl-btn-primary" style={{ background: '#4f46e5', fontSize: '12px' }}>
                          ↑ Recommend &amp; Escalate to Principal / VP
                        </button>
                      )}
                      {canTeacherReject && (
                        <button type="button" onClick={() => handleLeaveAction(lr.id, 'REJECT')} className="sl-btn-danger">
                          ✕ Reject
                        </button>
                      )}
                      {canMgmtOrAdminApprove && (
                        <>
                          <button type="button" onClick={() => handleLeaveAction(lr.id, 'APPROVE')} className="sl-btn-primary" style={{ background: '#16a34a', fontSize: '12px' }}>
                            {lr.applicant_role === 'management' ? '✓ Approve Leave' : '✓ Final Approve & Sync Attendance'}
                          </button>
                          {canEscalateToAdmin && (
                            <button type="button" onClick={() => handleLeaveAction(lr.id, 'RECOMMEND')} className="sl-btn" style={{ background: '#eef2ff', borderColor: '#c7d2fe', color: '#3730a3', fontSize: '12px' }}>
                              ↑ Escalate to Main Admin
                            </button>
                          )}
                          <button type="button" onClick={() => handleLeaveAction(lr.id, 'REJECT')} className="sl-btn-danger">
                            ✕ Reject
                          </button>
                        </>
                      )}
                      {canCancelOwn && (
                        <button type="button" onClick={() => handleLeaveAction(lr.id, 'CANCEL')} className="sl-btn" style={{ fontSize: '12px', color: '#64748b' }}>
                          Withdraw / Cancel
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            };

            return (
              <div>
                {renderSubSectionBar(!uiPrefs.hide_active_class_in_leaves)}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '16px' }}>
                  <div>
                    <h2 style={{ margin: 0, fontSize: '23px', fontWeight: 800 }}>📝 Hierarchical Leave Management</h2>
                    <p style={{ margin: '4px 0 0', fontSize: '13px', color: '#64748b' }}>
                      Student → Class Teacher • Teacher / HR &amp; Mgmt Staff → Principal / Vice Principal • Principal → Main Admin
                    </p>
                  </div>
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                    {isMgmt && leaveViewerInfo.designation && (
                      <span style={{ padding: '5px 11px', borderRadius: '999px', background: '#eef2ff', border: '1px solid #c7d2fe', color: '#3730a3', fontSize: '11.5px', fontWeight: 800 }}>
                        🏛️ Signed in as: {leaveViewerInfo.designation}
                      </span>
                    )}
                    <button type="button" onClick={() => fetchLeaves()} className="sl-btn">🔄 Refresh</button>
                    {isMgmt && (
                      <button
                        type="button"
                        onClick={() => downloadCsvFile(
                          `shikshalite_leaves_${new Date().toISOString().slice(0, 10)}.csv`,
                          ['ID', 'Role', 'Designation', 'Applicant', 'Class', 'Type', 'From', 'To', 'Days', 'Status', 'Stage', 'Reason', 'Final Reviewer'],
                          leaveRequests.map((l) => [l.id, l.applicant_role, l.applicant_designation, l.applicant_name, l.grade, l.leave_type, l.start_date, l.end_date, l.total_days, l.status, stageLabel(l.approval_stage), l.reason, l.final_reviewer_name])
                        )}
                        className="sl-btn-primary"
                        style={{ background: '#0f172a' }}
                      >
                        ⬇ Export CSV
                      </button>
                    )}
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(145px, 1fr))', gap: '10px', marginBottom: '16px' }}>
                  <div className="sl-card" style={{ padding: '12px 14px' }}><div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>Pending</div><div style={{ fontSize: '24px', fontWeight: 800, color: '#d97706' }}>{num(leaveSummary.pending)}</div></div>
                  <div className="sl-card" style={{ padding: '12px 14px', background: '#eef2ff' }}><div style={{ fontSize: '11px', fontWeight: 700, color: '#4338ca', textTransform: 'uppercase' }}>Escalated / L2</div><div style={{ fontSize: '24px', fontWeight: 800, color: '#3730a3' }}>{num(leaveSummary.recommended)}</div></div>
                  <div className="sl-card" style={{ padding: '12px 14px', background: '#f0fdf4' }}><div style={{ fontSize: '11px', fontWeight: 700, color: '#15803d', textTransform: 'uppercase' }}>Approved</div><div style={{ fontSize: '24px', fontWeight: 800, color: '#166534' }}>{num(leaveSummary.approved)}</div></div>
                  <div className="sl-card" style={{ padding: '12px 14px', background: '#fef2f2' }}><div style={{ fontSize: '11px', fontWeight: 700, color: '#b91c1c', textTransform: 'uppercase' }}>Rejected</div><div style={{ fontSize: '24px', fontWeight: 800, color: '#991b1b' }}>{num(leaveSummary.rejected)}</div></div>
                  {(roleView === 'teacher' || isMgmt) && (
                    <div className="sl-card" style={{ padding: '12px 14px', background: '#f0f9ff' }}>
                      <div style={{ fontSize: '11px', fontWeight: 700, color: '#0369a1', textTransform: 'uppercase' }}>My Yearly Quota Used</div>
                      <div style={{ fontSize: '13px', fontWeight: 800, color: '#0f172a', marginTop: '5px' }}>
                        CL: {num(leaveUsage.CASUAL || 0)}/{num(leaveQuotas.CASUAL || 12)} • Sick: {num(leaveUsage.SICK || 0)}/{num(leaveQuotas.SICK || 10)}
                      </div>
                    </div>
                  )}
                </div>

                {roleView !== 'student' && (
                  <div style={{ display: 'inline-flex', background: '#fff', padding: '4px', borderRadius: '11px', border: '1px solid #e2e8f0', marginBottom: '16px', flexWrap: 'wrap', gap: '4px' }}>
                    <button
                      type="button"
                      onClick={() => setLeaveSubTab('queue')}
                      style={{ padding: '7px 14px', borderRadius: '8px', border: 'none', fontSize: '12.5px', fontWeight: 700, cursor: 'pointer', background: leaveSubTab === 'queue' ? '#4f46e5' : 'transparent', color: leaveSubTab === 'queue' ? '#fff' : '#475569' }}
                    >
                      {roleView === 'teacher' ? `🎓 Student Leave Queue (${num(leaveSummary.student_pending)})` : `✅ Approval Queue (${num(queueLeaves.length)})`}
                    </button>
                    <button
                      type="button"
                      onClick={() => setLeaveSubTab('apply')}
                      style={{ padding: '7px 14px', borderRadius: '8px', border: 'none', fontSize: '12.5px', fontWeight: 700, cursor: 'pointer', background: leaveSubTab === 'apply' ? '#0284c7' : 'transparent', color: leaveSubTab === 'apply' ? '#fff' : '#475569' }}
                    >
                      {roleView === 'teacher' ? '👩‍🏫 My Teacher Leave' : '🏛️ Apply Management / HR Leave'}
                    </button>
                    {isMgmt && (
                      <button
                        type="button"
                        onClick={() => setLeaveSubTab('all')}
                        style={{ padding: '7px 14px', borderRadius: '8px', border: 'none', fontSize: '12.5px', fontWeight: 700, cursor: 'pointer', background: leaveSubTab === 'all' ? '#0f172a' : 'transparent', color: leaveSubTab === 'all' ? '#fff' : '#475569' }}
                      >
                        📋 All School Leaves ({num(leaveSummary.total)})
                      </button>
                    )}
                  </div>
                )}

                {(roleView === 'student' || leaveSubTab === 'apply') && canEdit('leaves') && (
                  <form onSubmit={handleSubmitLeave} className="sl-card" style={{ marginBottom: '18px', display: 'grid', gap: '12px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                      <strong style={{ fontSize: '15px' }}>
                        {roleView === 'student' ? '🎓 Apply for Student Leave' : roleView === 'teacher' ? '👩‍🏫 Apply for Teacher Leave' : '🏛️ Apply for HR / Management / Principal Leave'}
                      </strong>
                      <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#3730a3', background: '#eef2ff', padding: '4px 10px', borderRadius: '999px' }}>
                        {num(previewDays)} day{previewDays === 1 ? '' : 's'}
                      </span>
                    </div>

                    <div style={{ padding: '9px 12px', borderRadius: '10px', background: '#f0f9ff', border: '1px solid #bae6fd', fontSize: '12px', fontWeight: 600, color: '#075985' }}>
                      🏛️ {escalationNotice}
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(165px, 1fr))', gap: '10px' }}>
                      {isMgmt && mgmtMembers.length > 0 && (
                        <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                          Applicant (Management / HR Staff)
                          <select
                            className="sl-input"
                            value={leaveMgmtApplicantId || String(selectedMgmtApplicant?.id || '')}
                            onChange={(e) => setLeaveMgmtApplicantId(e.target.value)}
                          >
                            {mgmtMembers.map((m) => (
                              <option key={m.id} value={String(m.id)}>
                                {m.full_name} — {m.designation || 'Management Staff'}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                      <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                        Leave Type
                        <select className="sl-input" value={leaveTypeDraft} onChange={(e) => setLeaveTypeDraft(e.target.value)}>
                          {leaveTypesForRole.map(([val, lbl]) => <option key={val} value={val}>{lbl}</option>)}
                        </select>
                      </label>
                      <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                        From Date
                        <input type="date" required className="sl-input" value={leaveStartDraft} onChange={(e) => { setLeaveStartDraft(e.target.value); if (e.target.value > leaveEndDraft) setLeaveEndDraft(e.target.value); }} />
                      </label>
                      <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                        To Date
                        <input type="date" required className="sl-input" min={leaveStartDraft} value={leaveEndDraft} onChange={(e) => setLeaveEndDraft(e.target.value)} />
                      </label>
                      {roleView === 'teacher' && (
                        <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                          Substitute Teacher (Optional)
                          <select className="sl-input" value={leaveSubTeacherId} onChange={(e) => setLeaveSubTeacherId(e.target.value)}>
                            <option value="">— No substitute selected —</option>
                            {teachers.map((t) => <option key={t.id} value={t.id}>{t.full_name} ({t.subject || 'Faculty'})</option>)}
                          </select>
                        </label>
                      )}
                      {isMgmt && (
                        <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                          Acting-in-Charge / Handover To
                          <input className="sl-input" placeholder="e.g. Vice Principal / HR Executive" value={leaveHandoverDraft} onChange={(e) => setLeaveHandoverDraft(e.target.value)} />
                        </label>
                      )}
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '10px' }}>
                      <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                        Reason for Leave *
                        <textarea rows={2} required className="sl-input" placeholder="Explain reason for leave..." value={leaveReasonDraft} onChange={(e) => setLeaveReasonDraft(e.target.value)} />
                      </label>
                      <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                        Medical / Parent Note Ref (Optional)
                        <input className="sl-input" placeholder="e.g. Doctor certificate attached / Parent called" value={leaveAttachNote} onChange={(e) => setLeaveAttachNote(e.target.value)} />
                      </label>
                    </div>

                    {leaveFormErr && <div style={{ color: '#dc2626', fontSize: '12.5px', fontWeight: 700 }}>{leaveFormErr}</div>}
                    {leaveFormOk && <div style={{ color: '#15803d', fontSize: '12.5px', fontWeight: 700 }}>✓ {leaveFormOk}</div>}

                    <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                      <button type="submit" disabled={savingLeave} className="sl-btn-primary">
                        {savingLeave ? 'Submitting…' : '📤 Submit Leave Application'}
                      </button>
                    </div>
                  </form>
                )}

                {isMgmt && leaveSubTab === 'all' && (
                  <div className="sl-card" style={{ marginBottom: '14px', display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center' }}>
                    <select className="sl-input" value={leaveFilterRole} onChange={(e) => setLeaveFilterRole(e.target.value)}>
                      <option value="ALL">All Applicants</option>
                      <option value="student">Students Only</option>
                      <option value="teacher">Teachers Only</option>
                      <option value="management">Management / HR / VP / Principal</option>
                    </select>
                    <select className="sl-input" value={leaveFilterStatus} onChange={(e) => setLeaveFilterStatus(e.target.value)}>
                      <option value="ALL">All Statuses</option>
                      <option value="PENDING">Pending</option>
                      <option value="RECOMMENDED">Escalated / Recommended</option>
                      <option value="APPROVED">Approved</option>
                      <option value="REJECTED">Rejected</option>
                    </select>
                  </div>
                )}

                <div style={{ display: 'grid', gap: '12px' }}>
                  {loadingLeaves ? (
                    <div className="sl-card" style={{ textAlign: 'center', padding: '24px', color: '#64748b' }}>Loading leave requests…</div>
                  ) : activeList.length === 0 ? (
                    <div className="sl-card" style={{ textAlign: 'center', padding: '32px', color: '#64748b' }}>
                      No leave requests in this queue yet.
                    </div>
                  ) : (
                    activeList.map(renderLeaveCard)
                  )}
                </div>
              </div>
            );
          })()}

          {/* ================= 12c. TEACHER WEEKLY SCHEDULE (MON–SAT TIMETABLE) ================= */}
          {activeTab === 'schedule' && canView('schedule') && (() => {
            const DAYS = scheduleData.days || ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];
            const DAY_SHORT = { MONDAY: 'Mon', TUESDAY: 'Tue', WEDNESDAY: 'Wed', THURSDAY: 'Thu', FRIDAY: 'Fri', SATURDAY: 'Sat' };
            const PERIODS = scheduleData.periods || [
              { period_no: 1, start_time: '09:00', end_time: '09:45' },
              { period_no: 2, start_time: '09:45', end_time: '10:30' },
              { period_no: 3, start_time: '10:45', end_time: '11:30' },
              { period_no: 4, start_time: '11:30', end_time: '12:15' },
              { period_no: 5, start_time: '13:00', end_time: '13:45' },
              { period_no: 6, start_time: '13:45', end_time: '14:30' },
            ];
            const slots = Array.isArray(scheduleData.slots) ? scheduleData.slots : [];
            const maxUsedPeriod = slots.reduce((m, s) => Math.max(m, Number(s.period_no || 0)), 6);
            const displayPeriods = PERIODS.filter((p) => p.period_no <= Math.max(6, maxUsedPeriod));
            const slotLookup = {};
            slots.forEach((s) => { slotLookup[`${s.day_of_week}::${s.period_no}`] = s; });

            const slotColors = (st) => ({
              CLASS: { bg: '#eff6ff', bd: '#bfdbfe', fg: '#1e40af', tag: 'Class' },
              LAB: { bg: '#f0fdf4', bd: '#bbf7d0', fg: '#166534', tag: 'Lab' },
              FREE: { bg: '#f8fafc', bd: '#e2e8f0', fg: '#64748b', tag: 'Free / Prep' },
              DUTY: { bg: '#fffbeb', bd: '#fde68a', fg: '#92400e', tag: 'Duty' },
              ACTIVITY: { bg: '#faf5ff', bd: '#e9d5ff', fg: '#6b21a8', tag: 'Activity' },
              SUBSTITUTION: { bg: '#fff1f2', bd: '#fecdd3', fg: '#be123c', tag: 'Sub' },
            }[st] || { bg: '#eff6ff', bd: '#bfdbfe', fg: '#1e40af', tag: st });

            const activeTeacher = scheduleData.active_teacher || teachers.find((t) => String(t.id) === String(scheduleTeacherId)) || null;
            const todayDay = scheduleData.today_day || 'MONDAY';
            const sum = scheduleData.summary || { teaching_periods: 0, free_periods: 0, today_periods: 0, classes_covered: [], substitution_count: 0 };
            const subs = Array.isArray(scheduleData.substitutions) ? scheduleData.substitutions : [];
            const editable = canEdit('schedule');

            const pickSlotForEdit = (day, pObj, existingSlot) => {
              if (!editable) return;
              if (existingSlot) {
                setScheduleSlotForm({
                  id: existingSlot.id,
                  day_of_week: existingSlot.day_of_week,
                  period_no: existingSlot.period_no,
                  start_time: existingSlot.start_time || pObj.start_time,
                  end_time: existingSlot.end_time || pObj.end_time,
                  grade: existingSlot.grade || activeGrade,
                  subject: existingSlot.subject || '',
                  room: existingSlot.room || '',
                  slot_type: existingSlot.slot_type || 'CLASS',
                  notes: existingSlot.notes || '',
                });
              } else {
                setScheduleSlotForm({
                  id: null,
                  day_of_week: day,
                  period_no: pObj.period_no,
                  start_time: pObj.start_time,
                  end_time: pObj.end_time,
                  grade: activeTeacher?.primary_class_section || activeGrade,
                  subject: activeTeacher?.subject || '',
                  room: activeTeacher?.primary_class_section ? `Room ${activeTeacher.primary_class_section}` : '',
                  slot_type: 'CLASS',
                  notes: '',
                });
              }
              setScheduleErr('');
              setScheduleOk('');
            };

            const agendaDays = scheduleFilterDay === 'ALL' ? DAYS : DAYS.filter((d) => d === scheduleFilterDay);

            return (
              <div>
                {renderSubSectionBar(!uiPrefs.hide_active_class_in_schedule)}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px', marginBottom: '16px' }}>
                  <div>
                    <h2 style={{ margin: 0, fontSize: '23px', fontWeight: 800 }}>🗓️ Teacher Weekly Schedule</h2>
                    <p style={{ margin: '4px 0 0', fontSize: '13px', color: '#64748b' }}>
                      {activeTeacher
                        ? `${activeTeacher.full_name} (${activeTeacher.emp_code || 'Staff'} • ${activeTeacher.subject || 'Faculty'}) — Monday to Saturday Timetable`
                        : 'Monday to Saturday class timetable, prep periods & substitution duties'}
                    </p>
                  </div>
                  <div className="no-print" style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                    {isMgmt && (scheduleData.teachers || teachers).length > 0 && (
                      <select
                        className="sl-input"
                        style={{ fontWeight: 700, background: '#fff' }}
                        value={String(scheduleTeacherId || activeTeacher?.id || '')}
                        onChange={(e) => setScheduleTeacherId(e.target.value)}
                      >
                        {(scheduleData.teachers?.length ? scheduleData.teachers : teachers).map((tr) => (
                          <option key={tr.id} value={String(tr.id)}>
                            {tr.emp_code ? `${tr.emp_code} • ` : ''}{tr.full_name} ({tr.subject || 'Faculty'})
                          </option>
                        ))}
                      </select>
                    )}
                    <div style={{ display: 'inline-flex', background: '#fff', padding: '3px', borderRadius: '9px', border: '1px solid #e2e8f0' }}>
                      <button type="button" onClick={() => setScheduleViewMode('grid')} style={{ padding: '5px 11px', borderRadius: '7px', border: 'none', fontSize: '12px', fontWeight: 700, cursor: 'pointer', background: scheduleViewMode === 'grid' ? '#2563eb' : 'transparent', color: scheduleViewMode === 'grid' ? '#fff' : '#475569' }}>Weekly Grid</button>
                      <button type="button" onClick={() => setScheduleViewMode('agenda')} style={{ padding: '5px 11px', borderRadius: '7px', border: 'none', fontSize: '12px', fontWeight: 700, cursor: 'pointer', background: scheduleViewMode === 'agenda' ? '#0d9488' : 'transparent', color: scheduleViewMode === 'agenda' ? '#fff' : '#475569' }}>Day Agenda</button>
                    </div>
                    <button type="button" onClick={() => fetchWeeklySchedule()} className="sl-btn">🔄 Sync</button>
                    <button type="button" onClick={() => window.print()} className="sl-btn">🖨️ Print</button>
                    <button
                      type="button"
                      onClick={() => downloadCsvFile(
                        `weekly_schedule_${(activeTeacher?.full_name || 'teacher').replace(/\s+/g, '_')}.csv`,
                        ['Day', 'Period', 'Start', 'End', 'Type', 'Class', 'Subject', 'Room', 'Notes'],
                        slots.map((s) => [s.day_of_week, s.period_no, s.start_time, s.end_time, s.slot_type, s.grade, s.subject, s.room, s.notes])
                      )}
                      className="sl-btn-primary"
                      style={{ background: '#0f172a' }}
                    >
                      ⬇ Export CSV
                    </button>
                  </div>
                </div>

                {/* Live Sync Status Strip */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', padding: '9px 14px', borderRadius: '11px', background: '#ecfdf5', border: '1px solid #a7f3d0', marginBottom: '14px', fontSize: '12px' }}>
                  <span style={{ fontWeight: 700, color: '#065f46' }}>● Live Synchronized with Admin, Management &amp; Database</span>
                  <span style={{ fontFamily: 'monospace', fontSize: '11.5px', color: '#047857', fontWeight: 600 }}>
                    {scheduleData.last_updated_at
                      ? `Last updated: ${scheduleData.last_updated_at}${scheduleData.last_updated_by_name ? ` by ${scheduleData.last_updated_by_name} (${scheduleData.last_updated_by_role || 'system'})` : ''}`
                      : 'PostgreSQL Live'}
                  </span>
                </div>

                {/* KPI Summary Row */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '10px', marginBottom: '16px' }}>
                  <div className="sl-card" style={{ padding: '12px 14px', background: '#eff6ff', borderColor: '#bfdbfe' }}>
                    <div style={{ fontSize: '11px', fontWeight: 700, color: '#1d4ed8', textTransform: 'uppercase' }}>Today ({DAY_SHORT[todayDay] || todayDay})</div>
                    <div style={{ fontSize: '24px', fontWeight: 800, color: '#1e3a8a', marginTop: '2px' }}>{num(sum.today_periods || 0)} Periods</div>
                  </div>
                  <div className="sl-card" style={{ padding: '12px 14px' }}>
                    <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>Weekly Teaching</div>
                    <div style={{ fontSize: '24px', fontWeight: 800, color: '#0f172a', marginTop: '2px' }}>{num(sum.teaching_periods || 0)}</div>
                  </div>
                  <div className="sl-card" style={{ padding: '12px 14px', background: '#f0fdf4', borderColor: '#bbf7d0' }}>
                    <div style={{ fontSize: '11px', fontWeight: 700, color: '#15803d', textTransform: 'uppercase' }}>Free / Prep Periods</div>
                    <div style={{ fontSize: '24px', fontWeight: 800, color: '#166534', marginTop: '2px' }}>{num(sum.free_periods || 0)}</div>
                  </div>
                  <div className="sl-card" style={{ padding: '12px 14px' }}>
                    <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>Classes Covered</div>
                    <div style={{ fontSize: '13px', fontWeight: 800, color: '#334155', marginTop: '7px' }}>
                      {(sum.classes_covered || []).length ? sum.classes_covered.map((c) => `Class ${c}`).join(', ') : '—'}
                    </div>
                  </div>
                </div>

                {/* Live Approved Substitution Duties Banner (from Leave Management) */}
                {subs.length > 0 && (
                  <div className="sl-card" style={{ marginBottom: '16px', background: '#fff1f2', borderColor: '#fecdd3' }}>
                    <div style={{ fontWeight: 800, fontSize: '13.5px', color: '#be123c', marginBottom: '6px' }}>
                      🔄 Upcoming Substitution Duties ({num(subs.length)})
                    </div>
                    <div style={{ display: 'grid', gap: '6px' }}>
                      {subs.map((sb) => (
                        <div key={sb.id} style={{ fontSize: '12.5px', color: '#881337', background: '#fff', padding: '7px 11px', borderRadius: '8px', border: '1px solid #fecdd3' }}>
                          <strong>{sb.start_date}{sb.end_date !== sb.start_date ? ` → ${sb.end_date}` : ''}</strong> — Covering for <strong>{sb.absent_teacher_name}</strong>{sb.grade ? ` (Class ${sb.grade})` : ''} • {sb.leave_type}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Management / Editable Slot Editor */}
                {editable && (
                  <form onSubmit={handleSaveScheduleSlot} className="sl-card no-print" style={{ marginBottom: '16px', display: 'grid', gap: '11px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                      <strong style={{ fontSize: '14.5px' }}>
                        {scheduleSlotForm.id ? `✎ Edit Period Slot (${DAY_SHORT[scheduleSlotForm.day_of_week]} P${scheduleSlotForm.period_no})` : '+ Assign / Update Period Slot'}
                      </strong>
                      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                        {isMgmt && (
                          <button type="button" onClick={handleAutoSeedSchedule} className="sl-btn" style={{ fontSize: '12px', background: '#f0fdfa', borderColor: '#99f6e4', color: '#0f766e' }}>
                            ✨ Auto-Generate Mon–Sat Starter
                          </button>
                        )}
                        {scheduleSlotForm.id && (
                          <button type="button" onClick={() => handleDeleteScheduleSlot(scheduleSlotForm.id)} className="sl-btn-danger">
                            Remove Slot
                          </button>
                        )}
                      </div>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: '9px' }}>
                      <label style={{ display: 'grid', gap: '4px', fontSize: '11.5px', fontWeight: 700, color: '#475569' }}>
                        Day
                        <select className="sl-input" value={scheduleSlotForm.day_of_week} onChange={(e) => setScheduleSlotForm({ ...scheduleSlotForm, day_of_week: e.target.value })}>
                          {DAYS.map((d) => <option key={d} value={d}>{d.charAt(0) + d.slice(1).toLowerCase()}</option>)}
                        </select>
                      </label>
                      <label style={{ display: 'grid', gap: '4px', fontSize: '11.5px', fontWeight: 700, color: '#475569' }}>
                        Period #
                        <select
                          className="sl-input"
                          value={scheduleSlotForm.period_no}
                          onChange={(e) => {
                            const pn = Number(e.target.value);
                            const defT = PERIODS.find((p) => p.period_no === pn);
                            setScheduleSlotForm({
                              ...scheduleSlotForm,
                              period_no: pn,
                              start_time: defT ? defT.start_time : scheduleSlotForm.start_time,
                              end_time: defT ? defT.end_time : scheduleSlotForm.end_time,
                            });
                          }}
                        >
                          {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => <option key={n} value={n}>Period {n}</option>)}
                        </select>
                      </label>
                      <label style={{ display: 'grid', gap: '4px', fontSize: '11.5px', fontWeight: 700, color: '#475569' }}>
                        Start Time
                        <input type="time" className="sl-input" value={scheduleSlotForm.start_time} onChange={(e) => setScheduleSlotForm({ ...scheduleSlotForm, start_time: e.target.value })} />
                      </label>
                      <label style={{ display: 'grid', gap: '4px', fontSize: '11.5px', fontWeight: 700, color: '#475569' }}>
                        End Time
                        <input type="time" className="sl-input" value={scheduleSlotForm.end_time} onChange={(e) => setScheduleSlotForm({ ...scheduleSlotForm, end_time: e.target.value })} />
                      </label>
                      <label style={{ display: 'grid', gap: '4px', fontSize: '11.5px', fontWeight: 700, color: '#475569' }}>
                        Slot Type
                        <select className="sl-input" value={scheduleSlotForm.slot_type} onChange={(e) => setScheduleSlotForm({ ...scheduleSlotForm, slot_type: e.target.value })}>
                          <option value="CLASS">Class Period</option>
                          <option value="LAB">Lab / Practical</option>
                          <option value="FREE">Free / Prep</option>
                          <option value="DUTY">Campus Duty</option>
                          <option value="ACTIVITY">Activity / Club</option>
                          <option value="SUBSTITUTION">Substitution</option>
                        </select>
                      </label>
                      {scheduleSlotForm.slot_type !== 'FREE' && (
                        <label style={{ display: 'grid', gap: '4px', fontSize: '11.5px', fontWeight: 700, color: '#475569' }}>
                          Class &amp; Section
                          <select className="sl-input" value={scheduleSlotForm.grade} onChange={(e) => setScheduleSlotForm({ ...scheduleSlotForm, grade: e.target.value, room: scheduleSlotForm.room || `Room ${e.target.value}` })}>
                            <option value="">— None —</option>
                            {classes.map((c) => <option key={c.label} value={c.label}>Class {c.label}</option>)}
                          </select>
                        </label>
                      )}
                      <label style={{ display: 'grid', gap: '4px', fontSize: '11.5px', fontWeight: 700, color: '#475569' }}>
                        Subject / Label
                        <input className="sl-input" placeholder={scheduleSlotForm.slot_type === 'FREE' ? 'Prep / Correction' : 'e.g. Mathematics'} value={scheduleSlotForm.subject} onChange={(e) => setScheduleSlotForm({ ...scheduleSlotForm, subject: e.target.value })} />
                      </label>
                      <label style={{ display: 'grid', gap: '4px', fontSize: '11.5px', fontWeight: 700, color: '#475569' }}>
                        Room / Venue
                        <input className="sl-input" placeholder="e.g. Room 5-A / Lab" value={scheduleSlotForm.room} onChange={(e) => setScheduleSlotForm({ ...scheduleSlotForm, room: e.target.value })} />
                      </label>
                    </div>
                    <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
                      <input className="sl-input" style={{ flex: 1, minWidth: '200px' }} placeholder="Optional notes (e.g. Chapter 5 revision, Lab safety)..." value={scheduleSlotForm.notes} onChange={(e) => setScheduleSlotForm({ ...scheduleSlotForm, notes: e.target.value })} />
                      <button type="submit" disabled={savingSchedule} className="sl-btn-primary">
                        {savingSchedule ? 'Saving…' : '💾 Save Period Slot'}
                      </button>
                    </div>
                    {scheduleErr && <div style={{ color: '#dc2626', fontSize: '12.5px', fontWeight: 700 }}>{scheduleErr}</div>}
                    {scheduleOk && <div style={{ color: '#15803d', fontSize: '12.5px', fontWeight: 700 }}>✓ {scheduleOk}</div>}
                  </form>
                )}

                {/* WEEKLY TIMETABLE GRID OR DAY AGENDA */}
                {loadingSchedule ? (
                  <div className="sl-card" style={{ textAlign: 'center', padding: '28px', color: '#64748b' }}>Loading weekly schedule…</div>
                ) : scheduleViewMode === 'grid' ? (
                  <div className="sl-card" style={{ padding: 0, overflowX: 'auto' }}>
                    <table style={{ width: '100%', minWidth: '760px', borderCollapse: 'collapse', textAlign: 'left', fontSize: '12.5px' }}>
                      <thead>
                        <tr style={{ background: '#f8fafc', borderBottom: '2px solid #e2e8f0' }}>
                          <th style={{ padding: '11px 12px', width: '115px', color: '#475569', fontSize: '11.5px', textTransform: 'uppercase' }}>Period / Time</th>
                          {DAYS.map((day) => {
                            const isToday = day === todayDay;
                            return (
                              <th key={day} style={{ padding: '11px 10px', textAlign: 'center', background: isToday ? '#eff6ff' : 'transparent', color: isToday ? '#1d4ed8' : '#334155', fontSize: '12px', fontWeight: 800, borderLeft: '1px solid #e2e8f0' }}>
                                {DAY_SHORT[day]} {isToday && <span style={{ fontSize: '10px', padding: '1px 6px', borderRadius: '999px', background: '#2563eb', color: '#fff', marginLeft: '4px' }}>TODAY</span>}
                              </th>
                            );
                          })}
                        </tr>
                      </thead>
                      <tbody>
                        {displayPeriods.map((pObj) => (
                          <tr key={pObj.period_no} style={{ borderBottom: '1px solid #f1f5f9' }}>
                            <td style={{ padding: '10px 12px', background: '#f8fafc', fontWeight: 700, color: '#334155', verticalAlign: 'top' }}>
                              <div>Period {num(pObj.period_no)}</div>
                              <div style={{ fontSize: '11px', color: '#64748b', fontFamily: 'monospace', marginTop: '2px' }}>{pObj.start_time}–{pObj.end_time}</div>
                            </td>
                            {DAYS.map((day) => {
                              const sl = slotLookup[`${day}::${pObj.period_no}`] || null;
                              const isToday = day === todayDay;
                              if (!sl) {
                                return (
                                  <td
                                    key={day}
                                    onClick={() => pickSlotForEdit(day, pObj, null)}
                                    style={{ padding: '8px', borderLeft: '1px solid #f1f5f9', background: isToday ? '#f8fbff' : '#fff', textAlign: 'center', cursor: editable ? 'pointer' : 'default', verticalAlign: 'middle' }}
                                  >
                                    <span style={{ fontSize: '11px', color: '#cbd5e1' }}>{editable ? '+ Assign' : '—'}</span>
                                  </td>
                                );
                              }
                              const sc = slotColors(sl.slot_type);
                              return (
                                <td
                                  key={day}
                                  onClick={() => pickSlotForEdit(day, pObj, sl)}
                                  style={{ padding: '7px', borderLeft: '1px solid #f1f5f9', background: isToday ? '#f8fbff' : '#fff', cursor: editable ? 'pointer' : 'default', verticalAlign: 'top' }}
                                >
                                  <div style={{ background: sc.bg, border: `1px solid ${sc.bd}`, borderRadius: '9px', padding: '7px 8px', minHeight: '64px' }}>
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '4px' }}>
                                      <span style={{ fontSize: '10px', fontWeight: 800, color: sc.fg, textTransform: 'uppercase' }}>{sc.tag}</span>
                                      {sl.grade && <span style={{ fontSize: '10.5px', fontWeight: 800, color: '#0f172a', background: '#fff', padding: '1px 5px', borderRadius: '5px', border: '1px solid #e2e8f0' }}>{sl.grade}</span>}
                                    </div>
                                    <div style={{ fontWeight: 800, fontSize: '12.5px', color: '#0f172a', marginTop: '3px', lineHeight: 1.25 }}>{sl.subject}</div>
                                    {sl.room && <div style={{ fontSize: '10.5px', color: '#475569', marginTop: '2px' }}>📍 {sl.room}</div>}
                                    {sl.notes && <div style={{ fontSize: '10px', color: '#64748b', marginTop: '2px' }}>{sl.notes}</div>}
                                  </div>
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div style={{ display: 'grid', gap: '12px' }}>
                    <div className="no-print" style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                      {['ALL', ...DAYS].map((d) => (
                        <button
                          key={d}
                          type="button"
                          onClick={() => setScheduleFilterDay(d)}
                          style={{
                            padding: '6px 12px', borderRadius: '999px', border: '1px solid #cbd5e1', fontSize: '12px', fontWeight: 700, cursor: 'pointer',
                            background: scheduleFilterDay === d ? '#2563eb' : '#fff',
                            color: scheduleFilterDay === d ? '#fff' : '#334155',
                          }}
                        >
                          {d === 'ALL' ? 'All Days (Mon–Sat)' : (d === todayDay ? `${DAY_SHORT[d]} (Today)` : DAY_SHORT[d])}
                        </button>
                      ))}
                    </div>
                    {agendaDays.map((day) => {
                      const daySlots = slots.filter((s) => s.day_of_week === day);
                      const isToday = day === todayDay;
                      return (
                        <div key={day} className="sl-card" style={{ borderColor: isToday ? '#93c5fd' : '#e2e8f0', background: isToday ? '#f8fbff' : '#fff' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                            <strong style={{ fontSize: '15px', color: isToday ? '#1d4ed8' : '#0f172a' }}>
                              {day.charAt(0) + day.slice(1).toLowerCase()} {isToday && '• Today'}
                            </strong>
                            <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#64748b' }}>
                              {num(daySlots.filter((s) => s.slot_type !== 'FREE').length)} class period(s)
                            </span>
                          </div>
                          {daySlots.length === 0 ? (
                            <div style={{ fontSize: '12.5px', color: '#94a3b8' }}>No periods scheduled.</div>
                          ) : (
                            <div style={{ display: 'grid', gap: '8px' }}>
                              {daySlots.map((sl) => {
                                const sc = slotColors(sl.slot_type);
                                return (
                                  <div
                                    key={sl.id}
                                    onClick={() => pickSlotForEdit(day, { period_no: sl.period_no, start_time: sl.start_time, end_time: sl.end_time }, sl)}
                                    style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', padding: '10px 12px', borderRadius: '10px', background: sc.bg, border: `1px solid ${sc.bd}`, cursor: editable ? 'pointer' : 'default' }}
                                  >
                                    <div>
                                      <div style={{ fontSize: '11px', fontWeight: 800, color: sc.fg }}>
                                        Period {num(sl.period_no)} • {sl.start_time}–{sl.end_time} • {sc.tag}
                                      </div>
                                      <div style={{ fontWeight: 800, fontSize: '14px', color: '#0f172a', marginTop: '2px' }}>
                                        {sl.subject}{sl.grade ? ` — Class ${sl.grade}` : ''}
                                      </div>
                                      {sl.notes && <div style={{ fontSize: '11.5px', color: '#475569', marginTop: '2px' }}>{sl.notes}</div>}
                                    </div>
                                    {sl.room && <span style={{ fontSize: '12px', fontWeight: 700, color: '#334155', background: '#fff', padding: '4px 10px', borderRadius: '999px', border: '1px solid #e2e8f0' }}>📍 {sl.room}</span>}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })()}

          {/* ================= 13. ACTIVITY LOG STATUS (ADMIN & MANAGEMENT ONLY) ================= */}
          {activeTab === 'log_status' && canManageStaffDetails && (() => {
            const actionStyle = (act) => {
              if (act === 'ADD') return { bg: '#dcfce7', fg: '#166534', border: '#bbf7d0' };
              if (act === 'DELETE') return { bg: '#fee2e2', fg: '#991b1b', border: '#fecaca' };
              if (act === 'ENTRY') return { bg: '#e0e7ff', fg: '#3730a3', border: '#c7d2fe' };
              return { bg: '#e0f2fe', fg: '#075985', border: '#bae6fd' };
            };
            return (
              <div>
                <div className="sl-subbar no-print">
                  <button type="button" onClick={() => setActiveTab('home')} className="sl-btn" style={{ borderRadius: '999px', fontSize: '12.5px' }}>
                    {L.backToHub}
                  </button>
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    <button type="button" onClick={() => fetchActivityLogs()} className="sl-btn">
                      🔄 Refresh Logs
                    </button>
                    <button
                      type="button"
                      onClick={() => downloadCsvFile(
                        `shikshalite_log_status_${new Date().toISOString().slice(0, 10)}.csv`,
                        ['Log ID', 'Date', 'Time', 'Role', 'User', 'Action', 'Module', 'Class', 'Description'],
                        activityLogs.map((l) => [l.id, l.logged_date, l.logged_time, l.actor_role.toUpperCase(), l.actor_name, l.action_type, l.module, l.grade, l.description])
                      )}
                      className="sl-btn-primary"
                      style={{ background: '#0f172a' }}
                    >
                      ⬇ Export CSV
                    </button>
                  </div>
                </div>

                <div style={{ marginBottom: '16px' }}>
                  <h2 style={{ margin: 0, fontSize: '23px', fontWeight: 800 }}>📜 Log Status — Teacher &amp; Student Activity</h2>
                  <p style={{ margin: '4px 0 0', fontSize: '13px', color: '#64748b' }}>
                    Real-time audit log of all changes, entries, additions, and deletions made by Teachers and Students (accessible strictly to Administrators &amp; School Management)
                  </p>
                </div>

                {/* Summary KPI Strip */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(145px, 1fr))', gap: '10px', marginBottom: '16px' }}>
                  {[
                    { label: 'Total Tracked Logs', value: activityLogSummary.total, color: '#0f172a', bg: '#ffffff' },
                    { label: 'Teacher Actions', value: activityLogSummary.teacher_count, color: '#0369a1', bg: '#f0f9ff' },
                    { label: 'Student Actions', value: activityLogSummary.student_count, color: '#047857', bg: '#ecfdf5' },
                    { label: 'Additions', value: activityLogSummary.add_count, color: '#166534', bg: '#f0fdf4' },
                    { label: 'Changes / Entries', value: (activityLogSummary.update_count || 0) + (activityLogSummary.entry_count || 0), color: '#3730a3', bg: '#eef2ff' },
                    { label: 'Deletions', value: activityLogSummary.delete_count, color: '#b91c1c', bg: '#fef2f2' },
                  ].map((k) => (
                    <div key={k.label} className="sl-card" style={{ padding: '12px 14px', background: k.bg }}>
                      <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>{k.label}</div>
                      <div style={{ fontSize: '24px', fontWeight: 800, color: k.color, marginTop: '4px' }}>{num(k.value || 0)}</div>
                    </div>
                  ))}
                </div>

                {/* Filters */}
                <div className="sl-card" style={{ marginBottom: '16px', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '10px', alignItems: 'end' }}>
                  <label style={{ display: 'grid', gap: '4px', fontSize: '11.5px', fontWeight: 700, color: '#475569' }}>
                    Role
                    <select className="sl-input" value={logFilterRole} onChange={(e) => setLogFilterRole(e.target.value)}>
                      <option value="ALL">All (Teachers &amp; Students)</option>
                      <option value="teacher">Teachers Only</option>
                      <option value="student">Students Only</option>
                    </select>
                  </label>
                  <label style={{ display: 'grid', gap: '4px', fontSize: '11.5px', fontWeight: 700, color: '#475569' }}>
                    Action Type
                    <select className="sl-input" value={logFilterAction} onChange={(e) => setLogFilterAction(e.target.value)}>
                      <option value="ALL">All Actions</option>
                      <option value="ADD">Addition (ADD)</option>
                      <option value="UPDATE">Change (UPDATE)</option>
                      <option value="ENTRY">Entry (ENTRY)</option>
                      <option value="DELETE">Deletion (DELETE)</option>
                    </select>
                  </label>
                  <label style={{ display: 'grid', gap: '4px', fontSize: '11.5px', fontWeight: 700, color: '#475569' }}>
                    Module
                    <select className="sl-input" value={logFilterModule} onChange={(e) => setLogFilterModule(e.target.value)}>
                      <option value="ALL">All Modules</option>
                      {activityLogModules.map((m) => <option key={m} value={m}>{m}</option>)}
                    </select>
                  </label>
                  <label style={{ display: 'grid', gap: '4px', fontSize: '11.5px', fontWeight: 700, color: '#475569' }}>
                    From Date
                    <input type="date" className="sl-input" value={logFilterStartDate} onChange={(e) => setLogFilterStartDate(e.target.value)} />
                  </label>
                  <label style={{ display: 'grid', gap: '4px', fontSize: '11.5px', fontWeight: 700, color: '#475569' }}>
                    To Date
                    <input type="date" className="sl-input" value={logFilterEndDate} onChange={(e) => setLogFilterEndDate(e.target.value)} />
                  </label>
                  <label style={{ display: 'grid', gap: '4px', fontSize: '11.5px', fontWeight: 700, color: '#475569' }}>
                    Search Description / Name
                    <div style={{ display: 'flex', gap: '6px' }}>
                      <input
                        className="sl-input"
                        style={{ flex: 1, minWidth: 0 }}
                        placeholder="Student, teacher, change..."
                        value={logFilterSearch}
                        onChange={(e) => setLogFilterSearch(e.target.value)}
                        onKeyDown={(e) => { if (e.key === 'Enter') fetchActivityLogs({ search: e.target.value }); }}
                      />
                      <button type="button" onClick={() => fetchActivityLogs()} className="sl-btn-primary" style={{ padding: '7px 11px' }}>Go</button>
                    </div>
                  </label>
                </div>

                {/* Activity Logs Table */}
                <div className="sl-card" style={{ padding: 0, overflowX: 'auto' }}>
                  {loadingActivityLogs ? (
                    <div style={{ padding: '28px', textAlign: 'center', color: '#64748b', fontSize: '13.5px' }}>Loading activity logs…</div>
                  ) : activityLogs.length === 0 ? (
                    <div style={{ padding: '36px', textAlign: 'center', color: '#64748b', fontSize: '13.5px' }}>
                      No teacher or student activity logs recorded for the selected filters yet.
                    </div>
                  ) : (
                    <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '13px' }}>
                      <thead>
                        <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#475569', fontSize: '11.5px', textTransform: 'uppercase' }}>
                          <th style={{ padding: '11px 14px', whiteSpace: 'nowrap' }}>Date &amp; Time</th>
                          <th style={{ padding: '11px 14px' }}>User &amp; Role</th>
                          <th style={{ padding: '11px 14px' }}>Action</th>
                          <th style={{ padding: '11px 14px' }}>Module / Class</th>
                          <th style={{ padding: '11px 14px' }}>Description of Change</th>
                        </tr>
                      </thead>
                      <tbody>
                        {activityLogs.map((log) => {
                          const st = actionStyle(log.action_type);
                          const isTeacher = log.actor_role === 'teacher';
                          return (
                            <tr key={log.id} style={{ borderBottom: '1px solid #f1f5f9' }}>
                              <td style={{ padding: '11px 14px', whiteSpace: 'nowrap', fontFamily: 'monospace', fontSize: '12px' }}>
                                <div style={{ fontWeight: 700, color: '#0f172a' }}>{log.logged_date}</div>
                                <div style={{ color: '#64748b', fontSize: '11px' }}>{log.logged_time}</div>
                              </td>
                              <td style={{ padding: '11px 14px' }}>
                                <div style={{ fontWeight: 700, color: '#0f172a' }}>{log.actor_name || log.actor_role}</div>
                                <span style={{
                                  display: 'inline-block', marginTop: '3px', padding: '2px 7px', borderRadius: '999px',
                                  fontSize: '10.5px', fontWeight: 800, textTransform: 'uppercase',
                                  background: isTeacher ? '#e0f2fe' : '#d1fae5',
                                  color: isTeacher ? '#0369a1' : '#065f46',
                                }}>
                                  {isTeacher ? '👩‍🏫 Teacher' : '🎓 Student'}
                                </span>
                              </td>
                              <td style={{ padding: '11px 14px', whiteSpace: 'nowrap' }}>
                                <span style={{
                                  padding: '3px 9px', borderRadius: '999px', fontSize: '11px', fontWeight: 800,
                                  background: st.bg, color: st.fg, border: `1px solid ${st.border}`,
                                }}>
                                  {log.action_type}
                                </span>
                              </td>
                              <td style={{ padding: '11px 14px', whiteSpace: 'nowrap' }}>
                                <div style={{ fontWeight: 700, color: '#334155' }}>{log.module || 'General'}</div>
                                {log.grade && <div style={{ fontSize: '11px', color: '#64748b' }}>Class {log.grade}</div>}
                              </td>
                              <td style={{ padding: '11px 14px', color: '#1e293b', lineHeight: 1.45 }}>
                                {log.description}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>
            );
          })()}

        </main>
      </div>

      )}

      {/* Mobile Bottom Navigation Bar */}
      {isAppAccessGranted && (
      <nav className="sl-mobile-nav no-print">
        {navItems.slice(0, 5).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setActiveTab(item.id)}
            style={{
              flex: 1,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: '2px',
              border: 'none',
              background: 'transparent',
              cursor: 'pointer',
              color: activeTab === item.id ? '#16a34a' : '#64748b',
              fontSize: '10.5px',
              fontWeight: activeTab === item.id ? 700 : 600,
              padding: '4px 2px',
            }}
          >
            <span style={{ fontSize: '17px' }}>{item.emoji}</span>
            <span style={{ maxWidth: '68px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.label}</span>
          </button>
        ))}
      </nav>
      )}

      {/* ================= MODALS ================= */}
      {showAddDetailModal && (
        <div className="sl-modal-bg no-print" onClick={(e) => { if (e.target === e.currentTarget) setShowAddDetailModal(false); }}>
          <div className="sl-modal" style={{ maxWidth: '600px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <h3 style={{ margin: 0, fontSize: '19px', fontWeight: 800 }}>{L.addStudentDetailsTitle}</h3>
              <button type="button" onClick={() => setShowAddDetailModal(false)} style={{ border: 'none', background: 'transparent', fontSize: '18px', cursor: 'pointer' }}>✕</button>
            </div>
            <form onSubmit={handleCreateStudentDetails} style={{ display: 'grid', gap: '10px' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                <input className="sl-input" required placeholder={L.rollNoLabel} value={addDetailForm.roll_no} onChange={(e) => setAddDetailForm({ ...addDetailForm, roll_no: e.target.value })} />
                <select className="sl-input" value={addDetailForm.grade} onChange={(e) => setAddDetailForm({ ...addDetailForm, grade: e.target.value })}>
                  {classes.map((c) => <option key={c.label} value={c.label}>{L.classWord} {formatClassLabel(c.label, lang)}</option>)}
                </select>
              </div>
              <input className="sl-input" required placeholder={L.fullNameLabel} value={addDetailForm.full_name} onChange={(e) => setAddDetailForm({ ...addDetailForm, full_name: e.target.value })} />
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                <input className="sl-input" type="email" placeholder="Student Email (Login Username — optional auto)" value={addDetailForm.email} onChange={(e) => setAddDetailForm({ ...addDetailForm, email: e.target.value })} style={{ fontFamily: 'monospace' }} />
                <input className="sl-input" type="email" placeholder="Parent / Guardian Email (Recovery)" value={addDetailForm.parent_email} onChange={(e) => setAddDetailForm({ ...addDetailForm, parent_email: e.target.value })} style={{ fontFamily: 'monospace' }} />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                <label style={{ display: 'grid', gap: '3px', fontSize: '11.5px', fontWeight: 700, color: '#475569' }}>
                  {L.admissionDateLabel}
                  <input className="sl-input" type="date" value={addDetailForm.admission_date} onChange={(e) => setAddDetailForm({ ...addDetailForm, admission_date: e.target.value })} />
                </label>
                <label style={{ display: 'grid', gap: '3px', fontSize: '11.5px', fontWeight: 700, color: '#475569' }}>
                  {L.dobLabel}
                  <input className="sl-input" inputMode="numeric" maxLength={8} placeholder={L.dobPlaceholder} value={addDetailForm.dob} onChange={(e) => setAddDetailForm({ ...addDetailForm, dob: e.target.value.replace(/\D/g, '').slice(0, 8) })} style={{ fontFamily: 'monospace' }} />
                </label>
              </div>

              <div style={{ fontSize: '11.5px', fontWeight: 800, color: '#4f46e5', textTransform: 'uppercase', marginTop: '4px' }}>{L.sectionAddress}</div>
              <input className="sl-input" placeholder={L.addrLine1Placeholder} value={addDetailForm.address_line1} onChange={(e) => setAddDetailForm({ ...addDetailForm, address_line1: e.target.value })} />
              <input className="sl-input" placeholder={L.addrLine2Placeholder} value={addDetailForm.address_line2} onChange={(e) => setAddDetailForm({ ...addDetailForm, address_line2: e.target.value })} />
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 110px', gap: '8px' }}>
                <input className="sl-input" placeholder={L.cityPlaceholder} value={addDetailForm.city} onChange={(e) => setAddDetailForm({ ...addDetailForm, city: e.target.value })} />
                <input className="sl-input" placeholder={L.statePlaceholder} value={addDetailForm.state} onChange={(e) => setAddDetailForm({ ...addDetailForm, state: e.target.value })} />
                <input className="sl-input" inputMode="numeric" maxLength={6} placeholder={L.pincodeLabel} value={addDetailForm.pincode} onChange={(e) => setAddDetailForm({ ...addDetailForm, pincode: e.target.value.replace(/\D/g, '').slice(0, 6) })} style={{ fontFamily: 'monospace' }} />
              </div>

              <div style={{ fontSize: '11.5px', fontWeight: 800, color: '#4f46e5', textTransform: 'uppercase', marginTop: '4px' }}>{L.sectionParents}</div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '8px' }}>
                <input className="sl-input" placeholder={L.fatherNameLabel} value={addDetailForm.father_name} onChange={(e) => setAddDetailForm({ ...addDetailForm, father_name: e.target.value })} />
                <input className="sl-input" inputMode="numeric" placeholder={L.fatherPhoneLabel} value={addDetailForm.father_phone} onChange={(e) => setAddDetailForm({ ...addDetailForm, father_phone: e.target.value })} style={{ fontFamily: 'monospace' }} />
                <input className="sl-input" placeholder={L.fatherOccLabel} value={addDetailForm.father_occupation} onChange={(e) => setAddDetailForm({ ...addDetailForm, father_occupation: e.target.value })} />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '8px' }}>
                <input className="sl-input" placeholder={L.motherNameLabel} value={addDetailForm.mother_name} onChange={(e) => setAddDetailForm({ ...addDetailForm, mother_name: e.target.value })} />
                <input className="sl-input" inputMode="numeric" placeholder={L.motherPhoneLabel} value={addDetailForm.mother_phone} onChange={(e) => setAddDetailForm({ ...addDetailForm, mother_phone: e.target.value })} style={{ fontFamily: 'monospace' }} />
                <input className="sl-input" placeholder={L.motherOccLabel} value={addDetailForm.mother_occupation} onChange={(e) => setAddDetailForm({ ...addDetailForm, mother_occupation: e.target.value })} />
              </div>

              <div style={{ fontSize: '11.5px', fontWeight: 800, color: '#4f46e5', textTransform: 'uppercase', marginTop: '4px' }}>{L.sectionGuardian}</div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '8px' }}>
                <input className="sl-input" placeholder={L.guardianNameLabel} value={addDetailForm.guardian_name} onChange={(e) => setAddDetailForm({ ...addDetailForm, guardian_name: e.target.value })} />
                <input className="sl-input" placeholder={L.guardianRelPlaceholder} value={addDetailForm.guardian_relation} onChange={(e) => setAddDetailForm({ ...addDetailForm, guardian_relation: e.target.value })} />
                <input className="sl-input" inputMode="numeric" placeholder={L.guardianPhoneLabel} value={addDetailForm.guardian_phone} onChange={(e) => setAddDetailForm({ ...addDetailForm, guardian_phone: e.target.value })} style={{ fontFamily: 'monospace' }} />
              </div>

              <div style={{ fontSize: '11.5px', fontWeight: 800, color: '#4f46e5', textTransform: 'uppercase', marginTop: '4px' }}>{L.sectionCommute}</div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.3fr', gap: '8px' }}>
                <input className="sl-input" placeholder={L.commuteModePlaceholder} value={addDetailForm.commute_mode} onChange={(e) => setAddDetailForm({ ...addDetailForm, commute_mode: e.target.value })} />
                <input className="sl-input" placeholder={L.commuteDetailsPlaceholder} value={addDetailForm.commute_details} onChange={(e) => setAddDetailForm({ ...addDetailForm, commute_details: e.target.value })} />
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                {L.commutePresets.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setAddDetailForm({ ...addDetailForm, commute_mode: preset })}
                    style={{
                      padding: '3px 9px', borderRadius: '999px', fontSize: '11px', fontWeight: 700, cursor: 'pointer',
                      border: addDetailForm.commute_mode === preset ? '1px solid #4f46e5' : '1px solid #cbd5e1',
                      background: addDetailForm.commute_mode === preset ? '#eef2ff' : '#fff',
                      color: addDetailForm.commute_mode === preset ? '#3730a3' : '#475569',
                    }}
                  >
                    {preset}
                  </button>
                ))}
              </div>

              {addDetailError && <p style={{ color: '#dc2626', fontSize: '12.5px', fontWeight: 700, margin: 0 }}>{addDetailError}</p>}

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '6px' }}>
                <button type="button" onClick={() => setShowAddDetailModal(false)} className="sl-btn">{L.cancel}</button>
                <button type="submit" disabled={savingNewDetail} className="sl-btn-primary">
                  {savingNewDetail ? L.saving : L.saveDetailsBtn}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {waAlertStudent && (() => {
        const alertInfo = resolveStudentAlertContacts(waAlertStudent, L);
        return (
          <div className="sl-modal-bg no-print" onClick={(e) => { if (e.target === e.currentTarget) setWaAlertStudent(null); }}>
            <div className="sl-modal" style={{ maxWidth: '520px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 800, color: '#047857' }}>{L.waModalTitle}</h3>
                  <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>{L.waModalSubtitle}</div>
                </div>
                <button type="button" onClick={() => setWaAlertStudent(null)} style={{ border: 'none', background: 'transparent', fontSize: '18px', cursor: 'pointer' }}>✕</button>
              </div>

              <div style={{ padding: '10px 12px', borderRadius: '10px', background: '#f8fafc', border: '1px solid #e2e8f0', marginBottom: '12px', fontSize: '13px' }}>
                <strong>{waAlertStudent.full_name}</strong> ({L.classWord} {formatClassLabel(waAlertStudent.grade || activeGrade, lang)} • {L.rollHash(num(waAlertStudent.roll_no))}) —{' '}
                <span style={{ fontWeight: 800, color: normalizeStatus(waAlertStudent.status) === 'ABSENT' ? '#dc2626' : '#d97706' }}>
                  {statusLabel(waAlertStudent.status)}
                </span>
              </div>

              {alertInfo.recipients.length === 0 ? (
                <div style={{ padding: '14px', borderRadius: '12px', background: '#fffbeb', border: '1px solid #fde68a', color: '#92400e', fontSize: '13px', marginBottom: '12px' }}>
                  <p style={{ margin: '0 0 10px', fontWeight: 600 }}>{L.waNoContactsMsg}</p>
                  <button
                    type="button"
                    onClick={() => {
                      const targetId = waAlertStudent.id;
                      setWaAlertStudent(null);
                      setSelectedDetailStuId(targetId);
                      setActiveTab('details');
                    }}
                    className="sl-btn-primary"
                  >
                    {L.waOpenDetailsBtn}
                  </button>
                </div>
              ) : (
                <>
                  <div style={{ marginBottom: '12px' }}>
                    <div style={{ fontSize: '11.5px', fontWeight: 800, color: '#475569', textTransform: 'uppercase', marginBottom: '6px' }}>
                      {L.waRecipientsLabel}
                    </div>
                    <div style={{ display: 'grid', gap: '8px' }}>
                      {alertInfo.recipients.map((rec) => (
                        <div key={rec.key} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', padding: '10px 12px', borderRadius: '10px', background: '#f0fdf4', border: '1px solid #bbf7d0' }}>
                          <div>
                            <div style={{ fontSize: '11px', fontWeight: 800, color: '#047857', textTransform: 'uppercase' }}>{rec.roleLabel}</div>
                            <div style={{ fontWeight: 700, fontSize: '13.5px', color: '#0f172a' }}>{rec.name}</div>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            {waOpenedKeys[rec.key] && (
                              <span style={{ fontSize: '11px', fontWeight: 800, color: '#15803d', background: '#dcfce7', padding: '2px 7px', borderRadius: '999px' }}>
                                {L.waOpenedTag}
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => launchWaForRecipient(rec, waDraftMsg)}
                              style={{ padding: '6px 11px', borderRadius: '8px', border: 'none', background: '#25d366', color: '#fff', fontSize: '12px', fontWeight: 700, cursor: 'pointer' }}
                            >
                              {L.waSendToRecipient(rec.roleLabel)}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {alertInfo.guardianFallback && (
                    <div style={{ marginBottom: '12px', padding: '9px 12px', borderRadius: '10px', background: '#f8fafc', border: '1px solid #e2e8f0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                      <div>
                        <div style={{ fontSize: '10.5px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>{L.waOptionalGuardianLabel}</div>
                        <div style={{ fontWeight: 700, fontSize: '13px' }}>{alertInfo.guardianFallback.roleLabel}: {alertInfo.guardianFallback.name}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => launchWaForRecipient(alertInfo.guardianFallback, waDraftMsg)}
                        className="sl-btn"
                        style={{ padding: '5px 10px', fontSize: '12px', color: '#047857', borderColor: '#a7f3d0', background: '#ecfdf5' }}
                      >
                        {L.waSendToRecipient(alertInfo.guardianFallback.roleLabel)}
                      </button>
                    </div>
                  )}

                  <label style={{ display: 'block', fontSize: '12px', fontWeight: 700, color: '#475569', marginBottom: '12px' }}>
                    {L.waMessageLabel}
                    <textarea
                      rows={4}
                      value={waDraftMsg}
                      onChange={(e) => setWaDraftMsg(e.target.value)}
                      className="sl-input"
                      style={{ width: '100%', marginTop: '5px', fontFamily: 'inherit' }}
                    />
                  </label>

                  {alertInfo.recipients.length > 1 && (
                    <p style={{ fontSize: '11.5px', color: '#64748b', margin: '0 0 10px' }}>{L.waPopupHint}</p>
                  )}

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(waDraftMsg);
                        alert(L.waCopiedMsg);
                      }}
                      className="sl-btn"
                    >
                      {L.waCopyMessageBtn}
                    </button>
                    <div style={{ display: 'flex', gap: '8px' }}>
                      <button type="button" onClick={() => setWaAlertStudent(null)} className="sl-btn">{L.cancel}</button>
                      {alertInfo.recipients.length > 1 ? (
                        <button
                          type="button"
                          onClick={() => launchWaForAll(alertInfo.recipients, waDraftMsg)}
                          style={{ padding: '8px 14px', borderRadius: '9px', border: 'none', background: '#16a34a', color: '#fff', fontSize: '13px', fontWeight: 700, cursor: 'pointer' }}
                        >
                          {L.waSendBothParentsBtn}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => launchWaForRecipient(alertInfo.recipients[0], waDraftMsg)}
                          style={{ padding: '8px 14px', borderRadius: '9px', border: 'none', background: '#16a34a', color: '#fff', fontSize: '13px', fontWeight: 700, cursor: 'pointer' }}
                        >
                          {L.waSendToRecipient(alertInfo.recipients[0].roleLabel)}
                        </button>
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        );
      })()}

      {editingStudent && (
        <div className="sl-modal-bg" onClick={(e) => { if (e.target === e.currentTarget) setEditingStudent(null); }}>
          <div className="sl-modal" style={{ maxWidth: '580px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <h3 style={{ margin: 0, fontSize: '19px', fontWeight: 800 }}>{L.editStudentTitle}</h3>
              <button type="button" onClick={() => setEditingStudent(null)} style={{ border: 'none', background: 'transparent', fontSize: '18px', cursor: 'pointer' }}>✕</button>
            </div>
            <form onSubmit={handleSaveStudentEdit} style={{ display: 'grid', gap: '10px' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                <input className="sl-input" required placeholder={L.rollNoLabel} value={editForm.roll_no} onChange={(e) => setEditForm({ ...editForm, roll_no: e.target.value })} />
                <select className="sl-input" value={editForm.grade} onChange={(e) => setEditForm({ ...editForm, grade: e.target.value })}>
                  {classes.map((c) => <option key={c.label} value={c.label}>{L.classWord} {formatClassLabel(c.label, lang)}</option>)}
                </select>
              </div>
              <input className="sl-input" required placeholder={L.fullNameLabel} value={editForm.full_name} onChange={(e) => setEditForm({ ...editForm, full_name: e.target.value })} />
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                <input className="sl-input" type="email" placeholder="Student Email (Login Username)" value={editForm.email} onChange={(e) => setEditForm({ ...editForm, email: e.target.value })} style={{ fontFamily: 'monospace' }} />
                <input className="sl-input" type="email" placeholder="Parent / Guardian Email (Recovery)" value={editForm.parent_email} onChange={(e) => setEditForm({ ...editForm, parent_email: e.target.value })} style={{ fontFamily: 'monospace' }} />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                <label style={{ display: 'grid', gap: '3px', fontSize: '11.5px', fontWeight: 700, color: '#475569' }}>
                  {L.admissionDateLabel}
                  <input className="sl-input" type="date" value={editForm.admission_date} onChange={(e) => setEditForm({ ...editForm, admission_date: e.target.value })} />
                </label>
                <label style={{ display: 'grid', gap: '3px', fontSize: '11.5px', fontWeight: 700, color: '#475569' }}>
                  {L.dobLabel}
                  <input className="sl-input" inputMode="numeric" maxLength={8} placeholder={L.dobPlaceholder} value={editForm.dob} onChange={(e) => setEditForm({ ...editForm, dob: e.target.value.replace(/\D/g, '').slice(0, 8) })} style={{ fontFamily: 'monospace' }} />
                </label>
              </div>

              <div style={{ fontSize: '11.5px', fontWeight: 800, color: '#4f46e5', textTransform: 'uppercase', marginTop: '4px' }}>{L.sectionAddress}</div>
              <input className="sl-input" placeholder={L.addrLine1Placeholder} value={editForm.address_line1} onChange={(e) => setEditForm({ ...editForm, address_line1: e.target.value })} />
              <input className="sl-input" placeholder={L.addrLine2Placeholder} value={editForm.address_line2} onChange={(e) => setEditForm({ ...editForm, address_line2: e.target.value })} />
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 110px', gap: '8px' }}>
                <input className="sl-input" placeholder={L.cityPlaceholder} value={editForm.city} onChange={(e) => setEditForm({ ...editForm, city: e.target.value })} />
                <input className="sl-input" placeholder={L.statePlaceholder} value={editForm.state} onChange={(e) => setEditForm({ ...editForm, state: e.target.value })} />
                <input className="sl-input" inputMode="numeric" maxLength={6} placeholder={L.pincodeLabel} value={editForm.pincode} onChange={(e) => setEditForm({ ...editForm, pincode: e.target.value.replace(/\D/g, '').slice(0, 6) })} style={{ fontFamily: 'monospace' }} />
              </div>

              <div style={{ fontSize: '11.5px', fontWeight: 800, color: '#4f46e5', textTransform: 'uppercase', marginTop: '4px' }}>{L.sectionParents}</div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                <input className="sl-input" placeholder={L.fatherNameLabel} value={editForm.father_name} onChange={(e) => setEditForm({ ...editForm, father_name: e.target.value })} />
                <input className="sl-input" inputMode="numeric" placeholder={L.fatherPhoneLabel} value={editForm.father_phone} onChange={(e) => setEditForm({ ...editForm, father_phone: e.target.value })} style={{ fontFamily: 'monospace' }} />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                <input className="sl-input" placeholder={L.motherNameLabel} value={editForm.mother_name} onChange={(e) => setEditForm({ ...editForm, mother_name: e.target.value })} />
                <input className="sl-input" inputMode="numeric" placeholder={L.motherPhoneLabel} value={editForm.mother_phone} onChange={(e) => setEditForm({ ...editForm, mother_phone: e.target.value })} style={{ fontFamily: 'monospace' }} />
              </div>

              <div style={{ fontSize: '11.5px', fontWeight: 800, color: '#4f46e5', textTransform: 'uppercase', marginTop: '4px' }}>{L.sectionGuardian}</div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '8px' }}>
                <input className="sl-input" placeholder={L.guardianNameLabel} value={editForm.guardian_name} onChange={(e) => setEditForm({ ...editForm, guardian_name: e.target.value })} />
                <input className="sl-input" placeholder={L.guardianRelPlaceholder} value={editForm.guardian_relation} onChange={(e) => setEditForm({ ...editForm, guardian_relation: e.target.value })} />
                <input className="sl-input" inputMode="numeric" placeholder={L.guardianPhoneLabel} value={editForm.guardian_phone} onChange={(e) => setEditForm({ ...editForm, guardian_phone: e.target.value })} style={{ fontFamily: 'monospace' }} />
              </div>

              <div style={{ fontSize: '11.5px', fontWeight: 800, color: '#4f46e5', textTransform: 'uppercase', marginTop: '4px' }}>{L.sectionCommute}</div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.3fr', gap: '8px' }}>
                <input className="sl-input" placeholder={L.commuteModePlaceholder} value={editForm.commute_mode} onChange={(e) => setEditForm({ ...editForm, commute_mode: e.target.value })} />
                <input className="sl-input" placeholder={L.commuteDetailsPlaceholder} value={editForm.commute_details} onChange={(e) => setEditForm({ ...editForm, commute_details: e.target.value })} />
              </div>

              {editError && <p style={{ color: '#dc2626', fontSize: '12.5px', fontWeight: 700, margin: 0 }}>{editError}</p>}

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '6px' }}>
                <button type="button" onClick={() => setEditingStudent(null)} className="sl-btn">{L.cancel}</button>
                <button type="submit" className="sl-btn-primary">{L.saveChanges}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showClassModal && (
        <div className="sl-modal-bg" onClick={(e) => { if (e.target === e.currentTarget) setShowClassModal(false); }}>
          <div className="sl-modal" style={{ maxWidth: '460px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 800 }}>{L.manageClassesTitle}</h3>
              <button type="button" onClick={() => setShowClassModal(false)} style={{ border: 'none', background: 'transparent', fontSize: '18px', cursor: 'pointer' }}>✕</button>
            </div>
            <form onSubmit={handleAddClass} style={{ display: 'grid', gridTemplateColumns: '115px 1fr auto', gap: '8px', marginBottom: '10px' }}>
              <select className="sl-input" value={newGradeNum} onChange={(e) => setNewGradeNum(Number(e.target.value))}>
                {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
                  <option key={n} value={n}>{L.classWord} {num(n)}</option>
                ))}
              </select>
              <input className="sl-input" placeholder={L.sectionPlaceholder} value={newSection} onChange={(e) => setNewSection(e.target.value)} />
              <button type="submit" className="sl-btn-primary">{L.add}</button>
            </form>
            {classError && <p style={{ color: '#dc2626', fontSize: '12.5px', fontWeight: 600, margin: '0 0 8px' }}>{classError}</p>}
            <div style={{ maxHeight: '260px', overflowY: 'auto', border: '1px solid #e2e8f0', borderRadius: '10px' }}>
              {classes.map((c) => (
                <div key={c.label} style={{ padding: '8px 12px', borderBottom: '1px solid #f1f5f9', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <button type="button" onClick={() => { setActiveGrade(c.label); setShowClassModal(false); }} style={{ border: 'none', background: 'transparent', fontWeight: c.label === activeGrade ? 800 : 500, cursor: 'pointer', fontSize: '13.5px' }}>
                    {L.classWord} {formatClassLabel(c.label, lang)} {c.label === activeGrade ? L.activeTag : ''}
                  </button>
                  {c.id && <button type="button" onClick={() => handleDeleteClass(c)} className="sl-btn-danger">{L.remove}</button>}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {showTestModal && (
        <div className="sl-modal-bg" onClick={(e) => { if (e.target === e.currentTarget) setShowTestModal(false); }}>
          <div className="sl-modal" style={{ maxWidth: '480px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 800 }}>{L.manageTestsTitle(displayGrade)}</h3>
              <button type="button" onClick={() => setShowTestModal(false)} style={{ border: 'none', background: 'transparent', fontSize: '18px', cursor: 'pointer' }}>✕</button>
            </div>
            <form onSubmit={handleCreateTest} style={{ display: 'grid', gridTemplateColumns: '1fr 130px auto', gap: '8px', marginBottom: '10px' }}>
              <input className="sl-input" placeholder={L.testNamePlaceholder} value={newTestName} onChange={(e) => setNewTestName(e.target.value)} />
              <input className="sl-input" type="date" value={newTestDate} onChange={(e) => setNewTestDate(e.target.value)} />
              <button type="submit" className="sl-btn-primary">{L.add}</button>
            </form>
            {testError && <p style={{ color: '#dc2626', fontSize: '12.5px', fontWeight: 600 }}>{testError}</p>}
            <div style={{ maxHeight: '260px', overflowY: 'auto', border: '1px solid #e2e8f0', borderRadius: '10px' }}>
              {tests.map((t) => (
                <div key={t.id} style={{ padding: '9px 12px', borderBottom: '1px solid #f1f5f9', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div><strong>{formatTestName(t.name, lang)}</strong> {t.test_date && <span style={{ fontSize: '12px', color: '#64748b' }}>({num(t.test_date)})</span>}</div>
                  <div style={{ display: 'flex', gap: '6px' }}>
                    <button type="button" onClick={() => handleRenameTest(t)} className="sl-btn" style={{ padding: '4px 9px', fontSize: '12px' }}>{L.edit}</button>
                    <button type="button" onClick={() => handleDeleteTest(t)} className="sl-btn-danger">{L.delete}</button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {showSubjectModal && (
        <div className="sl-modal-bg" onClick={(e) => { if (e.target === e.currentTarget) setShowSubjectModal(false); }}>
          <div className="sl-modal" style={{ maxWidth: '480px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 800 }}>{L.manageSubjectsTitle(displayGrade)}</h3>
              <button type="button" onClick={() => setShowSubjectModal(false)} style={{ border: 'none', background: 'transparent', fontSize: '18px', cursor: 'pointer' }}>✕</button>
            </div>
            <form onSubmit={handleCreateSubject} style={{ display: 'grid', gridTemplateColumns: '1fr 100px auto', gap: '8px', marginBottom: '10px' }}>
              <input className="sl-input" placeholder={L.subjectNamePlaceholder} value={newSubName} onChange={(e) => setNewSubName(e.target.value)} />
              <input className="sl-input" type="number" min="1" step="any" placeholder={L.totalShortPlaceholder} value={newSubTotal} onChange={(e) => setNewSubTotal(e.target.value)} />
              <button type="submit" className="sl-btn-primary">{L.add}</button>
            </form>
            {subError && <p style={{ color: '#dc2626', fontSize: '12.5px', fontWeight: 600 }}>{subError}</p>}
            <div style={{ maxHeight: '260px', overflowY: 'auto', border: '1px solid #e2e8f0', borderRadius: '10px' }}>
              {subjects.map((sub) => (
                <div key={sub.id} style={{ padding: '9px 12px', borderBottom: '1px solid #f1f5f9', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div><strong>{formatSubjectName(sub.name, lang)}</strong> <span style={{ fontSize: '12px', color: '#64748b' }}>{L.totalBracket(num(sub.default_total_marks))}</span></div>
                  <div style={{ display: 'flex', gap: '6px' }}>
                    <button type="button" onClick={() => handleEditSubject(sub)} className="sl-btn" style={{ padding: '4px 9px', fontSize: '12px' }}>{L.edit}</button>
                    <button type="button" onClick={() => handleDeleteSubject(sub)} className="sl-btn-danger">{L.delete}</button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {showFeeStructureModal && (
        <div className="sl-modal-bg no-print" onClick={(e) => { if (e.target === e.currentTarget) setShowFeeStructureModal(false); }}>
          <div className="sl-modal" style={{ maxWidth: '600px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 800 }}>{L.feeStructureModalTitle(activeSchoolShort)}</h3>
              <button type="button" onClick={() => setShowFeeStructureModal(false)} style={{ border: 'none', background: 'transparent', fontSize: '18px', cursor: 'pointer' }}>✕</button>
            </div>
            <form onSubmit={handleAddFeeHead} style={{ display: 'grid', gap: '8px', marginBottom: '12px', padding: '12px', borderRadius: '12px', background: '#f8fafc', border: '1px solid #e2e8f0' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 120px', gap: '8px' }}>
                <input className="sl-input" placeholder={L.feeHeadNamePlaceholder} value={newFeeName} onChange={(e) => setNewFeeName(e.target.value)} />
                <input className="sl-input" type="number" min="0" step="any" placeholder={L.feeAmountPlaceholder} value={newFeeAmount} onChange={(e) => setNewFeeAmount(e.target.value)} />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr auto', gap: '8px', alignItems: 'center' }}>
                <select className="sl-input" value={newFeeFreq} onChange={(e) => setNewFeeFreq(e.target.value)}>
                  <option value="MONTHLY">{L.feeFreqMonthly}</option>
                  <option value="QUARTERLY">{L.feeFreqQuarterly}</option>
                  <option value="TERM">{L.feeFreqTerm}</option>
                  <option value="ANNUAL">{L.feeFreqAnnual}</option>
                  <option value="ONE_TIME">{L.feeFreqOneTime}</option>
                </select>
                <select className="sl-input" value={newFeeScope} onChange={(e) => setNewFeeScope(e.target.value)}>
                  <option value="ALL">{L.feeAppliesToAll}</option>
                  <option value="CLASS">{L.feeAppliesToCurr(displayGrade)}</option>
                </select>
                <select className="sl-input" value={newFeeMandatory ? 'MANDATORY' : 'OPTIONAL'} onChange={(e) => setNewFeeMandatory(e.target.value === 'MANDATORY')}>
                  <option value="MANDATORY">{L.feeMandatory}</option>
                  <option value="OPTIONAL">{L.feeOptional}</option>
                </select>
                <button type="submit" className="sl-btn-primary">{L.add}</button>
              </div>
              {feeStructError && <p style={{ color: '#dc2626', fontSize: '12.5px', fontWeight: 700, margin: 0 }}>{feeStructError}</p>}
            </form>

            <div style={{ maxHeight: '300px', overflowY: 'auto', border: '1px solid #e2e8f0', borderRadius: '10px' }}>
              {feeStructure.length === 0 ? (
                <div style={{ padding: '20px', textAlign: 'center', fontSize: '13px', color: '#64748b' }}>{L.feeNoHeadsYet}</div>
              ) : feeStructure.map((item) => (
                <div key={item.id} style={{ padding: '10px 12px', borderBottom: '1px solid #f1f5f9', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <div>
                    <strong style={{ fontSize: '13.5px' }}>{item.name}</strong>{' '}
                    <span style={{ fontWeight: 800, color: '#0f766e' }}>₹{num(Number(item.amount || 0).toLocaleString('en-IN'))}</span>
                    <div style={{ fontSize: '11.5px', color: '#64748b', marginTop: '2px' }}>
                      {feeFreqLabel(item.frequency)} • {String(item.grade || 'ALL').toUpperCase() === 'ALL' ? L.feeScopeAll : L.feeScopeClass(formatClassLabel(item.grade, lang))} • {item.mandatory ? L.feeMandatory : L.feeOptional}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: '6px' }}>
                    <button type="button" onClick={() => handleToggleFeeMandatory(item)} className="sl-btn" style={{ padding: '4px 8px', fontSize: '11.5px' }}>
                      {item.mandatory ? L.feeOptional : L.feeMandatory}
                    </button>
                    <button type="button" onClick={() => handleEditFeeHead(item)} className="sl-btn" style={{ padding: '4px 9px', fontSize: '12px' }}>{L.edit}</button>
                    <button type="button" onClick={() => handleDeleteFeeHead(item)} className="sl-btn-danger">{L.delete}</button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {payingStudent && (() => {
        const existingInfo = getStudentFeeInfo(payingStudent);
        const selectedTotal = applicableFeeHeads
          .filter((h) => paySelectedIds.includes(h.id))
          .reduce((acc, h) => acc + Number(h.amount || 0), 0);
        const currentBal = Math.max(0, Math.round((selectedTotal - existingInfo.paidAmount) * 100) / 100);
        const payingNowVal = payWaiver ? 0 : Math.max(0, parseFloat(payAmount) || 0);
        const newBalAfter = payWaiver ? 0 : Math.max(0, Math.round((selectedTotal - (existingInfo.paidAmount + payingNowVal)) * 100) / 100);
        return (
          <div className="sl-modal-bg no-print" onClick={(e) => { if (e.target === e.currentTarget) setPayingStudent(null); }}>
            <div className="sl-modal" style={{ maxWidth: '540px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 800 }}>{L.recordPayModalTitle}</h3>
                  <div style={{ fontSize: '12.5px', color: '#64748b', marginTop: '2px' }}>
                    {L.rollHash(num(payingStudent.roll_no))} — {payingStudent.full_name} ({L.classWord} {displayGrade})
                  </div>
                </div>
                <button type="button" onClick={() => setPayingStudent(null)} style={{ border: 'none', background: 'transparent', fontSize: '18px', cursor: 'pointer' }}>✕</button>
              </div>
              <form onSubmit={handleConfirmPayment} style={{ display: 'grid', gap: '12px' }}>
                {applicableFeeHeads.length > 0 && (
                  <div style={{ padding: '10px 12px', borderRadius: '10px', background: '#f8fafc', border: '1px solid #e2e8f0' }}>
                    <div style={{ fontSize: '11.5px', fontWeight: 800, color: '#475569', textTransform: 'uppercase', marginBottom: '7px' }}>{L.selectFeeHeadsLabel}</div>
                    <div style={{ display: 'grid', gap: '6px', maxHeight: '160px', overflowY: 'auto' }}>
                      {applicableFeeHeads.map((head) => (
                        <label key={head.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '13px', cursor: 'pointer' }}>
                          <span style={{ display: 'flex', alignItems: 'center', gap: '7px' }}>
                            <input
                              type="checkbox"
                              checked={paySelectedIds.includes(head.id)}
                              disabled={payWaiver}
                              onChange={() => togglePayHeadId(head.id)}
                            />
                            <strong>{head.name}</strong>
                            <span style={{ fontSize: '11px', color: '#64748b' }}>({feeFreqLabel(head.frequency)})</span>
                          </span>
                          <span style={{ fontWeight: 700, color: '#0f766e' }}>₹{num(Number(head.amount || 0).toLocaleString('en-IN'))}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                )}

                {!payWaiver && (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px', padding: '10px 12px', borderRadius: '10px', background: '#f0fdfa', border: '1px solid #99f6e4', fontSize: '12px' }}>
                    <div>
                      <div style={{ color: '#0f766e', fontWeight: 700 }}>{L.selectedFeeTotalLabel}</div>
                      <div style={{ fontSize: '16px', fontWeight: 800, color: '#0f172a' }}>₹{num(selectedTotal.toLocaleString('en-IN'))}</div>
                    </div>
                    <div>
                      <div style={{ color: '#047857', fontWeight: 700 }}>{L.alreadyPaidLabel}</div>
                      <div style={{ fontSize: '16px', fontWeight: 800, color: '#047857' }}>₹{num(existingInfo.paidAmount.toLocaleString('en-IN'))}</div>
                    </div>
                    <div>
                      <div style={{ color: '#b45309', fontWeight: 700 }}>{L.currentBalanceLabel}</div>
                      <div style={{ fontSize: '16px', fontWeight: 800, color: '#b45309' }}>₹{num(currentBal.toLocaleString('en-IN'))}</div>
                    </div>
                  </div>
                )}

                <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', fontWeight: 700, color: '#3730a3', background: '#eef2ff', padding: '9px 12px', borderRadius: '10px', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={payWaiver}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setPayWaiver(checked);
                      if (checked) setPayAmount('0');
                      else setPayAmount(String(currentBal));
                    }}
                  />
                  <span>{L.waiverToggleLabel}</span>
                </label>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                  <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                    {L.payingNowLabel}
                    <input className="sl-input" type="number" min="0" step="any" disabled={payWaiver} value={payAmount} onChange={(e) => setPayAmount(e.target.value)} style={{ fontWeight: 800 }} />
                  </label>
                  <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                    {L.billingCycleLabel}
                    <input className="sl-input" placeholder={L.billingCyclePlaceholder} value={payCycle} onChange={(e) => setPayCycle(e.target.value)} />
                  </label>
                </div>

                {!payWaiver && (
                  <div style={{ padding: '8px 12px', borderRadius: '9px', background: newBalAfter === 0 ? '#dcfce7' : '#fef3c7', color: newBalAfter === 0 ? '#166534' : '#92400e', fontSize: '12.5px', fontWeight: 800, display: 'flex', justifyContent: 'space-between' }}>
                    <span>{L.newBalanceAfterLabel}:</span>
                    <span>₹{num(newBalAfter.toLocaleString('en-IN'))} {newBalAfter === 0 ? '(PAID)' : payingNowVal > 0 ? '(PARTIAL)' : '(PENDING)'}</span>
                  </div>
                )}

                {!payWaiver && payingNowVal > 0 && (
                  <>
                    <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                      {L.paymentModeLabel}
                      <select className="sl-input" value={payMode} onChange={(e) => setPayMode(e.target.value)}>
                        <option value="UPI">{L.modeUpi}</option>
                        <option value="CASH">{L.modeCash}</option>
                        <option value="BANK">{L.modeBank}</option>
                      </select>
                    </label>
                    {payMode !== 'CASH' && (
                      <label style={{ display: 'grid', gap: '4px', fontSize: '12px', fontWeight: 700, color: '#475569' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span>{L.upiRefLabel}</span>
                          <button type="button" onClick={() => setPayUpiRef('UTR' + Math.floor(632900000000 + Math.random() * 99999999))} style={{ border: 'none', background: 'transparent', color: '#4f46e5', fontSize: '11.5px', fontWeight: 700, cursor: 'pointer' }}>
                            {L.useSampleUtr}
                          </button>
                        </div>
                        <input className="sl-input" value={payUpiRef} onChange={(e) => setPayUpiRef(e.target.value)} style={{ fontFamily: 'monospace' }} />
                      </label>
                    )}
                  </>
                )}

                {payError && <p style={{ color: '#dc2626', fontSize: '12.5px', fontWeight: 700, margin: 0 }}>{payError}</p>}

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '4px' }}>
                  <button type="button" onClick={() => setPayingStudent(null)} className="sl-btn">{L.cancel}</button>
                  <button type="submit" disabled={savingPayment} className="sl-btn-primary" style={{ background: !payWaiver && payingNowVal === 0 ? '#0f766e' : '#16a34a' }}>
                    {savingPayment ? L.saving : (!payWaiver && payingNowVal === 0 ? L.registerBalanceOnlyBtn : L.confirmPayBtn)}
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {receiptStudent && (() => {
        const info = getStudentFeeInfo(receiptStudent);
        return (
          <div className="sl-modal-bg" onClick={(e) => { if (e.target === e.currentTarget) setReceiptStudent(null); }}>
            <div className="sl-modal" style={{ maxWidth: '520px' }}>
              <div className="no-print" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 800 }}>{L.receiptModalTitle}</h3>
                <button type="button" onClick={() => setReceiptStudent(null)} style={{ border: 'none', background: 'transparent', fontSize: '18px', cursor: 'pointer' }}>✕</button>
              </div>
              <div style={{ border: '2px solid #0f172a', borderRadius: '12px', padding: '18px', background: '#fff' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', borderBottom: '2px dashed #cbd5e1', paddingBottom: '10px', gap: '10px' }}>
                  <div>
                    <div style={{ fontSize: '10.5px', fontWeight: 800, color: '#4f46e5', textTransform: 'uppercase' }}>{L.receiptModalTitle}</div>
                    <div style={{ fontSize: '16px', fontWeight: 800, marginTop: '2px' }}>{activeSchoolName}</div>
                    <div style={{ fontSize: '11.5px', color: '#64748b' }}>{L.udiseShort}: {num(activeSchool.udise)} {activeSchoolAddress ? `• ${activeSchoolAddress}` : ''}</div>
                  </div>
                  <div style={{ textAlign: 'right', fontSize: '12px' }}>
                    <div style={{ color: '#64748b', fontSize: '10.5px', fontWeight: 700 }}>{L.receiptNoLabel}</div>
                    <div style={{ fontFamily: 'monospace', fontWeight: 800 }}>{info.receiptNo || '—'}</div>
                    <div style={{ color: '#64748b' }}>{num(info.paidOn || '')}</div>
                  </div>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', padding: '12px 0', borderBottom: '1px solid #e2e8f0', fontSize: '12.5px' }}>
                  <div><span style={{ color: '#64748b' }}>{L.fieldStudentName}</span><div style={{ fontWeight: 800 }}>{receiptStudent.full_name}</div></div>
                  <div><span style={{ color: '#64748b' }}>{L.fieldClassRoll}</span><div style={{ fontWeight: 700 }}>{L.classWord} {formatClassLabel(receiptStudent.grade || activeGrade, lang)} • {L.rollHash(num(receiptStudent.roll_no))}</div></div>
                  <div><span style={{ color: '#64748b' }}>{L.paymentModeShort}</span><div style={{ fontWeight: 700 }}>{info.rteWaiver ? L.statusWaived : info.paymentMode}</div></div>
                  <div><span style={{ color: '#64748b' }}>{L.billingCycleLabel}</span><div style={{ fontWeight: 700 }}>{info.billingCycle || '—'}</div></div>
                </div>

                {info.items.length > 0 && (
                  <div style={{ padding: '10px 0', borderBottom: '1px solid #e2e8f0' }}>
                    <div style={{ fontSize: '11px', fontWeight: 800, color: '#64748b', textTransform: 'uppercase', marginBottom: '6px' }}>{L.itemizedBreakdownLabel}</div>
                    {info.items.map((it, idx) => (
                      <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12.5px', padding: '2px 0' }}>
                        <span>{it.name}</span>
                        <strong>₹{num(Number(it.amount || 0).toLocaleString('en-IN'))}</strong>
                      </div>
                    ))}
                  </div>
                )}

                <div style={{ display: 'grid', gap: '6px', marginTop: '12px', padding: '12px', borderRadius: '10px', background: '#f0fdf4', border: '1px solid #bbf7d0', fontSize: '13px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span style={{ color: '#334155', fontWeight: 600 }}>{L.totalFeeLabel}</span>
                    <strong>₹{num(info.totalFee.toLocaleString('en-IN'))}</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontWeight: 800, color: '#065f46' }}>{info.rteWaiver ? L.waivedLabel : L.amountPaidLabel}</span>
                    <span style={{ fontSize: '20px', fontWeight: 800, color: '#047857' }}>₹{num(info.paidAmount.toLocaleString('en-IN'))}</span>
                  </div>
                  {info.balanceDue > 0 && (
                    <div style={{ display: 'flex', justifyContent: 'space-between', color: '#b45309', fontWeight: 800, borderTop: '1px dashed #bbf7d0', paddingTop: '6px' }}>
                      <span>{L.balanceDueLabel}</span>
                      <span>₹{num(info.balanceDue.toLocaleString('en-IN'))}</span>
                    </div>
                  )}
                  {info.upiRef && <div style={{ fontFamily: 'monospace', fontSize: '11.5px', color: '#475569' }}>Ref / UTR: {info.upiRef}</div>}
                </div>
                {info.payments.length > 0 && (
                  <div style={{ marginTop: '10px', fontSize: '11.5px', color: '#475569' }}>
                    <div style={{ fontWeight: 800, textTransform: 'uppercase', marginBottom: '4px' }}>{L.paymentHistoryLabel}</div>
                    {info.payments.map((pm, idx) => (
                      <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', padding: '3px 0', borderBottom: '1px solid #f1f5f9' }}>
                        <span>{num(pm.paidOn)} • {pm.mode}{pm.upiRef ? ` (${pm.upiRef})` : ''}</span>
                        <strong>₹{num(Number(pm.amount || 0).toLocaleString('en-IN'))}</strong>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="no-print" style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '14px' }}>
                <button type="button" onClick={() => setReceiptStudent(null)} className="sl-btn">{L.done}</button>
                <button type="button" onClick={() => window.print()} className="sl-btn-primary">{L.printReceiptBtn}</button>
              </div>
            </div>
          </div>
        );
      })()}

      {upiSlipStudent && (() => {
        const info = getStudentFeeInfo(upiSlipStudent);
        const upiUri = buildUpiUriForStudent(upiSlipStudent);
        const dueAmt = info.balanceDue > 0 ? info.balanceDue : info.totalFee;
        const feeWaMsg = `Namaskara! Fee Slip from ${activeSchoolShort} for ${upiSlipStudent.full_name} (Class ${displayGrade}, Roll #${upiSlipStudent.roll_no}): Balance Due ₹${dueAmt.toLocaleString('en-IN')} (Total ₹${info.totalFee.toLocaleString('en-IN')}, Paid ₹${info.paidAmount.toLocaleString('en-IN')}). Pay with ₹0 extra fee via UPI ID: ${activeSchool.upi_id || 'School Office'} (Ref: Roll ${upiSlipStudent.roll_no} ${upiSlipStudent.full_name}).`;
        return (
          <div className="sl-modal-bg" onClick={(e) => { if (e.target === e.currentTarget) setUpiSlipStudent(null); }}>
            <div className="sl-modal" style={{ maxWidth: '460px' }}>
              <div className="no-print" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 800, color: '#0f766e' }}>{L.upiSlipModalTitle}</h3>
                  <div style={{ fontSize: '12px', color: '#64748b' }}>{L.upiSlipSub}</div>
                </div>
                <button type="button" onClick={() => setUpiSlipStudent(null)} style={{ border: 'none', background: 'transparent', fontSize: '18px', cursor: 'pointer' }}>✕</button>
              </div>
              <div style={{ border: '2px solid #0f766e', borderRadius: '14px', padding: '16px', textAlign: 'center', background: '#fff' }}>
                <div style={{ fontWeight: 800, fontSize: '16px' }}>{activeSchoolName}</div>
                <div style={{ fontSize: '12.5px', color: '#475569', marginTop: '2px' }}>
                  {upiSlipStudent.full_name} • Class {displayGrade} • Roll #{num(upiSlipStudent.roll_no)}
                </div>
                <div style={{ fontSize: '28px', fontWeight: 800, color: '#0f766e', margin: '8px 0' }}>
                  ₹{num(info.amount.toLocaleString('en-IN'))}
                </div>
                {upiUri ? (
                  <>
                    <img src={qrToSvgDataUrl(upiUri)} alt="UPI Payment QR" style={{ width: '188px', height: '188px', margin: '4px auto', display: 'block', border: '1px solid #e2e8f0', borderRadius: '10px' }} />
                    <div style={{ fontSize: '12px', fontFamily: 'monospace', fontWeight: 700, color: '#0f172a', marginTop: '6px' }}>{activeSchool.upi_id}</div>
                    <div style={{ fontSize: '11.5px', color: '#64748b', marginTop: '2px' }}>{L.upiScanNote}</div>
                  </>
                ) : (
                  <p style={{ fontSize: '12.5px', color: '#b45309', background: '#fffbeb', padding: '10px', borderRadius: '9px' }}>{L.upiNoIdWarning}</p>
                )}
              </div>
              <div className="no-print" style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', marginTop: '14px' }}>
                {canFeature('whatsapp_alerts') ? (
                  <button type="button" onClick={() => { const target = upiSlipStudent; setUpiSlipStudent(null); openCustomWhatsAppForStudent(target, feeWaMsg); }} style={{ padding: '8px 12px', borderRadius: '9px', border: 'none', background: '#25d366', color: '#fff', fontSize: '12.5px', fontWeight: 700, cursor: 'pointer' }}>
                    {L.upiSendWaReminder}
                  </button>
                ) : <span />}
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button type="button" onClick={() => setUpiSlipStudent(null)} className="sl-btn">{L.done}</button>
                  <button type="button" onClick={() => window.print()} className="sl-btn-primary">🖨️ Print</button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {showDpdpAuditModal && (
        <div className="sl-modal-bg no-print" onClick={(e) => { if (e.target === e.currentTarget) setShowDpdpAuditModal(false); }}>
          <div className="sl-modal" style={{ maxWidth: '540px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <h3 style={{ margin: 0, fontSize: '17px', fontWeight: 800, color: '#166534' }}>🛡️ {L.dpdpAuditModalTitle}</h3>
              <button type="button" onClick={() => setShowDpdpAuditModal(false)} style={{ border: 'none', background: 'transparent', fontSize: '18px', cursor: 'pointer' }}>✕</button>
            </div>
            <div style={{ maxHeight: '340px', overflowY: 'auto', border: '1px solid #e2e8f0', borderRadius: '10px' }}>
              {dpdpAuditLogs.length === 0 ? (
                <div style={{ padding: '20px', textAlign: 'center', fontSize: '13px', color: '#64748b' }}>No DPDP consent or erasure audit events logged yet.</div>
              ) : dpdpAuditLogs.map((ev) => (
                <div key={ev.id} style={{ padding: '10px 12px', borderBottom: '1px solid #f1f5f9', fontSize: '12.5px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '2px' }}>
                    <span style={{ fontWeight: 800, color: ev.action === 'DATA_ERASED' ? '#dc2626' : '#15803d' }}>{ev.action}</span>
                    <span style={{ fontSize: '11.5px', color: '#64748b' }}>{ev.created_at} • {ev.actor}</span>
                  </div>
                  <div style={{ color: '#334155' }}>{ev.summary}</div>
                </div>
              ))}
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '12px' }}>
              <button type="button" onClick={() => setShowDpdpAuditModal(false)} className="sl-btn-primary">{L.done}</button>
            </div>
          </div>
        </div>
      )}

      {showPermissionsModal && isMgmt && (() => {
        const currRoleCfg = permDraft[permModalRole] || DEFAULT_ROLE_PERMISSIONS[permModalRole];
        const secMeta = [
          { key: 'details', label: L.navDetails, emoji: '🪪' },
          { key: 'attendance', label: L.navAttendance, emoji: '📋' },
          { key: 'reports', label: L.navReports, emoji: '📊' },
          { key: 'diary', label: L.navDiary, emoji: '📓' },
          { key: 'notices', label: L.navNotices, emoji: '📢' },
          { key: 'analytics', label: L.navAnalytics, emoji: '📈' },
          { key: 'hpc', label: L.navHpc, emoji: '🎓' },
          { key: 'fees', label: L.navFees, emoji: '💳' },
          { key: 'certs', label: L.navCerts, emoji: '📜' },
          { key: 'calendar', label: L.navCalendar, emoji: '📅' },
          { key: 'ptm', label: L.navPtm, emoji: '🗓️' },
          { key: 'schedule', label: 'Weekly Schedule', emoji: '🗓️' },
          { key: 'leaves', label: 'Leave Management', emoji: '📝' },
        ];
        const fieldMeta = [
          { key: 'basic_birth', label: L.permFieldBasicBirth },
          { key: 'address', label: L.permFieldAddress },
          { key: 'parents', label: L.permFieldParents },
          { key: 'contacts', label: L.permFieldContacts },
          { key: 'guardian', label: L.permFieldGuardian },
          { key: 'commute', label: L.permFieldCommute },
          { key: 'dpdp', label: L.permFieldDpdp },
        ];
        const featMeta = [
          { key: 'show_raw_marks', label: L.permFeatRawMarks },
          { key: 'manage_classes', label: L.permFeatManageClasses },
          { key: 'manage_tests_subjects', label: L.permFeatManageTests },
          { key: 'export_udise', label: L.permFeatExportUdise },
          { key: 'whatsapp_alerts', label: L.permFeatWhatsapp },
          { key: 'delete_students', label: L.permFeatDeleteStu },
        ];
        return (
          <div className="sl-modal-bg no-print" onClick={(e) => { if (e.target === e.currentTarget) setShowPermissionsModal(false); }}>
            <div className="sl-modal" style={{ maxWidth: '680px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '10px', marginBottom: '12px' }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: '19px', fontWeight: 800, color: '#312e81' }}>🔐 {L.permissionsModalTitle}</h3>
                  <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>{L.permissionsModalSub(activeSchoolShort)}</div>
                </div>
                <button type="button" onClick={() => setShowPermissionsModal(false)} style={{ border: 'none', background: 'transparent', fontSize: '18px', cursor: 'pointer' }}>✕</button>
              </div>

              {/* Role Tabs: Teacher View vs Student View */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '14px' }}>
                <div style={{ display: 'inline-flex', background: '#f1f5f9', padding: '4px', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
                  <button
                    type="button"
                    onClick={() => setPermModalRole('teacher')}
                    style={{ padding: '7px 14px', borderRadius: '8px', border: 'none', fontSize: '13px', fontWeight: 700, cursor: 'pointer', background: permModalRole === 'teacher' ? '#0284c7' : 'transparent', color: permModalRole === 'teacher' ? '#fff' : '#475569' }}
                  >
                    {L.permTabTeacher}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPermModalRole('student')}
                    style={{ padding: '7px 14px', borderRadius: '8px', border: 'none', fontSize: '13px', fontWeight: 700, cursor: 'pointer', background: permModalRole === 'student' ? '#10b981' : 'transparent', color: permModalRole === 'student' ? '#fff' : '#475569' }}
                  >
                    {L.permTabStudent}
                  </button>
                </div>

                {/* Quick Presets */}
                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                  <button type="button" onClick={() => applyPermPreset(permModalRole, 'defaults')} className="sl-btn" style={{ padding: '5px 9px', fontSize: '11.5px' }}>{L.permPresetDefaults}</button>
                  <button type="button" onClick={() => applyPermPreset(permModalRole, 'view_all')} className="sl-btn" style={{ padding: '5px 9px', fontSize: '11.5px' }}>{L.permPresetViewAll}</button>
                  <button type="button" onClick={() => applyPermPreset(permModalRole, 'edit_all')} className="sl-btn" style={{ padding: '5px 9px', fontSize: '11.5px', color: '#047857', borderColor: '#a7f3d0', background: '#ecfdf5' }}>{L.permPresetEditAll}</button>
                  <button type="button" onClick={() => applyPermPreset(permModalRole, 'lock_all')} className="sl-btn-danger" style={{ padding: '5px 9px', fontSize: '11.5px' }}>{L.permPresetLockAll}</button>
                </div>
              </div>

              {/* 1. Section Access Matrix */}
              <div style={{ padding: '12px', borderRadius: '12px', background: '#f8fafc', border: '1px solid #e2e8f0', marginBottom: '12px' }}>
                <div style={{ fontSize: '12px', fontWeight: 800, color: '#4f46e5', textTransform: 'uppercase', marginBottom: '8px' }}>{L.permSectionsHeading}</div>
                <div style={{ display: 'grid', gap: '6px' }}>
                  {secMeta.map((sec) => {
                    const lv = currRoleCfg.sections[sec.key] || 'none';
                    return (
                      <div key={sec.key} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', background: '#fff', padding: '7px 10px', borderRadius: '9px', border: '1px solid #e2e8f0', flexWrap: 'wrap' }}>
                        <span style={{ fontSize: '13px', fontWeight: 700, color: '#0f172a' }}>{sec.emoji} {sec.label}</span>
                        <div style={{ display: 'inline-flex', background: '#f1f5f9', padding: '2px', borderRadius: '8px', border: '1px solid #e2e8f0' }}>
                          {[
                            { val: 'none', lbl: L.permNone, activeBg: '#dc2626' },
                            { val: 'view', lbl: L.permView, activeBg: '#0284c7' },
                            ...((permModalRole === 'student' && sec.key === 'calendar') ? [] : [{ val: 'edit', lbl: L.permEdit, activeBg: '#16a34a' }]),
                          ].map((opt) => (
                            <button
                              key={opt.val}
                              type="button"
                              onClick={() => setDraftSection(permModalRole, sec.key, opt.val)}
                              style={{
                                padding: '4px 9px', borderRadius: '6px', border: 'none', fontSize: '11.5px', fontWeight: 700, cursor: 'pointer',
                                background: lv === opt.val ? opt.activeBg : 'transparent',
                                color: lv === opt.val ? '#fff' : '#475569',
                              }}
                            >
                              {opt.lbl}
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* 2. Student Details Field Visibility & 3. Feature Controls */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '12px', marginBottom: '14px' }}>
                <div style={{ padding: '12px', borderRadius: '12px', background: '#f8fafc', border: '1px solid #e2e8f0' }}>
                  <div style={{ fontSize: '12px', fontWeight: 800, color: '#4f46e5', textTransform: 'uppercase', marginBottom: '8px' }}>{L.permFieldsHeading}</div>
                  <div style={{ display: 'grid', gap: '7px', fontSize: '12.5px', fontWeight: 600 }}>
                    {fieldMeta.map((f) => (
                      <label key={f.key} style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={Boolean(currRoleCfg.details_fields[f.key])}
                          onChange={(e) => setDraftField(permModalRole, f.key, e.target.checked)}
                        />
                        <span>{f.label}</span>
                      </label>
                    ))}
                  </div>
                </div>

                <div style={{ padding: '12px', borderRadius: '12px', background: '#f8fafc', border: '1px solid #e2e8f0' }}>
                  <div style={{ fontSize: '12px', fontWeight: 800, color: '#4f46e5', textTransform: 'uppercase', marginBottom: '8px' }}>{L.permFeaturesHeading}</div>
                  <div style={{ display: 'grid', gap: '7px', fontSize: '12.5px', fontWeight: 600 }}>
                    {featMeta.map((ft) => (
                      <label key={ft.key} style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={Boolean(currRoleCfg.features[ft.key])}
                          onChange={(e) => setDraftFeature(permModalRole, ft.key, e.target.checked)}
                        />
                        <span>{ft.label}</span>
                      </label>
                    ))}
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                <button type="button" onClick={() => setShowPermissionsModal(false)} className="sl-btn">{L.cancel}</button>
                <button type="button" disabled={savingPerms} onClick={handleSavePermissions} className="sl-btn-primary">
                  {savingPerms ? L.saving : L.permSaveBtn}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {calReminderDispatch && (
        <div className="sl-modal-bg no-print" onClick={(e) => { if (e.target === e.currentTarget) setCalReminderDispatch(null); }}>
          <div className="sl-modal" style={{ maxWidth: '560px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 800, color: '#15803d' }}>📲 {L.waReminderModalTitle}</h3>
                <div style={{ fontSize: '12px', color: '#64748b' }}>
                  {calReminderDispatch.group?.group_name} • {num(calReminderDispatch.group?.wa_reachable_count || 0)} WhatsApp contacts
                </div>
              </div>
              <button type="button" onClick={() => setCalReminderDispatch(null)} style={{ border: 'none', background: 'transparent', fontSize: '18px', cursor: 'pointer' }}>✕</button>
            </div>

            <textarea
              readOnly
              rows={6}
              className="sl-input"
              style={{ width: '100%', fontFamily: 'inherit', background: '#f8fafc', marginBottom: '10px' }}
              value={calReminderDispatch.message_text || ''}
            />

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '14px' }}>
              <button
                type="button"
                onClick={() => { navigator.clipboard?.writeText(calReminderDispatch.message_text || ''); alert(L.waCopiedMsg); }}
                className="sl-btn"
              >
                {L.waCopyMessageBtn}
              </button>
              <a
                href={calReminderDispatch.whatsapp_share_url}
                target="_blank"
                rel="noreferrer"
                className="sl-btn-primary"
                style={{ background: '#25d366', textDecoration: 'none' }}
              >
                {L.waReminderShareBtn}
              </a>
              {calReminderDispatch.group?.invite_link && (
                <a
                  href={calReminderDispatch.group.invite_link}
                  target="_blank"
                  rel="noreferrer"
                  className="sl-btn-primary"
                  style={{ background: '#15803d', textDecoration: 'none' }}
                >
                  {L.waReminderOpenGroupBtn}
                </a>
              )}
            </div>

            {(calReminderDispatch.member_dispatch_links || []).length > 0 && (
              <div style={{ borderTop: '1px solid #e2e8f0', paddingTop: '10px' }}>
                <div style={{ fontSize: '11.5px', fontWeight: 800, color: '#475569', textTransform: 'uppercase', marginBottom: '6px' }}>
                  {L.waReminderMembersTitle}
                </div>
                <div style={{ maxHeight: '190px', overflowY: 'auto', display: 'grid', gap: '6px' }}>
                  {calReminderDispatch.member_dispatch_links.map((ml, idx) => (
                    <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', padding: '7px 10px', borderRadius: '8px', background: '#f8fafc', border: '1px solid #e2e8f0', fontSize: '12.5px' }}>
                      <div>
                        <strong>{ml.member_type === 'TEACHER' ? '👩‍🏫 ' : '🎓 '}{ml.name}</strong>
                        <div style={{ fontSize: '11px', color: '#64748b' }}>📞 {num(ml.phone)}</div>
                      </div>
                      <a
                        href={ml.wa_url}
                        target="_blank"
                        rel="noreferrer"
                        style={{ padding: '5px 10px', borderRadius: '7px', background: '#25d366', color: '#fff', fontWeight: 700, fontSize: '11.5px', textDecoration: 'none', flexShrink: 0 }}
                      >
                        Send ↗
                      </a>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '12px' }}>
              <button type="button" onClick={() => setCalReminderDispatch(null)} className="sl-btn">{L.done}</button>
            </div>
          </div>
        </div>
      )}

      {showSupportModal && (
        <div className="sl-modal-bg" onClick={(e) => { if (e.target === e.currentTarget) setShowSupportModal(false); }}>
          <div className="sl-modal" style={{ maxWidth: '420px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
              <h3 style={{ margin: 0, fontSize: '18px', fontWeight: 800, color: '#16a34a' }}>{L.supportTitle}</h3>
              <button type="button" onClick={() => setShowSupportModal(false)} style={{ border: 'none', background: 'transparent', fontSize: '18px', cursor: 'pointer' }}>✕</button>
            </div>
            <p style={{ fontSize: '13.5px', color: '#475569', lineHeight: 1.55 }}>
              {L.supportDesc(API_BASE)}
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button type="button" onClick={() => setShowSupportModal(false)} className="sl-btn-primary">{L.done}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
