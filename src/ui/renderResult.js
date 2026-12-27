import { escapeHtml, formatRupiah, sanitizePageNumber } from '../core/utils.js';

export function buildVerifyResultHtml({ result, hasPdfFile, revisionBaseline }) {
  const isHigh = result.riskScore >= 50;
  const isMed = result.riskScore >= 20 && result.riskScore < 50;
  const bannerCls = isHigh
    ? 'bg-rose-50 border-rose-300 text-rose-950'
    : isMed
      ? 'bg-amber-50 border-amber-300 text-amber-950'
      : 'bg-emerald-50 border-emerald-300 text-emerald-950';
  const scoreBadgeCls = isHigh
    ? 'bg-rose-600 text-white'
    : isMed
      ? 'bg-amber-500 text-white'
      : 'bg-emerald-600 text-white';

  // Baseline Revisi
  let baselineHtml = '';
  if (revisionBaseline) {
    const diff = revisionBaseline.count - result.findings.length;
    const bCls = diff > 0
      ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
      : diff === 0
        ? 'bg-slate-50 border-slate-300 text-slate-800'
        : 'bg-rose-50 border-rose-300 text-rose-900';
    baselineHtml =
      `<div class="print-card p-3.5 rounded-2xl border ${bCls} flex flex-wrap items-center justify-between gap-2 text-xs">` +
      `<div><strong>Audit Ulang / Cek Revisi:</strong> Baseline sebelumnya <strong>${revisionBaseline.count} temuan</strong> &rarr; Sekarang <strong>${result.findings.length} temuan</strong> ` +
      (result.findings.length === 0
        ? '<span class="ml-1 px-2 py-0.5 rounded-full bg-emerald-600 text-white font-bold">Siap Kirim VEDIKA</span>'
        : (diff > 0 ? `(Berkurang ${diff} temuan)` : '')) +
      '</div>' +
      '<button type="button" id="btnClearBaseline" class="no-print text-[11px] font-bold underline">Hapus Baseline</button>' +
      '</div>';
  }

  // Kartu Pembanding Tarif INA-CBG vs Billing SIMRS
  let inacbgHtml = '';
  if (result.inacbg) {
    const cbg = result.inacbg;
    const deltaCls = cbg.billing <= 0
      ? 'text-slate-700'
      : cbg.delta >= 0
        ? 'text-emerald-700'
        : 'text-rose-700';
    const cdiBanner = cbg.cdiPotentialGain > 0
      ? `<div class="mt-2 p-2.5 rounded-xl bg-teal-50 border border-teal-200 text-[11px] text-teal-900">` +
        `<strong>Peluang Proteksi Severity (CDI):</strong> Konfirmasi DPJP berpotensi menaikkan grup <strong>${escapeHtml(cbg.cbgCode)}</strong> &rarr; <strong>${escapeHtml(cbg.potentialCbgCode)}</strong> (estimasi tambahan tarif <strong>+${formatRupiah(cbg.cdiPotentialGain)}</strong>).</div>`
      : '';
    inacbgHtml =
      '<div class="print-card p-4 rounded-2xl bg-white border border-slate-200 shadow-sm space-y-2">' +
      '<div class="flex flex-wrap items-center justify-between gap-2">' +
      '<div class="text-xs font-extrabold text-slate-900">Pembanding Estimasi INA-CBG vs Tagihan SIMRS</div>' +
      `<span class="px-2 py-0.5 rounded-lg bg-indigo-50 border border-indigo-200 text-indigo-800 font-mono-code text-[10px] font-bold">${escapeHtml(cbg.cbgCode)}</span>` +
      '</div>' +
      `<div class="text-[11px] text-slate-500">${escapeHtml(cbg.groupName)} • ${escapeHtml(cbg.hospitalTierLabel)}</div>` +
      '<div class="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">' +
      `<div class="p-2.5 rounded-xl bg-slate-50 border border-slate-200"><div class="text-[10px] text-slate-500">Estimasi Tarif INA-CBG</div><div class="text-xs font-extrabold text-slate-900">${formatRupiah(cbg.estimatedTariff)}</div></div>` +
      `<div class="p-2.5 rounded-xl bg-slate-50 border border-slate-200"><div class="text-[10px] text-slate-500">Tagihan Billing SIMRS</div><div class="text-xs font-extrabold text-slate-900">${cbg.billing ? formatRupiah(cbg.billing) : '-'}</div></div>` +
      `<div class="p-2.5 rounded-xl bg-slate-50 border border-slate-200"><div class="text-[10px] text-slate-500">Selisih (INA-CBG − Billing)</div><div class="text-xs font-extrabold ${deltaCls}">${cbg.billing ? formatRupiah(cbg.delta) : '-'}</div><div class="text-[10px] ${deltaCls} font-semibold">${escapeHtml(cbg.financialStatus)}</div></div>` +
      '</div>' +
      cdiBanner +
      '</div>';
  }

  // Tabel Rekonsiliasi
  const reconRowsHtml = (result.reconciliation || []).map((r) => {
    const safePage = sanitizePageNumber(r.page);
    const stCls = r.status === 'Beda'
      ? 'bg-rose-100 text-rose-800'
      : r.status === 'Sesuai'
        ? 'bg-emerald-100 text-emerald-800'
        : 'bg-amber-100 text-amber-800';
    const pageBtn = safePage && hasPdfFile
      ? ` <button type="button" data-jump-page="${safePage}" class="btn-jump-page no-print ml-1 px-1.5 py-0.5 rounded bg-sky-100 hover:bg-sky-200 text-sky-800 font-mono-code text-[10px] font-bold">Hal. ${safePage}</button>`
      : (safePage ? ` <span class="text-[10px] text-slate-400">(Hal. ${safePage})</span>` : '');
    return '<tr class="border-t border-slate-100">' +
      `<td class="py-2 px-3 font-bold text-slate-800">${escapeHtml(r.field || '-')}${pageBtn}</td>` +
      `<td class="py-2 px-3 text-slate-700 font-mono-code text-[11px]">${escapeHtml(r.sourceA || '-')}</td>` +
      `<td class="py-2 px-3 text-slate-700 font-mono-code text-[11px]">${escapeHtml(r.sourceB || '-')}</td>` +
      `<td class="py-2 px-3"><span class="px-2 py-0.5 rounded-full text-[10px] font-extrabold ${stCls}">${escapeHtml(r.status || '-')}</span></td>` +
      '</tr>';
  }).join('');

  // Kartu Temuan + Tombol Kalibrasi Pilot
  const findingsHtml = result.findings.length === 0
    ? '<div class="p-5 rounded-2xl bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-900 text-center">Tidak ada temuan pelanggaran dari 52 Aturan BAK maupun inkonsistensi lintas-halaman.</div>'
    : result.findings.map((f) => {
      const safePage = sanitizePageNumber(f.page);
      const sevCls = f.severity === 'Kritis'
        ? 'bg-rose-100 text-rose-800 border-rose-200'
        : f.severity === 'Tinggi'
          ? 'bg-amber-100 text-amber-800 border-amber-200'
          : 'bg-sky-100 text-sky-800 border-sky-200';
      const pageJump = safePage
        ? (hasPdfFile
          ? `<button type="button" data-jump-page="${safePage}" class="btn-jump-page no-print px-2 py-0.5 rounded-lg bg-sky-100 hover:bg-sky-200 text-sky-900 font-mono-code text-[10px] font-bold">Lihat Hal. ${safePage}</button>`
          : `<span class="px-2 py-0.5 rounded-lg bg-slate-100 text-slate-600 font-mono-code text-[10px] font-bold">Hal. ${safePage}</span>`)
        : '';
      return '<div class="print-card p-4 rounded-2xl bg-white border border-slate-200 shadow-sm space-y-2">' +
        '<div class="flex flex-wrap items-center justify-between gap-2">' +
        '<div class="flex flex-wrap items-center gap-1.5">' +
        `<span class="px-2 py-0.5 rounded-lg bg-slate-900 text-white font-mono-code text-[10px] font-bold">${escapeHtml(f.ruleCode)}</span>` +
        `<span class="px-2 py-0.5 rounded-lg border text-[10px] font-extrabold ${sevCls}">${escapeHtml(f.severity)}</span>` +
        `<span class="px-2 py-0.5 rounded-lg bg-teal-50 text-teal-800 border border-teal-200 text-[10px] font-bold">PIC: ${escapeHtml(f.role)}</span>` +
        pageJump +
        '</div>' +
        '<div class="no-print flex items-center gap-1">' +
        `<button type="button" data-pilot-verdict="Tepat" data-finding-code="${escapeHtml(f.ruleCode)}" data-finding-title="${escapeHtml(f.title)}" class="btn-pilot-vote px-2 py-0.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 text-[10px] font-bold">✓ Tepat</button>` +
        `<button type="button" data-pilot-verdict="Salah Deteksi" data-finding-code="${escapeHtml(f.ruleCode)}" data-finding-title="${escapeHtml(f.title)}" class="btn-pilot-vote px-2 py-0.5 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-800 text-[10px] font-bold">✕ Salah</button>` +
        '</div>' +
        '</div>' +
        `<div class="text-xs sm:text-sm font-extrabold text-slate-900">${escapeHtml(f.title)}</div>` +
        `<div class="text-xs text-slate-600"><strong>Bukti:</strong> ${escapeHtml(f.evidence)}</div>` +
        `<div class="text-xs text-teal-900 bg-teal-50/70 border border-teal-200/80 rounded-xl px-3 py-2"><strong>Tindak Lanjut:</strong> ${escapeHtml(f.action)}</div>` +
        '</div>';
    }).join('');

  // Peluang CDI terdeteksi otomatis pada berkas ini
  const cdiOps = result.cdiOpportunities || [];
  const cdiSectionHtml = cdiOps.length > 0
    ? '<div class="print-card p-4 rounded-2xl bg-teal-50/60 border border-teal-200 space-y-2">' +
      `<div class="text-xs font-extrabold text-teal-900">Peluang CDI / Undercoding Terdeteksi (${cdiOps.length} Poin)</div>` +
      cdiOps.map((c) =>
        `<div class="p-2.5 rounded-xl bg-white border border-teal-200 text-xs space-y-1">` +
        `<div class="flex items-center justify-between gap-2"><strong class="text-teal-900">${escapeHtml(c.code)} — ${escapeHtml(c.name)}</strong><span class="px-2 py-0.5 rounded-full bg-teal-100 text-teal-800 text-[10px] font-bold">${escapeHtml(c.severityImpact)}</span></div>` +
        `<div class="text-[11px] text-slate-600">${escapeHtml(c.query)}</div>` +
        '</div>'
      ).join('') +
      '</div>'
    : '';

  // Checklist per peran + Tombol WA
  const roles = ['DPJP', 'Koder RS', 'Farmasi/Kasir', 'Admisi/SIMRS'];
  const waBtnsHtml = roles.map((r) => {
    const cnt = (result.roleChecklist[r] || []).length;
    const btnCls = cnt > 0
      ? 'bg-emerald-50 hover:bg-emerald-100 border-emerald-300 text-emerald-900'
      : 'bg-slate-50 hover:bg-slate-100 border-slate-200 text-slate-600';
    return `<button type="button" data-wa-role="${r}" class="btn-wa-role px-3 py-2 rounded-xl border text-xs font-bold flex items-center justify-between gap-2 ${btnCls}">` +
      `<span>Salin WA ${r}</span><span class="px-1.5 py-0.5 rounded-full bg-white text-[10px] font-extrabold">${cnt}</span></button>`;
  }).join('');

  // Saran ICD / Draf Resume dari Gemini
  const extraAiHtml = ((result.icdSuggestions && result.icdSuggestions.length) || result.draftResume)
    ? '<div class="print-card p-4 rounded-2xl bg-indigo-50/50 border border-indigo-200 space-y-2">' +
      '<div class="text-xs font-extrabold text-indigo-900">Saran Kode ICD &amp; Draf Klarifikasi AI</div>' +
      (result.icdSuggestions && result.icdSuggestions.length
        ? '<ul class="list-disc pl-5 text-xs text-indigo-900 space-y-1">' + result.icdSuggestions.map((s) => `<li>${escapeHtml(s)}</li>`).join('') + '</ul>'
        : '') +
      (result.draftResume
        ? `<pre class="p-3 rounded-xl bg-white border border-indigo-200 text-[11px] font-mono-code whitespace-pre-wrap text-slate-800">${escapeHtml(result.draftResume)}</pre>`
        : '') +
      '</div>'
    : '';

  return baselineHtml +
    `<div class="print-card p-5 rounded-2xl border ${bannerCls} space-y-3">` +
    '<div class="flex flex-wrap items-start justify-between gap-3">' +
    '<div>' +
    `<div class="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white/80 border border-slate-200 text-[10px] font-bold text-slate-700 mb-1.5">${escapeHtml(result.modelLabel)}</div>` +
    `<h3 class="text-base sm:text-lg font-extrabold">${escapeHtml(result.status)}</h3>` +
    '</div>' +
    '<div class="flex items-center gap-2">' +
    `<span class="px-3 py-1.5 rounded-xl text-xs font-extrabold ${scoreBadgeCls}">Risiko ${result.riskScore}/100</span>` +
    (result.mode === 'offline' ? '<button type="button" id="btnOpenApiFromBanner" class="no-print px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold">Aktifkan Gemini AI</button>' : '') +
    '</div>' +
    '</div>' +
    `<p class="text-xs sm:text-sm leading-relaxed">${escapeHtml(result.executiveSummary)}</p>` +
    '<div class="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">' +
    `<div class="p-2.5 rounded-xl bg-white/85 border border-slate-200/80"><div class="text-[10px] text-slate-500">Temuan BAK</div><div class="text-sm font-extrabold text-slate-900">${result.findings.length} Poin</div></div>` +
    `<div class="p-2.5 rounded-xl bg-white/85 border border-slate-200/80"><div class="text-[10px] text-slate-500">Nomor SEP</div><div class="text-sm font-extrabold text-slate-900">${(result.parsed && result.parsed.seps ? result.parsed.seps.length : 0)} Terbaca</div></div>` +
    `<div class="p-2.5 rounded-xl bg-white/85 border border-slate-200/80"><div class="text-[10px] text-slate-500">No. RM</div><div class="text-xs font-mono-code font-bold text-slate-900 truncate">${escapeHtml((result.parsed && result.parsed.rm) || '-')}</div></div>` +
    `<div class="p-2.5 rounded-xl bg-white/85 border border-slate-200/80"><div class="text-[10px] text-slate-500">Estimasi Tagihan</div><div class="text-xs font-extrabold text-slate-900">${result.parsed && result.parsed.grandTotal ? formatRupiah(result.parsed.grandTotal) : '-'}</div></div>` +
    '</div>' +
    '<div class="no-print flex flex-wrap gap-2 pt-1">' +
    '<button type="button" id="btnCopyMarkdown" class="px-3 py-1.5 rounded-xl bg-white hover:bg-slate-100 border border-slate-300 text-xs font-bold text-slate-800">Salin Laporan (MD)</button>' +
    '<button type="button" id="btnCopyAiPrompt" class="px-3 py-1.5 rounded-xl bg-white hover:bg-slate-100 border border-slate-300 text-xs font-bold text-slate-800">Salin Prompt AI (Sensor PII)</button>' +
    '<button type="button" id="btnPrintReport" class="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold">Cetak / Simpan PDF</button>' +
    '</div>' +
    '</div>' +

    inacbgHtml +

    '<div class="print-card bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">' +
    '<div class="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">' +
    '<h4 class="text-xs font-extrabold text-slate-900">Tabel Rekonsiliasi Lintas-Halaman</h4>' +
    '<span class="text-[10px] text-slate-500">SEP • Resume Pulang • Tagihan • Laporan Operasi</span>' +
    '</div>' +
    '<div class="overflow-x-auto"><table class="w-full text-left text-xs">' +
    '<thead class="bg-slate-50/70 text-[10px] uppercase text-slate-500"><tr><th class="py-2 px-3">Parameter</th><th class="py-2 px-3">Sumber A</th><th class="py-2 px-3">Sumber B</th><th class="py-2 px-3">Status</th></tr></thead>' +
    `<tbody>${reconRowsHtml}</tbody>` +
    '</table></div>' +
    '</div>' +

    '<div class="space-y-2.5">' +
    '<div class="flex items-center justify-between"><h4 class="text-xs font-extrabold uppercase tracking-wider text-slate-600">Bedah Temuan Prioritas &amp; Kalibrasi Pilot</h4></div>' +
    findingsHtml +
    '</div>' +

    cdiSectionHtml +
    extraAiHtml +

    '<div class="no-print p-4 rounded-2xl bg-white border border-slate-200 shadow-sm space-y-2.5">' +
    '<div class="text-xs font-extrabold text-slate-900">Salin Query WhatsApp Cepat per Peran (No. RM Disamarkan)</div>' +
    `<div class="grid grid-cols-1 sm:grid-cols-2 gap-2">${waBtnsHtml}</div>` +
    '</div>' +

    '<div class="no-print p-4 rounded-2xl bg-amber-50/60 border border-amber-200 space-y-2">' +
    '<div class="text-xs font-extrabold text-amber-900">+ Catatan Pola Pending Terlewat (Usulan Aturan BAK R53+)</div>' +
    '<div class="flex flex-col sm:flex-row gap-2">' +
    '<input id="inputMissedNote" type="text" placeholder="Tulis pola pending yang tidak tertangkap sistem pada berkas ini..." class="flex-1 px-3 py-2 rounded-xl border border-amber-300 bg-white text-xs" />' +
    '<button type="button" id="btnAddMissedLog" class="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold">Simpan ke Log Pilot</button>' +
    '</div>' +
    '</div>';
}
