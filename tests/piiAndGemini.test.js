import { describe, expect, it, vi } from 'vitest';
import { deidentifyClaimText } from '../src/core/pii.js';
import { runOfflineVerification } from '../src/core/bakEngine.js';
import {
  buildGeminiAuditPrompt,
  buildGeminiRequestBody,
  parseGeminiApiResponse,
  runDirectGeminiVerification
} from '../src/core/gemini.js';

describe('Sensor PII Indonesia & Integrasi Gemini API', () => {
  it('menyamarkan nama berlabel, nama narasi, RM, SEP, NIK, DOB bulan Indonesia, alamat, HP, dan DPJP', () => {
    const raw =
      'Nama Pasien: TN. BUDI SANTOSO | No. RM: 00-44-10-24\n' +
      'No. SEP: 1801R0010626V001122 | Tgl. Lahir: 15 April 1952\n' +
      'NIK: 7307-0115-0452-0001 | No. Kartu BPJS: 0001234567890\n' +
      'Alamat: Jl. Persatuan Raya No. 45 Sinjai Utara\n' +
      'Hubungi keluarga: 0812-3456-7890\n' +
      'CPPT: Tn. Budi Santoso usia 74 tahun datang dengan sesak.\n' +
      'DPJP: dr. Citra Pratama, Sp.M\n' +
      'Halaman 2: Tgl. Lahir: 15/04/1953 | No. SEP: 1801R0010626V009999';

    const { maskedText, counts } = deidentifyClaimText(raw);
    expect(maskedText).not.toContain('BUDI SANTOSO');
    expect(maskedText).not.toContain('Budi Santoso');
    expect(maskedText).not.toContain('00-44-10-24');
    expect(maskedText).not.toContain('1801R0010626V001122');
    expect(maskedText).not.toContain('7307-0115-0452-0001');
    expect(maskedText).not.toContain('0001234567890');
    expect(maskedText).not.toContain('Jl. Persatuan Raya');
    expect(maskedText).not.toContain('0812-3456-7890');
    expect(maskedText).not.toContain('Citra Pratama');
    expect(maskedText).toContain(', Sp.M'); // Gelar spesialis dipertahankan
    expect(counts.seps).toBe(2);
    expect(counts.dobs).toBe(2);

    // Pastikan deteksi lintas-halaman tetap mendeteksi R29 (Multi-SEP) & R30 (Selisih DOB) pada teks tersensor!
    const res = runOfflineVerification({ service: 'Rawat Inap', kelas: 'Kelas 2', cpptText: maskedText });
    const codes = res.findings.map((f) => f.ruleCode);
    expect(codes).toEqual(expect.arrayContaining(['R29', 'R30']));
  });

  it('menyertakan seluruh katalog 52 aturan BAK ke prompt Gemini dan menghapus temperature di Gemini 4 / Helium', () => {
    const { prompt } = buildGeminiAuditPrompt({ service: 'Rawat Inap', kelas: 'Kelas 3' }, 'Contoh berkas');
    expect(prompt).toContain('R01 [Koding]');
    expect(prompt).toContain('R52 [Fragmentasi]');

    const bodyHelium = buildGeminiRequestBody({ prompt, model: 'gemini-helium' });
    expect(bodyHelium.generationConfig.temperature).toBeUndefined();
    expect(bodyHelium.generationConfig.responseSchema).toBeDefined();
    expect(bodyHelium.generationConfig.responseMimeType).toBe('application/json');

    const bodyFlash38 = buildGeminiRequestBody({ prompt, model: 'gemini-3.8-flash' });
    expect(bodyFlash38.generationConfig.temperature).toBe(0.15);
  });

  it('mengirim API key melalui header x-goog-api-key (BUKAN URL query ?key=)', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        candidates: [{
          finishReason: 'STOP',
          content: {
            parts: [{
              text: JSON.stringify({
                executiveSummary: 'Audit selesai.',
                riskScore: 45,
                reconciliation: [],
                findings: [],
                icdSuggestions: [],
                draftResume: ''
              })
            }]
          }
        }]
      })
    });
    const origFetch = globalThis.fetch;
    globalThis.fetch = mockFetch;
    try {
      const offline = runOfflineVerification({ service: 'Rawat Inap', kelas: 'Kelas 3', cpptText: 'Tes' });
      const res = await runDirectGeminiVerification({
        payload: { service: 'Rawat Inap', kelas: 'Kelas 3', cpptText: 'Tes' },
        offlineResult: offline,
        apiKey: 'AIzaTestSecret123',
        model: 'gemini-helium'
      });
      expect(res.mode).toBe('gemini');
      const [calledUrl, calledInit] = mockFetch.mock.calls[0];
      expect(calledUrl).not.toContain('key=');
      expect(calledUrl).not.toContain('AIzaTestSecret123');
      expect(calledInit.headers['x-goog-api-key']).toBe('AIzaTestSecret123');
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('menangani error MAX_TOKENS dan JSON rusak secara aman', () => {
    expect(() => parseGeminiApiResponse({ candidates: [{ finishReason: 'MAX_TOKENS' }] })).toThrow(/MAX_TOKENS/);
    expect(() => parseGeminiApiResponse({
      candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'bukan json' }] } }]
    })).toThrow(/JSON/);
  });
});
