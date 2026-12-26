/**
 * Descarga segura para el buscador de arte (SSRF): solo https, solo hosts de una lista cerrada, ninguna
 * dirección privada, redirecciones revisadas una por una, tiempo y tamaño máximos.
 *
 * Nada de lo que escribe un usuario llega aquí como host: la lista sale de este archivo. La URL de una
 * imagen sí viene de respuestas de terceros (Deezer, Wikimedia), por eso se revisa cada vez.
 */
import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';

export const ART_HOSTS: RegExp[] = [
  /^api\.deezer\.com$/,
  /^(e-)?cdns?-images\.dzcdn\.net$/,
  /^itunes\.apple\.com$/,
  /^is\d-ssl\.mzstatic\.com$/,
  /^www\.wikidata\.org$/,
  /^commons\.wikimedia\.org$/,
  /^upload\.wikimedia\.org$/,
  // Miniaturas que Commons genera de los SVG y de las fotos enormes.
  /^thumb\.wikimedia\.org$/,
];

export const ART_USER_AGENT = 'BlackTicketArt/1.0 (plataforma de boletos; busca arte de eventos)';

export class UnsafeUrlError extends Error {}

/** Respuesta con error del servidor remoto; `retryAfterMs` viene de la cabecera `Retry-After`. */
export class HttpStatusError extends Error {
  constructor(
    readonly status: number,
    readonly retryAfterMs?: number
  ) {
    super(`HTTP ${status}`);
  }
}

export type SafeFetchOptions = {
  timeoutMs?: number;
  maxBytes?: number;
  /** Tipos de contenido aceptados (prefijos). Vacío = cualquiera. */
  accept?: string[];
  hosts?: RegExp[];
  fetchImpl?: typeof fetch;
  resolve?: (host: string) => Promise<string[]>;
};

const DEFAULTS = { timeoutMs: 6_000, maxBytes: 12 * 1024 * 1024 };
const MAX_REDIRECTS = 3;

/** Lo que no es internet pública: redes internas, enlace local, reservadas, de documentación y multidifusión. */
const NOT_PUBLIC_V4 = new BlockList();
for (const [net, bits] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 3],
] as const)
  NOT_PUBLIC_V4.addSubnet(net, bits, 'ipv4');

/** En IPv6 solo se conecta a lo global (2000::/3), sin los túneles que esconden una IPv4 (Teredo y 6to4). */
const GLOBAL_V6 = new BlockList();
GLOBAL_V6.addSubnet('2000::', 3, 'ipv6');
const TUNNEL_V6 = new BlockList();
TUNNEL_V6.addSubnet('2001::', 32, 'ipv6');
TUNNEL_V6.addSubnet('2001:db8::', 32, 'ipv6');
TUNNEL_V6.addSubnet('2002::', 16, 'ipv6');

export function isPrivateAddress(ip: string): boolean {
  const family = isIP(ip);
  if (family === 4) return NOT_PUBLIC_V4.check(ip, 'ipv4');
  if (family === 6) return !GLOBAL_V6.check(ip, 'ipv6') || TUNNEL_V6.check(ip, 'ipv6');
  return true;
}

export function assertAllowedUrl(raw: string, hosts: RegExp[] = ART_HOSTS): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new UnsafeUrlError('URL inválida');
  }
  if (url.protocol !== 'https:') throw new UnsafeUrlError('Solo https');
  if (url.username || url.password) throw new UnsafeUrlError('La URL no puede traer credenciales');
  if (url.port && url.port !== '443') throw new UnsafeUrlError('Puerto no permitido');
  if (isIP(url.hostname)) throw new UnsafeUrlError('Sin direcciones IP');
  if (!hosts.some((re) => re.test(url.hostname.toLowerCase())))
    throw new UnsafeUrlError(`Host fuera de la lista: ${url.hostname}`);
  return url;
}

async function defaultResolve(host: string): Promise<string[]> {
  const rows = await lookup(host, { all: true });
  return rows.map((r) => r.address);
}

async function readCapped(res: Response, maxBytes: number): Promise<Buffer> {
  const declared = Number(res.headers.get('content-length') ?? 0);
  if (declared > maxBytes) throw new UnsafeUrlError('El archivo es demasiado grande');
  if (!res.body) return Buffer.alloc(0);
  const reader = res.body.getReader();
  const chunks: Buffer[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new UnsafeUrlError('El archivo es demasiado grande');
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks);
}

export async function safeGetBuffer(
  rawUrl: string,
  options: SafeFetchOptions = {}
): Promise<{ buffer: Buffer; contentType: string; finalUrl: string }> {
  const opts = { ...DEFAULTS, ...options };
  const fetchImpl = opts.fetchImpl ?? fetch;
  const resolve = opts.resolve ?? defaultResolve;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs);
  try {
    let current = assertAllowedUrl(rawUrl, opts.hosts);
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const addresses = await resolve(current.hostname);
      if (!addresses.length || addresses.some(isPrivateAddress))
        throw new UnsafeUrlError('El host resuelve a una dirección privada');
      const res = await fetchImpl(current, {
        redirect: 'manual',
        signal: controller.signal,
        headers: { 'user-agent': ART_USER_AGENT, accept: opts.accept?.join(',') || '*/*' },
      });
      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location');
        if (!location) throw new UnsafeUrlError('Redirección sin destino');
        current = assertAllowedUrl(new URL(location, current).toString(), opts.hosts);
        continue;
      }
      if (!res.ok) {
        const retry = Number(res.headers.get('retry-after'));
        throw new HttpStatusError(
          res.status,
          Number.isFinite(retry) && retry > 0 ? retry * 1000 : undefined
        );
      }
      const contentType = (res.headers.get('content-type') ?? '')
        .split(';')[0]
        .trim()
        .toLowerCase();
      if (opts.accept?.length && !opts.accept.some((a) => contentType.startsWith(a)))
        throw new UnsafeUrlError(`Tipo de contenido no permitido: ${contentType || 'desconocido'}`);
      const buffer = await readCapped(res, opts.maxBytes);
      return { buffer, contentType, finalUrl: current.toString() };
    }
    throw new UnsafeUrlError('Demasiadas redirecciones');
  } finally {
    clearTimeout(timer);
  }
}

export async function safeGetJson<T>(rawUrl: string, options: SafeFetchOptions = {}): Promise<T> {
  const { buffer } = await safeGetBuffer(rawUrl, {
    maxBytes: 2 * 1024 * 1024,
    accept: ['application/json', 'text/javascript', 'text/plain'],
    ...options,
  });
  return JSON.parse(buffer.toString('utf8')) as T;
}

/** Imagen: solo JPG, PNG o WebP. El tipo real se vuelve a comprobar con sharp al decodificarla. */
export async function safeGetImage(rawUrl: string, options: SafeFetchOptions = {}) {
  return safeGetBuffer(rawUrl, {
    maxBytes: 14 * 1024 * 1024,
    timeoutMs: 12_000,
    accept: ['image/jpeg', 'image/png', 'image/webp'],
    ...options,
  });
}
