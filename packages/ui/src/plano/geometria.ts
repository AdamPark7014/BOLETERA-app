import type { GeometriaPlano } from './tipos';

/** Lo mínimo de `normalizeSeatMap` + `projectTo2D` (venue-engine); ui no depende de ese paquete. */
type Mapa = { sections: Array<{ id: string; name: string; slug?: string }> };
type Proyectado = {
  seats: Array<{
    id: string;
    sectionId: string;
    x: number;
    y: number;
    label?: string;
    row?: string;
  }>;
};

export function geometriaDesde(mapa: Mapa, proyectado: Proyectado): GeometriaPlano {
  const butacas = proyectado.seats.map((s) => {
    const fila = String(s.row ?? '');
    const etiqueta = String(s.label ?? '');
    // «A-1» en la fila A es el asiento 1.
    const numero =
      fila && etiqueta.startsWith(fila)
        ? etiqueta.slice(fila.length).replace(/^[-\s]+/, '') || etiqueta
        : etiqueta;
    return { id: s.id, seccionId: s.sectionId, fila, numero, x: s.x, y: s.y };
  });
  let escenario: GeometriaPlano['escenario'] = null;
  if (butacas.length) {
    const xs = butacas.map((b) => b.x);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...butacas.map((b) => b.y));
    const alto = Math.max(24, (maxX - minX) * 0.05);
    const ancho = Math.max(120, (maxX - minX) * 0.45);
    // Pegado a la primera fila (como en la venta), no donde lo dejó el plano de origen.
    escenario = { x: (minX + maxX - ancho) / 2, y: minY - alto - 46, width: ancho, depth: alto };
  }
  return {
    secciones: mapa.sections.map((s) => ({ id: s.id, nombre: s.name, zona: s.slug })),
    butacas,
    escenario,
  };
}
