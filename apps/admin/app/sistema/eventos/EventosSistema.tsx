'use client';

import { Armazon } from '../_panel/Armazon';
import { Eventos } from '../_panel/Eventos';

export function EventosSistema() {
  return (
    <Armazon activa="eventos" clase="p-eventos" requiere="admin.eventos">
      {(panel) => <Eventos panel={panel} />}
    </Armazon>
  );
}
