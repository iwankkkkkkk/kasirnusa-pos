import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateCartTotals,
  calculateIngredientDeductions,
  calculateShiftReconciliation,
  aggregateSalesReport,
} from './posCalculations.ts';
import type { Ingredient, Product, Transaction } from '../types.ts';

test('calculateCartTotals computes item discounts, cart percentage discount, tax, and cash change', () => {
  const result = calculateCartTotals({
    items: [
      {
        productId: 'p1',
        variantId: 'v1',
        name: 'Kopi Susu Aren',
        variantName: 'Large',
        sku: 'KSA-L',
        barcode: '899100102',
        unitPrice: 28000,
        unitCost: 11000,
        quantity: 2,
        discountPercent: 10,
      },
      {
        productId: 'p2',
        variantId: 'v2',
        name: 'Butter Croissant',
        variantName: 'Original',
        sku: 'BCR-O',
        barcode: '899100301',
        unitPrice: 24000,
        unitCost: 9500,
        quantity: 1,
        discountPercent: 0,
      },
    ],
    cartDiscountType: 'percent',
    cartDiscountValue: 10,
    taxRate: 11,
    cashReceived: 100000,
  });

  // Subtotal: 56000 + 24000 = 80000
  assert.equal(result.subtotal, 80000);
  // Item discount: 10% of 56000 = 5600
  assert.equal(result.itemDiscountTotal, 5600);
  // After item discount: 74400
  assert.equal(result.afterItemDiscount, 74400);
  // Cart discount: 10% of 74400 = 7440
  assert.equal(result.cartDiscountAmount, 7440);
  // Taxable: 66960
  assert.equal(result.taxableAmount, 66960);
  // Tax 11% of 66960 = 7365.6 -> 7366
  assert.equal(result.taxAmount, 7366);
  // Grand total: 66960 + 7366 = 74326
  assert.equal(result.grandTotal, 74326);
  // Change from 100000: 25674
  assert.equal(result.changeAmount, 25674);
});

test('calculateCartTotals caps nominal discount at subtotal after item discounts', () => {
  const result = calculateCartTotals({
    items: [
      {
        productId: 'p1',
        variantId: 'v1',
        name: 'Americano',
        variantName: 'Reguler',
        sku: 'AMR-R',
        barcode: '899100501',
        unitPrice: 20000,
        unitCost: 7000,
        quantity: 1,
        discountPercent: 0,
      },
    ],
    cartDiscountType: 'nominal',
    cartDiscountValue: 50000,
    taxRate: 10,
    cashReceived: 0,
  });

  assert.equal(result.cartDiscountAmount, 20000);
  assert.equal(result.taxAmount, 0);
  assert.equal(result.grandTotal, 0);
});

test('calculateIngredientDeductions aggregates raw material consumption across cart items', () => {
  const products: Product[] = [
    {
      id: 'p1',
      name: 'Kopi Susu Aren',
      category: 'Kopi',
      description: '',
      trackStock: true,
      variants: [],
      recipe: [
        { ingredientId: 'ing-beans', quantity: 18 },
        { ingredientId: 'ing-milk', quantity: 150 },
      ],
    },
    {
      id: 'p2',
      name: 'Americano',
      category: 'Kopi',
      description: '',
      trackStock: true,
      variants: [],
      recipe: [{ ingredientId: 'ing-beans', quantity: 18 }],
    },
  ];

  const deductions = calculateIngredientDeductions(
    [
      { productId: 'p1', quantity: 2 },
      { productId: 'p2', quantity: 3 },
    ],
    products,
  );

  const map = new Map(deductions.map((d) => [d.ingredientId, d.quantityToDeduct]));
  assert.equal(map.get('ing-beans'), 90); // (18*2) + (18*3)
  assert.equal(map.get('ing-milk'), 300); // 150*2
});

test('calculateShiftReconciliation computes expected cash and variance accurately', () => {
  const rec = calculateShiftReconciliation(
    { openingCash: 300000, cashSales: 450000, nonCashSales: 250000 },
    745000,
  );
  assert.equal(rec.expectedCash, 750000);
  assert.equal(rec.variance, -5000);
  assert.equal(rec.totalSales, 700000);
});

test('aggregateSalesReport computes daily, monthly, top products, and low stock alerts', () => {
  const ref = new Date('2026-12-01T10:00:00.000Z');
  const txs: Transaction[] = [
    {
      id: 't1',
      receiptNumber: 'INV-001',
      createdAt: '2026-12-01T08:00:00.000Z',
      cashierId: 'u1',
      cashierName: 'Siti',
      shiftId: 's1',
      items: [
        {
          productId: 'p1',
          variantId: 'v1',
          name: 'Kopi Aren',
          variantName: 'Reguler',
          sku: 'KSA-R',
          quantity: 3,
          unitPrice: 22000,
          unitCost: 9000,
          discountPercent: 0,
          lineSubtotal: 66000,
          lineDiscount: 0,
          lineTotal: 66000,
        },
      ],
      subtotal: 66000,
      itemDiscountTotal: 0,
      cartDiscountType: 'nominal',
      cartDiscountValue: 0,
      cartDiscountAmount: 0,
      taxRate: 10,
      taxAmount: 6600,
      grandTotal: 72600,
      estimatedCogs: 27000,
      paymentMethod: 'qris',
      paymentProvider: 'QRIS',
      paymentReference: 'QR-123',
      cashReceived: 0,
      changeAmount: 0,
      syncStatus: 'synced',
    },
  ];
  const ingredients: Ingredient[] = [
    {
      id: 'ing-1',
      sku: 'BHN-01',
      name: 'Biji Kopi',
      unit: 'gram',
      stock: 150,
      minStock: 200,
      costPerUnit: 250,
      updatedAt: '2026-12-01T00:00:00.000Z',
    },
  ];

  const report = aggregateSalesReport(txs, ingredients, ref);
  assert.equal(report.todayRevenue, 72600);
  assert.equal(report.monthRevenue, 72600);
  assert.equal(report.topProducts[0].quantitySold, 3);
  assert.equal(report.lowStockIngredients.length, 1);
});
