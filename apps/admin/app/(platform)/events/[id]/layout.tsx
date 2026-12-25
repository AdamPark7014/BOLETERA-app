import type { ReactNode } from 'react';
import { SobrantesCupo } from './SobrantesCupo';

export default function EventoLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <SobrantesCupo />
      {children}
    </>
  );
}
