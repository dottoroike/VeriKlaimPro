import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../server/app.js';

describe('Backend Intranet RS (Express + node:sqlite + RBAC + Proxy AI)', () => {
  let app;
  let db;
  let mockFetch;

  beforeEach(() => {
    mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        candidates: [{
          finishReason: 'STOP',
          content: {
            parts: [{
              text: JSON.stringify({
                executiveSummary: 'Audit AI Proxy berhasil.',
                riskScore: 65,
                reconciliation: [],
                findings: [{
                  ruleCode: 'R21',
                  severity: 'Kritis',
                  title: 'Temuan AI Uji',
                  evidence: 'Afakia vs IOL',
                  action: 'Revisi laporan OP',
                  role: 'DPJP',
                  page: 2
                }],
                icdSuggestions: ['Z96.1'],
                draftResume: 'Draf klarifikasi.'
              })
            }]
          }
        }]
      })
    });
    const created = createApp({
      dbPath: ':memory:',
      jwtSecret: 'test-secret-unit-key-123456',
      geminiApiKey: 'AIzaServerOnlySecret',
      fetchImpl: mockFetch
    });
    app = created.app;
    db = created.db;
  });

  afterEach(() => {
    db.close();
  });

  it('GET /api/health melaporkan layanan aktif dan AI proxy aktif', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.service).toBe('veriklaim-pro-server');
    expect(res.body.aiProxyEnabled).toBe(true);
  });

  it('Autentikasi JWT, RBAC (admin vs verifikator), dan Audit Trail berjalan ketat', async () => {
    // Login gagal
    const bad = await request(app).post('/api/auth/login').send({ username: 'admin', password: 'wrong' });
    expect(bad.status).toBe(401);

    // Login verifikator
    const verLogin = await request(app).post('/api/auth/login').send({ username: 'verifikator', password: 'VeriKlaim#2026' });
    expect(verLogin.status).toBe(200);
    const verToken = verLogin.body.token;

    // Verifikator ditolak akses endpoint admin
    const forbidden = await request(app).get('/api/admin/users').set('Authorization', `Bearer ${verToken}`);
    expect(forbidden.status).toBe(403);

    // Login admin
    const adminLogin = await request(app).post('/api/auth/login').send({ username: 'admin', password: 'VeriKlaim#2026' });
    expect(adminLogin.status).toBe(200);
    const adminToken = adminLogin.body.token;

    // Admin buat user baru
    const created = await request(app)
      .post('/api/admin/users')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ username: 'dr_siti', fullName: 'dr. Siti Rahma, Sp.PD', role: 'dpjp', password: 'PasswordKuat#123' });
    expect(created.status).toBe(201);
    expect(created.body.user.username).toBe('dr_siti');

    // Audit trail tercatat
    const trail = await request(app).get('/api/admin/audit-trail').set('Authorization', `Bearer ${adminToken}`);
    expect(trail.status).toBe(200);
    expect(trail.body.logs.some((l) => l.action === 'USER_CREATED')).toBe(true);
  });

  it('POST /api/history menyimpan data secara PII-SAFE (nama, NIK, HP disensor di SQLite)', async () => {
    const login = await request(app).post('/api/auth/login').send({ username: 'verifikator', password: 'VeriKlaim#2026' });
    const token = login.body.token;

    const saveRes = await request(app)
      .post('/api/history')
      .set('Authorization', `Bearer ${token}`)
      .send({
        payload: {
          fileName: 'berkas_uji.pdf',
          service: 'Rawat Inap',
          kelas: 'Kelas 2',
          cpptText: 'Nama Pasien: TN. RAHASIA PASIEN | NIK: 7307011234567890 | HP: 081234567890'
        },
        result: {
          mode: 'offline',
          modelLabel: 'Mode Luring',
          status: 'Layak',
          riskScore: 0,
          executiveSummary: 'Nama Pasien: TN. RAHASIA PASIEN aman.',
          reconciliation: [],
          findings: [],
          parsed: { rm: '00-44-10-24', seps: ['1801R0010626V001122'], grandTotal: 5000000 }
        }
      });
    expect(saveRes.status).toBe(201);

    const listRes = await request(app).get('/api/history').set('Authorization', `Bearer ${token}`);
    expect(listRes.status).toBe(200);
    const serialized = JSON.stringify(listRes.body);
    expect(serialized).not.toContain('RAHASIA PASIEN');
    expect(serialized).not.toContain('7307011234567890');
    expect(serialized).not.toContain('081234567890');
    expect(serialized).not.toContain('1801R0010626V001122');
  });

  it('Pilot Logs terpusat menghitung presisi tim Case Mix dan Proxy AI memakai header x-goog-api-key', async () => {
    const login = await request(app).post('/api/auth/login').send({ username: 'admin', password: 'VeriKlaim#2026' });
    const token = login.body.token;

    await request(app).post('/api/pilot-logs').set('Authorization', `Bearer ${token}`).send({ verdict: 'Tepat', ruleCode: 'R21', note: 'Sesuai' });
    await request(app).post('/api/pilot-logs').set('Authorization', `Bearer ${token}`).send({ verdict: 'Tepat', ruleCode: 'R30', note: 'Sesuai' });
    await request(app).post('/api/pilot-logs').set('Authorization', `Bearer ${token}`).send({ verdict: 'Salah Deteksi', ruleCode: 'R02', note: 'False positive' });

    const pilotRes = await request(app).get('/api/pilot-logs').set('Authorization', `Bearer ${token}`);
    expect(pilotRes.status).toBe(200);
    expect(pilotRes.body.stats).toEqual({ tepat: 2, salah: 1, lewat: 0, precision: 67 });

    const aiRes = await request(app)
      .post('/api/ai/verify')
      .set('Authorization', `Bearer ${token}`)
      .send({
        payload: { service: 'Rawat Jalan', kelas: 'Kelas 2', cpptText: 'Nama Pasien: TN. UJI AI | Afakia + IOL 13.71' },
        model: 'gemini-helium',
        piiMaskMode: true
      });
    expect(aiRes.status).toBe(200);
    expect(aiRes.body.result.mode).toBe('gemini');
    expect(aiRes.body.result.modelLabel).toContain('Proxy RS');
    const [url, init] = mockFetch.mock.calls[0];
    expect(url).not.toContain('AIzaServerOnlySecret');
    expect(init.headers['x-goog-api-key']).toBe('AIzaServerOnlySecret');
    expect(init.body).not.toContain('TN. UJI AI');
  });
});
