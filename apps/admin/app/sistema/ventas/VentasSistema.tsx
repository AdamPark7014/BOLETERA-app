'use client';

import { Armazon } from '../_panel/Armazon';
import { Ventas } from '../_panel/Ventas';

export function VentasSistema() {
  return (
    <Armazon activa="ventas" clase="p-ventas" requiere="admin.ordenes">
      {(panel) => <Ventas panel={panel} />}
    </Armazon>
  );
}
