/** Dónde y quién dejó entrar un boleto repetido, por su nombre: la clave interna no le dice nada al operador. */
export type PrimerEscaneo = {
  firstScanZoneName?: string | null;
  firstScanByName?: string | null;
};

/** « en «Norte»», o nada si el servidor no conoce la puerta. */
export function enPuerta(e: PrimerEscaneo): string {
  const puerta = e.firstScanZoneName?.trim();
  return puerta ? ` en «${puerta}»` : '';
}

/** «Lo escaneó Luis Mora. », o nada si no se sabe quién. */
export function quienEscaneo(e: PrimerEscaneo): string {
  const nombre = e.firstScanByName?.trim();
  return nombre ? `Lo escaneó ${nombre}. ` : '';
}

/** Para la lista de conflictos: « · en «Norte» · lo escaneó Luis Mora». */
export function detallePrimerPaso(e: PrimerEscaneo): string {
  const nombre = e.firstScanByName?.trim();
  const puerta = enPuerta(e);
  return `${puerta ? ` ·${puerta}` : ''}${nombre ? ` · lo escaneó ${nombre}` : ''}`;
}
