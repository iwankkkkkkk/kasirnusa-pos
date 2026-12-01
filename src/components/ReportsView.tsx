import React, { useMemo } from 'react';
import { Download, Printer } from 'lucide-react';
import type { Ingredient, Transaction } from '../types.ts';
import { aggregateSalesReport, formatIDR } from '../utils/posCalculations.ts';

interface ReportsViewProps {
  transactions: Transaction[];
  ingredients: Ingredient[];
  onReprintTransaction: (tx: Transaction) => void;
}

const PAYMENT_LABELS: Record<string, string> = {
  tunai: 'Tunai',
  qris: 'QRIS',
  ewallet: 'Dompet Digital',
  transfer: 'Transfer Bank',
};

export const ReportsView: React.FC<ReportsViewProps> = ({
  transactions,
  ingredients,
  onReprintTransaction,
}) => {
  const report = useMemo(
    () => aggregateSalesReport(transactions, ingredients),
    [transactions, ingredients],
  );

  const maxDailyRev = Math.max(1, ...report.dailySeries.map((d) => d.revenue));

  const handleExportCsv = () => {
    const header = [
      'No Struk',
      'Waktu',
      'Kasir',
      'Metode Pembayaran',
      'Subtotal',
      'Diskon',
      'Pajak',
      'Total Akhir',
      'Status Sinkron',
    ].join(',');

    const rows = transactions.map((t) =>
      [
        `"${t.receiptNumber}"`,
        `"${new Date(t.createdAt).toLocaleString('id-ID')}"`,
        `"${t.cashierName}"`,
        `"${t.paymentProvider}"`,
        t.subtotal,
        t.itemDiscountTotal + t.cartDiscountAmount,
        t.taxAmount,
        t.grandTotal,
        t.syncStatus,
      ].join(','),
    );

    const blob = new Blob([[header, ...rows].join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `laporan-penjualan-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">
            Laporan Penjualan &amp; Keuangan
          </h1>
          <p className="text-sm text-slate-600">
            Pantau omzet harian, performa bulanan, produk terlaris, dan komposisi pembayaran secara
            real-time.
          </p>
        </div>

        <button
          type="button"
          onClick={handleExportCsv}
          className="flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
        >
          <Download className="w-4 h-4" />
          Unduh Laporan CSV
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="liquid-glass rounded-2xl p-5">
          <div className="text-xs font-medium text-slate-500">Omzet Hari Ini</div>
          <div className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {formatIDR(report.todayRevenue)}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            {report.todayTransactions} transaksi hari ini
          </div>
        </div>

        <div className="liquid-glass rounded-2xl p-5">
          <div className="text-xs font-medium text-slate-500">Omzet Bulan Ini</div>
          <div className="mt-2 font-mono text-2xl font-bold text-emerald-700 tabular-nums">
            {formatIDR(report.monthRevenue)}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            {report.monthTransactions} transaksi bulan berjalan
          </div>
        </div>

        <div className="liquid-glass rounded-2xl p-5">
          <div className="text-xs font-medium text-slate-500">Estimasi Laba Kotor</div>
          <div className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {formatIDR(report.grossProfit)}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            HPP Modal: {formatIDR(report.totalCogs)}
          </div>
        </div>

        <div className="liquid-glass rounded-2xl p-5">
          <div className="text-xs font-medium text-slate-500">Rata-Rata Nilai Struk</div>
          <div className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {formatIDR(report.averageTicket)}
          </div>
          <div className="mt-1 text-xs text-slate-500 tabular-nums">
            Total Pajak PPN: {formatIDR(report.totalTax)}
          </div>
        </div>
      </div>

      {/* Charts & Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 liquid-glass rounded-2xl p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="font-display font-bold text-base text-slate-900">
                Tren Omzet 7 Hari Terakhir
              </h2>
              <p className="text-xs text-slate-500">Akumulasi penjualan harian termasuk pajak</p>
            </div>
          </div>

          <div className="h-56 flex items-end justify-between gap-3 pt-6 pb-2 border-b border-slate-100">
            {report.dailySeries.map((point) => {
              const heightPct = Math.max(6, Math.round((point.revenue / maxDailyRev) * 100));
              return (
                <div key={point.date} className="flex-1 flex flex-col items-center gap-2 h-full justify-end">
                  <div className="text-[10px] font-mono text-slate-600 tabular-nums truncate max-w-full">
                    {point.revenue > 0 ? `${Math.round(point.revenue / 1000)}rb` : '0'}
                  </div>
                  <div
                    className={`w-full max-w-[42px] rounded-t-md transition-all ${
                      point.revenue > 0 ? 'bg-emerald-600' : 'bg-slate-200'
                    }`}
                    style={{ height: point.revenue > 0 ? `${heightPct}%` : '4px' }}
                    title={`${point.date}: ${formatIDR(point.revenue)} (${point.transactions} trx)`}
                  />
                  <div className="text-[11px] font-mono text-slate-500 tabular-nums">
                    {point.label}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="lg:col-span-5 liquid-glass rounded-2xl p-5">
          <h2 className="font-display font-bold text-base text-slate-900">
            Ringkasan Metode Pembayaran
          </h2>
          <p className="text-xs text-slate-500 mb-4">Distribusi transaksi berdasarkan kanal bayar</p>
          <div className="space-y-3.5">
            {report.paymentBreakdown.map((item) => {
              const totalAll = Math.max(
                1,
                report.paymentBreakdown.reduce((s, p) => s + p.total, 0),
              );
              const pct = Math.round((item.total / totalAll) * 100);
              return (
                <div key={item.method} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-800">
                      {PAYMENT_LABELS[item.method] ?? item.method} · {item.count} trx
                    </span>
                    <span className="font-mono font-semibold text-slate-900 tabular-nums">
                      {formatIDR(item.total)} ({pct}%)
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className="h-full bg-slate-900 rounded-full"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Top Selling Products & Recent Transactions */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 liquid-glass rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200">
            <h2 className="font-display font-bold text-base text-slate-900">Produk Terlaris</h2>
          </div>
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <th className="py-2.5 px-4">Produk</th>
                <th className="py-2.5 px-4 text-right">Terjual</th>
                <th className="py-2.5 px-4 text-right">Pendapatan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {report.topProducts.length === 0 ? (
                <tr>
                  <td colSpan={3} className="py-6 text-center text-slate-500">
                    Belum ada penjualan tercatat.
                  </td>
                </tr>
              ) : (
                report.topProducts.map((tp) => (
                  <tr key={tp.productId}>
                    <td className="py-3 px-4 font-semibold text-slate-900">
                      {tp.name}
                      <div className="font-mono text-[11px] font-normal text-slate-500">
                        {tp.sku}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      {tp.quantitySold} pcs
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums">
                      {formatIDR(tp.revenue)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="lg:col-span-7 liquid-glass rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200">
            <h2 className="font-display font-bold text-base text-slate-900">
              Riwayat Transaksi Terbaru
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <th className="py-2.5 px-4">No. Struk</th>
                  <th className="py-2.5 px-4">Kasir &amp; Waktu</th>
                  <th className="py-2.5 px-4">Pembayaran</th>
                  <th className="py-2.5 px-4 text-right">Total</th>
                  <th className="py-2.5 px-4 text-right">Struk</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {transactions.slice(0, 15).map((tx) => (
                  <tr key={tx.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-mono font-semibold text-slate-900 whitespace-nowrap">
                      {tx.receiptNumber}
                      {tx.syncStatus === 'pending_offline' && (
                        <div className="text-[10px] text-amber-700 font-sans">Antrean Offline</div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-slate-700">
                      {tx.cashierName}
                      <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                        {new Date(tx.createdAt).toLocaleString('id-ID')}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-slate-700">{tx.paymentProvider}</td>
                    <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums">
                      {formatIDR(tx.grandTotal)}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => onReprintTransaction(tx)}
                        aria-label={`Cetak ulang ${tx.receiptNumber}`}
                        className="inline-flex items-center gap-1 rounded border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                      >
                        <Printer className="w-3 h-3" />
                        Cetak
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
