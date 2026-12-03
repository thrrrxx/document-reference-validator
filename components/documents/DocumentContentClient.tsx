'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  FileText,
  Search,
  Edit3,
  Plus,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  X,
  Building2,
  Package,
  ArrowRight,
  Calculator,
  Save,
  Layers,
} from 'lucide-react';

export type DocSlug = 'bom' | 'pr' | 'po' | 'grn' | 'pi' | 'pp';

export interface DocMetaConfig {
  slug: DocSlug;
  code: 'BOM' | 'PR' | 'PO' | 'GRN' | 'PI' | 'PP';
  title: string;
  subtitle: string;
  quantityLabel: string;
  showBatchQty?: boolean;
  showTaxes?: boolean;
}

export const DOC_TYPE_META: Record<DocSlug, DocMetaConfig> = {
  bom: {
    slug: 'bom',
    code: 'BOM',
    title: 'Bill of Materials (BOM)',
    subtitle: 'Daftar kebutuhan material, komponen produksi, batch produksi, dan estimasi biaya awal.',
    quantityLabel: 'Total Kuantitas Material',
    showBatchQty: true,
  },
  pr: {
    slug: 'pr',
    code: 'PR',
    title: 'Purchase Requisition (PR)',
    subtitle: 'Permintaan pembelian material/jasa internal beserta rincian kuantitas dan estimasi anggaran.',
    quantityLabel: 'Kuantitas Diminta (PR)',
  },
  po: {
    slug: 'po',
    code: 'PO',
    title: 'Purchase Order (PO)',
    subtitle: 'Pesanan pembelian resmi ke vendor beserta harga satuan, kuantitas order, diskon, dan pajak.',
    quantityLabel: 'Kuantitas Dipesan (PO)',
    showTaxes: true,
  },
  grn: {
    slug: 'grn',
    code: 'GRN',
    title: 'Goods Received Note (GRN)',
    subtitle: 'Catatan penerimaan barang fisik di gudang untuk pencocokan kuantitas terhadap PO.',
    quantityLabel: 'Kuantitas Diterima Fisik',
  },
  pi: {
    slug: 'pi',
    code: 'PI',
    title: 'Purchase Invoice (PI)',
    subtitle: 'Faktur tagihan vendor untuk 3-Way Matching (PO vs GRN vs Invoice) termasuk PPN dan PPh.',
    quantityLabel: 'Kuantitas Ditagihkan',
    showTaxes: true,
  },
  pp: {
    slug: 'pp',
    code: 'PP',
    title: 'Payment Proof (PP)',
    subtitle: 'Bukti pelunasan pembayaran ke vendor sesuai total tagihan pada Purchase Invoice.',
    quantityLabel: 'Kuantitas Terbayar',
    showTaxes: true,
  },
};

interface DocumentItemRow {
  id?: string;
  itemCode: string;
  itemName: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  totalPrice?: number;
  bomRatio?: number;
  notes?: string;
}

interface RelatedDocSummary {
  relationId: string;
  id: string;
  documentType: string;
  documentNumber: string;
  validationStatus: 'VALID' | 'WARNING' | 'INVALID' | 'FAILED' | 'PENDING' | 'SKIPPED';
}

interface DocumentRecord {
  id: string;
  documentType: string;
  documentNumber: string;
  referenceNumber: string | null;
  documentDate: string;
  vendor: string;
  amount: number;
  currency: string;
  quantity: number | null;
  batchQuantity: number | null;
  productionBatch: string;
  taxAmount: number;
  taxRate: number;
  withholdingTax: number;
  discountAmount: number;
  description: string;
  notes: string;
  status: 'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'REJECTED' | 'ARCHIVED' | 'VOID';
  validationStatus: string;
  createdBy: string;
  items: DocumentItemRow[];
  upstreamDocs: RelatedDocSummary[];
  downstreamDocs: RelatedDocSummary[];
}

const STATUS_BADGE_CLASSES: Record<DocumentRecord['status'], string> = {
  APPROVED:
    'bg-emerald-50 dark:bg-[#10B981]/15 text-emerald-700 dark:text-[#10B981] border-emerald-200 dark:border-[#10B981]/30',
  SUBMITTED:
    'bg-blue-50 dark:bg-blue-500/15 text-blue-700 dark:text-blue-400 border-blue-200 dark:border-blue-500/30',
  DRAFT:
    'bg-amber-50 dark:bg-[#FDA600]/15 text-amber-700 dark:text-[#FDA600] border-amber-200 dark:border-[#FDA600]/30',
  REJECTED:
    'bg-rose-50 dark:bg-rose-500/15 text-rose-700 dark:text-rose-400 border-rose-200 dark:border-rose-500/30',
  ARCHIVED:
    'bg-purple-50 dark:bg-purple-500/15 text-purple-700 dark:text-purple-400 border-purple-200 dark:border-purple-500/30',
  VOID:
    'bg-gray-100 dark:bg-[#1A1D24] text-gray-500 dark:text-[#94A3B8] border-gray-200 dark:border-white/[0.08] line-through',
};

function formatRupiah(amount: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(amount || 0);
}

