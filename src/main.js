import './styles/main.css';
import { BPJS_RULES_DB, RULE_CATEGORIES } from './data/rules.js';
import { CDI_SAMPLES, SAMPLE_CASES } from './data/samples.js';
import { HOSPITAL_TIERS } from './data/inacbg.js';
import { apiClient } from './core/apiClient.js';
import { runOfflineVerification } from './core/bakEngine.js';
import { analyzeCdiOpportunities } from './core/cdiEngine.js';
import { buildMarkdownReport, buildRoleWaQuery, downloadCsv } from './core/export.js';
import {
  DEFAULT_GEMINI_MODEL,
  runDirectGeminiVerification,
  testDirectGeminiConnection,
  VALID_MODELS
} from './core/gemini.js';
import { runLocalOcr } from './core/ocr.js';
import { parseStructuredClaimData } from './core/parser.js';
import {
  fileToBase64,
  loadPdfDocument,
  MAX_NATIVE_PDF_BYTES,
  processSingleFile,
  renderPdfPagesToImages
} from './core/pdf.js';
import { deidentifyClaimText } from './core/pii.js';
import {
  escapeHtml,
  formatRupiah,
  normalizeText,
  safeSession,
  safeStorage,
  splitTextIntoPages
} from './core/utils.js';
import { buildVerifyResultHtml } from './ui/renderResult.js';
import { setupAdminModal } from './ui/adminModal.js';

// Daftarkan Service Worker PWA untuk dukungan offline penuh
if ('serviceWorker' in navigator && window.location.protocol !== 'file:') {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

// =========================================================================
// STATE APLIKASI
// =========================================================================
let currentUser = null;
let currentAuditorName = 'Tim Case Mix';
let currentHospitalTier = safeStorage.getItem('veriklaim_hospital_tier') || 'RS_B_PEM_REG1';
let uploadedAttachments = [];
let lastUploadedPdfFile = null;
let lastUploadedPdfBase64 = '';
let lastUploadedPdfNumPages = 0;
let lastUploadedPdfPageTexts = [];
let lastUploadedFileName = '';
let lastUploadedIsScanned = false;
let cachedOriginalRawText = '';
let lastVerifyResult = null;
let lastVerifyPayload = null;
let revisionBaseline = null;
let verificationHistory = [];
let pilotLogs = [];
let batchRecords = [];
let batchResults = [];
let selectedBatchFilter = 'all';
let activeRulesSubView = 'rules';
let selectedRuleCategory = 'Semua';
let pdfModalDoc = null;
let pdfModalPage = 1;
let pdfModalScale = 1.25;
let pdfModalFileName = '';
let pdfModalFileRef = null;
let resetPilotArmed = false;
let toastTimer = null;

function byId(id) { return document.getElementById(id); }
function toggleEl(id, show) { const el = byId(id); if (el) el.classList.toggle('hidden', !show); }

function showToast(msg, type) {
  const box = byId('appToast');
  const dot = byId('appToastDot');
  const txt = byId('appToastMsg');
  if (!box || !txt) return;
  txt.textContent = msg;
  dot.className = 'w-2.5 h-2.5 rounded-full shrink-0 ' + (type === 'err' ? 'bg-rose-400' : type === 'warn' ? 'bg-amber-400' : 'bg-teal-400');
  box.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => box.classList.add('hidden'), 3400);
}

function fallbackCopy(text, cb) {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  try { document.execCommand('copy'); } catch {}
  document.body.removeChild(ta);
  if (cb) cb();
}

function copyToClipboard(text, label) {
  const done = () => showToast(`${label || 'Teks'} berhasil disalin ke clipboard.`);
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(done).catch(() => fallbackCopy(text, done));
  } else {
    fallbackCopy(text, done);
  }
}

// =========================================================================
// PENGATURAN GEMINI AI (PROXY RS vs BYOK MANDIRI)
// =========================================================================
function getEffectiveGeminiKey() {
  return (safeSession.getItem('veriklaim_api_key') || safeStorage.getItem('veriklaim_api_key') || '').trim();
}
function getSelectedGeminiModel() {
  const m = safeStorage.getItem('veriklaim_gemini_model') || apiClient.serverConfig.defaultModel || DEFAULT_GEMINI_MODEL;
  return VALID_MODELS.includes(m) ? m : DEFAULT_GEMINI_MODEL;
}
function isNativePdfEnabled() { return safeStorage.getItem('veriklaim_native_pdf') !== 'false'; }
function isVisionModeEnabled() { return safeStorage.getItem('veriklaim_vision_fallback') !== 'false'; }
function isAiActive() {
  return (apiClient.serverOnline && apiClient.serverConfig.aiProxyEnabled) || Boolean(getEffectiveGeminiKey());
}

function refreshApiStatusBadge() {
  const model = getSelectedGeminiModel();
  const btn = byId('btnApiKeyStatus');
  const dot = byId('apiStatusDot');
  const lbl = byId('apiStatusLabel');
  if (!btn || !dot || !lbl) return;

  if (apiClient.serverOnline && apiClient.serverConfig.aiProxyEnabled) {
    btn.className = 'px-3 py-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-xs font-bold text-emerald-200 flex items-center gap-2';
    dot.className = 'w-2 h-2 rounded-full bg-emerald-400';
    lbl.textContent = `Proxy AI RS (${model}) + 52 BAK`;
  } else if (getEffectiveGeminiKey()) {
    btn.className = 'px-3 py-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-xs font-bold text-emerald-200 flex items-center gap-2';
    dot.className = 'w-2 h-2 rounded-full bg-emerald-400';
    lbl.textContent = `Gemini (${model}) + 52 BAK`;
  } else {
    btn.className = 'px-3 py-1.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-xs font-bold text-amber-200 flex items-center gap-2';
    dot.className = 'w-2 h-2 rounded-full bg-amber-400';
    lbl.textContent = 'Mode Luring: 52/52 BAK';
  }
}

// =========================================================================
// RESET STATE LAMPIRAN & BERSIHKAN MEMORI PASIEN (KEAMANAN PC BERSAMA)
// =========================================================================
function updateCharCount() {
  const len = (byId('cpptTextarea').value || '').length;
  if (byId('charCountDisplay')) byId('charCountDisplay').textContent = `${len.toLocaleString('id-ID')} karakter`;
}

function resetAttachmentState(opts = {}) {
  uploadedAttachments = opts.attachments || [];
  lastUploadedPdfFile = opts.rawPdfFile || null;
  lastUploadedPdfBase64 = opts.pdfBase64 || '';
  lastUploadedPdfNumPages = opts.numPages || 0;
  lastUploadedPdfPageTexts = opts.pageTexts || [];
  lastUploadedFileName = opts.fileName || '';
  lastUploadedIsScanned = Boolean(opts.isScanned);
  cachedOriginalRawText = '';
  pdfModalDoc = null;
  pdfModalFileName = '';
  pdfModalFileRef = null;

  if (byId('fileUploadInput') && !opts.keepFileInput) byId('fileUploadInput').value = '';
  toggleEl('btnRestoreRawText', false);
  toggleEl('piiMaskStatusBanner', false);
  toggleEl('verifyErrorAlert', false);
  toggleEl('ocrProgressBanner', false);

  const chip = byId('uploadedFileChip');
  const prevBtn = byId('btnPreviewUploadedPdf');
  const ocrBtn = byId('btnRunLocalOcr');
  const hasFile = Boolean(lastUploadedPdfFile || (uploadedAttachments.length > 0 && lastUploadedFileName));

  if (hasFile) {
    byId('uploadedFileName').textContent = lastUploadedFileName;
    byId('uploadedFileMeta').textContent = `${lastUploadedPdfNumPages || 1} halaman${opts.sourceTag ? ' • ' + opts.sourceTag : ''}`;
    chip.classList.remove('hidden');
    chip.classList.add('flex');
    prevBtn.classList.toggle('hidden', !lastUploadedPdfFile);
    ocrBtn.classList.toggle('hidden', !(lastUploadedIsScanned || uploadedAttachments.length > 0));
  } else {
    chip.classList.add('hidden');
    chip.classList.remove('flex');
    prevBtn.classList.add('hidden');
    ocrBtn.classList.add('hidden');
  }

  const noticeEl = byId('pdfScanNotice');
  if (noticeEl) {
    if (lastUploadedIsScanned && byId('checkPiiMaskMode') && byId('checkPiiMaskMode').checked) {
      noticeEl.innerHTML = '<strong>Berkas Scan + Mode Sensor PII:</strong> File ini minim teks digital. Klik tombol <strong>OCR Lokal</strong> di atas untuk mengekstrak teks langsung di browser (100% lokal), lalu sensor PII sebelum diverifikasi — atau matikan Sensor PII (khusus Paid Tier/Server RS).';
      noticeEl.classList.remove('hidden');
    } else if (lastUploadedIsScanned) {
      noticeEl.textContent = 'Berkas terdeteksi sebagai scan gambar/foto. Anda bisa menekan OCR Lokal untuk verifikasi luring 52 BAK, atau gunakan Gemini Vision.';
      noticeEl.classList.remove('hidden');
    } else {
      noticeEl.classList.add('hidden');
    }
  }
}

