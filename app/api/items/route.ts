import { NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/lib/db';
import { requireAuth } from '@/lib/auth';
import { recordAuditLog } from '@/lib/audit';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const masterItemSchema = z.object({
  itemCode: z.string().min(1, 'Kode material wajib diisi'),
  itemName: z.string().min(1, 'Nama material wajib diisi'),
  itemType: z.enum(['INVENTORY', 'NON_INVENTORY', 'SERVICE', 'GROUP']).default('INVENTORY'),
  uom: z.string().min(1).default('PCS'),
  unitPrice: z.coerce.number().min(0).default(0),
  defaultBomRatio: z.coerce.number().min(0).optional().default(1),
  vendor: z.string().optional(),
  description: z.string().optional(),
  isActive: z.boolean().optional().default(true),
});

const SAMPLE_MASTER_ITEMS = [
  {
    itemCode: 'MAT-AIS-001',
    itemName: 'Modul Transponder AIS Class-B VT',
    itemType: 'INVENTORY',
    uom: 'UNIT',
    unitPrice: 3500000,
    defaultBomRatio: 1,
    vendor: 'PT. Elektronika Maritim Nusantara',
    description: 'Komponen utama unit AIS VT',
  },
  {
    itemCode: 'MAT-ANT-002',
    itemName: 'Antena GPS & VHF Marine Grade',
    itemType: 'INVENTORY',
    uom: 'SET',
    unitPrice: 850000,
    defaultBomRatio: 1,
    vendor: 'PT. Elektronika Maritim Nusantara',
    description: 'Antena penerima sinyal GPS dan VHF',
  },
  {
    itemCode: 'MAT-KBL-003',
    itemName: 'Kabel Coaxial RG-58 Low Loss',
    itemType: 'INVENTORY',
    uom: 'MTR',
    unitPrice: 25000,
    defaultBomRatio: 15,
    vendor: 'PT. Kabelindo Jaya',
    description: 'Kabel penghubung antena ke unit transponder',
  },
  {
    itemCode: 'MAT-PSU-004',
    itemName: 'Power Supply DC 12V/24V 5A Industrial',
    itemType: 'INVENTORY',
    uom: 'PCS',
    unitPrice: 450000,
    defaultBomRatio: 1,
    vendor: 'PT. Perusahaan Listrik Negara',
    description: 'Adaptor catu daya panel AIS VT',
  },
  {
    itemCode: 'MAT-BOX-005',
    itemName: 'Enclosure Box IP65 Waterproof',
    itemType: 'INVENTORY',
    uom: 'PCS',
    unitPrice: 320000,
    defaultBomRatio: 1,
    vendor: 'CV. Panelindo Teknik',
    description: 'Kotak pelindung modul tahan air',
  },
];

/**
 * GET /api/items
 * Mengambil seluruh data Master Material / Item dari database PostgreSQL.
 */
export async function GET(request: Request) {
  const auth = await requireAuth(request, ['FLOW_READ']);
  if (auth.error) return auth.error;

  try {
    const { searchParams } = new URL(request.url);
    const search = searchParams.get('search')?.trim();
    const activeOnly = searchParams.get('activeOnly') === 'true';

    const items = await db.masterItem.findMany({
      where: {
        ...(activeOnly ? { isActive: true } : {}),
        ...(search
          ? {
              OR: [
                { itemCode: { contains: search, mode: 'insensitive' } },
                { itemName: { contains: search, mode: 'insensitive' } },
                { vendor: { contains: search, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      orderBy: { itemCode: 'asc' },
    });

    return NextResponse.json({
      success: true,
      count: items.length,
      data: items.map((it) => ({
        ...it,
        unitPrice: Number(it.unitPrice) || 0,
        defaultBomRatio: it.defaultBomRatio !== null ? Number(it.defaultBomRatio) : 1,
      })),
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal mengambil daftar Master Material';
    return NextResponse.json({ success: false, message }, { status: 500 });
  }
}

/**
 * POST /api/items
 * Menambahkan Master Material baru (atau mengisi contoh material pengujian jika { seedSample: true }).
 */
export async function POST(request: Request) {
  const auth = await requireAuth(request, ['FLOW_CREATE']);
  if (auth.error) return auth.error;

  try {
    const body = await request.json();

    if (body?.seedSample === true) {
      let seededCount = 0;
      for (const sample of SAMPLE_MASTER_ITEMS) {
        await db.masterItem.upsert({
          where: { itemCode: sample.itemCode },
          update: {
            ...sample,
            externalSystem: 'LOCAL_SEED',
          },
          create: {
            ...sample,
            externalSystem: 'LOCAL_SEED',
            createdBy: auth.user.displayName,
          },
        });
        seededCount++;
      }

      return NextResponse.json({
        success: true,
        message: `${seededCount} contoh Master Material berhasil ditambahkan.`,
      });
    }

    const parsed = masterItemSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, message: 'Format data Master Material tidak valid', errors: parsed.error.issues },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const normalizedCode = d.itemCode.trim().toUpperCase();

    const existing = await db.masterItem.findUnique({
      where: { itemCode: normalizedCode },
    });

    const saved = await db.masterItem.upsert({
      where: { itemCode: normalizedCode },
      update: {
        itemName: d.itemName.trim(),
        itemType: d.itemType,
        uom: d.uom.trim().toUpperCase(),
        unitPrice: d.unitPrice,
        defaultBomRatio: d.defaultBomRatio,
        vendor: d.vendor?.trim() || null,
        description: d.description?.trim() || null,
        isActive: d.isActive,
      },
      create: {
        itemCode: normalizedCode,
        itemName: d.itemName.trim(),
        itemType: d.itemType,
        uom: d.uom.trim().toUpperCase(),
        unitPrice: d.unitPrice,
        defaultBomRatio: d.defaultBomRatio,
        vendor: d.vendor?.trim() || null,
        description: d.description?.trim() || null,
        isActive: d.isActive,
        externalSystem: 'LOCAL',
        createdBy: auth.user.displayName,
      },
    });

    await recordAuditLog({
      documentId: null,
      entityType: 'MASTER_ITEM',
      entityId: saved.id,
      action: existing ? 'UPDATE_MASTER_ITEM' : 'CREATE_MASTER_ITEM',
      performedBy: auth.user.displayName,
      actorUserId: auth.user.id,
      ipAddress: auth.user.ipAddress,
      newValues: {
        itemCode: saved.itemCode,
        itemName: saved.itemName,
        uom: saved.uom,
        unitPrice: Number(saved.unitPrice),
      },
    });

    return NextResponse.json(
      {
        success: true,
        message: `Material ${saved.itemCode} berhasil disimpan ke Master Material.`,
        data: {
          ...saved,
          unitPrice: Number(saved.unitPrice) || 0,
          defaultBomRatio: saved.defaultBomRatio !== null ? Number(saved.defaultBomRatio) : 1,
        },
      },
      { status: 201 }
    );
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Gagal menyimpan Master Material';
    return NextResponse.json({ success: false, message }, { status: 500 });
  }
}
