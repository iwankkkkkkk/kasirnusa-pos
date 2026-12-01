import React, { useState } from 'react';
import { Lock, ShieldCheck, Store, User } from 'lucide-react';
import type { UserAccount } from '../types.ts';

interface AuthScreenProps {
  setupRequired: boolean;
  initialStoreName: string;
  onAuthenticated: (token: string, user: UserAccount) => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  setupRequired,
  initialStoreName,
  onAuthenticated,
}) => {
  const [username, setUsername] = useState('');
  const [fullName, setFullName] = useState('');
  const [storeName, setStoreName] = useState(initialStoreName || 'Kopi & Dapur Nusantara');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (setupRequired) {
      if (password !== confirmPassword) {
        setError('Konfirmasi kata sandi tidak cocok.');
        return;
      }
      if (password.length < 6) {
        setError('Kata sandi minimal 6 karakter.');
        return;
      }
    }

    setLoading(true);
    try {
      const endpoint = setupRequired ? '/api/auth/setup' : '/api/auth/login';
      const payload = setupRequired
        ? { username: username.trim(), fullName: fullName.trim(), storeName: storeName.trim(), password }
        : { username: username.trim(), password };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Gagal memproses otentikasi.');
        return;
      }
      onAuthenticated(data.token, data.user);
    } catch {
      setError('Tidak dapat terhubung ke server. Periksa koneksi Anda.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen liquid-canvas flex items-center justify-center p-4 lg:p-8">
      <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 liquid-glass-strong rounded-3xl overflow-hidden">
        <div className="lg:col-span-5 bg-slate-900/90 backdrop-blur-2xl text-slate-100 p-8 lg:p-10 flex flex-col justify-between border-b lg:border-b-0 lg:border-r border-white/20">
          <div>
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-600 flex items-center justify-center text-white font-bold text-lg">
                KN
              </div>
              <span className="font-display text-xl font-bold tracking-tight text-white">
                KasirNusa POS
              </span>
            </div>

            <h1 className="mt-8 font-display text-2xl lg:text-3xl font-bold leading-tight text-white">
              Sistem Kasir &amp; Inventori Terpadu
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-slate-300">
              Kelola transaksi cepat, pemotongan stok bahan baku otomatis, multi-pembayaran digital,
              rekap kas per shift, dan pencadangan Google Drive dalam satu terminal kasir.
            </p>
          </div>

          <div className="mt-10 space-y-3 border-t border-slate-800 pt-6 text-xs text-slate-300">
            <div className="flex items-center justify-between">
              <span>Mode Operasional</span>
              <span className="font-mono text-emerald-400">Online &amp; Offline PWA</span>
            </div>
            <div className="flex items-center justify-between">
              <span>Dukungan Cetak</span>
              <span className="font-mono text-slate-200">Thermal 58mm · USB · Bluetooth</span>
            </div>
            <div className="flex items-center justify-between">
              <span>Basis Data</span>
              <span className="font-mono text-slate-200">SQLite / MySQL cPanel</span>
            </div>
          </div>
        </div>

        <div className="lg:col-span-7 p-8 lg:p-12 flex flex-col justify-center">
          <div className="max-w-md w-full mx-auto">
            <div className="text-xs font-medium text-emerald-700 mb-1">
              {setupRequired ? 'Pengaturan Awal Toko' : 'Akses Terminal Kasir'}
            </div>
            <h2 className="font-display text-2xl font-bold text-slate-900">
              {setupRequired ? 'Buat Akun Pemilik Pertama' : 'Masuk dengan Akun Karyawan'}
            </h2>
            <p className="mt-1.5 text-sm text-slate-600">
              {setupRequired
                ? 'Daftarkan akun Pemilik untuk mengaktifkan kasir dan mengelola karyawan, stok, serta konfigurasi database.'
                : 'Masukkan username dan kata sandi Anda untuk memulai shift kasir atau membuka dashboard.'}
            </p>

            {error && (
              <div
                role="alert"
                className="mt-5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
              >
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              {setupRequired && (
                <>
                  <div>
                    <label
                      htmlFor="setup-store-name"
                      className="block text-sm font-medium text-slate-700 mb-1.5"
                    >
                      Nama Toko / Usaha
                    </label>
                    <div className="relative">
                      <Store className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                      <input
                        id="setup-store-name"
                        type="text"
                        required
                        value={storeName}
                        onChange={(e) => setStoreName(e.target.value)}
                        placeholder="Contoh: Kopi & Dapur Nusantara"
                        className="w-full rounded-xl border border-slate-300/75 bg-white/75 backdrop-blur-xs pl-10 pr-3.5 py-2.5 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="setup-fullname"
                      className="block text-sm font-medium text-slate-700 mb-1.5"
                    >
                      Nama Lengkap Pemilik
                    </label>
                    <input
                      id="setup-fullname"
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Masukkan nama pemilik"
                      className="w-full rounded-xl border border-slate-300/75 bg-white/75 backdrop-blur-xs px-3.5 py-2.5 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                    />
                  </div>
                </>
              )}

              <div>
                <label
                  htmlFor="auth-username"
                  className="block text-sm font-medium text-slate-700 mb-1.5"
                >
                  Username
                </label>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="auth-username"
                    type="text"
                    required
                    autoComplete="username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder={setupRequired ? 'Contoh: pemilik' : 'Masukkan username'}
                    className="w-full rounded-xl border border-slate-300/75 bg-white/75 backdrop-blur-xs pl-10 pr-3.5 py-2.5 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="auth-password"
                  className="block text-sm font-medium text-slate-700 mb-1.5"
                >
                  Kata Sandi
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="auth-password"
                    type="password"
                    required
                    autoComplete={setupRequired ? 'new-password' : 'current-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimal 6 karakter"
                    className="w-full rounded-xl border border-slate-300/75 bg-white/75 backdrop-blur-xs pl-10 pr-3.5 py-2.5 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                  />
                </div>
              </div>

              {setupRequired && (
                <div>
                  <label
                    htmlFor="setup-confirm-password"
                    className="block text-sm font-medium text-slate-700 mb-1.5"
                  >
                    Ulangi Kata Sandi
                  </label>
                  <div className="relative">
                    <ShieldCheck className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="setup-confirm-password"
                      type="password"
                      required
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Ulangi kata sandi"
                      className="w-full rounded-lg border border-slate-300 bg-white pl-10 pr-3.5 py-2.5 text-sm text-slate-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                    />
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full rounded-lg bg-emerald-600 px-4 py-3 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60 transition-colors"
              >
                {loading
                  ? 'Memproses...'
                  : setupRequired
                    ? 'Buat Akun Pemilik & Masuk'
                    : 'Masuk ke Aplikasi'}
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
};