function wipeAllPatientStateInMemory() {
  byId('cpptTextarea').value = '';
  byId('inputDiagUtama').value = '';
  byId('inputDiagSekunder').value = '';
  byId('inputProsedur').value = '';
  byId('checkReadmission').checked = false;
  byId('cdiTextarea').value = '';
  byId('cdiResultBox').innerHTML = '';
  byId('verifyResultArea').innerHTML = '';
  toggleEl('verifyResultArea', false);
  toggleEl('verifyEmptyState', true);
  lastVerifyResult = null;
  lastVerifyPayload = null;
  revisionBaseline = null;
  batchRecords = [];
  batchResults = [];
  renderBatchUI();
  resetAttachmentState();
  updateCharCount();
}

// =========================================================================
// RENDER HASIL VERIFIKASI & BINDING INTERAKSI
// =========================================================================
function renderVerifyResult(result, payload) {
  lastVerifyResult = result;
  lastVerifyPayload = payload;
  toggleEl('verifyEmptyState', false);
  toggleEl('verifyLoadingState', false);
  const container = byId('verifyResultArea');
  container.classList.remove('hidden');
  container.innerHTML = buildVerifyResultHtml({
    result,
    hasPdfFile: Boolean(lastUploadedPdfFile),
    revisionBaseline
  });

  if (byId('btnOpenApiFromBanner')) byId('btnOpenApiFromBanner').addEventListener('click', openApiKeyModal);
  if (byId('btnClearBaseline')) {
    byId('btnClearBaseline').addEventListener('click', () => {
      revisionBaseline = null;
      renderVerifyResult(result, payload);
      showToast('Baseline revisi dihapus.');
    });
  }
  if (byId('btnCopyMarkdown')) {
    byId('btnCopyMarkdown').addEventListener('click', () => {
      copyToClipboard(buildMarkdownReport(result, payload, currentAuditorName), 'Laporan Markdown');
    });
  }
  if (byId('btnCopyAiPrompt')) {
    byId('btnCopyAiPrompt').addEventListener('click', () => {
      const pTxt = 'Lakukan audit VEDIKA BPJS lintas-halaman untuk berkas klaim berikut:\n\n' + deidentifyClaimText(payload.cpptText).maskedText;
      copyToClipboard(pTxt, 'Prompt AI Chat (Sensor PII)');
    });
  }
  if (byId('btnPrintReport')) {
    byId('btnPrintReport').addEventListener('click', () => {
      byId('printAuditorName').textContent = currentAuditorName;
      byId('printTimestamp').textContent = new Date().toLocaleString('id-ID');
      window.print();
    });
  }
  container.querySelectorAll('.btn-jump-page').forEach((btn) => {
    btn.addEventListener('click', () => openPdfPreviewAtPage(parseInt(btn.getAttribute('data-jump-page'), 10) || 1));
  });
  container.querySelectorAll('.btn-wa-role').forEach((btn) => {
    btn.addEventListener('click', () => {
      const role = btn.getAttribute('data-wa-role');
      copyToClipboard(buildRoleWaQuery(role, result, payload, currentAuditorName), `Query WA ${role}`);
    });
  });
  container.querySelectorAll('.btn-pilot-vote').forEach((btn) => {
    btn.addEventListener('click', () => {
      addPilotLogEntry({
        verdict: btn.getAttribute('data-pilot-verdict'),
        ruleCode: btn.getAttribute('data-finding-code'),
        note: btn.getAttribute('data-finding-title'),
        fileName: payload.fileName || 'Input Manual'
      });
    });
  });
  if (byId('btnAddMissedLog')) {
    byId('btnAddMissedLog').addEventListener('click', () => {
      const note = (byId('inputMissedNote').value || '').trim();
      if (!note) { showToast('Tulis catatan pola terlewat terlebih dahulu.', 'warn'); return; }
      addPilotLogEntry({ verdict: 'Terlewat', ruleCode: 'R53+', note, fileName: payload.fileName || 'Input Manual' });
      byId('inputMissedNote').value = '';
    });
  }
}

