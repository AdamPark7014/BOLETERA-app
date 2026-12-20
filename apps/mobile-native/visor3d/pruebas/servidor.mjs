// Servidor estático mínimo para probar el bundle en un navegador (sin dependencias).
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';

const TIPOS = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.ttf': 'font/ttf',
};

/** Sirve `raices` (carpeta → prefijo de URL). Devuelve { url, cerrar }. */
export async function servir(raices) {
  const peticiones = [];
  const servidor = createServer(async (req, res) => {
    const ruta = decodeURIComponent((req.url ?? '/').split('?')[0]);
    peticiones.push(ruta);
    for (const [prefijo, carpeta] of Object.entries(raices)) {
      if (!ruta.startsWith(prefijo)) continue;
      const relativa = normalize(ruta.slice(prefijo.length) || '/index.html').replace(
        /^([/\\])+/,
        ''
      );
      const archivo = resolve(join(carpeta, relativa || 'index.html'));
      if (!archivo.startsWith(resolve(carpeta))) break;
      try {
        const datos = await readFile(archivo);
        res.writeHead(200, {
          'content-type': TIPOS[extname(archivo)] ?? 'application/octet-stream',
        });
        res.end(datos);
        return;
      } catch {
        break;
      }
    }
    res.writeHead(404);
    res.end('no');
  });
  await new Promise((ok) => servidor.listen(0, '127.0.0.1', ok));
  const { port } = servidor.address();
  return { url: `http://127.0.0.1:${port}`, peticiones, cerrar: () => servidor.close() };
}
