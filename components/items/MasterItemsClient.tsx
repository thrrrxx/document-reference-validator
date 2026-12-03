'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Package,
  Plus,
  Search,
  Pencil,
  Trash2,
  X,
  Sparkles,
  RefreshCw,
  CheckCircle2,
} from 'lucide-react';
import { useLanguage } from '@/components/i18n/LanguageContext';

export interface MasterItemRecord {
  id: string;
  itemCode: string;
  itemName: string;
  itemType: string;
  uom: string;
  unitPrice: number;
  defaultBomRatio: number;
  vendor?: string | null;
  description?: string | null;
  externalSystem?: string | null;
  isActive: boolean;
}

function formatRupiah(amount: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(amount);
}

export default function MasterItemsClient({
  initialItems = [],
}: {
  initialItems?: MasterItemRecord[];
}) {
  const { t } = useLanguage();
  const [items, setItems] = useState<MasterItemRecord[]>(initialItems);
  const [searchQuery, setSearchQuery] = useState('');
  const [isLoading, setIsLoading] = useState(initialItems.length === 0);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<MasterItemRecord | null>(null);
  const [formState, setFormState] = useState({
    itemCode: '',
    itemName: '',
    itemType: 'INVENTORY',
    uom: 'PCS',
    unitPrice: '0',
    defaultBomRatio: '1',
    vendor: '',
    description: '',
  });

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  };

  const fetchItems = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await fetch('/api/items', { cache: 'no-store' });
      const json = await res.json();
      if (json.success && Array.isArray(json.data)) {
        setItems(json.data);
      }
    } catch (err) {
      console.error('Gagal mengambil Master Material:', err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchItems();
  }, [fetchItems]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (it) =>
        it.itemCode.toLowerCase().includes(q) ||
        it.itemName.toLowerCase().includes(q) ||
        (it.vendor || '').toLowerCase().includes(q)
    );
  }, [items, searchQuery]);

  const openCreateModal = () => {
    setEditingItem(null);
    setFormState({
      itemCode: `MAT-${String(items.length + 1).padStart(3, '0')}`,
      itemName: '',
      itemType: 'INVENTORY',
      uom: 'PCS',
      unitPrice: '0',
      defaultBomRatio: '1',
      vendor: '',
      description: '',
    });
    setIsModalOpen(true);
  };

  const openEditModal = (item: MasterItemRecord) => {
    setEditingItem(item);
    setFormState({
      itemCode: item.itemCode,
      itemName: item.itemName,
      itemType: item.itemType,
      uom: item.uom,
      unitPrice: String(item.unitPrice),
      defaultBomRatio: String(item.defaultBomRatio ?? 1),
      vendor: item.vendor || '',
      description: item.description || '',
    });
    setIsModalOpen(true);
  };

  const handleSeedSamples = async () => {
    setIsSubmitting(true);
    try {
      const res = await fetch('/api/items', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ seedSample: true }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.message || 'Gagal mengisi contoh material');
      }
      showToast(json.message);
      await fetchItems();
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Gagal mengisi contoh material');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSubmitting(true);
    try {
      const url = editingItem ? `/api/items/${editingItem.id}` : '/api/items';
      const method = editingItem ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          itemCode: formState.itemCode.trim(),
          itemName: formState.itemName.trim(),
          itemType: formState.itemType,
          uom: formState.uom.trim() || 'PCS',
          unitPrice: Number(formState.unitPrice) || 0,
          defaultBomRatio: Number(formState.defaultBomRatio) || 1,
          vendor: formState.vendor.trim(),
          description: formState.description.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.message || 'Gagal menyimpan material');
      }

      showToast(json.message);
      setIsModalOpen(false);
      await fetchItems();
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Gagal menyimpan material');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDelete = async (item: MasterItemRecord) => {
    if (!confirm(`Hapus material ${item.itemCode} (${item.itemName}) dari katalog?`)) return;
    try {
      const res = await fetch(`/api/items/${item.id}`, { method: 'DELETE' });
      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.message || 'Gagal menghapus material');
      }
      showToast(json.message);
      await fetchItems();
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Gagal menghapus material');
    }
  };

  return (
    <div className="space-y-6">
      {toast && (
        <div className="fixed bottom-6 right-6 z-50 flex items-center gap-2.5 px-4 py-3 rounded-xl bg-gray-900 dark:bg-blue-600 text-white text-xs font-semibold shadow-xl">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 dark:text-white" />
          <span>{toast}</span>
        </div>
      )}

      {/* Header */}
      <div className="bg-white dark:bg-[#12141A] p-6 rounded-2xl border border-gray-200/80 dark:border-white/[0.08] shadow-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold text-gray-900 dark:text-[#F8FAFC] tracking-tight">
              {t('Master Material / Katalog Item', 'Master Items & Materials')}
            </h1>
            <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-400">
              {items.length} SKU
            </span>
          </div>
          <p className="text-xs text-gray-500 dark:text-[#94A3B8] mt-1">
            {t(
              'Katalog material terpusat untuk pengisian otomatis pada form BOM, PR, dan integrasi Accurate.',
              'Centralized material catalog for auto-filling BOM, PR, and Accurate integration.'
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={handleSeedSamples}
            disabled={isSubmitting}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-gray-200 dark:border-white/[0.08] bg-gray-50 dark:bg-[#1A1D24] text-xs font-semibold text-gray-700 dark:text-neutral-200 hover:bg-gray-100 dark:hover:bg-[#1A1D24]/80 transition"
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-500" />
            <span>{t('Isi Contoh Material', 'Seed Sample Items')}</span>
          </button>
          <button
            type="button"
            onClick={fetchItems}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-gray-200 dark:border-white/[0.08] text-xs font-semibold text-gray-700 dark:text-neutral-200 hover:bg-gray-50 dark:hover:bg-[#1A1D24] transition"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>{t('Segarkan', 'Refresh')}</span>
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 text-xs font-bold text-white hover:bg-blue-700 transition shadow-xs"
          >
            <Plus className="w-4 h-4" />
            <span>{t('Tambah Material', 'Add Material')}</span>
          </button>
        </div>
      </div>

      {/* Search */}
      <div className="relative">
        <Search className="w-4 h-4 text-gray-400 absolute left-4 top-3.5" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder={t(
            'Cari kode barang (SKU), nama material, atau vendor default...',
            'Search item code (SKU), material name, or default vendor...'
          )}
          className="w-full pl-11 pr-4 py-3 rounded-2xl bg-white dark:bg-[#12141A] border border-gray-200/80 dark:border-white/[0.08] text-xs text-gray-900 dark:text-[#F8FAFC] focus:outline-none focus:ring-2 focus:ring-blue-500/30"
        />
      </div>

      {/* Table */}
      <div className="bg-white dark:bg-[#12141A] rounded-2xl border border-gray-200/80 dark:border-white/[0.08] shadow-xs overflow-hidden">
        {filteredItems.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <div className="w-14 h-14 rounded-2xl bg-blue-50 dark:bg-blue-500/15 text-blue-600 dark:text-blue-400 flex items-center justify-center mx-auto">
              <Package className="w-7 h-7" />
            </div>
            <h3 className="text-sm font-bold text-gray-900 dark:text-white">
              {items.length === 0
                ? t('Belum Ada Master Material', 'No Master Materials Yet')
                : t('Material Tidak Ditemukan', 'No Matching Materials')}
            </h3>
            <p className="text-xs text-gray-500 dark:text-[#94A3B8] max-w-md mx-auto">
              {t(
                'Tambahkan material di sini atau klik "Isi Contoh Material" agar kode barang, nama, satuan, dan harga otomatis terisi saat membuat BOM atau PR.',
                'Add materials here or click "Seed Sample Items" to auto-fill BOM and PR forms.'
              )}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-gray-50/75 dark:bg-[#1A1D24]/60 text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:text-[#94A3B8] border-b border-gray-100 dark:border-white/[0.08]">
                <tr>
                  <th className="px-5 py-3">Kode Barang</th>
                  <th className="px-5 py-3">Nama Material</th>
                  <th className="px-5 py-3">Satuan</th>
                  <th className="px-5 py-3">Rasio BOM</th>
                  <th className="px-5 py-3 text-right">Harga Satuan</th>
                  <th className="px-5 py-3">Sumber</th>
                  <th className="px-5 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-white/[0.08]">
                {filteredItems.map((it) => (
                  <tr key={it.id} className="hover:bg-gray-50/70 dark:hover:bg-[#1A1D24]/40 transition">
                    <td className="px-5 py-3.5 font-mono font-bold text-blue-600 dark:text-blue-400 whitespace-nowrap">
                      {it.itemCode}
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="font-semibold text-gray-900 dark:text-[#F8FAFC]">{it.itemName}</div>
                      {it.vendor && (
                        <div className="text-[11px] text-gray-500 dark:text-[#94A3B8] mt-0.5">
                          Vendor: {it.vendor}
                        </div>
                      )}
                    </td>
                    <td className="px-5 py-3.5 font-mono text-gray-700 dark:text-neutral-300">{it.uom}</td>
                    <td className="px-5 py-3.5 font-mono text-gray-700 dark:text-neutral-300">
                      {it.defaultBomRatio}
                    </td>
                    <td className="px-5 py-3.5 text-right font-mono font-semibold text-gray-900 dark:text-[#F8FAFC] whitespace-nowrap">
                      {formatRupiah(it.unitPrice)}
                    </td>
                    <td className="px-5 py-3.5">
                      <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300">
                        {it.externalSystem || 'LOCAL'}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditModal(it)}
                          title="Edit material"
                          className="p-1.5 rounded-lg text-gray-400 hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/40 transition"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(it)}
                          title="Hapus material"
                          className="p-1.5 rounded-lg text-gray-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal Create / Edit */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-[#12141A] w-full max-w-lg rounded-2xl border border-gray-200 dark:border-white/[0.08] shadow-2xl overflow-hidden">
            <div className="p-5 border-b border-gray-100 dark:border-white/[0.08] flex items-center justify-between">
              <h3 className="text-base font-bold text-gray-900 dark:text-white flex items-center gap-2">
                <Package className="w-4 h-4 text-blue-600" />
                <span>{editingItem ? 'Edit Master Material' : 'Tambah Master Material'}</span>
              </h3>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1 rounded-lg text-gray-400 hover:text-gray-600 dark:hover:text-neutral-200"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-5 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 dark:text-neutral-300 mb-1">
                    Kode Barang / SKU *
                  </label>
                  <input
                    type="text"
                    required
                    value={formState.itemCode}
                    onChange={(e) => setFormState({ ...formState, itemCode: e.target.value })}
                    placeholder="MAT-AIS-001"
                    className="w-full px-3 py-2 bg-gray-50 dark:bg-[#1A1D24] rounded-xl border border-gray-200 dark:border-white/[0.08] text-xs font-mono text-gray-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-700 dark:text-neutral-300 mb-1">
                    Satuan (UOM) *
                  </label>
                  <input
                    type="text"
                    required
                    list="master-uom-options"
                    value={formState.uom}
                    onChange={(e) => setFormState({ ...formState, uom: e.target.value })}
                    placeholder="PCS / UNIT / MTR"
                    className="w-full px-3 py-2 bg-gray-50 dark:bg-[#1A1D24] rounded-xl border border-gray-200 dark:border-white/[0.08] text-xs text-gray-900 dark:text-white"
                  />
                  <datalist id="master-uom-options">
                    <option value="PCS">Pieces</option>
                    <option value="UNIT">Unit</option>
                    <option value="SET">Set</option>
                    <option value="EA">Each</option>
                    <option value="PAIR">Pair / Pasang</option>
                    <option value="PACK">Pack</option>
                    <option value="BOX">Box</option>
                    <option value="CTN">Carton</option>
                    <option value="PALLET">Pallet</option>
                    <option value="LOT">Lot</option>
                    <option value="DOZ">Dozen / Lusin</option>
                    <option value="BAG">Bag / Sak</option>
                    <option value="DRUM">Drum</option>
                    <option value="CAN">Can / Kaleng</option>
                    <option value="BTL">Bottle / Botol</option>
                    <option value="ROLL">Roll / Gulung</option>
                    <option value="SHEET">Sheet / Lembar</option>
                    <option value="MM">Millimeter</option>
                    <option value="CM">Centimeter</option>
                    <option value="MTR">Meter</option>
                    <option value="INCH">Inch</option>
                    <option value="FT">Feet</option>
                    <option value="SQM">Square Meter (m²)</option>
                    <option value="GR">Gram</option>
                    <option value="KG">Kilogram</option>
                    <option value="TON">Ton</option>
                    <option value="ML">Milliliter</option>
                    <option value="LTR">Liter</option>
                    <option value="CBM">Cubic Meter (m³)</option>
                    <option value="GAL">Gallon</option>
                    <option value="HR">Hour / Jam</option>
                    <option value="DAY">Day / Hari</option>
                    <option value="SVC">Service / Jasa</option>
                  </datalist>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 dark:text-neutral-300 mb-1">
                  Nama Material / Barang *
                </label>
                <input
                  type="text"
                  required
                  value={formState.itemName}
                  onChange={(e) => setFormState({ ...formState, itemName: e.target.value })}
                  placeholder="Contoh: Modul Transponder AIS Class-B VT"
                  className="w-full px-3 py-2 bg-gray-50 dark:bg-[#1A1D24] rounded-xl border border-gray-200 dark:border-white/[0.08] text-xs text-gray-900 dark:text-white"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 dark:text-neutral-300 mb-1">
                    Harga Satuan (Rp)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={formState.unitPrice}
                    onChange={(e) => setFormState({ ...formState, unitPrice: e.target.value })}
                    className="w-full px-3 py-2 bg-gray-50 dark:bg-[#1A1D24] rounded-xl border border-gray-200 dark:border-white/[0.08] text-xs font-mono text-gray-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-700 dark:text-neutral-300 mb-1">
                    Rasio BOM Default
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    value={formState.defaultBomRatio}
                    onChange={(e) => setFormState({ ...formState, defaultBomRatio: e.target.value })}
                    className="w-full px-3 py-2 bg-gray-50 dark:bg-[#1A1D24] rounded-xl border border-gray-200 dark:border-white/[0.08] text-xs font-mono text-gray-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-700 dark:text-neutral-300 mb-1">
                    Tipe Item
                  </label>
                  <select
                    value={formState.itemType}
                    onChange={(e) => setFormState({ ...formState, itemType: e.target.value })}
                    className="w-full px-3 py-2 bg-gray-50 dark:bg-[#1A1D24] rounded-xl border border-gray-200 dark:border-white/[0.08] text-xs text-gray-900 dark:text-white"
                  >
                    <option value="INVENTORY">INVENTORY</option>
                    <option value="NON_INVENTORY">NON_INVENTORY</option>
                    <option value="SERVICE">SERVICE</option>
                    <option value="GROUP">GROUP</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-700 dark:text-neutral-300 mb-1">
                  Vendor Default (Opsional)
                </label>
                <input
                  type="text"
                  value={formState.vendor}
                  onChange={(e) => setFormState({ ...formState, vendor: e.target.value })}
                  placeholder="PT. Elektronika Maritim Nusantara"
                  className="w-full px-3 py-2 bg-gray-50 dark:bg-[#1A1D24] rounded-xl border border-gray-200 dark:border-white/[0.08] text-xs text-gray-900 dark:text-white"
                />
              </div>

              <div className="pt-3 border-t border-gray-100 dark:border-white/[0.08] flex justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-gray-600 dark:text-neutral-300 hover:bg-gray-100 dark:hover:bg-[#1A1D24]"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-5 py-2 rounded-xl bg-blue-600 text-xs font-bold text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  {isSubmitting ? 'Menyimpan...' : 'Simpan Material'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
