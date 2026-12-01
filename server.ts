import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import type { Request, Response } from 'express';
import {
  requireAuth,
  requireOwner,
  signSessionToken,
  verifyPassword,
  type AuthenticatedRequest,
} from './server/auth.ts';
import { generateCpanelDeployBundle } from './server/cpanelSql.ts';
import {
  adjustIngredientStock,
  closeShift,
  createUser,
  deleteProduct,
  getDatabaseConfigView,
  getOpenShiftForUser,
  getStoreSettings,
  getUserByUsername,
  hasOwnerAccount,
  listDriveLogs,
  listIngredients,
  listProducts,
  listShifts,
  listStockMovements,
  listTransactions,
  listUsers,
  migrateAndSyncToMysql,
  openShift,
  processTransaction,
  recordDriveSyncLog,
  saveIngredient,
  saveProduct,
  testMysqlConnection,
  updateDatabaseConfig,
  updateStoreSettings,
  updateUser,
  type CreateTransactionInput,
} from './server/db.ts';

const app = express();
app.use(express.json({ limit: '2mb' }));

function safeTimingEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

// Health check
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ ok: true, timestamp: new Date().toISOString() });
});

// Auth Status & First-Run Setup
app.get('/api/auth/status', (_req: Request, res: Response) => {
  const envPasscode = (process.env.ADMIN_PASSCODE || '').trim();
  const envOverrideActive = envPasscode.length > 0;
  const ownerExists = hasOwnerAccount();
  const settings = getStoreSettings();

  res.json({
    setupRequired: !envOverrideActive && !ownerExists,
    envOverrideActive,
    storeName: settings.storeName,
  });
});

app.post('/api/auth/setup', (req: Request, res: Response) => {
  const envPasscode = (process.env.ADMIN_PASSCODE || '').trim();
  if (envPasscode.length > 0 || hasOwnerAccount()) {
    res.status(403).json({ error: 'Akun pemilik sudah terdaftar. Silakan login.' });
    return;
  }

  const { username, fullName, password, storeName } = req.body ?? {};
  if (typeof username !== 'string' || username.trim().length < 3) {
    res.status(400).json({ error: 'Username minimal 3 karakter.' });
    return;
  }
  if (typeof fullName !== 'string' || fullName.trim().length < 2) {
    res.status(400).json({ error: 'Nama lengkap minimal 2 karakter.' });
    return;
  }
  if (typeof password !== 'string' || password.length < 6) {
    res.status(400).json({ error: 'Kata sandi minimal 6 karakter.' });
    return;
  }

  try {
    const user = createUser({
      username: username.trim(),
      fullName: fullName.trim(),
      role: 'pemilik',
      password,
    });
    if (typeof storeName === 'string' && storeName.trim().length >= 2) {
      updateStoreSettings({ storeName: storeName.trim() });
    }
    const token = signSessionToken({
      userId: user.id,
      username: user.username,
      fullName: user.fullName,
      role: user.role,
    });
    res.status(201).json({ token, user });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gagal membuat akun pemilik.';
    res.status(400).json({ error: msg });
  }
});

app.post('/api/auth/login', (req: Request, res: Response) => {
  const { username, password } = req.body ?? {};
  if (typeof username !== 'string' || typeof password !== 'string' || !username.trim() || !password) {
    res.status(400).json({ error: 'Username dan kata sandi wajib diisi.' });
    return;
  }

  const cleanUser = username.trim();
  const envPasscode = (process.env.ADMIN_PASSCODE || '').trim();
  const envUsername = (process.env.ADMIN_USERNAME || 'admin').trim();

  if (envPasscode.length > 0 && cleanUser.toLowerCase() === envUsername.toLowerCase()) {
    if (!safeTimingEqual(password, envPasscode)) {
      res.status(401).json({ error: 'Username atau kata sandi salah.' });
      return;
    }
    const user = {
      id: 'env-owner',
      username: envUsername,
      fullName: 'Pemilik Toko',
      role: 'pemilik' as const,
      active: true,
      createdAt: new Date().toISOString(),
    };
    const token = signSessionToken({
      userId: user.id,
      username: user.username,
      fullName: user.fullName,
      role: user.role,
    });
    res.json({ token, user });
    return;
  }

  const dbUser = getUserByUsername(cleanUser);
  if (!dbUser || !dbUser.active || !verifyPassword(password, dbUser.password_hash)) {
    res.status(401).json({ error: 'Username atau kata sandi salah.' });
    return;
  }

  const user = {
    id: dbUser.id,
    username: dbUser.username,
    fullName: dbUser.full_name,
    role: dbUser.role,
    active: Boolean(dbUser.active),
    createdAt: dbUser.created_at,
  };
  const token = signSessionToken({
    userId: user.id,
    username: user.username,
    fullName: user.fullName,
    role: user.role,
  });
  res.json({ token, user });
});

