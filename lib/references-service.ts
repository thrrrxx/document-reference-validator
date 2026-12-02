import { db } from '@/lib/db';
import { DocumentType, DocumentStatus, ValidationStatus } from '@prisma/client';
import { DocumentFlowCode, DocumentFlowStep, ReferenceItem } from '@/lib/mock-references';
import { validateAndSaveRelationInDb } from '@/lib/validators/p2p-validator';
import { recordAuditLog } from '@/lib/audit';

export const PIPELINE_STEPS: { code: DocumentFlowCode; label: string; docType: DocumentType }[] = [
  { code: 'BOM', label: 'Bill of Materials', docType: DocumentType.BOM },
  { code: 'PR', label: 'Purchase Requisition', docType: DocumentType.PR },
  { code: 'PO', label: 'Purchase Order', docType: DocumentType.PO },
  { code: 'GRN', label: 'Goods Received Note', docType: DocumentType.GR },
  { code: 'PI', label: 'Purchase Invoice', docType: DocumentType.PI },
  { code: 'PP', label: 'Payment Proof', docType: DocumentType.PP },
];

const STEP_ORDER: Record<DocumentType, number> = {
  [DocumentType.BOM]: 0,
  [DocumentType.PR]: 1,
  [DocumentType.PO]: 2,
  [DocumentType.GR]: 3,
  [DocumentType.PURCHASE_RETURN]: 3,
  [DocumentType.PI]: 4,
  [DocumentType.INVOICE]: 4,
  [DocumentType.CREDIT_NOTE]: 4,
  [DocumentType.PP]: 5,
};

function formatRupiah(amount: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(amount);
}

/**
 * Mengambil semua alur dokumen pengadaan dari PostgreSQL
 */
