import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import mysql from 'mysql2/promise';
import type {
  DatabaseConfigView,
  DriveSyncLog,
  Ingredient,
  Product,
  ShiftRecord,
  StockMovement,
  StoreSettings,
  Transaction,
  UserAccount,
  UserRole,
} from '../src/types.ts';
import {
  calculateCartTotals,
  calculateIngredientDeductions,
  calculateShiftReconciliation,
} from '../src/utils/posCalculations.ts';
import { hashPassword } from './auth.ts';
import { generateCpanelSqlSchema, sanitizeTablePrefix } from './cpanelSql.ts';
import { buildSeedTransactions, SEED_INGREDIENTS, SEED_PRODUCTS, SEED_SETTINGS } from './seed.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const DB_PATH = path.join(DATA_DIR, 'kasirnusa.db');
const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL UNIQUE,
    full_name TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('pemilik', 'kasir')),
    password_hash TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS ingredients (
    id TEXT PRIMARY KEY,
    sku TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    unit TEXT NOT NULL,
    stock REAL NOT NULL DEFAULT 0,
    min_stock REAL NOT NULL DEFAULT 0,
    cost_per_unit INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS products (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    category TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    image_url TEXT,
    track_stock INTEGER NOT NULL DEFAULT 1,
    variants_json TEXT NOT NULL,
    recipe_json TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS shifts (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    user_name TEXT NOT NULL,
    clock_in_at TEXT NOT NULL,
    clock_out_at TEXT,
    opening_cash INTEGER NOT NULL DEFAULT 0,
    cash_sales INTEGER NOT NULL DEFAULT 0,
    non_cash_sales INTEGER NOT NULL DEFAULT 0,
    expected_cash INTEGER NOT NULL DEFAULT 0,
    actual_cash INTEGER,
    variance INTEGER,
    status TEXT NOT NULL CHECK (status IN ('open', 'closed')),
    notes TEXT NOT NULL DEFAULT ''
  );

  CREATE TABLE IF NOT EXISTS transactions (
    id TEXT PRIMARY KEY,
    receipt_number TEXT NOT NULL UNIQUE,
    offline_id TEXT UNIQUE,
    created_at TEXT NOT NULL,
    cashier_id TEXT NOT NULL,
    cashier_name TEXT NOT NULL,
    shift_id TEXT,
    items_json TEXT NOT NULL,
    subtotal INTEGER NOT NULL,
    item_discount_total INTEGER NOT NULL DEFAULT 0,
    cart_discount_type TEXT NOT NULL,
    cart_discount_value INTEGER NOT NULL DEFAULT 0,
    cart_discount_amount INTEGER NOT NULL DEFAULT 0,
    tax_rate REAL NOT NULL DEFAULT 0,
    tax_amount INTEGER NOT NULL DEFAULT 0,
    grand_total INTEGER NOT NULL,
    estimated_cogs INTEGER NOT NULL DEFAULT 0,
    payment_method TEXT NOT NULL,
    payment_provider TEXT NOT NULL,
    payment_reference TEXT NOT NULL DEFAULT '',
    cash_received INTEGER NOT NULL DEFAULT 0,
    change_amount INTEGER NOT NULL DEFAULT 0,
    sync_status TEXT NOT NULL DEFAULT 'synced'
  );

  CREATE TABLE IF NOT EXISTS stock_movements (
    id TEXT PRIMARY KEY,
    target_type TEXT NOT NULL,
    target_id TEXT NOT NULL,
    target_name TEXT NOT NULL,
    delta REAL NOT NULL,
    unit TEXT NOT NULL,
    reason TEXT NOT NULL,
    reference_id TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS settings (
    setting_key TEXT PRIMARY KEY,
    setting_value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS drive_sync_logs (
    id TEXT PRIMARY KEY,
    synced_at TEXT NOT NULL,
    status TEXT NOT NULL,
    files_synced_json TEXT NOT NULL,
    message TEXT NOT NULL
  );
`);

function seedInitialDataIfEmpty() {
  const ingCount = db.prepare('SELECT COUNT(*) as cnt FROM ingredients').get() as { cnt: number };
  if (ingCount.cnt === 0) {
    const insertIng = db.prepare(
      `INSERT INTO ingredients (id, sku, name, unit, stock, min_stock, cost_per_unit, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const ing of SEED_INGREDIENTS) {
      insertIng.run(
        ing.id,
        ing.sku,
        ing.name,
        ing.unit,
        ing.stock,
        ing.minStock,
        ing.costPerUnit,
        ing.updatedAt,
      );
    }
  }

  const prodCount = db.prepare('SELECT COUNT(*) as cnt FROM products').get() as { cnt: number };
  if (prodCount.cnt === 0) {
    const insertProd = db.prepare(
      `INSERT INTO products (id, name, category, description, image_url, track_stock, variants_json, recipe_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const p of SEED_PRODUCTS) {
      insertProd.run(
        p.id,
        p.name,
        p.category,
        p.description,
        p.imageUrl ?? null,
        p.trackStock ? 1 : 0,
        JSON.stringify(p.variants),
        JSON.stringify(p.recipe),
      );
    }
  }

  const settingRow = db
    .prepare("SELECT setting_value FROM settings WHERE setting_key = 'store'")
    .get() as { setting_value: string } | undefined;
  if (!settingRow) {
    db.prepare("INSERT INTO settings (setting_key, setting_value) VALUES ('store', ?)").run(
      JSON.stringify(SEED_SETTINGS),
    );
  }

  const dbConfigRow = db
    .prepare("SELECT setting_value FROM settings WHERE setting_key = 'database'")
    .get() as { setting_value: string } | undefined;
  if (!dbConfigRow) {
    const defaultDbConfig = {
      driver: process.env.DB_DRIVER === 'mysql' ? 'mysql' : 'sqlite',
      host: process.env.DB_HOST || 'localhost',
      port: Number(process.env.DB_PORT || 3306),
      database: process.env.DB_NAME || 'kasirnusa_db',
      username: process.env.DB_USER || '',
      password: process.env.DB_PASSWORD || '',
      tablePrefix: sanitizeTablePrefix(process.env.DB_PREFIX || 'kn_'),
      lastCheckedAt: null as string | null,
    };
    db.prepare("INSERT INTO settings (setting_key, setting_value) VALUES ('database', ?)").run(
      JSON.stringify(defaultDbConfig),
    );
  }

  const txCount = db.prepare('SELECT COUNT(*) as cnt FROM transactions').get() as { cnt: number };
  if (txCount.cnt === 0) {
    const insertTx = db.prepare(
      `INSERT INTO transactions (
        id, receipt_number, offline_id, created_at, cashier_id, cashier_name, shift_id,
        items_json, subtotal, item_discount_total, cart_discount_type, cart_discount_value,
        cart_discount_amount, tax_rate, tax_amount, grand_total, estimated_cogs,
        payment_method, payment_provider, payment_reference, cash_received, change_amount, sync_status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const tx of buildSeedTransactions()) {
      insertTx.run(
        tx.id,
        tx.receiptNumber,
        tx.offlineId ?? null,
        tx.createdAt,
        tx.cashierId,
        tx.cashierName,
        tx.shiftId,
        JSON.stringify(tx.items),
        tx.subtotal,
        tx.itemDiscountTotal,
        tx.cartDiscountType,
        tx.cartDiscountValue,
        tx.cartDiscountAmount,
        tx.taxRate,
        tx.taxAmount,
        tx.grandTotal,
        tx.estimatedCogs,
        tx.paymentMethod,
        tx.paymentProvider,
        tx.paymentReference,
        tx.cashReceived,
        tx.changeAmount,
        tx.syncStatus,
      );
    }
  }
}

seedInitialDataIfEmpty();

export interface DbUserRow {
  id: string;
  username: string;
  full_name: string;
  role: UserRole;
  password_hash: string;
  active: number;
  created_at: string;
}

export function hasOwnerAccount(): boolean {
  const row = db
    .prepare("SELECT COUNT(*) as cnt FROM users WHERE role = 'pemilik' AND active = 1")
    .get() as { cnt: number };
  return row.cnt > 0;
}

export function getUserByUsername(username: string): DbUserRow | undefined {
  return db
    .prepare('SELECT * FROM users WHERE LOWER(username) = LOWER(?)')
    .get(username.trim()) as DbUserRow | undefined;
}

export function listUsers(): UserAccount[] {
  const rows = db
    .prepare('SELECT id, username, full_name, role, active, created_at FROM users ORDER BY created_at DESC')
    .all() as Array<{
    id: string;
    username: string;
    full_name: string;
    role: UserRole;
    active: number;
    created_at: string;
  }>;
  return rows.map((r) => ({
    id: r.id,
    username: r.username,
    fullName: r.full_name,
    role: r.role,
    active: Boolean(r.active),
    createdAt: r.created_at,
  }));
}

export function createUser(input: {
  username: string;
  fullName: string;
  role: UserRole;
  password: string;
}): UserAccount {
  const id = `usr-${crypto.randomUUID().slice(0, 8)}`;
  const createdAt = new Date().toISOString();
  const passwordHash = hashPassword(input.password);
  db.prepare(
    `INSERT INTO users (id, username, full_name, role, password_hash, active, created_at)
     VALUES (?, ?, ?, ?, ?, 1, ?)`,
  ).run(id, input.username.trim(), input.fullName.trim(), input.role, passwordHash, createdAt);

  return {
    id,
    username: input.username.trim(),
    fullName: input.fullName.trim(),
    role: input.role,
    active: true,
    createdAt,
  };
}

export function updateUser(
  userId: string,
  updates: { fullName?: string; role?: UserRole; active?: boolean; password?: string },
): UserAccount | null {
  const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as DbUserRow | undefined;
  if (!existing) return null;

  const fullName = updates.fullName ? updates.fullName.trim() : existing.full_name;
  const role = updates.role ?? existing.role;
  const active = updates.active !== undefined ? (updates.active ? 1 : 0) : existing.active;
  const passwordHash =
    updates.password && updates.password.length >= 6
      ? hashPassword(updates.password)
      : existing.password_hash;

  db.prepare(
    'UPDATE users SET full_name = ?, role = ?, active = ?, password_hash = ? WHERE id = ?',
  ).run(fullName, role, active, passwordHash, userId);

  return {
    id: existing.id,
    username: existing.username,
    fullName,
    role,
    active: Boolean(active),
    createdAt: existing.created_at,
  };
}

export function getStoreSettings(): StoreSettings {
  const row = db
    .prepare("SELECT setting_value FROM settings WHERE setting_key = 'store'")
    .get() as { setting_value: string } | undefined;
  if (!row) return SEED_SETTINGS;
  return { ...SEED_SETTINGS, ...JSON.parse(row.setting_value) };
}

export function updateStoreSettings(patch: Partial<StoreSettings>): StoreSettings {
  const current = getStoreSettings();
  const next: StoreSettings = {
    ...current,
    ...patch,
    taxRate: Math.min(100, Math.max(0, Number(patch.taxRate ?? current.taxRate) || 0)),
  };
  db.prepare(
    `INSERT INTO settings (setting_key, setting_value) VALUES ('store', ?)
     ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value`,
  ).run(JSON.stringify(next));
  return next;
}

export function listIngredients(): Ingredient[] {
  const rows = db.prepare('SELECT * FROM ingredients ORDER BY name ASC').all() as Array<{
    id: string;
    sku: string;
    name: string;
    unit: Ingredient['unit'];
    stock: number;
    min_stock: number;
    cost_per_unit: number;
    updated_at: string;
  }>;
  return rows.map((r) => ({
    id: r.id,
    sku: r.sku,
    name: r.name,
    unit: r.unit,
    stock: r.stock,
    minStock: r.min_stock,
    costPerUnit: r.cost_per_unit,
    updatedAt: r.updated_at,
  }));
}

export function saveIngredient(ing: Omit<Ingredient, 'id' | 'updatedAt'> & { id?: string }): Ingredient {
  const id = ing.id || `ing-${crypto.randomUUID().slice(0, 8)}`;
  const updatedAt = new Date().toISOString();
  db.prepare(
    `INSERT INTO ingredients (id, sku, name, unit, stock, min_stock, cost_per_unit, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       sku = excluded.sku,
       name = excluded.name,
       unit = excluded.unit,
       stock = excluded.stock,
       min_stock = excluded.min_stock,
       cost_per_unit = excluded.cost_per_unit,
       updated_at = excluded.updated_at`,
  ).run(
    id,
    ing.sku.trim(),
    ing.name.trim(),
    ing.unit,
    Number(ing.stock) || 0,
    Number(ing.minStock) || 0,
    Math.round(Number(ing.costPerUnit) || 0),
    updatedAt,
  );

  return {
    id,
    sku: ing.sku.trim(),
    name: ing.name.trim(),
    unit: ing.unit,
    stock: Number(ing.stock) || 0,
    minStock: Number(ing.minStock) || 0,
    costPerUnit: Math.round(Number(ing.costPerUnit) || 0),
    updatedAt,
  };
}

export function adjustIngredientStock(
  ingredientId: string,
  delta: number,
  reason: string,
): Ingredient | null {
  const row = db.prepare('SELECT * FROM ingredients WHERE id = ?').get(ingredientId) as
    | {
        id: string;
        sku: string;
        name: string;
        unit: Ingredient['unit'];
        stock: number;
        min_stock: number;
        cost_per_unit: number;
        updated_at: string;
      }
    | undefined;
  if (!row) return null;

  const nextStock = Math.max(0, Number((row.stock + delta).toFixed(2)));
  const updatedAt = new Date().toISOString();
  db.prepare('UPDATE ingredients SET stock = ?, updated_at = ? WHERE id = ?').run(
    nextStock,
    updatedAt,
    ingredientId,
  );
  db.prepare(
    `INSERT INTO stock_movements (id, target_type, target_id, target_name, delta, unit, reason, reference_id, created_at)
     VALUES (?, 'ingredient', ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    `mv-${crypto.randomUUID().slice(0, 8)}`,
    ingredientId,
    row.name,
    delta,
    row.unit,
    reason || 'Penyesuaian Manual',
    'MANUAL',
    updatedAt,
  );

  return {
    id: row.id,
    sku: row.sku,
    name: row.name,
    unit: row.unit,
    stock: nextStock,
    minStock: row.min_stock,
    costPerUnit: row.cost_per_unit,
    updatedAt,
  };
}

export function listProducts(): Product[] {
  const rows = db
    .prepare(
      'SELECT * FROM products ORDER BY CASE WHEN image_url IS NOT NULL THEN 0 ELSE 1 END, category ASC, name ASC',
    )
    .all() as Array<{
    id: string;
    name: string;
    category: string;
    description: string;
    image_url: string | null;
    track_stock: number;
    variants_json: string;
    recipe_json: string;
  }>;
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    category: r.category,
    description: r.description,
    imageUrl: r.image_url ?? undefined,
    trackStock: Boolean(r.track_stock),
    variants: JSON.parse(r.variants_json),
    recipe: JSON.parse(r.recipe_json),
  }));
}

export function saveProduct(product: Omit<Product, 'id'> & { id?: string }): Product {
  const id = product.id || `prod-${crypto.randomUUID().slice(0, 8)}`;
  const variants = product.variants.map((v) => ({
    ...v,
    id: v.id || `var-${crypto.randomUUID().slice(0, 8)}`,
    price: Math.max(0, Math.round(v.price)),
    cost: Math.max(0, Math.round(v.cost)),
    stock: Math.max(0, Math.round(v.stock)),
  }));

  db.prepare(
    `INSERT INTO products (id, name, category, description, image_url, track_stock, variants_json, recipe_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       name = excluded.name,
       category = excluded.category,
       description = excluded.description,
       image_url = excluded.image_url,
       track_stock = excluded.track_stock,
       variants_json = excluded.variants_json,
       recipe_json = excluded.recipe_json`,
  ).run(
    id,
    product.name.trim(),
    product.category.trim(),
    product.description?.trim() ?? '',
    product.imageUrl ?? null,
    product.trackStock ? 1 : 0,
    JSON.stringify(variants),
    JSON.stringify(product.recipe ?? []),
  );

  return {
    id,
    name: product.name.trim(),
    category: product.category.trim(),
    description: product.description?.trim() ?? '',
    imageUrl: product.imageUrl,
    trackStock: Boolean(product.trackStock),
    variants,
    recipe: product.recipe ?? [],
  };
}

export function deleteProduct(productId: string): boolean {
  const info = db.prepare('DELETE FROM products WHERE id = ?').run(productId);
  return info.changes > 0;
}

export function listTransactions(limit = 200): Transaction[] {
  const rows = db
    .prepare('SELECT * FROM transactions ORDER BY created_at DESC LIMIT ?')
    .all(limit) as Array<{
    id: string;
    receipt_number: string;
    offline_id: string | null;
    created_at: string;
    cashier_id: string;
    cashier_name: string;
    shift_id: string | null;
    items_json: string;
    subtotal: number;
    item_discount_total: number;
    cart_discount_type: 'percent' | 'nominal';
    cart_discount_value: number;
    cart_discount_amount: number;
    tax_rate: number;
    tax_amount: number;
    grand_total: number;
    estimated_cogs: number;
    payment_method: Transaction['paymentMethod'];
    payment_provider: string;
    payment_reference: string;
    cash_received: number;
    change_amount: number;
    sync_status: Transaction['syncStatus'];
  }>;

  return rows.map((r) => ({
    id: r.id,
    receiptNumber: r.receipt_number,
    offlineId: r.offline_id ?? undefined,
    createdAt: r.created_at,
    cashierId: r.cashier_id,
    cashierName: r.cashier_name,
    shiftId: r.shift_id,
    items: JSON.parse(r.items_json),
    subtotal: r.subtotal,
    itemDiscountTotal: r.item_discount_total,
    cartDiscountType: r.cart_discount_type,
    cartDiscountValue: r.cart_discount_value,
    cartDiscountAmount: r.cart_discount_amount,
    taxRate: r.tax_rate,
    taxAmount: r.tax_amount,
    grandTotal: r.grand_total,
    estimatedCogs: r.estimated_cogs,
    paymentMethod: r.payment_method,
    paymentProvider: r.payment_provider,
    paymentReference: r.payment_reference,
    cashReceived: r.cash_received,
    changeAmount: r.change_amount,
    syncStatus: r.sync_status,
  }));
}

export function listStockMovements(limit = 100): StockMovement[] {
  const rows = db
    .prepare('SELECT * FROM stock_movements ORDER BY created_at DESC LIMIT ?')
    .all(limit) as Array<{
    id: string;
    target_type: StockMovement['targetType'];
    target_id: string;
    target_name: string;
    delta: number;
    unit: string;
    reason: string;
    reference_id: string;
    created_at: string;
  }>;
  return rows.map((r) => ({
    id: r.id,
    targetType: r.target_type,
    targetId: r.target_id,
    targetName: r.target_name,
    delta: r.delta,
    unit: r.unit,
    reason: r.reason,
    referenceId: r.reference_id,
    createdAt: r.created_at,
  }));
}

export interface CreateTransactionInput {
  offlineId?: string;
  createdAt?: string;
  cashierId: string;
  cashierName: string;
  shiftId: string | null;
  items: Array<{
    productId: string;
    variantId: string;
    quantity: number;
    discountPercent: number;
  }>;
  cartDiscountType: 'percent' | 'nominal';
  cartDiscountValue: number;
  paymentMethod: Transaction['paymentMethod'];
  paymentProvider: string;
  paymentReference: string;
  cashReceived: number;
}

export function processTransaction(input: CreateTransactionInput): Transaction {
  if (input.offlineId) {
    const existingRow = db
      .prepare('SELECT * FROM transactions WHERE offline_id = ?')
      .get(input.offlineId) as { id: string } | undefined;
    if (existingRow) {
      const found = listTransactions(500).find((t) => t.id === existingRow.id);
      if (found) return found;
    }
  }

  const products = listProducts();
  const productMap = new Map(products.map((p) => [p.id, p]));
  const settings = getStoreSettings();

  const resolvedCartItems = input.items.map((raw) => {
    const prod = productMap.get(raw.productId);
    if (!prod) {
      throw new Error(`Produk tidak ditemukan: ${raw.productId}`);
    }
    const variant = prod.variants.find((v) => v.id === raw.variantId) ?? prod.variants[0];
    if (!variant) {
      throw new Error(`Varian tidak ditemukan untuk produk ${prod.name}`);
    }
    return {
      productId: prod.id,
      variantId: variant.id,
      name: prod.name,
      variantName: variant.name,
      sku: variant.sku,
      barcode: variant.barcode,
      unitPrice: variant.price,
      unitCost: variant.cost,
      quantity: Math.max(1, Math.floor(raw.quantity)),
      discountPercent: Math.min(100, Math.max(0, Number(raw.discountPercent) || 0)),
    };
  });

  if (resolvedCartItems.length === 0) {
    throw new Error('Keranjang belanja kosong.');
  }

  const totals = calculateCartTotals({
    items: resolvedCartItems,
    cartDiscountType: input.cartDiscountType,
    cartDiscountValue: input.cartDiscountValue,
    taxRate: settings.taxRate,
    cashReceived: input.cashReceived,
  });

  if (input.paymentMethod === 'tunai' && input.cashReceived < totals.grandTotal) {
    throw new Error('Nominal tunai yang diterima kurang dari total belanja.');
  }

  const txId = `tx-${crypto.randomUUID().slice(0, 10)}`;
  const nowIso = input.createdAt || new Date().toISOString();
  const datePart = nowIso.slice(0, 10).replace(/-/g, '');
  const randomSuffix = crypto.randomInt(1000, 9999);
  const receiptNumber = `KN-${datePart}-${randomSuffix}`;

  const ingredientDeductions = calculateIngredientDeductions(resolvedCartItems, products);

  db.exec('BEGIN IMMEDIATE');
  try {
    // 1. Deduct product variant stock & log movement
    for (const item of resolvedCartItems) {
      const prod = productMap.get(item.productId);
      if (!prod || !prod.trackStock) continue;
      const updatedVariants = prod.variants.map((v) =>
        v.id === item.variantId ? { ...v, stock: Math.max(0, v.stock - item.quantity) } : v,
      );
      prod.variants = updatedVariants;
      db.prepare('UPDATE products SET variants_json = ? WHERE id = ?').run(
        JSON.stringify(updatedVariants),
        prod.id,
      );
      db.prepare(
        `INSERT INTO stock_movements (id, target_type, target_id, target_name, delta, unit, reason, reference_id, created_at)
         VALUES (?, 'product_variant', ?, ?, ?, 'pcs', 'Penjualan Kasir', ?, ?)`,
      ).run(
        `mv-${crypto.randomUUID().slice(0, 8)}`,
        item.variantId,
        `${item.name} (${item.variantName})`,
        -item.quantity,
        receiptNumber,
        nowIso,
      );
    }

    // 2. Deduct raw ingredients & log movement
    const getIng = db.prepare('SELECT id, name, unit, stock FROM ingredients WHERE id = ?');
    const updIng = db.prepare('UPDATE ingredients SET stock = ?, updated_at = ? WHERE id = ?');
    const insMove = db.prepare(
      `INSERT INTO stock_movements (id, target_type, target_id, target_name, delta, unit, reason, reference_id, created_at)
       VALUES (?, 'ingredient', ?, ?, ?, ?, 'Pemakaian Resep Transaksi', ?, ?)`,
    );

    for (const ded of ingredientDeductions) {
      const ing = getIng.get(ded.ingredientId) as
        | { id: string; name: string; unit: string; stock: number }
        | undefined;
      if (!ing) continue;
      const nextStock = Math.max(0, Number((ing.stock - ded.quantityToDeduct).toFixed(2)));
      updIng.run(nextStock, nowIso, ing.id);
      insMove.run(
        `mv-${crypto.randomUUID().slice(0, 8)}`,
        ing.id,
        ing.name,
        -ded.quantityToDeduct,
        ing.unit,
        receiptNumber,
        nowIso,
      );
    }

    // 3. Update active shift if provided or open for cashier
    let shiftIdToUse = input.shiftId;
    if (!shiftIdToUse) {
      const openShift = db
        .prepare("SELECT id FROM shifts WHERE user_id = ? AND status = 'open' ORDER BY clock_in_at DESC LIMIT 1")
        .get(input.cashierId) as { id: string } | undefined;
      shiftIdToUse = openShift?.id ?? null;
    }

    if (shiftIdToUse) {
      if (input.paymentMethod === 'tunai') {
        const shiftRow = db
          .prepare('SELECT opening_cash, cash_sales FROM shifts WHERE id = ?')
          .get(shiftIdToUse) as { opening_cash: number; cash_sales: number } | undefined;
        if (shiftRow) {
          const nextCashSales = shiftRow.cash_sales + totals.grandTotal;
          const nextExpected = shiftRow.opening_cash + nextCashSales;
          db.prepare('UPDATE shifts SET cash_sales = ?, expected_cash = ? WHERE id = ?').run(
            nextCashSales,
            nextExpected,
            shiftIdToUse,
          );
        }
      } else {
        db.prepare('UPDATE shifts SET non_cash_sales = non_cash_sales + ? WHERE id = ?').run(
          totals.grandTotal,
          shiftIdToUse,
        );
      }
    }

    // 4. Insert transaction
    db.prepare(
      `INSERT INTO transactions (
        id, receipt_number, offline_id, created_at, cashier_id, cashier_name, shift_id,
        items_json, subtotal, item_discount_total, cart_discount_type, cart_discount_value,
        cart_discount_amount, tax_rate, tax_amount, grand_total, estimated_cogs,
        payment_method, payment_provider, payment_reference, cash_received, change_amount, sync_status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'synced')`,
    ).run(
      txId,
      receiptNumber,
      input.offlineId ?? null,
      nowIso,
      input.cashierId,
      input.cashierName,
      shiftIdToUse,
      JSON.stringify(totals.items),
      totals.subtotal,
      totals.itemDiscountTotal,
      input.cartDiscountType,
      Math.round(input.cartDiscountValue || 0),
      totals.cartDiscountAmount,
      settings.taxRate,
      totals.taxAmount,
      totals.grandTotal,
      totals.estimatedCogs,
      input.paymentMethod,
      input.paymentProvider,
      input.paymentReference || '',
      input.paymentMethod === 'tunai' ? Math.round(input.cashReceived) : 0,
      input.paymentMethod === 'tunai' ? totals.changeAmount : 0,
    );

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return {
    id: txId,
    receiptNumber,
    offlineId: input.offlineId,
    createdAt: nowIso,
    cashierId: input.cashierId,
    cashierName: input.cashierName,
    shiftId: input.shiftId,
    items: totals.items,
    subtotal: totals.subtotal,
    itemDiscountTotal: totals.itemDiscountTotal,
    cartDiscountType: input.cartDiscountType,
    cartDiscountValue: Math.round(input.cartDiscountValue || 0),
    cartDiscountAmount: totals.cartDiscountAmount,
    taxRate: settings.taxRate,
    taxAmount: totals.taxAmount,
    grandTotal: totals.grandTotal,
    estimatedCogs: totals.estimatedCogs,
    paymentMethod: input.paymentMethod,
    paymentProvider: input.paymentProvider,
    paymentReference: input.paymentReference || '',
    cashReceived: input.paymentMethod === 'tunai' ? Math.round(input.cashReceived) : 0,
    changeAmount: input.paymentMethod === 'tunai' ? totals.changeAmount : 0,
    syncStatus: 'synced',
  };
}

export function listShifts(limit = 50): ShiftRecord[] {
  const rows = db.prepare('SELECT * FROM shifts ORDER BY clock_in_at DESC LIMIT ?').all(limit) as Array<{
    id: string;
    user_id: string;
    user_name: string;
    clock_in_at: string;
    clock_out_at: string | null;
    opening_cash: number;
    cash_sales: number;
    non_cash_sales: number;
    expected_cash: number;
    actual_cash: number | null;
    variance: number | null;
    status: 'open' | 'closed';
    notes: string;
  }>;
  return rows.map((r) => ({
    id: r.id,
    userId: r.user_id,
    userName: r.user_name,
    clockInAt: r.clock_in_at,
    clockOutAt: r.clock_out_at,
    openingCash: r.opening_cash,
    cashSales: r.cash_sales,
    nonCashSales: r.non_cash_sales,
    expectedCash: r.expected_cash,
    actualCash: r.actual_cash,
    variance: r.variance,
    status: r.status,
    notes: r.notes,
  }));
}

export function getOpenShiftForUser(userId: string): ShiftRecord | null {
  const row = db
    .prepare("SELECT * FROM shifts WHERE user_id = ? AND status = 'open' ORDER BY clock_in_at DESC LIMIT 1")
    .get(userId) as
    | {
        id: string;
        user_id: string;
        user_name: string;
        clock_in_at: string;
        clock_out_at: string | null;
        opening_cash: number;
        cash_sales: number;
        non_cash_sales: number;
        expected_cash: number;
        actual_cash: number | null;
        variance: number | null;
        status: 'open' | 'closed';
        notes: string;
      }
    | undefined;
  if (!row) return null;
  return {
    id: row.id,
    userId: row.user_id,
    userName: row.user_name,
    clockInAt: row.clock_in_at,
    clockOutAt: row.clock_out_at,
    openingCash: row.opening_cash,
    cashSales: row.cash_sales,
    nonCashSales: row.non_cash_sales,
    expectedCash: row.expected_cash,
    actualCash: row.actual_cash,
    variance: row.variance,
    status: row.status,
    notes: row.notes,
  };
}

export function openShift(userId: string, userName: string, openingCash: number): ShiftRecord {
  const existing = getOpenShiftForUser(userId);
  if (existing) return existing;

  const id = `shf-${crypto.randomUUID().slice(0, 8)}`;
  const clockInAt = new Date().toISOString();
  const cleanOpening = Math.max(0, Math.round(openingCash));

  db.prepare(
    `INSERT INTO shifts (id, user_id, user_name, clock_in_at, opening_cash, cash_sales, non_cash_sales, expected_cash, status, notes)
     VALUES (?, ?, ?, ?, ?, 0, 0, ?, 'open', '')`,
  ).run(id, userId, userName, clockInAt, cleanOpening, cleanOpening);

  return {
    id,
    userId,
    userName,
    clockInAt,
    clockOutAt: null,
    openingCash: cleanOpening,
    cashSales: 0,
    nonCashSales: 0,
    expectedCash: cleanOpening,
    actualCash: null,
    variance: null,
    status: 'open',
    notes: '',
  };
}

export function closeShift(
  shiftId: string,
  actualCash: number,
  notes: string,
): ShiftRecord | null {
  const row = db.prepare('SELECT * FROM shifts WHERE id = ?').get(shiftId) as
    | {
        id: string;
        user_id: string;
        user_name: string;
        clock_in_at: string;
        opening_cash: number;
        cash_sales: number;
        non_cash_sales: number;
      }
    | undefined;
  if (!row) return null;

  const rec = calculateShiftReconciliation(
    {
      openingCash: row.opening_cash,
      cashSales: row.cash_sales,
      nonCashSales: row.non_cash_sales,
    },
    actualCash,
  );
  const clockOutAt = new Date().toISOString();
  const cleanActual = Math.max(0, Math.round(actualCash));

  db.prepare(
    `UPDATE shifts SET clock_out_at = ?, expected_cash = ?, actual_cash = ?, variance = ?, status = 'closed', notes = ? WHERE id = ?`,
  ).run(clockOutAt, rec.expectedCash, cleanActual, rec.variance, notes || '', shiftId);

  return {
    id: row.id,
    userId: row.user_id,
    userName: row.user_name,
    clockInAt: row.clock_in_at,
    clockOutAt,
    openingCash: row.opening_cash,
    cashSales: row.cash_sales,
    nonCashSales: row.non_cash_sales,
    expectedCash: rec.expectedCash,
    actualCash: cleanActual,
    variance: rec.variance,
    status: 'closed',
    notes: notes || '',
  };
}

export function listDriveLogs(limit = 20): DriveSyncLog[] {
  const rows = db
    .prepare('SELECT * FROM drive_sync_logs ORDER BY synced_at DESC LIMIT ?')
    .all(limit) as Array<{
    id: string;
    synced_at: string;
    status: 'success' | 'error';
    files_synced_json: string;
    message: string;
  }>;
  return rows.map((r) => ({
    id: r.id,
    syncedAt: r.synced_at,
    status: r.status,
    filesSynced: JSON.parse(r.files_synced_json),
    message: r.message,
  }));
}

export function recordDriveSyncLog(input: {
  status: 'success' | 'error';
  filesSynced: string[];
  message: string;
  driveFolderId?: string | null;
}): DriveSyncLog {
  const id = `drv-${crypto.randomUUID().slice(0, 8)}`;
  const syncedAt = new Date().toISOString();
  db.prepare(
    `INSERT INTO drive_sync_logs (id, synced_at, status, files_synced_json, message)
     VALUES (?, ?, ?, ?, ?)`,
  ).run(id, syncedAt, input.status, JSON.stringify(input.filesSynced), input.message);

  if (input.status === 'success') {
    updateStoreSettings({
      lastDriveSyncAt: syncedAt,
      ...(input.driveFolderId ? { driveFolderId: input.driveFolderId } : {}),
    });
  }

  return {
    id,
    syncedAt,
    status: input.status,
    filesSynced: input.filesSynced,
    message: input.message,
  };
}

interface StoredDbConfig {
  driver: 'sqlite' | 'mysql';
  host: string;
  port: number;
  database: string;
  username: string;
  password: string;
  tablePrefix: string;
  lastCheckedAt: string | null;
}

function getRawDbConfig(): StoredDbConfig {
  const row = db
    .prepare("SELECT setting_value FROM settings WHERE setting_key = 'database'")
    .get() as { setting_value: string } | undefined;
  if (!row) {
    return {
      driver: 'sqlite',
      host: 'localhost',
      port: 3306,
      database: 'kasirnusa_db',
      username: '',
      password: '',
      tablePrefix: 'kn_',
      lastCheckedAt: null,
    };
  }
  return JSON.parse(row.setting_value) as StoredDbConfig;
}

export function getDatabaseConfigView(): DatabaseConfigView {
  const raw = getRawDbConfig();
  return {
    driver: raw.driver,
    host: raw.host,
    port: raw.port,
    database: raw.database,
    username: raw.username,
    hasPassword: Boolean(raw.password),
    tablePrefix: raw.tablePrefix,
    activeDriver: raw.driver,
    lastCheckedAt: raw.lastCheckedAt,
  };
}

export function updateDatabaseConfig(input: {
  driver: 'sqlite' | 'mysql';
  host: string;
  port: number;
  database: string;
  username: string;
  password?: string;
  tablePrefix: string;
}): DatabaseConfigView {
  const current = getRawDbConfig();
  const next: StoredDbConfig = {
    driver: input.driver === 'mysql' ? 'mysql' : 'sqlite',
    host: (input.host || 'localhost').trim(),
    port: Math.min(65535, Math.max(1, Number(input.port) || 3306)),
    database: (input.database || 'kasirnusa_db').trim(),
    username: (input.username || '').trim(),
    password: input.password !== undefined && input.password !== '' ? input.password : current.password,
    tablePrefix: sanitizeTablePrefix(input.tablePrefix),
    lastCheckedAt: current.lastCheckedAt,
  };
  db.prepare(
    `INSERT INTO settings (setting_key, setting_value) VALUES ('database', ?)
     ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value`,
  ).run(JSON.stringify(next));
  return getDatabaseConfigView();
}

export async function testMysqlConnection(override?: {
  host?: string;
  port?: number;
  database?: string;
  username?: string;
  password?: string;
}): Promise<{ ok: boolean; message: string; serverVersion?: string }> {
  const stored = getRawDbConfig();
  const host = (override?.host ?? stored.host).trim();
  const port = Number(override?.port ?? stored.port) || 3306;
  const database = (override?.database ?? stored.database).trim();
  const user = (override?.username ?? stored.username).trim();
  const password = override?.password || stored.password;

  if (!host || !database || !user) {
    return {
      ok: false,
      message: 'Host, nama database, dan username MySQL harus diisi.',
    };
  }

  let conn: mysql.Connection | null = null;
  try {
    conn = await mysql.createConnection({
      host,
      port,
      user,
      password,
      database,
      connectTimeout: 5000,
    });
    const [rows] = await conn.query('SELECT VERSION() AS version');
    const ver = Array.isArray(rows) && rows[0] ? String((rows[0] as { version: string }).version) : 'MySQL';
    stored.lastCheckedAt = new Date().toISOString();
    db.prepare(
      `INSERT INTO settings (setting_key, setting_value) VALUES ('database', ?)
       ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value`,
    ).run(JSON.stringify(stored));
    return { ok: true, message: `Terhubung ke MySQL/MariaDB (${ver})`, serverVersion: ver };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gagal terhubung ke MySQL';
    return { ok: false, message: msg };
  } finally {
    if (conn) {
      await conn.end().catch(() => {});
    }
  }
}

export async function migrateAndSyncToMysql(): Promise<{ ok: boolean; message: string }> {
  const stored = getRawDbConfig();
  if (!stored.host || !stored.database || !stored.username) {
    return { ok: false, message: 'Lengkapi konfigurasi host, database, dan username MySQL terlebih dahulu.' };
  }

  let conn: mysql.Connection | null = null;
  try {
    conn = await mysql.createConnection({
      host: stored.host,
      port: stored.port,
      user: stored.username,
      password: stored.password,
      database: stored.database,
      multipleStatements: false,
      connectTimeout: 8000,
    });

    const prefix = sanitizeTablePrefix(stored.tablePrefix);
    const schemaSql = generateCpanelSqlSchema(prefix);
    const statements = schemaSql
      .split(';')
      .map((s) => s.trim())
      .filter((s) => s.length > 0 && !s.startsWith('--'));

    for (const stmt of statements) {
      await conn.query(stmt);
    }

    // Sync current ingredients, products, and transactions into MySQL idempotently
    for (const ing of listIngredients()) {
      await conn.execute(
        `INSERT INTO \`${prefix}ingredients\` (id, sku, name, unit, stock, min_stock, cost_per_unit, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE stock = VALUES(stock), min_stock = VALUES(min_stock), cost_per_unit = VALUES(cost_per_unit), updated_at = VALUES(updated_at)`,
        [ing.id, ing.sku, ing.name, ing.unit, ing.stock, ing.minStock, ing.costPerUnit, ing.updatedAt],
      );
    }

    for (const prod of listProducts()) {
      await conn.execute(
        `INSERT INTO \`${prefix}products\` (id, name, category, description, image_url, track_stock, variants_json, recipe_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE name = VALUES(name), variants_json = VALUES(variants_json), recipe_json = VALUES(recipe_json)`,
        [
          prod.id,
          prod.name,
          prod.category,
          prod.description,
          prod.imageUrl ?? null,
          prod.trackStock ? 1 : 0,
          JSON.stringify(prod.variants),
          JSON.stringify(prod.recipe),
        ],
      );
    }

    for (const tx of listTransactions(200)) {
      await conn.execute(
        `INSERT IGNORE INTO \`${prefix}transactions\` (
          id, receipt_number, offline_id, created_at, cashier_id, cashier_name, shift_id,
          items_json, subtotal, item_discount_total, cart_discount_type, cart_discount_value,
          cart_discount_amount, tax_rate, tax_amount, grand_total, estimated_cogs,
          payment_method, payment_provider, payment_reference, cash_received, change_amount, sync_status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          tx.id,
          tx.receiptNumber,
          tx.offlineId ?? null,
          tx.createdAt,
          tx.cashierId,
          tx.cashierName,
          tx.shiftId,
          JSON.stringify(tx.items),
          tx.subtotal,
          tx.itemDiscountTotal,
          tx.cartDiscountType,
          tx.cartDiscountValue,
          tx.cartDiscountAmount,
          tx.taxRate,
          tx.taxAmount,
          tx.grandTotal,
          tx.estimatedCogs,
          tx.paymentMethod,
          tx.paymentProvider,
          tx.paymentReference,
          tx.cashReceived,
          tx.changeAmount,
          tx.syncStatus,
        ],
      );
    }

    return {
      ok: true,
      message: `Skema tabel (${prefix}*) berhasil dibuat dan data terbaru disinkronkan ke MySQL cPanel.`,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gagal migrasi skema MySQL';
    return { ok: false, message: msg };
  } finally {
    if (conn) {
      await conn.end().catch(() => {});
    }
  }
}
