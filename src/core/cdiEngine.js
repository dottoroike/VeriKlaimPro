// Mesin Detektor Undercoding & Proteksi Severity (CDI) — Mendukung seluruh 16 pola C01–C16+

const CDI_RULES = [
  {
    code: 'A41.9',
    alreadyCodedRx: /\ba41(\.\d)?\b/i,
    name: 'Sepsis',
    severityImpact: 'Severity III',
    rx: /sofa\s*[:=>]?\s*[2-9]|laktat\s*[:=]?\s*[2-9]|prokalsitonin|norepinefrin|vasopresor/i,
    query: 'Mohon konfirmasi apakah kriteria Sepsis (A41.9) terpenuhi berdasarkan skor SOFA >= 2 / laktat / prokalsitonin / vasopresor?'
  },
  {
    code: 'J96.0',
    alreadyCodedRx: /\bj96(\.\d)?\b/i,
    name: 'Gagal Napas Akut',
    severityImpact: 'Severity III',
    rx: /pao2\s*<?\s*[345]\d|paco2\s*>?\s*[567]\d|spo2\s*[:=]?\s*(?:[678]\d)\s*%|intubasi|\bniv\b|ventilator/i,
    query: 'Apakah terdapat Gagal Napas Akut (J96.0) sesuai bukti AGD / hipoksemia berat (SpO2 < 90%) / penggunaan NIV/ventilator?'
  },
  {
    code: 'N17.9',
    alreadyCodedRx: /\bn17(\.\d)?\b/i,
    name: 'Acute Kidney Injury (AKI)',
    severityImpact: 'Severity III',
    rx: /kreatinin[^\n]{0,20}(?:[2-9]\.\d|1\.[6-9])|oliguria|ureum[^\n]{0,12}(?:[89]\d|\d{3})|urin\s*0\.[0-4]/i,
    query: 'Mohon klarifikasi adanya Acute Kidney Injury / AKI (N17.9) berdasarkan lonjakan kreatinin & oliguria.'
  },
  {
    code: 'E87.6',
    alreadyCodedRx: /\be87\.6\b/i,
    name: 'Hipokalemia',
    severityImpact: 'Severity II',
    rx: /kalium[^\n]{0,16}[12]\.\d|drip\s*kcl|\bkcl\b/i,
    query: 'Apakah Hipokalemia (E87.6) dapat ditegakkan sebagai diagnosis sekunder sesuai hasil kalium rendah & terapi koreksi KCl?'
  },
  {
    code: 'E87.1',
    alreadyCodedRx: /\be87\.1\b/i,
    name: 'Hiponatremia',
    severityImpact: 'Severity II',
    rx: /natrium[^\n]{0,18}1[012]\d|nacl\s*3%/i,
    query: 'Mohon konfirmasi diagnosis Hiponatremia (E87.1) sesuai kadar natrium serum & koreksi NaCl 3%.'
  },
  {
    code: 'E43',
    alreadyCodedRx: /\be43\b/i,
    name: 'Malnutrisi Energi-Protein Berat',
    severityImpact: 'Severity II',
    rx: /imt\s*[:=]?\s*1[2345](?:\.\d)?|albumin\s*[:=]?\s*[12]\.[0-4]|gizi\s*klinik|ahli\s*gizi|diet\s*tktp/i,
    query: 'Apakah Malnutrisi Berat (E43) terpenuhi berdasarkan data antropometri IMT/albumin & asuhan gizi klinik?'
  },
  {
    code: 'R57.x',
    alreadyCodedRx: /\br57(\.\d)?\b/i,
    name: 'Syok Hipovolemik / Septik',
    severityImpact: 'Severity III',
    rx: /td\s*[:=]?\s*[5678]\d\/|akral\s*dingin|dopamin|dobutamin|vasopresor|loading\s*(?:rl|kristaloid)/i,
    query: 'Mohon klarifikasi penegakan Syok (R57.1 / R57.2) sesuai hipotensi berat, akral dingin, dan terapi resusitasi/vasopresor.'
  },
  {
    code: 'G93.4/K72.9',
    alreadyCodedRx: /\b(g93\.4|k72(\.\d)?)\b/i,
    name: 'Ensefalopati Metabolik / Hepatik',
    severityImpact: 'Severity III',
    rx: /ensefalopati|asterixis|flapping\s*tremor|amonia|laktulosa[^\n]{0,30}lola|gcs\s*[:=]?\s*(?:[3-9]|1[0-2]|e[1-3]v[1-3]m[1-5])/i,
    query: 'Mohon konfirmasi diagnosis Ensefalopati Metabolik/Hepatik (G93.4 / K72.9) sesuai penurunan kesadaran (GCS), asterixis, dan terapi laktulosa/LOLA.'
  },
  {
    code: 'D64.9/D62',
    alreadyCodedRx: /\bd6[234](\.\d)?\b/i,
    name: 'Anemia Berat Pasca Perdarahan / Transfusi',
    severityImpact: 'Severity II',
    rx: /hb\s*[:=]?\s*[4567]\.\d|transfusi\s*prc/i,
    query: 'Mohon cantumkan Anemia sekunder (D62 pasca perdarahan akut atau D64.9) karena terdapat bukti Hb rendah dan transfusi PRC.'
  },
  {
    code: 'J90/J81',
    alreadyCodedRx: /\b(j90|j81)\b/i,
    name: 'Efusi Pleura / Edema Paru Akut',
    severityImpact: 'Severity II–III',
    rx: /efusi\s*pleura|pungsi\s*pleura|torakosentesis|bat[\-\s]*wing|edema\s*paru|furosemide\s*syringe\s*pump/i,
    query: 'Mohon konfirmasi kode Efusi Pleura (J90) atau Edema Paru Akut (J81) sebagai diagnosis sekunder sesuai temuan klinis/radiologi & tatalaksana.'
  },
  {
    code: 'D65/D69.6',
    alreadyCodedRx: /\b(d65|d69\.6)\b/i,
    name: 'Trombositopenia Berat / Koagulopati (DIC)',
    severityImpact: 'Severity II–III',
    rx: /trombosit[^\n]{0,30}(?:[1-4]\d[.,]?000)|d[\-\s]*dimer|pt\s*\d{2,}\s*detik|\bffp\b/i,
    query: 'Mohon klarifikasi penegakan Trombositopenia Berat (D69.6) atau Koagulopati/DIC (D65) sesuai hasil lab hemostasis/trombosit.'
  },
  {
    code: 'E11.1',
    alreadyCodedRx: /\be1[01]\.1\b/i,
    name: 'Ketoasidosis Diabetik / Asidosis Metabolik',
    severityImpact: 'Severity III',
    rx: /keton|kussmaul|drip\s*insulin|ph\s*7\.[012]/i,
    query: 'Apakah pasien memenuhi kriteria Ketoasidosis Diabetik (E11.1) atau Asidosis Metabolik (E87.2) sesuai AGD, keton, dan drip insulin?'
  },
  {
    code: 'R13',
    alreadyCodedRx: /\br13\b/i,
    name: 'Disfagia (Stroke / Pemasangan NGT)',
    severityImpact: 'Severity II',
    rx: /disfagia|gangguan\s*menelan|\bngt\b/i,
    query: 'Mohon konfirmasi kode sekunder Disfagia (R13) terkait gangguan menelan dan pemasangan NGT.'
  },
  {
    code: 'O14.1',
    alreadyCodedRx: /\bo14\.1\b/i,
    name: 'Preeklampsia Berat (PEB) + MgSO4',
    severityImpact: 'Severity II',
    rx: /(?:hamil|gravida|g\d+p\d+)[^\n]{0,120}(?:td\s*[:=]?\s*(?:1[6-9]\d|2\d\d)\/|mgso4|proteinuria\s*\+[234])/i,
    query: 'Mohon konfirmasi kode Preeklampsia Berat (O14.1) sesuai TD >= 160/110, proteinuria bermakna, dan protokol MgSO4.'
  }
];

export function analyzeCdiOpportunities(text, codedDiagnoses = '') {
  const txt = String(text || '').trim();
  if (!txt) return [];
  const codedStr = String(codedDiagnoses || '');
  return CDI_RULES.filter((rule) => {
    if (!rule.rx.test(txt)) return false;
    if (codedStr && rule.alreadyCodedRx.test(codedStr)) return false;
    return true;
  }).map((r) => ({
    code: r.code,
    name: r.name,
    severityImpact: r.severityImpact,
    query: r.query
  }));
}
