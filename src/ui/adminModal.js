import { apiClient } from '../core/apiClient.js';
import { escapeHtml } from '../core/utils.js';

export function setupAdminModal({ byId, toggleEl, showToast }) {
  async function refreshAdminPanel() {
    try {
      const [{ users }, { logs }] = await Promise.all([
        apiClient.listUsers(),
        apiClient.listAuditTrail()
      ]);

      const usersEl = byId('adminUsersList');
      usersEl.innerHTML = users.map((u) => {
        const badgeCls = u.active ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800';
        return '<div class="p-3 rounded-xl border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">' +
          '<div>' +
          `<span class="font-extrabold text-slate-900">${escapeHtml(u.full_name)}</span> ` +
          `<span class="font-mono-code text-slate-500">(@${escapeHtml(u.username)})</span> ` +
          `<span class="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-800 text-[10px] font-bold uppercase">${escapeHtml(u.role)}</span> ` +
          `<span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${badgeCls}">${u.active ? 'Aktif' : 'Nonaktif'}</span>` +
          '</div>' +
          `<button type="button" data-uid="${u.id}" data-next-active="${u.active ? '0' : '1'}" class="btn-toggle-user px-2.5 py-1 rounded-lg border text-[11px] font-bold ${u.active ? 'bg-rose-50 border-rose-200 text-rose-700' : 'bg-emerald-50 border-emerald-200 text-emerald-700'}">${u.active ? 'Nonaktifkan' : 'Aktifkan'}</button>` +
          '</div>';
      }).join('');

      usersEl.querySelectorAll('.btn-toggle-user').forEach((btn) => {
        btn.addEventListener('click', async () => {
          try {
            await apiClient.toggleUser(btn.getAttribute('data-uid'), btn.getAttribute('data-next-active') === '1');
            showToast('Status pengguna diperbarui.');
            refreshAdminPanel();
          } catch (err) {
            showToast(err.message, 'err');
          }
        });
      });

      const logsEl = byId('adminAuditTrailList');
      logsEl.innerHTML = logs.length === 0
        ? '<div class="text-xs text-slate-500">Belum ada log aktivitas.</div>'
        : logs.map((l) =>
          '<div class="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-[11px] flex flex-wrap items-center justify-between gap-2">' +
          `<div><span class="font-mono-code font-bold text-slate-900">${escapeHtml(l.action)}</span> • <strong>${escapeHtml(l.username)}</strong> — ${escapeHtml(l.detail || '-')}</div>` +
          `<span class="text-[10px] text-slate-500 font-mono-code">${escapeHtml(l.created_at)}</span>` +
          '</div>'
        ).join('');
    } catch (err) {
      showToast('Gagal memuat data Admin RS: ' + err.message, 'err');
    }
  }

  byId('btnOpenAdminModal').addEventListener('click', () => {
    toggleEl('adminModal', true);
    refreshAdminPanel();
  });
  byId('btnCloseAdminModal').addEventListener('click', () => toggleEl('adminModal', false));

  byId('adminCreateUserForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await apiClient.createUser({
        username: byId('adminNewUsername').value.trim(),
        fullName: byId('adminNewFullName').value.trim(),
        role: byId('adminNewRole').value,
        password: byId('adminNewPassword').value
      });
      byId('adminCreateUserForm').reset();
      showToast('Akun pengguna RS berhasil dibuat.');
      refreshAdminPanel();
    } catch (err) {
      showToast(err.message, 'err');
    }
  });
}
