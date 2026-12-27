import { describe, expect, it } from 'vitest';
import { CDI_SAMPLES } from '../src/data/samples.js';
import { analyzeCdiOpportunities } from '../src/core/cdiEngine.js';
import { estimateInaCbgComparison } from '../src/data/inacbg.js';

describe('Mesin CDI (16/16 Kasus C01–C16) & Pembanding INA-CBG', () => {
  it.each(CDI_SAMPLES)('$id ($title) mendeteksi peluang kode $expectedCode', (sample) => {
    const hits = analyzeCdiOpportunities(sample.text);
    expect(hits.length).toBeGreaterThan(0);
    const codes = hits.map((h) => h.code);
    expect(codes).toContain(sample.expectedCode);
  });

  it('tidak menyarankan kode CDI yang sudah dikoding sebelumnya', () => {
    const c01 = CDI_SAMPLES.find((c) => c.id === 'c01');
    const hits = analyzeCdiOpportunities(c01.text, 'J18.9, A41.9');
    expect(hits.some((h) => h.code === 'A41.9')).toBe(false);
  });

  it('menghitung estimasi tarif INA-CBG, selisih billing, dan potensi kenaikan severity CDI', () => {
    const cmp = estimateInaCbgComparison({
      service: 'Rawat Inap',
      kelas: 'Kelas 2',
      diagUtama: 'J18.9',
      diagSekunder: '',
      grandTotal: 6200000,
      cdiOpportunities: [{ code: 'A41.9', name: 'Sepsis' }],
      hospitalTier: 'RS_B_PEM_REG1'
    });
    expect(cmp.cbgCode).toBe('J-4-16-I');
    expect(cmp.potentialCbgCode).toBe('J-4-16-III');
    expect(cmp.estimatedTariff).toBeGreaterThan(0);
    expect(cmp.cdiPotentialGain).toBeGreaterThan(0);
    expect(cmp.delta).toBe(cmp.estimatedTariff - 6200000);
  });
});
