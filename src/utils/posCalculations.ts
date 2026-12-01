import type {
  CartItem,
  Ingredient,
  Product,
  ShiftRecord,
  Transaction,
  TransactionItem,
} from '../types.ts';

export interface CartTotalsInput {
  items: CartItem[];
  cartDiscountType: 'percent' | 'nominal';
  cartDiscountValue: number;
  taxRate: number;
  cashReceived?: number;
}

export interface CartTotalsResult {
  items: TransactionItem[];
  subtotal: number;
  itemDiscountTotal: number;
  afterItemDiscount: number;
  cartDiscountAmount: number;
  taxableAmount: number;
  taxAmount: number;
  grandTotal: number;
  estimatedCogs: number;
  changeAmount: number;
}

export function roundIdr(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value);
}

export function calculateCartTotals(input: CartTotalsInput): CartTotalsResult {
  let subtotal = 0;
  let itemDiscountTotal = 0;
  let estimatedCogs = 0;

  const computedItems: TransactionItem[] = input.items.map((item) => {
    const qty = Math.max(0, Math.floor(item.quantity));
    const unitPrice = Math.max(0, roundIdr(item.unitPrice));
    const unitCost = Math.max(0, roundIdr(item.unitCost));
    const discountPct = Math.min(100, Math.max(0, item.discountPercent || 0));

    const lineSubtotal = unitPrice * qty;
    const lineDiscount = roundIdr((lineSubtotal * discountPct) / 100);
    const lineTotal = Math.max(0, lineSubtotal - lineDiscount);

    subtotal += lineSubtotal;
    itemDiscountTotal += lineDiscount;
    estimatedCogs += unitCost * qty;

    return {
      productId: item.productId,
      variantId: item.variantId,
      name: item.name,
      variantName: item.variantName,
      sku: item.sku,
      quantity: qty,
      unitPrice,
      unitCost,
      discountPercent: discountPct,
      lineSubtotal,
      lineDiscount,
      lineTotal,
    };
  });

  const afterItemDiscount = Math.max(0, subtotal - itemDiscountTotal);

  let cartDiscountAmount = 0;
  const rawDiscVal = Math.max(0, input.cartDiscountValue || 0);
  if (input.cartDiscountType === 'percent') {
    const cappedPct = Math.min(100, rawDiscVal);
    cartDiscountAmount = roundIdr((afterItemDiscount * cappedPct) / 100);
  } else {
    cartDiscountAmount = Math.min(afterItemDiscount, roundIdr(rawDiscVal));
  }

  const taxableAmount = Math.max(0, afterItemDiscount - cartDiscountAmount);
  const effectiveTaxRate = Math.min(100, Math.max(0, input.taxRate || 0));
  const taxAmount = roundIdr((taxableAmount * effectiveTaxRate) / 100);
  const grandTotal = taxableAmount + taxAmount;

  const cashReceived = Math.max(0, roundIdr(input.cashReceived ?? 0));
  const changeAmount = cashReceived > grandTotal ? cashReceived - grandTotal : 0;

  return {
    items: computedItems,
    subtotal,
    itemDiscountTotal,
    afterItemDiscount,
    cartDiscountAmount,
    taxableAmount,
    taxAmount,
    grandTotal,
    estimatedCogs,
    changeAmount,
  };
}

export interface IngredientDeduction {
  ingredientId: string;
  quantityToDeduct: number;
}

export function calculateIngredientDeductions(
  items: Pick<CartItem, 'productId' | 'quantity'>[],
  products: Product[],
): IngredientDeduction[] {
  const productMap = new Map<string, Product>();
  for (const p of products) {
    productMap.set(p.id, p);
  }

  const totals = new Map<string, number>();
  for (const item of items) {
    const product = productMap.get(item.productId);
    if (!product || !product.recipe || product.recipe.length === 0) continue;
    const qty = Math.max(0, item.quantity);
    if (qty === 0) continue;

    for (const rec of product.recipe) {
      const consumed = rec.quantity * qty;
      totals.set(rec.ingredientId, (totals.get(rec.ingredientId) ?? 0) + consumed);
    }
  }

  return Array.from(totals.entries()).map(([ingredientId, quantityToDeduct]) => ({
    ingredientId,
    quantityToDeduct,
  }));
}

export function calculateShiftReconciliation(
  shift: Pick<ShiftRecord, 'openingCash' | 'cashSales' | 'nonCashSales'>,
  actualCash: number,
): { expectedCash: number; variance: number; totalSales: number } {
  const expectedCash = roundIdr(shift.openingCash + shift.cashSales);
  const cleanActual = roundIdr(actualCash);
  const variance = cleanActual - expectedCash;
  const totalSales = roundIdr(shift.cashSales + shift.nonCashSales);
  return { expectedCash, variance, totalSales };
}

