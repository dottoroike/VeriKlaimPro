const memStore = {};

export const safeStorage = {
  getItem(k) {
    try {
      return typeof window !== 'undefined' && window.localStorage ? window.localStorage.getItem(k) : (memStore[k] ?? null);
    } catch {
      return memStore[k] ?? null;
    }
  },
  setItem(k, v) {
    try {
      if (typeof window !== 'undefined' && window.localStorage) window.localStorage.setItem(k, String(v));
      else memStore[k] = String(v);
    } catch {
      memStore[k] = String(v);
    }
  },
  removeItem(k) {
    try {
      if (typeof window !== 'undefined' && window.localStorage) window.localStorage.removeItem(k);
    } catch {}
    delete memStore[k];
  }
};

export const safeSession = {
  getItem(k) {
    try {
      return typeof window !== 'undefined' && window.sessionStorage ? window.sessionStorage.getItem(k) : (memStore['s_' + k] ?? null);
    } catch {
      return memStore['s_' + k] ?? null;
    }
  },
  setItem(k, v) {
    try {
      if (typeof window !== 'undefined' && window.sessionStorage) window.sessionStorage.setItem(k, String(v));
      else memStore['s_' + k] = String(v);
    } catch {
      memStore['s_' + k] = String(v);
    }
  },
  removeItem(k) {
    try {
      if (typeof window !== 'undefined' && window.sessionStorage) window.sessionStorage.removeItem(k);
    } catch {}
    delete memStore['s_' + k];
  }
};

export function escapeHtml(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizePageNumber(val) {
  const n = parseInt(val, 10);
  return Number.isFinite(n) && n > 0 && n < 5000 ? n : null;
}

export function normalizeText(s) {
  return String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
}

export function formatRupiah(n) {
  const num = Number(n) || 0;
  const prefix = num < 0 ? '-Rp ' : 'Rp ';
  return prefix + Math.round(Math.abs(num)).toLocaleString('id-ID');
}

export function maskRmForWa(rm) {
  const s = String(rm || '').replace(/\s+/g, '');
  if (!s || s === '-') return '***';
  if (/^\[NO_RM_\d+\]$/i.test(s)) return s;
  return '***' + s.slice(-3);
}

export function splitTextIntoPages(text) {
  const raw = String(text || '');
  if (!raw.trim()) return [];
  const parts = raw.split(/(?====\s*HALAMAN\s+\d+)/i);
  if (parts.length > 1) return parts.map((p) => p.trim()).filter(Boolean);
  return [raw];
}

export function findPageOfPattern(pageTexts, regex) {
  if (!Array.isArray(pageTexts) || !regex) return null;
  for (let i = 0; i < pageTexts.length; i++) {
    const m = pageTexts[i].match(/^===\s*HALAMAN\s+(\d+)/i);
    if (regex.test(pageTexts[i])) {
      return m ? parseInt(m[1], 10) : i + 1;
    }
  }
  return null;
}
