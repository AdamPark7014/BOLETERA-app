/**
 * ¿Es débil la GPU del teléfono? Se decide con lo que el navegador deja leer (nombre del procesador gráfico y memoria del equipo).
 * Un «ligero» sale solo cuando la GPU dibuja por software (emulador sin aceleración, WebView sin GPU) o es de las viejas: ahí el
 * dibujo completo deja el equipo sin responder, y una escena quieta y barata es mejor que una bonita que no se mueve.
 *
 * Es un módulo sin dependencias para poder probarlo en Node (`pruebas/gpu.test.mjs`).
 */
export interface PerfilGpu {
  /** `UNMASKED_RENDERER_WEBGL`, si el navegador lo da. */
  renderer: string | null;
  /** `navigator.deviceMemory` (GB, redondeado a potencia de 2), si existe. */
  memoriaGb: number | null;
}

/** Por software: no hay GPU, la hace el procesador. */
const POR_SOFTWARE = /swiftshader|llvmpipe|softpipe|software|basic render|mesa offscreen|\bcpu\b/i;
/** Procesadores gráficos viejos o de gama muy baja (no sostienen una escena de 17 mil butacas). */
const VIEJAS = [
  /mali-?(4\d\d|t[0-7]\d\d)\b/i,
  /adreno \(tm\) ?([23]\d\d)\b/i,
  /powervr (sgx|gx6|ge8)/i,
  /videocore/i,
  /vivante|\bgc\d{3,4}\b/i,
  /tegra [23]\b/i,
];

/** Motivo (para el diagnóstico) o `null` si la GPU no parece débil. */
export function motivoGpuDebil(p: PerfilGpu): string | null {
  const r = (p.renderer ?? '').trim();
  if (r) {
    if (POR_SOFTWARE.test(r)) return `GPU por software (${r})`;
    if (VIEJAS.some((v) => v.test(r))) return `GPU de gama baja (${r})`;
  }
  if (p.memoriaGb != null && p.memoriaGb > 0 && p.memoriaGb <= 2)
    return `poca memoria (${p.memoriaGb} GB)`;
  return null;
}

/** Lee el perfil de un contexto WebGL ya creado. */
export function perfilDe(gl: WebGLRenderingContext | WebGL2RenderingContext): PerfilGpu {
  let renderer: string | null = null;
  try {
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    if (info) renderer = String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL) ?? '') || null;
    renderer ??= String(gl.getParameter(gl.RENDERER) ?? '') || null;
  } catch {
    renderer = null;
  }
  const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  return { renderer, memoriaGb: typeof mem === 'number' ? mem : null };
}
