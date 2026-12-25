import { Suspense } from 'react';
import { AdminFrame } from '../events/_ticket/AdminFrame';
import { TaquillaV5 } from './TaquillaV5';

export default function TaquillaPage() {
  return (
    <Suspense fallback={null}>
      <AdminFrame>
        <TaquillaV5 />
      </AdminFrame>
    </Suspense>
  );
}
