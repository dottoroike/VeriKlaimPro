import { describe, expect, it } from 'vitest';
import { BPJS_RULES_DB } from '../src/data/rules.js';
import { SAMPLE_CASES } from '../src/data/samples.js';
import { runOfflineVerification } from '../src/core/bakEngine.js';

describe('Mesin Luring 52/52 Aturan BAK (R01–R52)', () => {
  it('memiliki tepat 52 aturan BAK (R01–R52) dan 57 kasus uji (S01–S57)', () => {
    expect(BPJS_RULES_DB).toHaveLength(52);
    expect(SAMPLE_CASES).toHaveLength(57);
  });

  // Uji 1-ke-1 seluruh 52 aturan BAK (S01 -> R01 ... S52 -> R52)
  const ruleSamples = SAMPLE_CASES.filter((s) => s.expectedRule);
  it.each(ruleSamples)('$id memicu aturan $expectedRule secara akurat', (sample) => {
    const res = runOfflineVerification({
      service: sample.service,
      kelas: sample.kelas,
      diagUtama: sample.diagUtama,
      diagSekunder: sample.diagSekunder,
      prosedur: sample.prosedur,
      readmission: sample.readmission,
      cpptText: sample.text,
      fileName: `${sample.id}.txt`
    });
    const triggeredCodes = res.findings.map((f) => f.ruleCode);
    expect(triggeredCodes).toContain(sample.expectedRule);
  });

  it('S55 (Katarak bundling kompleks) menangkap R21, R30, R31, R39, R40 sekaligus', () => {
    const s55 = SAMPLE_CASES.find((s) => s.id === 's55');
    const res = runOfflineVerification({ ...s55, cpptText: s55.text });
    const codes = res.findings.map((f) => f.ruleCode);
    expect(codes).toEqual(expect.arrayContaining(['R21', 'R30', 'R31', 'R39', 'R40']));
    expect(res.riskScore).toBeGreaterThanOrEqual(50);
  });

  it('S57 (Multi-SEP bundling kompleks) menangkap R29, R31, R32, R24, R34, R05, R49', () => {
    const s57 = SAMPLE_CASES.find((s) => s.id === 's57');
    const res = runOfflineVerification({ ...s57, cpptText: s57.text });
    const codes = res.findings.map((f) => f.ruleCode);
    expect(codes).toEqual(expect.arrayContaining(['R29', 'R31', 'R32', 'R24', 'R34', 'R05', 'R49']));
  });

  it('R39 mendeteksi selisih kuantitas obat SEMBARANG secara generik (bukan hardcoded)', () => {
    const res = runOfflineVerification({
      service: 'Rawat Inap',
      kelas: 'Kelas 3',
      diagUtama: 'A09.9',
      cpptText:
        '=== HALAMAN 1: RESUME MEDIS PULANG ===\n' +
        'No. SEP: 1801R0010626V007777 | Tgl. Lahir: 01/01/1980\n' +
        'Obat Pulang: Cefixime 200 mg (10 kapsul), Zink 20 mg (10 tablet)\n' +
        'DPJP: dr. Budi, Sp.PD (TTD)\n' +
        '=== HALAMAN 2: RINCIAN TAGIHAN ===\n' +
        'Cefixime 200 mg (16 kapsul) : Rp 85.000\n' +
        'Grand Total: Rp 2.100.000'
    });
    const r39 = res.findings.find((f) => f.ruleCode === 'R39');
    expect(r39).toBeDefined();
    expect(r39.evidence).toMatch(/Cefixime/i);
  });

  it('TIDAK memicu false positive pada berkas klaim Pneumonia yang lengkap & sah', () => {
    const cleanClaim = {
      service: 'Rawat Inap',
      kelas: 'Kelas 2',
      diagUtama: 'J18.9',
      diagSekunder: '',
      prosedur: '',
      readmission: false,
      cpptText:
        '=== HALAMAN 1: SEP ===\n' +
        'No. SEP: 1801R0010626V009999 | Kls. Hak: 2 | Tgl. SEP: 10/06/2026\n' +
        'Nama Pasien: TN. BERSIH | No. RM: 00-11-22-33 | Tgl. Lahir: 15/04/1975\n' +
        'Poli Tujuan: PARU\n\n' +
        '=== HALAMAN 2: RESUME MEDIS PULANG ===\n' +
        'No. SEP: 1801R0010626V009999 | Kelas Rawat: KELAS II | Tgl. Lahir: 15-04-1975\n' +
        'Anamnesis: Demam 7 hari disertai batuk produktif dan sesak napas. Riwayat konsumsi Amlodipine 5 mg rutin.\n' +
        'Pemeriksaan: TD 130/80 mmHg, Nadi 98 x/m, SpO2 94%.\n' +
        'Foto Thorax: Tampak infiltrat konsolidasi pada lobus bawah paru kanan.\n' +
        'Terapi: Infus RL 20 tpm, Ceftriaxone 2x1 gr IV, Nebulizer Combivent.\n' +
        'Obat Pulang: Levofloxacin 500 mg (5 tablet)\n' +
        'DPJP: dr. Agung Pratama, Sp.P (TTD)\n\n' +
        '=== HALAMAN 3: RINCIAN TAGIHAN ===\n' +
        'Levofloxacin 500 mg (5 tablet) : Rp 45.000\n' +
        'Grand Total: Rp 4.850.000'
    };
    const res = runOfflineVerification(cleanClaim);
    expect(res.findings).toHaveLength(0);
    expect(res.riskScore).toBe(0);
    expect(res.status).toContain('Layak');
  });

  it('R04 TIDAK false positive jika pasien sempat takikardia di IGD (118 x/m) lalu membaik saat pulang (84 x/m)', () => {
    const res = runOfflineVerification({
      service: 'IGD',
      kelas: 'Kelas 3',
      diagUtama: 'R00.0',
      cpptText:
        'TTV Masuk IGD: Nadi 118 x/menit, EKG Sinus Tachycardia HR 118 bpm.\n' +
        'TTV Pulang: Nadi 84 x/menit.\n' +
        'DPJP: dr. Eko (TTD)'
    });
    expect(res.findings.some((f) => f.ruleCode === 'R04')).toBe(false);
  });
});
