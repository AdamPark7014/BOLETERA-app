# syntax=docker/dockerfile:1
# Black Ticket: UNA imagen con API, worker, web, admin y taquilla.
# Cada contenedor del compose la arranca con otro comando. Así el servidor guarda una
# sola copia de node_modules (el disco del Hetzner va justo) en vez de cinco.
#
# Se construye en la laptop desde la raíz del repo:
#   docker build -f infra/servidor/Dockerfile -t blackticket:<commit> .
# y se manda al servidor con `docker save | ssh docker load` (ver desplegar.sh).

FROM node:22-alpine AS construir

RUN apk add --no-cache openssl && npm install -g pnpm@10.30.3

WORKDIR /app
COPY . .

RUN --mount=type=cache,id=boletera-pnpm,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile

# Dominios públicos. El navegador habla con el API en su mismo origen (/api/v1), así la
# cookie del portero viaja sola y la cabecera Authorization queda libre para el JWT.
ARG WEB_HOST=boletos.blackticketapp.com
ARG ADMIN_HOST=admin.blackticketapp.com
ARG TAQUILLA_HOST=taquilla.blackticketapp.com

ENV NEXT_TELEMETRY_DISABLED=1 \
    NEXT_PUBLIC_ENVIRONMENT=prueba \
    API_INTERNAL_URL=http://bt-api:4000/api/v1

RUN pnpm -r --filter "./packages/**" --if-present run build && \
    pnpm --filter @boletera/api run build

# Pago con tarjeta dentro de la página (ventana de CentumPay incrustada). Adam lo encendió el
# 18-12-2026; con 0 se vuelve a abrir CentumPay en su propia página.
ARG PAGO_INCRUSTADO=1
RUN NEXT_PUBLIC_API_URL=https://${WEB_HOST}/api/v1 \
    NEXT_PUBLIC_WEB_URL=https://${WEB_HOST} \
    NEXT_PUBLIC_PAGO_INCRUSTADO=${PAGO_INCRUSTADO} \
    pnpm --filter @boletera/web run build

RUN NEXT_PUBLIC_API_URL=https://${ADMIN_HOST}/api/v1 \
    NEXT_PUBLIC_ADMIN_API_URL=https://${ADMIN_HOST}/api/v1 \
    NEXT_PUBLIC_WEB_URL=https://${WEB_HOST} \
    NEXT_PUBLIC_TAQUILLA_URL=https://${TAQUILLA_HOST} \
    pnpm --filter @boletera/admin run build

RUN NEXT_PUBLIC_API_URL=https://${TAQUILLA_HOST}/api/v1 \
    NEXT_PUBLIC_WEB_URL=https://${WEB_HOST} \
    pnpm --filter @boletera/taquilla run build

# ---- De aquí en adelante solo se quita lo que no se usa al atender (la imagen final copia el resultado). ----

# node_modules: queda lo alcanzable desde las dependencias de producción de cada app y paquete, sin los «peer»
# opcionales (ahí venían react-native y expo enteros). Además: prisma (migrate deploy), tsx (worker), ts-node y
# typescript (`pnpm holds:backfill-claims` / `art:backfill` en bt-api) y lo que las trazas de Next digan que lee.
COPY <<'PODAR' /tmp/podar.mjs
// Poda node_modules de pnpm: deja solo lo alcanzable desde las dependencias de producción.
import fs from 'node:fs';
import path from 'node:path';

const RAIZ = fs.realpathSync(process.argv[2] || '/app');
const APLICAR = process.argv.includes('--aplicar');
const PNPM = path.join(RAIZ, 'node_modules', '.pnpm');

const EXTRA = {
  'apps/api': ['ts-node', 'typescript'],
  'apps/worker': ['tsx'],
  'packages/database': ['prisma', 'tsx', 'bcrypt'],
  // `pnpm seed:recintos` (en packages/database) compila venue-engine con tsc antes de sembrar.
  'packages/venue-engine': ['typescript'],
};

const leer = (d) => JSON.parse(fs.readFileSync(path.join(d, 'package.json'), 'utf8'));

function resolver(desde, nombre) {
  let d = desde;
  for (;;) {
    const c = path.join(d, 'node_modules', nombre);
    if (fs.existsSync(path.join(c, 'package.json'))) return fs.realpathSync(c);
    const arriba = path.dirname(d);
    if (arriba === d || !d.startsWith(RAIZ)) return null;
    d = arriba;
  }
}

const idDe = (ruta) => {
  const rel = path.relative(PNPM, ruta);
  if (rel.startsWith('..') || path.isAbsolute(rel)) return null;
  const id = rel.split(path.sep)[0];
  return id === 'node_modules' ? null : id;
};

const vistos = new Set();
const ids = new Set();
const faltan = [];
const cola = [];

function pedir(desde, nombre, opcional, quien) {
  const r = resolver(desde, nombre);
  if (!r) {
    if (!opcional) faltan.push(`${quien} -> ${nombre}`);
    return;
  }
  if (!vistos.has(r)) {
    vistos.add(r);
    cola.push(r);
  }
}

