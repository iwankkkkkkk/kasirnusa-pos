import React, { useState } from 'react';
import { Bluetooth, CheckCircle2, Printer, Usb, X } from 'lucide-react';
import type { StoreSettings, Transaction } from '../types.ts';
import { buildEscPosBytes } from '../utils/escpos.ts';
import { formatIDR } from '../utils/posCalculations.ts';

interface ReceiptModalProps {
  transaction: Transaction;
  settings: StoreSettings;
  onClose: () => void;
}

export const ReceiptModal: React.FC<ReceiptModalProps> = ({
  transaction,
  settings,
  onClose,
}) => {
  const [printerStatus, setPrinterStatus] = useState<string | null>(null);
  const [printerError, setPrinterError] = useState<string | null>(null);

  const handleBrowserPrint = () => {
    setPrinterError(null);
    setPrinterStatus('Membuka dialog cetak termal 58mm...');
    window.print();
  };

  const handleBluetoothPrint = async () => {
    setPrinterError(null);
    const nav = navigator as unknown as {
      bluetooth?: {
        requestDevice: (opts: unknown) => Promise<{
          gatt?: {
            connect: () => Promise<{
              getPrimaryServices: () => Promise<
                Array<{
                  getCharacteristics: () => Promise<
                    Array<{
                      properties: { write?: boolean; writeWithoutResponse?: boolean };
                      writeValue: (val: Uint8Array) => Promise<void>;
                    }>
                  >;
                }>
              >;
            }>;
          };
        }>;
      };
    };

    if (!nav.bluetooth) {
      setPrinterError(
        'Web Bluetooth tidak didukung browser ini. Gunakan Chrome/Edge atau tombol Cetak Struk standar.',
      );
      return;
    }

    try {
      setPrinterStatus('Menghubungkan printer thermal Bluetooth...');
      const device = await nav.bluetooth.requestDevice({
        acceptAllDevices: true,
        optionalServices: ['000018f0-0000-1000-8000-00805f9b34fb'],
      });
      const server = await device.gatt?.connect();
      if (!server) throw new Error('Koneksi GATT Bluetooth gagal.');
      const services = await server.getPrimaryServices();
      const bytes = buildEscPosBytes(transaction, settings);

      let written = false;
      for (const service of services) {
        const chars = await service.getCharacteristics();
        for (const ch of chars) {
          if (ch.properties.write || ch.properties.writeWithoutResponse) {
            const chunkSize = 100;
            for (let i = 0; i < bytes.length; i += chunkSize) {
              await ch.writeValue(bytes.slice(i, i + chunkSize));
            }
            written = true;
            break;
          }
        }
        if (written) break;
      }
      if (!written) {
        throw new Error('Karakteristik tulis ESC/POS tidak ditemukan pada perangkat Bluetooth.');
      }
      setPrinterStatus('Struk berhasil dikirim ke printer Bluetooth.');
    } catch (err) {
      setPrinterStatus(null);
      setPrinterError(err instanceof Error ? err.message : 'Gagal mencetak via Bluetooth.');
    }
  };

  const handleUsbPrint = async () => {
    setPrinterError(null);
    const nav = navigator as unknown as {
      usb?: {
        requestDevice: (opts: unknown) => Promise<{
          open: () => Promise<void>;
          selectConfiguration: (n: number) => Promise<void>;
          claimInterface: (n: number) => Promise<void>;
          configuration?: {
            interfaces: Array<{
              interfaceNumber: number;
              alternate: {
                endpoints: Array<{ direction: string; endpointNumber: number }>;
              };
            }>;
          };
          transferOut: (endpoint: number, data: Uint8Array) => Promise<unknown>;
        }>;
      };
    };

    if (!nav.usb) {
      setPrinterError(
        'WebUSB tidak didukung browser ini. Gunakan tombol Cetak Struk (Browser/Driver USB).',
      );
      return;
    }

    try {
      setPrinterStatus('Memilih printer thermal USB...');
      const device = await nav.usb.requestDevice({ filters: [] });
      await device.open();
      await device.selectConfiguration(1);
      const iface = device.configuration?.interfaces[0];
      const ifaceNum = iface?.interfaceNumber ?? 0;
      await device.claimInterface(ifaceNum);
      const outEndpoint = iface?.alternate.endpoints.find((ep) => ep.direction === 'out');
      if (!outEndpoint) {
        throw new Error('Endpoint OUT USB tidak ditemukan.');
      }
      const bytes = buildEscPosBytes(transaction, settings);
      await device.transferOut(outEndpoint.endpointNumber, bytes);
      setPrinterStatus('Struk berhasil dikirim ke printer USB ESC/POS.');
    } catch (err) {
      setPrinterStatus(null);
      setPrinterError(err instanceof Error ? err.message : 'Gagal mencetak via WebUSB.');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="receipt-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-sm p-4"
    >
      <div className="w-full max-w-lg rounded-3xl liquid-glass-strong overflow-hidden flex flex-col max-h-[90vh]">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200/70">
          <div className="flex items-center gap-2.5">
            <CheckCircle2 className="w-5 h-5 text-emerald-600" />
            <h2 id="receipt-modal-title" className="font-display text-lg font-bold text-slate-900">
              Transaksi Selesai · {transaction.receiptNumber}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup pratinjau struk"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="overflow-y-auto p-6 bg-slate-50 flex justify-center">
          <div
            id="thermal-receipt-print-area"
            className="w-full max-w-[300px] bg-white border border-slate-200 rounded-lg p-5 font-mono text-xs text-slate-900 shadow-xs"
          >
            <div className="text-center border-b border-dashed border-slate-300 pb-3">
              <div className="font-bold text-sm uppercase">{settings.storeName}</div>
              <div className="text-[11px] text-slate-600 mt-0.5">{settings.storeAddress}</div>
              <div className="text-[11px] text-slate-600">Telp: {settings.storePhone}</div>
            </div>

            <div className="py-2.5 border-b border-dashed border-slate-300 space-y-0.5 text-[11px]">
              <div className="flex justify-between">
                <span>No Struk</span>
                <span className="tabular-nums">{transaction.receiptNumber}</span>
              </div>
              <div className="flex justify-between">
                <span>Waktu</span>
                <span className="tabular-nums">
                  {new Date(transaction.createdAt).toLocaleString('id-ID')}
                </span>
              </div>
              <div className="flex justify-between">
                <span>Kasir</span>
                <span>{transaction.cashierName}</span>
              </div>
              {transaction.syncStatus === 'pending_offline' && (
                <div className="flex justify-between text-amber-700 font-semibold">
                  <span>Status</span>
                  <span>Antrean Offline</span>
                </div>
              )}
            </div>

            <div className="py-2.5 border-b border-dashed border-slate-300 space-y-2">
              {transaction.items.map((item) => (
                <div key={`${item.variantId}-${item.sku}`}>
                  <div className="font-semibold">
                    {item.name} ({item.variantName})
                  </div>
                  <div className="flex justify-between text-slate-700 tabular-nums">
                    <span>
                      {item.quantity} x {formatIDR(item.unitPrice)}
                    </span>
                    <span>{formatIDR(item.lineTotal)}</span>
                  </div>
                  {item.discountPercent > 0 && (
                    <div className="text-[10px] text-emerald-700 tabular-nums">
                      Diskon item {item.discountPercent}% (-{formatIDR(item.lineDiscount)})
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div className="py-2.5 border-b border-dashed border-slate-300 space-y-1 tabular-nums">
              <div className="flex justify-between">
                <span>Subtotal</span>
                <span>{formatIDR(transaction.subtotal)}</span>
              </div>
              {transaction.itemDiscountTotal + transaction.cartDiscountAmount > 0 && (
                <div className="flex justify-between text-emerald-700">
                  <span>Total Diskon</span>
                  <span>
                    -{formatIDR(transaction.itemDiscountTotal + transaction.cartDiscountAmount)}
                  </span>
                </div>
              )}
              <div className="flex justify-between">
                <span>Pajak ({transaction.taxRate}%)</span>
                <span>{formatIDR(transaction.taxAmount)}</span>
              </div>
              <div className="flex justify-between font-bold text-sm pt-1 border-t border-slate-200">
                <span>TOTAL</span>
                <span>{formatIDR(transaction.grandTotal)}</span>
              </div>
            </div>

            <div className="py-2.5 space-y-1 tabular-nums text-[11px]">
              <div className="flex justify-between">
                <span>Metode ({transaction.paymentProvider})</span>
                <span>
                  {formatIDR(
                    transaction.paymentMethod === 'tunai'
                      ? transaction.cashReceived
                      : transaction.grandTotal,
                  )}
                </span>
              </div>
              {transaction.paymentMethod === 'tunai' ? (
                <div className="flex justify-between font-semibold">
                  <span>Kembalian</span>
                  <span>{formatIDR(transaction.changeAmount)}</span>
                </div>
              ) : (
                transaction.paymentReference && (
                  <div className="flex justify-between text-slate-600">
                    <span>Referensi</span>
                    <span>{transaction.paymentReference}</span>
                  </div>
                )
              )}
            </div>

            <div className="text-center text-[11px] text-slate-600 border-t border-dashed border-slate-300 pt-3">
              {settings.receiptFooter}
            </div>
          </div>
        </div>

        <div className="px-6 py-4 border-t border-slate-200 bg-white space-y-3">
          {printerStatus && (
            <div className="rounded-lg bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs text-emerald-800">
              {printerStatus}
            </div>
          )}
          {printerError && (
            <div className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-800">
              {printerError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <button
              type="button"
              onClick={handleBrowserPrint}
              className="flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-3 py-2.5 text-xs font-semibold text-white hover:bg-emerald-700 transition-colors whitespace-nowrap"
            >
              <Printer className="w-4 h-4" />
              Cetak Struk
            </button>
            <button
              type="button"
              onClick={handleBluetoothPrint}
              className="flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              <Bluetooth className="w-4 h-4" />
              Bluetooth ESC/POS
            </button>
            <button
              type="button"
              onClick={handleUsbPrint}
              className="flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              <Usb className="w-4 h-4" />
              USB ESC/POS
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
