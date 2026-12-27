import { safeSession } from './utils.js';

// Klien API Server Intranet RS dengan deteksi otomatis:
// - Jika backend Node.js RS tersedia (/api/health -> 200), seluruh Auth, Riwayat, Log Pilot,
//   Tarif INA-CBG, dan Proxy Gemini berjalan terpusat di server RS.
// - Jika dibuka statis (GitHub Pages / offline PC), otomatis bekerja dalam Mode Mandiri Lokal.

const TOKEN_KEY = 'veriklaim_jwt_token';

export const apiClient = {
  serverOnline: false,
  serverConfig: { aiProxyEnabled: false, defaultModel: 'gemini-helium' },

  getToken() {
    return safeSession.getItem(TOKEN_KEY) || '';
  },

  setToken(token) {
    if (token) safeSession.setItem(TOKEN_KEY, token);
    else safeSession.removeItem(TOKEN_KEY);
  },

  clearToken() {
    safeSession.removeItem(TOKEN_KEY);
  },

  async request(path, options = {}) {
    const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
    const token = this.getToken();
    if (token) headers.Authorization = `Bearer ${token}`;
    const resp = await fetch(path, { ...options, headers });
    let data = null;
    try { data = await resp.json(); } catch {}
    if (!resp.ok) {
      const msg = (data && data.error) || `HTTP ${resp.status}`;
      throw new Error(msg);
    }
    return data;
  },

  async probeServer() {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 1800);
      const resp = await fetch('./api/health', { signal: controller.signal });
      clearTimeout(timer);
      if (resp.ok) {
        const data = await resp.json();
        if (data && data.service === 'veriklaim-pro-server') {
          this.serverOnline = true;
          this.serverConfig = {
            aiProxyEnabled: Boolean(data.aiProxyEnabled),
            defaultModel: data.defaultModel || 'gemini-helium',
            version: data.version || '5.0.0'
          };
          return true;
        }
      }
    } catch {}
    this.serverOnline = false;
    return false;
  },

  async login(username, password) {
    const res = await this.request('./api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password })
    });
    if (res && res.token) this.setToken(res.token);
    return res;
  },

  async me() {
    return this.request('./api/auth/me');
  },

  async logout() {
    try {
      if (this.serverOnline && this.getToken()) {
        await this.request('./api/auth/logout', { method: 'POST' });
      }
    } catch {}
    this.clearToken();
  },

  async changePassword(currentPassword, newPassword) {
    return this.request('./api/auth/password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword })
    });
  },

  async listHistory() {
    return this.request('./api/history');
  },

  async saveHistory(entry) {
    return this.request('./api/history', {
      method: 'POST',
      body: JSON.stringify(entry)
    });
  },

  async clearHistory() {
    return this.request('./api/history', { method: 'DELETE' });
  },

  async listPilotLogs() {
    return this.request('./api/pilot-logs');
  },

  async addPilotLog(entry) {
    return this.request('./api/pilot-logs', {
      method: 'POST',
      body: JSON.stringify(entry)
    });
  },

  async clearPilotLogs() {
    return this.request('./api/pilot-logs', { method: 'DELETE' });
  },

  async verifyWithServerAi(body) {
    return this.request('./api/ai/verify', {
      method: 'POST',
      body: JSON.stringify(body)
    });
  },

  async listUsers() {
    return this.request('./api/admin/users');
  },

  async createUser(user) {
    return this.request('./api/admin/users', {
      method: 'POST',
      body: JSON.stringify(user)
    });
  },

  async toggleUser(id, active) {
    return this.request(`./api/admin/users/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ active })
    });
  },

  async listAuditTrail() {
    return this.request('./api/admin/audit-trail');
  },

  async getInaCbgTariffs() {
    return this.request('./api/inacbg/tariffs');
  }
};
