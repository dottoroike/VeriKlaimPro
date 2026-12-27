import { formatRupiah, maskRmForWa } from './utils.js';

export function buildRoleWaQuery(role, result, payload, auditorName) {
  const rmMasked = maskRmForWa(result.parsed && result.parsed.rm);
  const items = (result.roleChecklist && result.roleChecklist[role]) || [];
  const greeting = role === 'DPJP'
    ? "Assalamu'alaikum dok, izin konfirmasi berkas pra-VEDIKA"
    : `Halo tim ${role}, izin koordinasi berkas pra-VEDIKA`;
  const body = items.length
    ? items.map((it, i) => `${i + 1}. ${it}`).join('\n')
    : 'Mohon bantu verifikasi kelengkapan berkas klaim agar siap kirim VEDIKA.';
  return `${greeting} (RM ${rmMasked}, ${payload.fileName || payload.service}):\n${body}\n\nMohon arahan/revisinya sebelum batas kirim klaim. Terima kasih. — ${auditorName}`;
}

export function buildMarkdownReport(result, payload, auditorName) {
  const lines = [
    '# Laporan Verifikasi Mandiri Internal RS — VeriKlaimPro v5.0',
    `- **Pemeriksa:** ${auditorName}`,
    `- **Berkas:** ${payload.fileName || 'Input Teks Manual'}`,
    `- **Mode Mesin:** ${result.modelLabel}`,
    `- **Status:** ${result.status} (Skor Risiko: ${result.riskScore}/100)`,
    ''
  ];

  if (result.inacbg) {
    lines.push(
      '## Ringkasan Finansial INA-CBG vs Billing SIMRS',
      `- **Estimasi Grup INA-CBG:** ${result.inacbg.cbgCode} (${result.inacbg.groupName})`,
      `- **Estimasi Tarif INA-CBG:** ${formatRupiah(result.inacbg.estimatedTariff)}`,
      `- **Tagihan SIMRS:** ${result.inacbg.billing ? formatRupiah(result.inacbg.billing) : '-'}`,
      `- **Status Finansial:** ${result.inacbg.financialStatus}`,
      result.inacbg.cdiPotentialGain > 0
        ? `- **Potensi Kenaikan Tarif CDI:** +${formatRupiah(result.inacbg.cdiPotentialGain)} (${result.inacbg.cbgCode} -> ${result.inacbg.potentialCbgCode})`
        : '',
      ''
    );
  }

  lines.push(
    '## Ringkasan Eksekutif',
    result.executiveSummary,
    '',
    '## Tabel Rekonsiliasi Lintas-Halaman',
    '| Parameter | Sumber A | Sumber B | Status |',
    '| :--- | :--- | :--- | :--- |'
  );
  (result.reconciliation || []).forEach((r) => {
    lines.push(`| ${r.field || '-'} | ${r.sourceA || '-'} | ${r.sourceB || '-'} | ${r.status || '-'} |`);
  });

  lines.push('', '## Daftar Temuan Prioritas');
  if (!result.findings.length) {
    lines.push('- Tidak ada temuan pelanggaran.');
  } else {
    result.findings.forEach((f, i) => {
      lines.push(`${i + 1}. **[${f.ruleCode} • ${f.severity}] ${f.title}** (${f.role})${f.page ? ' — Hal. ' + f.page : ''}`);
      lines.push(`   - *Bukti:* ${f.evidence}`);
      lines.push(`   - *Tindak Lanjut:* ${f.action}`);
    });
  }
  return lines.filter((l) => l !== '').join('\n');
}

export function downloadCsv(filename, rows) {
  const csv = '\uFEFF' + rows
    .map((r) => r.map((c) => `"${String(c == null ? '' : c).replace(/"/g, '""')}"`).join(','))
    .join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