// =========================================================================
// EKSEKUSI VERIFIKASI TUNGGAL
// =========================================================================
async function executeSingleVerification() {
  const cpptText = (byId('cpptTextarea').value || '').trim();
  const errBox = byId('verifyErrorAlert');
  toggleEl('verifyErrorAlert', false);

  if (!cpptText && uploadedAttachments.length === 0 && !lastUploadedPdfFile) {
    errBox.textContent = 'Mohon unggah file PDF/foto atau tempel teks CPPT/Resume terlebih dahulu.';
    errBox.classList.remove('hidden');
    return;
  }

  const piiMaskMode = Boolean(byId('checkPiiMaskMode') && byId('checkPiiMaskMode').checked);
  const useServerAi = apiClient.serverOnline && apiClient.serverConfig.aiProxyEnabled;
  const directApiKey = getEffectiveGeminiKey();
  const model = getSelectedGeminiModel();

  const isPureScanNoText = lastUploadedIsScanned && (cpptText.length < 80 || /^\[Dokumen Foto\/Scan:/i.test(cpptText));
  if ((useServerAi || directApiKey) && piiMaskMode && isPureScanNoText) {
    errBox.textContent = 'Berkas ini adalah scan gambar tanpa teks digital, sementara Mode Sensor PII aktif. Klik tombol "OCR Lokal" terlebih dahulu agar teks diekstrak aman di browser, atau matikan Sensor PII.';
    errBox.classList.remove('hidden');
    return;
  }

  const payload = {
    service: byId('inputServiceType').value,
    kelas: byId('inputClass').value,
    diagUtama: (byId('inputDiagUtama').value || '').trim(),
    diagSekunder: (byId('inputDiagSekunder').value || '').trim(),
    prosedur: (byId('inputProsedur').value || '').trim(),
    readmission: Boolean(byId('checkReadmission').checked),
    cpptText,
    fileName: lastUploadedFileName || 'Input_Manual.txt',
    numPages: lastUploadedPdfNumPages || splitTextIntoPages(cpptText).length
  };

  toggleEl('verifyEmptyState', false);
  toggleEl('verifyResultArea', false);
  toggleEl('verifyLoadingState', true);
  byId('verifyLoadingText').textContent = (useServerAi || directApiKey)
    ? `Mengaudit berkas dengan ${model} + 52/52 BAK...`
    : 'Menjalankan Parser Lintas-Halaman + 52/52 Aturan BAK + INA-CBG...';

  try {
    if ((useServerAi || directApiKey) && !piiMaskMode && isNativePdfEnabled() && !lastUploadedPdfBase64 && lastUploadedPdfFile && lastUploadedPdfFile.size <= MAX_NATIVE_PDF_BYTES) {
      try { lastUploadedPdfBase64 = await fileToBase64(lastUploadedPdfFile); } catch {}
    }
    if ((useServerAi || directApiKey) && !piiMaskMode && isVisionModeEnabled() && (!isNativePdfEnabled() || !lastUploadedPdfBase64) && uploadedAttachments.length === 0 && lastUploadedPdfFile) {
      try { uploadedAttachments = await renderPdfPagesToImages(lastUploadedPdfFile, 8, 1.15, 0.68, lastUploadedPdfPageTexts); } catch {}
    }

    const offlineRes = runOfflineVerification(payload, { hospitalTier: currentHospitalTier });
    let finalRes = offlineRes;

    if (useServerAi) {
      try {
        const resp = await apiClient.verifyWithServerAi({
          payload,
          model,
          piiMaskMode,
          pdfBase64: (!piiMaskMode && isNativePdfEnabled()) ? lastUploadedPdfBase64 : '',
          attachments: (!piiMaskMode && isVisionModeEnabled() && !lastUploadedPdfBase64) ? uploadedAttachments.slice(0, 8) : [],
          hospitalTier: currentHospitalTier
        });
        finalRes = resp.result;
      } catch (aiErr) {
        errBox.textContent = `${aiErr.message} — Menampilkan hasil Mode Luring (52/52 BAK).`;
        errBox.classList.remove('hidden');
      }
    } else if (directApiKey) {
      try {
        finalRes = await runDirectGeminiVerification({
          payload,
          offlineResult: offlineRes,
          apiKey: directApiKey,
          model,
          piiMaskMode,
          nativePdfEnabled: isNativePdfEnabled(),
          visionEnabled: isVisionModeEnabled(),
          pdfBase64: lastUploadedPdfBase64,
          attachments: uploadedAttachments
        });
      } catch (aiErr) {
        errBox.textContent = `${aiErr.message} — Menampilkan hasil Mode Luring (52/52 BAK).`;
        errBox.classList.remove('hidden');
      }
    }

    renderVerifyResult(finalRes, payload);
    await saveToHistory(finalRes, payload);
  } finally {
    toggleEl('verifyLoadingState', false);
  }
}

// =========================================================================
// PREVIEW PDF KLIK-LONCAT (LOKAL PDF.JS)
// =========================================================================
async function renderPdfModalPage() {
  if (!pdfModalDoc) return;
  const page = await pdfModalDoc.getPage(pdfModalPage);
  const vp = page.getViewport({ scale: pdfModalScale });
  const canvas = byId('pdfPreviewCanvas');
  canvas.width = vp.width;
  canvas.height = vp.height;
  await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
  byId('pdfModalPageInfo').textContent = `Hal. ${pdfModalPage} / ${pdfModalDoc.numPages}`;
}

async function openPdfPreviewAtPage(pageNum) {
  if (!lastUploadedPdfFile) {
    showToast('File PDF asli tidak tersedia untuk preview.', 'warn');
    return;
  }
  toggleEl('pdfPreviewModal', true);
  byId('pdfModalTitle').textContent = `Preview PDF: ${lastUploadedFileName}`;
  try {
    if (!pdfModalDoc || pdfModalFileRef !== lastUploadedPdfFile || pdfModalFileName !== lastUploadedPdfFile.name) {
      pdfModalDoc = await loadPdfDocument(lastUploadedPdfFile);
      pdfModalFileName = lastUploadedPdfFile.name;
      pdfModalFileRef = lastUploadedPdfFile;
    }
    pdfModalPage = Math.max(1, Math.min(pdfModalDoc.numPages, pageNum || 1));
    await renderPdfModalPage();
  } catch {
    showToast('Gagal merender halaman PDF.', 'err');
  }
}

// =========================================================================
// BATCH VERIFIKASI MASSAL
// =========================================================================
function buildBatchRecordFromText(title, text, fileMeta) {
  const parsed = parseStructuredClaimData(text, fileMeta && fileMeta.pageTexts);
  const autoKelas = parsed.klsHak ? `Kelas ${parsed.klsHak}` : 'Kelas 3';
  const autoService = /poli\s*tujuan\s*[:=]\s*igd|\bigd\b/i.test(text)
    ? 'IGD'
    : (/rawat\s*inap|kelas\s*rawat/i.test(text) ? 'Rawat Inap' : 'Rawat Jalan');
  return {
    id: `B_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    title,
    fileName: (fileMeta && fileMeta.fileName) || title,
    service: (fileMeta && fileMeta.service) || autoService,
    kelas: (fileMeta && fileMeta.kelas) || autoKelas,
    diagUtama: (fileMeta && fileMeta.diagUtama) || (parsed.icd10Found[0] || ''),
    diagSekunder: (fileMeta && fileMeta.diagSekunder) || (parsed.icd10Found.slice(1, 3).join(', ') || ''),
    prosedur: (fileMeta && fileMeta.prosedur) || (parsed.icd9Found.slice(0, 2).join(', ') || ''),
    readmission: Boolean((fileMeta && fileMeta.readmission) || /readmisi|pulang\s*rawat\s*inap\s*\d+\s*hari\s*lalu/i.test(text)),
    cpptText: text,
    rawPdfFile: (fileMeta && fileMeta.rawPdfFile) || null,
    numPages: (fileMeta && fileMeta.numPages) || splitTextIntoPages(text).length,
    pageTexts: (fileMeta && fileMeta.pageTexts) || splitTextIntoPages(text),
    isScanned: Boolean(fileMeta && fileMeta.isScanned)
  };
}

function runBatchAudit() {
  batchResults = batchRecords.map((rec) => {
    const res = runOfflineVerification(rec, { hospitalTier: currentHospitalTier });
    const nominal = res.parsed.grandTotal || 0;
    const rupiahPriority = nominal * Math.max(1, res.riskScore);
    const tier = res.riskScore >= 50 ? 'tinggi' : res.riskScore >= 20 ? 'sedang' : 'aman';
    return { record: rec, result: res, nominal, rupiahPriority, tier };
  });
  batchResults.sort((a, b) => b.rupiahPriority - a.rupiahPriority || b.result.riskScore - a.result.riskScore);
  renderBatchUI();
}

function updateBatchFilterPillStyles() {
  const activeMap = {
    all: 'bg-slate-900 text-white border border-slate-900',
    tinggi: 'bg-rose-600 text-white border border-rose-600',
    sedang: 'bg-amber-500 text-white border border-amber-500',
    aman: 'bg-emerald-600 text-white border border-emerald-600'
  };
  const idleMap = {
    all: 'bg-slate-100 text-slate-700 border border-slate-200 hover:bg-slate-200',
    tinggi: 'bg-rose-50 text-rose-800 border border-rose-200 hover:bg-rose-100',
    sedang: 'bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100',
    aman: 'bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100'
  };
  document.querySelectorAll('.batch-filter-btn').forEach((btn) => {
    const key = btn.getAttribute('data-bfilter');
    const isAct = key === selectedBatchFilter;
    btn.className = `batch-filter-btn px-3 py-1 rounded-full text-xs font-bold transition-colors ${isAct ? activeMap[key] : idleMap[key]}`;
  });
}

function renderBatchUI() {
  updateBatchFilterPillStyles();
  const total = batchResults.length;
  const tinggi = batchResults.filter((x) => x.tier === 'tinggi').length;
  const sedang = batchResults.filter((x) => x.tier === 'sedang').length;
  const aman = batchResults.filter((x) => x.tier === 'aman').length;
  const rupiahTertahan = batchResults.filter((x) => x.tier !== 'aman').reduce((acc, x) => acc + x.nominal, 0);

  toggleEl('btnExportBatchCsv', total > 0);
  byId('batchSummaryCards').innerHTML =
    `<div class="p-3.5 rounded-2xl bg-slate-50 border border-slate-200"><div class="text-[10px] font-bold text-slate-500">Total Berkas</div><div class="text-lg font-extrabold text-slate-900">${total}</div></div>` +
    `<div class="p-3.5 rounded-2xl bg-rose-50 border border-rose-200"><div class="text-[10px] font-bold text-rose-700">Risiko Tinggi</div><div class="text-lg font-extrabold text-rose-800">${tinggi}</div></div>` +
    `<div class="p-3.5 rounded-2xl bg-amber-50 border border-amber-200"><div class="text-[10px] font-bold text-amber-700">Waspada</div><div class="text-lg font-extrabold text-amber-800">${sedang}</div></div>` +
    `<div class="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200"><div class="text-[10px] font-bold text-emerald-700">Siap Kirim</div><div class="text-lg font-extrabold text-emerald-800">${aman}</div></div>` +
    `<div class="p-3.5 rounded-2xl bg-indigo-50 border border-indigo-200 col-span-2 lg:col-span-1"><div class="text-[10px] font-bold text-indigo-700">Rupiah Berisiko</div><div class="text-sm font-extrabold text-indigo-900">${formatRupiah(rupiahTertahan)}</div></div>`;

  const filtered = batchResults.filter((x) => selectedBatchFilter === 'all' || x.tier === selectedBatchFilter);
  const listEl = byId('batchListContainer');
  if (!filtered.length) {
    listEl.innerHTML = '<div class="p-8 text-center text-xs text-slate-500 border border-dashed border-slate-300 rounded-2xl">Belum ada berkas pada filter ini. Unggah banyak PDF atau klik <strong>Muat 7 Pasien Uji</strong>.</div>';
    return;
  }

  listEl.innerHTML = filtered.map((item) => {
    const r = item.result;
    const rec = item.record;
    const bCls = item.tier === 'tinggi' ? 'bg-rose-100 text-rose-800' : item.tier === 'sedang' ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800';
    const codes = r.findings.map((f) => f.ruleCode).join(', ') || 'Aman';
    const cbgBadge = r.inacbg ? `<span>INA-CBG: <strong class="font-mono-code text-indigo-700">${escapeHtml(r.inacbg.cbgCode)}</strong> (${formatRupiah(r.inacbg.estimatedTariff)})</span>` : '';
    return '<div class="p-4 rounded-2xl border border-slate-200 hover:border-teal-300 bg-white flex flex-wrap items-center justify-between gap-3">' +
      '<div class="min-w-0 flex-1 space-y-1">' +
      '<div class="flex flex-wrap items-center gap-2">' +
      `<span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold ${bCls}">Risiko ${r.riskScore}</span>` +
      `<span class="text-xs font-extrabold text-slate-900 truncate">${escapeHtml(rec.title)}</span>` +
      '</div>' +
      '<div class="text-[11px] text-slate-600 flex flex-wrap gap-x-3 gap-y-0.5">' +
      `<span>SEP: <strong class="font-mono-code">${escapeHtml(r.parsed.seps[0] || '-')}</strong></span>` +
      `<span>${escapeHtml(rec.service)} • ${escapeHtml(rec.kelas)}</span>` +
      `<span>Tagihan: <strong>${item.nominal ? formatRupiah(item.nominal) : '-'}</strong></span>` +
      cbgBadge +
      `<span>Temuan: <strong class="font-mono-code text-rose-700">${escapeHtml(codes)}</strong></span>` +
      '</div>' +
      '</div>' +
      `<button type="button" data-batch-id="${rec.id}" class="btn-batch-inspect px-3.5 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold shrink-0">Bedah Detail</button>` +
      '</div>';
  }).join('');

  listEl.querySelectorAll('.btn-batch-inspect').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-batch-id');
      const found = batchResults.find((x) => x.record.id === id);
      if (!found) return;
      byId('inputServiceType').value = found.record.service;
      byId('inputClass').value = found.record.kelas;
      byId('inputDiagUtama').value = found.record.diagUtama;
      byId('inputDiagSekunder').value = found.record.diagSekunder;
      byId('inputProsedur').value = found.record.prosedur;
      byId('checkReadmission').checked = Boolean(found.record.readmission);
      byId('cpptTextarea').value = found.record.cpptText;
      updateCharCount();
      resetAttachmentState({
        rawPdfFile: found.record.rawPdfFile,
        numPages: found.record.numPages,
        pageTexts: found.record.pageTexts,
        fileName: found.record.fileName,
        isScanned: found.record.isScanned,
        sourceTag: 'Dari Batch'
      });
      switchMainTab('verify');
      renderVerifyResult(found.result, found.record);
      showToast(`Berkas "${found.record.fileName}" dibuka di Tab Verifikasi.`);
    });
  });
}

