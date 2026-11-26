import React from 'react';
import DocumentContentClient from '@/components/documents/DocumentContentClient';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export default function BomDocumentsPage() {
  return <DocumentContentClient slug="bom" />;
}
