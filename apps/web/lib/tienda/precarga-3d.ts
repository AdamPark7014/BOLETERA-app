// El código del visor 3D y su letra se bajan cuando alguien se acerca a abrirlo: al pasar o tocar su botón, o cuando su
// sección entra en vista al desplazarse. Nunca al cargar la página ni con «ahorro de datos».

let pedido = false;

export function precargarVisor3d(): void {
  if (pedido || typeof window === 'undefined') return;
  const conexion = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  if (conexion?.saveData) return;
  pedido = true;
  void import('@boletera/venue-3d')
    .then((m) => m.precargarFuenteRotulos())
    .catch(() => {
      pedido = false;
    });
}

/** Para el botón que abre el visor. */
export const AL_ACERCARSE = {
  onPointerEnter: precargarVisor3d,
  onTouchStart: precargarVisor3d,
  onFocus: precargarVisor3d,
};

/** Para la sección del recinto: se vigila desde el primer desplazamiento, no desde que abre la página. */
export function precargarAlVer(nodo: Element | null): () => void {
  if (!nodo || typeof IntersectionObserver === 'undefined') return () => {};
  let vigia: IntersectionObserver | null = null;
  const vigilar = () => {
    vigia = new IntersectionObserver((entradas) => {
      if (!entradas.some((e) => e.isIntersecting)) return;
      vigia?.disconnect();
      precargarVisor3d();
    });
    vigia.observe(nodo);
  };
  const opciones = { once: true, passive: true, capture: true };
  window.addEventListener('scroll', vigilar, opciones);
  return () => {
    window.removeEventListener('scroll', vigilar, opciones);
    vigia?.disconnect();
  };
}