export async function getAllFlowsFromDb(): Promise<ReferenceItem[]> {
  try {
    const documents = await db.document.findMany({
    orderBy: { createdAt: 'desc' },
    include: {
      references: {
        include: { targetDocument: true },
      },
      referencedBy: {
        include: { sourceDocument: true },
      },
      auditLogs: { take: 1, orderBy: { createdAt: 'desc' } },
      validationResults: { orderBy: { createdAt: 'desc' } },
    },
  });

  // Peta dokumen berdasarkan ID untuk menyatukan semua cabang di bawah 1 BOM ke dalam 1 FLOW yang sama
  const docById = new Map<string, (typeof documents)[number]>();
  for (const doc of documents) {
    docById.set(doc.id, doc);
  }

  // Cari Flow ID kanonik (jika sebuah PR/cabang terhubung ke BOM induk, satukan ke Flow ID BOM induknya)
  const resolveCanonicalFlowId = (doc: (typeof documents)[number]): string => {
    const visited = new Set<string>([doc.id]);
    let queue: (typeof documents)[number][] = [doc];
    let rootBom: (typeof documents)[number] | null = doc.documentType === DocumentType.BOM ? doc : null;
    let topAncestor: (typeof documents)[number] = doc;

    while (queue.length > 0) {
      const curr = queue.shift()!;
      if (curr.documentType === DocumentType.BOM && !rootBom) {
        rootBom = curr;
      }
      if (curr.referencedBy.length === 0) {
        if (STEP_ORDER[curr.documentType] <= STEP_ORDER[topAncestor.documentType]) {
          topAncestor = curr;
        }
      }
      for (const rel of curr.referencedBy) {
        const parent = docById.get(rel.sourceDocumentId);
        if (parent && !visited.has(parent.id)) {
          visited.add(parent.id);
          queue.push(parent);
        }
      }
    }

    const anchor = rootBom || topAncestor;
    if (anchor.referenceNumber?.startsWith('FLOW-')) {
      return anchor.referenceNumber;
    }
    return doc.referenceNumber?.startsWith('FLOW-')
      ? doc.referenceNumber
      : `FLOW-DOC-${doc.id.slice(-4)}`;
  };

  // Kelompokkan dokumen berdasarkan Flow ID kanonik (1 BOM = 1 FLOW)
  const flowMap = new Map<string, typeof documents>();

  for (const doc of documents) {
    const flowId = resolveCanonicalFlowId(doc);
    if (!flowMap.has(flowId)) {
      flowMap.set(flowId, []);
    }
    flowMap.get(flowId)!.push(doc);
  }

  const result: ReferenceItem[] = [];

  for (const [flowId, docs] of flowMap.entries()) {
    // Ambil metadata dari dokumen utama (prioritaskan BOM atau PO pertama)
    const primaryDoc =
      docs.find((d) => d.documentType === DocumentType.BOM) ||
      docs.find((d) => d.documentType === DocumentType.PO) ||
      docs[0];
    const totalAmountNum = docs.reduce((max, d) => Math.max(max, Number(d.amount) || 0), 0);
    const vendor = primaryDoc.vendor || 'Vendor Lokal';
    const title = primaryDoc.description || `Pengadaan Material [${flowId}]`;
    const managedBy = primaryDoc.createdBy || 'User Operasional';

    // Susun 6-step pipeline (dukung banyak dokumen di tiap tahap, mis. 2 PR dalam 1 Flow)
    const flowSteps: DocumentFlowStep[] = PIPELINE_STEPS.map((stepMeta, index) => {
      const matchFn = (d: (typeof documents)[number]) => {
        if (stepMeta.code === 'BOM') return d.documentType === DocumentType.BOM;
        if (stepMeta.code === 'PR') return d.documentType === DocumentType.PR;
        if (stepMeta.code === 'PO') return d.documentType === DocumentType.PO;
        if (stepMeta.code === 'GRN') return d.documentType === DocumentType.GR;
        if (stepMeta.code === 'PI') {
          return d.documentType === DocumentType.PI || d.documentType === DocumentType.INVOICE;
        }
        if (stepMeta.code === 'PP') return d.documentType === DocumentType.PP;
        return false;
      };

      const matches = docs.filter(matchFn);

      if (matches.length > 0) {
        const latest = matches[0];
        const allNumbers = matches.map((m) => m.documentNumber);
        return {
          step: index + 1,
          code: stepMeta.code,
          label: stepMeta.label,
          docNumber: latest.documentNumber,
          docNumbers: allNumbers,
          status: 'present',
          date: latest.documentDate.toLocaleDateString('id-ID', {
            day: '2-digit',
            month: 'short',
            year: 'numeric',
          }),
          notes:
            matches.length > 1
              ? `${matches.length} dokumen (${allNumbers.join(', ')})`
              : latest.notes || `Tervalidasi (${latest.validationStatus})`,
        };
      }

      return {
        step: index + 1,
        code: stepMeta.code,
        label: stepMeta.label,
        status: 'missing',
      };
    });

    // Periksa kelengkapan alur & apakah ada cabang dokumen yang belum dilanjutkan hingga PP
    const missingSteps = flowSteps.filter((s) => s.status === 'missing');
    const danglingBranches = docs.filter(
      (d) =>
        d.documentType !== DocumentType.PP &&
        d.documentType !== DocumentType.PURCHASE_RETURN &&
        d.documentType !== DocumentType.CREDIT_NOTE &&
        d.references.length === 0 &&
        docs.some((other) => STEP_ORDER[other.documentType] > STEP_ORDER[d.documentType])
    );

    const isComplete = missingSteps.length === 0 && danglingBranches.length === 0;

    let missingDoc: string | undefined;
    let issueDetails: string | undefined;

    if (missingSteps.length > 0) {
      missingDoc = missingSteps.map((m) => m.code).join(', ');
      issueDetails = `Dokumen ${missingDoc} belum terlampir pada alur pengadaan ini.`;
    } else if (danglingBranches.length > 0) {
      missingDoc = danglingBranches.map((b) => b.documentNumber).join(', ');
      issueDetails = `Cabang ${missingDoc} belum dilengkapi dokumen lanjutannya.`;
    }

    result.push({
      id: flowId,
      title,
      vendor,
      totalAmount: formatRupiah(totalAmountNum),
      rawAmount: totalAmountNum,
      status: isComplete ? 'complete' : 'missing',
      flowSteps,
      missingDoc,
      issueDetails,
      validatedAt: primaryDoc.updatedAt.toLocaleDateString('id-ID', {
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      }),
      managedBy,
    });
  }

    return result;
  } catch (error) {
    console.error('[getAllFlowsFromDb] Database query failed:', error);
    return [];
  }
}

