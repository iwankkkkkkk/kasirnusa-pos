import React, { useCallback, useEffect, useState } from 'react';
import type { User as FirebaseUser } from 'firebase/auth';
import {
  BarChart3,
  Boxes,
  Cloud,
  Database,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  ShoppingCart,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import { AuthScreen } from './components/AuthScreen.tsx';
import { DatabaseCpanelView } from './components/DatabaseCpanelView.tsx';
import { DriveSyncView } from './components/DriveSyncView.tsx';
import { InventoryView } from './components/InventoryView.tsx';
import { PosWorkspace } from './components/PosWorkspace.tsx';
import { PWAInstallButton } from './components/PWAInstallButton.tsx';
import { ReceiptModal } from './components/ReceiptModal.tsx';
import { ReportsView } from './components/ReportsView.tsx';
import { StaffShiftView } from './components/StaffShiftView.tsx';
import { useOnlineStatus } from './hooks/usePWAInstall.ts';
import type {
  CartItem,
  DatabaseConfigView,
  DriveSyncLog,
  Ingredient,
  PaymentMethod,
  Product,
  ShiftRecord,
  StockMovement,
  StoreSettings,
  Transaction,
  UserAccount,
} from './types.ts';
import {
  getDriveAccessToken,
  googleDriveSignIn,
  googleDriveSignOut,
  initDriveAuth,
  syncPosDataToGoogleDrive,
} from './utils/googleDriveSync.ts';
import {
  enqueueOfflineTransaction,
  getOfflineQueue,
  loadOfflineSnapshot,
  removeOfflineQueueItems,
  saveOfflineSnapshot,
  type QueuedOfflineTransaction,
} from './utils/offlineDb.ts';
import {
  calculateCartTotals,
  calculateIngredientDeductions,
} from './utils/posCalculations.ts';

type AppTab = 'pos' | 'inventory' | 'reports' | 'staff' | 'drive' | 'database';

const DEFAULT_SETTINGS: StoreSettings = {
  storeName: 'Kopi & Dapur Nusantara',
  storeAddress: 'Jl. Kemang Raya No. 48, Jakarta Selatan',
  storePhone: '021-7194820',
  taxRate: 11,
  receiptFooter: 'Terima kasih atas kunjungan Anda!',
  autoSyncDrive: false,
  driveFolderId: null,
  lastDriveSyncAt: null,
};

export default function App() {
  const isOnline = useOnlineStatus();

  const [authChecking, setAuthChecking] = useState(true);
  const [setupRequired, setSetupRequired] = useState(false);
  const [initialStoreName, setInitialStoreName] = useState('Kopi & Dapur Nusantara');
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [currentUser, setCurrentUser] = useState<UserAccount | null>(null);

  const [activeTab, setActiveTab] = useState<AppTab>('pos');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('kasirnusa_sidebar_collapsed') === 'true';
    } catch {
      return false;
    }
  });

  const toggleSidebarCollapsed = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('kasirnusa_sidebar_collapsed', String(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const [products, setProducts] = useState<Product[]>([]);
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [settings, setSettings] = useState<StoreSettings>(DEFAULT_SETTINGS);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [shifts, setShifts] = useState<ShiftRecord[]>([]);
  const [activeShift, setActiveShift] = useState<ShiftRecord | null>(null);
  const [stockMovements, setStockMovements] = useState<StockMovement[]>([]);
  const [users, setUsers] = useState<UserAccount[]>([]);
  const [driveLogs, setDriveLogs] = useState<DriveSyncLog[]>([]);
  const [dbConfig, setDbConfig] = useState<DatabaseConfigView | null>(null);

  const [offlineQueue, setOfflineQueue] = useState<QueuedOfflineTransaction[]>([]);
  const [syncingOffline, setSyncingOffline] = useState(false);
  const [receiptTx, setReceiptTx] = useState<Transaction | null>(null);

  // Google Drive Auth & Sync State
  const [driveUser, setDriveUser] = useState<FirebaseUser | null>(null);
  const [needsDriveAuth, setNeedsDriveAuth] = useState(true);
  const [isSyncingDrive, setIsSyncingDrive] = useState(false);
  const [confirmDriveSyncModal, setConfirmDriveSyncModal] = useState(false);

  // 1. Check initial auth status
  useEffect(() => {
    fetch('/api/auth/status')
      .then((r) => r.json())
      .then((data) => {
        setSetupRequired(Boolean(data.setupRequired));
        if (data.storeName) setInitialStoreName(data.storeName);
      })
      .catch(() => {})
      .finally(() => setAuthChecking(false));
  }, []);

  // 2. Listen for Firebase Google Drive Auth state
  useEffect(() => {
    const unsub = initDriveAuth(
      (u) => {
        setDriveUser(u);
        setNeedsDriveAuth(false);
      },
      () => {
        setNeedsDriveAuth(true);
      },
    );
    return () => unsub();
  }, []);

  // 3. Load offline queue on mount
  useEffect(() => {
    getOfflineQueue().then(setOfflineQueue);
  }, []);

  // 4. Hydrate workspace after authentication
  const loadWorkspace = useCallback(async (token: string) => {
    try {
      const res = await fetch('/api/bootstrap', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error('Bootstrap failed');
      const data = await res.json();
      setProducts(data.products ?? []);
      setIngredients(data.ingredients ?? []);
      setSettings(data.settings ?? DEFAULT_SETTINGS);
      setActiveShift(data.activeShift ?? null);
      setShifts(data.shifts ?? []);
      setTransactions(data.transactions ?? []);
      setStockMovements(data.stockMovements ?? []);
      setUsers(data.users ?? []);
      setDriveLogs(data.driveLogs ?? []);
      setDbConfig(data.dbConfig ?? null);

      await saveOfflineSnapshot({
        products: data.products ?? [],
        ingredients: data.ingredients ?? [],
        settings: data.settings ?? DEFAULT_SETTINGS,
        transactions: data.transactions ?? [],
        updatedAt: new Date().toISOString(),
      });
    } catch {
      const cached = await loadOfflineSnapshot();
      if (cached) {
        setProducts(cached.products);
        setIngredients(cached.ingredients);
        setSettings(cached.settings);
        setTransactions(cached.transactions);
      }
    }
  }, []);

  useEffect(() => {
    if (authToken) {
      loadWorkspace(authToken);
    }
  }, [authToken, loadWorkspace]);

  // 5. Execute Google Drive Sync
  const executeDriveSync = useCallback(
    async (txList: Transaction[], ingList: Ingredient[], cfg: StoreSettings) => {
      if (!authToken || !getDriveAccessToken()) return;
      setIsSyncingDrive(true);
      try {
        const result = await syncPosDataToGoogleDrive({
          transactions: txList,
          ingredients: ingList,
          settings: cfg,
        });
        const logRes = await fetch('/api/drive/log', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authToken}`,
          },
          body: JSON.stringify({
            status: 'success',
            filesSynced: result.filesSynced,
            message: 'Data penjualan dan stok bahan berhasil disinkronkan ke Google Drive.',
            driveFolderId: result.folderId,
          }),
        });
        if (logRes.ok) {
          const logData = await logRes.json();
          setSettings(logData.settings);
          setDriveLogs(logData.driveLogs);
        }
      } catch (err) {
        if (authToken) {
          const logRes = await fetch('/api/drive/log', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${authToken}`,
            },
            body: JSON.stringify({
              status: 'error',
              filesSynced: [],
              message: err instanceof Error ? err.message : 'Gagal sinkronisasi ke Google Drive.',
            }),
          }).catch(() => null);
          if (logRes?.ok) {
            const logData = await logRes.json();
            setDriveLogs(logData.driveLogs);
          }
        }
      } finally {
        setIsSyncingDrive(false);
      }
    },
    [authToken],
  );

  // 6. Sync pending offline transactions when back online
  const syncOfflineQueue = useCallback(async () => {
    if (!authToken || !isOnline || syncingOffline) return;
    const queue = await getOfflineQueue();
    if (queue.length === 0) return;

    setSyncingOffline(true);
    try {
      const res = await fetch('/api/transactions/sync', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          transactions: queue.map((q) => q.payload),
        }),
      });
      if (!res.ok) return;
      const data = await res.json();
      const syncedIds = (data.synced as Transaction[])
        .map((t) => t.offlineId)
        .filter((id): id is string => Boolean(id));

      await removeOfflineQueueItems(syncedIds);
      const remaining = await getOfflineQueue();
      setOfflineQueue(remaining);

      setProducts(data.products);
      setIngredients(data.ingredients);
      setTransactions(data.transactions);
      setShifts(data.shifts);
      setActiveShift(data.activeShift);

      await saveOfflineSnapshot({
        products: data.products,
        ingredients: data.ingredients,
        settings,
        transactions: data.transactions,
        updatedAt: new Date().toISOString(),
      });

      if (settings.autoSyncDrive && getDriveAccessToken()) {
        await executeDriveSync(data.transactions, data.ingredients, settings);
      }
    } finally {
      setSyncingOffline(false);
    }
  }, [authToken, isOnline, syncingOffline, settings, executeDriveSync]);

  useEffect(() => {
    if (isOnline && authToken && offlineQueue.length > 0) {
      syncOfflineQueue();
    }
  }, [isOnline, authToken, offlineQueue.length, syncOfflineQueue]);

  // 7. Handle POS Checkout (Online or Offline Queue fallback)
  const handlePosCheckout = async (params: {
    items: CartItem[];
    cartDiscountType: 'percent' | 'nominal';
    cartDiscountValue: number;
    paymentMethod: PaymentMethod;
    paymentProvider: string;
    paymentReference: string;
    cashReceived: number;
  }) => {
    const offlineId = `off-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const nowIso = new Date().toISOString();

    const apiPayload = {
      offlineId,
      createdAt: nowIso,
      shiftId: activeShift?.id ?? null,
      items: params.items.map((i) => ({
        productId: i.productId,
        variantId: i.variantId,
        quantity: i.quantity,
        discountPercent: i.discountPercent,
      })),
      cartDiscountType: params.cartDiscountType,
      cartDiscountValue: params.cartDiscountValue,
      paymentMethod: params.paymentMethod,
      paymentProvider: params.paymentProvider,
      paymentReference: params.paymentReference,
      cashReceived: params.cashReceived,
    };

    const queueLocally = async () => {
      const totals = calculateCartTotals({
        items: params.items,
        cartDiscountType: params.cartDiscountType,
        cartDiscountValue: params.cartDiscountValue,
        taxRate: settings.taxRate,
        cashReceived: params.cashReceived,
      });
      const previewTx: Transaction = {
        id: offlineId,
        receiptNumber: `OFF-${nowIso.slice(11, 19).replace(/:/g, '')}`,
        offlineId,
        createdAt: nowIso,
        cashierId: currentUser!.id,
        cashierName: currentUser!.fullName,
        shiftId: activeShift?.id ?? null,
        items: totals.items,
        subtotal: totals.subtotal,
        itemDiscountTotal: totals.itemDiscountTotal,
        cartDiscountType: params.cartDiscountType,
        cartDiscountValue: params.cartDiscountValue,
        cartDiscountAmount: totals.cartDiscountAmount,
        taxRate: settings.taxRate,
        taxAmount: totals.taxAmount,
        grandTotal: totals.grandTotal,
        estimatedCogs: totals.estimatedCogs,
        paymentMethod: params.paymentMethod,
        paymentProvider: params.paymentProvider,
        paymentReference: params.paymentReference,
        cashReceived: params.paymentMethod === 'tunai' ? params.cashReceived : 0,
        changeAmount: params.paymentMethod === 'tunai' ? totals.changeAmount : 0,
        syncStatus: 'pending_offline',
      };

      await enqueueOfflineTransaction({
        offlineId,
        createdAt: nowIso,
        payload: {
          ...apiPayload,
          cashierName: currentUser!.fullName,
        },
        previewTransaction: previewTx,
      });

      const deductions = calculateIngredientDeductions(params.items, products);
      const dedMap = new Map(deductions.map((d) => [d.ingredientId, d.quantityToDeduct]));

      const nextProducts = products.map((p) => ({
        ...p,
        variants: p.variants.map((v) => {
          const sold = params.items.find((ci) => ci.variantId === v.id)?.quantity ?? 0;
          return sold > 0 ? { ...v, stock: Math.max(0, v.stock - sold) } : v;
        }),
      }));
      const nextIngredients = ingredients.map((ing) => {
        const used = dedMap.get(ing.id) ?? 0;
        return used > 0
          ? { ...ing, stock: Math.max(0, Number((ing.stock - used).toFixed(2))) }
          : ing;
      });
      const nextTransactions = [previewTx, ...transactions];

      setProducts(nextProducts);
      setIngredients(nextIngredients);
      setTransactions(nextTransactions);
      setOfflineQueue(await getOfflineQueue());
      await saveOfflineSnapshot({
        products: nextProducts,
        ingredients: nextIngredients,
        settings,
        transactions: nextTransactions,
        updatedAt: nowIso,
      });

      setReceiptTx(previewTx);
    };

    if (!isOnline) {
      await queueLocally();
      return;
    }

    try {
      const res = await fetch('/api/transactions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify(apiPayload),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'Gagal menyimpan transaksi.');
      }
      const data = await res.json();
      const nextTransactions = [data.transaction, ...transactions];
      setProducts(data.products);
      setIngredients(data.ingredients);
      setStockMovements(data.stockMovements);
      setActiveShift(data.activeShift);
      setTransactions(nextTransactions);
      setReceiptTx(data.transaction);

      await saveOfflineSnapshot({
        products: data.products,
        ingredients: data.ingredients,
        settings,
        transactions: nextTransactions,
        updatedAt: new Date().toISOString(),
      });

      if (settings.autoSyncDrive && getDriveAccessToken()) {
        executeDriveSync(nextTransactions, data.ingredients, settings);
      }
    } catch (err) {
      if (err instanceof TypeError) {
        await queueLocally();
        return;
      }
      throw err;
    }
  };

  const handleLogout = () => {
    setAuthToken(null);
    setCurrentUser(null);
    setActiveTab('pos');
  };

  if (authChecking) {
    return (
      <div className="min-h-screen liquid-canvas flex items-center justify-center text-sm text-slate-700">
        Memuat KasirNusa POS...
      </div>
    );
  }

  if (!authToken || !currentUser) {
    return (
      <AuthScreen
        setupRequired={setupRequired}
        initialStoreName={initialStoreName}
        onAuthenticated={(token, user) => {
          setSetupRequired(false);
          setAuthToken(token);
          setCurrentUser(user);
        }}
      />
    );
  }

  const isOwner = currentUser.role === 'pemilik';
  const navItems: Array<{
    id: AppTab;
    label: string;
    Icon: React.ComponentType<{ className?: string }>;
    ownerOnly?: boolean;
  }> = [
    { id: 'pos', label: 'Kasir (POS)', Icon: ShoppingCart },
    { id: 'inventory', label: 'Stok Produk & Bahan', Icon: Boxes },
    { id: 'reports', label: 'Laporan Keuangan', Icon: BarChart3 },
    { id: 'staff', label: 'Karyawan & Shift', Icon: Users },
    { id: 'drive', label: 'Google Drive Sync', Icon: Cloud, ownerOnly: true },
    { id: 'database', label: 'Database & cPanel', Icon: Database, ownerOnly: true },
  ];

  const visibleNavItems = navItems.filter((item) => !item.ownerOnly || isOwner);
  const lowStockCount = ingredients.filter((i) => i.stock <= i.minStock).length;

  return (
    <div className="min-h-screen liquid-canvas flex flex-col lg:flex-row">
      {/* Liquid Glass Floating Sidebar (Desktop — Minimizable) */}
      <aside
        data-collapsed={sidebarCollapsed ? 'true' : 'false'}
        className={`hidden lg:flex lg:flex-col lg:fixed lg:inset-y-3 lg:left-3 z-40 rounded-2xl liquid-glass-strong transition-all duration-200 ease-out ${
          sidebarCollapsed ? 'lg:w-20' : 'lg:w-64'
        }`}
      >
        <div
          className={`px-3.5 py-4 border-b border-slate-200/60 flex items-center ${
            sidebarCollapsed ? 'justify-center flex-col gap-2.5' : 'justify-between gap-2'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-600/95 shadow-sm flex items-center justify-center font-display font-bold text-white text-sm shrink-0">
              KN
            </div>
            {!sidebarCollapsed && (
              <div className="min-w-0">
                <div className="font-display font-bold text-sm text-slate-900 truncate">
                  {settings.storeName}
                </div>
                <div className="text-[11px] text-slate-500 truncate">KasirNusa POS</div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={toggleSidebarCollapsed}
            aria-label={sidebarCollapsed ? 'Perluas bilah navigasi' : 'Perkecil bilah navigasi'}
            aria-expanded={!sidebarCollapsed}
            title={sidebarCollapsed ? 'Perluas bilah navigasi' : 'Perkecil bilah navigasi'}
            className="rounded-lg p-1.5 text-slate-600 hover:bg-white/80 hover:text-slate-900 transition-colors shrink-0"
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen className="w-4 h-4" />
            ) : (
              <PanelLeftClose className="w-4 h-4" />
            )}
          </button>
        </div>

        <nav aria-label="Menu Utama" className="flex-1 px-2.5 py-4 space-y-1.5 overflow-y-auto">
          {visibleNavItems.map(({ id, label, Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                aria-label={label}
                title={sidebarCollapsed ? label : undefined}
                className={`relative w-full flex items-center ${
                  sidebarCollapsed ? 'justify-center px-2 py-2.5' : 'justify-between gap-2.5 px-3 py-2.5'
                } rounded-xl text-xs font-semibold transition-all whitespace-nowrap ${
                  active
                    ? 'bg-emerald-600 text-white shadow-sm'
                    : 'text-slate-700 hover:bg-white/75 hover:text-slate-900'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" />
                  {!sidebarCollapsed && <span className="truncate">{label}</span>}
                </span>
                {id === 'inventory' && lowStockCount > 0 && (
                  <span
                    className={`font-mono text-[10px] tabular-nums ${
                      sidebarCollapsed
                        ? 'absolute top-1 right-1.5 text-amber-600 font-bold'
                        : active
                          ? 'text-emerald-100'
                          : 'text-amber-700 font-bold'
                    }`}
                  >
                    {lowStockCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-slate-200/60 space-y-2.5">
          {!sidebarCollapsed && <PWAInstallButton />}
          <div
            className={`flex items-center ${
              sidebarCollapsed ? 'justify-center flex-col gap-2' : 'justify-between gap-2'
            } text-xs`}
          >
            {sidebarCollapsed ? (
              <div
                title={`${currentUser.fullName} (${currentUser.role})`}
                className="w-8 h-8 rounded-full bg-slate-900/90 text-white flex items-center justify-center font-display font-bold text-xs"
              >
                {currentUser.fullName.slice(0, 2).toUpperCase()}
              </div>
            ) : (
              <div className="min-w-0">
                <div className="font-semibold text-slate-900 truncate">{currentUser.fullName}</div>
                <div className="text-[11px] text-slate-500 capitalize truncate">
                  {currentUser.role} · @{currentUser.username}
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={handleLogout}
              aria-label="Keluar dari akun"
              title="Keluar"
              className="rounded-lg p-2 text-slate-600 hover:bg-white/80 hover:text-red-600 transition-colors shrink-0"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div
        className={`flex-1 flex flex-col min-w-0 transition-all duration-200 ease-out ${
          sidebarCollapsed ? 'lg:pl-24' : 'lg:pl-[17.5rem]'
        }`}
      >
        {/* Liquid Glass Top Header */}
        <header className="sticky top-0 lg:top-3 z-30 lg:mx-6 lg:mt-3 lg:rounded-2xl liquid-glass px-4 lg:px-6 py-3 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Buka menu navigasi"
              className="lg:hidden rounded-lg border border-white/80 bg-white/60 p-2 text-slate-700"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="text-sm font-display font-bold text-slate-900 truncate">
              {visibleNavItems.find((i) => i.id === activeTab)?.label}
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {!isOnline && (
              <div className="flex items-center gap-1.5 rounded-xl bg-amber-100/80 border border-amber-300/70 px-3 py-1.5 text-xs font-semibold text-amber-900 whitespace-nowrap">
                <WifiOff className="w-3.5 h-3.5" />
                Mode Offline
              </div>
            )}

            {offlineQueue.length > 0 && (
              <button
                type="button"
                disabled={!isOnline || syncingOffline}
                onClick={syncOfflineQueue}
                className="flex items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncingOffline ? 'animate-spin' : ''}`} />
                {syncingOffline
                  ? 'Menyinkronkan...'
                  : `Sinkron ${offlineQueue.length} Antrean`}
              </button>
            )}

            <button
              type="button"
              onClick={() => setActiveTab('staff')}
              className="hidden sm:inline-flex items-center rounded-xl liquid-glass-subtle px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-white/80 whitespace-nowrap transition-colors"
            >
              {activeShift ? 'Shift Aktif' : 'Shift Belum Dibuka'}
            </button>
          </div>
        </header>

        {/* Mobile Drawer (Liquid Glass) */}
        {mobileNavOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <div
              className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs"
              onClick={() => setMobileNavOpen(false)}
            />
            <div className="relative w-72 max-w-[85vw] liquid-glass-strong m-2 rounded-2xl flex flex-col justify-between p-4 z-10">
              <div>
                <div className="flex items-center justify-between pb-4 border-b border-slate-200/70">
                  <span className="font-display font-bold text-base text-slate-900">
                    {settings.storeName}
                  </span>
                  <button
                    type="button"
                    onClick={() => setMobileNavOpen(false)}
                    aria-label="Tutup menu"
                    className="p-1 text-slate-600"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
                <nav className="mt-4 space-y-1.5">
                  {visibleNavItems.map(({ id, label, Icon }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => {
                        setActiveTab(id);
                        setMobileNavOpen(false);
                      }}
                      className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-semibold ${
                        activeTab === id
                          ? 'bg-emerald-600 text-white shadow-xs'
                          : 'text-slate-700 hover:bg-white/70'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                      {label}
                    </button>
                  ))}
                </nav>
              </div>
              <div className="pt-4 border-t border-slate-200/70 space-y-3">
                <PWAInstallButton />
                <button
                  type="button"
                  onClick={handleLogout}
                  className="w-full flex items-center justify-center gap-2 rounded-xl border border-slate-300/80 bg-white/60 py-2 text-xs font-semibold text-slate-800"
                >
                  <LogOut className="w-4 h-4" />
                  Keluar ({currentUser.username})
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Main Workspace Viewport */}
        <main className="flex-1 p-4 lg:p-6 max-w-[1440px] w-full mx-auto">
          {activeTab === 'pos' && (
            <PosWorkspace
              products={products}
              settings={settings}
              activeShift={activeShift}
              isOnline={isOnline}
              onOpenShiftClick={() => setActiveTab('staff')}
              onCheckout={handlePosCheckout}
            />
          )}

          {activeTab === 'inventory' && (
            <InventoryView
              products={products}
              ingredients={ingredients}
              stockMovements={stockMovements}
              userRole={currentUser.role}
              authToken={authToken}
              onDataUpdated={(patch) => {
                if (patch.products) setProducts(patch.products);
                if (patch.ingredients) setIngredients(patch.ingredients);
                if (patch.stockMovements) setStockMovements(patch.stockMovements);
              }}
            />
          )}

          {activeTab === 'reports' && (
            <ReportsView
              transactions={transactions}
              ingredients={ingredients}
              onReprintTransaction={(tx) => setReceiptTx(tx)}
            />
          )}

          {activeTab === 'staff' && (
            <StaffShiftView
              currentUser={currentUser}
              users={users}
              shifts={shifts}
              activeShift={activeShift}
              authToken={authToken}
              onShiftChanged={(nextActive, nextShifts) => {
                setActiveShift(nextActive);
                setShifts(nextShifts);
              }}
              onUsersChanged={setUsers}
            />
          )}

          {activeTab === 'drive' && isOwner && (
            <DriveSyncView
              driveUser={driveUser}
              needsDriveAuth={needsDriveAuth}
              isSyncing={isSyncingDrive}
              settings={settings}
              driveLogs={driveLogs}
              transactions={transactions}
              ingredients={ingredients}
              onSignIn={async () => {
                const { user } = await googleDriveSignIn();
                setDriveUser(user);
                setNeedsDriveAuth(false);
              }}
              onSignOut={async () => {
                await googleDriveSignOut();
                setDriveUser(null);
                setNeedsDriveAuth(true);
              }}
              onToggleAutoSync={async (enabled) => {
                const res = await fetch('/api/settings', {
                  method: 'PUT',
                  headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${authToken}`,
                  },
                  body: JSON.stringify({ autoSyncDrive: enabled }),
                });
                if (res.ok) {
                  const d = await res.json();
                  setSettings(d.settings);
                }
              }}
              onRequestManualSync={() => setConfirmDriveSyncModal(true)}
            />
          )}

          {activeTab === 'database' && isOwner && (
            <DatabaseCpanelView
              dbConfig={dbConfig}
              settings={settings}
              authToken={authToken}
              onConfigUpdated={setDbConfig}
              onSettingsUpdated={setSettings}
            />
          )}
        </main>
      </div>

      {/* Receipt Preview & Thermal Print Modal */}
      {receiptTx && (
        <ReceiptModal
          transaction={receiptTx}
          settings={settings}
          onClose={() => setReceiptTx(null)}
        />
      )}

      {/* Confirmation Dialog for Manual Google Drive Mutation */}
      {confirmDriveSyncModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Konfirmasi Sinkronisasi Google Drive"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-sm p-4"
        >
          <div className="w-full max-w-md rounded-2xl liquid-glass-strong p-6 space-y-4">
            <h3 className="font-display text-lg font-bold text-slate-900">
              Sinkronkan Data ke Google Drive?
            </h3>
            <p className="text-sm text-slate-700">
              Operasi ini akan membuat atau memperbarui 3 file di folder{' '}
              <strong>KasirNusa Backup</strong> pada Google Drive Anda:
            </p>
            <ul className="text-xs font-mono text-slate-800 bg-white/60 border border-white/80 rounded-xl p-3 space-y-1">
              <li>1. penjualan-kasir.json ({transactions.length} transaksi)</li>
              <li>2. stok-bahan.json ({ingredients.length} bahan baku)</li>
              <li>3. ringkasan-penjualan.csv</li>
            </ul>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDriveSyncModal(false)}
                className="rounded-xl border border-slate-300/80 bg-white/70 px-4 py-2 text-xs font-semibold text-slate-700"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={async () => {
                  setConfirmDriveSyncModal(false);
                  await executeDriveSync(transactions, ingredients, settings);
                }}
                className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                Konfirmasi &amp; Sinkronkan
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
