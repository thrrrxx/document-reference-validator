import { NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/lib/db';
import { requireAuth } from '@/lib/auth';
import { recordAuditLog } from '@/lib/audit';

const updateItemSchema = z.object({
  itemCode: z.string().min(1).optional(),
  itemName: z.string().min(1).optional(),
  itemType: z.enum(['INVENTORY', 'NON_INVENTORY', 'SERVICE', 'GROUP']).optional(),
  uom: z.string().min(1).optional(),
  unitPrice: z.coerce.number().min(0).optional(),
  defaultBomRatio: z.coerce.number().min(0).optional(),
  vendor: z.string().optional(),
  description: z.string().optional(),
  isActive: z.boolean().optional(),
});

/**
 * PUT /api/items/[id]
 * Memperbarui data Master Material.
 */
export async function PUT(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(request, ['FLOW_CREATE']);
  if (auth.error) return auth.error;

  try {
    const { id } = await context.params;
    const body = await request.json();
    const parsed = updateItemSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { success: false, message: 'Format data pembaruan tidak valid', errors: parsed.error.issues },
        { status: 400 }
      );
    }

    const existing = await db.masterItem.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ success: false, message: 'Material tidak ditemukan' }, { status: 404 });
    }

    const d = parsed.data;
    const updated = await db.masterItem.update({
      where: { id },
      data: {
        itemCode: d.itemCode ? d.itemCode.trim().toUpperCase() : existing.itemCode,
        itemName: d.itemName ? d.itemName.trim() : existing.itemName,
        itemType: d.itemType ?? existing.itemType,
        uom: d.uom ? d.uom.trim().toUpperCase() : existing.uom,
        unitPrice: d.unitPrice ?? existing.unitPrice,
        defaultBomRatio: d.defaultBomRatio ?? existing.defaultBomRatio,
        vendor: d.vendor !== undefined ? d.vendor.trim() || null : existing.vendor,
        description: d.description !== undefined ? d.description.trim() || null : existing.description,
        isActive: d.isActive ?? existing.isActive,
      },
    });

    await recordAuditLog({
      documentId: null,
      entityType: 'MASTER_ITEM',
      entityId: updated.id,
      action: 'UPDATE_MASTER_ITEM',
      performedBy: auth.user.displayName,
      actorUserId: auth.user.id,
      ipAddress: auth.user.ipAddress,
      oldValues: {
        itemCode: existing.itemCode,
        itemName: existing.itemName,
        uom: existing.uom,
        unitPrice: Number(existing.unitPrice),
      },
      newValues: {
        itemCode: updated.itemCode,
        itemName: updated.itemName,
        uom: updated.uom,
        unitPrice: Number(updated.unitPrice),
      },
    });

    return NextResponse.json({
      success: true,
      message: `Material ${updated.itemCode} berhasil diperbarui.`,
      data: {
        ...updated,
        unitPrice: Number(updated.unitPrice) || 0,
        defaultBomRatio: updated.defaultBomRatio !== null ? Number(updated.defaultBomRatio) : 1,
      },
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal memperbarui Master Material';
    return NextResponse.json({ success: false, message }, { status: 500 });
  }
}

/**
 * DELETE /api/items/[id]
 * Menghapus Master Material dari katalog.
 */
export async function DELETE(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireAuth(request, ['FLOW_DELETE']);
  if (auth.error) return auth.error;

  try {
    const { id } = await context.params;
    const existing = await db.masterItem.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ success: false, message: 'Material tidak ditemukan' }, { status: 404 });
    }

    await db.masterItem.delete({ where: { id } });

    await recordAuditLog({
      documentId: null,
      entityType: 'MASTER_ITEM',
      entityId: id,
      action: 'DELETE_MASTER_ITEM',
      performedBy: auth.user.displayName,
      actorUserId: auth.user.id,
      ipAddress: auth.user.ipAddress,
      oldValues: {
        itemCode: existing.itemCode,
        itemName: existing.itemName,
        uom: existing.uom,
        unitPrice: Number(existing.unitPrice),
      },
    });

    return NextResponse.json({
      success: true,
      message: `Material ${existing.itemCode} berhasil dihapus.`,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal menghapus Master Material';
    return NextResponse.json({ success: false, message }, { status: 500 });
  }
}
