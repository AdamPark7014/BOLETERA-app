import { createHmac, timingSafeEqual } from 'node:crypto';

export type BanorteParsedStatus =
  | 'completed'
  | 'failed'
  | 'pending'
  | 'declined'
  | 'cancelled'
  | 'expired';

/**
 * Verify Banorte IPN / webhook HMAC signature.
 *
 * Soft-allow missing secret ONLY outside production (local demos).
 * In production (NODE_ENV=production), a missing secret ALWAYS fails —
 * never skip signature verification in production.
 *
 * Uses crypto.timingSafeEqual on equal-length buffers (timing-safe).
 */
export function verifyBanorteWebhookSignature(
  body: string,
  signature: string | undefined,
  secret: string
): boolean {
  if (!secret) {
    // Soft-allow solo en la laptop o en pruebas. El servidor corre con
    // NODE_ENV=staging: con `!== 'production'` un aviso sin firma completaba órdenes.
    // Mismo criterio que `isDevRuntime` de runtime.ts (copiado: las pruebas cargan este archivo solo).
    const nodeEnv = (process.env.NODE_ENV ?? '').trim().toLowerCase();
    return nodeEnv === '' || nodeEnv === 'development' || nodeEnv === 'test';
  }
  if (!signature) return false;

  const expected = createHmac('sha256', secret).update(body).digest('hex');
  const provided = signature.trim().toLowerCase();
  const expectedNorm = expected.toLowerCase();

  const expectedBuf = Buffer.from(expectedNorm, 'utf8');
  const providedBuf = Buffer.from(provided, 'utf8');
  if (expectedBuf.length !== providedBuf.length) return false;
  return timingSafeEqual(expectedBuf, providedBuf);
}

