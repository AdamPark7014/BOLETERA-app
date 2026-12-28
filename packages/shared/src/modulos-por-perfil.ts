/**
 * Qué módulos ve cada perfil: la única lista. El servidor la manda en `GET auth/me` (`modules`) y la web, Android y iPhone
 * arman su menú con ella. Las apps llevan una copia para cuando no hay señal; `modulos-por-perfil.spec.ts` (API) revisa que
 * la copia sea idéntica y que el servidor deje entrar a cada rol a la ruta de cada módulo.
 *
 * Esto solo decide qué se ENSEÑA. Quien autoriza cada llamada es el servidor (`@Roles`).
 *
 * El id es `modo.modulo`. Los del comprador («Mis boletos», su cartelera) solo existen en el modo comprador: ningún modo de
 * trabajo los trae.
 */
const ADMINISTRA = ['ADMIN', 'SUPER_ADMIN'] as const;

export const MODULOS_POR_PERFIL = {
  'admin.hoy': [...ADMINISTRA, 'VENUE_MANAGER', 'FINANCE', 'MARKETING', 'AUDITOR'],
  // Adam, 25-12-2026: el gerente de recinto ve eventos, recintos, inventario y reportes, sin órdenes ni compradores.
  'admin.eventos': [...ADMINISTRA, 'VENUE_MANAGER'],
  'admin.calendario': [...ADMINISTRA],
  'admin.recintos': [...ADMINISTRA, 'VENUE_MANAGER'],
  'admin.inventario': [...ADMINISTRA, 'VENUE_MANAGER'],
  // Adam, 25-12-2026: Finanzas ve órdenes, reembolsos, reportes y liquidaciones, igual en web y app.
  'admin.ordenes': [...ADMINISTRA, 'FINANCE'],
  'admin.reembolsos': [...ADMINISTRA, 'FINANCE'],
  'admin.compradores': [...ADMINISTRA],
  'admin.reportes': [...ADMINISTRA, 'VENUE_MANAGER', 'FINANCE', 'MARKETING', 'AUDITOR'],
  'admin.liquidaciones': [...ADMINISTRA, 'FINANCE', 'AUDITOR'],
  'admin.conciliacion': [...ADMINISTRA],
  // Finanzas consulta comisiones, IVA y facturación; no las cambia ni timbra. El promotor factura desde su propio modo.
  'admin.comisiones': [...ADMINISTRA, 'FINANCE'],
  'admin.facturacion': [...ADMINISTRA, 'FINANCE'],
  'admin.salas': [...ADMINISTRA, 'SUPPORT', 'FINANCE', 'VENUE_MANAGER'],
  // El gerente de recinto consulta equipo, artistas y abonos sin cambiarlos. Quien supervisa la taquilla ve las cajas desde su modo.
  'admin.equipo': [...ADMINISTRA, 'VENUE_MANAGER'],
  'admin.pagos': [...ADMINISTRA, 'FINANCE'],
  'admin.cajas': [...ADMINISTRA, 'VENUE_MANAGER'],
  'admin.artistas': [...ADMINISTRA, 'VENUE_MANAGER'],
  'admin.promotores': [...ADMINISTRA],
  'admin.abonos': [...ADMINISTRA, 'VENUE_MANAGER'],
  'admin.marca': [...ADMINISTRA],
  'promotor.eventos': ['PROMOTER'],
  'promotor.salas': ['PROMOTER'],
  'taquilla.vender': [
    ...ADMINISTRA,
    'VENUE_MANAGER',
    'TAQUILLA',
    'TAQUILLA_SUPERVISOR',
    'TAQUILLA_ADMIN',
  ],
  // Buscar y entregar órdenes enseña al comprador: el gerente de recinto vende, pero no entrega (Adam, 25-12-2026).
  'taquilla.entregar': [...ADMINISTRA, 'TAQUILLA', 'TAQUILLA_SUPERVISOR', 'TAQUILLA_ADMIN'],
  'puerta.escanear': [...ADMINISTRA, 'TAQUILLA', 'SCANNER'],
} as const satisfies Record<string, readonly string[]>;

export type ModuloDeTrabajo = keyof typeof MODULOS_POR_PERFIL;

/** Los del modo comprador: cualquier cuenta puede comprar, así que no dependen del rol. */
export const MODULOS_DE_COMPRADOR = ['comprador.cartelera', 'comprador.boletos'] as const;

export type Modulo = ModuloDeTrabajo | (typeof MODULOS_DE_COMPRADOR)[number];

/** Los módulos de este rol, en el orden del menú. Un rol desconocido solo es comprador. */
export function modulosDe(rol: string | null | undefined): Modulo[] {
  const r = rol?.trim().toUpperCase() ?? '';
  const deTrabajo = (Object.keys(MODULOS_POR_PERFIL) as ModuloDeTrabajo[]).filter((id) =>
    (MODULOS_POR_PERFIL[id] as readonly string[]).includes(r)
  );
  return [...deTrabajo, ...MODULOS_DE_COMPRADOR];
}
