import { Suspense } from 'react';
import { AdminFrame } from '../events/_ticket/AdminFrame';
import { TableroV5 } from './_v5/TableroV5';

export default function DashboardPage() {
  return (
    <Suspense fallback={null}>
      <AdminFrame>
        <TableroV5 />
      </AdminFrame>
    </Suspense>
  );
}
