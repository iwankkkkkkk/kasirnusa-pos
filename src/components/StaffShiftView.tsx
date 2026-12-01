import React, { useState } from 'react';
import { Clock, Plus, UserCheck, Users } from 'lucide-react';
import type { ShiftRecord, UserAccount, UserRole } from '../types.ts';
import { calculateShiftReconciliation, formatIDR } from '../utils/posCalculations.ts';

interface StaffShiftViewProps {
  currentUser: UserAccount;
  users: UserAccount[];
  shifts: ShiftRecord[];
  activeShift: ShiftRecord | null;
  authToken: string;
  onShiftChanged: (activeShift: ShiftRecord | null, shifts: ShiftRecord[]) => void;
  onUsersChanged: (users: UserAccount[]) => void;
}

export const StaffShiftView: React.FC<StaffShiftViewProps> = ({
  currentUser,
  users,
  shifts,
  activeShift,
  authToken,
  onShiftChanged,
  onUsersChanged,
}) => {
  const isOwner = currentUser.role === 'pemilik';
  const [openingCash, setOpeningCash] = useState(300000);
  const [actualCash, setActualCash] = useState(0);
  const [shiftNotes, setShiftNotes] = useState('');
  const [closeModalOpen, setCloseModalOpen] = useState(false);
  const [shiftLoading, setShiftLoading] = useState(false);

  // Add Staff form
  const [newUsername, setNewUsername] = useState('');
  const [newFullName, setNewFullName] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('kasir');
  const [newPassword, setNewPassword] = useState('');
  const [staffError, setStaffError] = useState<string | null>(null);
  const [staffSuccess, setStaffSuccess] = useState<string | null>(null);

  const handleOpenShift = async (e: React.FormEvent) => {
    e.preventDefault();
    setShiftLoading(true);
    try {
      const res = await fetch('/api/shifts/open', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ openingCash: Number(openingCash) || 0 }),
      });
      const data = await res.json();
      if (res.ok) {
        onShiftChanged(data.shift, data.shifts);
      }
    } finally {
      setShiftLoading(false);
    }
  };

  const handleCloseShift = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeShift) return;
    setShiftLoading(true);
    try {
      const res = await fetch('/api/shifts/close', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          shiftId: activeShift.id,
          actualCash: Number(actualCash) || 0,
          notes: shiftNotes,
        }),
      });
      const data = await res.json();
      if (res.ok) {
        onShiftChanged(null, data.shifts);
        setCloseModalOpen(false);
        setShiftNotes('');
      }
    } finally {
      setShiftLoading(false);
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setStaffError(null);
    setStaffSuccess(null);
    try {
      const res = await fetch('/api/users', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          username: newUsername.trim(),
          fullName: newFullName.trim(),
          role: newRole,
          password: newPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal menambah karyawan.');
      onUsersChanged([data.user, ...users]);
      setNewUsername('');
      setNewFullName('');
      setNewPassword('');
      setStaffSuccess(`Akun karyawan ${data.user.fullName} berhasil dibuat.`);
    } catch (err) {
      setStaffError(err instanceof Error ? err.message : 'Gagal menambah karyawan.');
    }
  };

  const handleToggleActive = async (u: UserAccount) => {
    if (u.id === currentUser.id) return;
    const res = await fetch(`/api/users/${u.id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({ active: !u.active }),
    });
    const data = await res.json();
    if (res.ok) {
      onUsersChanged(users.map((item) => (item.id === u.id ? data.user : item)));
    }
  };

  const activeReconciliation = activeShift
    ? calculateShiftReconciliation(activeShift, actualCash)
    : null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900">
          Manajemen Karyawan &amp; Shift Kasir
        </h1>
        <p className="text-sm text-slate-600">
          Catat jam kerja kasir, kelola modal awal, rekap kas per shift, serta atur hak akses peran
          Pemilik dan Kasir.
        </p>
      </div>

      {/* Active Shift Card */}
      <div className="liquid-glass rounded-2xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-slate-900 text-white flex items-center justify-center">
              <Clock className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900">
                {activeShift ? 'Shift Sedang Berjalan' : 'Buka Shift Baru'}
              </h2>
              <p className="text-xs text-slate-500">
                {activeShift
                  ? `Kasir: ${activeShift.userName} · Masuk ${new Date(activeShift.clockInAt).toLocaleString('id-ID')}`
                  : `Masuk sebagai ${currentUser.fullName} (${currentUser.role})`}
              </p>
            </div>
          </div>

          {activeShift && (
            <button
              type="button"
              onClick={() => {
                setActualCash(activeShift.expectedCash);
                setCloseModalOpen(true);
              }}
              className="rounded-lg bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
            >
              Tutup Shift &amp; Rekap Kas
            </button>
          )}
        </div>

        {activeShift ? (
          <div className="mt-5 grid grid-cols-2 sm:grid-cols-4 gap-4 pt-4 border-t border-slate-100">
            <div>
              <div className="text-xs text-slate-500">Modal Awal Laci</div>
              <div className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums">
                {formatIDR(activeShift.openingCash)}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Penjualan Tunai</div>
              <div className="mt-1 font-mono text-lg font-bold text-emerald-700 tabular-nums">
                {formatIDR(activeShift.cashSales)}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Penjualan Non-Tunai</div>
              <div className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums">
                {formatIDR(activeShift.nonCashSales)}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500">Kas Laci Seharusnya</div>
              <div className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums">
                {formatIDR(activeShift.expectedCash)}
              </div>
            </div>
          </div>
        ) : (
          <form onSubmit={handleOpenShift} className="mt-5 flex flex-wrap items-end gap-3 pt-4 border-t border-slate-100">
            <div>
              <label
                htmlFor="opening-cash-input"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Modal Awal Kasir (Rp)
              </label>
              <input
                id="opening-cash-input"
                type="number"
                min={0}
                required
                value={openingCash}
                onChange={(e) => setOpeningCash(Number(e.target.value))}
                className="w-56 rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums"
              />
            </div>
            <button
              type="submit"
              disabled={shiftLoading}
              className="rounded-lg bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60 whitespace-nowrap"
            >
              {shiftLoading ? 'Membuka...' : 'Mulai Shift Sekarang'}
            </button>
          </form>
        )}
      </div>

      {/* Shift History */}
      <div className="liquid-glass rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h2 className="font-display font-bold text-base text-slate-900">
            Riwayat Jam Kerja &amp; Rekap Shift
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <th className="py-3 px-4">Karyawan</th>
                <th className="py-3 px-4">Jam Masuk / Keluar</th>
                <th className="py-3 px-4 text-right">Modal Awal</th>
                <th className="py-3 px-4 text-right">Tunai</th>
                <th className="py-3 px-4 text-right">Non-Tunai</th>
                <th className="py-3 px-4 text-right">Kas Aktual</th>
                <th className="py-3 px-4 text-right">Selisih</th>
                <th className="py-3 px-4">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {shifts.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-6 text-center text-slate-500">
                    Belum ada riwayat shift tercatat.
                  </td>
                </tr>
              ) : (
                shifts.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-semibold text-slate-900">{s.userName}</td>
                    <td className="py-3 px-4 font-mono text-slate-600 tabular-nums">
                      <div>Masuk: {new Date(s.clockInAt).toLocaleString('id-ID')}</div>
                      {s.clockOutAt && (
                        <div>Keluar: {new Date(s.clockOutAt).toLocaleString('id-ID')}</div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {formatIDR(s.openingCash)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {formatIDR(s.cashSales)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {formatIDR(s.nonCashSales)}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {s.actualCash !== null ? formatIDR(s.actualCash) : '-'}
                    </td>
                    <td
                      className={`py-3 px-4 text-right font-mono font-semibold tabular-nums ${
                        s.variance !== null && s.variance < 0
                          ? 'text-red-600'
                          : s.variance !== null && s.variance > 0
                            ? 'text-emerald-700'
                            : 'text-slate-700'
                      }`}
                    >
                      {s.variance !== null ? formatIDR(s.variance) : '-'}
                    </td>
                    <td className="py-3 px-4 font-medium">
                      <span className={s.status === 'open' ? 'text-emerald-700' : 'text-slate-600'}>
                        {s.status === 'open' ? 'Aktif' : 'Selesai'}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Staff Management (Owner Only) */}
      {isOwner && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 liquid-glass rounded-2xl p-5">
            <div className="flex items-center gap-2 mb-4">
              <Plus className="w-4 h-4 text-emerald-600" />
              <h2 className="font-display font-bold text-base text-slate-900">
                Tambah Akun Karyawan
              </h2>
            </div>

            {staffError && (
              <div className="mb-3 rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
                {staffError}
              </div>
            )}
            {staffSuccess && (
              <div className="mb-3 rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-800">
                {staffSuccess}
              </div>
            )}

            <form onSubmit={handleCreateUser} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nama Lengkap
                </label>
                <input
                  type="text"
                  required
                  value={newFullName}
                  onChange={(e) => setNewFullName(e.target.value)}
                  placeholder="Contoh: Raka Pratama"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Username</label>
                <input
                  type="text"
                  required
                  value={newUsername}
                  onChange={(e) => setNewUsername(e.target.value)}
                  placeholder="kasir_raka"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Peran</label>
                  <select
                    value={newRole}
                    onChange={(e) => setNewRole(e.target.value as UserRole)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="kasir">Kasir</option>
                    <option value="pemilik">Pemilik</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Kata Sandi</label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Min. 6 karakter"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <button
                type="submit"
                className="w-full rounded-lg bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800"
              >
                Simpan Akun Karyawan
              </button>
            </form>
          </div>

          <div className="lg:col-span-7 liquid-glass rounded-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center gap-2">
              <Users className="w-4 h-4 text-slate-700" />
              <h2 className="font-display font-bold text-base text-slate-900">
                Daftar Pengguna &amp; Hak Akses
              </h2>
            </div>
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <th className="py-3 px-4">Nama &amp; Username</th>
                  <th className="py-3 px-4">Peran</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.map((u) => (
                  <tr key={u.id}>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-slate-900">{u.fullName}</div>
                      <div className="font-mono text-[11px] text-slate-500">@{u.username}</div>
                    </td>
                    <td className="py-3 px-4 capitalize font-medium text-slate-700">{u.role}</td>
                    <td className="py-3 px-4">
                      <span className={u.active ? 'text-emerald-700 font-medium' : 'text-slate-400'}>
                        {u.active ? 'Aktif' : 'Nonaktif'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      {u.id !== currentUser.id ? (
                        <button
                          type="button"
                          onClick={() => handleToggleActive(u)}
                          className="text-xs font-semibold text-slate-700 hover:text-slate-900"
                        >
                          {u.active ? 'Nonaktifkan' : 'Aktifkan'}
                        </button>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                          <UserCheck className="w-3.5 h-3.5" /> Anda
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Close Shift Modal */}
      {closeModalOpen && activeShift && activeReconciliation && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl liquid-glass-strong p-6 space-y-4">
            <h3 className="font-display text-lg font-bold text-slate-900">
              Tutup Shift &amp; Rekap Kas
            </h3>
            <form onSubmit={handleCloseShift} className="mt-4 space-y-3 text-sm">
              <div className="rounded-lg bg-slate-50 border border-slate-200 p-3.5 space-y-1.5 text-xs tabular-nums">
                <div className="flex justify-between">
                  <span className="text-slate-600">Modal Awal</span>
                  <span className="font-mono font-semibold">{formatIDR(activeShift.openingCash)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Penjualan Tunai</span>
                  <span className="font-mono font-semibold">{formatIDR(activeShift.cashSales)}</span>
                </div>
                <div className="flex justify-between border-t border-slate-200 pt-1.5 font-bold text-slate-900">
                  <span>Kas Seharusnya di Laci</span>
                  <span className="font-mono">{formatIDR(activeReconciliation.expectedCash)}</span>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Hitung Kas Aktual di Laci (Rp)
                </label>
                <input
                  type="number"
                  required
                  min={0}
                  value={actualCash}
                  onChange={(e) => setActualCash(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm tabular-nums"
                />
              </div>

              <div className="flex justify-between text-xs font-semibold tabular-nums">
                <span>Selisih Kas</span>
                <span
                  className={`font-mono ${
                    activeReconciliation.variance < 0
                      ? 'text-red-600'
                      : activeReconciliation.variance > 0
                        ? 'text-emerald-700'
                        : 'text-slate-900'
                  }`}
                >
                  {formatIDR(activeReconciliation.variance)}
                </span>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Catatan Shift (Opsional)
                </label>
                <textarea
                  rows={2}
                  value={shiftNotes}
                  onChange={(e) => setShiftNotes(e.target.value)}
                  placeholder="Catatan serah terima shift..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setCloseModalOpen(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={shiftLoading}
                  className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  {shiftLoading ? 'Menyimpan...' : 'Selesaikan & Tutup Shift'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