// =========================================================================
// CDI, 52 ATURAN BAK & 57 KASUS UJI
// =========================================================================
function runCdiAnalysis() {
  const txt = (byId('cdiTextarea').value || '').trim();
  const box = byId('cdiResultBox');
  if (!txt) {
    box.innerHTML = '<div class="p-3 rounded-xl bg-amber-50 text-xs text-amber-800">Tempel teks CPPT atau pilih contoh kasus CDI.</div>';
    return;
  }
  const hits = analyzeCdiOpportunities(txt);
  if (!hits.length) {
    box.innerHTML = '<div class="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600">Tidak terdeteksi indikator undercoding utama pada teks ini.</div>';
    return;
  }
  box.innerHTML = hits.map((h) =>
    '<div class="p-3 rounded-xl bg-teal-50 border border-teal-200 space-y-1.5">' +
    `<div class="flex flex-wrap items-center justify-between gap-2"><span class="text-xs font-extrabold text-teal-900">Peluang Kode: ${escapeHtml(h.code)} — ${escapeHtml(h.name)}</span>` +
    `<div class="flex items-center gap-1.5"><span class="px-2 py-0.5 rounded-full bg-white text-teal-800 text-[10px] font-bold border border-teal-200">${escapeHtml(h.severityImpact)}</span>` +
    `<button type="button" data-cdi-q="${escapeHtml(h.query)}" class="btn-copy-cdi px-2 py-0.5 rounded bg-teal-600 text-white text-[10px] font-bold">Salin Query DPJP</button></div></div>` +
    `<div class="text-[11px] text-teal-800">${escapeHtml(h.query)}</div>` +
    '</div>'
  ).join('');
  box.querySelectorAll('.btn-copy-cdi').forEach((b) => {
    b.addEventListener('click', () => copyToClipboard(b.getAttribute('data-cdi-q'), 'Query CDI DPJP'));
  });
}

function renderCdiSamples() {
  const grid = byId('cdiSamplesGrid');
  if (!grid) return;
  grid.innerHTML = CDI_SAMPLES.map((c) =>
    `<button type="button" data-cdi-id="${c.id}" class="btn-cdi-card text-left p-3 rounded-xl border border-slate-200 hover:border-teal-400 hover:bg-teal-50/40 transition-colors space-y-1">` +
    `<div class="text-xs font-extrabold text-slate-900">${escapeHtml(c.title)}</div>` +
    `<div class="text-[11px] text-slate-500">${escapeHtml(c.hint)}</div>` +
    '</button>'
  ).join('');
  grid.querySelectorAll('.btn-cdi-card').forEach((btn) => {
    btn.addEventListener('click', () => {
      const f = CDI_SAMPLES.find((x) => x.id === btn.getAttribute('data-cdi-id'));
      if (f) { byId('cdiTextarea').value = f.text; runCdiAnalysis(); }
    });
  });
}

function loadSampleCaseToForm(id) {
  const sc = SAMPLE_CASES.find((x) => x.id === id);
  if (!sc) return;
  byId('inputServiceType').value = sc.service;
  byId('inputClass').value = sc.kelas;
  byId('inputDiagUtama').value = sc.diagUtama;
  byId('inputDiagSekunder').value = sc.diagSekunder;
  byId('inputProsedur').value = sc.prosedur;
  byId('checkReadmission').checked = Boolean(sc.readmission);
  byId('cpptTextarea').value = sc.text;
  updateCharCount();
  resetAttachmentState({
    fileName: `${sc.id.toUpperCase()}_${sc.badge}.txt`,
    numPages: splitTextIntoPages(sc.text).length,
    pageTexts: splitTextIntoPages(sc.text)
  });
  switchMainTab('verify');
  showToast(`Kasus uji ${sc.id.toUpperCase()} dimuat. Klik Verifikasi Klaim Sekarang.`);
}

function renderRulesAndSamples() {
  const searchEl = byId('rulesSearchInput');
  if (searchEl && searchEl.hasAttribute('readonly') && searchEl.value) {
    searchEl.value = '';
  }
  const q = normalizeText(searchEl ? searchEl.value : '');
  toggleEl('btnClearRulesSearch', Boolean(q));

  const bar = byId('rulesCategoryBar');
  bar.innerHTML = RULE_CATEGORIES.map((c) => {
    const act = c === selectedRuleCategory;
    return `<button type="button" data-rcat="${c}" class="btn-rcat px-3 py-1 rounded-full text-xs font-bold ${act ? 'bg-teal-600 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}">${c}</button>`;
  }).join('');
  bar.querySelectorAll('.btn-rcat').forEach((b) => {
    b.addEventListener('click', () => { selectedRuleCategory = b.getAttribute('data-rcat'); renderRulesAndSamples(); });
  });

  const grid = byId('rulesGrid');
  const countInfo = byId('rulesCountInfo');
  if (activeRulesSubView === 'rules') {
    const list = BPJS_RULES_DB.filter((r) =>
      (selectedRuleCategory === 'Semua' || r.category === selectedRuleCategory) &&
      (!q || normalizeText(`${r.code} ${r.title} ${r.desc} ${r.category}`).includes(q))
    );
    if (countInfo) countInfo.textContent = `Menampilkan ${list.length} dari ${BPJS_RULES_DB.length} aturan BAK`;
    grid.innerHTML = list.length === 0
      ? '<div class="col-span-full p-6 text-center text-xs text-slate-500 border border-dashed border-slate-300 rounded-2xl">Tidak ada aturan yang cocok dengan pencarian tersebut.</div>'
      : list.map((r) =>
        '<div class="p-3.5 rounded-2xl border border-slate-200 bg-slate-50/40 space-y-1.5">' +
        `<div class="flex items-center justify-between"><span class="px-2 py-0.5 rounded bg-slate-900 text-white font-mono-code text-[10px] font-bold">${r.code}</span><span class="text-[10px] font-bold text-teal-700">${r.category} • ${r.severity}</span></div>` +
        `<div class="text-xs font-extrabold text-slate-900">${escapeHtml(r.title)}</div>` +
        `<div class="text-[11px] text-slate-600">${escapeHtml(r.desc)}</div>` +
        `<div class="text-[11px] text-teal-800 font-semibold">Solusi: ${escapeHtml(r.action)}</div>` +
        '</div>'
      ).join('');
  } else {
    const list = SAMPLE_CASES.filter((s) =>
      (selectedRuleCategory === 'Semua' || s.category === selectedRuleCategory) &&
      (!q || normalizeText(`${s.id} ${s.title} ${s.text} ${s.category}`).includes(q))
    );
    if (countInfo) countInfo.textContent = `Menampilkan ${list.length} dari ${SAMPLE_CASES.length} kasus uji`;
    grid.innerHTML = list.length === 0
      ? '<div class="col-span-full p-6 text-center text-xs text-slate-500 border border-dashed border-slate-300 rounded-2xl">Tidak ada kasus uji yang cocok dengan pencarian tersebut.</div>'
      : list.map((s) =>
        '<div class="p-3.5 rounded-2xl border border-slate-200 bg-white flex flex-col justify-between gap-2">' +
        `<div class="space-y-1"><div class="flex items-center justify-between"><span class="px-2 py-0.5 rounded bg-indigo-50 text-indigo-800 text-[10px] font-bold">${escapeHtml(s.badge)}</span><span class="text-[10px] text-slate-500">${escapeHtml(s.service)}</span></div>` +
        `<div class="text-xs font-extrabold text-slate-900">${escapeHtml(s.title)}</div></div>` +
        `<button type="button" data-load-sample="${s.id}" class="btn-load-sample w-full py-1.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-[11px] font-bold">Uji di Tab Verifikasi</button>` +
        '</div>'
      ).join('');
    grid.querySelectorAll('.btn-load-sample').forEach((b) => {
      b.addEventListener('click', () => loadSampleCaseToForm(b.getAttribute('data-load-sample')));
    });
  }
}