export interface DailyRevenuePoint {
  date: string;
  label: string;
  revenue: number;
  transactions: number;
}

export interface TopProductStat {
  productId: string;
  name: string;
  sku: string;
  quantitySold: number;
  revenue: number;
}

export interface PaymentBreakdownItem {
  method: string;
  count: number;
  total: number;
}

export interface SalesReportSummary {
  todayRevenue: number;
  todayTransactions: number;
  monthRevenue: number;
  monthTransactions: number;
  totalDiscounts: number;
  totalTax: number;
  totalCogs: number;
  grossProfit: number;
  averageTicket: number;
  dailySeries: DailyRevenuePoint[];
  topProducts: TopProductStat[];
  paymentBreakdown: PaymentBreakdownItem[];
  lowStockIngredients: Ingredient[];
}

export function aggregateSalesReport(
  transactions: Transaction[],
  ingredients: Ingredient[],
  referenceDate: Date = new Date(),
): SalesReportSummary {
  const todayKey = referenceDate.toISOString().slice(0, 10);
  const monthKey = referenceDate.toISOString().slice(0, 7);

  let todayRevenue = 0;
  let todayTransactions = 0;
  let monthRevenue = 0;
  let monthTransactions = 0;
  let totalDiscounts = 0;
  let totalTax = 0;
  let totalCogs = 0;
  let allRevenue = 0;

  const dailyMap = new Map<string, { revenue: number; transactions: number }>();
  for (let i = 6; i >= 0; i--) {
    const d = new Date(referenceDate);
    d.setDate(d.getDate() - i);
    const key = d.toISOString().slice(0, 10);
    dailyMap.set(key, { revenue: 0, transactions: 0 });
  }

  const productMap = new Map<string, TopProductStat>();
  const paymentMap = new Map<string, { count: number; total: number }>([
    ['tunai', { count: 0, total: 0 }],
    ['qris', { count: 0, total: 0 }],
    ['ewallet', { count: 0, total: 0 }],
    ['transfer', { count: 0, total: 0 }],
  ]);

  for (const tx of transactions) {
    const dateKey = tx.createdAt.slice(0, 10);
    const txMonthKey = tx.createdAt.slice(0, 7);

    allRevenue += tx.grandTotal;
    totalDiscounts += tx.itemDiscountTotal + tx.cartDiscountAmount;
    totalTax += tx.taxAmount;
    totalCogs += tx.estimatedCogs;

    if (dateKey === todayKey) {
      todayRevenue += tx.grandTotal;
      todayTransactions += 1;
    }
    if (txMonthKey === monthKey) {
      monthRevenue += tx.grandTotal;
      monthTransactions += 1;
    }

    const bucket = dailyMap.get(dateKey);
    if (bucket) {
      bucket.revenue += tx.grandTotal;
      bucket.transactions += 1;
    }

    const payBucket = paymentMap.get(tx.paymentMethod) ?? { count: 0, total: 0 };
    payBucket.count += 1;
    payBucket.total += tx.grandTotal;
    paymentMap.set(tx.paymentMethod, payBucket);

    for (const item of tx.items) {
      const existing = productMap.get(item.productId) ?? {
        productId: item.productId,
        name: item.name,
        sku: item.sku,
        quantitySold: 0,
        revenue: 0,
      };
      existing.quantitySold += item.quantity;
      existing.revenue += item.lineTotal;
      productMap.set(item.productId, existing);
    }
  }

  const dailySeries: DailyRevenuePoint[] = Array.from(dailyMap.entries()).map(([date, stats]) => ({
    date,
    label: date.slice(5),
    revenue: stats.revenue,
    transactions: stats.transactions,
  }));

  const topProducts = Array.from(productMap.values())
    .sort((a, b) => b.quantitySold - a.quantitySold || b.revenue - a.revenue)
    .slice(0, 8);

  const paymentBreakdown: PaymentBreakdownItem[] = Array.from(paymentMap.entries()).map(
    ([method, stats]) => ({
      method,
      count: stats.count,
      total: stats.total,
    }),
  );

  const lowStockIngredients = ingredients.filter((ing) => ing.stock <= ing.minStock);

  const netSalesBeforeTax = Math.max(0, allRevenue - totalTax);
  const grossProfit = netSalesBeforeTax - totalCogs;
  const averageTicket = transactions.length > 0 ? roundIdr(allRevenue / transactions.length) : 0;

  return {
    todayRevenue,
    todayTransactions,
    monthRevenue,
    monthTransactions,
    totalDiscounts,
    totalTax,
    totalCogs,
    grossProfit,
    averageTicket,
    dailySeries,
    topProducts,
    paymentBreakdown,
    lowStockIngredients,
  };
}

export function formatIDR(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(safe);
}