/**
 * Membuat Alur Dokumen Baru di Database PostgreSQL
 */
export async function createFlowInDb(data: {
  title: string;
  vendor: string;
  totalAmount: number;
  managedBy?: string;
  actorUserId?: string;
  ipAddress?: string;
  bomItems?: {
    itemCode: string;
    itemName: string;
    unit?: string;
    quantity: number;
    unitPrice?: number;
    bomRatio?: number;
  }[];
  steps: Partial<
    Record<
      DocumentFlowCode,
      {
        docNumber: string;
        date?: string;
        notes?: string;
      }
    >
  >;
}): Promise<ReferenceItem> {
  // Jika salah satu dokumen (mis. BOM) sudah ada di Flow lain, satukan ke Flow ID tersebut (1 BOM = 1 FLOW)
  let flowId = `FLOW-${Math.floor(1000 + Math.random() * 9000)}`;
  for (const stepMeta of PIPELINE_STEPS) {
    const stepData = data.steps[stepMeta.code];
    if (stepData?.docNumber?.trim()) {
      const existing = await db.document.findUnique({
        where: { documentNumber: stepData.docNumber.trim() },
        select: { referenceNumber: true },
      });
      if (existing?.referenceNumber?.startsWith('FLOW-')) {
        flowId = existing.referenceNumber;
        break;
      }
    }
  }

  const createdDocIds: string[] = [];
  let newlyCreatedCount = 0;
  const actorName = data.managedBy || 'User Dashboard';

  for (const stepMeta of PIPELINE_STEPS) {
    const stepData = data.steps[stepMeta.code];
    if (stepData && stepData.docNumber && stepData.docNumber.trim() !== '') {
      const normalizedDocNumber = stepData.docNumber.trim();
      const docDate = stepData.date ? new Date(stepData.date) : new Date();

      // Periksa apakah nomor dokumen sudah ada (mis. 1 BOM dipakai bersama oleh beberapa PR/alur)
      const existingDoc = await db.document.findUnique({
        where: { documentNumber: normalizedDocNumber },
      });

      if (existingDoc) {
        if (existingDoc.documentType !== stepMeta.docType) {
          throw new Error(
            `Nomor dokumen "${normalizedDocNumber}" sudah terdaftar sebagai ${existingDoc.documentType}, bukan ${stepMeta.code}.`
          );
        }

        createdDocIds.push(existingDoc.id);

        await recordAuditLog({
          documentId: existingDoc.id,
          entityType: 'DOCUMENT',
          entityId: existingDoc.id,
          action: 'REUSE_SHARED_DOCUMENT',
          performedBy: actorName,
          actorUserId: data.actorUserId,
          ipAddress: data.ipAddress,
          details: {
            flowId,
            step: stepMeta.code,
            docNumber: normalizedDocNumber,
            originalFlowId: existingDoc.referenceNumber,
          },
        });
        continue;
      }

      const validBomItems =
        stepMeta.code === 'BOM' && data.bomItems
          ? data.bomItems.filter((it) => it.itemCode.trim() && it.itemName.trim())
          : [];
      const bomQtySum = validBomItems.reduce((sum, it) => sum + (Number(it.quantity) || 0), 0);

      const createdDoc = await db.document.create({
        data: {
          documentType: stepMeta.docType,
          documentNumber: normalizedDocNumber,
          referenceNumber: flowId,
          documentDate: docDate,
          vendor: data.vendor,
          amount: data.totalAmount,
          currency: 'IDR',
          quantity: stepMeta.code === 'BOM' && validBomItems.length > 0 ? bomQtySum : undefined,
          description: data.title,
          notes: stepData.notes || `Tahap ${stepMeta.code} pada alur ${flowId}`,
          status: DocumentStatus.SUBMITTED,
          validationStatus: ValidationStatus.VALID,
          createdBy: actorName,
          items:
            validBomItems.length > 0
              ? {
                  create: validBomItems.map((it) => {
                    const price = Number(it.unitPrice) || 0;
                    const qty = Number(it.quantity) || 0;
                    return {
                      itemCode: it.itemCode.trim(),
                      itemName: it.itemName.trim(),
                      uom: it.unit?.trim() || 'PCS',
                      quantity: qty,
                      unitPrice: price,
                      totalPrice: qty * price,
                      bomRatio: it.bomRatio !== undefined ? Number(it.bomRatio) : 1,
                    };
                  }),
                }
              : undefined,
        },
      });

      newlyCreatedCount++;
      createdDocIds.push(createdDoc.id);

      // Catat ke AuditLog (append-only dengan snapshot newValues)
      await recordAuditLog({
        documentId: createdDoc.id,
        entityType: 'DOCUMENT',
        entityId: createdDoc.id,
        action: 'CREATE_DOCUMENT_STEP',
        performedBy: actorName,
        actorUserId: data.actorUserId,
        ipAddress: data.ipAddress,
        newValues: {
          flowId,
          documentType: createdDoc.documentType,
          documentNumber: createdDoc.documentNumber,
          vendor: createdDoc.vendor,
          amount: Number(createdDoc.amount),
          status: createdDoc.status,
        },
        details: { flowId, step: stepMeta.code, docNumber: normalizedDocNumber },
      });
    }
  }

  if (newlyCreatedCount === 0) {
    throw new Error(
      'Minimal satu dokumen baru (misalnya PR atau PO) wajib diisi ketika menggunakan ulang dokumen BOM/referensi yang sudah ada.'
    );
  }

  // Buat relasi berurutan di documentRelation jika ada >= 2 dokumen dan jalankan validator transisi
  for (let i = 0; i < createdDocIds.length - 1; i++) {
    try {
      await validateAndSaveRelationInDb({
        sourceDocumentId: createdDocIds[i],
        targetDocumentId: createdDocIds[i + 1],
        relationData: { amount: data.totalAmount },
        performedBy: actorName,
        actorUserId: data.actorUserId,
        ipAddress: data.ipAddress,
      });
    } catch {
      // Abaikan jika sudah ada
    }
  }

  const allFlows = await getAllFlowsFromDb();
  const newFlow = allFlows.find((f) => f.id === flowId);
  if (!newFlow) {
    throw new Error('Gagal mengambil alur dokumen yang baru dibuat dari database.');
  }

  return newFlow;
}