// =========================================================================
// RIWAYAT AUDIT (PII-SAFE: SERVER TERPUSAT ATAU LOCALSTORAGE TERSENSOR)
// =========================================================================
async function loadHistory() {
  if (apiClient.serverOnline && apiClient.getToken()) {
    try {
      const data = await apiClient.listHistory();
      verificationHistory = data.items || [];
      renderHistoryList();
      return;
    } catch {}
  }
  try {
    verificationHistory = JSON.parse(safeStorage.getItem('veriklaim_history_v5') || '[]') || [];
  } catch {
    verificationHistory = [];
  }
  renderHistoryList();
}

async function saveToHistory(result, payload) {
  if (apiClient.serverOnline && apiClient.getToken()) {
    try {
      await apiClient.saveHistory({ payload, result });
      await loadHistory();
      return;
    } catch {}
  }
  // Mode Lokal: HANYA simpan versi tersensor PII (tidak pernah menyimpan teks mentah pasien ke localStorage)
  const maskedSnippet = deidentifyClaimText(String(payload.cpptText || '').slice(0, 1200)).maskedText;
  const safePayload = {
    service: payload.service,
    kelas: payload.kelas,
    diagUtama: payload.diagUtama,
    diagSekunder: payload.diagSekunder,
    prosedur: payload.prosedur,
    readmission: payload.readmission,
    fileName: payload.fileName,
    numPages: payload.numPages,
    cpptText: maskedSnippet
  };
  const safeResult = {
    ...result,
    executiveSummary: deidentifyClaimText(result.executiveSummary || '').maskedText,
    findings: (result.findings || []).map((f) => ({ ...f, evidence: deidentifyClaimText(f.evidence || '').maskedText })),
    parsed: {
      rm: '***',
      seps: (result.parsed && result.parsed.seps || []).map((_, idx) => `[SEP_${idx + 1}]`),
      grandTotal: (result.parsed && result.parsed.grandTotal) || 0
    }
  };
  verificationHistory.unshift({
    id: `H_${Date.now()}`,
    timestamp: new Date().toLocaleString('id-ID'),
    auditor: currentAuditorName,
    result: safeResult,
    payload: safePayload
  });
  verificationHistory = verificationHistory.slice(0, 40);
  try { safeStorage.setItem('veriklaim_history_v5', JSON.stringify(verificationHistory)); } catch {}
  renderHistoryList();
}

function renderHistoryList() {
  byId('historyCountBadge').textContent = String(verificationHistory.length);
  const box = byId('historyListContainer');
  if (!verificationHistory.length) {
    box.innerHTML = '<div class="p-8 text-center text-xs text-slate-500 border border-dashed border-slate-300 rounded-2xl">Belum ada riwayat verifikasi tersimpan.</div>';
    return;
  }
  box.innerHTML = verificationHistory.map((h) => {
    const isHigh = h.result.riskScore >= 50;
    const bCls = isHigh ? 'bg-rose-100 text-rose-800' : h.result.riskScore >= 20 ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-800';
    const cbg = h.result.inacbg ? ` • INA-CBG ${escapeHtml(h.result.inacbg.cbgCode)}` : '';
    return '<div class="p-3.5 rounded-2xl border border-slate-200 flex flex-wrap items-center justify-between gap-3">' +
      '<div class="space-y-0.5">' +
      `<div class="flex items-center gap-2"><span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold ${bCls}">Risiko ${h.result.riskScore}</span><span class="text-xs font-extrabold text-slate-900">${escapeHtml(h.payload.fileName || 'Manual')}</span></div>` +
      `<div class="text-[11px] text-slate-500">${escapeHtml(h.timestamp)} • Pemeriksa: ${escapeHtml(h.auditor)} • ${(h.result.findings || []).length} temuan${cbg}</div>` +
      '</div>' +
      `<button type="button" data-hist-id="${h.id}" class="btn-open-hist px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold">Lihat Hasil</button>` +
      '</div>';
  }).join('');

  box.querySelectorAll('.btn-open-hist').forEach((btn) => {
    btn.addEventListener('click', () => {
      const found = verificationHistory.find((x) => x.id === btn.getAttribute('data-hist-id'));
      if (!found) return;
      byId('inputServiceType').value = found.payload.service || 'Rawat Inap';
      byId('inputClass').value = found.payload.kelas || 'Kelas 3';
      byId('inputDiagUtama').value = found.payload.diagUtama || '';
      byId('inputDiagSekunder').value = found.payload.diagSekunder || '';
      byId('inputProsedur').value = found.payload.prosedur || '';
      byId('checkReadmission').checked = Boolean(found.payload.readmission);
      byId('cpptTextarea').value = found.payload.cpptText || '';
      updateCharCount();
      resetAttachmentState({
        fileName: found.payload.fileName,
        numPages: found.payload.numPages,
        pageTexts: splitTextIntoPages(found.payload.cpptText)
      });
      switchMainTab('verify');
      renderVerifyResult(found.result, found.payload);
    });
  });
}

// =========================================================================
// LOG KALIBRASI PILOT (TERPUSAT TIM CASE MIX DI SERVER RS / LOKAL)
// =========================================================================
async function loadPilotLogs() {
  if (apiClient.serverOnline && apiClient.getToken()) {
    try {
      const data = await apiClient.listPilotLogs();
      pilotLogs = data.logs || [];
      byId('pilotLogCountBadge').textContent = String(pilotLogs.length);
      return;
    } catch {}
  }
  try { pilotLogs = JSON.parse(safeStorage.getItem('veriklaim_pilot_logs') || '[]') || []; } catch { pilotLogs = []; }
  byId('pilotLogCountBadge').textContent = String(pilotLogs.length);
}

async function addPilotLogEntry(entry) {
  if (apiClient.serverOnline && apiClient.getToken()) {
    try {
      await apiClient.addPilotLog(entry);
      await loadPilotLogs();
      showToast(`Kalibrasi "${entry.verdict}" (${entry.ruleCode}) disimpan ke server RS.`);
      return;
    } catch {}
  }
  pilotLogs.unshift({
    timestamp: new Date().toLocaleString('id-ID'),
    auditor: currentAuditorName,
    verdict: entry.verdict,
    ruleCode: entry.ruleCode,
    note: deidentifyClaimText(entry.note || '').maskedText,
    fileName: entry.fileName
  });
  safeStorage.setItem('veriklaim_pilot_logs', JSON.stringify(pilotLogs));
  byId('pilotLogCountBadge').textContent = String(pilotLogs.length);
  showToast(`Kalibrasi "${entry.verdict}" (${entry.ruleCode}) dicatat ke Log Uji Coba.`);
}

