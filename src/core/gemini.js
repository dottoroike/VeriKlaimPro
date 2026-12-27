import { buildCompactRulesPromptCatalog } from '../data/rules.js';
import { deidentifyClaimText } from './pii.js';
import { normalizeText, sanitizePageNumber } from './utils.js';

export const VALID_MODELS = [
  'gemini-helium',
  'gemini-4-hydrogen',
  'gemini-3.8-flash',
  'gemini-4-neon',
  'gemini-4-carbon'
];

export const DEFAULT_GEMINI_MODEL = 'gemini-helium';
export const MAX_PROMPT_CHARS = 120000;

export const GEMINI_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    executiveSummary: { type: 'STRING' },
    riskScore: { type: 'INTEGER' },
    reconciliation: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          field: { type: 'STRING' },
          sourceA: { type: 'STRING' },
          sourceB: { type: 'STRING' },
          status: { type: 'STRING', enum: ['Sesuai', 'Beda', 'Cek'] },
          page: { type: 'INTEGER', nullable: true }
        },
        required: ['field', 'sourceA', 'sourceB', 'status']
      }
    },
    findings: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          ruleCode: { type: 'STRING' },
          severity: { type: 'STRING', enum: ['Kritis', 'Tinggi', 'Sedang'] },
          title: { type: 'STRING' },
          evidence: { type: 'STRING' },
          action: { type: 'STRING' },
          role: { type: 'STRING', enum: ['DPJP', 'Koder RS', 'Farmasi/Kasir', 'Admisi/SIMRS'] },
          page: { type: 'INTEGER', nullable: true }
        },
        required: ['ruleCode', 'severity', 'title', 'evidence', 'action', 'role']
      }
    },
    icdSuggestions: {
      type: 'ARRAY',
      items: { type: 'STRING' }
    },
    draftResume: { type: 'STRING' }
  },
  required: ['executiveSummary', 'riskScore', 'reconciliation', 'findings', 'icdSuggestions', 'draftResume']
};

export function buildGeminiAuditPrompt(payload, textToSend) {
  const truncated = textToSend.length > MAX_PROMPT_CHARS;
  const rulesCatalog = buildCompactRulesPromptCatalog();
  const prompt =
    'Anda adalah Verifikator Senior VEDIKA BPJS Kesehatan & Konsultan Case Mix RS Indonesia.\n' +
    'Audit berkas klaim berikut secara tajam lintas-halaman (SEP vs Resume Pulang vs Rincian Tagihan vs Laporan Operasi vs Penunjang).\n' +
    'Gunakan HANYA kode aturan BAK resmi (R01–R52) dari katalog berikut saat melaporkan temuan (atau "AI" bila di luar 52 aturan):\n' +
    rulesCatalog + '\n\n' +
    `Metadata input: Layanan=${payload.service}, Kelas=${payload.kelas}, ICD10 Utama=${payload.diagUtama || '-'}, Sekunder=${payload.diagSekunder || '-'}, ICD9=${payload.prosedur || '-'}, Readmisi=${payload.readmission ? 'Ya' : 'Tidak'}.\n` +
    'Keluarkan JSON sesuai skema yang ditentukan.\n\n' +
    'ISI TEKS BERKAS:\n' +
    textToSend.slice(0, MAX_PROMPT_CHARS);

  return { prompt, truncated };
}

export function buildGeminiRequestBody({ prompt, inlineParts = [], model = DEFAULT_GEMINI_MODEL }) {
  const parts = [{ text: prompt }, ...inlineParts];
  const generationConfig = {
    responseMimeType: 'application/json',
    responseSchema: GEMINI_RESPONSE_SCHEMA
  };
  // Gemini 3.8 Flash masih mendukung temperature; Gemini 4 / Helium mengabaikan sampling parameters
  if (model.startsWith('gemini-3.')) {
    generationConfig.temperature = 0.15;
  }
  return {
    contents: [{ role: 'user', parts }],
    generationConfig
  };
}

export function parseGeminiApiResponse(data) {
  const candidate = data && data.candidates && data.candidates[0];
  if (!candidate) {
    const blockReason = data && data.promptFeedback && data.promptFeedback.blockReason;
    throw new Error(blockReason ? `Permintaan diblokir oleh filter keamanan AI (${blockReason}).` : 'Respons Gemini kosong.');
  }
  if (candidate.finishReason === 'MAX_TOKENS') {
    throw new Error('Respons Gemini terpotong karena batas token (MAX_TOKENS). Coba ringkas berkas atau gunakan model lain.');
  }
  const rawOut = ((candidate.content && candidate.content.parts) || [])
    .map((p) => p.text || '')
    .join('\n')
    .trim();
  const cleaned = rawOut.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    throw new Error('Format JSON dari Gemini tidak valid. Menampilkan hasil Mode Luring (52 BAK).');
  }
}