/**
 * Melengkapi / Menambahkan dokumen pada alur yang sudah ada
 */
export async function linkDocumentToFlowInDb(data: {
  flowId: string;
  code: DocumentFlowCode;
  docNumber: string;
  sourceDocNumber?: string;
  date?: string;
  notes?: string;
  performedBy?: string;
  actorUserId?: string;
  ipAddress?: string;
}): Promise<ReferenceItem> {
  const stepMeta = PIPELINE_STEPS.find((p) => p.code === data.code);
  if (!stepMeta) {
    throw new Error(`Kode tahap ${data.code} tidak valid`);
  }

  const actorName = data.performedBy || 'User Dashboard';
  const normalizedDocNumber = data.docNumber.trim();

  // Ambil dokumen yang sudah ada pada flow ini (termasuk relasi hulu) untuk mewarisi judul, vendor, & amount
  const existingDocs = await db.document.findMany({
    where: { referenceNumber: data.flowId },
    include: {
      referencedBy: { include: { sourceDocument: true } },
    },
  });

  // Tangkap state lama jika documentNumber sudah pernah ada sebelumnya (untuk diff audit)
  const existingTarget = await db.document.findUnique({
    where: { documentNumber: normalizedDocNumber },
    select: {
      id: true,
      documentType: true,
      documentNumber: true,
      referenceNumber: true,
      vendor: true,
      amount: true,
      notes: true,
      status: true,
    },
  });

  const parent = existingDocs[0];
  const vendor = parent?.vendor || 'Vendor';
  const amount = parent ? Number(parent.amount) : 0;
  const description = parent?.description || `Alur ${data.flowId}`;

  const docDate = data.date ? new Date(data.date) : new Date();

  if (existingTarget && existingTarget.documentType !== stepMeta.docType) {
    throw new Error(
      `Nomor dokumen "${normalizedDocNumber}" sudah terdaftar sebagai ${existingTarget.documentType}, bukan ${data.code}.`
    );
  }

  const isSharedFromOtherFlow =
    Boolean(existingTarget?.referenceNumber) && existingTarget?.referenceNumber !== data.flowId;

  // Jika dokumen sudah ada di alur lain (mis. BOM yang dipakai bersama), gunakan ulang tanpa mencuri referenceNumber-nya
  const newDoc = isSharedFromOtherFlow
    ? (await db.document.findUniqueOrThrow({ where: { documentNumber: normalizedDocNumber } }))
    : await db.document.upsert({
        where: { documentNumber: normalizedDocNumber },
        update: {
          referenceNumber: data.flowId,
          documentType: stepMeta.docType,
          vendor,
          amount,
          notes: data.notes || `Dilengkapi melalui alur ${data.flowId}`,
          updatedAt: new Date(),
        },
        create: {
          documentType: stepMeta.docType,
          documentNumber: normalizedDocNumber,
          referenceNumber: data.flowId,
          documentDate: docDate,
          vendor,
          amount,
          currency: 'IDR',
          description,
          notes: data.notes || `Dilengkapi melalui alur ${data.flowId}`,
          status: DocumentStatus.APPROVED,
          validationStatus: ValidationStatus.VALID,
          createdBy: actorName,
        },
      });

  // Hubungkan relasi sesuai urutan tahap PIPELINE_STEPS (BOM -> PR -> PO -> GR -> PI -> PP)
  const currentRank = STEP_ORDER[newDoc.documentType];
  const combinedDocs = new Map(existingDocs.map((d) => [d.id, d as typeof newDoc]));
  for (const d of existingDocs) {
    for (const rel of d.referencedBy) {
      if (!combinedDocs.has(rel.sourceDocument.id)) {
        combinedDocs.set(rel.sourceDocument.id, rel.sourceDocument);
      }
    }
  }
  const otherDocs = Array.from(combinedDocs.values())
    .filter((d) => d.id !== newDoc.id)
    .sort((a, b) => STEP_ORDER[a.documentType] - STEP_ORDER[b.documentType]);

  const precedingDocs = otherDocs.filter((d) => STEP_ORDER[d.documentType] < currentRank);
  const succeedingDocs = otherDocs.filter((d) => STEP_ORDER[d.documentType] > currentRank);

  // Jika user memilih Dokumen Induk (sourceDocNumber) secara spesifik di modal, gunakan dokumen tersebut sebagai source
  const explicitSource = data.sourceDocNumber?.trim()
    ? otherDocs.find((d) => d.documentNumber === data.sourceDocNumber?.trim()) ||
      (await db.document.findUnique({ where: { documentNumber: data.sourceDocNumber.trim() } }))
    : undefined;

  const prevDoc = explicitSource || precedingDocs[precedingDocs.length - 1];
  const nextDoc = explicitSource ? undefined : succeedingDocs[0];

  if (prevDoc) {
    try {
      await validateAndSaveRelationInDb({
        sourceDocumentId: prevDoc.id,
        targetDocumentId: newDoc.id,
        relationData: { amount },
        performedBy: actorName,
        actorUserId: data.actorUserId,
        ipAddress: data.ipAddress,
      });
    } catch {
      // Abaikan jika relasi sudah ada
    }
  }

  if (nextDoc) {
    try {
      await validateAndSaveRelationInDb({
        sourceDocumentId: newDoc.id,
        targetDocumentId: nextDoc.id,
        relationData: { amount },
        performedBy: actorName,
        actorUserId: data.actorUserId,
        ipAddress: data.ipAddress,
      });
    } catch {
      // Abaikan jika relasi sudah ada
    }
  }

  // Catat AuditLog secara append-only dengan before/after diff
  await recordAuditLog({
    documentId: newDoc.id,
    entityType: 'DOCUMENT',
    entityId: newDoc.id,
    action: existingTarget ? 'UPDATE_LINK_DOCUMENT_STEP' : 'LINK_DOCUMENT_STEP',
    performedBy: actorName,
    actorUserId: data.actorUserId,
    ipAddress: data.ipAddress,
    oldValues: existingTarget
      ? {
          ...existingTarget,
          amount: Number(existingTarget.amount),
        }
      : null,
    newValues: {
      id: newDoc.id,
      documentType: newDoc.documentType,
      documentNumber: newDoc.documentNumber,
      referenceNumber: newDoc.referenceNumber,
      vendor: newDoc.vendor,
      amount: Number(newDoc.amount),
      notes: newDoc.notes,
      status: newDoc.status,
    },
    details: { flowId: data.flowId, step: data.code, docNumber: normalizedDocNumber },
  });

  const allFlows = await getAllFlowsFromDb();
  const updatedFlow = allFlows.find((f) => f.id === data.flowId);
  if (!updatedFlow) {
    throw new Error('Alur dokumen tidak ditemukan.');
  }

  return updatedFlow;
}