function renderPilotModal() {
  const tepat = pilotLogs.filter((x) => x.verdict === 'Tepat').length;
  const salah = pilotLogs.filter((x) => x.verdict === 'Salah Deteksi').length;
  const lewat = pilotLogs.filter((x) => x.verdict === 'Terlewat').length;
  const prec = (tepat + salah) > 0 ? `${Math.round((tepat / (tepat + salah)) * 100)}%` : '-';
  byId('pilotStatsGrid').innerHTML =
    `<div class="p-3 rounded-2xl bg-emerald-50 border border-emerald-200"><div class="text-[10px] font-bold text-emerald-700">Temuan Tepat</div><div class="text-lg font-extrabold text-emerald-900">${tepat}</div></div>` +
    `<div class="p-3 rounded-2xl bg-rose-50 border border-rose-200"><div class="text-[10px] font-bold text-rose-700">Salah Deteksi</div><div class="text-lg font-extrabold text-rose-900">${salah}</div></div>` +
    `<div class="p-3 rounded-2xl bg-amber-50 border border-amber-200"><div class="text-[10px] font-bold text-amber-700">Terlewat (R53+)</div><div class="text-lg font-extrabold text-amber-900">${lewat}</div></div>` +
    `<div class="p-3 rounded-2xl bg-indigo-50 border border-indigo-200"><div class="text-[10px] font-bold text-indigo-700">Presisi Uji Coba</div><div class="text-lg font-extrabold text-indigo-900">${prec}</div></div>`;

  byId('pilotLogTableWrap').innerHTML = pilotLogs.length === 0
    ? '<div class="p-6 text-center text-xs text-slate-500 border border-dashed border-slate-300 rounded-2xl">Belum ada catatan kalibrasi. Klik tombol <strong>✓ Tepat</strong> atau <strong>✕ Salah</strong> pada temuan saat audit.</div>'
    : pilotLogs.map((p) => {
      const cls = p.verdict === 'Tepat' ? 'bg-emerald-100 text-emerald-800' : p.verdict === 'Salah Deteksi' ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-800';
      return '<div class="p-3 rounded-xl border border-slate-200 flex items-start justify-between gap-2 text-xs">' +
        `<div><span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold ${cls}">${escapeHtml(p.verdict)}</span> ` +
        `<strong class="font-mono-code ml-1">${escapeHtml(p.ruleCode)}</strong> — ${escapeHtml(p.note)}` +
        `<div class="text-[10px] text-slate-500 mt-0.5">${escapeHtml(p.timestamp)} • ${escapeHtml(p.fileName)} • ${escapeHtml(p.auditor)}</div></div>` +
        '</div>';
    }).join('');
}

// =========================================================================
// NAVIGASI & MODAL PENGATURAN AI
// =========================================================================
function switchMainTab(tabName) {
  document.querySelectorAll('.tab-panel').forEach((p) => p.classList.add('hidden'));
  const target = byId(`tab-${tabName}`);
  if (target) target.classList.remove('hidden');
  document.querySelectorAll('.nav-tab-btn').forEach((b) => {
    const isAct = b.getAttribute('data-tab') === tabName;
    b.classList.toggle('tab-btn-active', isAct);
    b.classList.toggle('tab-btn-idle', !isAct);
  });
  if (tabName === 'rules') renderRulesAndSamples();
}

function openApiKeyModal() {
  const proxyActive = apiClient.serverOnline && apiClient.serverConfig.aiProxyEnabled;
  toggleEl('serverProxyNotice', proxyActive);
  toggleEl('byokKeySection', !proxyActive);
  toggleEl('sessionOnlyKeyWrap', !proxyActive);
  toggleEl('btnDeleteApiKey', !proxyActive);
  toggleEl('btnTestApiKey', !proxyActive);

  byId('inputApiKey').value = getEffectiveGeminiKey();
  byId('selectGeminiModel').value = getSelectedGeminiModel();
  byId('checkSessionOnlyKey').checked = !safeStorage.getItem('veriklaim_api_key');
  byId('checkNativePdfMode').checked = isNativePdfEnabled();
  byId('checkVisionFallback').checked = isVisionModeEnabled();
  toggleEl('apiTestStatusBox', false);
  toggleEl('apiKeyModal', true);
}

function populateHospitalTierSelects() {
  const optionsHtml = Object.entries(HOSPITAL_TIERS)
    .map(([k, v]) => `<option value="${k}">${escapeHtml(v.label)}</option>`)
    .join('');
  ['loginHospitalTier', 'inputHospitalTier'].forEach((id) => {
    const el = byId(id);
    if (el) {
      el.innerHTML = optionsHtml;
      el.value = currentHospitalTier;
    }
  });
}

async function enterAppShell({ auditorName, user = null }) {
  currentUser = user;
  currentAuditorName = auditorName;
  byId('headerAuditorName').textContent = user ? `${user.fullName} (${user.role.toUpperCase()})` : auditorName;
  byId('headerModeBadge').textContent = apiClient.serverOnline ? 'Server Intranet RS' : 'Mandiri Luring';
  byId('historyStorageHint').textContent = apiClient.serverOnline
    ? 'Tersimpan terpusat di SQLite Server RS dalam format tersensor (bebas PII).'
    : 'Tersimpan di browser lokal dalam format ringkasan tersensor (tanpa nama/NIK/RM mentah pasien).';

  toggleEl('btnOpenAdminModal', Boolean(user && user.role === 'admin'));
  toggleEl('loginScreen', false);
  toggleEl('appShell', true);
  refreshApiStatusBadge();
  await Promise.all([loadHistory(), loadPilotLogs()]);
  showToast(`Selamat bertugas, ${auditorName}!`);
}

