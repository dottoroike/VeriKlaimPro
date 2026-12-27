import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { createDatabase } from './db.js';
import { createAuthMiddleware, signJwt, VALID_ROLES, verifyPassword } from './auth.js';
import { deidentifyClaimText } from '../src/core/pii.js';
import {
  buildGeminiAuditPrompt,
  buildGeminiRequestBody,
  DEFAULT_GEMINI_MODEL,
  mergeAiAndOfflineResults,
  parseGeminiApiResponse,
  VALID_MODELS
} from '../src/core/gemini.js';
import { runOfflineVerification } from '../src/core/bakEngine.js';

export function createApp(options = {}) {
  const dbPath = options.dbPath || process.env.DB_PATH || './data/veriklaim.db';
  const jwtSecret = options.jwtSecret || process.env.JWT_SECRET || 'veriklaim-dev-secret-change-in-production';
  const geminiApiKey = options.geminiApiKey !== undefined ? options.geminiApiKey : (process.env.GEMINI_API_KEY || '');
  const defaultModel = options.defaultModel || process.env.GEMINI_DEFAULT_MODEL || DEFAULT_GEMINI_MODEL;
  const aiRateLimitPerMin = Number(options.aiRateLimitPerMin || process.env.AI_RATE_LIMIT_PER_MIN || 15);
  const fetchImpl = options.fetchImpl || globalThis.fetch;

  const db = createDatabase(dbPath);
  const { requireAuth, requireRole } = createAuthMiddleware(jwtSecret, db);

  const app = express();
  app.use(helmet({
    contentSecurityPolicy: false // Mengizinkan worker lokal pdf.js & tesseract.js pada intranet RS
  }));
  app.use(cors());
  app.use(express.json({ limit: '22mb' }));

  // Simple in-memory per-user sliding window rate limiter untuk AI proxy
  const aiHits = new Map();
  function checkAiRateLimit(userId) {
    const now = Date.now();
    const list = (aiHits.get(userId) || []).filter((ts) => now - ts < 60_000);
    if (list.length >= aiRateLimitPerMin) return false;
    list.push(now);
    aiHits.set(userId, list);
    return true;
  }

  // ==================== HEALTH ====================
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'veriklaim-pro-server',
      version: '5.0.0',
      aiProxyEnabled: Boolean(geminiApiKey),
      defaultModel
    });
  });

  // ==================== AUTH ====================
  app.post('/api/auth/login', (req, res) => {
    const { username, password } = req.body || {};
    if (!username || !password) {
      return res.status(400).json({ error: 'Username dan password wajib diisi.' });
    }
    const user = db.getUserByUsername(username);
    if (!user || !verifyPassword(password, user.password_hash)) {
      db.logAuditTrail({ username: String(username), action: 'LOGIN_FAILED', detail: 'Kredensial salah', ip: req.ip });
      return res.status(401).json({ error: 'Username atau password salah.' });
    }
    if (!user.active) {
      return res.status(403).json({ error: 'Akun ini telah dinonaktifkan oleh Admin RS.' });
    }
    const token = signJwt({ sub: user.id, username: user.username, role: user.role }, jwtSecret);
    db.logAuditTrail({ userId: user.id, username: user.username, action: 'LOGIN_SUCCESS', detail: `Role: ${user.role}`, ip: req.ip });
    res.json({
      token,
      user: {
        id: user.id,
        username: user.username,
        fullName: user.full_name,
        role: user.role,
        mustChangePassword: Boolean(user.must_change_password)
      }
    });
  });

  app.get('/api/auth/me', requireAuth, (req, res) => {
    res.json({
      user: {
        id: req.user.id,
        username: req.user.username,
        fullName: req.user.full_name,
        role: req.user.role,
        mustChangePassword: Boolean(req.user.must_change_password)
      }
    });
  });

  app.post('/api/auth/logout', requireAuth, (req, res) => {
    db.logAuditTrail({ userId: req.user.id, username: req.user.username, action: 'LOGOUT', ip: req.ip });
    res.json({ ok: true });
  });

  app.post('/api/auth/password', requireAuth, (req, res) => {
    const { currentPassword, newPassword } = req.body || {};
    if (!currentPassword || !newPassword || String(newPassword).length < 8) {
      return res.status(400).json({ error: 'Password baru minimal 8 karakter.' });
    }
    const fullUser = db.getUserByUsername(req.user.username);
    if (!verifyPassword(currentPassword, fullUser.password_hash)) {
      return res.status(400).json({ error: 'Password saat ini tidak sesuai.' });
    }
    db.updatePassword(req.user.id, newPassword);
    db.logAuditTrail({ userId: req.user.id, username: req.user.username, action: 'PASSWORD_CHANGED', ip: req.ip });
    res.json({ ok: true });
  });

  // ==================== HISTORY (TERPUSAT & PII-SAFE) ====================
  app.get('/api/history', requireAuth, (req, res) => {
    res.json({ items: db.listHistory(req.query.limit) });
  });

  app.post('/api/history', requireAuth, (req, res) => {
    const { payload, result } = req.body || {};
    if (!payload || !result) {
      return res.status(400).json({ error: 'Payload dan hasil verifikasi wajib disertakan.' });
    }
    const saved = db.saveHistory({
      userId: req.user.id,
      auditorName: req.user.full_name,
      payload,
      result
    });
    db.logAuditTrail({
      userId: req.user.id,
      username: req.user.username,
      action: 'AUDIT_SAVED',
      detail: `${payload.fileName || 'Manual'} | Risiko: ${result.riskScore} | Temuan: ${(result.findings || []).length}`,
      ip: req.ip
    });
    res.status(201).json(saved);
  });

  app.delete('/api/history', requireAuth, requireRole('admin'), (req, res) => {
    db.clearHistory();
    db.logAuditTrail({ userId: req.user.id, username: req.user.username, action: 'HISTORY_CLEARED', ip: req.ip });
    res.json({ ok: true });
  });

  // ==================== PILOT CALIBRATION LOGS (TERPUSAT TIM CASE MIX) ====================
  app.get('/api/pilot-logs', requireAuth, (_req, res) => {
    res.json(db.listPilotLogs());
  });

  app.post('/api/pilot-logs', requireAuth, (req, res) => {
    const { verdict, ruleCode, note, fileName } = req.body || {};
    if (!['Tepat', 'Salah Deteksi', 'Terlewat'].includes(verdict)) {
      return res.status(400).json({ error: 'Verdict tidak valid.' });
    }
    const saved = db.addPilotLog({
      userId: req.user.id,
      auditorName: req.user.full_name,
      fileName: fileName || 'Input Manual',
      verdict,
      ruleCode: ruleCode || 'R53+',
      note: note || '-'
    });
    res.status(201).json(saved);
  });

  app.delete('/api/pilot-logs', requireAuth, requireRole('admin'), (req, res) => {
    db.clearPilotLogs();
    db.logAuditTrail({ userId: req.user.id, username: req.user.username, action: 'PILOT_LOGS_CLEARED', ip: req.ip });
    res.json({ ok: true });
  });

  // ==================== INA-CBG TARIFFS ====================
  app.get('/api/inacbg/tariffs', requireAuth, (_req, res) => {
    res.json({ tariffs: db.listInaCbgTariffs() });
  });

  app.put('/api/inacbg/tariffs/:prefix', requireAuth, requireRole('admin'), (req, res) => {
    const { tariffI, tariffII, tariffIII } = req.body || {};
    const updated = db.updateInaCbgTariff(req.params.prefix, { tariffI, tariffII, tariffIII });
    if (!updated) return res.status(404).json({ error: 'Grup INA-CBG tidak ditemukan.' });
    db.logAuditTrail({
      userId: req.user.id,
      username: req.user.username,
      action: 'INACBG_TARIFF_UPDATED',
      detail: `${req.params.prefix} -> ${tariffI}/${tariffII}/${tariffIII}`,
      ip: req.ip
    });
    res.json({ tariff: updated });
  });

  // ==================== SERVER-SIDE GEMINI AI PROXY ====================
  app.post('/api/ai/verify', requireAuth, async (req, res) => {
    if (!geminiApiKey) {
      return res.status(503).json({ error: 'GEMINI_API_KEY belum dikonfigurasi pada server RS. Gunakan Mode Luring 52 BAK.' });
    }
    if (!checkAiRateLimit(req.user.id)) {
      return res.status(429).json({ error: 'Batas permintaan AI per menit tercapai. Tunggu sebentar.' });
    }

    const { payload, model = defaultModel, piiMaskMode = true, pdfBase64 = '', attachments = [], hospitalTier } = req.body || {};
    if (!payload || typeof payload.cpptText !== 'string') {
      return res.status(400).json({ error: 'Payload teks berkas klaim tidak valid.' });
    }
    const chosenModel = VALID_MODELS.includes(model) ? model : defaultModel;
    const offlineResult = runOfflineVerification(payload, { hospitalTier });
    const textToSend = piiMaskMode ? deidentifyClaimText(payload.cpptText).maskedText : payload.cpptText;
    const { prompt, truncated } = buildGeminiAuditPrompt(payload, textToSend);

    const inlineParts = [];
    if (!piiMaskMode) {
      if (pdfBase64) {
        inlineParts.push({ inlineData: { mimeType: 'application/pdf', data: pdfBase64 } });
      } else if (Array.isArray(attachments) && attachments.length) {
        attachments.slice(0, 8).forEach((att) => {
          if (att && att.data && att.mimeType) {
            inlineParts.push({ inlineData: { mimeType: att.mimeType, data: att.data } });
          }
        });
      }
    }

    const startedAt = Date.now();
    try {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(chosenModel)}:generateContent`;
      const resp = await fetchImpl(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': geminiApiKey
        },
        body: JSON.stringify(buildGeminiRequestBody({ prompt, inlineParts, model: chosenModel }))
      });

      if (!resp.ok) {
        let errMsg = `HTTP ${resp.status}`;
        try { const j = await resp.json(); errMsg = (j.error && j.error.message) || errMsg; } catch {}
        db.logAuditTrail({ userId: req.user.id, username: req.user.username, action: 'AI_VERIFY_ERROR', detail: `${chosenModel}: ${errMsg}`, ip: req.ip });
        return res.status(resp.status).json({ error: `Gemini Proxy gagal: ${errMsg}` });
      }

      const data = await resp.json();
      const ai = parseGeminiApiResponse(data);
      const latencyMs = Date.now() - startedAt;
      const modeTag = piiMaskMode ? 'Proxy RS • Sensor PII' : (pdfBase64 ? 'Proxy RS • PDF Native' : 'Proxy RS • Vision');
      const merged = mergeAiAndOfflineResults(ai, offlineResult, `Gemini (${chosenModel} • ${modeTag}) + 52 BAK`, truncated);

      db.logAuditTrail({
        userId: req.user.id,
        username: req.user.username,
        action: 'AI_VERIFY_OK',
        detail: `${chosenModel} | ${latencyMs}ms | Risiko: ${merged.riskScore} | Temuan: ${merged.findings.length}`,
        ip: req.ip
      });
      res.json({ result: merged, latencyMs });
    } catch (err) {
      db.logAuditTrail({ userId: req.user.id, username: req.user.username, action: 'AI_VERIFY_EXCEPTION', detail: err.message, ip: req.ip });
      res.status(502).json({ error: err.message || 'Gagal menghubungi server Gemini.' });
    }
  });

  // ==================== ADMIN RBAC (USERS & AUDIT TRAIL) ====================
  app.get('/api/admin/users', requireAuth, requireRole('admin'), (_req, res) => {
    res.json({ users: db.listUsers() });
  });

  app.post('/api/admin/users', requireAuth, requireRole('admin'), (req, res) => {
    const { username, fullName, role, password } = req.body || {};
    if (!username || !fullName || !password || String(password).length < 8) {
      return res.status(400).json({ error: 'Username, nama lengkap, dan password (minimal 8 karakter) wajib diisi.' });
    }
    if (!VALID_ROLES.includes(role)) {
      return res.status(400).json({ error: `Peran tidak valid. Pilih: ${VALID_ROLES.join(', ')}` });
    }
    try {
      const created = db.createUser({ username, fullName, role, password });
      db.logAuditTrail({ userId: req.user.id, username: req.user.username, action: 'USER_CREATED', detail: `${created.username} (${created.role})`, ip: req.ip });
      res.status(201).json({ user: created });
    } catch (e) {
      res.status(409).json({ error: 'Username sudah terdaftar.' });
    }
  });

  app.patch('/api/admin/users/:id', requireAuth, requireRole('admin'), (req, res) => {
    const id = parseInt(req.params.id, 10);
    if (id === req.user.id && req.body && req.body.active === false) {
      return res.status(400).json({ error: 'Tidak dapat menonaktifkan akun Anda sendiri.' });
    }
    const updated = db.setUserActive(id, Boolean(req.body && req.body.active));
    if (!updated) return res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
    db.logAuditTrail({ userId: req.user.id, username: req.user.username, action: 'USER_STATUS_CHANGED', detail: `${updated.username} -> active=${updated.active}`, ip: req.ip });
    res.json({ user: updated });
  });

  app.get('/api/admin/audit-trail', requireAuth, requireRole('admin'), (req, res) => {
    res.json({ logs: db.listAuditTrail(req.query.limit) });
  });

  // ==================== STATIC FRONTEND (PRODUCTION DIST) ====================
  const distDir = path.resolve(process.cwd(), 'dist');
  if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get(/^(?!\/api\/).*/, (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  return { app, db };
}