/**
 * Menghapus seluruh dokumen pada satu alur dari PostgreSQL
 */
export async function deleteFlowFromDb(
  flowId: string,
  actor?: { performedBy?: string; actorUserId?: string; ipAddress?: string }
) {
  const selectFields = {
    id: true,
    documentNumber: true,
    documentType: true,
    referenceNumber: true,
    vendor: true,
    amount: true,
    status: true,
  };

  // 1. Cari dokumen berdasarkan referenceNumber (Flow ID standar seperti FLOW-8921)
  let docs = await db.document.findMany({
    where: { referenceNumber: flowId },
    select: selectFields,
  });

  // 2. Fallback: jika tidak ditemukan via referenceNumber, periksa apakah flowId merupakan format fallback (FLOW-DOC-<suffix>) atau ID dokumen langsung
  if (docs.length === 0) {
    if (flowId.startsWith('FLOW-DOC-')) {
      const suffix = flowId.replace('FLOW-DOC-', '');
      docs = await db.document.findMany({
        where: {
          OR: [
            { id: { endsWith: suffix } },
            { id: flowId },
            { documentNumber: suffix },
          ],
        },
        select: selectFields,
      });
    } else {
      docs = await db.document.findMany({
        where: {
          OR: [
            { id: flowId },
            { documentNumber: flowId },
          ],
        },
        select: selectFields,
      });
    }
  }

  if (docs.length === 0) {
    throw new Error(`Alur atau dokumen "${flowId}" tidak ditemukan di database.`);
  }

  // Pisahkan dokumen yang dipakai bersama oleh alur lain (mis. BOM dipakai beberapa PR) agar tidak ikut terhapus
  const sharedToReassign: { id: string; nextFlowId: string }[] = [];
  const docIdsToDelete: string[] = [];

  for (const doc of docs) {
    const otherDownstream = await db.documentRelation.findFirst({
      where: {
        sourceDocumentId: doc.id,
        targetDocument: {
          referenceNumber: { not: flowId },
        },
      },
      include: {
        targetDocument: { select: { referenceNumber: true } },
      },
    });

    if (otherDownstream?.targetDocument.referenceNumber) {
      sharedToReassign.push({
        id: doc.id,
        nextFlowId: otherDownstream.targetDocument.referenceNumber,
      });
    } else {
      docIdsToDelete.push(doc.id);
    }
  }

  for (const shared of sharedToReassign) {
    await db.document.update({
      where: { id: shared.id },
      data: { referenceNumber: shared.nextFlowId },
    });
  }

  const docIds = docIdsToDelete;

  // Catat AuditLog penghapusan sebelum dokumen dihapus (append-only, auditLog lama dipertahankan via SetNull)
  await recordAuditLog({
    documentId: null,
    entityType: 'FLOW',
    entityId: flowId,
    action: 'DELETE_FLOW',
    performedBy: actor?.performedBy || 'User Dashboard',
    actorUserId: actor?.actorUserId,
    ipAddress: actor?.ipAddress,
    oldValues: docs
      .filter((d) => docIds.includes(d.id))
      .map((d) => ({
        ...d,
        amount: Number(d.amount),
      })),
    details: {
      flowId,
      deletedCount: docIds.length,
      preservedSharedCount: sharedToReassign.length,
    },
  });

  if (docIds.length === 0) {
    return { success: true, count: 0 };
  }

  // Hapus relations, items, validation results, dan syncHistory terkait (auditLog tetap utuh!)
  await db.documentRelation.deleteMany({
    where: {
      OR: [{ sourceDocumentId: { in: docIds } }, { targetDocumentId: { in: docIds } }],
    },
  });
  await db.documentItem.deleteMany({
    where: { documentId: { in: docIds } },
  });
  await db.validationResult.deleteMany({
    where: { documentId: { in: docIds } },
  });
  await db.syncHistory.deleteMany({
    where: { documentId: { in: docIds } },
  });

  const deleteResult = await db.document.deleteMany({
    where: { id: { in: docIds } },
  });

  return { success: true, count: deleteResult.count };
}

