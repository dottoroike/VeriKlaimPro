import { RULES_BY_CODE } from '../data/rules.js';
import { estimateInaCbgComparison } from '../data/inacbg.js';
import { analyzeCdiOpportunities } from './cdiEngine.js';
import { parseStructuredClaimData } from './parser.js';
import { findPageOfPattern, formatRupiah, normalizeText, splitTextIntoPages } from './utils.js';

// Mesin Luring Lengkap 52 Aturan BAK (R01–R52) + Rekonsiliasi Lintas-Halaman + Pembanding INA-CBG

export function runOfflineVerification(payload, options = {}) {
  const text = String(payload.cpptText || '');
  const norm = normalizeText(text);
  const pages = splitTextIntoPages(text);
  const parsed = parseStructuredClaimData(text, pages);
  const diagExplicit = normalizeText([payload.diagUtama, payload.diagSekunder].join(' '));
  const diagAll = normalizeText([payload.diagUtama, payload.diagSekunder, text].join(' '));
  const procAll = normalizeText([payload.prosedur, text].join(' '));
  const service = payload.service || 'Rawat Inap';
  const kelas = payload.kelas || 'Kelas 3';

  const findings = [];
  const reconRows = [];

  function addFinding(ruleCode, severity, title, evidence, action, role, pageRegex) {
    const meta = RULES_BY_CODE[ruleCode];
    findings.push({
      id: `F_${ruleCode}_${findings.length + 1}`,
      ruleCode,
      severity: severity || (meta && meta.severity) || 'Tinggi',
      title: title || (meta && meta.title) || ruleCode,
      evidence,
      action: action || (meta && meta.action) || '-',
      role: role || (meta && meta.role) || 'Koder RS',
      page: pageRegex ? findPageOfPattern(pages, pageRegex) : null
    });
  }

  // =========================================================================
  // A. REKONSILIASI LINTAS-HALAMAN (R29, R30, R31, R32, R33, R37)
  // =========================================================================
  reconRows.push({
    field: 'Nomor SEP',
    sourceA: parsed.seps[0] || 'Tidak ditemukan',
    sourceB: parsed.seps.length > 1 ? parsed.seps.slice(1).join(', ') : (parsed.seps[0] || '-'),
    status: parsed.seps.length > 1 ? 'Beda' : (parsed.seps.length === 1 ? 'Sesuai' : 'Cek'),
    page: findPageOfPattern(pages, /SEP/i)
  });
  if (parsed.seps.length > 1) {
    const escapedSecond = parsed.seps[1].replace(/[[\]]/g, '\\$&');
    addFinding(
      'R29', 'Kritis', 'Multi-SEP / Nomor SEP Berbeda Lintas Halaman',
      `Terdeteksi lebih dari 1 nomor SEP pada berkas: ${parsed.seps.join(' vs ')}`,
      null, 'Admisi/SIMRS', new RegExp(escapedSecond, 'i')
    );
  }

  reconRows.push({
    field: 'Tanggal Lahir',
    sourceA: parsed.dobs[0] || '-',
    sourceB: parsed.dobs.length > 1 ? parsed.dobs.slice(1).join(', ') : (parsed.dobs[0] || '-'),
    status: parsed.dobs.length > 1 ? 'Beda' : (parsed.dobs.length === 1 ? 'Sesuai' : 'Cek'),
    page: findPageOfPattern(pages, /Lahir|DOB/i)
  });
  if (parsed.dobs.length > 1) {
    addFinding(
      'R30', 'Kritis', 'Selisih Tanggal Lahir Antar Dokumen',
      `Tanggal lahir tidak konsisten lintas halaman: ${parsed.dobs.join(' vs ')}`,
      null, 'Admisi/SIMRS', /Tgl\.?\s*Lahir|Tanggal\s*Lahir/i
    );
  }

  const hasPns = /pensiun\s*pns|pns\s*daerah|\bppu\b/i.test(text);
  const hasPbi = /bpjs\s*pbi|\bpbi\b/i.test(text);
  const classMismatch = (parsed.klsHak && parsed.klsRawat && parsed.klsHak !== parsed.klsRawat) || (hasPns && hasPbi);
  reconRows.push({
    field: 'Hak Kelas / Kepesertaan',
    sourceA: (parsed.klsHak ? `Hak Kelas ${parsed.klsHak}` : kelas) + (hasPns ? ' (PNS/PPU)' : ''),
    sourceB: (parsed.klsRawat ? `Rawat Kelas ${parsed.klsRawat}` : '-') + (hasPbi ? ' (PBI)' : ''),
    status: classMismatch ? 'Beda' : 'Sesuai',
    page: findPageOfPattern(pages, /Kls\.?\s*Hak|Kelas\s*Rawat|PBI/i)
  });
  if (classMismatch) {
    addFinding(
      'R31', 'Tinggi', 'Ketidaksesuaian Hak Kelas / Segmen Kepesertaan',
      `Hak kelas/segmen pada SEP (${parsed.klsHak || kelas}${hasPns ? ' PNS/PPU' : ''}) berbeda dengan kelas rawat/cara bayar tagihan (${parsed.klsRawat || '-'}${hasPbi ? ' PBI' : ''}).`,
      null, 'Admisi/SIMRS', /Kelas\s*Rawat|PBI/i
    );
  }

  if (parsed.polis.length > 1) {
    reconRows.push({
      field: 'Poli Tujuan vs Unit',
      sourceA: parsed.polis[0],
      sourceB: parsed.polis.slice(1).join(', '),
      status: 'Beda',
      page: findPageOfPattern(pages, /Poli\/Unit|Unit\s*Pelayanan/i)
    });
    addFinding(
      'R32', 'Tinggi', 'Perbedaan Poli Tujuan SEP vs Unit Pelayanan',
      `Poli pada SEP (${parsed.polis[0]}) berbeda dengan unit pelayanan pada resume (${parsed.polis.slice(1).join(', ')}).`,
      null, 'Admisi/SIMRS', /Poli\/Unit|Unit\s*Pelayanan/i
    );
  }

  // R33: Tanggal Surat Kontrol sama dengan Tanggal SEP
  if ((parsed.tglSep && parsed.tglKontrol && parsed.tglSep === parsed.tglKontrol) ||
      /tanggal\s*surat\s*kontrol\s*sama\s*dengan\s*tanggal\s*sep/i.test(text)) {
    reconRows.push({
      field: 'Tgl SEP vs Surat Kontrol',
      sourceA: parsed.tglSep || 'Tgl SEP',
      sourceB: parsed.tglKontrol || 'Sama dengan Tgl SEP',
      status: 'Beda',
      page: findPageOfPattern(pages, /Kontrol|SEP/i)
    });
    addFinding(
      'R33', 'Sedang', 'Tanggal Surat Kontrol Sama dengan Tanggal SEP',
      `Tanggal rencana kontrol (${parsed.tglKontrol || 'sama'}) identik dengan tanggal SEP (${parsed.tglSep || 'awal'}).`,
      null, 'Admisi/SIMRS', /Kontrol/i
    );
  }

  // R37: Irisan Rawat Inap + Rawat Jalan hari sama
  if ((service === 'Rawat Inap' || /rawat\s*inap/i.test(text)) &&
      /rawat\s*jalan[^\n]{0,80}(?:tanggal\s*yang\s*sama|hari\s*sama)|kunjungan\s*ganda\s*hari\s*sama|irisan\s*rawat\s*inap/i.test(text)) {
    addFinding(
      'R37', 'Kritis', 'Irisan Rawat Inap / Kunjungan Ganda pada Tanggal yang Sama',
      'Terdeteksi klaim Rawat Jalan Poli pada tanggal yang sama dengan episode Rawat Inap.',
      null, 'Admisi/SIMRS', /rawat\s*jalan|kunjungan\s*poli|irisan/i
    );
  }

  // =========================================================================
  // B. REKONSILIASI OPERASI, IMPLANT & FARMASI (R21, R38, R39, R40, R41, R42)
  // =========================================================================
  const isAfakiaWithIol = /afakia/i.test(text) && (/iol|aspheric|foldable\s*lens|13\.71/i.test(text) || /13\.71/.test(procAll));
  const noSeriKosong = /no\.?\s*seri\s*implant[^\n]{0,35}(?:kosong|tidak\s*diisi|:\s*\-\s*$|\-\s*$)/im.test(text);
  if (isAfakiaWithIol || noSeriKosong) {
    reconRows.push({
      field: 'Laporan Operasi vs Tagihan IOL',
      sourceA: /afakia/i.test(text) ? 'Paska Bedah: AFAKIA / Seri IOL Kosong' : 'No. Seri IOL Kosong',
      sourceB: 'Tagihan Lensa IOL / Kode 13.71',
      status: 'Beda',
      page: findPageOfPattern(pages, /Laporan\s*Operasi|Afakia|Implant/i)
    });
    addFinding(
      'R21', 'Kritis', 'Kontradiksi Laporan Operasi (Afakia / No. Seri IOL Kosong) vs Tagihan Lensa',
      'Laporan operasi mencatat paska bedah AFAKIA dan/atau No. Seri Implant kosong, namun rincian tagihan/kode 13.71 menagihkan lensa IOL.',
      null, 'DPJP', /Laporan\s*Operasi|Afakia|Implant/i
    );
  }

  // R39: Rekonsiliasi kuantitas obat Resume Pulang vs Rincian Tagihan secara GENERIK
  if (parsed.drugMismatches.length > 0) {
    const desc = parsed.drugMismatches.map((d) => `${d.drug} (Resume: ${d.resumeQty} vs Tagihan: ${d.billingQty})`).join('; ');
    reconRows.push({
      field: 'Kuantitas Obat Resume vs Billing',
      sourceA: parsed.drugMismatches.map((d) => `${d.drug} ${d.resumeQty}`).join(', '),
      sourceB: parsed.drugMismatches.map((d) => `${d.drug} ${d.billingQty}`).join(', '),
      status: 'Beda',
      page: findPageOfPattern(pages, /Rincian\s*Tagihan|Obat\s*Pulang/i)
    });
    addFinding(
      'R39', 'Sedang', 'Selisih Kuantitas Obat Resume Pulang vs Rincian Tagihan',
      `Selisih jumlah obat lintas dokumen: ${desc}.`,
      null, 'Farmasi/Kasir', /Rincian\s*Tagihan|Tagihan/i
    );
  }

  // R40: BMHP Bedah / Alkes OK di Obat Pulang
  if (/obat\s*pulang[^\n]{0,200}(?:spuit|vicryl|benang|prolene|kasa\s*steril\s*ok|catgut|bisturi|silk\s*\d)/i.test(text)) {
    addFinding(
      'R40', 'Sedang', 'BMHP Ruang Operasi Masuk Daftar Obat Pulang',
      'Terdeteksi item BMHP/alkes kamar operasi (spuit/benang jahit/kasa OK) tercetak pada daftar Obat Pulang pasien.',
      null, 'Farmasi/Kasir', /Obat\s*Pulang/i
    );
  }

  // R38: Fragmentasi Obat Kronis PRB 7 Hari (diperketat agar tidak false positive pada "demam 7 hari")
  const hasChronicDrug7Tab = /(?:candesartan|amlodipine|metformin|bisoprolol|captopril|ramipril|valsartan|glimepiride|simvastatin|atorvastatin)[^\n]{0,40}\b7\s*(?:tab(?:let)?|kaps(?:ul)?)\b/i.test(text);
  const hasPrbTag7Day = /(?:prb|prolanis)/i.test(text) && /\b7\s*(?:tab(?:let)?|kaps(?:ul)?)\b/i.test(text);
  if (hasChronicDrug7Tab || hasPrbTag7Day) {
    addFinding(
      'R38', 'Tinggi', 'Pola Fragmentasi Obat Kronis PRB 7 Hari',
      'Terdeteksi pemberian obat kronis (HT/DM/Jantung) sebanyak 7 tablet/kapsul pada peserta PRB/Prolanis tanpa skema kronis 23+7 hari atau diagnosis kronis selaras.',
      null, 'Farmasi/Kasir', /PRB|Prolanis|Candesartan|Amlodipine|Metformin|Bisoprolol/i
    );
  }

  // R41: Obat Lini 3 / Restriksi Fornas tanpa bukti kultur/indikasi
  const hasR41CultureEvidence = /(?<!tidak\s*(?:terdapat|ada)\s*)(?<!tanpa\s*)(?:hasil\s*kultur\s*[:=][^\n]{0,50}(?:resisten|sensitif|esbl|mrsa|positif)|kultur\s*(?:darah|sputum|urin)\s*[:=][^\n]{0,40}(?:esbl|mrsa|resisten)|bukti\s*gagal\s*lini\s*pertama)/i.test(text);
  if (/\b(meropenem|vancomycin|vankomisin|imipenem|doripenem|tigecycline|linezolid|piperacillin|cefepime)\b/i.test(text) && !hasR41CultureEvidence) {
    addFinding(
      'R41', 'Tinggi', 'Antibiotik Lini 3 / Obat Restriksi Fornas Tanpa Bukti Kultur/Restriksi',
      'Ditemukan penggunaan antibiotik lini 3 (mis. Meropenem/Vancomycin/Cefepime) tanpa lampiran hasil kultur sensitivitas atau bukti kegagalan lini pertama sesuai Fornas.',
      null, 'Farmasi/Kasir', /meropenem|vancomycin|cefepime|imipenem|fornas/i
    );
  }

  // R42: Pemberian Albumin tanpa kadar Albumin < 2.5 g/dL (atau tanpa lab)
  if (/(?:human\s*albumin|injeksi\s*albumin|albumin\s*20%|albumin\s*25%|infus\s*albumin)/i.test(text)) {
    const albMissingOrHigh = parsed.albumin === null || parsed.albumin >= 2.5;
    if (albMissingOrHigh) {
      addFinding(
        'R42', 'Tinggi', 'Pemberian Albumin Tidak Memenuhi Syarat Kadar Albumin < 2.5 g/dL',
        parsed.albumin !== null
          ? `Terdapat tagihan Human Albumin sementara kadar albumin serum tercatat ${parsed.albumin} g/dL (>= 2.5 g/dL).`
          : 'Terdapat pemberian Human Albumin tanpa lampiran hasil laboratorium albumin serum pre-pemberian.',
        null, 'Farmasi/Kasir', /albumin/i
      );
    }
  }

  // =========================================================================
  // C. KLINIS, KODING, KEBIDANAN, OPERASI & FRAGMENTASI (LENGKAP 52 ATURAN)
  // =========================================================================

  // R04: Tachycardia (R00.0) bertentangan dengan SELURUH pembacaan TTV/EKG
  const isTachy = /\br00\.0\b|tachycardia|takikardi/i.test(diagAll);
  if (isTachy && parsed.hrReadings.length > 0) {
    const maxHr = Math.max(...parsed.hrReadings);
    if (maxHr < 100) {
      reconRows.push({
        field: 'Diagnosis R00.0 vs TTV/EKG',
        sourceA: 'Tachycardia (R00.0)',
        sourceB: `Nadi/EKG maks ${maxHr} x/m (Normal < 100)`,
        status: 'Beda',
        page: findPageOfPattern(pages, /EKG|Nadi|R00\.0/i)
      });
      addFinding(
        'R04', 'Kritis', 'Diagnosis Tachycardia (R00.0) Bertentangan dengan Nadi/EKG',
        `Pasien dikoding R00.0 (Tachycardia), padahal seluruh catatan TTV/EKG menunjukkan frekuensi tertinggi ${maxHr} x/menit (< 100 x/m).`,
        null, 'DPJP', /EKG|Nadi|HR/i
      );
    }
  }

  // Daftar aturan deklaratif lengkap (mencakup seluruh sisa dari 52 aturan BAK)
  const BAK_CHECKS = [
    {
      code: 'R01',
      test: () => (/\ba1[56](\.\d)?\b|\btb\s*paru/i.test(diagAll)) && (/\bj18(\.\d)?\b|pneumonia/i.test(diagAll)) &&
        !/kultur\s*sputum[^\n]{0,40}(?:positif|tumbuh|klebsiella|pseudomonas|streptococcus|staphylococcus)/i.test(text),
      ev: 'Ditemukan kode TB Paru bersamaan dengan Pneumonia (J18.9) tanpa bukti kultur bakteri sekunder terpisah.',
      pageRx: /A1[56]|J18|TB\s*Paru|Pneumonia/i
    },
    {
      code: 'R02',
      test: () => (/\be45\b|stunting/i.test(diagAll)) && !/z[\-\s]*score\s*[:=<]?\s*[\-\d]|kurva\s*who[^\n]{0,30}(?:terlampir|<-2|sd)/i.test(text),
      ev: 'Kode Stunting (E45) terdeteksi tanpa lampiran kurva Z-score WHO dan catatan intervensi gizi khusus.',
      pageRx: /E45|Stunting/i
    },
    {
      code: 'R03',
      test: () => /\bz09\.8\b/i.test(diagAll) && (service === 'IGD' || /poli\s*tujuan\s*[:=]\s*igd|poli\s*gigi/i.test(text)),
      ev: 'Kode kontrol Z09.8 diajukan pada pelayanan IGD / kunjungan akut.',
      pageRx: /Z09\.8|IGD/i
    },
    {
      code: 'R05',
      test: () => /\bi10\b/i.test(diagAll) && /\b(i50|n18)(\.\d)?\b/i.test(diagAll),
      ev: 'Hipertensi (I10) dikoding terpisah dari gagal jantung (I50) atau penyakit ginjal kronik (N18), tidak memakai kode kombinasi I11/I12/I13.',
      pageRx: /I10|I50|N18|Hipertensi/i
    },
    {
      code: 'R06',
      test: () => /\be11\.9\b/i.test(diagAll) && /ulkus|gangren|nefropati|retinopati|neuropati|ketoasidosis|\bl97\b/i.test(diagAll),
      ev: 'Kode DM tanpa komplikasi (E11.9) bertentangan dengan bukti klinis komplikasi DM pada berkas.',
      pageRx: /E11\.9|ulkus|gangren|L97/i
    },
    {
      code: 'R07',
      test: () => /\bd64\.9\b/i.test(diagAll) && /\b(c\d{2}|n18)(\.\d)?\b|ckd\s*stage|keganasan|karsinoma/i.test(diagAll) &&
        !/\bd63\.[08]\b/i.test(diagExplicit || diagAll.replace(/(?:tanpa|belum|bukan)[^\n]{0,40}d63\.[08]/gi, '')),
      ev: 'Anemia pada pasien CKD/keganasan dikoding D64.9 tanpa kode dagger-asterisk D63.0*/D63.8* yang sesuai.',
      pageRx: /D64\.9|N18|CKD|Anemia/i
    },
    {
      code: 'R08',
      test: () => (/\ba41(\.\d)?\b|\bsepsis\b/i.test(diagAll)) && !/sofa\s*[:=>]?\s*[2-9]|laktat\s*[:=]?\s*\d|prokalsitonin\s*[:=]?\s*\d|kultur\s*darah[^\n]{0,30}(?:positif|tumbuh)/i.test(text),
      ev: 'Diagnosis Sepsis (A41.x) tidak disertai perhitungan skor SOFA >= 2, kadar laktat/prokalsitonin, maupun bukti kultur darah.',
      pageRx: /A41|Sepsis/i
    },
    {
      code: 'R09',
      test: () => (/\bj96(\.\d)?\b|gagal\s*napas/i.test(diagAll)) && !/agd\s*[:=]|pao2\s*[:=<]?\s*\d|paco2\s*[:=>]?\s*\d|spo2\s*[:=]?\s*[678]\d|ventilator|\bniv\b|intubasi/i.test(text),
      ev: 'Kode Gagal Napas (J96.x) belum didukung hasil AGD, catatan hipoksemia berat (SpO2 < 90%), atau bantuan napas intensif.',
      pageRx: /J96|Gagal\s*Napas/i
    },
    {
      code: 'R10',
      test: () => /\bi6[13](\.\d)?\b/i.test(diagAll) && !/(?:ct[\s\-]*scan|mri)\s*(?:kepala|otak)[^\n]{0,60}(?:infark|perdarahan|hipodens|hiperdens|iskemik|hemoragik|lacunar|tampak)/i.test(text),
      ev: 'Diagnosis stroke spesifik (I61/I63) belum melampirkan bacaan ekspertise CT-Scan/MRI kepala.',
      pageRx: /I6[13]|Stroke|CT/i
    },
    {
      code: 'R11',
      test: () => /\bj18(\.\d)?\b/i.test(diagExplicit || diagAll) && !/\ba1[56]\b/i.test(diagAll) &&
        !/(?:foto\s*thorax|ro\s*thorax|rontgen\s*thorax|cxr)[^\n]{0,80}(?:infiltrat|konsolidasi|bronkopneumonia|perselubungan|pneumonia)/i.test(text),
      ev: 'Diagnosis Pneumonia (J18.9) belum disertai hasil bacaan foto thorax (infiltrat/konsolidasi).',
      pageRx: /J18|Pneumonia|Thorax/i
    },
    {
      code: 'R12',
      test: () => /\bn39\.0\b/i.test(diagAll) && !/(?:urinalisis|urin\s*lengkap|leukosit\s*urin|leukosituria|bakteriuria|nitrit\s*positif|kultur\s*urin)/i.test(text),
      ev: 'Diagnosis ISK (N39.0) belum didukung hasil urinalisis (leukosituria/nitrit/bakteriuria) atau kultur urin.',
      pageRx: /N39\.0|ISK/i
    },
    {
      code: 'R13',
      test: () => (/\ba01\.0\b|demam\s*tifoid|typhoid/i.test(diagAll)) && !/(?:tubex\s*[:=>]?\s*[4-9]|widal\s*[:=]?\s*1\/(?:160|320|640)|salmonella|igg\s*igm\s*salmonella|kultur\s*darah[^\n]{0,30}salmonella)/i.test(text),
      ev: 'Diagnosis Demam Tifoid (A01.0) tidak disertai hasil penunjang Tubex >= 4, Widal bermakna, atau kultur darah.',
      pageRx: /A01\.0|Tifoid/i
    },
    {
      code: 'R14',
      test: () => /\ba91\b/i.test(diagAll) && (
        (parsed.trombosit !== null && parsed.trombosit >= 100000) ||
        !/hemokonsentrasi|kenaikan\s*ht|efusi\s*pleura|asites|kebocoran\s*plasma|ht\s*naik/i.test(text)
      ),
      ev: parsed.trombosit !== null && parsed.trombosit >= 100000
        ? `Kode DBD/DHF (A91) diajukan padahal trombosit tercatat ${parsed.trombosit.toLocaleString('id-ID')}/uL (>= 100.000) dan tanpa bukti kebocoran plasma.`
        : 'Kode DBD/DHF (A91) belum melampirkan bukti kebocoran plasma (kenaikan Ht >= 20% / efusi / asites).',
      pageRx: /A91|DBD|Dengue|Trombosit/i
    },
    {
      code: 'R15',
      test: () => /\be87\.[16]\b/i.test(diagAll) && (
        !/kalium\s*[:=]?\s*\d|natrium\s*[:=]?\s*\d|k\s*[:=]\s*[123]\.\d|na\s*[:=]\s*1[0-3]\d/i.test(text) ||
        !/kcl|nacl\s*3%|koreksi\s*(?:kalium|natrium|elektrolit)|ksr/i.test(text)
      ),
      ev: 'Diagnosis sekunder Hipokalemia/Hiponatremia (E87.6/E87.1) belum lengkap bukti lab elektrolit abnormal dan terapi koreksinya.',
      pageRx: /E87\.[16]|Hipokalemia|Hiponatremia/i
    },
    {
      code: 'R16',
      test: () => (/\bp59(\.\d)?\b|ikterus\s*neonat/i.test(diagAll) || /\b99\.83\b|fototerapi/i.test(procAll)) && !/bilirubin[^\n]{0,20}\d/i.test(text),
      ev: 'Klaim Ikterus Neonatorum / Fototerapi (99.83) belum melampirkan kadar bilirubin serum.',
      pageRx: /P59|99\.83|Fototerapi|Ikterus/i
    },
    {
      code: 'R17',
      test: () => (/\bo82(\.\d)?\b/i.test(diagAll) || /\b74\.[0-9]\b/.test(procAll)) &&
        !/(?:cpd|disproporsi|fetal\s*distress|gawat\s*janin|bekas\s*sc|riwayat\s*sc|plasenta\s*previa|letak\s*sungsang|lintang|oligohidramnion|preeklampsia|eklampsia|peb|kpd\s*lama|kala\s*[12]\s*lama|gagal\s*induksi|solusio)/i.test(text),
      ev: 'Tindakan Sectio Caesarea (O82 / 74.x) tidak mencantumkan indikasi medis spesifik (CPD, fetal distress, bekas SC, plasenta previa, malpresentasi, PEB, dll.).',
      pageRx: /O82|74\.\d|Sectio|Caesarea/i
    },
    {
      code: 'R18',
      test: () => /\bo14\.1\b/i.test(diagAll) && (
        !(parsed.bpReadings.some((b) => b.sys >= 160 || b.dia >= 110)) ||
        !/(?:proteinuria\s*\+[234]|protein\s*urin\s*\+[234]|mgso4)/i.test(text)
      ),
      ev: 'Diagnosis Preeklampsia Berat (O14.1) belum didukung TD >= 160/110 mmHg, proteinuria bermakna, dan/atau protokol MgSO4.',
      pageRx: /O14\.1|Preeklampsia|MgSO4/i
    },
    {
      code: 'R19',
      test: () => (/\bo0[3-6](\.\d)?\b/i.test(diagAll) && /\b69\.0[129]\b|kuretase/i.test(procAll)) &&
        !/(?:usg|ultrasonografi)[^\n]{0,80}(?:sisa\s*konsepsi|blighted|inkomplit|kantong\s*gestasi|jaringan|endometrium|tampak)/i.test(text),
      ev: 'Tindakan kuretase / abortus (O03–O06 / 69.0x) belum melampirkan hasil pemeriksaan USG konfirmasi.',
      pageRx: /O0[3-6]|69\.0|Kuretase/i
    },
    {
      code: 'R20',
      test: () => /\bp21(\.\d)?\b/i.test(diagAll) && (
        !parsed.apgar || (parsed.apgar[0] >= 7 && parsed.apgar[1] >= 7)
      ),
      ev: parsed.apgar
        ? `Diagnosis Asfiksia Neonatorum (P21.x) bertentangan dengan skor APGAR normal (${parsed.apgar[0]}/${parsed.apgar[1]} >= 7).`
        : 'Diagnosis Asfiksia Neonatorum (P21.x) belum mencantumkan nilai skor APGAR menit ke-1 dan ke-5.',
      pageRx: /P21|Asfiksia|APGAR/i
    },
    {
      code: 'R22',
      test: () => /otover|katarak\s*ke[\-\s]*[3-9]|operasi\s*katarak[^\n]{0,40}ke[\-\s]*[3-9]/i.test(text),
      ev: 'Terdeteksi indikasi riwayat operasi katarak melebihi 2 kali (OTOVER) pada kartu peserta yang sama.',
      pageRx: /OTOVER|Katarak|13\.41/i
    },
    {
      code: 'R23',
      test: () => (/\b86\.59\b|unbundling/i.test(procAll)) && (/\b(47\.0\d|74\.\d|79\.3\d|51\.2\d|53\.\d\d|68\.\d\d)\b|apendektomi|laparotomi|orif|sectio/i.test(procAll)),
      ev: 'Kode penjahitan kulit/prosedur minor (86.59) dikoding terpisah dari paket prosedur operasi utama (risiko unbundling).',
      pageRx: /86\.59|47\.0|79\.3|Unbundling/i
    },
    {
      code: 'R24',
      test: () => (/\b88\.76\b|usg\s*abdomen/i.test(procAll)) &&
        !/(?:hepar|lien|ginjal|ren\s*dextra|vesika\s*urinaria|kandung\s*empedu|cholelithiasis|kesan\s*usg|ekspertise\s*usg\s*[:=])/i.test(text),
      ev: 'Prosedur USG Abdomen (88.76) tercantum pada klaim namun tidak ditemukan uraian temuan organ / lembar ekspertise USG.',
      pageRx: /88\.76|USG\s*Abdomen/i
    },
    {
      code: 'R25',
      test: () => (/\b99\.04\b|transfusi\s*(?:darah|prc)/i.test(procAll)) && (
        !/hb\s*(?:pre|awal|masuk)?\s*[:=]?\s*\d+(?:[.,]\d)?/i.test(text) ||
        !/(?:no\.?\s*kantong|nomor\s*kantong|kantong\s*pmi|utd\s*[:=]|bag\s*no)/i.test(text)
      ),
      ev: 'Prosedur Transfusi Darah (99.04) belum lengkap bukti Hb pre-transfusi dan/atau nomor kantong PMI/UTD.',
      pageRx: /99\.04|Transfusi|PRC/i
    },
    {
      code: 'R26',
      test: () => /\b86\.22\b/.test(procAll) && !/(?:eksisi\s*tajam|kamar\s*operasi|\bok\b|anestesi|nekrotomi\s*tajam|scalpel|bisturi|jaringan\s*subkutis|fasia|laporan\s*operasi)/i.test(text),
      ev: 'Kode Excisional Debridement (86.22) diajukan padahal catatan hanya menunjukkan perawatan luka/ganti perban biasa (seharusnya 86.28 non-excisional).',
      pageRx: /86\.22|Debridement|perawatan\s*luka/i
    },
    {
      code: 'R27',
      test: () => {
        const cleaned = text.replace(/(?:tanpa|tidak\s*(?:ada|terdapat|dilampirkan)|belum)[^\n.]{0,65}/gi, '');
        return (/\b(45\.1[36]|45\.2[35])\b|endoskopi|kolonoskopi|gastroskopi/i.test(procAll)) &&
          !/(?:mukosa|antrum|fundus|duodenum|esofagus|kolon|ulserasi|erosi|polip|kesan\s*endoskopi|foto\s*endoskopi|dokumentasi\s*visual)/i.test(cleaned);
      },
      ev: 'Tindakan Endoskopi / Kolonoskopi belum disertai laporan temuan mukosa dan dokumentasi visual bertandatangan DPJP.',
      pageRx: /45\.[12]|Endoskopi|Kolonoskopi/i
    },
    {
      code: 'R28',
      test: () => {
        const cleaned = text.replace(/(?:tanpa|tidak\s*(?:ada|terdapat)|bukan)[^\n.]{0,65}/gi, '');
        return (/\b(57\.94|96\.04)\b/i.test(procAll)) && (
          (/\b57\.94\b/.test(procAll) && !/(?:retensi\s*urin|balance\s*cairan|diuresis\s*ketat|syok|penurunan\s*kesadaran|post\s*op|icu|oliguria)/i.test(cleaned)) ||
          (/\b96\.04\b/.test(procAll) && !/(?:gagal\s*napas|henti\s*napas|gcs\s*<=?\s*8|apnea|ventilator|anestesi\s*umum)/i.test(cleaned))
        );
      },
      ev: 'Tindakan invasif kateterisasi urin (57.94) atau intubasi (96.04) tidak disertai indikasi klinis yang jelas di CPPT.',
      pageRx: /57\.94|96\.04|kateter|intubasi/i
    },
    {
      code: 'R34',
      test: () => /kolom\s*kosong|belum\s*dilampirkan|halaman\s*terpotong|hasil\s*(?:radiologi|laboratorium|ekg|usg)[^\n]{0,25}:\s*(?:\n|$)/im.test(text),
      ev: 'Terdeteksi kolom hasil penunjang (Radiologi/Lab) kosong, belum dilampirkan, atau halaman berkas terpotong.',
      pageRx: /kolom\s*kosong|belum\s*dilampirkan|Hasil\s*Radiologi|Hasil\s*Laboratorium/i
    },
    {
      code: 'R35',
      test: () => /resume\s*medis/i.test(text) && !/(?:ttd|tte|tanda\s*tangan\s*(?:elektronik|dpjp|dokter)|terverifikasi|dpjp\s*[:=][^\n]{3,60}\(ttd\))/i.test(text) && !/tanpa\s*tanda\s*tangan/i.test(text)
        ? true
        : /tanpa\s*tanda\s*tangan|belum\s*ditandatangani/i.test(text),
      ev: 'Resume medis pulang tidak menunjukkan bukti tanda tangan / TTE atau nama terang DPJP penanggung jawab.',
      pageRx: /Resume\s*Medis|DPJP|Tanda\s*Tangan/i
    },
    {
      code: 'R36',
      test: () => /(?:frista|biometrik|sidik\s*jari)[^\n]{0,40}(?:belum|tidak|gagal|kosong)/i.test(text),
      ev: 'Status validasi biometrik (FRISTA / sidik jari) pada kunjungan spesialis belum lengkap/belum tervalidasi.',
      pageRx: /FRISTA|Biometrik|Sidik\s*Jari/i
    },
    {
      code: 'R43',
      test: () => service === 'Rawat Inap' &&
        /intake\s*oral\s*baik|keluhan[^\n]{0,40}ringan/i.test(text) &&
        !/infus|parenteral|\biv\b|injeksi|oksigen|observasi\s*ketat|dehidrasi|sesak|syok/i.test(text),
      ev: 'Pasien rawat inap dengan keluhan ringan, TTV stabil, intake oral baik, dan hanya terapi oral berisiko diturunkan ke RJTL.',
      pageRx: /Rawat\s*Inap|Keluhan|Terapi/i
    },
    {
      code: 'R44',
      test: () => (service === 'IGD' || /poli\s*tujuan\s*[:=]\s*igd/i.test(text)) &&
        /(?:triase\s*[:=]?\s*hijau|non[\-\s]*urgent|lepas\s*jahitan|ganti\s*perban\s*rutin|kontrol\s*rutin|tanpa\s*kegawatdaruratan)/i.test(text),
      ev: 'Kunjungan IGD tercatat triase hijau / non-emergensi (lepas jahitan/ganti perban/kontrol rutin) yang tidak memenuhi kriteria PMK 47/2018.',
      pageRx: /IGD|Triase|jahitan|perban/i
    },
    {
      code: 'R45',
      test: () => /\bn17(\.\d)?\b/i.test(diagAll) && (
        parsed.kreatinin === null || (parsed.kreatinin < 1.3 && !/oliguria|anuria|kenaikan\s*kreatinin|urin\s*<\s*0\.5/i.test(text))
      ),
      ev: parsed.kreatinin !== null
        ? `Diagnosis AKI (N17.9) diajukan padahal kreatinin tercatat normal (${parsed.kreatinin} mg/dL) tanpa bukti kenaikan serial atau oliguria.`
        : 'Diagnosis AKI (N17.9) belum melampirkan serial kreatinin serum maupun catatan produksi urin.',
      pageRx: /N17|AKI|Kreatinin/i
    },
    {
      code: 'R46',
      test: () => /\be43\b/i.test(diagAll) && (
        !/(?:imt\s*[:=]?\s*\d|bb\s*[:=]?\s*\d|z[\-\s]*score)/i.test(text) ||
        !/(?:ahli\s*gizi|asuhan\s*gizi|skrining\s*gizi|gizi\s*klinik|dietetik)/i.test(text)
      ),
      ev: 'Diagnosis Malnutrisi Berat (E43) belum dilengkapi data antropometri (BB/TB/IMT) dan lembar asuhan ahli gizi.',
      pageRx: /E43|Malnutrisi|Gizi/i
    },
    {
      code: 'R47',
      test: () => {
        const cleaned = text.replace(/(?:tanpa|tidak\s*(?:ada|terdapat|ditemukan)|belum)[^\n.]{0,70}/gi, '');
        return /\bi50(\.\d)?\b/i.test(diagExplicit || diagAll) &&
          !/(?:kardiomegali|ekokardiografi|\becho\b|ef\s*[:=]?\s*\d+%|edema\s*tungkai|ronki\s*basah|jvp\s*meningkat|furosemide|spironolactone)/i.test(cleaned);
      },
      ev: 'Diagnosis Gagal Jantung (I50.x) belum didukung bukti kongesti (edema/ronki/JVP), foto thorax kardiomegali, atau ekokardiografi.',
      pageRx: /I50|Gagal\s*Jantung|CHF/i
    },
    {
      code: 'R48',
      test: () => /\bj44\.1\b/i.test(diagAll) && (/\bj45(\.\d)?\b|asma\s*bronkial/i.test(diagAll) || /tidak\s*merokok[^\n]{0,40}alergi/i.test(text)),
      ev: 'Tumpang tindih diagnosis PPOK Eksaserbasi (J44.1) dengan Asma (J45.x) atau tidak konsisten dengan profil klinis PPOK.',
      pageRx: /J44\.1|J45|PPOK|Asma/i
    },
    {
      code: 'R49',
      test: () => Boolean(payload.readmission) || /readmisi|pulang\s*rawat\s*inap\s*\d+\s*hari\s*lalu/i.test(text),
      ev: 'Pasien memiliki riwayat rawat inap <= 30 hari sebelumnya dengan keluhan/diagnosis serupa (risiko audit readmisi).',
      pageRx: /readmisi|hari\s*lalu/i
    },
    {
      code: 'R50',
      test: () => service === 'Rawat Jalan' && /(?:kunjungan\s*poli\s*ulangan\s*beruntun|fragmentasi\s*rjtl|kontrol\s*kembali\s*dalam\s*[1-6]\s*hari)/i.test(text),
      ev: 'Terdeteksi pola kunjungan poli rawat jalan beruntun dalam jarak < 7 hari tanpa justifikasi medis mendesak.',
      pageRx: /beruntun|fragmentasi|kontrol\s*kembali/i
    },
    {
      code: 'R51',
      test: () => (/(?:kecelakaan\s*lalu\s*lintas|\bkll\b|tabrakan|kecelakaan\s*kerja|\bv[0-8]\d\b)/i.test(diagAll)) &&
        !/(?:laporan\s*polisi\s*[:=]|surat\s*(?:jaminan|penjaminan)\s*jasa\s*raharja\s*(?:terlampir|no\.?)|plafon\s*jasa\s*raharja\s*habis|bpjs\s*ketenagakerjaan\s*terlampir)/i.test(text),
      ev: 'Kasus KLL / kecelakaan kerja belum melampirkan Laporan Polisi dan surat penjaminan pertama (Jasa Raharja / BPJS TK).',
      pageRx: /KLL|Kecelakaan|Jasa\s*Raharja|V\d{2}/i
    },
    {
      code: 'R52',
      test: () => (/\b(z51\.[12]|99\.25|39\.95)\b|kemoterapi|radioterapi|hemodialisis/i.test(diagAll + ' ' + procAll)) &&
        !/(?:protokol\s*(?:kemoterapi|siklus|hd)\s*[:=]|regimen\s*[:=]|hasil\s*pa\s*[:=]|patologi\s*anatomi\s*[:=])/i.test(text),
      ev: 'Layanan berulang berbiaya tinggi (Kemoterapi/Radioterapi/HD) belum melampirkan protokol siklus/regimen dan hasil Patologi Anatomi/penunjang.',
      pageRx: /Z51|99\.25|Kemoterapi|Hemodialisis|Radioterapi/i
    }
  ];

  BAK_CHECKS.forEach((chk) => {
    if (chk.test()) {
      addFinding(chk.code, null, null, chk.ev, null, null, chk.pageRx);
    }
  });

  // Hitung skor risiko
  let riskScore = 0;
  findings.forEach((f) => {
    riskScore += f.severity === 'Kritis' ? 35 : f.severity === 'Tinggi' ? 22 : 12;
  });
  riskScore = Math.min(98, riskScore);
  const status = riskScore >= 50
    ? 'Risiko Tinggi Pending'
    : riskScore >= 20
      ? 'Waspada — Perlu Revisi'
      : 'Layak / Siap Kirim VEDIKA';

  const roleChecklist = { 'DPJP': [], 'Koder RS': [], 'Farmasi/Kasir': [], 'Admisi/SIMRS': [] };
  findings.forEach((f) => {
    const r = roleChecklist[f.role] ? f.role : 'Koder RS';
    roleChecklist[r].push(`[${f.ruleCode}] ${f.action}`);
  });

  // Analisis CDI & Pembanding INA-CBG otomatis
  const cdiOpportunities = analyzeCdiOpportunities(text, `${payload.diagUtama || ''} ${payload.diagSekunder || ''}`);
  const inacbg = estimateInaCbgComparison({
    service,
    kelas,
    diagUtama: payload.diagUtama || parsed.icd10Found[0] || '',
    diagSekunder: payload.diagSekunder || parsed.icd10Found.slice(1).join(', '),
    prosedur: payload.prosedur || parsed.icd9Found.join(', '),
    grandTotal: parsed.grandTotal,
    cdiOpportunities,
    hospitalTier: options.hospitalTier || 'RS_B_PEM_REG1',
    customTariffs: options.customTariffs || null
  });

  return {
    mode: 'offline',
    modelLabel: 'Mode Luring (Parser Lintas-Halaman + 52 BAK Lengkap)',
    status,
    riskScore,
    executiveSummary: findings.length > 0
      ? `Ditemukan ${findings.length} temuan pra-VEDIKA (${findings.filter((x) => x.severity === 'Kritis').length} Kritis) yang berpotensi menahan pencairan klaim${parsed.grandTotal ? ' senilai ' + formatRupiah(parsed.grandTotal) : ''}. Selesaikan checklist per peran sebelum berkas dikunci.`
      : 'Tidak ditemukan pelanggaran dari 52 Aturan BAK maupun kontradiksi lintas-halaman pada pemeriksaan luring. Berkas siap dilanjutkan ke tahap finalisasi E-Klaim.',
    parsed,
    reconciliation: reconRows,
    findings,
    roleChecklist,
    cdiOpportunities,
    inacbg,
    icdSuggestions: [],
    draftResume: ''
  };
}
