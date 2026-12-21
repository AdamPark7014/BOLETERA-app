'use client';

import { Suspense } from 'react';
import { AdminFrame } from '../events/_ticket/AdminFrame';
import { ListaRecintos } from './_v5/ListaRecintos';

export default function VenuesPage() {
  return (
    <Suspense fallback={null}>
      <AdminFrame>
        <ListaRecintos />
      </AdminFrame>
    </Suspense>
  );
}