/**
 * Memperbarui metadata alur dokumen (judul, vendor, nominal, PIC, catatan, & nomor dokumen) di PostgreSQL
 */
export async function updateFlowInDb(data: {
  flowId: string;
  title: string;
  vendor: string;
  totalAmount: number;
  managedBy?: string;
  notes?: string;
  stepDocNumbers?: Partial<Record<DocumentFlowCode, string>>;
  performedBy?: string;
  actorUserId?: string;
  ipAddress?: string;
}): Promise<ReferenceItem> {
  // 1. Kumpulkan seluruh dokumen milik flowId ini (baik via referenceNumber maupun struktur kanonik)
  let docs = await db.document.findMany({
    where: { referenceNumber: data.flowId },
  });

  if (docs.length === 0 && data.flowId.startsWith('FLOW-DOC-')) {
    const suffix = data.flowId.replace('FLOW-DOC-', '');
    docs = await db.document.findMany({
      where: {
        OR: [{ id: { endsWith: suffix } }, { documentNumber: suffix }],
      },
    });
  }

  if (docs.length === 0) {
    throw new Error(`Alur dokumen "${data.flowId}" tidak ditemukan di database.`);
  }

  const actorName = data.performedBy || 'User Dashboard';
  const oldSnapshot = docs.map((d) => ({
    id: d.id,
    documentType: d.documentType,
    documentNumber: d.documentNumber,
    description: d.description,
    vendor: d.vendor,
    amount: Number(d.amount),
    createdBy: d.createdBy,
    notes: d.notes,
  }));

  await db.$transaction(async (tx) => {
    for (const doc of docs) {
      // Cari apakah ada pembaruan nomor dokumen untuk tahap dokumen ini
      const matchedStep = PIPELINE_STEPS.find((s) =>
        s.code === 'PI'
          ? doc.documentType === DocumentType.PI || doc.documentType === DocumentType.INVOICE
          : s.docType === doc.documentType
      );
      const sameTypeCount = docs.filter((d) => d.documentType === doc.documentType).length;
      const nextDocNumber =
        sameTypeCount === 1 && matchedStep && data.stepDocNumbers?.[matchedStep.code]?.trim()
          ? data.stepDocNumbers[matchedStep.code]!.trim()
          : doc.documentNumber;

      await tx.document.update({
        where: { id: doc.id },
        data: {
          description: data.title.trim(),
          vendor: data.vendor.trim(),
          amount: data.totalAmount,
          baseCurrencyAmount: doc.currency === 'IDR' ? data.totalAmount : doc.baseCurrencyAmount,
          createdBy: data.managedBy?.trim() || doc.createdBy,
          notes: data.notes !== undefined && data.notes.trim() !== '' ? data.notes.trim() : doc.notes,
          documentNumber: nextDocNumber,
          updatedAt: new Date(),
        },
      });
    }
  });

  await recordAuditLog({
    documentId: docs[0].id,
    entityType: 'FLOW',
    entityId: data.flowId,
    action: 'UPDATE_FLOW',
    performedBy: actorName,
    actorUserId: data.actorUserId,
    ipAddress: data.ipAddress,
    oldValues: oldSnapshot,
    newValues: {
      flowId: data.flowId,
      title: data.title.trim(),
      vendor: data.vendor.trim(),
      totalAmount: data.totalAmount,
      managedBy: data.managedBy?.trim(),
      notes: data.notes?.trim(),
      stepDocNumbers: data.stepDocNumbers,
    },
    details: { flowId: data.flowId, updatedCount: docs.length },
  });

  const allFlows = await getAllFlowsFromDb();
  const updatedFlow = allFlows.find((f) => f.id === data.flowId);
  if (!updatedFlow) {
    throw new Error('Alur dokumen yang diperbarui tidak ditemukan.');
  }

  return updatedFlow;
}

