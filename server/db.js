import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DEFAULT_INACBG_GROUPS } from '../src/data/inacbg.js';
import { deidentifyClaimText } from '../src/core/pii.js';
import { hashPassword } from './auth.js';

export function createDatabase(dbPath = './data/veriklaim.db') {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      full_name TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('admin','verifikator','koder','dpjp')),
      password_hash TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      must_change_password INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS audit_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      auditor_name TEXT NOT NULL,
      file_name TEXT NOT NULL,
      service_type TEXT NOT NULL,
      kelas TEXT NOT NULL,
      diag_utama TEXT DEFAULT '',
      diag_sekunder TEXT DEFAULT '',
      prosedur TEXT DEFAULT '',
      rm_masked TEXT DEFAULT '***',
      risk_score INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL,
      findings_count INTEGER NOT NULL DEFAULT 0,
      model_label TEXT NOT NULL,
      billing_amount INTEGER NOT NULL DEFAULT 0,
      inacbg_code TEXT DEFAULT '',
      inacbg_tariff INTEGER NOT NULL DEFAULT 0,
      masked_snippet TEXT DEFAULT '',
      result_json TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS pilot_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      auditor_name TEXT NOT NULL,
      file_name TEXT NOT NULL,
      verdict TEXT NOT NULL CHECK (verdict IN ('Tepat','Salah Deteksi','Terlewat')),
      rule_code TEXT NOT NULL,
      note TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS audit_trail (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      username TEXT,
      action TEXT NOT NULL,
      detail TEXT DEFAULT '',
      ip_address TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS inacbg_tariffs (
      cbg_prefix TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      service TEXT NOT NULL,
      tariff_i INTEGER NOT NULL,
      tariff_ii INTEGER NOT NULL,
      tariff_iii INTEGER NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  // Seed default users hanya jika tabel kosong
  const userCount = db.prepare('SELECT COUNT(*) AS c FROM users').get().c;
  if (userCount === 0) {
    const adminUser = process.env.SEED_ADMIN_USER || 'admin';
    const adminPass = process.env.SEED_ADMIN_PASS || 'VeriKlaim#2026';
    const insertUser = db.prepare(
      'INSERT INTO users (username, full_name, role, password_hash, active, must_change_password) VALUES (?, ?, ?, ?, 1, ?)'
    );
    insertUser.run(adminUser, 'Administrator Case Mix RS', 'admin', hashPassword(adminPass), 1);
    insertUser.run('verifikator', 'Tim Verifikator Internal RS', 'verifikator', hashPassword('VeriKlaim#2026'), 1);
    insertUser.run('koder', 'Koder Rekam Medis RS', 'koder', hashPassword('VeriKlaim#2026'), 1);
    insertUser.run('dpjp', 'DPJP Penanggung Jawab', 'dpjp', hashPassword('VeriKlaim#2026'), 1);
  }

  // Seed tabel tarif INA-CBG default
  const tariffCount = db.prepare('SELECT COUNT(*) AS c FROM inacbg_tariffs').get().c;
  if (tariffCount === 0) {
    const insTariff = db.prepare(
      'INSERT INTO inacbg_tariffs (cbg_prefix, name, service, tariff_i, tariff_ii, tariff_iii) VALUES (?, ?, ?, ?, ?, ?)'
    );
    for (const g of DEFAULT_INACBG_GROUPS) {
      insTariff.run(g.cbgPrefix, g.name, g.service, g.tariffs.I, g.tariffs.II, g.tariffs.III);
    }
  }

  return {
    raw: db,
    close() {
      db.close();
    },

    getUserByUsername(username) {
      return db.prepare('SELECT * FROM users WHERE username = ?').get(String(username || '').trim().toLowerCase());
    },

    getUserById(id) {
      return db
        .prepare('SELECT id, username, full_name, role, active, must_change_password, created_at FROM users WHERE id = ?')
        .get(id);
    },

    listUsers() {
      return db
        .prepare('SELECT id, username, full_name, role, active, must_change_password, created_at FROM users ORDER BY id ASC')
        .all();
    },

    createUser({ username, fullName, role, password }) {
      const stmt = db.prepare(
        'INSERT INTO users (username, full_name, role, password_hash, active, must_change_password) VALUES (?, ?, ?, ?, 1, 0)'
      );
      const res = stmt.run(String(username).trim().toLowerCase(), String(fullName).trim(), role, hashPassword(password));
      return this.getUserById(res.lastInsertRowid);
    },

    setUserActive(id, active) {
      db.prepare('UPDATE users SET active = ? WHERE id = ?').run(active ? 1 : 0, id);
      return this.getUserById(id);
    },

    updatePassword(id, newPassword) {
      db.prepare('UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?').run(
        hashPassword(newPassword),
        id
      );
    },

    logAuditTrail({ userId = null, username = 'anonymous', action, detail = '', ip = '' }) {
      db.prepare('INSERT INTO audit_trail (user_id, username, action, detail, ip_address) VALUES (?, ?, ?, ?, ?)').run(
        userId,
        username,
        action,
        String(detail).slice(0, 500),
        String(ip).slice(0, 64)
      );
    },

    listAuditTrail(limit = 100) {
      return db
        .prepare('SELECT id, username, action, detail, ip_address, created_at FROM audit_trail ORDER BY id DESC LIMIT ?')
        .all(Math.min(500, Math.max(1, Number(limit) || 100)));
    },

    // Simpan riwayat audit secara PII-SAFE (selalu sensor teks & jangan simpan berkas mentah)
    saveHistory({ userId, auditorName, payload, result }) {
      const safeSnippet = deidentifyClaimText(String((payload && payload.cpptText) || '').slice(0, 1200)).maskedText;
      const safeResult = {
        mode: result.mode,
        modelLabel: result.modelLabel,
        status: result.status,
        riskScore: Number(result.riskScore) || 0,
        executiveSummary: deidentifyClaimText(result.executiveSummary || '').maskedText,
        reconciliation: (result.reconciliation || []).map((r) => ({
          field: r.field,
          sourceA: deidentifyClaimText(r.sourceA || '').maskedText,
          sourceB: deidentifyClaimText(r.sourceB || '').maskedText,
          status: r.status,
          page: r.page || null
        })),
        findings: (result.findings || []).map((f) => ({
          ...f,
          evidence: deidentifyClaimText(f.evidence || '').maskedText
        })),
        roleChecklist: result.roleChecklist || {},
        cdiOpportunities: result.cdiOpportunities || [],
        inacbg: result.inacbg || null,
        icdSuggestions: result.icdSuggestions || [],
        draftResume: deidentifyClaimText(result.draftResume || '').maskedText,
        parsed: {
          rm: '***',
          seps: (result.parsed && result.parsed.seps || []).map((_, idx) => `[SEP_${idx + 1}]`),
          grandTotal: (result.parsed && result.parsed.grandTotal) || 0
        }
      };

      const stmt = db.prepare(`
        INSERT INTO audit_history (
          user_id, auditor_name, file_name, service_type, kelas,
          diag_utama, diag_sekunder, prosedur, rm_masked,
          risk_score, status, findings_count, model_label,
          billing_amount, inacbg_code, inacbg_tariff, masked_snippet, result_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);

      const rmRaw = String((result.parsed && result.parsed.rm) || '');
      const rmMasked = rmRaw && rmRaw !== '-' ? `***${rmRaw.slice(-3)}` : '***';
      const billingAmount = Number((result.parsed && result.parsed.grandTotal) || 0);
      const inacbgCode = (result.inacbg && result.inacbg.cbgCode) || '';
      const inacbgTariff = Number((result.inacbg && result.inacbg.estimatedTariff) || 0);

      const info = stmt.run(
        userId,
        auditorName,
        String((payload && payload.fileName) || 'Input_Manual.txt').slice(0, 180),
        String((payload && payload.service) || 'Rawat Inap'),
        String((payload && payload.kelas) || 'Kelas 3'),
        String((payload && payload.diagUtama) || '').slice(0, 40),
        String((payload && payload.diagSekunder) || '').slice(0, 120),
        String((payload && payload.prosedur) || '').slice(0, 120),
        rmMasked,
        safeResult.riskScore,
        safeResult.status,
        safeResult.findings.length,
        safeResult.modelLabel,
        billingAmount,
        inacbgCode,
        inacbgTariff,
        safeSnippet,
        JSON.stringify(safeResult)
      );
      return { id: info.lastInsertRowid };
    },

    listHistory(limit = 60) {
      const rows = db
        .prepare('SELECT * FROM audit_history ORDER BY id DESC LIMIT ?')
        .all(Math.min(200, Math.max(1, Number(limit) || 60)));
      return rows.map((row) => ({
        id: `DB_${row.id}`,
        timestamp: row.created_at,
        auditor: row.auditor_name,
        payload: {
          fileName: row.file_name,
          service: row.service_type,
          kelas: row.kelas,
          diagUtama: row.diag_utama,
          diagSekunder: row.diag_sekunder,
          prosedur: row.prosedur,
          cpptText: row.masked_snippet
        },
        result: JSON.parse(row.result_json)
      }));
    },

    clearHistory() {
      db.prepare('DELETE FROM audit_history').run();
    },

    addPilotLog({ userId, auditorName, fileName, verdict, ruleCode, note }) {
      const stmt = db.prepare(
        'INSERT INTO pilot_logs (user_id, auditor_name, file_name, verdict, rule_code, note) VALUES (?, ?, ?, ?, ?, ?)'
      );
      const safeNote = deidentifyClaimText(String(note || '')).maskedText.slice(0, 400);
      const info = stmt.run(
        userId,
        auditorName,
        String(fileName || 'Input Manual').slice(0, 180),
        verdict,
        String(ruleCode || 'R53+').slice(0, 20),
        safeNote
      );
      return { id: info.lastInsertRowid };
    },

    listPilotLogs() {
      const rows = db.prepare('SELECT * FROM pilot_logs ORDER BY id DESC LIMIT 500').all();
      const logs = rows.map((r) => ({
        id: r.id,
        timestamp: r.created_at,
        auditor: r.auditor_name,
        fileName: r.file_name,
        verdict: r.verdict,
        ruleCode: r.rule_code,
        note: r.note
      }));
      const tepat = logs.filter((x) => x.verdict === 'Tepat').length;
      const salah = logs.filter((x) => x.verdict === 'Salah Deteksi').length;
      const lewat = logs.filter((x) => x.verdict === 'Terlewat').length;
      const precision = tepat + salah > 0 ? Math.round((tepat / (tepat + salah)) * 100) : null;
      return { logs, stats: { tepat, salah, lewat, precision } };
    },

    clearPilotLogs() {
      db.prepare('DELETE FROM pilot_logs').run();
    },

    listInaCbgTariffs() {
      return db.prepare('SELECT * FROM inacbg_tariffs ORDER BY cbg_prefix ASC').all();
    },

    updateInaCbgTariff(cbgPrefix, { tariffI, tariffII, tariffIII }) {
      db.prepare(
        "UPDATE inacbg_tariffs SET tariff_i = ?, tariff_ii = ?, tariff_iii = ?, updated_at = datetime('now') WHERE cbg_prefix = ?"
      ).run(Number(tariffI) || 0, Number(tariffII) || 0, Number(tariffIII) || 0, cbgPrefix);
      return db.prepare('SELECT * FROM inacbg_tariffs WHERE cbg_prefix = ?').get(cbgPrefix);
    }
  };
}
