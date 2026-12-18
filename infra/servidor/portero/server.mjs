// Portero del entorno de prueba de Black Ticket (blackticketapp.com).
//
// Traefik le pregunta por cada petición (forwardAuth) si el visitante ya entró.
// Si no, lo manda a /_acceso, una pantalla con usuario y contraseña. Al entrar
// deja una cookie firmada para todo *.blackticketapp.com, así que los fetch del
// sitio al API (mismo origen, /api/v1) pasan sin tocar la cabecera
// Authorization, que la app usa para su propio JWT.
//
// Sin dependencias: solo node:http y node:crypto.
//
// Variables:
//   PORTERO_USUARIOS   archivo con líneas `usuario:sal:hash` (scrypt, hex). Ver crear-usuario.mjs.
//   PORTERO_SECRETO    32+ caracteres; firma la cookie.
//   PORTERO_DOMINIO    dominio de la cookie, p. ej. .blackticketapp.com
//   PORTERO_DIAS       vigencia de la sesión (7 por omisión).

import http from 'node:http';
import { createHmac, scryptSync, timingSafeEqual } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';

const SECRETO = process.env.PORTERO_SECRETO || '';
const DOMINIO = process.env.PORTERO_DOMINIO || '';
const DIAS = Number(process.env.PORTERO_DIAS || 7);
const ARCHIVO = process.env.PORTERO_USUARIOS || '/config/usuarios.txt';
const COOKIE = 'bt_prueba';

if (SECRETO.length < 32) {
  console.error('PORTERO_SECRETO falta o mide menos de 32 caracteres');
  process.exit(1);
}

let usuarios = new Map();
let mtime = 0;
function cargarUsuarios() {
  try {
    const m = statSync(ARCHIVO).mtimeMs;
    if (m === mtime) return;
    const mapa = new Map();
    for (const linea of readFileSync(ARCHIVO, 'utf8').split(/\r?\n/)) {
      const t = linea.trim();
      if (!t || t.startsWith('#')) continue;
      const [u, sal, hash] = t.split(':');
      if (u && sal && hash) mapa.set(u.toLowerCase(), { sal, hash });
    }
    usuarios = mapa;
    mtime = m;
    console.log(`usuarios cargados: ${mapa.size}`);
  } catch (e) {
    console.error('no se pudo leer el archivo de usuarios', e.message);
  }
}
cargarUsuarios();

function firmar(valor) {
  return createHmac('sha256', SECRETO).update(valor).digest('base64url');
}
function crearCookie(usuario) {
  const vence = Date.now() + DIAS * 86400_000;
  const cuerpo = Buffer.from(`${usuario}|${vence}`).toString('base64url');
  return `${cuerpo}.${firmar(cuerpo)}`;
}
function leerCookie(req) {
  const c = req.headers.cookie || '';
  const m = c.split(/;\s*/).find((p) => p.startsWith(`${COOKIE}=`));
  if (!m) return null;
  const [cuerpo, firma] = m.slice(COOKIE.length + 1).split('.');
  if (!cuerpo || !firma) return null;
  const esperada = firmar(cuerpo);
  if (
    firma.length !== esperada.length ||
    !timingSafeEqual(Buffer.from(firma), Buffer.from(esperada))
  )
    return null;
  const [usuario, vence] = Buffer.from(cuerpo, 'base64url').toString().split('|');
  if (!usuario || Number(vence) < Date.now()) return null;
  cargarUsuarios();
  if (!usuarios.has(usuario)) return null; // usuario dado de baja: sesión muerta
  return usuario;
}
function contrasenaValida(usuario, contrasena) {
  cargarUsuarios();
  const u = usuarios.get(String(usuario || '').toLowerCase());
  // Se calcula igual aunque no exista, para no delatar usuarios por el tiempo.
  const sal = u?.sal || '00';
  const calc = scryptSync(String(contrasena || ''), Buffer.from(sal, 'hex'), 32);
  const real = Buffer.from(u?.hash || '00'.repeat(32), 'hex');
  return Boolean(u) && real.length === calc.length && timingSafeEqual(real, calc);
}

