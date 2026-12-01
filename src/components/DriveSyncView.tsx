import React, { useState } from 'react';
import type { User } from 'firebase/auth';
import { CheckCircle2, Cloud, LogOut, RefreshCw } from 'lucide-react';
import type { DriveSyncLog, Ingredient, StoreSettings, Transaction } from '../types.ts';

interface DriveSyncViewProps {
  driveUser: User | null;
  needsDriveAuth: boolean;
  isSyncing: boolean;
  settings: StoreSettings;
  driveLogs: DriveSyncLog[];
  transactions: Transaction[];
  ingredients: Ingredient[];
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onToggleAutoSync: (enabled: boolean) => Promise<void>;
  onRequestManualSync: () => void;
}

export const DriveSyncView: React.FC<DriveSyncViewProps> = ({
  driveUser,
  needsDriveAuth,
  isSyncing,
  settings,
  driveLogs,
  transactions,
  ingredients,
  onSignIn,
  onSignOut,
  onToggleAutoSync,
  onRequestManualSync,
}) => {
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [confirmAutoModal, setConfirmAutoModal] = useState(false);

  const handleGoogleLogin = async () => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      await onSignIn();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Gagal menghubungkan akun Google.');
    } finally {
      setAuthLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900">
          Auto Sinkron Google Drive
        </h1>
        <p className="text-sm text-slate-600">
          Cadangkan otomatis data transaksi penjualan dan stok bahan baku ke folder{' '}
          <span className="font-mono text-slate-800">KasirNusa Backup</span> di Google Drive Anda.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 liquid-glass rounded-2xl p-6 space-y-5">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-slate-900 text-white flex items-center justify-center">
                <Cloud className="w-5 h-5" />
              </div>
              <div>
                <h2 className="font-display font-bold text-base text-slate-900">
                  Koneksi Akun Google Drive
                </h2>
                <p className="text-xs text-slate-500">
                  {needsDriveAuth || !driveUser
                    ? 'Belum terhubung dengan sesi Google Drive'
                    : `Terhubung sebagai ${driveUser.email || driveUser.displayName}`}
                </p>
              </div>
            </div>

            {driveUser && !needsDriveAuth && (
              <button
                type="button"
                onClick={onSignOut}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <LogOut className="w-3.5 h-3.5" />
                Putuskan
              </button>
            )}
          </div>

          {authError && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
              {authError}
            </div>
          )}

          {needsDriveAuth || !driveUser ? (
            <div className="space-y-3 pt-2">
              <p className="text-xs text-slate-600 leading-relaxed">
                Masuk dengan akun Google Anda untuk mengizinkan aplikasi membuat dan memperbarui
                berkas cadangan penjualan serta stok bahan di Google Drive.
              </p>
              <button
                type="button"
                onClick={handleGoogleLogin}
                disabled={authLoading}
                className="inline-flex items-center gap-3 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 shadow-xs hover:bg-slate-50 disabled:opacity-60 transition-colors"
              >
                <svg className="w-5 h-5" viewBox="0 0 48 48" aria-hidden="true">
                  <path
                    fill="#EA4335"
                    d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                  />
                  <path
                    fill="#4285F4"
                    d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                  />
                  <path
                    fill="#34A853"
                    d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                  />
                </svg>
                <span>{authLoading ? 'Menghubungkan...' : 'Sign in with Google'}</span>
              </button>
            </div>
          ) : (
            <div className="space-y-4 pt-2 border-t border-slate-100">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <div className="text-sm font-semibold text-slate-900">
                    Auto Sinkron Setelah Transaksi
                  </div>
                  <div className="text-xs text-slate-500">
                    Memperbarui berkas Drive otomatis setiap transaksi selesai atau stok berubah.
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.autoSyncDrive}
                  onClick={() => {
                    if (!settings.autoSyncDrive) {
                      setConfirmAutoModal(true);
                    } else {
                      onToggleAutoSync(false);
                    }
                  }}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    settings.autoSyncDrive
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-200 text-slate-700'
                  }`}
                >
                  {settings.autoSyncDrive ? 'Aktif' : 'Nonaktif'}
                </button>
              </div>

              <div className="rounded-lg bg-slate-50 border border-slate-200 p-3.5 text-xs space-y-1">
                <div className="font-semibold text-slate-800">Berkas Tujuan di Google Drive:</div>
                <div className="font-mono text-slate-600">
                  · penjualan-kasir.json ({transactions.length} transaksi)
                </div>
                <div className="font-mono text-slate-600">
                  · stok-bahan.json ({ingredients.length} bahan baku)
                </div>
                <div className="font-mono text-slate-600">· ringkasan-penjualan.csv</div>
              </div>

              <div className="flex items-center justify-between gap-3">
                <div className="text-xs text-slate-500">
                  Sinkron terakhir:{' '}
                  <span className="font-mono text-slate-700">
                    {settings.lastDriveSyncAt
                      ? new Date(settings.lastDriveSyncAt).toLocaleString('id-ID')
                      : 'Belum pernah'}
                  </span>
                </div>

                <button
                  type="button"
                  disabled={isSyncing}
                  onClick={onRequestManualSync}
                  className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60 whitespace-nowrap"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                  {isSyncing ? 'Menyinkronkan...' : 'Sinkronkan Sekarang'}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Sync Logs */}
        <div className="lg:col-span-6 liquid-glass rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200">
            <h2 className="font-display font-bold text-base text-slate-900">
              Riwayat Sinkronisasi Google Drive
            </h2>
          </div>
          <div className="divide-y divide-slate-100">
            {driveLogs.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                Belum ada aktivitas sinkronisasi ke Google Drive.
              </div>
            ) : (
              driveLogs.map((log) => (
                <div key={log.id} className="p-4 flex items-start justify-between gap-3 text-xs">
                  <div className="space-y-1">
                    <div className="flex items-center gap-1.5 font-semibold text-slate-900">
                      <CheckCircle2
                        className={`w-3.5 h-3.5 ${
                          log.status === 'success' ? 'text-emerald-600' : 'text-red-600'
                        }`}
                      />
                      <span>{log.status === 'success' ? 'Sinkron Berhasil' : 'Sinkron Gagal'}</span>
                    </div>
                    <div className="text-slate-600">{log.message}</div>
                    {log.filesSynced.length > 0 && (
                      <div className="font-mono text-[11px] text-slate-500">
                        {log.filesSynced.join(' · ')}
                      </div>
                    )}
                  </div>
                  <div className="font-mono text-[11px] text-slate-500 shrink-0 tabular-nums">
                    {new Date(log.syncedAt).toLocaleString('id-ID')}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Confirmation Modal for Enabling Auto Sync */}
      {confirmAutoModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl liquid-glass-strong p-6 space-y-4">
            <h3 className="font-display text-lg font-bold text-slate-900">
              Aktifkan Auto Sinkron Google Drive?
            </h3>
            <p className="text-sm text-slate-600">
              Aplikasi akan membuat dan memperbarui file <strong>penjualan-kasir.json</strong>,{' '}
              <strong>stok-bahan.json</strong>, dan <strong>ringkasan-penjualan.csv</strong> di
              folder <strong>KasirNusa Backup</strong> setiap kali transaksi baru tercatat.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmAutoModal(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={async () => {
                  await onToggleAutoSync(true);
                  setConfirmAutoModal(false);
                }}
                className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                Konfirmasi &amp; Aktifkan
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
