import type { StoreSettings, Transaction } from '../types.ts';
import { formatIDR } from './posCalculations.ts';

function padLine(left: string, right: string, width = 32): string {
  const cleanLeft = left.slice(0, Math.max(1, width - right.length - 1));
  const spaces = Math.max(1, width - cleanLeft.length - right.length);
  return `${cleanLeft}${' '.repeat(spaces)}${right}`;
}

export function buildReceiptPlainText(tx: Transaction, settings: StoreSettings): string {
  const divider = '-'.repeat(32);
  const lines: string[] = [
    settings.storeName.toUpperCase(),
    settings.storeAddress,
    `Telp: ${settings.storePhone}`,
    divider,
    `No   : ${tx.receiptNumber}`,
    `Tgl  : ${new Date(tx.createdAt).toLocaleString('id-ID')}`,
    `Kasir: ${tx.cashierName}`,
    divider,
  ];

  for (const item of tx.items) {
    lines.push(`${item.name} (${item.variantName})`);
    const qtyPrice = `  ${item.quantity} x ${formatIDR(item.unitPrice)}`;
    lines.push(padLine(qtyPrice, formatIDR(item.lineTotal)));
    if (item.discountPercent > 0) {
      lines.push(`  Diskon ${item.discountPercent}% (-${formatIDR(item.lineDiscount)})`);
    }
  }

  lines.push(divider);
  lines.push(padLine('Subtotal', formatIDR(tx.subtotal)));
  if (tx.itemDiscountTotal + tx.cartDiscountAmount > 0) {
    lines.push(padLine('Total Diskon', `-${formatIDR(tx.itemDiscountTotal + tx.cartDiscountAmount)}`));
  }
  if (tx.taxAmount > 0) {
    lines.push(padLine(`Pajak (${tx.taxRate}%)`, formatIDR(tx.taxAmount)));
  }
  lines.push(padLine('TOTAL', formatIDR(tx.grandTotal)));
  lines.push(padLine(`Bayar (${tx.paymentProvider})`, formatIDR(tx.paymentMethod === 'tunai' ? tx.cashReceived : tx.grandTotal)));
  if (tx.paymentMethod === 'tunai') {
    lines.push(padLine('Kembalian', formatIDR(tx.changeAmount)));
  } else if (tx.paymentReference) {
    lines.push(`Ref: ${tx.paymentReference}`);
  }
  lines.push(divider);
  lines.push(settings.receiptFooter || 'Terima kasih atas kunjungan Anda');
  lines.push('');
  return lines.join('\n');
}

export function buildEscPosBytes(tx: Transaction, settings: StoreSettings): Uint8Array {
  const encoder = new TextEncoder();
  const init = [0x1b, 0x40]; // ESC @ Initialize
  const center = [0x1b, 0x61, 0x01];
  const left = [0x1b, 0x61, 0x00];
  const boldOn = [0x1b, 0x45, 0x01];
  const boldOff = [0x1b, 0x45, 0x00];
  const feedAndCut = [0x0a, 0x0a, 0x0a, 0x1d, 0x56, 0x00];

  const text = buildReceiptPlainText(tx, settings);
  const bodyBytes = Array.from(encoder.encode(text));

  return new Uint8Array([
    ...init,
    ...center,
    ...boldOn,
    ...encoder.encode(`${settings.storeName.toUpperCase()}\n`),
    ...boldOff,
    ...left,
    ...bodyBytes,
    ...feedAndCut,
  ]);
}
