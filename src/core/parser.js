import { splitTextIntoPages } from './utils.js';

const ID_MONTHS = {
  januari: '01', jan: '01',
  februari: '02', feb: '02', peb: '02', pebruari: '02',
  maret: '03', mar: '03',
  april: '04', apr: '04',
  mei: '05', may: '05',
  juni: '06', jun: '06',
  juli: '07', jul: '07',
  agustus: '08', agu: '08', agt: '08', aug: '08',
  september: '09', sep: '09', sept: '09',
  oktober: '10', okt: '10', oct: '10',
  november: '11', nov: '11', nop: '11',
  desember: '12', des: '12', dec: '12'
};

export function normalizeDateString(raw) {
  if (!raw) return '';
  const s = String(raw).trim();
  if (/^\[TGL_LAHIR_\d+\]$/i.test(s)) return s.toUpperCase();
  // YYYY-MM-DD
  let m = s.match(/^((?:19|20)\d{2})[\/\-](\d{1,2})[\/\-](\d{1,2})$/);
  if (m) return `${m[3].padStart(2, '0')}/${m[2].padStart(2, '0')}/${m[1]}`;
  // DD/MM/YYYY or DD-MM-YYYY
  m = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-]((?:19|20)\d{2})$/);
  if (m) return `${m[1].padStart(2, '0')}/${m[2].padStart(2, '0')}/${m[3]}`;
  // DD Bulan YYYY
  m = s.match(/^(\d{1,2})\s+([A-Za-z]+)\s+((?:19|20)\d{2})$/i);
  if (m) {
    const mon = ID_MONTHS[m[2].toLowerCase()];
    if (mon) return `${m[1].padStart(2, '0')}/${mon}/${m[3]}`;
  }
  return s.replace(/-/g, '/');
}

function normClassNum(v) {
  if (!v) return '';
  const u = String(v).toUpperCase().trim();
  if (u === 'III' || u === '3') return '3';
  if (u === 'II' || u === '2') return '2';
  if (u === 'I' || u === '1') return '1';
  return u;
}

