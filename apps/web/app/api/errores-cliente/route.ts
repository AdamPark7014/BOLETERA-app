import { NextResponse } from 'next/server';

/**
 * Errores del navegador de la tienda (sobre todo Safari de iPhone, donde no podemos abrir la consola).
 * Solo deja una línea en el registro del servidor (`docker logs bt-web`), sin datos personales: mensaje recortado
 * y limpio, archivo y línea, ruta sin parámetros, tamaño de pantalla y navegador. No guarda nada en la base.
 */
const LIMPIAR: [RegExp, string][] = [
  [/[\w.+-]+@[\w-]+\.[\w.]+/g, '<correo>'],
  [/\d{6,}/g, '<número>'],
  [/[?#].*$/g, ''],
];

function limpio(valor: unknown, max: number): string {
  let s = typeof valor === 'string' ? valor : '';
  for (const [re, por] of LIMPIAR) s = s.replace(re, por);
  return s.replace(/\s+/g, ' ').slice(0, max);
}

export async function POST(req: Request) {
  let cuerpo: Record<string, unknown> = {};
  try {
    const texto = await req.text();
    if (texto.length > 4000) return new NextResponse(null, { status: 413 });
    cuerpo = JSON.parse(texto) as Record<string, unknown>;
  } catch {
    return new NextResponse(null, { status: 400 });
  }
  const linea = {
    tipo: limpio(cuerpo.tipo, 30),
    mensaje: limpio(cuerpo.mensaje, 300),
    archivo: limpio(
      String(cuerpo.archivo ?? '')
        .split('/')
        .pop(),
      80
    ),
    linea: Number(cuerpo.linea) || undefined,
    ruta: limpio(cuerpo.ruta, 120),
    pantalla: limpio(cuerpo.pantalla, 20),
    navegador: limpio(req.headers.get('user-agent'), 160),
  };
  console.warn('[error-navegador]', JSON.stringify(linea));
  return new NextResponse(null, { status: 204 });
}
