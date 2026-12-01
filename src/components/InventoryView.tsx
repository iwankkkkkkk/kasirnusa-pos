import React, { useState } from 'react';
import { AlertTriangle, Boxes, History, Package, Plus, Trash2, X } from 'lucide-react';
import type { Ingredient, IngredientUnit, Product, RecipeItem, StockMovement, UserRole } from '../types.ts';
import { formatIDR } from '../utils/posCalculations.ts';

interface InventoryViewProps {
  products: Product[];
  ingredients: Ingredient[];
  stockMovements: StockMovement[];
  userRole: UserRole;
  authToken: string;
  onDataUpdated: (patch: {
    products?: Product[];
    ingredients?: Ingredient[];
    stockMovements?: StockMovement[];
  }) => void;
}

export const InventoryView: React.FC<InventoryViewProps> = ({
  products,
  ingredients,
  stockMovements,
  userRole,
  authToken,
  onDataUpdated,
}) => {
  const isOwner = userRole === 'pemilik';
  const [subTab, setSubTab] = useState<'products' | 'ingredients' | 'movements'>('products');
  const [error, setError] = useState<string | null>(null);

  // Add/Edit Product Modal
  const [productModalOpen, setProductModalOpen] = useState(false);
  const [prodId, setProdId] = useState<string | undefined>(undefined);
  const [prodName, setProdName] = useState('');
  const [prodCategory, setProdCategory] = useState('Kopi & Minuman');
  const [prodDesc, setProdDesc] = useState('');
  const [varName, setVarName] = useState('Reguler');
  const [varSku, setVarSku] = useState('');
  const [varBarcode, setVarBarcode] = useState('');
  const [varPrice, setVarPrice] = useState(25000);
  const [varCost, setVarCost] = useState(10000);
  const [varStock, setVarStock] = useState(50);
  const [prodRecipe, setProdRecipe] = useState<RecipeItem[]>([]);

  // Add Ingredient Modal
  const [ingModalOpen, setIngModalOpen] = useState(false);
  const [ingSku, setIngSku] = useState('');
  const [ingName, setIngName] = useState('');
  const [ingUnit, setIngUnit] = useState<IngredientUnit>('gram');
  const [ingStock, setIngStock] = useState(1000);
  const [ingMinStock, setIngMinStock] = useState(200);
  const [ingCost, setIngCost] = useState(100);

  // Adjust Ingredient Modal
  const [adjustingIng, setAdjustingIng] = useState<Ingredient | null>(null);
  const [adjustDelta, setAdjustDelta] = useState<number>(500);
  const [adjustReason, setAdjustReason] = useState<string>('Restok Supplier');

  const lowStockCount = ingredients.filter((i) => i.stock <= i.minStock).length;

  const openNewProductModal = () => {
    setProdId(undefined);
    setProdName('');
    setProdCategory('Kopi & Minuman');
    setProdDesc('');
    setVarName('Reguler');
    setVarSku(`SKU-${Date.now().toString().slice(-4)}`);
    setVarBarcode(`899${Date.now().toString().slice(-6)}`);
    setVarPrice(25000);
    setVarCost(10000);
    setVarStock(50);
    setProdRecipe([]);
    setProductModalOpen(true);
  };

  const openEditProductModal = (prod: Product) => {
    const v = prod.variants[0];
    setProdId(prod.id);
    setProdName(prod.name);
    setProdCategory(prod.category);
    setProdDesc(prod.description);
    setVarName(v?.name ?? 'Reguler');
    setVarSku(v?.sku ?? '');
    setVarBarcode(v?.barcode ?? '');
    setVarPrice(v?.price ?? 0);
    setVarCost(v?.cost ?? 0);
    setVarStock(v?.stock ?? 0);
    setProdRecipe(prod.recipe ?? []);
    setProductModalOpen(true);
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const existingProd = prodId ? products.find((p) => p.id === prodId) : undefined;
    const firstVarId = existingProd?.variants[0]?.id ?? `var-${Date.now()}`;
    const otherVars = existingProd ? existingProd.variants.slice(1) : [];

    const payload = {
      name: prodName.trim(),
      category: prodCategory.trim(),
      description: prodDesc.trim(),
      imageUrl: existingProd?.imageUrl,
      trackStock: true,
      variants: [
        {
          id: firstVarId,
          name: varName.trim() || 'Reguler',
          sku: varSku.trim(),
          barcode: varBarcode.trim(),
          price: Number(varPrice) || 0,
          cost: Number(varCost) || 0,
          stock: Number(varStock) || 0,
        },
        ...otherVars,
      ],
      recipe: prodRecipe.filter((r) => r.ingredientId && r.quantity > 0),
    };

    try {
      const res = await fetch(prodId ? `/api/products/${prodId}` : '/api/products', {
        method: prodId ? 'PUT' : 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal menyimpan produk.');

      const nextProducts = prodId
        ? products.map((p) => (p.id === prodId ? data.product : p))
        : [...products, data.product];
      onDataUpdated({ products: nextProducts });
      setProductModalOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan produk.');
    }
  };

  const handleDeleteProduct = async (id: string) => {
    try {
      const res = await fetch(`/api/products/${id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${authToken}` },
      });
      if (!res.ok) {
        const d = await res.json();
        throw new Error(d.error || 'Gagal menghapus produk.');
      }
      onDataUpdated({ products: products.filter((p) => p.id !== id) });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus produk.');
    }
  };

  const handleSaveIngredient = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const res = await fetch('/api/ingredients', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          sku: ingSku.trim(),
          name: ingName.trim(),
          unit: ingUnit,
          stock: Number(ingStock) || 0,
          minStock: Number(ingMinStock) || 0,
          costPerUnit: Number(ingCost) || 0,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal menambah bahan baku.');
      onDataUpdated({ ingredients: [...ingredients, data.ingredient] });
      setIngModalOpen(false);
      setIngSku('');
      setIngName('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan bahan.');
    }
  };

  const handleAdjustStock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustingIng) return;
    setError(null);
    try {
      const res = await fetch(`/api/ingredients/${adjustingIng.id}/adjust`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          delta: Number(adjustDelta),
          reason: adjustReason.trim() || 'Penyesuaian Manual',
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Gagal menyesuaikan stok.');
      onDataUpdated({
        ingredients: ingredients.map((i) => (i.id === adjustingIng.id ? data.ingredient : i)),
      });
      setAdjustingIng(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyesuaikan stok.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">
            Manajemen Stok Produk &amp; Bahan
          </h1>
          <p className="text-sm text-slate-600">
            Atur katalog SKU, varian, komposisi resep, dan pemotongan otomatis stok bahan baku.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          {isOwner && subTab === 'products' && (
            <button
              type="button"
              onClick={openNewProductModal}
              className="flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              Tambah Produk
            </button>
          )}
          {isOwner && subTab === 'ingredients' && (
            <button
              type="button"
              onClick={() => setIngModalOpen(true)}
              className="flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              Tambah Bahan Baku
            </button>
          )}
        </div>
      </div>

      {lowStockCount > 0 && (
        <div className="flex items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
          <span>
            <strong>{lowStockCount} bahan baku</strong> berada di bawah atau mendekati batas minimum
            stok. Segera lakukan pengisian ulang.
          </span>
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {/* Sub-Tabs */}
      <div className="flex items-center gap-1 p-1 liquid-glass-subtle rounded-xl w-fit">
        <button
          type="button"
          onClick={() => setSubTab('products')}
          className={`flex items-center gap-2 px-3.5 py-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
            subTab === 'products'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Package className="w-3.5 h-3.5" />
          Katalog Produk &amp; Varian ({products.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('ingredients')}
          className={`flex items-center gap-2 px-3.5 py-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
            subTab === 'ingredients'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Boxes className="w-3.5 h-3.5" />
          Stok Bahan Baku ({ingredients.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('movements')}
          className={`flex items-center gap-2 px-3.5 py-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
            subTab === 'movements'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <History className="w-3.5 h-3.5" />
          Riwayat Mutasi Stok
        </button>
      </div>

      {/* Tab 1: Products */}
      {subTab === 'products' && (
        <div className="liquid-glass rounded-2xl overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200/70 bg-white/50 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">Produk &amp; Kategori</th>
                <th className="py-3 px-4">Varian / SKU / Barcode</th>
                <th className="py-3 px-4">Resep Bahan</th>
                <th className="py-3 px-4 text-right">Harga Jual</th>
                <th className="py-3 px-4 text-right">Stok</th>
                {isOwner && <th className="py-3 px-4 text-right">Aksi</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {products.map((prod) => (
                <tr key={prod.id} className="hover:bg-slate-50/70">
                  <td className="py-3.5 px-4 align-top">
                    <div className="font-semibold text-slate-900">{prod.name}</div>
                    <div className="text-xs text-slate-500">{prod.category}</div>
                  </td>
                  <td className="py-3.5 px-4 align-top space-y-1">
                    {prod.variants.map((v) => (
                      <div key={v.id} className="text-xs text-slate-700">
                        <span className="font-medium">{v.name}</span> ·{' '}
                        <span className="font-mono text-slate-500">{v.sku}</span> ·{' '}
                        <span className="font-mono text-slate-500">{v.barcode}</span>
                      </div>
                    ))}
                  </td>
                  <td className="py-3.5 px-4 align-top text-xs text-slate-600">
                    {prod.recipe.length === 0 ? (
                      <span className="text-slate-400">Tanpa resep bahan</span>
                    ) : (
                      prod.recipe.map((r) => {
                        const ing = ingredients.find((i) => i.id === r.ingredientId);
                        return (
                          <div key={r.ingredientId} className="tabular-nums">
                            {ing ? `${ing.name}: ${r.quantity} ${ing.unit}` : r.ingredientId}
                          </div>
                        );
                      })
                    )}
                  </td>
                  <td className="py-3.5 px-4 align-top text-right font-mono text-xs tabular-nums">
                    {prod.variants.map((v) => (
                      <div key={v.id}>{formatIDR(v.price)}</div>
                    ))}
                  </td>
                  <td className="py-3.5 px-4 align-top text-right font-mono text-xs tabular-nums">
                    {prod.variants.map((v) => (
                      <div
                        key={v.id}
                        className={v.stock <= 10 ? 'text-amber-700 font-semibold' : 'text-slate-800'}
                      >
                        {v.stock} pcs
                      </div>
                    ))}
                  </td>
                  {isOwner && (
                    <td className="py-3.5 px-4 align-top text-right space-x-2 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => openEditProductModal(prod)}
                        className="text-xs font-medium text-emerald-700 hover:text-emerald-800"
                      >
                        Ubah
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteProduct(prod.id)}
                        aria-label={`Hapus ${prod.name}`}
                        className="text-xs font-medium text-red-600 hover:text-red-700"
                      >
                        Hapus
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Tab 2: Ingredients */}
      {subTab === 'ingredients' && (
        <div className="liquid-glass rounded-2xl overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200/70 bg-white/50 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">SKU Bahan</th>
                <th className="py-3 px-4">Nama Bahan Baku</th>
                <th className="py-3 px-4 text-right">Stok Tersedia</th>
                <th className="py-3 px-4 text-right">Batas Minimum</th>
                <th className="py-3 px-4 text-right">HPP / Satuan</th>
                <th className="py-3 px-4">Status</th>
                {isOwner && <th className="py-3 px-4 text-right">Aksi</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {ingredients.map((ing) => {
                const isLow = ing.stock <= ing.minStock;
                return (
                  <tr key={ing.id} className="hover:bg-slate-50/70">
                    <td className="py-3.5 px-4 font-mono text-xs text-slate-600">{ing.sku}</td>
                    <td className="py-3.5 px-4 font-semibold text-slate-900">{ing.name}</td>
                    <td className="py-3.5 px-4 text-right font-mono text-xs font-semibold tabular-nums">
                      {ing.stock.toLocaleString('id-ID')} {ing.unit}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-xs text-slate-500 tabular-nums">
                      {ing.minStock.toLocaleString('id-ID')} {ing.unit}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-xs tabular-nums">
                      {formatIDR(ing.costPerUnit)}/{ing.unit}
                    </td>
                    <td className="py-3.5 px-4 text-xs">
                      <span className={isLow ? 'text-amber-700 font-semibold' : 'text-emerald-700'}>
                        {isLow ? 'Perlu Restok' : 'Aman'}
                      </span>
                    </td>
                    {isOwner && (
                      <td className="py-3.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            setAdjustingIng(ing);
                            setAdjustDelta(500);
                            setAdjustReason('Restok Supplier');
                          }}
                          className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap"
                        >
                          Sesuaikan Stok
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Tab 3: Stock Movements */}
      {subTab === 'movements' && (
        <div className="liquid-glass rounded-2xl overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200/70 bg-white/50 text-xs font-semibold text-slate-600">
                <th className="py-3 px-4">Waktu</th>
                <th className="py-3 px-4">Item / Bahan</th>
                <th className="py-3 px-4">Keterangan</th>
                <th className="py-3 px-4">Referensi</th>
                <th className="py-3 px-4 text-right">Perubahan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {stockMovements.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-500">
                    Belum ada riwayat mutasi stok.
                  </td>
                </tr>
              ) : (
                stockMovements.map((mv) => (
                  <tr key={mv.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4 font-mono text-slate-500 tabular-nums">
                      {new Date(mv.createdAt).toLocaleString('id-ID')}
                    </td>
                    <td className="py-3 px-4 font-semibold text-slate-900">{mv.targetName}</td>
                    <td className="py-3 px-4 text-slate-600">{mv.reason}</td>
                    <td className="py-3 px-4 font-mono text-slate-500">{mv.referenceId}</td>
                    <td
                      className={`py-3 px-4 text-right font-mono font-semibold tabular-nums ${
                        mv.delta < 0 ? 'text-red-600' : 'text-emerald-700'
                      }`}
                    >
                      {mv.delta > 0 ? `+${mv.delta}` : mv.delta} {mv.unit}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Modal: Add/Edit Product */}
      {productModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-sm p-4">
          <div className="w-full max-w-xl rounded-2xl liquid-glass-strong p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="font-display text-lg font-bold text-slate-900">
                {prodId ? 'Ubah Produk' : 'Tambah Produk Baru'}
              </h3>
              <button
                type="button"
                onClick={() => setProductModalOpen(false)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveProduct} className="mt-4 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Nama Produk
                  </label>
                  <input
                    type="text"
                    required
                    value={prodName}
                    onChange={(e) => setProdName(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Kategori</label>
                  <input
                    type="text"
                    required
                    value={prodCategory}
                    onChange={(e) => setProdCategory(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Varian</label>
                  <input
                    type="text"
                    required
                    value={varName}
                    onChange={(e) => setVarName(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">SKU</label>
                  <input
                    type="text"
                    required
                    value={varSku}
                    onChange={(e) => setVarSku(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Barcode</label>
                  <input
                    type="text"
                    required
                    value={varBarcode}
                    onChange={(e) => setVarBarcode(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Harga Jual (Rp)
                  </label>
                  <input
                    type="number"
                    required
                    min={0}
                    value={varPrice}
                    onChange={(e) => setVarPrice(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Modal (Rp)</label>
                  <input
                    type="number"
                    required
                    min={0}
                    value={varCost}
                    onChange={(e) => setVarCost(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Stok Awal</label>
                  <input
                    type="number"
                    required
                    min={0}
                    value={varStock}
                    onChange={(e) => setVarStock(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-xs font-medium text-slate-700">
                    Komposisi Bahan Baku (Otomatis Terpotong Saat Terjual)
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setProdRecipe((prev) => [
                        ...prev,
                        { ingredientId: ingredients[0]?.id ?? '', quantity: 10 },
                      ])
                    }
                    className="text-xs font-semibold text-emerald-700 hover:text-emerald-800"
                  >
                    + Tambah Bahan
                  </button>
                </div>
                <div className="space-y-2">
                  {prodRecipe.map((rec, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <select
                        value={rec.ingredientId}
                        onChange={(e) =>
                          setProdRecipe((prev) =>
                            prev.map((r, i) =>
                              i === idx ? { ...r, ingredientId: e.target.value } : r,
                            ),
                          )
                        }
                        className="flex-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                      >
                        {ingredients.map((ing) => (
                          <option key={ing.id} value={ing.id}>
                            {ing.name} ({ing.unit})
                          </option>
                        ))}
                      </select>
                      <input
                        type="number"
                        min={0.1}
                        step="any"
                        value={rec.quantity}
                        onChange={(e) =>
                          setProdRecipe((prev) =>
                            prev.map((r, i) =>
                              i === idx ? { ...r, quantity: Number(e.target.value) } : r,
                            ),
                          )
                        }
                        className="w-24 rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setProdRecipe((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="text-red-500 p-1"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setProductModalOpen(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  Simpan Produk
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Add Ingredient */}
      {ingModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-sm p-4">
          <div className="w-full max-w-md rounded-2xl liquid-glass-strong p-6">
            <h3 className="font-display text-lg font-bold text-slate-900">Tambah Bahan Baku</h3>
            <form onSubmit={handleSaveIngredient} className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">SKU Bahan</label>
                <input
                  type="text"
                  required
                  value={ingSku}
                  onChange={(e) => setIngSku(e.target.value)}
                  placeholder="BHN-01"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Nama Bahan</label>
                <input
                  type="text"
                  required
                  value={ingName}
                  onChange={(e) => setIngName(e.target.value)}
                  placeholder="Sirup Caramel"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Satuan</label>
                  <select
                    value={ingUnit}
                    onChange={(e) => setIngUnit(e.target.value as IngredientUnit)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  >
                    <option value="gram">gram</option>
                    <option value="ml">ml</option>
                    <option value="pcs">pcs</option>
                    <option value="slice">slice</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Stok Awal</label>
                  <input
                    type="number"
                    required
                    min={0}
                    value={ingStock}
                    onChange={(e) => setIngStock(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Batas Minimum
                  </label>
                  <input
                    type="number"
                    required
                    min={0}
                    value={ingMinStock}
                    onChange={(e) => setIngMinStock(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    HPP / Satuan (Rp)
                  </label>
                  <input
                    type="number"
                    required
                    min={0}
                    value={ingCost}
                    onChange={(e) => setIngCost(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setIngModalOpen(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  Simpan Bahan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Adjust Stock */}
      {adjustingIng && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 backdrop-blur-sm p-4">
          <div className="w-full max-w-sm rounded-2xl liquid-glass-strong p-6">
            <h3 className="font-display text-lg font-bold text-slate-900">
              Sesuaikan Stok: {adjustingIng.name}
            </h3>
            <p className="text-xs text-slate-500 mt-1">
              Stok saat ini:{' '}
              <span className="font-mono font-semibold">
                {adjustingIng.stock} {adjustingIng.unit}
              </span>
            </p>
            <form onSubmit={handleAdjustStock} className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Perubahan (+ tambah / - kurang) dalam {adjustingIng.unit}
                </label>
                <input
                  type="number"
                  required
                  step="any"
                  value={adjustDelta}
                  onChange={(e) => setAdjustDelta(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Alasan</label>
                <input
                  type="text"
                  required
                  value={adjustReason}
                  onChange={(e) => setAdjustReason(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setAdjustingIng(null)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  Simpan Perubahan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
