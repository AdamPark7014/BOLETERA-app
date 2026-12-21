'use client';

import { Suspense } from 'react';
import { AdminFrame } from '../../../events/_ticket/AdminFrame';
import { PlanoPagina } from '../../_v5/PlanoPagina';

export default function VenueMapEditorPage() {
  return (
    <Suspense fallback={null}>
      <AdminFrame>
        <PlanoPagina />
      </AdminFrame>
    </Suspense>
  );
}