// =========================================================================
// BOOTSTRAP DOM
// =========================================================================
document.addEventListener('DOMContentLoaded', async () => {
  populateHospitalTierSelects();
  byId('loginAuditorName').value = safeStorage.getItem('veriklaim_last_auditor') || 'Tim Case Mix RS';
  renderCdiSamples();
  renderRulesAndSamples();
  renderBatchUI();
  setupAdminModal({ byId, toggleEl, showToast });

  // Deteksi apakah Server Intranet RS aktif
  const online = await apiClient.probeServer();
  const statusPill = byId('serverStatusPill');
  if (online) {
    statusPill.textContent = 'Server RS Aktif';
    statusPill.className = 'px-2.5 py-1 rounded-full text-[10px] font-extrabold bg-emerald-50 text-emerald-800 border border-emerald-200 whitespace-nowrap';
    byId('loginModeSubtitle').textContent = 'Terhubung ke Server Intranet RS (SQLite + RBAC + Audit Trail).';
    toggleEl('serverLoginForm', true);
    toggleEl('standaloneLoginForm', false);
    // Cek apakah sesi JWT masih aktif
    if (apiClient.getToken()) {
      try {
        const { user } = await apiClient.me();
        await enterAppShell({ auditorName: user.fullName, user });
      } catch {
        apiClient.clearToken();
      }
    }
  } else {
    statusPill.textContent = 'Mode Mandiri Luring';
    statusPill.className = 'px-2.5 py-1 rounded-full text-[10px] font-extrabold bg-teal-50 text-teal-800 border border-teal-200 whitespace-nowrap';
    byId('loginModeSubtitle').textContent = 'Berjalan 100% lokal di browser (tanpa server backend).';
    toggleEl('standaloneLoginForm', true);
    toggleEl('serverLoginForm', false);
  }

  // Login Server RS
  byId('serverLoginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    toggleEl('serverLoginError', false);
    try {
      const res = await apiClient.login(byId('serverLoginUser').value.trim(), byId('serverLoginPass').value);
      byId('serverLoginPass').value = '';
      await enterAppShell({ auditorName: res.user.fullName, user: res.user });
    } catch (err) {
      byId('serverLoginError').textContent = err.message;
      toggleEl('serverLoginError', true);
    }
  });

  // Masuk Mandiri Luring
  byId('standaloneLoginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const aud = (byId('loginAuditorName').value || '').trim() || 'Tim Case Mix RS';
    currentHospitalTier = byId('loginHospitalTier').value || 'RS_B_PEM_REG1';
    safeStorage.setItem('veriklaim_last_auditor', aud);
    safeStorage.setItem('veriklaim_hospital_tier', currentHospitalTier);
    byId('inputHospitalTier').value = currentHospitalTier;
    await enterAppShell({ auditorName: aud, user: null });
  });

  // Logout (BERSIHKAN TOTAL SELURUH DATA PASIEN DI MEMORI & DOM)
  byId('btnLogout').addEventListener('click', async () => {
    await apiClient.logout();
    currentUser = null;
    wipeAllPatientStateInMemory();
    toggleEl('appShell', false);
    toggleEl('loginScreen', true);
    showToast('Anda telah keluar dan seluruh data pasien dibersihkan dari memori.');
  });

  // Navigasi Tab
  document.querySelectorAll('.nav-tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchMainTab(btn.getAttribute('data-tab')));
  });

  byId('inputHospitalTier').addEventListener('change', () => {
    currentHospitalTier = byId('inputHospitalTier').value;
    safeStorage.setItem('veriklaim_hospital_tier', currentHospitalTier);
  });

  // Upload File Tab 1
  const dropZone = byId('dropZone');
  const fileInput = byId('fileUploadInput');
  dropZone.addEventListener('click', () => fileInput.click());
  dropZone.addEventListener('dragover', (e) => { e.preventDefault(); dropZone.classList.add('border-teal-500', 'bg-teal-50/40'); });
  dropZone.addEventListener('dragleave', () => dropZone.classList.remove('border-teal-500', 'bg-teal-50/40'));
  dropZone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropZone.classList.remove('border-teal-500', 'bg-teal-50/40');
    if (e.dataTransfer.files && e.dataTransfer.files[0]) handleSingleUpload(e.dataTransfer.files[0]);
  });
  fileInput.addEventListener('change', function () {
    if (this.files && this.files[0]) handleSingleUpload(this.files[0]);
  });

  async function handleSingleUpload(file) {
    try {
      showToast(`Membaca berkas "${file.name}"...`);
      const proc = await processSingleFile(file);
      const parsed = parseStructuredClaimData(proc.text, proc.pageTexts);
      byId('cpptTextarea').value = proc.text;
      if (parsed.klsHak) byId('inputClass').value = `Kelas ${parsed.klsHak}`;
      if (parsed.icd10Found[0] && !byId('inputDiagUtama').value) byId('inputDiagUtama').value = parsed.icd10Found[0];
      if (parsed.icd9Found[0] && !byId('inputProsedur').value) byId('inputProsedur').value = parsed.icd9Found.slice(0, 2).join(', ');
      updateCharCount();
      resetAttachmentState({
        rawPdfFile: proc.rawPdfFile,
        pdfBase64: proc.pdfBase64,
        attachments: proc.attachments,
        numPages: proc.numPages,
        pageTexts: proc.pageTexts,
        fileName: proc.fileName,
        isScanned: proc.isScanned,
        keepFileInput: true
      });
      showToast(`Berkas berhasil diekstrak (${proc.numPages} halaman).`);
    } catch (err) {
      showToast(`Gagal membaca file: ${err.message}`, 'err');
    }
  }

  // OCR Lokal (Tesseract.js) untuk berkas scan/foto
  byId('btnRunLocalOcr').addEventListener('click', async () => {
    const banner = byId('ocrProgressBanner');
    banner.classList.remove('hidden');
    banner.textContent = 'Memulai OCR lokal di browser...';
    try {
      const res = await runLocalOcr({
        rawPdfFile: lastUploadedPdfFile,
        attachments: uploadedAttachments,
        pageTexts: lastUploadedPdfPageTexts,
        onProgress: (msg) => { banner.textContent = msg; }
      });
      byId('cpptTextarea').value = res.text;
      lastUploadedPdfPageTexts = res.pageTexts;
      lastUploadedIsScanned = false;
      updateCharCount();
      toggleEl('pdfScanNotice', false);
      banner.textContent = `OCR lokal selesai (${res.pagesProcessed} halaman). Silakan tekan "Sensor PII Sekarang" atau langsung "Verifikasi Klaim Sekarang".`;
      showToast('OCR lokal selesai! Teks siap diverifikasi.');
    } catch (err) {
      banner.textContent = `OCR gagal: ${err.message}`;
      showToast(`OCR gagal: ${err.message}`, 'err');
    }
  });

  byId('btnClearFile').addEventListener('click', () => { resetAttachmentState(); showToast('Lampiran file dihapus.'); });
  byId('btnPreviewUploadedPdf').addEventListener('click', () => openPdfPreviewAtPage(1));
  byId('btnResetVerify').addEventListener('click', () => {
    byId('cpptTextarea').value = '';
    byId('inputDiagUtama').value = '';
    byId('inputDiagSekunder').value = '';
    byId('inputProsedur').value = '';
    byId('checkReadmission').checked = false;
    updateCharCount();
    resetAttachmentState();
    toggleEl('verifyResultArea', false);
    toggleEl('verifyEmptyState', true);
    showToast('Formulir verifikasi dibersihkan.');
  });

  byId('cpptTextarea').addEventListener('input', updateCharCount);
  byId('checkPiiMaskMode').addEventListener('change', () => {
    if (lastUploadedIsScanned) {
      resetAttachmentState({
        rawPdfFile: lastUploadedPdfFile,
        pdfBase64: lastUploadedPdfBase64,
        attachments: uploadedAttachments,
        numPages: lastUploadedPdfNumPages,
        pageTexts: lastUploadedPdfPageTexts,
        fileName: lastUploadedFileName,
        isScanned: lastUploadedIsScanned,
        keepFileInput: true
      });
    }
  });

  byId('btnMaskPiiNow').addEventListener('click', () => {
    const cur = byId('cpptTextarea').value || '';
    if (!cur.trim()) { showToast('Teks masih kosong.', 'warn'); return; }
    if (!cachedOriginalRawText) cachedOriginalRawText = cur;
    const res = deidentifyClaimText(cur);
    byId('cpptTextarea').value = res.maskedText;
    updateCharCount();
    toggleEl('btnRestoreRawText', true);
    const b = byId('piiMaskStatusBanner');
    b.textContent = `PII disamarkan: ${res.counts.names} nama, ${res.counts.rms} RM, ${res.counts.seps} SEP, ${res.counts.dobs} Tgl Lahir, ${res.counts.phones} HP, ${res.counts.addresses} alamat, ${res.counts.dpjps} DPJP, ${res.counts.ids} NIK/NOKA.`;
    b.classList.remove('hidden');
  });

  byId('btnRestoreRawText').addEventListener('click', () => {
    if (cachedOriginalRawText) {
      byId('cpptTextarea').value = cachedOriginalRawText;
      cachedOriginalRawText = '';
      updateCharCount();
      toggleEl('btnRestoreRawText', false);
      toggleEl('piiMaskStatusBanner', false);
      showToast('Teks asli dipulihkan.');
    }
  });

  document.querySelectorAll('.btn-quick-sample').forEach((b) => {
    b.addEventListener('click', () => loadSampleCaseToForm(b.getAttribute('data-quick-sample')));
  });
  byId('btnRunVerify').addEventListener('click', executeSingleVerification);
  byId('btnSaveBaseline').addEventListener('click', () => {
    if (!lastVerifyResult) { showToast('Jalankan verifikasi dulu sebelum menyimpan baseline.', 'warn'); return; }
    revisionBaseline = { count: lastVerifyResult.findings.length, riskScore: lastVerifyResult.riskScore };
    renderVerifyResult(lastVerifyResult, lastVerifyPayload);
    showToast(`Baseline revisi disimpan (${revisionBaseline.count} temuan).`);
  });

  // Batch Tab
  byId('batchFileInput').addEventListener('change', async function () {
    const files = Array.from(this.files || []);
    if (!files.length) return;
    showToast(`Memproses ${files.length} file secara massal...`);
    for (const f of files) {
      try {
        const p = await processSingleFile(f);
        batchRecords.push(buildBatchRecordFromText(p.fileName, p.text, p));
      } catch {}
    }
    this.value = '';
    runBatchAudit();
    showToast(`Selesai mengaudit ${batchRecords.length} berkas.`);
  });

  byId('btnLoadBatchSamples').addEventListener('click', () => {
    const ids = ['s02', 's08', 's17', 's53', 's55', 's56', 's57'];
    batchRecords = ids.map((id) => {
      const sc = SAMPLE_CASES.find((x) => x.id === id);
      return buildBatchRecordFromText(sc.title, sc.text, sc);
    });
    runBatchAudit();
    showToast('7 pasien uji dimuat dan diurutkan berdasarkan prioritas risiko rupiah.');
  });

  byId('btnClearBatch').addEventListener('click', () => { batchRecords = []; batchResults = []; renderBatchUI(); });
  byId('btnExportBatchCsv').addEventListener('click', () => {
    const rows = [['Nama Berkas', 'No. SEP', 'Layanan', 'Kelas', 'Estimasi Tagihan', 'Grup INA-CBG', 'Estimasi Tarif INA-CBG', 'Skor Risiko', 'Status', 'Aturan Terlanggar', 'Pemeriksa']];
    batchResults.forEach((x) => {
      rows.push([
        x.record.fileName,
        x.result.parsed.seps[0] || '-',
        x.record.service,
        x.record.kelas,
        x.nominal,
        (x.result.inacbg && x.result.inacbg.cbgCode) || '-',
        (x.result.inacbg && x.result.inacbg.estimatedTariff) || 0,
        x.result.riskScore,
        x.result.status,
        x.result.findings.map((f) => f.ruleCode).join('; '),
        currentAuditorName
      ]);
    });
    downloadCsv('rekap_batch_veriklaimpro.csv', rows);
    showToast('Rekap Batch CSV (termasuk INA-CBG) berhasil diunduh.');
  });

  document.querySelectorAll('.batch-filter-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectedBatchFilter = btn.getAttribute('data-bfilter');
      renderBatchUI();
    });
  });

  // CDI Tab
  byId('btnRunCdi').addEventListener('click', runCdiAnalysis);
  byId('btnClearCdi').addEventListener('click', () => { byId('cdiTextarea').value = ''; byId('cdiResultBox').innerHTML = ''; });

  // Rules & Samples Tab
  byId('btnSubRules').addEventListener('click', () => {
    activeRulesSubView = 'rules';
    byId('btnSubRules').className = 'px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-extrabold';
    byId('btnSubSamples').className = 'px-4 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-extrabold';
    renderRulesAndSamples();
  });
  byId('btnSubSamples').addEventListener('click', () => {
    activeRulesSubView = 'samples';
    byId('btnSubSamples').className = 'px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-extrabold';
    byId('btnSubRules').className = 'px-4 py-2 rounded-xl bg-slate-100 text-slate-700 text-xs font-extrabold';
    renderRulesAndSamples();
  });
  const rulesSearchEl = byId('rulesSearchInput');
  const unlockRulesSearch = () => { rulesSearchEl.removeAttribute('readonly'); };
  rulesSearchEl.addEventListener('focus', unlockRulesSearch);
  rulesSearchEl.addEventListener('mousedown', unlockRulesSearch);
  rulesSearchEl.addEventListener('input', renderRulesAndSamples);
  byId('btnClearRulesSearch').addEventListener('click', () => {
    rulesSearchEl.value = '';
    renderRulesAndSamples();
  });

  // History Tab
  byId('btnClearHistory').addEventListener('click', async () => {
    if (apiClient.serverOnline && apiClient.getToken()) {
      try {
        await apiClient.clearHistory();
        await loadHistory();
        showToast('Seluruh riwayat pada server RS telah dibersihkan.');
        return;
      } catch (err) {
        showToast(err.message, 'err');
        return;
      }
    }
    verificationHistory = [];
    safeStorage.removeItem('veriklaim_history_v5');
    renderHistoryList();
    showToast('Seluruh riwayat lokal telah dibersihkan.');
  });

  // Modal Pengaturan AI
  byId('btnApiKeyStatus').addEventListener('click', openApiKeyModal);
  byId('btnCloseApiModal').addEventListener('click', () => toggleEl('apiKeyModal', false));
  byId('btnToggleApiVis').addEventListener('click', () => {
    const inp = byId('inputApiKey');
    inp.type = inp.type === 'password' ? 'text' : 'password';
  });
  byId('btnSaveApiKey').addEventListener('click', () => {
    const k = (byId('inputApiKey').value || '').trim();
    const m = byId('selectGeminiModel').value;
    const sessionOnly = byId('checkSessionOnlyKey').checked;
    safeStorage.setItem('veriklaim_gemini_model', m);
    safeStorage.setItem('veriklaim_native_pdf', String(byId('checkNativePdfMode').checked));
    safeStorage.setItem('veriklaim_vision_fallback', String(byId('checkVisionFallback').checked));
    if (!(apiClient.serverOnline && apiClient.serverConfig.aiProxyEnabled)) {
      safeStorage.removeItem('veriklaim_api_key');
      safeSession.removeItem('veriklaim_api_key');
      if (k) {
        if (sessionOnly) safeSession.setItem('veriklaim_api_key', k);
        else safeStorage.setItem('veriklaim_api_key', k);
      }
    }
    refreshApiStatusBadge();
    toggleEl('apiKeyModal', false);
    showToast(isAiActive() ? `Pengaturan AI disimpan • Model: ${m}` : 'Beralih ke Mode Luring (52/52 BAK).');
  });
  byId('btnDeleteApiKey').addEventListener('click', () => {
    safeStorage.removeItem('veriklaim_api_key');
    safeSession.removeItem('veriklaim_api_key');
    byId('inputApiKey').value = '';
    refreshApiStatusBadge();
    showToast('API Key dihapus dari browser.');
  });
  byId('btnTestApiKey').addEventListener('click', async () => {
    const k = (byId('inputApiKey').value || '').trim();
    const m = byId('selectGeminiModel').value;
    const box = byId('apiTestStatusBox');
    box.classList.remove('hidden');
    if (!k) {
      box.className = 'p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs font-semibold text-amber-900';
      box.textContent = 'Masukkan API Key terlebih dahulu sebelum tes koneksi.';
      return;
    }
    box.className = 'p-3 rounded-xl bg-slate-100 text-xs font-semibold text-slate-700';
    box.textContent = `Menguji koneksi ke ${m} via header x-goog-api-key...`;
    try {
      const res = await testDirectGeminiConnection(k, m);
      box.className = res.ok
        ? 'p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs font-bold text-emerald-800'
        : 'p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-bold text-rose-800';
      box.textContent = res.message;
    } catch {
      box.className = 'p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-bold text-rose-800';
      box.textContent = 'Gagal menghubungi server Google Gemini (periksa internet/firewall RS).';
    }
  });

  // Modal PDF Preview
  byId('btnClosePdfModal').addEventListener('click', () => toggleEl('pdfPreviewModal', false));
  byId('btnPdfPrev').addEventListener('click', () => { if (pdfModalDoc && pdfModalPage > 1) { pdfModalPage--; renderPdfModalPage(); } });
  byId('btnPdfNext').addEventListener('click', () => { if (pdfModalDoc && pdfModalPage < pdfModalDoc.numPages) { pdfModalPage++; renderPdfModalPage(); } });
  byId('btnPdfZoomIn').addEventListener('click', () => { pdfModalScale = Math.min(2.5, pdfModalScale + 0.25); renderPdfModalPage(); });
  byId('btnPdfZoomOut').addEventListener('click', () => { pdfModalScale = Math.max(0.75, pdfModalScale - 0.25); renderPdfModalPage(); });

  // Modal Pilot Log
  byId('btnOpenPilotLogModal').addEventListener('click', async () => {
    resetPilotArmed = false;
    byId('btnResetPilotLog').textContent = 'Reset Semua Log';
    await loadPilotLogs();
    renderPilotModal();
    toggleEl('pilotLogModal', true);
  });
  byId('btnClosePilotModal').addEventListener('click', () => toggleEl('pilotLogModal', false));
  byId('btnResetPilotLog').addEventListener('click', async function () {
    if (!resetPilotArmed) {
      resetPilotArmed = true;
      this.textContent = 'Klik sekali lagi untuk hapus';
      return;
    }
    if (apiClient.serverOnline && apiClient.getToken()) {
      try {
        await apiClient.clearPilotLogs();
        await loadPilotLogs();
      } catch (err) {
        showToast(err.message, 'err');
        return;
      }
    } else {
      pilotLogs = [];
      safeStorage.removeItem('veriklaim_pilot_logs');
      byId('pilotLogCountBadge').textContent = '0';
    }
    resetPilotArmed = false;
    this.textContent = 'Reset Semua Log';
    renderPilotModal();
    showToast('Log uji coba direset.');
  });
  byId('btnCopyPilotSummary').addEventListener('click', () => {
    const tepat = pilotLogs.filter((x) => x.verdict === 'Tepat').length;
    const salah = pilotLogs.filter((x) => x.verdict === 'Salah Deteksi').length;
    const lewat = pilotLogs.filter((x) => x.verdict === 'Terlewat').length;
    const prec = (tepat + salah) > 0 ? `${Math.round((tepat / (tepat + salah)) * 100)}%` : '-';
    const txt = `Ringkasan Uji Coba VeriKlaimPro v5.0 (${new Date().toLocaleDateString('id-ID')}):\n- Temuan Tepat: ${tepat}\n- Salah Deteksi: ${salah}\n- Pola Terlewat (Usulan R53+): ${lewat}\n- Presisi Deteksi: ${prec}`;
    copyToClipboard(txt, 'Ringkasan Pilot Manajemen');
  });
  byId('btnExportPilotCsv').addEventListener('click', () => {
    const rows = [['Waktu', 'Pemeriksa', 'Berkas', 'Penilaian', 'Kode Aturan', 'Catatan']];
    pilotLogs.forEach((p) => rows.push([p.timestamp, p.auditor, p.fileName, p.verdict, p.ruleCode, p.note]));
    downloadCsv('log_kalibrasi_pilot_veriklaimpro.csv', rows);
    showToast('CSV Log Uji Coba berhasil diunduh.');
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      toggleEl('apiKeyModal', false);
      toggleEl('pdfPreviewModal', false);
      toggleEl('pilotLogModal', false);
      toggleEl('adminModal', false);
    }
  });
});
