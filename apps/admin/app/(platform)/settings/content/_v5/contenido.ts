// Lógica pura de «Contenido del sitio» (portada, tarjetas destacadas y fotos por ciudad). Sin React ni `@/`.
// La regla vive en la API (`GET|POST /admin/site-content`, `parseSiteContent` de @boletera/shared): aquí solo se
// lee, se revisa antes de molestar al servidor y se arma el cuerpo que se guarda.
import { rec, texto } from '../../../_listas/leer.ts';

export type Diapositiva = { url: string; label: string; alt: string };
export type Tarjeta = { title: string; subtitle: string; href: string; image: string };
export type Ciudad = { city: string; url: string };

export type Contenido = {
  portada: Diapositiva[];
  tarjetas: Tarjeta[];
  ciudades: Ciudad[];
  titular: string;
  subtitulo: string;
  /** Como lo escribió la persona; la API lo deja en dígitos con lada (52…). */
  whatsapp: string;
};

function cadena(valor: unknown): string {
  return typeof valor === 'string' ? valor : '';
}

export function leerContenido(payload: unknown): Contenido {
  const c = rec(payload);
  const portada = (Array.isArray(c.heroSlides) ? c.heroSlides : []).flatMap((x) => {
    const s = rec(x);
    const url = texto(s.url);
    return url ? [{ url, label: cadena(s.label), alt: cadena(s.alt) }] : [];
  });
  const tarjetas = (Array.isArray(c.curatedCards) ? c.curatedCards : []).flatMap((x) => {
    const t = rec(x);
    const title = texto(t.title);
    return title
      ? [{ title, subtitle: cadena(t.subtitle), href: cadena(t.href), image: cadena(t.image) }]
      : [];
  });
  const ciudades = Object.entries(rec(c.cityImages)).flatMap(([city, url]) => {
    const u = texto(url);
    return u ? [{ city, url: u }] : [];
  });
  return {
    portada,
    tarjetas,
    ciudades,
    titular: cadena(c.heroHeadline),
    subtitulo: cadena(c.heroSubcopy),
    whatsapp: cadena(c.supportWhatsapp),
  };
}

/** Lo que se manda a guardar. Un texto opcional vacío no se manda: así queda sin él. */
export function cuerpoDe(c: Contenido): Record<string, unknown> {
  return {
    heroSlides: c.portada.map((s) => ({ url: s.url.trim(), label: s.label, alt: s.alt })),
    curatedCards: c.tarjetas.map((t) => ({
      title: t.title.trim(),
      subtitle: t.subtitle,
      href: t.href.trim(),
      image: t.image.trim(),
    })),
    cityImages: Object.fromEntries(c.ciudades.map((x) => [x.city, x.url.trim()])),
    ...(c.titular.trim() ? { heroHeadline: c.titular.trim() } : {}),
    ...(c.subtitulo.trim() ? { heroSubcopy: c.subtitulo.trim() } : {}),
    ...(c.whatsapp.trim() ? { supportWhatsapp: c.whatsapp.trim() } : {}),
  };
}

export function huella(c: Contenido): string {
  return JSON.stringify(cuerpoDe(c));
}

/** Mismas reglas que `normalizeWhatsapp` de @boletera/shared: solo dígitos y con lada de país. */
export function whatsappNormalizado(crudo: string): string | null {
  let digitos = crudo.replace(/\D/g, '');
  if (digitos.length === 10) digitos = `52${digitos}`;
  if (digitos.length === 13 && digitos.startsWith('521')) digitos = `52${digitos.slice(3)}`;
  return digitos.length >= 11 && digitos.length <= 15 ? digitos : null;
}

/** Lo que verá el comprador: «+52 222 123 4567». Sin número, un guion. */
export function whatsappEtiqueta(crudo: string): string {
  const limpio = whatsappNormalizado(crudo) ?? crudo.replace(/\D/g, '');
  if (!limpio) return '—';
  if (limpio.length === 12 && limpio.startsWith('52')) {
    return `+52 ${limpio.slice(2, 5)} ${limpio.slice(5, 8)} ${limpio.slice(8)}`;
  }
  return `+${limpio}`;
}

/** Enlace de una imagen o de una tarjeta: una dirección web o una ruta del propio sitio. Nada de `javascript:`. */
export function enlaceValido(valor: string): boolean {
  const v = valor.trim();
  return /^https?:\/\/\S+$/i.test(v) || /^\/(?!\/)\S*$/.test(v);
}

export type Problemas = Record<string, string>;

/** Claves: `titular`, `whatsapp`, `portada.<i>.url`, `tarjeta.<i>.<campo>`, `ciudad.<nombre>`. */
export function problemasDe(c: Contenido): Problemas {
  const p: Problemas = {};
  if (c.whatsapp.trim() && !whatsappNormalizado(c.whatsapp)) {
    p.whatsapp = 'Escribe 10 dígitos o el número con lada de país.';
  }
  if (c.portada.length === 0) p.portada = 'La portada necesita al menos una imagen.';
  c.portada.forEach((s, i) => {
    if (!s.url.trim()) p[`portada.${i}.url`] = 'Pon el enlace de la imagen.';
    else if (!enlaceValido(s.url)) p[`portada.${i}.url`] = 'Debe empezar con https://';
  });
  c.tarjetas.forEach((t, i) => {
    if (!t.title.trim()) p[`tarjeta.${i}.title`] = 'Escribe el título.';
    if (!t.href.trim()) p[`tarjeta.${i}.href`] = 'Pon a dónde lleva.';
    else if (!enlaceValido(t.href))
      p[`tarjeta.${i}.href`] = 'Usa una ruta como /eventos o https://';
    if (!t.image.trim()) p[`tarjeta.${i}.image`] = 'Pon el enlace de la imagen.';
    else if (!enlaceValido(t.image)) p[`tarjeta.${i}.image`] = 'Debe empezar con https://';
  });
  c.ciudades.forEach((x) => {
    if (!x.url.trim()) p[`ciudad.${x.city}`] = 'Pon el enlace de la foto.';
    else if (!enlaceValido(x.url)) p[`ciudad.${x.city}`] = 'Debe empezar con https://';
  });
  return p;
}

/** Primer problema, para la línea junto al botón. */
export function primerProblema(p: Problemas): string | null {
  const primero = Object.values(p)[0];
  if (!primero) return null;
  const n = Object.keys(p).length;
  return n === 1 ? primero : `${primero} Faltan ${n - 1} más por revisar.`;
}

/** Qué cambió, para el aviso al guardar. */
export function resumenDeCambios(antes: Contenido, despues: Contenido): string {
  const partes: string[] = [];
  if (antes.titular !== despues.titular || antes.subtitulo !== despues.subtitulo)
    partes.push('portada');
  if (whatsappNormalizado(antes.whatsapp) !== whatsappNormalizado(despues.whatsapp))
    partes.push('WhatsApp');
  if (JSON.stringify(antes.portada) !== JSON.stringify(despues.portada))
    partes.push('imágenes de la portada');
  if (JSON.stringify(antes.tarjetas) !== JSON.stringify(despues.tarjetas))
    partes.push('tarjetas destacadas');
  if (JSON.stringify(antes.ciudades) !== JSON.stringify(despues.ciudades))
    partes.push('fotos por ciudad');
  return partes.length ? `Se actualizó: ${partes.join(', ')}` : 'Contenido guardado';
}