/** Quita acentos y signos para comparar por token, no por subcadena. */
function normalizeToken(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Palabras que NIEGAN el veredicto que las sigue ("no aprobada", "sin exito"). */
const NEGATIONS = new Set(['no', 'sin', 'not', 'un']);

/**
 * Busca un token exacto, comprobando que no venga negado por la palabra previa.
 *
 * Éste es el corazón del arreglo: la comparación por subcadena daba
 * `"transaccion no aprobada".includes("aprobada") === true`, así que un cobro
 * RECHAZADO se conciliaba como completado y el sistema emitía boletos sin haber
 * cobrado. Comparar por token y mirar la palabra anterior evita justo eso.
 */
function hasAffirmativeToken(normalized: string, token: string): boolean {
  const words = normalized.split(' ');
  const target = normalizeToken(token);
  for (let i = 0; i < words.length; i++) {
    if (words[i] !== target) continue;
    if (i > 0 && NEGATIONS.has(words[i - 1])) return false;
    return true;
  }
  return false;
}

/**
 * Normaliza la respuesta del gateway a un veredicto.
 *
 * REGLA DE ORO: ante la duda, `pending`. Nunca `completed`. Un `pending` de más
 * retrasa una emisión y se resuelve en la siguiente pasada del reconciliador;
 * un `completed` de más regala un boleto y no hay cobro que reversar.
 *
 * Se evalúa primero lo negativo: si la respuesta menciona rechazo, no puede
 * ganar una coincidencia positiva que aparezca más adelante en el mismo texto.
 */
export function parseBanorteStatusText(text: string): BanorteParsedStatus {
  const normalized = normalizeToken(text);

  // El código de respuesta explícito manda sobre cualquier texto libre.
  // `normalized` ya colapsó separadores a espacios, así que se busca sobre esa
  // forma ("codigo respuesta 00"), no sobre el original con guiones bajos.
  const code = /\b(?:codigo respuesta|response code|cod resp)\s+([0-9]{1,3})\b/.exec(normalized);
  if (code) return Number(code[1]) === 0 ? 'completed' : 'declined';

  if (
    [
      'rechazada',
      'rechazado',
      'declined',
      'declinada',
      'declinado',
      'denegada',
      'denegado',
      'failed',
    ].some((t) => hasAffirmativeToken(normalized, t))
  ) {
    return 'declined';
  }
  if (
    ['expirada', 'expirado', 'expired', 'timeout'].some((t) => hasAffirmativeToken(normalized, t))
  ) {
    return 'expired';
  }
  if (
    ['cancelada', 'cancelado', 'cancelled', 'canceled'].some((t) =>
      hasAffirmativeToken(normalized, t)
    )
  ) {
    return 'cancelled';
  }
  if (
    ['aprobada', 'aprobado', 'approved', 'exitosa', 'exitoso'].some((t) =>
      hasAffirmativeToken(normalized, t)
    )
  ) {
    return 'completed';
  }
  return 'pending';
}

const PENDIENTE_CONOCIDO = /\b(pendiente|pending|en proceso)\b/;
/** Un estado que habla del cobro. «failed» a secas suele ser la petición (firma, usuario) y no cuenta. */
const RECHAZO_DEL_COBRO = /\b(rechazad[ao]|denegad[ao]|declinad[ao]|declined)\b/;
/**
 * Códigos ISO 8583 que dicen sin duda «el banco no cobró». Los demás (09 en proceso, 25 no localizada, 68 respuesta
 * tardía, 96 falla del sistema…) no son un rechazo. Sin el manual de Banorte, fuera de esta lista es desconocido.
 */
const CODIGOS_DE_RECHAZO = new Set([4, 5, 7, 14, 41, 43, 51, 54, 55, 57, 61, 62, 65]);

/** Los campos sin depender de mayúsculas. `response_code` sí; `responseCode` (otro formato, otro sentido posible) no. */
function campo(body: Record<string, unknown>, ...nombres: string[]): string {
  const campos = new Map(
    Object.entries(body).map(([k, v]) => [k.toLowerCase().replace(/[^a-z0-9]+/g, '_'), v])
  );
  const valor = nombres
    .map((n) => campos.get(n))
    .find((v) => v !== undefined && v !== null && v !== '');
  return String(valor ?? '').trim();
}

/**
 * Qué dice un campo de estado; `undefined` = no lo conocemos. Dos señales débiles, que no deciden solas: «fallo»
 * («failed» sin decir que fue el cobro) y «exito» («success» o «00», que puede ser solo «consulta atendida»).
 */
function leerEstado(text: string): BanorteParsedStatus | 'fallo' | 'exito' | undefined {
  const normalized = normalizeToken(text);
  if (PENDIENTE_CONOCIDO.test(normalized)) return 'pending';
  if (/^(success|0+)$/.test(normalized)) return 'exito';
  const leido = parseBanorteStatusText(text);
  if (leido === 'declined') return RECHAZO_DEL_COBRO.test(normalized) ? 'declined' : 'fallo';
  return leido === 'pending' ? undefined : leido;
}

/**
 * Veredicto de una respuesta de Banorte (consulta o aviso): sale de sus CAMPOS (código de respuesta, estado, resultado),
 * nunca del texto suelto, y solo si TODO lo que llegó dice lo mismo. Una página de error que diga «failed» no es un
 * rechazo y una que diga «exitosa» no es un cobro. Lo que no se reconoce, o se contradice, queda `pending` y
 * `unrecognized`, para avisar. En el aviso firmado (`aviso`), «success», «00» y `resultado=A` sí son aprobado; en la
 * consulta no prueban un cobro. Sin el manual de la afiliación, los nombres de campo y los valores son supuestos
 * (docs/BANORTE-PRUEBAS.md).
 */
export function parseBanorteResponse(
  body: Record<string, unknown>,
  { aviso = false }: { aviso?: boolean } = {}
): {
  status: BanorteParsedStatus;
  rawCode?: string;
  unrecognized?: boolean;
} {
  const code = campo(body, 'codigo_respuesta', 'response_code', 'cod_resp');
  // El código escrito de otra forma no prueba un cobro, pero sí lo contradice.
  const otroCodigo = campo(body, 'codigorespuesta', 'responsecode', 'codresp');
  const textos = ['status', 'estatus', 'response'].map((n) => campo(body, n)).filter(Boolean);
  const resultado = campo(body, 'resultado');

  const numero = /^\d{1,3}$/.test(code) ? Number(code) : undefined;
  const porCodigo =
    numero === 0
      ? 'completed'
      : numero !== undefined && CODIGOS_DE_RECHAZO.has(numero)
        ? 'declined'
        : undefined;
  const codigoRaro = code !== '' && porCodigo === undefined;

  const firmes: Array<BanorteParsedStatus | undefined> = [];
  const debiles: Array<'exito' | 'fallo'> = [];
  for (const estado of textos.map(leerEstado)) {
    if (estado === 'exito' || estado === 'fallo') debiles.push(estado);
    else firmes.push(estado);
  }
  if (porCodigo) firmes.push(porCodigo);
  if (resultado) debiles.push(resultado === 'A' ? 'exito' : 'fallo');
  if (otroCodigo && !/^0+$/.test(otroCodigo)) debiles.push('fallo');
  if (aviso && !firmes.length && debiles.length) {
    firmes.push(debiles.every((d) => d === 'exito') ? 'completed' : undefined);
  }

  // Lo firme tiene que coincidir, y cada señal débil acompañar a lo suyo: «exito» a un cobro, «fallo» a un rechazo.
  const unico = firmes.every((f) => f === firmes[0]) ? firmes[0] : undefined;
  const acompanan = debiles.every((d) => unico === (d === 'exito' ? 'completed' : 'declined'));
  let veredicto = acompanan ? unico : undefined;
  // Un código que no conocemos solo se salva si el estado dice sin duda que se rechazó.
  if (codigoRaro && veredicto !== 'declined') veredicto = undefined;

  // Sin código ni estado se dicen los NOMBRES que llegaron (nunca los valores): sirve al conectar el manual.
  const nombres = Object.keys(body).filter((k) => /^\w{1,30}$/.test(k));
  const rawCode =
    (code || textos[0] || resultado).slice(0, 60) ||
    (nombres.length ? `campos: ${nombres.join(', ').slice(0, 120)}` : '');
  return {
    status: veredicto ?? 'pending',
    ...(rawCode ? { rawCode } : {}),
    ...(veredicto === undefined ? { unrecognized: true } : {}),
  };
}

/**
 * Importe y moneda realmente liquidados por el gateway.
 *
 * Sin esto no existe ningún punto del sistema donde se compare lo cobrado con
 * lo debido: el `Payment` se guardaba con el total ESPERADO de la orden, así que
 * un descuadre de liquidación era indetectable por construcción.
 */
export function parseBanorteSettlement(body: Record<string, unknown>): {
  amount?: number;
  currency?: string;
} {
  const rawAmount = body.IMPORTE ?? body.importe ?? body.amount ?? body.monto;
  const amount = rawAmount === undefined ? undefined : Number(rawAmount);

  const rawCurrency = body.MONEDA ?? body.moneda ?? body.currency;
  const currency =
    rawCurrency === undefined
      ? undefined
      : String(rawCurrency) === '484'
        ? 'MXN'
        : String(rawCurrency) === '840'
          ? 'USD'
          : String(rawCurrency).toUpperCase();

  return {
    amount: Number.isFinite(amount) ? amount : undefined,
    currency,
  };
}

/**
 * Comparación de cadenas en tiempo constante.
 *
 * La usa el API para el secreto interno del reconciliador: comparar con `===`
 * filtra por tiempo cuántos caracteres iniciales acertó quien lo intenta.
 */
export function timingSafeEqualString(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    // Se compara igual contra sí mismo para no revelar la longitud por tiempo.
    timingSafeEqual(bufA, bufA);
    return false;
  }
  return timingSafeEqual(bufA, bufB);
}