// Freno de fuerza bruta: 8 intentos por IP cada 10 minutos.
const intentos = new Map();
function ipDe(req) {
  return String(
    req.headers['x-real-ip'] || req.headers['x-forwarded-for'] || req.socket.remoteAddress || ''
  )
    .split(',')[0]
    .trim();
}
function frenado(ip) {
  const ahora = Date.now();
  const lista = (intentos.get(ip) || []).filter((t) => ahora - t < 600_000);
  intentos.set(ip, lista);
  return lista.length >= 8;
}

function destinoSeguro(r) {
  // Solo rutas del mismo host: nada de redirecciones abiertas.
  if (typeof r !== 'string' || !r.startsWith('/') || r.startsWith('//') || r.startsWith('/\\'))
    return '/';
  if (r.startsWith('/_acceso')) return '/';
  return r;
}

const esc = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );

function pagina({ r = '/', error = '' } = {}) {
  return `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>Black Ticket · Entorno de prueba</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 24px;
    background: #0a0a0b; color: #f4f4f5; font: 16px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
  main { width: 100%; max-width: 380px; }
  .marca { font-weight: 700; font-size: 22px; letter-spacing: .02em; margin: 0 0 6px; }
  .etiqueta { display: inline-block; margin: 0 0 28px; padding: 4px 10px; border-radius: 999px;
    background: #facc15; color: #111; font-size: 13px; font-weight: 600; }
  p { color: #a1a1aa; margin: 0 0 24px; font-size: 15px; }
  label { display: block; font-size: 14px; color: #d4d4d8; margin: 0 0 6px; }
  input { width: 100%; height: 48px; padding: 0 14px; margin: 0 0 16px; border-radius: 10px;
    border: 1px solid #3f3f46; background: #18181b; color: #fafafa; font-size: 16px; }
  input:focus { outline: 2px solid #facc15; outline-offset: 1px; border-color: transparent; }
  button { width: 100%; height: 48px; border: 0; border-radius: 10px; background: #fafafa; color: #0a0a0b;
    font-size: 16px; font-weight: 600; cursor: pointer; margin-top: 8px; }
  button:hover { background: #e4e4e7; }
  .error { background: #450a0a; color: #fecaca; border-radius: 10px; padding: 10px 14px; margin: 0 0 20px; font-size: 14px; }
</style>
</head>
<body>
<main>
  <h1 class="marca">Black Ticket</h1>
  <span class="etiqueta">Entorno de prueba</span>
  <p>Este sitio aún no está abierto al público. Entra con el acceso que te dimos.</p>
  ${error ? `<div class="error" role="alert">${esc(error)}</div>` : ''}
  <form method="post" action="/_acceso">
    <input type="hidden" name="r" value="${esc(r)}">
    <label for="u">Usuario</label>
    <input id="u" name="usuario" autocomplete="username" autocapitalize="none" required autofocus>
    <label for="c">Contraseña</label>
    <input id="c" name="contrasena" type="password" autocomplete="current-password" required>
    <button type="submit">Entrar</button>
  </form>
</main>
</body>
</html>`;
}

function responder(res, estado, cuerpo, cabeceras = {}) {
  res.writeHead(estado, {
    'Cache-Control': 'no-store',
    'X-Robots-Tag': 'noindex, nofollow',
    ...cabeceras,
  });
  res.end(cuerpo);
}

function cookieAtributos(valor, maxAge) {
  return [
    `${COOKIE}=${valor}`,
    'Path=/',
    DOMINIO ? `Domain=${DOMINIO}` : '',
    `Max-Age=${maxAge}`,
    'HttpOnly',
    'Secure',
    'SameSite=Lax',
  ]
    .filter(Boolean)
    .join('; ');
}

