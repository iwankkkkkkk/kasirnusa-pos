import type { Ingredient, PaymentMethod, Product, StoreSettings, Transaction } from '../types.ts';

const DB_NAME = 'kasirnusa_offline_store';
const DB_VERSION = 1;

export interface OfflineTransactionPayload {
  offlineId: string;
  createdAt: string;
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
  paymentMethod: PaymentMethod;
  paymentProvider: string;
  paymentReference: string;
  cashReceived: number;
}

export interface QueuedOfflineTransaction {
  offlineId: string;
  createdAt: string;
  payload: OfflineTransactionPayload;
  previewTransaction: Transaction;
}

interface CachedSnapshot {
  products: Product[];
  ingredients: Ingredient[];
  settings: StoreSettings;
  transactions: Transaction[];
  updatedAt: string;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB tidak tersedia'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('snapshot')) {
        db.createObjectStore('snapshot', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('offline_queue')) {
        db.createObjectStore('offline_queue', { keyPath: 'offlineId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveOfflineSnapshot(snapshot: CachedSnapshot): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('snapshot', 'readwrite');
      tx.objectStore('snapshot').put({ id: 'latest', ...snapshot });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Non-fatal in environments without IndexedDB
  }
}

export async function loadOfflineSnapshot(): Promise<CachedSnapshot | null> {
  try {
    const db = await openDb();
    const res = await new Promise<(CachedSnapshot & { id: string }) | undefined>((resolve, reject) => {
      const tx = db.transaction('snapshot', 'readonly');
      const req = tx.objectStore('snapshot').get('latest');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return res ?? null;
  } catch {
    return null;
  }
}

export async function enqueueOfflineTransaction(item: QueuedOfflineTransaction): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('offline_queue', 'readwrite');
    tx.objectStore('offline_queue').put(item);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function getOfflineQueue(): Promise<QueuedOfflineTransaction[]> {
  try {
    const db = await openDb();
    const rows = await new Promise<QueuedOfflineTransaction[]>((resolve, reject) => {
      const tx = db.transaction('offline_queue', 'readonly');
      const req = tx.objectStore('offline_queue').getAll();
      req.onsuccess = () => resolve((req.result as QueuedOfflineTransaction[]) || []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return rows.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  } catch {
    return [];
  }
}

export async function removeOfflineQueueItems(offlineIds: string[]): Promise<void> {
  if (offlineIds.length === 0) return;
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('offline_queue', 'readwrite');
      const store = tx.objectStore('offline_queue');
      for (const id of offlineIds) {
        store.delete(id);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore cleanup errors
  }
}
