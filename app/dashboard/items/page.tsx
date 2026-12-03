import React from 'react';
import { db } from '@/lib/db';
import MasterItemsClient, { MasterItemRecord } from '@/components/items/MasterItemsClient';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export const metadata = {
  title: 'Master Material | Validex',
  description: 'Katalog terpusat material & SKU untuk pengisian otomatis BOM dan PR.',
};

export default async function MasterItemsPage() {
  let initialItems: MasterItemRecord[] = [];
  try {
    if (db.masterItem && typeof db.masterItem.findMany === 'function') {
      const rows = await db.masterItem.findMany({
        orderBy: { itemCode: 'asc' },
      });
      initialItems = rows.map((r) => ({
        id: r.id,
        itemCode: r.itemCode,
        itemName: r.itemName,
        itemType: r.itemType,
        uom: r.uom,
        unitPrice: Number(r.unitPrice) || 0,
        defaultBomRatio: r.defaultBomRatio !== null ? Number(r.defaultBomRatio) : 1,
        vendor: r.vendor,
        description: r.description,
        externalSystem: r.externalSystem,
        isActive: r.isActive,
      }));
    }
  } catch (err) {
    console.error('[MasterItemsPage] Failed to load master items:', err);
  }

  return <MasterItemsClient initialItems={initialItems} />;
}
