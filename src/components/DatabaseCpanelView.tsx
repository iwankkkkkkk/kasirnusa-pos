import React, { useEffect, useState } from 'react';
import { Database, Download, Server, ShieldCheck } from 'lucide-react';
import type { DatabaseConfigView, StoreSettings } from '../types.ts';

interface DatabaseCpanelViewProps {
  dbConfig: DatabaseConfigView | null;
  settings: StoreSettings;
  authToken: string;
  onConfigUpdated: (cfg: DatabaseConfigView) => void;
  onSettingsUpdated: (settings: StoreSettings) => void;
}

export const DatabaseCpanelView: React.FC<DatabaseCpanelViewProps> = ({
  dbConfig,
  settings,
  authToken,
  onConfigUpdated,
  onSettingsUpdated,
}) => {
  const [driver, setDriver] = useState<'sqlite' | 'mysql'>(dbConfig?.driver ?? 'sqlite');
  const [host, setHost] = useState(dbConfig?.host ?? 'localhost');
  const [port, setPort] = useState(dbConfig?.port ?? 3306);
  const [database, setDatabase] = useState(dbConfig?.database ?? 'kasirnusa_db');
  const [username, setUsername] = useState(dbConfig?.username ?? '');
  const [password, setPassword] = useState('');
  const [tablePrefix, setTablePrefix] = useState(dbConfig?.tablePrefix ?? 'kn_');

  const [storeName, setStoreName] = useState(settings.storeName);
  const [storeAddress, setStoreAddress] = useState(settings.storeAddress);
  const [storePhone, setStorePhone] = useState(settings.storePhone);
  const [taxRate, setTaxRate] = useState(settings.taxRate);
  const [receiptFooter, setReceiptFooter] = useState(settings.receiptFooter);

  const [statusMsg, setStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [storeMsg, setStoreMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [cpanelFiles, setCpanelFiles] = useState<{
    sqlSchema: string;
    envTemplate: string;
    passengerEntry: string;
    htaccess: string;
  } | null>(null);

  useEffect(() => {
    fetch('/api/db/cpanel-files', {
      headers: { Authorization: `Bearer ${authToken}` },
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data) setCpanelFiles(data);
      })
      .catch(() => {});
  }, [authToken]);

  const downloadTextFile = (filename: string, content: string) => {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSaveDbConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setStatusMsg(null);
    try {
      const res = await fetch('/api/db/config', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ driver, host, port, database, username, password, tablePrefix }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal menyimpan konfigurasi database.');
      onConfigUpdated(data.dbConfig);
      setPassword('');
      setStatusMsg({ ok: true, text: 'Konfigurasi database berhasil disimpan.' });

      const bundleRes = await fetch('/api/db/cpanel-files', {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (bundleRes.ok) setCpanelFiles(await bundleRes.json());
    } catch (err) {
      setStatusMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Gagal menyimpan konfigurasi.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleTestConnection = async () => {
    setBusy(true);
    setStatusMsg(null);
    try {
      const res = await fetch('/api/db/test', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ driver, host, port, database, username, password }),
      });
      const data = await res.json();
      setStatusMsg({ ok: Boolean(data.ok), text: data.message });
    } catch {
      setStatusMsg({ ok: false, text: 'Gagal menguji koneksi database.' });
    } finally {
      setBusy(false);
    }
  };

  const handleMigrateMysql = async () => {
    setBusy(true);
    setStatusMsg(null);
    try {
      const res = await fetch('/api/db/migrate', {
        method: 'POST',
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const data = await res.json();
      setStatusMsg({ ok: Boolean(data.ok), text: data.message });
    } catch {
      setStatusMsg({ ok: false, text: 'Gagal menjalankan migrasi skema MySQL.' });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveStoreSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setStoreMsg(null);
    const res = await fetch('/api/settings', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authToken}`,
      },
      body: JSON.stringify({
        storeName,
        storeAddress,
        storePhone,
        taxRate: Number(taxRate) || 0,
        receiptFooter,
      }),
    });
    const data = await res.json();
    if (res.ok) {
      onSettingsUpdated(data.settings);
      setStoreMsg('Profil toko & tarif pajak berhasil diperbarui.');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900">
          Konfigurasi Database, cPanel &amp; Profil Toko
        </h1>
        <p className="text-sm text-slate-600">
          Atur koneksi basis data SQLite atau MySQL/MariaDB cPanel, unduh berkas deployment
          cPanel, serta kelola identitas struk &amp; tarif pajak.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Database Configuration */}
        <div className="lg:col-span-7 liquid-glass rounded-2xl p-6 space-y-4">
          <div className="flex items-center gap-2.5">
            <Database className="w-5 h-5 text-emerald-600" />
            <h2 className="font-display font-bold text-base text-slate-900">
              Konfigurasi Basis Data (SQLite / MySQL cPanel)
            </h2>
          </div>

          {statusMsg && (
            <div
              className={`rounded-lg border px-3.5 py-2.5 text-xs ${
                statusMsg.ok
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-red-50 border-red-200 text-red-700'
              }`}
            >
              {statusMsg.text}
            </div>
          )}

          <form onSubmit={handleSaveDbConfig} className="space-y-4">
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setDriver('sqlite')}
                className={`rounded-lg border px-3.5 py-2.5 text-left text-xs font-semibold transition-colors ${
                  driver === 'sqlite'
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-slate-50 text-slate-700 border-slate-200'
                }`}
              >
                <div>SQLite Lokal (Bawaan)</div>
                <div className="font-normal opacity-75 mt-0.5">Tanpa server eksternal</div>
              </button>
              <button
                type="button"
                onClick={() => setDriver('mysql')}
                className={`rounded-lg border px-3.5 py-2.5 text-left text-xs font-semibold transition-colors ${
                  driver === 'mysql'
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-slate-50 text-slate-700 border-slate-200'
                }`}
              >
                <div>MySQL / MariaDB (cPanel)</div>
                <div className="font-normal opacity-75 mt-0.5">Hosting cPanel / VPS</div>
              </button>
            </div>

            {driver === 'mysql' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Host MySQL
                  </label>
                  <input
                    type="text"
                    value={host}
                    onChange={(e) => setHost(e.target.value)}
                    placeholder="localhost atau IP server"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Port</label>
                  <input
                    type="number"
                    value={port}
                    onChange={(e) => setPort(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Nama Database (cPanel)
                  </label>
                  <input
                    type="text"
                    value={database}
                    onChange={(e) => setDatabase(e.target.value)}
                    placeholder="cpaneluser_kasirnusa"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Username Database
                  </label>
                  <input
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="cpaneluser_dbadmin"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Password Database{' '}
                    {dbConfig?.hasPassword && (
                      <span className="text-slate-400">(tersimpan, isi untuk ubah)</span>
                    )}
                  </label>
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Prefix Tabel
                  </label>
                  <input
                    type="text"
                    value={tablePrefix}
                    onChange={(e) => setTablePrefix(e.target.value)}
                    placeholder="kn_"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs"
                  />
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2.5 pt-2">
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
              >
                Simpan Konfigurasi
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleTestConnection}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Uji Koneksi
              </button>
              {driver === 'mysql' && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleMigrateMysql}
                  className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                >
                  Buat Tabel &amp; Sinkron ke MySQL
                </button>
              )}
            </div>
          </form>

          {/* cPanel Deployment Kit */}
          {cpanelFiles && (
            <div className="pt-4 border-t border-slate-200 space-y-3">
              <div className="flex items-center gap-2">
                <Server className="w-4 h-4 text-slate-700" />
                <h3 className="font-display font-bold text-sm text-slate-900">
                  Paket Deployment cPanel (Node.js Selector &amp; phpMyAdmin)
                </h3>
              </div>
              <p className="text-xs text-slate-600">
                Unduh skema SQL untuk diimpor ke <strong>cPanel phpMyAdmin</strong> serta file
                startup <strong>Setup Node.js App (Phusion Passenger)</strong>.
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => downloadTextFile('kasirnusa_cpanel.sql', cpanelFiles.sqlSchema)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100"
                >
                  <Download className="w-3.5 h-3.5" />
                  kasirnusa_cpanel.sql
                </button>
                <button
                  type="button"
                  onClick={() => downloadTextFile('app.cjs', cpanelFiles.passengerEntry)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100"
                >
                  <Download className="w-3.5 h-3.5" />
                  app.cjs (Passenger)
                </button>
                <button
                  type="button"
                  onClick={() => downloadTextFile('.env.cpanel', cpanelFiles.envTemplate)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100"
                >
                  <Download className="w-3.5 h-3.5" />
                  .env.cpanel
                </button>
                <button
                  type="button"
                  onClick={() => downloadTextFile('.htaccess', cpanelFiles.htaccess)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100"
                >
                  <Download className="w-3.5 h-3.5" />
                  .htaccess
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Store Profile & Tax Settings */}
        <div className="lg:col-span-5 liquid-glass rounded-2xl p-6 space-y-4">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-5 h-5 text-slate-800" />
            <h2 className="font-display font-bold text-base text-slate-900">
              Identitas Struk &amp; Pajak (PPN)
            </h2>
          </div>

          {storeMsg && (
            <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-xs text-emerald-800">
              {storeMsg}
            </div>
          )}

          <form onSubmit={handleSaveStoreSettings} className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Nama Toko</label>
              <input
                type="text"
                required
                value={storeName}
                onChange={(e) => setStoreName(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Alamat Toko</label>
              <input
                type="text"
                required
                value={storeAddress}
                onChange={(e) => setStoreAddress(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">No. Telepon</label>
                <input
                  type="text"
                  value={storePhone}
                  onChange={(e) => setStorePhone(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Tarif Pajak PPN (%)
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step="any"
                  value={taxRate}
                  onChange={(e) => setTaxRate(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Catatan Kaki Struk
              </label>
              <textarea
                rows={2}
                value={receiptFooter}
                onChange={(e) => setReceiptFooter(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <button
              type="submit"
              className="w-full rounded-lg bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800"
            >
              Simpan Profil Toko
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
