// Referensi Estimasi Tarif INA-CBG (Permenkes 3/2023 — Estimasi Indikatif untuk Pembanding Internal RS)
// Catatan: Rumah Sakit dapat menyesuaikan tarif riil per tipe RS & Regional melalui panel Admin RS.

export const HOSPITAL_TIERS = {
  'RS_B_PEM_REG1': { label: 'RS Kelas B Pemerintah — Regional 1 (Default)', multiplier: 1.0 },
  'RS_A_PEM_REG1': { label: 'RS Kelas A Pemerintah — Regional 1', multiplier: 1.18 },
  'RS_C_PEM_REG1': { label: 'RS Kelas C Pemerintah — Regional 1', multiplier: 0.86 },
  'RS_D_PEM_REG1': { label: 'RS Kelas D Pemerintah — Regional 1', multiplier: 0.75 },
  'RS_B_PEM_REG2': { label: 'RS Kelas B Pemerintah — Regional 2', multiplier: 1.04 },
  'RS_B_PEM_REG3': { label: 'RS Kelas B Pemerintah — Regional 3', multiplier: 1.09 },
  'RS_B_PEM_REG4': { label: 'RS Kelas B Pemerintah — Regional 4', multiplier: 1.15 },
  'RS_B_PEM_REG5': { label: 'RS Kelas B Pemerintah — Regional 5', multiplier: 1.24 }
};

export const CLASS_MULTIPLIERS = {
  'Kelas 3': 1.0,
  'Kelas 2': 1.2,
  'Kelas 1': 1.4
};