const importadores = [];
for (const grupo of ['apps', 'packages']) {
  for (const n of fs.readdirSync(path.join(RAIZ, grupo))) {
    if (fs.existsSync(path.join(RAIZ, grupo, n, 'package.json'))) importadores.push(`${grupo}/${n}`);
  }
}
// Las pantallas van compiladas en .next: de ellas solo next y react, y lo que digan sus trazas (como en «standalone»).
const COMPILADOS = {
  'apps/web': ['next', 'react', 'react-dom'],
  'apps/admin': ['next', 'react', 'react-dom'],
  'apps/taquilla': ['next', 'react', 'react-dom'],
  'packages/ui': [],
  'packages/venue-3d': [],
};
for (const imp of importadores) {
  const dir = path.join(RAIZ, imp);
  const pj = leer(dir);
  if (imp in COMPILADOS) {
    for (const n of COMPILADOS[imp]) pedir(dir, n, false, imp);
    continue;
  }
  for (const n of Object.keys(pj.dependencies || {})) pedir(dir, n, false, imp);
  for (const n of Object.keys(pj.optionalDependencies || {})) pedir(dir, n, true, imp);
  for (const n of EXTRA[imp] || []) pedir(dir, n, false, imp);
}

// Next (Turbopack) deja en .next/node_modules enlaces con nombre propio hacia paquetes externos: también son raíces.
for (const app of ['web', 'admin', 'taquilla']) {
  const base = path.join(RAIZ, 'apps', app, '.next', 'node_modules');
  if (!fs.existsSync(base)) continue;
  for (const n of fs.readdirSync(base)) {
    const nombres = n.startsWith('@') ? fs.readdirSync(path.join(base, n)).map((m) => `${n}/${m}`) : [n];
    for (const m of nombres) {
      let real;
      try {
        real = fs.realpathSync(path.join(base, m));
      } catch {
        continue;
      }
      if (!vistos.has(real) && fs.existsSync(path.join(real, 'package.json'))) {
        vistos.add(real);
        cola.push(real);
      }
    }
  }
}

while (cola.length) {
  const dir = cola.pop();
  const id = idDe(dir);
  if (id) ids.add(id);
  const pj = leer(dir);
  const meta = pj.peerDependenciesMeta || {};
  for (const n of Object.keys(pj.dependencies || {})) pedir(dir, n, n in (pj.optionalDependencies || {}), pj.name);
  for (const n of Object.keys(pj.optionalDependencies || {})) pedir(dir, n, true, pj.name);
  for (const n of Object.keys(pj.peerDependencies || {})) if (!meta[n]?.optional) pedir(dir, n, true, pj.name);
}

// Lo que las trazas de Next dicen que se lee al atender (por si algo externo no está declarado).
let trazas = 0;
function andar(d, f) {
  let es;
  try {
    es = fs.readdirSync(d, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of es) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) andar(p, f);
    else f(p, e);
  }
}
for (const app of ['web', 'admin', 'taquilla']) {
  andar(path.join(RAIZ, 'apps', app, '.next'), (p) => {
    if (!p.endsWith('.nft.json')) return;
    for (const rel of JSON.parse(fs.readFileSync(p, 'utf8')).files || []) {
      const abs = path.resolve(path.dirname(p), rel);
      let real;
      try {
        real = fs.realpathSync(abs);
      } catch {
        continue;
      }
      const id = idDe(real);
      if (id && !ids.has(id)) {
        ids.add(id);
        trazas++;
        console.log(`por traza de Next: ${id}`);
      }
    }
  });
}

const todos = fs.readdirSync(PNPM).filter((n) => n !== 'node_modules' && fs.statSync(path.join(PNPM, n)).isDirectory());
const fuera = todos.filter((n) => !ids.has(n));

function peso(d) {
  let t = 0;
  andar(d, (p, e) => {
    if (e.isFile()) t += fs.statSync(p).size;
  });
  return t;
}
const MB = (b) => (b / 1048576).toFixed(1);
const pesos = [...ids].map((n) => [n, peso(path.join(PNPM, n))]).sort((a, b) => b[1] - a[1]);
console.log(`paquetes: ${todos.length}, se quedan ${ids.size}, fuera ${fuera.length}, por trazas ${trazas}`);
console.log(`peso que se queda: ${MB(pesos.reduce((s, [, p]) => s + p, 0))} MB`);
for (const [n, p] of pesos.slice(0, 30)) console.log(`  ${MB(p).padStart(7)}  ${n}`);
if (faltan.length) console.log(`dependencias sin resolver:\n  ${[...new Set(faltan)].join('\n  ')}`);

if (!APLICAR) process.exit(0);

for (const n of fuera) fs.rmSync(path.join(PNPM, n), { recursive: true, force: true });

