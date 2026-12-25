/** Dónde queda en la pantalla el punto focal (la cara) de la foto principal de la portada. */
import type { Page } from '@playwright/test';

export type FotoPrincipal = {
  src: string;
  /** `--tel-fy` del escenario: la altura del foco dentro de la variante del teléfono (0 a 1). */
  telFy: string;
  /** Enlace al evento que está en la portada. */
  enlace: string | null;
  caja: { left: number; top: number; width: number; height: number };
  natural: { width: number; height: number };
  ajuste: string;
  posicion: string;
  /** Borde inferior del buscador del encabezado. */
  buscadorAbajo: number;
};

export function medirFotoPrincipal(page: Page): Promise<FotoPrincipal | null> {
  return page.evaluate(async () => {
    const escenario = document.querySelector('section[aria-labelledby="escenario-nombre"]');
    const buscador = document.querySelector('[data-site-header] [role="search"]');
    const area = (e: Element) => {
      const r = e.getBoundingClientRect();
      return r.width * r.height;
    };
    const foto = [...(escenario?.querySelectorAll('img') ?? [])].sort(
      (a, b) => area(b) - area(a)
    )[0];
    if (!escenario || !buscador || !foto) return null;
    await foto.decode().catch(() => {});
    if (!foto.naturalWidth) return null;
    const caja = foto.getBoundingClientRect();
    const estilo = getComputedStyle(foto);
    return {
      src: foto.currentSrc,
      telFy: getComputedStyle(escenario).getPropertyValue('--tel-fy').trim(),
      enlace: escenario.querySelector('a[href^="/events/"]')?.getAttribute('href') ?? null,
      caja: { left: caja.left, top: caja.top, width: caja.width, height: caja.height },
      natural: { width: foto.naturalWidth, height: foto.naturalHeight },
      ajuste: estilo.objectFit,
      posicion: estilo.objectPosition,
      buscadorAbajo: buscador.getBoundingClientRect().bottom,
    };
  });
}

/** Coordenadas del foco, contando cómo `object-fit` y `object-position` dibujan la foto dentro de su caja. */
export function puntoEnPantalla(
  m: FotoPrincipal,
  foco: { x: number; y: number }
): { x: number; y: number } {
  const { caja, natural } = m;
  const razones = [caja.width / natural.width, caja.height / natural.height];
  const escala =
    m.ajuste === 'cover'
      ? Math.max(...razones)
      : m.ajuste === 'contain'
        ? Math.min(...razones)
        : null;
  const ancho = escala ? natural.width * escala : caja.width;
  const alto = escala ? natural.height * escala : caja.height;
  const [px = '50%', py = '50%'] = m.posicion.split(' ');
  const corrido = (css: string, sobra: number) =>
    css.endsWith('%') ? (sobra * parseFloat(css)) / 100 : parseFloat(css);
  return {
    x: caja.left + corrido(px, caja.width - ancho) + foco.x * ancho,
    y: caja.top + corrido(py, caja.height - alto) + foco.y * alto,
  };
}