// Tarif dasar kelas 3 (Rp) untuk kelompok CMG umum (Severity I, II, III)
export const DEFAULT_INACBG_GROUPS = [
  {
    cbgPrefix: 'J-4-16',
    name: 'Pneumonia & Infeksi Paru (RI)',
    service: 'Rawat Inap',
    icdPattern: /\b(J1[2-8]|J85|J86)\b/i,
    tariffs: { I: 3650000, II: 5450000, III: 8420000 }
  },
  {
    cbgPrefix: 'A-4-14',
    name: 'TB Paru / Infeksi Mikobakterium (RI)',
    service: 'Rawat Inap',
    icdPattern: /\b(A1[5-9])\b/i,
    tariffs: { I: 3980000, II: 5890000, III: 8950000 }
  },
  {
    cbgPrefix: 'A-4-10',
    name: 'Septikemia / Sepsis (RI)',
    service: 'Rawat Inap',
    icdPattern: /\b(A4[01])\b/i,
    tariffs: { I: 5900000, II: 9250000, III: 14800000 }
  },
  {
    cbgPrefix: 'I-4-12',
    name: 'Gagal Jantung / Hipertensi Jantung (RI)',
    service: 'Rawat Inap',
    icdPattern: /\b(I50|I11|I13)\b/i,
    tariffs: { I: 3850000, II: 5720000, III: 8890000 }
  },
  {
    cbgPrefix: 'G-4-14',
    name: 'Stroke Iskemik / Hemoragik (RI)',
    service: 'Rawat Inap',
    icdPattern: /\b(I6[0-4])\b/i,
    tariffs: { I: 4650000, II: 7320000, III: 11850000 }
  },
  {
    cbgPrefix: 'E-4-10',
    name: 'Diabetes Mellitus & Gangguan Metabolik (RI)',
    service: 'Rawat Inap',
    icdPattern: /\b(E1[0-4])\b/i,
    tariffs: { I: 3420000, II: 5180000, III: 7940000 }
  },
  {
    cbgPrefix: 'N-4-10',
    name: 'Gagal Ginjal / CKD / AKI (RI)',
    service: 'Rawat Inap',
    icdPattern: /\b(N1[7-9]|I12)\b/i,
    tariffs: { I: 4120000, II: 6350000, III: 9980000 }
  },
  {
    cbgPrefix: 'K-4-17',
    name: 'Gastroenteritis / Nyeri Abdomen & Infeksi Cerna (RI)',
    service: 'Rawat Inap',
    icdPattern: /\b(A0[19]|K29|K30|K92)\b/i,
    tariffs: { I: 2350000, II: 3480000, III: 5620000 }
  },
  {
    cbgPrefix: 'A-4-13',
    name: 'Demam Berdarah Dengue / Infeksi Virus (RI)',
    service: 'Rawat Inap',
    icdPattern: /\b(A9[01])\b/i,
    tariffs: { I: 2580000, II: 3890000, III: 6150000 }
  },
  {
    cbgPrefix: 'O-6-10',
    name: 'Operasi Sectio Caesarea (RI)',
    service: 'Rawat Inap',
    icdPattern: /\b(O82|O14)\b/i,
    procPattern: /\b74\.\d\b/,
    tariffs: { I: 5450000, II: 7120000, III: 9650000 }
  },
  {
    cbgPrefix: 'P-8-17',
    name: 'Neonatus / Ikterus / Asfiksia Neonatorum (RI)',
    service: 'Rawat Inap',
    icdPattern: /\b(P21|P59)\b/i,
    tariffs: { I: 2950000, II: 4680000, III: 7850000 }
  },
  {
    cbgPrefix: 'K-1-13',
    name: 'Prosedur Apendektomi / Bedah Abdomen (RI)',
    service: 'Rawat Inap',
    icdPattern: /\b(K35|K36|K37)\b/i,
    procPattern: /\b47\.0\d\b/,
    tariffs: { I: 5120000, II: 6890000, III: 9450000 }
  },
  {
    cbgPrefix: 'J-4-17',
    name: 'PPOK Eksaserbasi / Asma (RI)',
    service: 'Rawat Inap',
    icdPattern: /\b(J4[45])\b/i,
    tariffs: { I: 3350000, II: 4950000, III: 7650000 }
  },
  {
    cbgPrefix: 'D-4-13',
    name: 'Anemia & Gangguan Darah / Transfusi (RI)',
    service: 'Rawat Inap',
    icdPattern: /\b(D6[2-9])\b/i,
    tariffs: { I: 3180000, II: 4720000, III: 7250000 }
  },
  {
    cbgPrefix: 'H-2-36',
    name: 'Prosedur Operasi Katarak + IOL (RJTL)',
    service: 'Rawat Jalan',
    icdPattern: /\b(H2[567])\b/i,
    procPattern: /\b13\.[47]\d\b/,
    tariffs: { I: 4850000, II: 4850000, III: 4850000 }
  },
  {
    cbgPrefix: 'Q-5-44',
    name: 'Pelayanan Rawat Jalan Poli Spesialis (RJTL)',
    service: 'Rawat Jalan',
    icdPattern: /.*/,
    tariffs: { I: 285000, II: 285000, III: 285000 }
  },
  {
    cbgPrefix: 'Q-5-42',
    name: 'Pelayanan Gawat Darurat (IGD)',
    service: 'IGD',
    icdPattern: /.*/,
    tariffs: { I: 365000, II: 365000, III: 365000 }
  },
  {
    cbgPrefix: 'M-4-10',
    name: 'Rawat Inap Umum / Lain-lain (RI)',
    service: 'Rawat Inap',
    icdPattern: /.*/,
    tariffs: { I: 3100000, II: 4650000, III: 7100000 }
  }
];

const SEVERITY_III_COMORBIDS = /\b(A41|J96|R57|N17|G93\.4|K72|D65|J81|E1[01]\.1|I46)\b/i;
const SEVERITY_II_COMORBIDS = /\b(E87\.[126]|E43|D6[234]|D69\.6|J90|N18|I50|R13|O14\.1|N39\.0)\b/i;