app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  res.json({ user: req.authUser });
});

// Bootstrap all operational POS data
app.get('/api/bootstrap', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const isOwner = req.authUser?.role === 'pemilik';
  res.json({
    products: listProducts(),
    ingredients: listIngredients(),
    settings: getStoreSettings(),
    activeShift: req.authUser ? getOpenShiftForUser(req.authUser.userId) : null,
    shifts: listShifts(50),
    transactions: listTransactions(250),
    stockMovements: listStockMovements(100),
    users: isOwner ? listUsers() : [],
    driveLogs: listDriveLogs(20),
    dbConfig: isOwner ? getDatabaseConfigView() : null,
  });
});

// Products & Variants
app.get('/api/products', requireAuth, (_req: Request, res: Response) => {
  res.json({ products: listProducts() });
});

app.post('/api/products', requireAuth, requireOwner, (req: Request, res: Response) => {
  const { name, category, description, imageUrl, trackStock, variants, recipe } = req.body ?? {};
  if (typeof name !== 'string' || !name.trim() || !Array.isArray(variants) || variants.length === 0) {
    res.status(400).json({ error: 'Nama produk dan minimal 1 varian wajib diisi.' });
    return;
  }
  const saved = saveProduct({
    name,
    category: typeof category === 'string' && category.trim() ? category.trim() : 'Umum',
    description: typeof description === 'string' ? description : '',
    imageUrl: typeof imageUrl === 'string' && imageUrl.trim() ? imageUrl.trim() : undefined,
    trackStock: trackStock !== false,
    variants,
    recipe: Array.isArray(recipe) ? recipe : [],
  });
  res.status(201).json({ product: saved });
});

app.put('/api/products/:id', requireAuth, requireOwner, (req: Request, res: Response) => {
  const id = String(req.params.id);
  const { name, category, description, imageUrl, trackStock, variants, recipe } = req.body ?? {};
  if (typeof name !== 'string' || !name.trim() || !Array.isArray(variants) || variants.length === 0) {
    res.status(400).json({ error: 'Data produk dan varian tidak valid.' });
    return;
  }
  const saved = saveProduct({
    id,
    name,
    category: typeof category === 'string' && category.trim() ? category.trim() : 'Umum',
    description: typeof description === 'string' ? description : '',
    imageUrl: typeof imageUrl === 'string' && imageUrl.trim() ? imageUrl.trim() : undefined,
    trackStock: trackStock !== false,
    variants,
    recipe: Array.isArray(recipe) ? recipe : [],
  });
  res.json({ product: saved });
});

app.delete('/api/products/:id', requireAuth, requireOwner, (req: Request, res: Response) => {
  const ok = deleteProduct(String(req.params.id));
  if (!ok) {
    res.status(404).json({ error: 'Produk tidak ditemukan.' });
    return;
  }
  res.json({ ok: true });
});

// Ingredients (Stok Bahan)
app.get('/api/ingredients', requireAuth, (_req: Request, res: Response) => {
  res.json({ ingredients: listIngredients() });
});

app.post('/api/ingredients', requireAuth, requireOwner, (req: Request, res: Response) => {
  const { sku, name, unit, stock, minStock, costPerUnit } = req.body ?? {};
  if (typeof sku !== 'string' || !sku.trim() || typeof name !== 'string' || !name.trim()) {
    res.status(400).json({ error: 'SKU dan nama bahan baku wajib diisi.' });
    return;
  }
  const saved = saveIngredient({
    sku,
    name,
    unit: unit || 'gram',
    stock: Number(stock) || 0,
    minStock: Number(minStock) || 0,
    costPerUnit: Number(costPerUnit) || 0,
  });
  res.status(201).json({ ingredient: saved });
});

app.put('/api/ingredients/:id', requireAuth, requireOwner, (req: Request, res: Response) => {
  const id = String(req.params.id);
  const { sku, name, unit, stock, minStock, costPerUnit } = req.body ?? {};
  if (typeof sku !== 'string' || !sku.trim() || typeof name !== 'string' || !name.trim()) {
    res.status(400).json({ error: 'SKU dan nama bahan baku wajib diisi.' });
    return;
  }
  const saved = saveIngredient({
    id,
    sku,
    name,
    unit: unit || 'gram',
    stock: Number(stock) || 0,
    minStock: Number(minStock) || 0,
    costPerUnit: Number(costPerUnit) || 0,
  });
  res.json({ ingredient: saved });
});

