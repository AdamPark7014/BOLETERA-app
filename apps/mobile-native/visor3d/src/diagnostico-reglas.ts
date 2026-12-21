/*
 * Reglas puras del diagnóstico del visor móvil (sin DOM, para probarlas con `node --test`).
 *
 * Por qué existe: en iPhone el visor llegó a avisar «listo» (el lienzo existe y pasaron tres cuadros) y aun así la persona veía un
 * rectángulo NEGRO. «Listo» no prueba que algo se dibujó. Aquí se decide, con lo que midió `diagnostico.ts`, si la escena de
 * verdad pintó algo; si no lo hace a tiempo, la app cae al plano con un mensaje claro en vez de dejar el negro.
 */

/** Cuántos píxeles con luz trae una imagen RGBA y qué tan brillante es el más brillante (0–255). */
export interface Pixeles {
  pintados: number;
  maximo: number;
  total: number;
}

/** Un píxel «pintado» es opaco y tiene algún canal por encima del umbral: el fondo de la escena es casi negro y no cuenta. */
export function contarPintados(rgba: ArrayLike<number>, umbral = 24): Pixeles {
  let pintados = 0;
  let maximo = 0;
  const total = Math.floor(rgba.length / 4);
  for (let i = 0; i < total; i++) {
    const r = rgba[i * 4];
    const g = rgba[i * 4 + 1];
    const b = rgba[i * 4 + 2];
    const a = rgba[i * 4 + 3];
    const mayor = Math.max(r, g, b);
    if (a >= 128 && mayor > maximo) maximo = mayor;
    if (a >= 128 && mayor >= umbral) pintados++;
  }
  return { pintados, maximo, total };
}

/** Con cuántos píxeles con luz se da por buena una muestra. Unos pocos bastan: un recinto siempre trae escenario y gradas. */
export const MINIMO_PINTADOS = 3;

export const muestraConImagen = (p: Pixeles): boolean => p.pintados >= MINIMO_PINTADOS;

/** Lo medido hasta ahora. `segundos` cuenta solo el tiempo con la página visible (en segundo plano los cuadros se frenan solos). */
export interface Vigilancia {
  /** Segundos visibles desde que apareció el primer lienzo. */
  segundos: number;
  /** Llamadas de dibujo (`drawElements`, `drawArrays`…) hechas sobre un lienzo de la página. */
  dibujos: number;
  /** Muestras con imagen y muestras vacías (ver `muestraConImagen`). */
  imagenes: number;
  vacios: number;
  /** Medida actual del lienzo en px de pantalla. */
  ancho: number;
  alto: number;
  /** `getContext('webgl…')` devolvió `null` o `webglcontextcreationerror`. */
  contextoFallido: boolean;
}

export interface Veredicto {
  codigo:
    | 'contexto-no-creado'
    | 'lienzo-cero'
    | 'sin-dibujo'
    | 'lienzo-vacio'
    | 'sin-primer-cuadro';
  mensaje: string;
}

/**
 * ¿Ya hay que darse por vencido? `null` mientras todo va bien o aún es pronto. Cualquier imagen vista cierra el asunto: lo que pase
 * después (contexto perdido, memoria) ya lo cubren los demás avisos.
 */
export function veredicto(v: Vigilancia): Veredicto | null {
  if (v.imagenes > 0) return null;
  if (v.contextoFallido) {
    return { codigo: 'contexto-no-creado', mensaje: 'El teléfono no pudo crear el lienzo 3D.' };
  }
  if (v.segundos >= 6 && (v.ancho <= 0 || v.alto <= 0)) {
    return { codigo: 'lienzo-cero', mensaje: 'El lienzo del 3D mide 0 px.' };
  }
  if (v.segundos >= 10 && v.dibujos === 0) {
    return { codigo: 'sin-dibujo', mensaje: 'La escena 3D no dibujó ningún cuadro.' };
  }
  if (v.segundos >= 12 && v.vacios >= 2) {
    return { codigo: 'lienzo-vacio', mensaje: 'La escena 3D se dibuja en negro en este teléfono.' };
  }
  if (v.segundos >= 25) {
    return {
      codigo: 'sin-primer-cuadro',
      mensaje: 'La escena 3D no mostró su primer cuadro a tiempo.',
    };
  }
  return null;
}

