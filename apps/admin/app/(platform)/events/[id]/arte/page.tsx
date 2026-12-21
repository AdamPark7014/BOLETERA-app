'use client';

import { Suspense } from 'react';
import { useParams } from 'next/navigation';
import { AdminFrame } from '../../_ticket/AdminFrame';
import { ArteEditor } from '../../_v5/arte/ArteEditor';

export default function ArteDelEventoPage() {
  const { id } = useParams<{ id: string }>();
  return (
    <Suspense fallback={null}>
      <AdminFrame>
        <ArteEditor eventId={id} />
      </AdminFrame>
    </Suspense>
  );
}