app.post('/api/ingredients/:id/adjust', requireAuth, requireOwner, (req: Request, res: Response) => {
  const id = String(req.params.id);
  const { delta, reason } = req.body ?? {};
  if (typeof delta !== 'number' || !Number.isFinite(delta) || delta === 0) {
    res.status(400).json({ error: 'Jumlah penyesuaian stok tidak valid.' });
    return;
  }
  const updated = adjustIngredientStock(id, delta, typeof reason === 'string' ? reason : 'Restok Bahan');
  if (!updated) {
    res.status(404).json({ error: 'Bahan baku tidak ditemukan.' });
    return;
  }
  res.json({ ingredient: updated });
});

// Transactions & Offline Sync
app.get('/api/transactions', requireAuth, (_req: Request, res: Response) => {
  res.json({ transactions: listTransactions(250) });
});

app.post('/api/transactions', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const body = req.body ?? {};
    const txInput: CreateTransactionInput = {
      offlineId: typeof body.offlineId === 'string' ? body.offlineId : undefined,
      createdAt: typeof body.createdAt === 'string' ? body.createdAt : undefined,
      cashierId: req.authUser!.userId,
      cashierName: req.authUser!.fullName,
      shiftId: typeof body.shiftId === 'string' ? body.shiftId : null,
      items: Array.isArray(body.items) ? body.items : [],
      cartDiscountType: body.cartDiscountType === 'percent' ? 'percent' : 'nominal',
      cartDiscountValue: Number(body.cartDiscountValue) || 0,
      paymentMethod: body.paymentMethod || 'tunai',
      paymentProvider: String(body.paymentProvider || 'Tunai'),
      paymentReference: String(body.paymentReference || ''),
      cashReceived: Number(body.cashReceived) || 0,
    };

    const transaction = processTransaction(txInput);
    res.status(201).json({
      transaction,
      products: listProducts(),
      ingredients: listIngredients(),
      stockMovements: listStockMovements(50),
      activeShift: getOpenShiftForUser(req.authUser!.userId),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gagal memproses transaksi.';
    res.status(400).json({ error: msg });
  }
});

app.post('/api/transactions/sync', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const queue = Array.isArray(req.body?.transactions) ? req.body.transactions : [];
  const synced: ReturnType<typeof processTransaction>[] = [];
  const errors: Array<{ offlineId?: string; error: string }> = [];

  for (const item of queue) {
    try {
      const tx = processTransaction({
        offlineId: typeof item.offlineId === 'string' ? item.offlineId : undefined,
        createdAt: typeof item.createdAt === 'string' ? item.createdAt : undefined,
        cashierId: req.authUser!.userId,
        cashierName: item.cashierName || req.authUser!.fullName,
        shiftId: typeof item.shiftId === 'string' ? item.shiftId : null,
        items: Array.isArray(item.items) ? item.items : [],
        cartDiscountType: item.cartDiscountType === 'percent' ? 'percent' : 'nominal',
        cartDiscountValue: Number(item.cartDiscountValue) || 0,
        paymentMethod: item.paymentMethod || 'tunai',
        paymentProvider: String(item.paymentProvider || 'Tunai'),
        paymentReference: String(item.paymentReference || ''),
        cashReceived: Number(item.cashReceived) || 0,
      });
      synced.push(tx);
    } catch (err) {
      errors.push({
        offlineId: item?.offlineId,
        error: err instanceof Error ? err.message : 'Sync failed',
      });
    }
  }

  res.json({
    synced,
    errors,
    products: listProducts(),
    ingredients: listIngredients(),
    transactions: listTransactions(250),
    shifts: listShifts(50),
    activeShift: getOpenShiftForUser(req.authUser!.userId),
  });
});

// Shifts
app.get('/api/shifts', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  res.json({
    shifts: listShifts(50),
    activeShift: getOpenShiftForUser(req.authUser!.userId),
  });
});

app.post('/api/shifts/open', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const openingCash = Number(req.body?.openingCash) || 0;
  const shift = openShift(req.authUser!.userId, req.authUser!.fullName, openingCash);
  res.status(201).json({ shift, shifts: listShifts(50) });
});

app.post('/api/shifts/close', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const { shiftId, actualCash, notes } = req.body ?? {};
  if (typeof shiftId !== 'string' || !shiftId) {
    res.status(400).json({ error: 'ID shift tidak valid.' });
    return;
  }
  const closed = closeShift(shiftId, Number(actualCash) || 0, typeof notes === 'string' ? notes : '');
  if (!closed) {
    res.status(404).json({ error: 'Shift tidak ditemukan.' });
    return;
  }
  res.json({ shift: closed, shifts: listShifts(50), activeShift: null });
});

// Staff Management (Pemilik only)
app.get('/api/users', requireAuth, requireOwner, (_req: Request, res: Response) => {
  res.json({ users: listUsers() });
});

