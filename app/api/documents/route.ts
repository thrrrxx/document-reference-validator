import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { requireAuth } from '@/lib/auth';
import { DocumentType } from '@prisma/client';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

function mapTypeParamToPrismaTypes(typeParam: string | null): DocumentType[] | null {
  if (!typeParam) return null;
  const normalized = typeParam.trim().toUpperCase();
  switch (normalized) {
    case 'BOM':
      return [DocumentType.BOM];
    case 'PR':
      return [DocumentType.PR];
    case 'PO':
      return [DocumentType.PO];
    case 'GRN':
    case 'GR':
      return [DocumentType.GR];
    case 'PI':
    case 'INVOICE':
      return [DocumentType.PI, DocumentType.INVOICE];
    case 'PP':
      return [DocumentType.PP];
    default:
      return null;
  }
}

/**
 * GET /api/documents?type=BOM|PR|PO|GRN|PI|PP
 * Mengambil daftar dokumen lengkap beserta rincian item (SKU) dan relasi alurnya.
 */
export async function GET(request: Request) {
  const auth = await requireAuth(request, ['FLOW_READ']);
  if (auth.error) return auth.error;

  try {
    const { searchParams } = new URL(request.url);
    const typeParam = searchParams.get('type');
    const prismaTypes = mapTypeParamToPrismaTypes(typeParam);

    if (typeParam && !prismaTypes) {
      return NextResponse.json(
        { success: false, message: `Tipe dokumen "${typeParam}" tidak dikenali.` },
        { status: 400 }
      );
    }

    const docs = await db.document.findMany({
      where: prismaTypes ? { documentType: { in: prismaTypes } } : undefined,
      include: {
        items: { orderBy: { id: 'asc' } },
        references: {
          include: {
            targetDocument: {
              select: {
                id: true,
                documentType: true,
                documentNumber: true,
                referenceNumber: true,
                validationStatus: true,
              },
            },
          },
        },
        referencedBy: {
          include: {
            sourceDocument: {
              select: {
                id: true,
                documentType: true,
                documentNumber: true,
                referenceNumber: true,
                validationStatus: true,
              },
            },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    // Ambil productionBatch lewat raw query agar tetap terbaca meskipun Prisma Client dev server belum direstart
    const batchRows =
      docs.length > 0
        ? await db.$queryRaw<{ id: string; productionBatch: string | null }[]>`
            SELECT "id", "productionBatch" FROM "document"
          `
        : [];
    const batchMap = new Map(batchRows.map((r) => [r.id, r.productionBatch || '']));

    const serialized = docs.map((d) => ({
      id: d.id,
      documentType: d.documentType,
      documentNumber: d.documentNumber,
      referenceNumber: d.referenceNumber,
      documentDate: d.documentDate.toISOString(),
      vendor: d.vendor || '',
      amount: Number(d.amount) || 0,
      currency: d.currency,
      quantity: d.quantity !== null ? Number(d.quantity) : null,
      batchQuantity: d.batchQuantity !== null ? Number(d.batchQuantity) : null,
      productionBatch: batchMap.get(d.id) ?? d.productionBatch ?? '',
      taxAmount: d.taxAmount !== null ? Number(d.taxAmount) : 0,
      taxRate: d.taxRate !== null ? Number(d.taxRate) : 0,
      withholdingTax: d.withholdingTax !== null ? Number(d.withholdingTax) : 0,
      discountAmount: d.discountAmount !== null ? Number(d.discountAmount) : 0,
      description: d.description || '',
      notes: d.notes || '',
      status: d.status,
      validationStatus: d.validationStatus,
      createdBy: d.createdBy || '',
      createdAt: d.createdAt.toISOString(),
      updatedAt: d.updatedAt.toISOString(),
      items: d.items.map((it) => ({
        id: it.id,
        itemCode: it.itemCode,
        itemName: it.itemName,
        unit: it.uom || 'PCS',
        quantity: Number(it.quantity) || 0,
        unitPrice: Number(it.unitPrice) || 0,
        totalPrice: Number(it.totalPrice) || 0,
        bomRatio: it.bomRatio !== null ? Number(it.bomRatio) : 1,
      })),
      upstreamDocs: d.referencedBy.map((r) => ({
        relationId: r.id,
        id: r.sourceDocument.id,
        documentType: r.sourceDocument.documentType,
        documentNumber: r.sourceDocument.documentNumber,
        validationStatus: r.validationStatus,
      })),
      downstreamDocs: d.references.map((r) => ({
        relationId: r.id,
        id: r.targetDocument.id,
        documentType: r.targetDocument.documentType,
        documentNumber: r.targetDocument.documentNumber,
        validationStatus: r.validationStatus,
      })),
    }));

    return NextResponse.json({ success: true, data: serialized });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal mengambil daftar dokumen';
    console.error('[API /api/documents GET error]:', error);
    return NextResponse.json({ success: false, message }, { status: 500 });
  }
}