export default function DocumentContentClient({ slug }: { slug: DocSlug }) {
  const meta = DOC_TYPE_META[slug];
  const isBom = slug === 'bom';
  const [docs, setDocs] = useState<DocumentRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Modal Edit State
  const [editingDoc, setEditingDoc] = useState<DocumentRecord | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [formState, setFormState] = useState({
    documentDate: '',
    vendor: '',
    description: '',
    amount: '',
    quantity: '',
    productionBatch: '',
    taxAmount: '',
    withholdingTax: '',
    discountAmount: '',
    status: 'SUBMITTED' as DocumentRecord['status'],
    notes: '',
  });
  const [itemsState, setItemsState] = useState<DocumentItemRow[]>([]);
  const [masterItems, setMasterItems] = useState<
    {
      id: string;
      itemCode: string;
      itemName: string;
      uom: string;
      unitPrice: number;
      defaultBomRatio: number;
    }[]
  >([]);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 4000);
  };

  const fetchDocuments = useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await fetch(`/api/documents?type=${encodeURIComponent(meta.code)}`, {
        cache: 'no-store',
      });
      const json = await res.json();
      if (json.success && Array.isArray(json.data)) {
        setDocs(json.data);
      }
    } catch (err) {
      console.error('Failed to fetch documents:', err);
    } finally {
      setIsLoading(false);
    }
  }, [meta.code]);

  useEffect(() => {
    fetchDocuments();
  }, [fetchDocuments]);

  useEffect(() => {
    fetch('/api/items?activeOnly=true', { cache: 'no-store' })
      .then((r) => r.json())
      .then((json) => {
        if (json.success && Array.isArray(json.data)) {
          setMasterItems(json.data);
        }
      })
      .catch(() => {});
  }, []);

  const filteredDocs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return docs;
    return docs.filter(
      (d) =>
        d.documentNumber.toLowerCase().includes(q) ||
        (d.referenceNumber || '').toLowerCase().includes(q) ||
        (d.productionBatch || '').toLowerCase().includes(q) ||
        d.vendor.toLowerCase().includes(q) ||
        d.description.toLowerCase().includes(q) ||
        d.items.some(
          (it) =>
            it.itemCode.toLowerCase().includes(q) ||
            it.itemName.toLowerCase().includes(q)
        )
    );
  }, [docs, searchQuery]);

  const stats = useMemo(() => {
    const totalCount = docs.length;
    const totalAmount = docs.reduce((acc, d) => acc + (d.amount || 0), 0);
    const totalItemsCount = docs.reduce((acc, d) => acc + d.items.length, 0);
    const missingQtyCount = docs.filter(
      (d) => (d.quantity === null || d.quantity === 0) && d.items.length === 0
    ).length;
    return { totalCount, totalAmount, totalItemsCount, missingQtyCount };
  }, [docs]);

  const openEditor = (doc: DocumentRecord) => {
    setEditingDoc(doc);
    setFormState({
      documentDate: doc.documentDate ? doc.documentDate.slice(0, 10) : '',
      vendor: doc.vendor || '',
      description: doc.description || '',
      amount: String(doc.amount ?? 0),
      quantity: doc.quantity !== null ? String(doc.quantity) : '',
      productionBatch:
        doc.productionBatch ||
        (doc.batchQuantity !== null && doc.batchQuantity > 0 ? String(doc.batchQuantity) : ''),
      taxAmount: String(doc.taxAmount ?? 0),
      withholdingTax: String(doc.withholdingTax ?? 0),
      discountAmount: String(doc.discountAmount ?? 0),
      status: doc.status === 'VOID' ? 'SUBMITTED' : doc.status,
      notes: doc.notes || '',
    });
    setItemsState(
      doc.items.map((it) => ({
        itemCode: it.itemCode,
        itemName: it.itemName,
        unit: it.unit || 'PCS',
        quantity: it.quantity,
        unitPrice: it.unitPrice,
        bomRatio: it.bomRatio ?? 1,
        notes: it.notes || '',
      }))
    );
  };

  const addItemRow = () => {
    setItemsState((prev) => [
      ...prev,
      {
        itemCode: `${slug === 'bom' ? 'MAT' : 'SKU'}-${String(prev.length + 1).padStart(3, '0')}`,
        itemName: '',
        unit: 'PCS',
        quantity: 1,
        unitPrice: 0,
        bomRatio: 1,
      },
    ]);
  };

  const addMultipleItemRows = (count: number) => {
    setItemsState((prev) => {
      const added: DocumentItemRow[] = Array.from({ length: count }, (_, i) => ({
        itemCode: `${slug === 'bom' ? 'MAT' : 'SKU'}-${String(prev.length + i + 1).padStart(3, '0')}`,
        itemName: '',
        unit: 'PCS',
        quantity: 1,
        unitPrice: 0,
        bomRatio: 1,
      }));
      return [...prev, ...added];
    });
  };

  const addMasterItemRow = (itemCode: string) => {
    const selected = masterItems.find((m) => m.itemCode === itemCode);
    if (!selected) return;
    setItemsState((prev) => [
      ...prev,
      {
        itemCode: selected.itemCode,
        itemName: selected.itemName,
        unit: selected.uom || 'PCS',
        quantity: selected.defaultBomRatio || 1,
        unitPrice: selected.unitPrice || 0,
        bomRatio: selected.defaultBomRatio || 1,
      },
    ]);
  };

  const updateItemRow = (index: number, field: keyof DocumentItemRow, value: string) => {
    setItemsState((prev) =>
      prev.map((row, idx) => {
        if (idx !== index) return row;
        if (field === 'quantity' || field === 'unitPrice' || field === 'bomRatio') {
          return { ...row, [field]: Number(value) || 0 };
        }
        if (field === 'itemCode') {
          const matched = masterItems.find(
            (m) => m.itemCode.toLowerCase() === value.trim().toLowerCase()
          );
          if (matched) {
            return {
              ...row,
              itemCode: matched.itemCode,
              itemName: matched.itemName,
              unit: matched.uom || 'PCS',
              unitPrice: matched.unitPrice || 0,
              bomRatio: matched.defaultBomRatio || 1,
              quantity: row.quantity || matched.defaultBomRatio || 1,
            };
          }
        }
        return { ...row, [field]: value };
      })
    );
  };

  const removeItemRow = (index: number) => {
    setItemsState((prev) => prev.filter((_, idx) => idx !== index));
  };

  const syncTotalsFromItems = () => {
    if (itemsState.length === 0) return;
    const totalQty = itemsState.reduce((sum, it) => sum + (Number(it.quantity) || 0), 0);
    const subtotal = itemsState.reduce(
      (sum, it) => sum + (Number(it.quantity) || 0) * (Number(it.unitPrice) || 0),
      0
    );
    const tax = Number(formState.taxAmount) || 0;
    const disc = Number(formState.discountAmount) || 0;
    setFormState((prev) => ({
      ...prev,
      quantity: String(totalQty),
      ...(isBom ? {} : { amount: String(Math.max(0, subtotal + tax - disc)) }),
    }));
  };

  const handleSaveDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingDoc) return;

    const validItems = itemsState.filter((it) => it.itemCode.trim() && it.itemName.trim());

    setIsSaving(true);
    try {
      const res = await fetch(`/api/documents/${encodeURIComponent(editingDoc.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          documentDate: formState.documentDate || undefined,
          vendor: isBom ? undefined : formState.vendor,
          description: formState.description,
          amount: isBom ? undefined : Number(formState.amount) || 0,
          quantity: formState.quantity.trim() !== '' ? Number(formState.quantity) : null,
          productionBatch: isBom ? formState.productionBatch.trim() || null : undefined,
          taxAmount: isBom ? undefined : Number(formState.taxAmount) || 0,
          withholdingTax: isBom ? undefined : Number(formState.withholdingTax) || 0,
          discountAmount: isBom ? undefined : Number(formState.discountAmount) || 0,
          status: formState.status,
          notes: formState.notes,
          items: validItems,
        }),
      });

      const json = await res.json();
      if (!res.ok || !json.success) {
        throw new Error(json.message || 'Gagal menyimpan perubahan dokumen');
      }

      showToast(json.message || `Isi dokumen ${editingDoc.documentNumber} berhasil diperbarui!`);
      setEditingDoc(null);
      await fetchDocuments();
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Terjadi kesalahan saat menyimpan dokumen');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-6 right-6 z-50 flex items-center gap-2.5 bg-gray-900 dark:bg-[#12141A] text-white px-4 py-3 rounded-xl shadow-2xl border border-gray-800 dark:border-white/[0.12] animate-in fade-in slide-in-from-bottom-4 duration-300">
          <CheckCircle2 className="w-4 h-4 text-[#10B981]" />
          <span className="text-xs font-semibold">{toastMessage}</span>
        </div>
      )}

      {/* Header Banner */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 bg-white dark:bg-[#12141A] p-6 rounded-2xl border border-gray-200/80 dark:border-white/[0.08] shadow-xs">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <span className="px-2.5 py-1 rounded-lg bg-blue-600 text-white text-xs font-mono font-bold">
              {meta.code}
            </span>
            <h1 className="text-xl sm:text-2xl font-bold text-gray-900 dark:text-[#F8FAFC] tracking-tight">
              {meta.title}
            </h1>
          </div>
          <p className="text-xs text-gray-500 dark:text-[#94A3B8] max-w-2xl">
            {meta.subtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/dashboard/references"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-gray-200 dark:border-white/[0.08] bg-gray-50 dark:bg-[#1A1D24] text-xs font-semibold text-gray-700 dark:text-neutral-200 hover:bg-gray-100 dark:hover:bg-[#1A1D24]/80 transition"
          >
            <Layers className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
            <span>Lihat Alur Referensi</span>
          </Link>
        </div>
      </div>

      {/* Quick Switcher across 6 Document Types */}
      <div className="flex flex-wrap items-center gap-2">
        {(Object.values(DOC_TYPE_META) as DocMetaConfig[]).map((item) => {
          const isActive = item.slug === slug;
          return (
            <Link
              key={item.slug}
              href={`/dashboard/documents/${item.slug}`}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition border ${
                isActive
                  ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                  : 'bg-white dark:bg-[#12141A] text-gray-600 dark:text-[#94A3B8] border-gray-200/80 dark:border-white/[0.08] hover:border-blue-400 dark:hover:border-blue-500/40 hover:text-gray-900 dark:hover:text-[#F8FAFC]'
              }`}
            >
              <span className="font-mono font-bold mr-1.5">{item.code}</span>
              <span className="hidden sm:inline opacity-85 font-normal">
                {item.title.replace(/\s*\([^)]*\)/, '')}
              </span>
            </Link>
          );
        })}
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="p-4 rounded-2xl bg-white dark:bg-[#12141A] border border-gray-200/80 dark:border-white/[0.08] shadow-xs">
          <div className="text-xs font-semibold text-gray-500 dark:text-[#94A3B8]">
            Total Dokumen {meta.code}
          </div>
          <div className="text-2xl font-bold text-gray-900 dark:text-[#F8FAFC] mt-1">
            {stats.totalCount}
          </div>
        </div>
        <div className="p-4 rounded-2xl bg-white dark:bg-[#12141A] border border-gray-200/80 dark:border-white/[0.08] shadow-xs">
          <div className="text-xs font-semibold text-gray-500 dark:text-[#94A3B8]">
            {isBom ? 'Total Material Terdaftar' : `Akumulasi Nilai ${meta.code}`}
          </div>
          <div className="text-2xl font-bold text-blue-600 dark:text-blue-400 mt-1 font-mono">
            {isBom ? `${stats.totalItemsCount} Material` : formatRupiah(stats.totalAmount)}
          </div>
        </div>
        <div className="p-4 rounded-2xl bg-white dark:bg-[#12141A] border border-gray-200/80 dark:border-white/[0.08] shadow-xs">
          <div className="text-xs font-semibold text-gray-500 dark:text-[#94A3B8]">
            Rincian Kuantitas / Item Belum Diisi
          </div>
          <div className="flex items-center gap-2 mt-1">
            <span
              className={`text-2xl font-bold ${
                stats.missingQtyCount > 0
                  ? 'text-amber-600 dark:text-[#FDA600]'
                  : 'text-emerald-600 dark:text-[#10B981]'
              }`}
            >
              {stats.missingQtyCount}
            </span>
            <span className="text-xs text-gray-500 dark:text-[#94A3B8]">
              {stats.missingQtyCount > 0 ? 'dokumen perlu dilengkapi isinya' : 'semua terisi'}
            </span>
          </div>
        </div>
      </div>

      {/* Search Bar */}
      <div className="relative">
        <Search className="w-4 h-4 text-gray-400 absolute left-4 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder={
            isBom
              ? 'Cari nomor BOM, Flow ID, batch produksi, deskripsi, atau nama material...'
              : `Cari nomor ${meta.code}, Flow ID, vendor, deskripsi, atau item SKU...`
          }
          className="w-full pl-11 pr-4 py-3 bg-white dark:bg-[#12141A] rounded-xl border border-gray-200/80 dark:border-white/[0.08] text-sm text-gray-900 dark:text-[#F8FAFC] placeholder:text-gray-400 dark:placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-blue-500/40 transition"
        />
      </div>

      {/* Documents Table */}
      <div className="bg-white dark:bg-[#12141A] rounded-2xl border border-gray-200/80 dark:border-white/[0.08] shadow-xs overflow-hidden">
        {isLoading ? (
          <div className="p-12 text-center text-xs text-gray-500 dark:text-[#94A3B8]">
            Memuat data dokumen {meta.code} dari PostgreSQL...
          </div>
        ) : filteredDocs.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <FileText className="w-8 h-8 text-gray-400 mx-auto" />
            <h3 className="text-sm font-bold text-gray-900 dark:text-[#F8FAFC]">
              Belum ada dokumen {meta.code}
            </h3>
            <p className="text-xs text-gray-500 dark:text-[#94A3B8]">
              Buat alur baru atau lengkapi alur dari halaman Referensi Dokumen.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm text-gray-600 dark:text-neutral-300">
              <thead className="bg-gray-50/75 dark:bg-[#1A1D24]/70 text-[11px] font-semibold text-gray-500 dark:text-[#94A3B8] uppercase tracking-wider border-b border-gray-100 dark:border-white/[0.08]">
                <tr>
                  <th className="px-6 py-3.5">Nomor Dokumen & Alur</th>
                  <th className="px-6 py-3.5">{isBom ? 'Batch Produksi & Deskripsi' : 'Vendor & Deskripsi'}</th>
                  <th className="px-6 py-3.5">Isi Kuantitas & Item</th>
                  {!isBom && <th className="px-6 py-3.5">Nilai & Pajak</th>}
                  <th className="px-6 py-3.5">Status</th>
                  <th className="px-6 py-3.5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-white/[0.08]">
                {filteredDocs.map((doc) => {
                  const hasQtyOrItems =
                    (doc.quantity !== null && doc.quantity > 0) || doc.items.length > 0;
                  return (
                    <tr
                      key={doc.id}
                      className="hover:bg-gray-50/80 dark:hover:bg-[#1A1D24]/50 transition"
                    >
                      <td className="px-6 py-4">
                        <div className="font-mono font-bold text-gray-900 dark:text-[#F8FAFC] text-xs">
                          {doc.documentNumber}
                        </div>
                        <div className="flex items-center gap-2 mt-1 text-[11px]">
                          {doc.referenceNumber && (
                            <span className="font-mono text-blue-600 dark:text-blue-400 font-semibold">
                              {doc.referenceNumber}
                            </span>
                          )}
                          <span className="text-gray-400 dark:text-[#94A3B8]">
                            {new Date(doc.documentDate).toLocaleDateString('id-ID', {
                              day: '2-digit',
                              month: 'short',
                              year: 'numeric',
                            })}
                          </span>
                        </div>
                      </td>

                      <td className="px-6 py-4 max-w-xs">
                        {isBom ? (
                          <div className="text-xs font-semibold text-gray-800 dark:text-[#F8FAFC] font-mono">
                            {doc.productionBatch || 'Batch belum diisi'}
                          </div>
                        ) : (
                          <div className="flex items-center gap-1.5 text-xs font-semibold text-gray-800 dark:text-[#F8FAFC]">
                            <Building2 className="w-3.5 h-3.5 text-gray-400 flex-shrink-0" />
                            <span className="truncate">{doc.vendor || 'Vendor Umum'}</span>
                          </div>
                        )}
                        <p className="text-xs text-gray-500 dark:text-[#94A3B8] truncate mt-0.5">
                          {doc.description || doc.notes || '-'}
                        </p>
                      </td>

                      <td className="px-6 py-4">
                        {hasQtyOrItems ? (
                          <div className="space-y-1">
                            <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-[#10B981]/10 text-emerald-700 dark:text-[#10B981] border border-emerald-200 dark:border-[#10B981]/30 text-xs font-mono font-semibold">
                              <Package className="w-3 h-3" />
                              <span>{doc.quantity ?? 0} unit</span>
                            </div>
                            <div className="text-[11px] text-gray-500 dark:text-[#94A3B8] max-w-[220px] truncate">
                              {doc.items.length > 0
                                ? `${doc.items.length} material: ${doc.items.map((i) => i.itemName).join(', ')}`
                                : 'Kuantitas header terisi'}
                            </div>
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 dark:bg-[#FDA600]/10 text-amber-700 dark:text-[#FDA600] border border-amber-200 dark:border-[#FDA600]/30 text-[11px] font-medium">
                            <AlertTriangle className="w-3 h-3" />
                            <span>Isi qty/item belum dilengkapi</span>
                          </span>
                        )}
                      </td>

                      {!isBom && (
                        <td className="px-6 py-4 whitespace-nowrap">
                          <div className="font-mono font-semibold text-xs text-gray-900 dark:text-[#F8FAFC]">
                            {formatRupiah(doc.amount)}
                          </div>
                          {(doc.taxAmount > 0 || doc.withholdingTax > 0) && (
                            <div className="text-[11px] text-gray-500 dark:text-[#94A3B8] mt-0.5 font-mono">
                              PPN {formatRupiah(doc.taxAmount)} · PPh {formatRupiah(doc.withholdingTax)}
                            </div>
                          )}
                        </td>
                      )}

                      <td className="px-6 py-4">
                        <div className="flex flex-col gap-1">
                          <span
                            className={`inline-flex w-fit px-2 py-0.5 rounded-md text-[10px] font-bold uppercase border ${
                              STATUS_BADGE_CLASSES[doc.status] || STATUS_BADGE_CLASSES.DRAFT
                            }`}
                          >
                            {doc.status}
                          </span>
                          {doc.downstreamDocs.some((r) => r.validationStatus === 'WARNING') ||
                          doc.upstreamDocs.some((r) => r.validationStatus === 'WARNING') ? (
                            <span className="inline-flex items-center gap-1 text-[11px] text-amber-600 dark:text-[#FDA600] font-medium">
                              <AlertTriangle className="w-3 h-3" />
                              Warning relasi
                            </span>
                          ) : doc.downstreamDocs.some((r) => r.validationStatus === 'INVALID') ||
                            doc.upstreamDocs.some((r) => r.validationStatus === 'INVALID') ? (
                            <span className="inline-flex items-center gap-1 text-[11px] text-rose-600 dark:text-rose-400 font-medium">
                              <XCircle className="w-3 h-3" />
                              Invalid relasi
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[11px] text-emerald-600 dark:text-[#10B981] font-medium">
                              <CheckCircle2 className="w-3 h-3" />
                              Siap / Valid
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="px-6 py-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openEditor(doc)}
                          disabled={doc.status === 'VOID'}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition shadow-xs disabled:opacity-40"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>Lihat & Edit Isi</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal View & Edit Document Contents */}
      {editingDoc && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-xs">
          <div className="bg-white dark:bg-[#12141A] w-full max-w-4xl rounded-2xl border border-gray-200 dark:border-white/[0.08] shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
            {/* Modal Header */}
            <div className="px-6 py-4 border-b border-gray-100 dark:border-white/[0.08] flex items-center justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded bg-blue-600 text-white text-[11px] font-mono font-bold">
                    {editingDoc.documentType}
                  </span>
                  <h3 className="text-base font-bold text-gray-900 dark:text-[#F8FAFC] font-mono">
                    {editingDoc.documentNumber}
                  </h3>
                  {editingDoc.referenceNumber && (
                    <span className="text-xs font-mono text-blue-600 dark:text-blue-400">
                      ({editingDoc.referenceNumber})
                    </span>
                  )}
                </div>
                <p className="text-xs text-gray-500 dark:text-[#94A3B8] mt-0.5">
                  Kelola isi detail dokumen, kuantitas, nilai transaksi, serta rincian barang (SKU).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingDoc(null)}
                className="p-1.5 rounded-lg text-gray-400 hover:text-gray-600 dark:hover:text-neutral-200"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Body */}
            <form onSubmit={handleSaveDocument} className="overflow-y-auto p-6 space-y-6 flex-1">
              {/* Connected Lineage Summary */}
              {(editingDoc.upstreamDocs.length > 0 || editingDoc.downstreamDocs.length > 0) && (
                <div className="p-3.5 rounded-xl bg-gray-50 dark:bg-[#1A1D24] border border-gray-200/80 dark:border-white/[0.08] flex flex-wrap items-center gap-3 text-xs">
                  <span className="font-semibold text-gray-500 dark:text-[#94A3B8]">
                    Relasi Terhubung:
                  </span>
                  {editingDoc.upstreamDocs.map((u) => (
                    <span
                      key={u.relationId}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white dark:bg-[#12141A] border border-gray-200 dark:border-white/[0.08] font-mono"
                    >
                      <span className="text-gray-400">[{u.documentType}]</span>
                      <span className="font-semibold text-gray-800 dark:text-[#F8FAFC]">
                        {u.documentNumber}
                      </span>
                      <ArrowRight className="w-3 h-3 text-blue-500" />
                    </span>
                  ))}
                  <span className="px-2 py-0.5 rounded-md bg-blue-600/15 text-blue-600 dark:text-blue-400 font-mono font-bold border border-blue-500/30">
                    {editingDoc.documentNumber}
                  </span>
                  {editingDoc.downstreamDocs.map((d) => (
                    <span
                      key={d.relationId}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white dark:bg-[#12141A] border border-gray-200 dark:border-white/[0.08] font-mono"
                    >
                      <ArrowRight className="w-3 h-3 text-blue-500" />
                      <span className="text-gray-400">[{d.documentType}]</span>
                      <span className="font-semibold text-gray-800 dark:text-[#F8FAFC]">
                        {d.documentNumber}
                      </span>
                    </span>
                  ))}
                </div>
              )}

              {/* Header Fields */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 dark:text-neutral-300 mb-1">
                    Tanggal Dokumen
                  </label>
                  <input
                    type="date"
                    value={formState.documentDate}
                    onChange={(e) =>
                      setFormState((p) => ({ ...p, documentDate: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-xl bg-gray-50 dark:bg-[#1A1D24] border border-gray-200 dark:border-white/[0.08] text-xs text-gray-900 dark:text-[#F8FAFC] focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                  />
                </div>

                {!isBom && (
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 dark:text-neutral-300 mb-1">
                      Vendor / Rekanan
                    </label>
                    <input
                      type="text"
                      value={formState.vendor}
                      onChange={(e) => setFormState((p) => ({ ...p, vendor: e.target.value }))}
                      className="w-full px-3 py-2 rounded-xl bg-gray-50 dark:bg-[#1A1D24] border border-gray-200 dark:border-white/[0.08] text-xs text-gray-900 dark:text-[#F8FAFC] focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-semibold text-gray-700 dark:text-neutral-300 mb-1">
                    Status Dokumen
                  </label>
                  <select
                    value={formState.status}
                    onChange={(e) =>
                      setFormState((p) => ({
                        ...p,
                        status: e.target.value as DocumentRecord['status'],
                      }))
                    }
                    className="w-full px-3 py-2 rounded-xl bg-gray-50 dark:bg-[#1A1D24] border border-gray-200 dark:border-white/[0.08] text-xs text-gray-900 dark:text-[#F8FAFC] focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                  >
                    <option value="DRAFT">DRAFT</option>
                    <option value="SUBMITTED">SUBMITTED</option>
                    <option value="APPROVED">APPROVED</option>
                    <option value="REJECTED">REJECTED</option>
                    <option value="ARCHIVED">ARCHIVED</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-700 dark:text-neutral-300 mb-1">
                    {meta.quantityLabel}
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder="Contoh: 100"
                    value={formState.quantity}
                    onChange={(e) => setFormState((p) => ({ ...p, quantity: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl bg-gray-50 dark:bg-[#1A1D24] border border-gray-200 dark:border-white/[0.08] text-xs font-mono text-gray-900 dark:text-[#F8FAFC] focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                  />
                </div>

                {meta.showBatchQty && (
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 dark:text-neutral-300 mb-1">
                      Batch Produksi (BOM)
                    </label>
                    <input
                      type="text"
                      placeholder="Contoh: BATCH-AIS-VT-01"
                      value={formState.productionBatch}
                      onChange={(e) =>
                        setFormState((p) => ({ ...p, productionBatch: e.target.value }))
                      }
                      className="w-full px-3 py-2 rounded-xl bg-gray-50 dark:bg-[#1A1D24] border border-gray-200 dark:border-white/[0.08] text-xs text-gray-900 dark:text-[#F8FAFC] focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                    />
                  </div>
                )}

                {!isBom && (
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 dark:text-neutral-300 mb-1">
                      Total Nominal (IDR)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={formState.amount}
                      onChange={(e) => setFormState((p) => ({ ...p, amount: e.target.value }))}
                      className="w-full px-3 py-2 rounded-xl bg-gray-50 dark:bg-[#1A1D24] border border-gray-200 dark:border-white/[0.08] text-xs font-mono text-gray-900 dark:text-[#F8FAFC] focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                    />
                  </div>
                )}

                {meta.showTaxes && (
                  <>
                    <div>
                      <label className="block text-xs font-semibold text-gray-700 dark:text-neutral-300 mb-1">
                        PPN (IDR)
                      </label>
                      <input
                        type="number"
                        min="0"
                        value={formState.taxAmount}
                        onChange={(e) =>
                          setFormState((p) => ({ ...p, taxAmount: e.target.value }))
                        }
                        className="w-full px-3 py-2 rounded-xl bg-gray-50 dark:bg-[#1A1D24] border border-gray-200 dark:border-white/[0.08] text-xs font-mono text-gray-900 dark:text-[#F8FAFC] focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-gray-700 dark:text-neutral-300 mb-1">
                        PPh / Withholding Tax (IDR)
                      </label>
                      <input
                        type="number"
                        min="0"
                        value={formState.withholdingTax}
                        onChange={(e) =>
                          setFormState((p) => ({ ...p, withholdingTax: e.target.value }))
                        }
                        className="w-full px-3 py-2 rounded-xl bg-gray-50 dark:bg-[#1A1D24] border border-gray-200 dark:border-white/[0.08] text-xs font-mono text-gray-900 dark:text-[#F8FAFC] focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-gray-700 dark:text-neutral-300 mb-1">
                        Diskon (IDR)
                      </label>
                      <input
                        type="number"
                        min="0"
                        value={formState.discountAmount}
                        onChange={(e) =>
                          setFormState((p) => ({ ...p, discountAmount: e.target.value }))
                        }
                        className="w-full px-3 py-2 rounded-xl bg-gray-50 dark:bg-[#1A1D24] border border-gray-200 dark:border-white/[0.08] text-xs font-mono text-gray-900 dark:text-[#F8FAFC] focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                      />
                    </div>
                  </>
                )}

                <div className="sm:col-span-2 lg:col-span-3">
                  <label className="block text-xs font-semibold text-gray-700 dark:text-neutral-300 mb-1">
                    Deskripsi / Perihal Dokumen
                  </label>
                  <input
                    type="text"
                    value={formState.description}
                    onChange={(e) =>
                      setFormState((p) => ({ ...p, description: e.target.value }))
                    }
                    className="w-full px-3 py-2 rounded-xl bg-gray-50 dark:bg-[#1A1D24] border border-gray-200 dark:border-white/[0.08] text-xs text-gray-900 dark:text-[#F8FAFC] focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                  />
                </div>
              </div>

              {/* Line Items / SKU Section */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-bold uppercase tracking-wider text-gray-600 dark:text-[#94A3B8]">
                      Rincian Item / Material (SKU)
                    </h4>
                    <p className="text-[11px] text-gray-500 dark:text-[#94A3B8]">
                      Isi daftar barang agar 3-Way Matching & validasi kuantitas antar dokumen berjalan akurat.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {masterItems.length > 0 && (
                      <select
                        value=""
                        onChange={(e) => {
                          if (e.target.value) addMasterItemRow(e.target.value);
                        }}
                        className="px-3 py-1.5 rounded-lg border border-blue-200 dark:border-blue-500/30 bg-blue-50 dark:bg-blue-500/10 text-blue-700 dark:text-blue-300 text-xs font-semibold focus:outline-none cursor-pointer"
                      >
                        <option value="">+ Pilih Master Material...</option>
                        {masterItems.map((m) => (
                          <option key={m.id} value={m.itemCode}>
                            {m.itemCode} — {m.itemName} ({m.uom})
                          </option>
                        ))}
                      </select>
                    )}
                    {itemsState.length > 0 && (
                      <button
                        type="button"
                        onClick={syncTotalsFromItems}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-blue-200 dark:border-blue-500/30 bg-blue-50 dark:bg-blue-500/10 text-blue-700 dark:text-blue-400 text-xs font-semibold hover:bg-blue-100 dark:hover:bg-blue-500/20 transition"
                      >
                        <Calculator className="w-3.5 h-3.5" />
                        <span>{isBom ? 'Hitung Total Qty' : 'Hitung Qty & Nominal'}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => addMultipleItemRows(5)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-gray-200 dark:border-white/[0.08] bg-gray-50 dark:bg-[#1A1D24] text-gray-700 dark:text-neutral-200 text-xs font-semibold hover:bg-gray-100 dark:hover:bg-[#1A1D24]/80 transition"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>+5 Material</span>
                    </button>
                    <button
                      type="button"
                      onClick={addItemRow}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 transition"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Tambah Material</span>
                    </button>
                  </div>
                </div>

                <datalist id="doc-master-item-codes">
                  {masterItems.map((m) => (
                    <option key={m.id} value={m.itemCode}>
                      {m.itemName} ({m.uom})
                    </option>
                  ))}
                </datalist>

                <datalist id="bom-uom-options">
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

                {itemsState.length === 0 ? (
                  <div className="p-6 rounded-xl border border-dashed border-gray-200 dark:border-white/[0.08] text-center text-xs text-gray-500 dark:text-[#94A3B8]">
                    Belum ada baris item material. Klik <strong>+ Tambah Material</strong> atau <strong>+5 Material</strong> untuk mengisi daftar komponen/material (mis. komponen AIS VT).
                  </div>
                ) : (
                  <div className="overflow-x-auto rounded-xl border border-gray-200 dark:border-white/[0.08]">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-gray-50 dark:bg-[#1A1D24] text-gray-500 dark:text-[#94A3B8] border-b border-gray-200 dark:border-white/[0.08]">
                        <tr>
                          <th className="px-3 py-2">Kode Material / SKU</th>
                          <th className="px-3 py-2">Nama Material / Komponen</th>
                          <th className="px-3 py-2 w-20">Satuan</th>
                          {isBom && <th className="px-3 py-2 w-20">Rasio/Unit</th>}
                          <th className="px-3 py-2 w-24">Total Qty</th>
                          {!isBom && <th className="px-3 py-2 w-32">Harga Satuan</th>}
                          {!isBom && <th className="px-3 py-2 text-right">Subtotal</th>}
                          <th className="px-3 py-2 w-10"></th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100 dark:divide-white/[0.08]">
                        {itemsState.map((item, idx) => (
                          <tr key={idx}>
                            <td className="p-2">
                              <input
                                type="text"
                                required
                                list="doc-master-item-codes"
                                value={item.itemCode}
                                onChange={(e) => updateItemRow(idx, 'itemCode', e.target.value)}
                                className="w-full px-2.5 py-1.5 rounded-lg bg-gray-50 dark:bg-[#1A1D24] border border-gray-200 dark:border-white/[0.08] font-mono text-gray-900 dark:text-[#F8FAFC]"
                              />
                            </td>
                            <td className="p-2">
                              <input
                                type="text"
                                required
                                placeholder="Contoh: Kabel NYAF 2.5mm / MCB / Box Panel..."
                                value={item.itemName}
                                onChange={(e) => updateItemRow(idx, 'itemName', e.target.value)}
                                className="w-full px-2.5 py-1.5 rounded-lg bg-gray-50 dark:bg-[#1A1D24] border border-gray-200 dark:border-white/[0.08] text-gray-900 dark:text-[#F8FAFC]"
                              />
                            </td>
                            <td className="p-2">
                              <input
                                type="text"
                                list="bom-uom-options"
                                value={item.unit}
                                onChange={(e) => updateItemRow(idx, 'unit', e.target.value)}
                                className="w-full px-2 py-1.5 rounded-lg bg-gray-50 dark:bg-[#1A1D24] border border-gray-200 dark:border-white/[0.08] text-gray-900 dark:text-[#F8FAFC]"
                              />
                            </td>
                            {slug === 'bom' && (
                              <td className="p-2">
                                <input
                                  type="number"
                                  step="0.01"
                                  min="0"
                                  value={item.bomRatio ?? 1}
                                  onChange={(e) => updateItemRow(idx, 'bomRatio', e.target.value)}
                                  className="w-full px-2 py-1.5 rounded-lg bg-gray-50 dark:bg-[#1A1D24] border border-gray-200 dark:border-white/[0.08] font-mono text-gray-900 dark:text-[#F8FAFC]"
                                />
                              </td>
                            )}
                            <td className="p-2">
                              <input
                                type="number"
                                step="0.01"
                                min="0"
                                value={item.quantity}
                                onChange={(e) => updateItemRow(idx, 'quantity', e.target.value)}
                                className="w-full px-2 py-1.5 rounded-lg bg-gray-50 dark:bg-[#1A1D24] border border-gray-200 dark:border-white/[0.08] font-mono text-gray-900 dark:text-[#F8FAFC]"
                              />
                            </td>
                            {!isBom && (
                              <>
                                <td className="p-2">
                                  <input
                                    type="number"
                                    step="0.01"
                                    min="0"
                                    value={item.unitPrice}
                                    onChange={(e) => updateItemRow(idx, 'unitPrice', e.target.value)}
                                    className="w-full px-2 py-1.5 rounded-lg bg-gray-50 dark:bg-[#1A1D24] border border-gray-200 dark:border-white/[0.08] font-mono text-gray-900 dark:text-[#F8FAFC]"
                                  />
                                </td>
                                <td className="px-3 py-2 text-right font-mono font-semibold text-gray-900 dark:text-[#F8FAFC] whitespace-nowrap">
                                  {formatRupiah(item.quantity * item.unitPrice)}
                                </td>
                              </>
                            )}
                            <td className="p-2 text-center">
                              <button
                                type="button"
                                onClick={() => removeItemRow(idx)}
                                className="p-1 text-gray-400 hover:text-rose-500 transition"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Notes */}
              <div>
                <label className="block text-xs font-semibold text-gray-700 dark:text-neutral-300 mb-1">
                  {isBom ? 'Catatan BOM' : 'Catatan Tambahan'}
                </label>
                <textarea
                  rows={2}
                  value={formState.notes}
                  onChange={(e) => setFormState((p) => ({ ...p, notes: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl bg-gray-50 dark:bg-[#1A1D24] border border-gray-200 dark:border-white/[0.08] text-xs text-gray-900 dark:text-[#F8FAFC] focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                />
              </div>

              {/* Footer Actions */}
              <div className="pt-4 border-t border-gray-100 dark:border-white/[0.08] flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setEditingDoc(null)}
                  className="px-4 py-2 text-xs font-semibold text-gray-600 dark:text-neutral-300 hover:bg-gray-100 dark:hover:bg-[#1A1D24] rounded-xl transition"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSaving}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-xs font-bold text-white transition shadow-xs disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{isSaving ? 'Menyimpan & Validasi...' : 'Simpan & Validasi Ulang'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
