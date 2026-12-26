'use client';

import { useParams } from 'next/navigation';
import { Armazon } from '../../_panel/Armazon';
import { Ficha } from '../../_panel/Ficha';

export function FichaSistema() {
  const { id } = useParams<{ id: string }>();
  return (
    <Armazon activa="eventos" clase="p-ficha" requiere="admin.eventos">
      {(panel) => <Ficha key={id} panel={panel} eventId={id} />}
    </Armazon>
  );
}