app.post('/api/users', requireAuth, requireOwner, (req: Request, res: Response) => {
  const { username, fullName, role, password } = req.body ?? {};
  if (typeof username !== 'string' || username.trim().length < 3) {
    res.status(400).json({ error: 'Username minimal 3 karakter.' });
    return;
  }
  if (typeof fullName !== 'string' || fullName.trim().length < 2) {
    res.status(400).json({ error: 'Nama lengkap wajib diisi.' });
    return;
  }
  if (typeof password !== 'string' || password.length < 6) {
    res.status(400).json({ error: 'Kata sandi minimal 6 karakter.' });
    return;
  }
  try {
    const user = createUser({
      username,
      fullName,
      role: role === 'pemilik' ? 'pemilik' : 'kasir',
      password,
    });
    res.status(201).json({ user });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menambah karyawan.' });
  }
});

app.patch('/api/users/:id', requireAuth, requireOwner, (req: Request, res: Response) => {
  const id = String(req.params.id);
  const { fullName, role, active, password } = req.body ?? {};
  const updated = updateUser(id, {
    fullName: typeof fullName === 'string' ? fullName : undefined,
    role: role === 'pemilik' || role === 'kasir' ? role : undefined,
    active: typeof active === 'boolean' ? active : undefined,
    password: typeof password === 'string' ? password : undefined,
  });
  if (!updated) {
    res.status(404).json({ error: 'Karyawan tidak ditemukan.' });
    return;
  }
  res.json({ user: updated });
});

// Store Settings & Drive Sync Logs
app.put('/api/settings', requireAuth, requireOwner, (req: Request, res: Response) => {
  const next = updateStoreSettings(req.body ?? {});
  res.json({ settings: next });
});

app.post('/api/drive/log', requireAuth, (req: Request, res: Response) => {
  const { status, filesSynced, message, driveFolderId } = req.body ?? {};
  const log = recordDriveSyncLog({
    status: status === 'error' ? 'error' : 'success',
    filesSynced: Array.isArray(filesSynced) ? filesSynced.map(String) : [],
    message: typeof message === 'string' ? message : '',
    driveFolderId: typeof driveFolderId === 'string' ? driveFolderId : undefined,
  });
  res.json({ log, settings: getStoreSettings(), driveLogs: listDriveLogs(20) });
});

// Database & cPanel Config (Pemilik only)
app.get('/api/db/config', requireAuth, requireOwner, (_req: Request, res: Response) => {
  res.json({ dbConfig: getDatabaseConfigView() });
});

app.put('/api/db/config', requireAuth, requireOwner, (req: Request, res: Response) => {
  const body = req.body ?? {};
  const saved = updateDatabaseConfig({
    driver: body.driver === 'mysql' ? 'mysql' : 'sqlite',
    host: String(body.host || 'localhost'),
    port: Number(body.port) || 3306,
    database: String(body.database || 'kasirnusa_db'),
    username: String(body.username || ''),
    password: typeof body.password === 'string' ? body.password : undefined,
    tablePrefix: String(body.tablePrefix || 'kn_'),
  });
  res.json({ dbConfig: saved });
});

app.post('/api/db/test', requireAuth, requireOwner, async (req: Request, res: Response) => {
  const body = req.body ?? {};
  if (body.driver === 'sqlite') {
    res.json({ ok: true, message: 'SQLite Lokal aktif dan terhubung (data/kasirnusa.db).' });
    return;
  }
  const result = await testMysqlConnection({
    host: typeof body.host === 'string' ? body.host : undefined,
    port: body.port ? Number(body.port) : undefined,
    database: typeof body.database === 'string' ? body.database : undefined,
    username: typeof body.username === 'string' ? body.username : undefined,
    password: typeof body.password === 'string' && body.password !== '' ? body.password : undefined,
  });
  res.json(result);
});

app.post('/api/db/migrate', requireAuth, requireOwner, async (_req: Request, res: Response) => {
  const result = await migrateAndSyncToMysql();
  res.status(result.ok ? 200 : 400).json(result);
});

app.get('/api/db/cpanel-files', requireAuth, requireOwner, (_req: Request, res: Response) => {
  const cfg = getDatabaseConfigView();
  const bundle = generateCpanelDeployBundle({
    host: cfg.host,
    port: cfg.port,
    database: cfg.database,
    username: cfg.username,
    tablePrefix: cfg.tablePrefix,
  });
  res.json(bundle);
});

async function startServer() {
  const port = Number(process.env.PORT || 3000);
  const isProd = process.env.NODE_ENV === 'production';
  const httpServer = http.createServer(app);

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (req: Request, res: Response, next) => {
        if (req.path.startsWith('/api/')) {
          next();
          return;
        }
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`KasirNusa POS server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Server failed to start:', err);
  process.exit(1);
});
