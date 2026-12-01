export type UserRole = 'pemilik' | 'kasir';

export interface UserAccount {
  id: string;
  username: string;
  fullName: string;
  role: UserRole;
  active: boolean;
  createdAt: string;
}

export type IngredientUnit = 'gram' | 'ml' | 'pcs' | 'slice';

export interface Ingredient {
  id: string;
  sku: string;
  name: string;
  unit: IngredientUnit;
  stock: number;
  minStock: number;
  costPerUnit: number;
  updatedAt: string;
}

export interface RecipeItem {
  ingredientId: string;
  quantity: number;
}

export interface ProductVariant {
  id: string;
  name: string;
  sku: string;
  barcode: string;
  price: number;
  cost: number;
  stock: number;
}

export interface Product {
  id: string;
  name: string;
  category: string;
  description: string;
  imageUrl?: string;
  trackStock: boolean;
  variants: ProductVariant[];
  recipe: RecipeItem[];
}

export type PaymentMethod = 'tunai' | 'qris' | 'ewallet' | 'transfer';

export interface CartItem {
  productId: string;
  variantId: string;
  name: string;
  variantName: string;
  sku: string;
  barcode: string;
  unitPrice: number;
  unitCost: number;
  quantity: number;
  discountPercent: number;
}

export interface TransactionItem {
  productId: string;
  variantId: string;
  name: string;
  variantName: string;
  sku: string;
  quantity: number;
  unitPrice: number;
  unitCost: number;
  discountPercent: number;
  lineSubtotal: number;
  lineDiscount: number;
  lineTotal: number;
}

export interface Transaction {
  id: string;
  receiptNumber: string;
  offlineId?: string;
  createdAt: string;
  cashierId: string;
  cashierName: string;
  shiftId: string | null;
  items: TransactionItem[];
  subtotal: number;
  itemDiscountTotal: number;
  cartDiscountType: 'percent' | 'nominal';
  cartDiscountValue: number;
  cartDiscountAmount: number;
  taxRate: number;
  taxAmount: number;
  grandTotal: number;
  estimatedCogs: number;
  paymentMethod: PaymentMethod;
  paymentProvider: string;
  paymentReference: string;
  cashReceived: number;
  changeAmount: number;
  syncStatus: 'synced' | 'pending_offline';
}

export interface ShiftRecord {
  id: string;
  userId: string;
  userName: string;
  clockInAt: string;
  clockOutAt: string | null;
  openingCash: number;
  cashSales: number;
  nonCashSales: number;
  expectedCash: number;
  actualCash: number | null;
  variance: number | null;
  status: 'open' | 'closed';
  notes: string;
}

export interface StockMovement {
  id: string;
  targetType: 'product_variant' | 'ingredient';
  targetId: string;
  targetName: string;
  delta: number;
  unit: string;
  reason: string;
  referenceId: string;
  createdAt: string;
}

export interface StoreSettings {
  storeName: string;
  storeAddress: string;
  storePhone: string;
  taxRate: number;
  receiptFooter: string;
  autoSyncDrive: boolean;
  driveFolderId: string | null;
  lastDriveSyncAt: string | null;
}

export interface DatabaseConfigView {
  driver: 'sqlite' | 'mysql';
  host: string;
  port: number;
  database: string;
  username: string;
  hasPassword: boolean;
  tablePrefix: string;
  activeDriver: 'sqlite' | 'mysql';
  lastCheckedAt: string | null;
}

export interface DriveSyncLog {
  id: string;
  syncedAt: string;
  status: 'success' | 'error';
  filesSynced: string[];
  message: string;
}