/** Los cuadros (contados desde 1) en los que se mira el contenido del lienzo: pronto al principio y cada vez más espaciados. */
export function esCuadroDeMuestra(cuadro: number): boolean {
  if (cuadro < 1) return false;
  if (cuadro <= 3) return true;
  // Potencias de dos hasta 1024 y luego cada 1024: el costo de mirar los píxeles queda en una fracción de un cuadro por segundo.
  return cuadro <= 1024 ? (cuadro & (cuadro - 1)) === 0 : cuadro % 1024 === 0;
}

/** Cuántas llamadas de dibujo SANAS (sobre un contexto no perdido) hacen falta para dar por recuperada la escena tras perder el contexto. */
export const DIBUJOS_PARA_RECUPERAR = 30;

/**
 * ¿La escena ya se recuperó de verdad tras perder el contexto? Exige las tres cosas a la vez: que haya un lienzo con un contexto VIVO
 * (no `null` ni perdido), que ese lienzo ya tenga su medida real (no los 300×150 de un `<canvas>` recién nacido) y que haya dibujado
 * de nuevo sobre ese contexto sano. Antes bastaba con «ningún lienzo está perdido» y «hubo más llamadas de dibujo», y las dos se
 * cumplían sin haberse recuperado nada: un lienzo nuevo sin contexto no está «perdido», y el lienzo viejo, ya perdido, seguía recibiendo
 * llamadas de dibujo (que Chrome ignora) hasta que React lo desmontaba. Resultado: nunca se avisaba y la persona veía negro.
 */
export function recuperacionTerminada(v: {
  lienzoSano: boolean;
  lienzoMedido: boolean;
  dibujosSanos: number;
  dibujosSanosAntes: number;
}): boolean {
  return (
    v.lienzoSano && v.lienzoMedido && v.dibujosSanos > v.dibujosSanosAntes + DIBUJOS_PARA_RECUPERAR
  );
}

/**
 * Un lienzo que nace de 300×150 px y no llega a medir su contenedor (WebView lento) y que nunca mostró una imagen es negro para siempre:
 * después de agotar los empujones que se le dan, hay que caer al plano en lugar de dejar la pantalla vacía.
 */
export function lienzoNegroSinMedir(v: {
  sinMedir: boolean;
  intentosAgotados: boolean;
  imagenes: number;
}): boolean {
  return v.sinMedir && v.intentosAgotados && v.imagenes === 0;
}

/** Segundos seguidos (con la página visible) sin contexto en el lienzo de la escena para darla por muerta aunque antes se haya visto una imagen. */
export const SEGUNDOS_SIN_CONTEXTO = 3;

/**
 * El lienzo de la página no tiene contexto WebGL y el sistema ya se negó a dárselo (`getContext` devolvió `null` para ese lienzo). `veredicto` no lo
 * cubre si alguna vez se vio una imagen («cualquier imagen vista cierra el asunto»), y es justo el caso de una escena que se rearma
 * (cambio de nivel o de calidad) cuando el teléfono ya no tiene memoria gráfica: el lienzo viejo se desmonta, el nuevo nace sin contexto
 * y la persona se queda con una pantalla negra para siempre. Con unos segundos seguidos así se avisa y la app cae al plano.
 */
export function lienzoSinContextoDefinitivo(v: {
  sinContexto: boolean;
  /** Este mismo lienzo ya pidió contexto y el sistema se lo negó (`getContext` devolvió `null`). */
  contextoNegado: boolean;
  segundosSeguidos: number;
}): boolean {
  return v.sinContexto && v.contextoNegado && v.segundosSeguidos >= SEGUNDOS_SIN_CONTEXTO;
}