const servidor = http.createServer((req, res) => {
  const url = new URL(req.url || '/', 'http://portero');

  // 1) Pregunta de Traefik (forwardAuth).
  if (url.pathname === '/verificar') {
    if (leerCookie(req)) return responder(res, 200, 'ok');
    const uri = String(req.headers['x-forwarded-uri'] || '/');
    const metodo = String(req.headers['x-forwarded-method'] || 'GET');
    // Avisos de pago de CentumPay: no traen cookie; la API los valida con la firma
    // HMAC de las llaves de la cuenta y luego consulta el estado a CentumPay.
    if (
      metodo === 'POST' &&
      /^\/api\/v1\/payments\/webhooks\/centumpay\/[A-Za-z0-9_-]+$/.test(uri.split('?')[0])
    ) {
      return responder(res, 200, 'ok');
    }
    const aceptaHtml = String(req.headers.accept || '').includes('text/html');
    if (uri.startsWith('/api/') || metodo !== 'GET' || !aceptaHtml) {
      return responder(
        res,
        401,
        JSON.stringify({ message: 'Entorno de prueba: inicia sesión en /_acceso' }),
        {
          'Content-Type': 'application/json; charset=utf-8',
        }
      );
    }
    // Absoluta: Traefik resuelve una Location relativa contra la dirección del portero.
    // Solo hosts de nuestro dominio, para no volverla una redirección abierta.
    const host = String(req.headers['x-forwarded-host'] || '')
      .split(',')[0]
      .trim()
      .toLowerCase();
    const sufijo = DOMINIO.replace(/^\./, '');
    const hostValido =
      sufijo && (host === sufijo || host.endsWith(`.${sufijo}`)) && /^[a-z0-9.-]+$/.test(host);
    const base = hostValido ? `https://${host}` : '';
    return responder(res, 302, '', {
      Location: `${base}/_acceso?r=${encodeURIComponent(destinoSeguro(uri))}`,
    });
  }

  if (url.pathname === '/_acceso/salir') {
    return responder(res, 302, '', { Location: '/_acceso', 'Set-Cookie': cookieAtributos('', 0) });
  }

  if (url.pathname === '/_acceso' && req.method === 'GET') {
    if (leerCookie(req))
      return responder(res, 302, '', { Location: destinoSeguro(url.searchParams.get('r')) });
    return responder(res, 200, pagina({ r: destinoSeguro(url.searchParams.get('r')) }), {
      'Content-Type': 'text/html; charset=utf-8',
    });
  }

  if (url.pathname === '/_acceso' && req.method === 'POST') {
    let cuerpo = '';
    req.on('data', (d) => {
      cuerpo += d;
      if (cuerpo.length > 4096) req.destroy();
    });
    req.on('end', () => {
      const datos = new URLSearchParams(cuerpo);
      const r = destinoSeguro(datos.get('r'));
      const ip = ipDe(req);
      if (frenado(ip)) {
        return responder(
          res,
          429,
          pagina({ r, error: 'Demasiados intentos. Espera unos minutos.' }),
          {
            'Content-Type': 'text/html; charset=utf-8',
          }
        );
      }
      const usuario = String(datos.get('usuario') || '')
        .trim()
        .toLowerCase();
      if (!contrasenaValida(usuario, datos.get('contrasena'))) {
        intentos.get(ip).push(Date.now());
        console.log(`acceso negado ip=${ip} usuario=${usuario.slice(0, 40)}`);
        return responder(res, 401, pagina({ r, error: 'Usuario o contraseña incorrectos.' }), {
          'Content-Type': 'text/html; charset=utf-8',
        });
      }
      console.log(`acceso ok usuario=${usuario}`);
      return responder(res, 303, '', {
        Location: r,
        'Set-Cookie': cookieAtributos(crearCookie(usuario), DIAS * 86400),
      });
    });
    return;
  }

  if (url.pathname === '/salud') return responder(res, 200, 'ok');
  return responder(res, 404, 'no');
});

servidor.listen(8080, '0.0.0.0', () => console.log('portero escuchando en :8080'));
