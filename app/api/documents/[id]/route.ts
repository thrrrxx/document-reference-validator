import { NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/lib/db';
import { requireAuth, Permission } from '@/lib/auth';
import { DocumentStatus, DocumentType } from '@prisma/client';
import { validateAndSaveRelationInDb } from '@/lib/validators/p2p-validator';
import { recordAuditLog } from '@/lib/audit';

const itemSchema = z.object({
  itemCode: z.string().min(1, 'Kode item wajib diisi'),
  itemName: z.string().min(1, 'Nama item wajib diisi'),
  unit: z.string().optional(),
  quantity: z.number().min(0),
  unitPrice: z.number().min(0),
  bomRatio: z.number().min(0).nullable().optional(),
  notes: z.string().optional(),
});

const updateDocumentSchema = z.object({
  documentDate: z.string().optional(),
  vendor: z.string().optional(),
  amount: z.number().min(0).optional(),
  quantity: z.number().min(0).nullable().optional(),
  batchQuantity: z.number().min(0).nullable().optional(),
  productionBatch: z.string().nullable().optional(),
  taxAmount: z.number().min(0).optional(),
  taxRate: z.number().min(0).optional(),
  withholdingTax: z.number().min(0).optional(),
  discountAmount: z.number().min(0).optional(),
  description: z.string().optional(),
  notes: z.string().optional(),
  status: z.enum(['DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'ARCHIVED']).optional(),
  items: z.array(itemSchema).optional(),
});

function getStepPermission(docType: DocumentType): Permission {
  switch (docType) {
    case DocumentType.BOM:
      return 'STEP_BOM';
    case DocumentType.PR:
      return 'STEP_PR';
    case DocumentType.PO:
      return 'STEP_PO';
    case DocumentType.GR:
    case DocumentType.PURCHASE_RETURN:
      return 'STEP_GRN';
    case DocumentType.PI:
    case DocumentType.INVOICE:
    case DocumentType.CREDIT_NOTE:
      return 'STEP_PI';
    case DocumentType.PP:
      return 'STEP_PP';
  }
}

/**
 * PATCH /api/documents/[id]
 * Memperbarui isi dokumen (kuantitas, nominal, pajak, item SKU, status) dan otomatis memvalidasi ulang relasi P2P.
 */
export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const existing = await db.document.findUnique({
      where: { id },
      include: {
        items: true,
        references: true,
        referencedBy: true,
      },
    });

    if (!existing) {
      return NextResponse.json(
        { success: false, message: 'Dokumen tidak ditemukan.' },
        { status: 404 }
      );
    }

    const auth = await requireAuth(request, ['FLOW_LINK', getStepPermission(existing.documentType)]);
    if (auth.error) return auth.error;

    if (existing.status === DocumentStatus.VOID) {
      return NextResponse.json(
        { success: false, message: 'Dokumen berstatus VOID tidak dapat diubah isinya.' },
        { status: 400 }
      );
    }

    const body = await request.json();
    const parsed = updateDocumentSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { success: false, message: 'Format input tidak valid', errors: parsed.error.issues },
        { status: 400 }
      );
    }

    const data = parsed.data;

    // Jika daftar item disertakan, hitung ulang total kuantitas dan subtotal item secara otomatis bila user tidak mengisi manual
    let computedAmount = data.amount;
    let computedQuantity = data.quantity;

    if (data.items && data.items.length > 0) {
      const itemsSubtotal = data.items.reduce((sum, it) => sum + it.quantity * it.unitPrice, 0);
      const itemsQty = data.items.reduce((sum, it) => sum + it.quantity, 0);
      if ((computedAmount === undefined || computedAmount === 0) && itemsSubtotal > 0) {
        computedAmount = itemsSubtotal + (data.taxAmount ?? Number(existing.taxAmount ?? 0)) - (data.discountAmount ?? Number(existing.discountAmount ?? 0));
      }
      if (computedQuantity === undefined || computedQuantity === null) {
        computedQuantity = itemsQty;
      }
    }

    const updated = await db.$transaction(async (tx) => {
      if (data.items !== undefined) {
        await tx.documentItem.deleteMany({ where: { documentId: id } });
        if (data.items.length > 0) {
          await tx.documentItem.createMany({
            data: data.items.map((it) => ({
              documentId: id,
              itemCode: it.itemCode.trim(),
              itemName: it.itemName.trim(),
              uom: it.unit?.trim() || 'PCS',
              quantity: it.quantity,
              unitPrice: it.unitPrice,
              totalPrice: it.quantity * it.unitPrice,
              bomRatio: it.bomRatio !== undefined && it.bomRatio !== null ? it.bomRatio : null,
            })),
          });
        }
      }

      if (data.productionBatch !== undefined) {
        const batchVal = data.productionBatch?.trim() || null;
        await tx.$executeRaw`UPDATE "document" SET "productionBatch" = ${batchVal} WHERE "id" = ${id}`;
      }

      return tx.document.update({
        where: { id },
        data: {
          documentDate: data.documentDate ? new Date(data.documentDate) : undefined,
          vendor: data.vendor !== undefined ? data.vendor.trim() : undefined,
          amount: computedAmount !== undefined ? computedAmount : undefined,
          quantity: computedQuantity !== undefined ? computedQuantity : undefined,
          batchQuantity: data.batchQuantity !== undefined ? data.batchQuantity : undefined,
          taxAmount: data.taxAmount !== undefined ? data.taxAmount : undefined,
          taxRate: data.taxRate !== undefined ? data.taxRate : undefined,
          withholdingTax: data.withholdingTax !== undefined ? data.withholdingTax : undefined,
          discountAmount: data.discountAmount !== undefined ? data.discountAmount : undefined,
          description: data.description !== undefined ? data.description.trim() : undefined,
          notes: data.notes !== undefined ? data.notes.trim() : undefined,
          status: data.status ? (data.status as DocumentStatus) : undefined,
        },
        include: { items: true },
      });
    });

    // Re-validasi seluruh relasi upstream & downstream yang terhubung dengan dokumen ini
    for (const rel of existing.referencedBy) {
      try {
        await validateAndSaveRelationInDb({
          sourceDocumentId: rel.sourceDocumentId,
          targetDocumentId: id,
          relationData: { amount: Number(updated.amount) },
          performedBy: auth.user.displayName,
          actorUserId: auth.user.id,
          ipAddress: auth.user.ipAddress,
        });
      } catch {
        // Lanjutkan relasi lainnya
      }
    }

    for (const rel of existing.references) {
      try {
        await validateAndSaveRelationInDb({
          sourceDocumentId: id,
          targetDocumentId: rel.targetDocumentId,
          relationData: { amount: Number(updated.amount) },
          performedBy: auth.user.displayName,
          actorUserId: auth.user.id,
          ipAddress: auth.user.ipAddress,
        });
      } catch {
        // Lanjutkan relasi lainnya
      }
    }

    await recordAuditLog({
      documentId: id,
      entityType: 'DOCUMENT',
      entityId: id,
      action: 'UPDATE_DOCUMENT_CONTENTS',
      performedBy: auth.user.displayName,
      actorUserId: auth.user.id,
      ipAddress: auth.user.ipAddress,
      oldValues: {
        amount: Number(existing.amount),
        quantity: existing.quantity !== null ? Number(existing.quantity) : null,
        vendor: existing.vendor,
        status: existing.status,
        itemCount: existing.items.length,
      },
      newValues: {
        amount: Number(updated.amount),
        quantity: updated.quantity !== null ? Number(updated.quantity) : null,
        vendor: updated.vendor,
        status: updated.status,
        itemCount: updated.items.length,
      },
      details: {
        documentType: updated.documentType,
        documentNumber: updated.documentNumber,
      },
    });

    return NextResponse.json({
      success: true,
      message: `Isi dokumen ${updated.documentNumber} berhasil diperbarui dan divalidasi ulang.`,
      data: {
        ...updated,
        amount: Number(updated.amount),
        quantity: updated.quantity !== null ? Number(updated.quantity) : null,
      },
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal memperbarui isi dokumen';
    console.error('[API /api/documents/[id] PATCH error]:', error);
    return NextResponse.json({ success: false, message }, { status: 500 });
  }
}
