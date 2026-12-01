import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Barcode,
  Camera,
  CreditCard,
  Minus,
  Plus,
  QrCode,
  Search,
  ShoppingBag,
  Smartphone,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import type {
  CartItem,
  PaymentMethod,
  Product,
  ProductVariant,
  ShiftRecord,
  StoreSettings,
} from '../types.ts';
import { calculateCartTotals, formatIDR } from '../utils/posCalculations.ts';

interface PosWorkspaceProps {
  products: Product[];
  settings: StoreSettings;
  activeShift: ShiftRecord | null;
  isOnline: boolean;
  onOpenShiftClick: () => void;
  onCheckout: (params: {
    items: CartItem[];
    cartDiscountType: 'percent' | 'nominal';
    cartDiscountValue: number;
    paymentMethod: PaymentMethod;
    paymentProvider: string;
    paymentReference: string;
    cashReceived: number;
  }) => Promise<void>;
}

const EWALLET_PROVIDERS = ['GoPay', 'OVO', 'DANA', 'ShopeePay'];
const BANK_PROVIDERS = ['Transfer BCA', 'Transfer Mandiri', 'Transfer BRI', 'Transfer BNI'];

export const PosWorkspace: React.FC<PosWorkspaceProps> = ({
  products,
  settings,
  activeShift,
  isOnline,
  onOpenShiftClick,
  onCheckout,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [barcodeInput, setBarcodeInput] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('Semua');
  const [selectedVariants, setSelectedVariants] = useState<Record<string, string>>({});
  const [cart, setCart] = useState<CartItem[]>([]);
  const [cartDiscountType, setCartDiscountType] = useState<'percent' | 'nominal'>('percent');
  const [cartDiscountValue, setCartDiscountValue] = useState<number>(0);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('tunai');
  const [ewalletProvider, setEwalletProvider] = useState<string>('GoPay');
  const [bankProvider, setBankProvider] = useState<string>('Transfer BCA');
  const [paymentReference, setPaymentReference] = useState<string>('');
  const [cashReceived, setCashReceived] = useState<number>(0);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'error' | 'info'; message: string } | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const scanInputRef = useRef<HTMLInputElement | null>(null);

  const categories = useMemo(() => {
    const cats = Array.from(new Set(products.map((p) => p.category)));
    return ['Semua', ...cats];
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return products.filter((p) => {
      const catMatch = selectedCategory === 'Semua' || p.category === selectedCategory;
      if (!catMatch) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        p.variants.some(
          (v) =>
            v.sku.toLowerCase().includes(q) ||
            v.barcode.toLowerCase().includes(q) ||
            v.name.toLowerCase().includes(q),
        )
      );
    });
  }, [products, selectedCategory, searchQuery]);

  const totals = useMemo(
    () =>
      calculateCartTotals({
        items: cart,
        cartDiscountType,
        cartDiscountValue,
        taxRate: settings.taxRate,
        cashReceived,
      }),
    [cart, cartDiscountType, cartDiscountValue, settings.taxRate, cashReceived],
  );

  const addProductVariantToCart = (product: Product, variant: ProductVariant) => {
    setFeedback(null);
    setCart((prev) => {
      const idx = prev.findIndex((i) => i.variantId === variant.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], quantity: next[idx].quantity + 1 };
        return next;
      }
      return [
        ...prev,
        {
          productId: product.id,
          variantId: variant.id,
          name: product.name,
          variantName: variant.name,
          sku: variant.sku,
          barcode: variant.barcode,
          unitPrice: variant.price,
          unitCost: variant.cost,
          quantity: 1,
          discountPercent: 0,
        },
      ];
    });
  };

  const handleBarcodeLookup = (codeRaw: string) => {
    const code = codeRaw.trim().toLowerCase();
    if (!code) return;
    for (const product of products) {
      const matched = product.variants.find(
        (v) => v.barcode.toLowerCase() === code || v.sku.toLowerCase() === code,
      );
      if (matched) {
        addProductVariantToCart(product, matched);
        setBarcodeInput('');
        setFeedback({
          type: 'info',
          message: `Ditambahkan: ${product.name} (${matched.name}) [${matched.barcode}]`,
        });
        return;
      }
    }
    setFeedback({
      type: 'error',
      message: `Barcode atau SKU "${codeRaw.trim()}" tidak ditemukan di katalog.`,
    });
  };

  // Global keyboard wedge listener for hardware USB/Bluetooth barcode scanners
  useEffect(() => {
    let buffer = '';
    let lastTime = 0;

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT');
      if (isInput) return;

      const now = Date.now();
      if (now - lastTime > 80) {
        buffer = '';
      }
      lastTime = now;

      if (e.key === 'Enter' && buffer.length >= 4) {
        e.preventDefault();
        handleBarcodeLookup(buffer);
        buffer = '';
      } else if (e.key.length === 1) {
        buffer += e.key;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  // Camera BarcodeDetector modal lifecycle
  useEffect(() => {
    if (!cameraOpen) return;
    let stream: MediaStream | null = null;
    let timer: number | null = null;

    const startCamera = async () => {
      setCameraError(null);
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' },
        });
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        const BarcodeDetectorCtor = (
          window as unknown as {
            BarcodeDetector?: new (opts: { formats: string[] }) => {
              detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue: string }>>;
            };
          }
        ).BarcodeDetector;

        if (!BarcodeDetectorCtor) {
          setCameraError(
            'Browser tidak mendukung BarcodeDetector kamera langsung. Gunakan scanner USB/Bluetooth atau ketik kode barcode.',
          );
          return;
        }

        const detector = new BarcodeDetectorCtor({
          formats: ['ean_13', 'ean_8', 'code_128', 'qr_code'],
        });
        timer = window.setInterval(async () => {
          if (!videoRef.current) return;
          try {
            const codes = await detector.detect(videoRef.current);
            if (codes.length > 0 && codes[0].rawValue) {
              handleBarcodeLookup(codes[0].rawValue);
              setCameraOpen(false);
            }
          } catch {
            // ignore transient frame error
          }
        }, 450);
      } catch {
        setCameraError('Izin kamera ditolak atau kamera tidak tersedia.');
      }
    };

    startCamera();
    return () => {
      if (timer) window.clearInterval(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [cameraOpen]);

  const updateCartQty = (variantId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((item) =>
          item.variantId === variantId ? { ...item, quantity: item.quantity + delta } : item,
        )
        .filter((item) => item.quantity > 0),
    );
  };

  const updateItemDiscount = (variantId: string, pct: number) => {
    const clean = Math.min(100, Math.max(0, Number(pct) || 0));
    setCart((prev) =>
      prev.map((item) => (item.variantId === variantId ? { ...item, discountPercent: clean } : item)),
    );
  };

  const handleSubmitOrder = async () => {
    if (cart.length === 0) return;
    if (paymentMethod === 'tunai' && cashReceived < totals.grandTotal) {
      setFeedback({
        type: 'error',
        message: 'Nominal uang tunai yang diterima belum mencukupi total tagihan.',
      });
      return;
    }

    const providerLabel =
      paymentMethod === 'tunai'
        ? 'Tunai'
        : paymentMethod === 'qris'
          ? 'QRIS'
          : paymentMethod === 'ewallet'
            ? ewalletProvider
            : bankProvider;

    setSubmitting(true);
    setFeedback(null);
    try {
      await onCheckout({
        items: cart,
        cartDiscountType,
        cartDiscountValue,
        paymentMethod,
        paymentProvider: providerLabel,
        paymentReference: paymentReference.trim(),
        cashReceived: paymentMethod === 'tunai' ? cashReceived : totals.grandTotal,
      });
      setCart([]);
      setCartDiscountValue(0);
      setCashReceived(0);
      setPaymentReference('');
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Gagal menyelesaikan pembayaran.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      {/* Left: Catalog & Barcode Scanner */}
      <div className="xl:col-span-8 space-y-5">
        {!activeShift && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300/70 bg-amber-100/70 backdrop-blur-xl px-4 py-3 text-sm text-amber-950">
            <span>Shift kasir belum dibuka. Buka shift untuk mencatat modal awal &amp; rekap kas.</span>
            <button
              type="button"
              onClick={onOpenShiftClick}
              className="rounded-xl bg-amber-700 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-amber-800 whitespace-nowrap shrink-0"
            >
              Mulai Shift Kasir
            </button>
          </div>
        )}

        {/* Search & Barcode Bar */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 liquid-glass rounded-2xl p-4">
          <div className="md:col-span-6 relative">
            <label htmlFor="pos-search" className="sr-only">
              Cari produk atau SKU
            </label>
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              id="pos-search"
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari nama produk, varian, atau SKU..."
              className="w-full rounded-lg border border-slate-200 bg-slate-50 pl-10 pr-3.5 py-2.5 text-sm text-slate-900 focus:bg-white focus:border-emerald-600 focus:outline-none"
            />
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleBarcodeLookup(barcodeInput);
            }}
            className="md:col-span-6 flex items-center gap-2"
          >
            <div className="relative flex-1">
              <label htmlFor="pos-barcode-input" className="sr-only">
                Scan atau ketik barcode
              </label>
              <Barcode className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                ref={scanInputRef}
                id="pos-barcode-input"
                type="text"
                value={barcodeInput}
                onChange={(e) => setBarcodeInput(e.target.value)}
                placeholder="Scan barcode / SKU + Enter"
                className="w-full rounded-lg border border-slate-200 bg-slate-50 pl-10 pr-3 py-2.5 font-mono text-sm text-slate-900 focus:bg-white focus:border-emerald-600 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              className="rounded-lg bg-slate-900 px-3.5 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              Tambah
            </button>
            <button
              type="button"
              onClick={() => setCameraOpen(true)}
              aria-label="Scan barcode dengan kamera"
              title="Scan dengan Kamera"
              className="rounded-lg border border-slate-200 bg-white p-2.5 text-slate-700 hover:bg-slate-100 shrink-0"
            >
              <Camera className="w-4 h-4" />
            </button>
          </form>
        </div>

        {/* Category Filter Tabs */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {categories.map((cat) => {
            const active = selectedCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-all whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-slate-900/90 text-white shadow-sm'
                    : 'liquid-glass-subtle text-slate-700 hover:text-slate-900 hover:bg-white/80'
                }`}
              >
                {cat}
              </button>
            );
          })}
        </div>

        {/* Product Grid */}
        {filteredProducts.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
            Tidak ada produk yang cocok dengan pencarian Anda.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredProducts.map((product) => {
              const activeVarId = selectedVariants[product.id] ?? product.variants[0]?.id;
              const activeVariant =
                product.variants.find((v) => v.id === activeVarId) ?? product.variants[0];
              if (!activeVariant) return null;

              return (
                <div
                  key={product.id}
                  className="liquid-glass rounded-2xl overflow-hidden flex flex-col justify-between transition-transform duration-150 hover:-translate-y-0.5"
                >
                  <div>
                    {product.imageUrl ? (
                      <div className="aspect-[4/3] w-full bg-slate-100 overflow-hidden">
                        <img
                          src={product.imageUrl}
                          alt={product.name}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      </div>
                    ) : (
                      <div className="aspect-[4/3] w-full bg-slate-100 flex flex-col items-center justify-center p-4 text-center border-b border-slate-100">
                        <ShoppingBag className="w-7 h-7 text-slate-400 mb-2" />
                        <span className="font-mono text-xs text-slate-500">{activeVariant.sku}</span>
                      </div>
                    )}

                    <div className="p-4">
                      <div className="text-xs text-slate-500">
                        {product.category} · <span className="font-mono">{activeVariant.sku}</span>
                      </div>
                      <h3 className="mt-1 font-display font-bold text-base text-slate-900 leading-snug">
                        {product.name}
                      </h3>

                      {product.variants.length > 1 && (
                        <div className="mt-2.5 flex flex-wrap gap-1.5">
                          {product.variants.map((v) => {
                            const isSel = v.id === activeVariant.id;
                            return (
                              <button
                                key={v.id}
                                type="button"
                                onClick={() =>
                                  setSelectedVariants((prev) => ({
                                    ...prev,
                                    [product.id]: v.id,
                                  }))
                                }
                                className={`px-2 py-1 rounded text-[11px] font-medium transition-colors ${
                                  isSel
                                    ? 'bg-emerald-50 text-emerald-800 border border-emerald-300'
                                    : 'bg-slate-50 text-slate-600 border border-slate-200 hover:bg-slate-100'
                                }`}
                              >
                                {v.name}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="px-4 pb-4 pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
                    <div>
                      <div className="font-mono font-bold text-sm text-slate-900 tabular-nums">
                        {formatIDR(activeVariant.price)}
                      </div>
                      <div
                        className={`text-[11px] tabular-nums ${
                          activeVariant.stock <= 10 ? 'text-amber-700 font-medium' : 'text-slate-500'
                        }`}
                      >
                        Stok: {activeVariant.stock}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => addProductVariantToCart(product, activeVariant)}
                      className="rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 transition-colors whitespace-nowrap shrink-0"
                    >
                      + Tambah
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Right: Cart & Multi-Payment Checkout */}
      <aside className="xl:col-span-4 liquid-glass-strong rounded-2xl p-5 sticky top-20 space-y-5">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3.5">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900">Keranjang Transaksi</h2>
            <p className="text-xs text-slate-500">
              {cart.reduce((sum, i) => sum + i.quantity, 0)} item dipilih · Pajak PPN {settings.taxRate}%
            </p>
          </div>
          {cart.length > 0 && (
            <button
              type="button"
              onClick={() => setCart([])}
              className="text-xs font-medium text-red-600 hover:text-red-700"
            >
              Kosongkan
            </button>
          )}
        </div>

        {feedback && (
          <div
            role="status"
            className={`rounded-lg px-3.5 py-2.5 text-xs ${
              feedback.type === 'error'
                ? 'bg-red-50 border border-red-200 text-red-700'
                : 'bg-emerald-50 border border-emerald-200 text-emerald-800'
            }`}
          >
            {feedback.message}
          </div>
        )}

        {/* Cart Items */}
        {cart.length === 0 ? (
          <div className="py-10 text-center text-sm text-slate-500 border border-dashed border-slate-200 rounded-lg">
            Pilih produk di sebelah kiri atau scan barcode untuk memulai transaksi.
          </div>
        ) : (
          <div className="space-y-3 max-h-[280px] overflow-y-auto pr-1">
            {cart.map((item) => (
              <div
                key={item.variantId}
                className="border-b border-slate-100 pb-3 last:border-b-0 last:pb-0 space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900 truncate">{item.name}</div>
                    <div className="text-xs text-slate-500">
                      {item.variantName} ·{' '}
                      <span className="font-mono tabular-nums">{formatIDR(item.unitPrice)}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => updateCartQty(item.variantId, -item.quantity)}
                    aria-label={`Hapus ${item.name}`}
                    className="text-slate-400 hover:text-red-600 p-1"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => updateCartQty(item.variantId, -1)}
                      aria-label={`Kurangi jumlah ${item.name}`}
                      className="w-7 h-7 rounded border border-slate-200 flex items-center justify-center text-slate-700 hover:bg-slate-100"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="w-7 text-center font-mono text-xs font-semibold tabular-nums">
                      {item.quantity}
                    </span>
                    <button
                      type="button"
                      onClick={() => updateCartQty(item.variantId, 1)}
                      aria-label={`Tambah jumlah ${item.name}`}
                      className="w-7 h-7 rounded border border-slate-200 flex items-center justify-center text-slate-700 hover:bg-slate-100"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <label
                      htmlFor={`disc-${item.variantId}`}
                      className="text-[11px] text-slate-500"
                    >
                      Diskon %
                    </label>
                    <input
                      id={`disc-${item.variantId}`}
                      type="number"
                      min={0}
                      max={100}
                      value={item.discountPercent}
                      onChange={(e) => updateItemDiscount(item.variantId, Number(e.target.value))}
                      className="w-14 rounded border border-slate-200 px-2 py-1 text-right font-mono text-xs tabular-nums"
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Cart Discount */}
        <div className="pt-3 border-t border-slate-200 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="cart-discount-val" className="text-xs font-medium text-slate-700">
              Diskon Transaksi
            </label>
            <div className="flex items-center gap-1.5">
              <select
                aria-label="Jenis diskon transaksi"
                value={cartDiscountType}
                onChange={(e) =>
                  setCartDiscountType(e.target.value === 'nominal' ? 'nominal' : 'percent')
                }
                className="rounded border border-slate-200 bg-slate-50 px-2 py-1 text-xs text-slate-800"
              >
                <option value="percent">%</option>
                <option value="nominal">Rp</option>
              </select>
              <input
                id="cart-discount-val"
                type="number"
                min={0}
                value={cartDiscountValue}
                onChange={(e) => setCartDiscountValue(Math.max(0, Number(e.target.value) || 0))}
                className="w-24 rounded border border-slate-200 px-2.5 py-1 text-right font-mono text-xs tabular-nums"
              />
            </div>
          </div>

          {/* Totals */}
          <div className="space-y-1.5 pt-2 text-xs text-slate-600 tabular-nums">
            <div className="flex justify-between">
              <span>Subtotal</span>
              <span className="font-mono">{formatIDR(totals.subtotal)}</span>
            </div>
            {totals.itemDiscountTotal + totals.cartDiscountAmount > 0 && (
              <div className="flex justify-between text-emerald-700">
                <span>Total Diskon</span>
                <span className="font-mono">
                  -{formatIDR(totals.itemDiscountTotal + totals.cartDiscountAmount)}
                </span>
              </div>
            )}
            <div className="flex justify-between">
              <span>Pajak ({settings.taxRate}%)</span>
              <span className="font-mono">{formatIDR(totals.taxAmount)}</span>
            </div>
            <div className="flex justify-between items-baseline pt-2 border-t border-slate-200 text-base font-bold text-slate-900">
              <span>Total Tagihan</span>
              <span className="font-mono text-lg text-emerald-700" data-testid="pos-grand-total">
                {formatIDR(totals.grandTotal)}
              </span>
            </div>
          </div>
        </div>

        {/* Multi-Payment Method Selector */}
        <div className="pt-3 border-t border-slate-200 space-y-3">
          <div className="text-xs font-semibold text-slate-700">Metode Pembayaran</div>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                { id: 'tunai', label: 'Tunai', Icon: Wallet },
                { id: 'qris', label: 'QRIS', Icon: QrCode },
                { id: 'ewallet', label: 'Dompet Digital', Icon: Smartphone },
                { id: 'transfer', label: 'Transfer Bank', Icon: CreditCard },
              ] as const
            ).map(({ id, label, Icon }) => {
              const active = paymentMethod === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setPaymentMethod(id)}
                  className={`flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold border transition-colors ${
                    active
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{label}</span>
                </button>
              );
            })}
          </div>

          {paymentMethod === 'tunai' && (
            <div className="space-y-2.5 bg-slate-50 border border-slate-200 rounded-lg p-3">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="cash-received" className="text-xs font-medium text-slate-700">
                  Uang Diterima
                </label>
                <input
                  id="cash-received"
                  type="number"
                  min={0}
                  value={cashReceived}
                  onChange={(e) => setCashReceived(Math.max(0, Number(e.target.value) || 0))}
                  className="w-32 rounded border border-slate-300 bg-white px-2.5 py-1.5 text-right font-mono text-xs font-semibold tabular-nums"
                />
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setCashReceived(totals.grandTotal)}
                  className="rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                >
                  Uang Pas
                </button>
                {[20000, 50000, 100000].map((nom) => (
                  <button
                    key={nom}
                    type="button"
                    onClick={() => setCashReceived(nom)}
                    className="rounded border border-slate-300 bg-white px-2.5 py-1 font-mono text-[11px] text-slate-700 hover:bg-slate-100 tabular-nums"
                  >
                    {nom / 1000}rb
                  </button>
                ))}
              </div>
              <div className="flex justify-between text-xs pt-1 border-t border-slate-200 tabular-nums">
                <span className="text-slate-600">Kembalian</span>
                <span className="font-mono font-bold text-slate-900">
                  {formatIDR(totals.changeAmount)}
                </span>
              </div>
            </div>
          )}

          {paymentMethod === 'qris' && (
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 flex items-center gap-3">
              <div className="w-16 h-16 bg-white border border-slate-200 rounded flex items-center justify-center shrink-0">
                <QrCode className="w-11 h-11 text-slate-900" />
              </div>
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="text-xs font-semibold text-slate-800">
                  QRIS Dinamis · {formatIDR(totals.grandTotal)}
                </div>
                <input
                  type="text"
                  aria-label="Kode referensi QRIS"
                  value={paymentReference}
                  onChange={(e) => setPaymentReference(e.target.value)}
                  placeholder="No. Referensi / Approval (opsional)"
                  className="w-full rounded border border-slate-300 bg-white px-2.5 py-1 text-xs"
                />
              </div>
            </div>
          )}

          {paymentMethod === 'ewallet' && (
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-2">
              <div className="flex flex-wrap gap-1.5">
                {EWALLET_PROVIDERS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setEwalletProvider(p)}
                    className={`px-2.5 py-1 rounded text-xs font-medium border ${
                      ewalletProvider === p
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-white text-slate-700 border-slate-200'
                    }`}
                  >
                    {p}
                  </button>
                ))}
              </div>
              <input
                type="text"
                aria-label="Referensi dompet digital"
                value={paymentReference}
                onChange={(e) => setPaymentReference(e.target.value)}
                placeholder="No. Referensi Transaksi (opsional)"
                className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              />
            </div>
          )}

          {paymentMethod === 'transfer' && (
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-2">
              <div className="flex flex-wrap gap-1.5">
                {BANK_PROVIDERS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setBankProvider(p)}
                    className={`px-2.5 py-1 rounded text-xs font-medium border ${
                      bankProvider === p
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-white text-slate-700 border-slate-200'
                    }`}
                  >
                    {p.replace('Transfer ', '')}
                  </button>
                ))}
              </div>
              <input
                type="text"
                aria-label="Referensi transfer bank"
                value={paymentReference}
                onChange={(e) => setPaymentReference(e.target.value)}
                placeholder="No. Bukti Transfer / Pengirim"
                className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              />
            </div>
          )}

          <button
            type="button"
            disabled={cart.length === 0 || submitting}
            onClick={handleSubmitOrder}
            className="w-full rounded-lg bg-emerald-600 px-4 py-3 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 transition-colors"
          >
            {submitting
              ? 'Memproses Pembayaran...'
              : isOnline
                ? 'Bayar & Selesaikan'
                : 'Simpan ke Antrean Offline'}
          </button>
        </div>
      </aside>

      {/* Camera Barcode Modal */}
      {cameraOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Pemindai Barcode Kamera"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-sm p-4"
        >
          <div className="w-full max-w-md rounded-2xl liquid-glass-strong p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-slate-900">Pindai Barcode Kamera</h3>
              <button
                type="button"
                onClick={() => setCameraOpen(false)}
                aria-label="Tutup kamera"
                className="p-1 text-slate-500 hover:text-slate-900"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {cameraError ? (
              <div className="rounded-lg bg-amber-50 border border-amber-200 p-4 text-xs text-amber-800">
                {cameraError}
              </div>
            ) : (
              <div className="aspect-video w-full overflow-hidden rounded-xl bg-slate-900">
                <video ref={videoRef} className="w-full h-full object-cover" muted playsInline />
              </div>
            )}
            <p className="text-xs text-slate-500">
              Arahkan barcode produk ke kamera, atau tutup jendela ini untuk memindai dengan scanner
              USB/Bluetooth.
            </p>
          </div>
        </div>
      )}
    </div>
  );
};
