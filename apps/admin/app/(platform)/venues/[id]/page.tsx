'use client';

import { Suspense } from 'react';
import { AdminFrame } from '../../events/_ticket/AdminFrame';
import { FichaRecinto } from '../_v5/FichaRecinto';

export default function VenueDetailPage() {
  return (
    <Suspense fallback={null}>
      <AdminFrame>
        <FichaRecinto />
      </AdminFrame>
    </Suspense>
  );
}