// Ekstraktor daftar obat + kuantitas secara generik dari potongan teks (Resume Pulang vs Rincian Tagihan)
export function extractDrugQuantities(segment) {
  const drugs = {};
  if (!segment) return drugs;
  // Pola: NamaObat [dosis] (qty unit) ATAU NamaObat [dosis] qty unit
  const rx = /\b([A-Za-z][A-Za-z0-9\-]{2,24}(?:\s+(?:ED|IV|SYR|TAB|CAP|DROP|INJ|CR|\d+\s*(?:mg|mcg|gr|g|ml|iu)))?)\s*(?:\(\s*|\s+)(\d{1,3})\s*(tab(?:let)?|kaps(?:ul)?|kapl(?:et)?|fls|flabot|btl|botol|vial|amp(?:ul)?|tube|sachet|strip|pcs)\b/gi;
  const ignoreWords = new Set(['pasien', 'rawat', 'inap', 'hari', 'bulan', 'tahun', 'obat', 'pulang', 'rincian', 'tagihan', 'total', 'kelas', 'halaman', 'sejak', 'selama', 'dosis', 'kali', 'minggu', 'usia', 'berat', 'tinggi']);
  let m;
  while ((m = rx.exec(segment)) !== null) {
    const rawName = m[1].trim().split(/\s+/)[0].toLowerCase();
    if (ignoreWords.has(rawName) || rawName.length < 4) continue;
    const qty = parseInt(m[2], 10);
    const unitRaw = m[3].toLowerCase();
    const unit = unitRaw.startsWith('tab') ? 'tab'
      : unitRaw.startsWith('kaps') || unitRaw.startsWith('kapl') ? 'kaps'
      : unitRaw.startsWith('fls') || unitRaw.startsWith('btl') || unitRaw.startsWith('botol') ? 'fls'
      : unitRaw.startsWith('vial') ? 'vial'
      : unitRaw.startsWith('amp') ? 'amp'
      : unitRaw;
    if (!drugs[rawName]) drugs[rawName] = { name: m[1].trim().split(/\s+/)[0], qty, unit };
  }
  return drugs;
}

export function findDrugQuantityMismatches(text) {
  const raw = String(text || '');
  // Pisahkan bagian Obat Pulang / Resume dengan bagian Rincian Tagihan / Billing
  const resumeMatch = raw.match(/Obat\s*Pulang\s*[:=]([\s\S]{0,600}?)(?=\n\s*(?:===|DPJP|Dokter|RINCIAN|Grand\s*Total|$))/i);
  const billingMatch = raw.match(/(?:RINCIAN\s*TAGIHAN|TAGIHAN\s*PASIEN|RINCIAN\s*BIAYA|BILLING)([\s\S]{0,1800})/i);
  if (!resumeMatch || !billingMatch) return [];

  const resumeDrugs = extractDrugQuantities(resumeMatch[1]);
  const billingDrugs = extractDrugQuantities(billingMatch[1]);
  const mismatches = [];

  for (const key of Object.keys(resumeDrugs)) {
    if (billingDrugs[key] && resumeDrugs[key].qty !== billingDrugs[key].qty) {
      mismatches.push({
        drug: resumeDrugs[key].name,
        resumeQty: `${resumeDrugs[key].qty} ${resumeDrugs[key].unit}`,
        billingQty: `${billingDrugs[key].qty} ${billingDrugs[key].unit}`
      });
    }
  }
  return mismatches;
}

export function parseStructuredClaimData(text, pageTexts) {
  const raw = String(text || '');
  const pages = Array.isArray(pageTexts) && pageTexts.length ? pageTexts : splitTextIntoPages(raw);

  // Nomor SEP (asli atau placeholder tersensor)
  const seps = Array.from(new Set((raw.match(/\b\d{4}[RS]\d{7}V\d{6}\b/gi) || []).map((s) => s.toUpperCase())));
  const maskedSeps = Array.from(new Set(raw.match(/\[SEP_\d+\]/g) || []));
  const allSeps = seps.length ? seps : maskedSeps;

  // Tanggal Lahir (angka & nama bulan Indonesia, dinormalisasi DD/MM/YYYY)
  const rawDobs = [];
  let m;
  const dobRe = /(?:Tgl\.?\s*Lahir|Tanggal\s*Lahir|DOB)[^\n]{0,20}?(\d{1,2}[\/\-]\d{1,2}[\/\-](?:19|20)\d{2}|(?:19|20)\d{2}[\/\-]\d{1,2}[\/\-]\d{1,2}|\d{1,2}\s+(?:Jan(?:uari)?|Feb(?:ruari)?|Peb(?:ruari)?|Mar(?:et)?|Apr(?:il)?|Mei|May|Jun(?:i)?|Jul(?:i)?|Agu(?:stus)?|Agt|Aug|Sep(?:t(?:ember)?)?|Okt(?:ober)?|Oct|Nov(?:ember)?|Nop|Des(?:ember)?|Dec)\s+(?:19|20)\d{2}|\[TGL_LAHIR_\d+\])/gi;
  while ((m = dobRe.exec(raw)) !== null) {
    const norm = normalizeDateString(m[1]);
    if (norm && !rawDobs.includes(norm)) rawDobs.push(norm);
  }

  // Tanggal SEP & Tanggal Rencana Kontrol
  const tglSepMatch = raw.match(/(?:Tgl\.?\s*SEP|Tanggal\s*SEP)\s*[:=]?\s*(\d{1,2}[\/\-]\d{1,2}[\/\-](?:19|20)\d{2})/i);
  const tglKontrolMatch = raw.match(/(?:Tgl\.?\s*(?:Rencana\s*)?Kontrol|Tanggal\s*(?:Surat\s*|Rencana\s*)?Kontrol)\s*[:=]?\s*(\d{1,2}[\/\-]\d{1,2}[\/\-](?:19|20)\d{2})/i);
  const tglSep = tglSepMatch ? normalizeDateString(tglSepMatch[1]) : '';
  const tglKontrol = tglKontrolMatch ? normalizeDateString(tglKontrolMatch[1]) : '';

  const rmMatch = raw.match(/(?:No\.?\s*RM|Rekam\s*Medis)\s*[:=]\s*([0-9\-A-Z_\[\]]{4,20})/i);
  const klsHakMatch = raw.match(/(?:Kls\.?\s*Hak|Hak\s*Kelas)\s*[:=]\s*(?:Kelas\s*)?([123I]+)/i);
  const klsRawatMatch = raw.match(/(?:Kelas\s*Rawat|Ruang\s*Kelas)\s*[:=]\s*(?:KELAS\s*)?([123I]+)/i);

  const poliMatches = [];
  const poliRe = /(?:Poli\s*Tujuan|Poli\/Unit|Unit\s*Pelayanan)\s*[:=]\s*([A-Za-z\s\/]{2,32}?)(?=\s*\||\s*\n|$)/gi;
  while ((m = poliRe.exec(raw)) !== null) {
    const p = m[1].trim().toUpperCase();
    if (p && !poliMatches.includes(p)) poliMatches.push(p);
  }

  // Grand Total / Total Biaya (mendukung berbagai label SIMRS)
  let grandTotal = 0;
  const totalRe = /(?:Grand\s*Total|Total\s*Tagihan|Jumlah\s*Tagihan|Total\s*Biaya|Jumlah\s*Biaya|Total\s*Keseluruhan)\s*[:=]?\s*\n?\s*(?:Rp\.?\s*)?([\d.,]{5,18})/gi;
  while ((m = totalRe.exec(raw)) !== null) {
    const clean = m[1].replace(/\./g, '').replace(/,\d{2}$/, '').replace(/[^\d]/g, '');
    const val = parseInt(clean, 10) || 0;
    if (val > grandTotal) grandTotal = val;
  }

  const icd10Found = Array.from(new Set(raw.match(/\b[A-TV-Z]\d{2}(?:\.\d{1,2})?\b/g) || []));
  const icd9Found = Array.from(new Set(raw.match(/\b\d{2}\.\d{1,2}\b/g) || []));

  // Semua pembacaan Nadi / HR
  const hrReadings = [];
  const hrRe = /(?:nadi|hr|heart\s*rate)\s*[:=]?\s*(\d{2,3})\s*(?:x\/m(?:enit|nt)?|kali\/m(?:enit|nt)?|bpm)/gi;
  while ((m = hrRe.exec(raw)) !== null) {
    const v = parseInt(m[1], 10);
    if (v >= 20 && v <= 260) hrReadings.push(v);
  }

  // Pembacaan Tekanan Darah (TD)
  const bpReadings = [];
  const bpRe = /(?:td|tekanan\s*darah|bp)\s*[:=]?\s*(\d{2,3})\s*\/\s*(\d{2,3})/gi;
  while ((m = bpRe.exec(raw)) !== null) {
    bpReadings.push({ sys: parseInt(m[1], 10), dia: parseInt(m[2], 10) });
  }

  // Nilai Lab kunci
  const trombositMatch = raw.match(/trombosit[^\n]{0,20}?(\d{2,3}(?:[.,]\d{3})|\d{5,6})/i);
  const trombosit = trombositMatch ? parseInt(trombositMatch[1].replace(/[.,]/g, ''), 10) : null;

  const albuminMatch = raw.match(/albumin(?:\s*serum)?\s*[:=]?\s*(\d[.,]\d{1,2})\s*(?:g\/dl|gr\/dl)?(?![\d%])/i)
    || raw.match(/(?:hasil\s*lab|lab|kadar)[^\n]{0,30}albumin(?:\s*serum)?\s*[:=]?\s*(\d(?:[.,]\d{1,2})?)\s*(?:g\/dl|gr\/dl)(?!\s*%)/i);
  const albumin = albuminMatch ? parseFloat(albuminMatch[1].replace(',', '.')) : null;

  const kreatininMatch = raw.match(/kreatinin(?:\s*serum)?\s*[:=]?\s*(\d+(?:[.,]\d{1,2})?)/i);
  const kreatinin = kreatininMatch ? parseFloat(kreatininMatch[1].replace(',', '.')) : null;

  const apgarMatch = raw.match(/apgar(?:\s*score)?\s*[:=]?\s*(\d{1,2})\s*[\/\-]\s*(\d{1,2})/i);
  const apgar = apgarMatch ? [parseInt(apgarMatch[1], 10), parseInt(apgarMatch[2], 10)] : null;

  const drugMismatches = findDrugQuantityMismatches(raw);

  return {
    pages,
    seps: allSeps,
    dobs: rawDobs,
    tglSep,
    tglKontrol,
    rm: rmMatch ? rmMatch[1] : '-',
    klsHak: klsHakMatch ? normClassNum(klsHakMatch[1]) : '',
    klsRawat: klsRawatMatch ? normClassNum(klsRawatMatch[1]) : '',
    polis: poliMatches,
    grandTotal,
    icd10Found,
    icd9Found,
    hrReadings,
    bpReadings,
    trombosit,
    albumin,
    kreatinin,
    apgar,
    drugMismatches
  };
}