export function mergeAiAndOfflineResults(ai, offlineResult, modelLabel, truncated = false) {
  const mergedFindings = (offlineResult.findings || []).slice();
  (ai.findings || []).forEach((af, idx) => {
    const dup = mergedFindings.some(
      (mf) => mf.ruleCode === af.ruleCode && normalizeText(mf.title).slice(0, 22) === normalizeText(af.title).slice(0, 22)
    );
    if (!dup) {
      mergedFindings.push({
        id: `AI_${af.ruleCode || 'GEN'}_${idx + 1}`,
        ruleCode: af.ruleCode || 'AI',
        severity: af.severity || 'Tinggi',
        title: af.title || 'Temuan AI Lintas-Halaman',
        evidence: af.evidence || '-',
        action: af.action || '-',
        role: af.role || 'Koder RS',
        page: sanitizePageNumber(af.page)
      });
    }
  });

  const mergedRecon = (Array.isArray(ai.reconciliation) && ai.reconciliation.length)
    ? ai.reconciliation.map((r) => ({ ...r, page: sanitizePageNumber(r.page) }))
    : offlineResult.reconciliation;

  const finalRisk = Math.max(offlineResult.riskScore, Math.min(99, Number(ai.riskScore) || 0));
  const roleChecklist = { 'DPJP': [], 'Koder RS': [], 'Farmasi/Kasir': [], 'Admisi/SIMRS': [] };
  mergedFindings.forEach((f) => {
    const r = roleChecklist[f.role] ? f.role : 'Koder RS';
    roleChecklist[r].push(`[${f.ruleCode}] ${f.action}`);
  });

  const truncNotice = truncated ? ' [Catatan: teks berkas > 120.000 karakter dipotong sebagian untuk efisiensi token.]' : '';

  return {
    ...offlineResult,
    mode: 'gemini',
    modelLabel,
    status: finalRisk >= 50 ? 'Risiko Tinggi Pending' : finalRisk >= 20 ? 'Waspada — Perlu Revisi' : 'Layak / Siap Kirim VEDIKA',
    riskScore: finalRisk,
    executiveSummary: (ai.executiveSummary || offlineResult.executiveSummary) + truncNotice,
    reconciliation: mergedRecon,
    findings: mergedFindings,
    roleChecklist,
    icdSuggestions: Array.isArray(ai.icdSuggestions) ? ai.icdSuggestions : [],
    draftResume: ai.draftResume || ''
  };
}

// Mode Direct BYOK (Browser -> Gemini API via HTTP header x-goog-api-key, BUKAN URL query ?key=)
export async function runDirectGeminiVerification({
  payload,
  offlineResult,
  apiKey,
  model = DEFAULT_GEMINI_MODEL,
  piiMaskMode = true,
  nativePdfEnabled = true,
  visionEnabled = true,
  pdfBase64 = '',
  attachments = []
}) {
  const textToSend = piiMaskMode ? deidentifyClaimText(payload.cpptText).maskedText : payload.cpptText;
  const { prompt, truncated } = buildGeminiAuditPrompt(payload, textToSend);

  const inlineParts = [];
  if (!piiMaskMode) {
    if (nativePdfEnabled && pdfBase64) {
      inlineParts.push({ inlineData: { mimeType: 'application/pdf', data: pdfBase64 } });
    } else if (visionEnabled && attachments.length > 0) {
      attachments.slice(0, 8).forEach((att) => {
        inlineParts.push({ inlineData: { mimeType: att.mimeType, data: att.data } });
      });
    }
  }

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const resp = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey
    },
    body: JSON.stringify(buildGeminiRequestBody({ prompt, inlineParts, model }))
  });

  if (!resp.ok) {
    let errMsg = `HTTP ${resp.status}`;
    try { const j = await resp.json(); errMsg = (j.error && j.error.message) || errMsg; } catch {}
    if (resp.status === 404) throw new Error(`Model "${model}" tidak tersedia (404). Coba ganti pilihan model di menu Pengaturan AI.`);
    if (resp.status === 403 || resp.status === 401) throw new Error('API Key tidak valid atau ditolak (401/403). Periksa ulang kunci Gemini Anda.');
    if (resp.status === 429) throw new Error('Batas kuota API terlampaui (429). Tunggu 1 menit atau gunakan Paid Tier.');
    throw new Error(`Gemini API gagal: ${errMsg}`);
  }

  const data = await resp.json();
  const ai = parseGeminiApiResponse(data);
  const modeSuffix = piiMaskMode ? 'Sensor PII' : (pdfBase64 && nativePdfEnabled ? 'PDF Native' : 'Vision');
  return mergeAiAndOfflineResults(ai, offlineResult, `Gemini (${model} • ${modeSuffix}) + 52 BAK`, truncated);
}

export async function testDirectGeminiConnection(apiKey, model = DEFAULT_GEMINI_MODEL) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const r = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey
    },
    body: JSON.stringify({ contents: [{ parts: [{ text: 'Balas: OK' }] }] })
  });
  if (r.ok) return { ok: true, message: `Terhubung ✓ Model ${model} siap digunakan!` };
  let msg = `HTTP ${r.status}`;
  try { const j = await r.json(); msg = (j.error && j.error.message) || msg; } catch {}
  return { ok: false, message: `Gagal (${r.status}): ${msg}` };
}