// Enlaces que quedaron apuntando a nada.
let rotos = 0;
function limpiar(d) {
  let es;
  try {
    es = fs.readdirSync(d, { withFileTypes: true });
  } catch {
    return;
  }
  for (const e of es) {
    const p = path.join(d, e.name);
    if (e.isSymbolicLink()) {
      if (!fs.existsSync(p)) {
        fs.rmSync(p, { force: true });
        rotos++;
      }
    } else if (e.isDirectory() && (e.name.startsWith('@') || e.name === 'node_modules')) limpiar(p);
  }
}
limpiar(path.join(RAIZ, 'node_modules'));
limpiar(path.join(PNPM, 'node_modules'));
for (const n of ids) limpiar(path.join(PNPM, n, 'node_modules'));
for (const imp of importadores) limpiar(path.join(RAIZ, imp, 'node_modules'));
console.log(`enlaces rotos quitados: ${rotos}`);
PODAR
RUN node /tmp/podar.mjs /app --aplicar && rm /tmp/podar.mjs

RUN set -eu; \
    # Cachés y diagnósticos de Next, mapas y declaraciones de tipos: nada de esto se lee al atender.
    rm -rf apps/*/.next/cache apps/*/.next/diagnostics apps/*/.next/trace apps/*/.next/trace-build \
      apps/*/.next/types node_modules/.cache /root/.cache node_modules/.pnpm/next@*/node_modules/next/dist/docs; \
    find apps/*/.next -type f \( -name '*.map' -o -name '*.nft.json' \) -delete; \
    # En node_modules el TypeScript no se ejecuta nunca (declaraciones y fuentes).
    find node_modules -type f \( -name '*.map' -o -name '*.ts' -o -name '*.tsx' -o -name '*.mts' -o -name '*.cts' \) \
      ! -path '*/node_modules/typescript/*' -delete; \
    # Sin sus declaraciones, el enlace a @types de la raíz hace fallar a tsc (TS2688, `seed:recintos`): fuera.
    rm -rf node_modules/@types; \
    # El motor de Prisma para Windows venía versionado. El cliente de Node usa su motor nativo (los wasm son para
    # «edge») y del CLI solo hacen falta las piezas de PostgreSQL.
    find . -type f -name '*.dll.node' -delete; \
    find node_modules/.pnpm -path '*@prisma/client/runtime/*' -type f \
      \( -name 'query_engine_bg.*' -o -name 'query_compiler_bg.*' \) -delete; \
    find node_modules/.pnpm -path '*/node_modules/prisma/build/*' -type f \
      \( -name '*.mysql.*' -o -name '*.sqlite.*' -o -name '*.sqlserver.*' -o -name '*.cockroachdb.*' \) -delete; \
    # Código fuente de las pantallas (ya está compilado en .next), pruebas y lo que no es del servidor.
    for a in web admin taquilla; do \
      rm -rf apps/$a/app apps/$a/components apps/$a/lib apps/$a/hooks apps/$a/styles apps/$a/types; \
    done; \
    # Con el contexto por tubería (git archive | docker build -) el .dockerignore no se aplica: se borra aquí.
    rm -rf apps/api/test apps/api/eval scripts escritorio apps/mobile-native docs e2e prototypes tools test-results \
      .ai .claude .cursor .github BITACORA.md; \
    find apps packages -path '*/node_modules' -prune -o -type f \
      \( -name '*.spec.ts' -o -name '*.test.ts' -o -name '*.tsbuildinfo' \) -exec rm -f {} +

# El cliente de Prisma generado venía copiado cuatro veces (con su motor cada una): queda una y las demás enlazan.
RUN set -eu; \
    uno=$(realpath "$(dirname "$(find node_modules/.pnpm -path '*@prisma+client*/node_modules/.prisma/client/index.js' | head -n 1)")"); \
    ls "$uno"/*.so.node; \
    for d in node_modules/.prisma/client apps/api/node_modules/.prisma/client packages/database/generated/client; do \
      if [ -d "$d" ] && [ ! -L "$d" ]; then rm -rf "$d"; ln -s "$uno" "$d"; fi; \
    done

# Archivos idénticos en node_modules (motores de Prisma, sobre todo): un solo contenido con varios nombres, como ya
# hace pnpm. No se toca .next ni public, que se pueden reescribir al atender.
RUN set -eu; \
    find node_modules -type f -size +100k -exec sha256sum {} + | sort \
      | awk '{ r = substr($0, length($1) + 3); if ($1 == h) print k "\t" r; else { h = $1; k = r } }' \
      | while IFS="$(printf '\t')" read -r uno otro; do ln -f "$uno" "$otro"; echo "igual: $otro"; done

# Imagen final: una sola capa con el resultado, sin las capas intermedias del build.
FROM node:22-alpine
# Fuentes para el arte de los eventos (sharp dibuja el SVG del póster con fontconfig).
RUN apk add --no-cache openssl fontconfig font-inter font-dejavu && npm install -g pnpm@10.30.3 \
    && rm -rf /root/.npm /tmp/*
WORKDIR /app
COPY --from=construir /app /app

# El portero no depende del monorepo; viaja en la misma imagen para no crear otra.
COPY infra/servidor/portero /portero

# verify_deps: `pnpm exec` no debe intentar reinstalar porque la imagen trae menos paquetes que el lockfile.
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    npm_config_verify_deps_before_run=false
# Sin CMD útil a propósito: cada servicio del compose dice qué arranca.
CMD ["node", "-e", "console.error('Indica el comando en el compose'); process.exit(1)"]