export function estimateInaCbgComparison({
  service = 'Rawat Inap',
  kelas = 'Kelas 3',
  diagUtama = '',
  diagSekunder = '',
  prosedur = '',
  grandTotal = 0,
  cdiOpportunities = [],
  hospitalTier = 'RS_B_PEM_REG1',
  customTariffs = null
}) {
  const tier = HOSPITAL_TIERS[hospitalTier] || HOSPITAL_TIERS.RS_B_PEM_REG1;
  const classMult = service === 'Rawat Inap' ? (CLASS_MULTIPLIERS[kelas] || 1.0) : 1.0;

  const groups = Array.isArray(customTariffs) && customTariffs.length ? customTariffs : DEFAULT_INACBG_GROUPS;
  const diagMainStr = String(diagUtama || '').toUpperCase();
  const diagSecStr = String(diagSekunder || '').toUpperCase();
  const procStr = String(prosedur || '').toUpperCase();

  // Match group prioritizing same service and specific pattern
  let matched = null;
  for (const g of groups) {
    if (g.service !== service) continue;
    const isWildcard = g.icdPattern && g.icdPattern.source === '.*';
    if (isWildcard) continue;
    if ((g.icdPattern && g.icdPattern.test(diagMainStr)) || (g.procPattern && g.procPattern.test(procStr))) {
      matched = g;
      break;
    }
  }
  if (!matched) {
    matched = groups.find((g) => g.service === service && g.icdPattern && g.icdPattern.source === '.*') || groups[groups.length - 1];
  }

  let currentSeverity = 'I';
  if (service === 'Rawat Inap') {
    if (SEVERITY_III_COMORBIDS.test(diagSecStr)) currentSeverity = 'III';
    else if (SEVERITY_II_COMORBIDS.test(diagSecStr)) currentSeverity = 'II';
  }

  const baseTariff = (matched.tariffs && matched.tariffs[currentSeverity]) || 3000000;
  const estimatedTariff = Math.round((baseTariff * tier.multiplier * classMult) / 1000) * 1000;
  const billing = Number(grandTotal) || 0;
  const delta = billing > 0 ? estimatedTariff - billing : 0;

  // Estimate potential severity upgrade if CDI opportunities are confirmed by DPJP
  let potentialSeverity = currentSeverity;
  if (service === 'Rawat Inap' && Array.isArray(cdiOpportunities) && cdiOpportunities.length > 0) {
    const cdiCodes = cdiOpportunities.map((c) => c.code).join(' ');
    if (SEVERITY_III_COMORBIDS.test(cdiCodes)) potentialSeverity = 'III';
    else if (currentSeverity === 'I' && SEVERITY_II_COMORBIDS.test(cdiCodes)) potentialSeverity = 'II';
  }

  const potentialBase = (matched.tariffs && matched.tariffs[potentialSeverity]) || baseTariff;
  const potentialTariff = Math.round((potentialBase * tier.multiplier * classMult) / 1000) * 1000;
  const cdiPotentialGain = Math.max(0, potentialTariff - estimatedTariff);

  let financialStatus = 'Belum Ada Data Tagihan';
  if (billing > 0) {
    if (delta >= 0) financialStatus = 'Surplus (Aman Terhadap Plafon INA-CBG)';
    else if (Math.abs(delta) <= estimatedTariff * 0.2) financialStatus = 'Waspada Defisit Ringan';
    else financialStatus = 'Potensi Defisit Tinggi — Cek Kelengkapan CDI & Efisiensi';
  }

  return {
    cbgCode: `${matched.cbgPrefix}-${currentSeverity}`,
    groupName: matched.name,
    service,
    kelas,
    hospitalTierLabel: tier.label,
    currentSeverity,
    estimatedTariff,
    billing,
    delta,
    financialStatus,
    potentialSeverity,
    potentialCbgCode: `${matched.cbgPrefix}-${potentialSeverity}`,
    potentialTariff,
    cdiPotentialGain
  };
}
