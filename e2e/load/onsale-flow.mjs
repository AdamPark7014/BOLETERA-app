/**
 * Flujo sala → apartado → orden → demo-confirm bajo carga, como lo hace un comprador real:
 * sesión de invitado firmada (`POST inventory/session`), fila con esa sesión, apartado y, si el
 * antibots pide reto (428), se resuelve la prueba de trabajo y se reintenta con el pase corto.
 * Uso:
 *   DATABASE_URL=... API_URL=http://127.0.0.1:4000/api/v1 BUYERS=500 WAVE=100 node e2e/load/onsale-flow.mjs
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { PrismaClient } from '../../packages/database/generated/client/index.js';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
try {
  for (const line of readFileSync(resolve(repoRoot, '.env'), 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '');
  }
} catch {
  // Imagen Docker del API no trae .env; DATABASE_URL ya viene del contenedor.
}

const API = process.env.API_URL ?? 'http://127.0.0.1:4000/api/v1';
const BUYERS = Number(process.env.BUYERS ?? 500);
const WAVE = Number(process.env.WAVE ?? 100);
const CAPACITY = Number(process.env.CAPACITY ?? BUYERS);
// Tarjeta por omisión: SPEI y OXXO se apagan cuando el proveedor no los habilita (403 «Paga con tarjeta»).
const PAYMENT_METHOD = process.env.PAYMENT_METHOD ?? 'CARD';
const prisma = new PrismaClient();
const stamp = Date.now();
const slug = `carga-${stamp}`;

async function sleep(ms) {
  await new Promise((r) => setTimeout(r, ms));
}

async function fetchRetry(url, init, max = 5) {
  let last;
  for (let i = 0; i < max; i++) {
    try {
      const res = await fetch(url, init);
      if (res.status !== 503) return res;
      const ra = Number(res.headers.get('retry-after') || '1');
      await sleep(Math.max(200, ra * 1000));
      last = res;
    } catch (e) {
      last = e;
      await sleep(200 * (i + 1));
    }
  }
  if (last && typeof last.status === 'number') return last;
  throw last instanceof Error ? last : new Error('fetch failed');
}

async function seed() {
  const org = await prisma.organization.create({
    data: {
      name: `Carga ${stamp}`,
      slug: `org-${slug}`,
      email: `${slug}@carga.local`,
      country: 'MX',
      currency: 'MXN',
    },
  });
  const venue = await prisma.venue.create({
    data: {
      organizationId: org.id,
      name: `V${stamp}`,
      slug: `venue-${slug}`,
      address: 'x',
      city: 'CDMX',
      state: 'CDMX',
      country: 'MX',
      timezone: 'America/Mexico_City',
      totalCapacity: CAPACITY,
    },
  });
  const batchSize = Math.max(50, Math.floor(BUYERS / 10));
  const event = await prisma.event.create({
    data: {
      slug,
      organizationId: org.id,
      venueId: venue.id,
      title: `Carga onsale ${stamp}`,
      startsAt: new Date(Date.now() + 86_400_000 * 30),
      timezone: 'America/Mexico_City',
      status: 'LIVE',
      publishedAt: new Date(),
      currency: 'MXN',
      totalCapacity: CAPACITY,
      minPrice: 100,
      maxPrice: 100,
      metadata: {
        waitingRoom: {
          enabled: true,
          opensAt: new Date(Date.now() - 60_000).toISOString(),
          batchSize,
          batchIntervalSeconds: 1,
        },
      },
    },
  });
  const offer = await prisma.offer.create({
    data: {
      eventId: event.id,
      name: 'GA',
      zone: 'ga',
      basePrice: 100,
      currency: 'MXN',
      totalQuantity: CAPACITY,
      remainingQuantity: CAPACITY,
      startDate: new Date(),
      endDate: new Date(Date.now() + 86_400_000 * 30),
      maxPerOrder: 1,
    },
  });
  const chunk = 500;
  for (let i = 0; i < CAPACITY; i += chunk) {
    const n = Math.min(chunk, CAPACITY - i);
    await prisma.ticket.createMany({
      data: Array.from({ length: n }, (_, j) => ({
        code: `CG-${stamp}-${i + j}`,
        eventId: event.id,
        offerId: offer.id,
        status: 'AVAILABLE',
        section: 'GA',
      })),
    });
  }
  return { org, event, offer };
}

async function waitPass(eventId, sessionId, timeoutMs = 180_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const st = await (
      await fetchRetry(
        `${API}/waiting-room/${eventId}/status?sessionId=${encodeURIComponent(sessionId)}`
      )
    ).json();
    if (st.admitted && st.pass) return st.pass;
    await sleep(500);
  }
  throw new Error('timeout waiting pass');
}

function leadingZeroBits(buf) {
  let bits = 0;
  for (const byte of buf) {
    if (byte === 0) {
      bits += 8;
      continue;
    }
    for (let i = 7; i >= 0; i--) {
      if ((byte >> i) & 1) return bits;
      bits++;
    }
  }
  return bits;
}

/** Prueba de trabajo del reto antibots: sha256(salt:challengeId:counter) con `bits` ceros al frente. */
function solvePow({ salt, challengeId, bits }) {
  for (let counter = 0; ; counter++) {
    const digest = createHash('sha256').update(`${salt}:${challengeId}:${counter}`).digest();
    if (leadingZeroBits(digest) >= bits) return String(counter);
  }
}

const challenges = { asked: 0, solved: 0 };

async function hold(ctx, sessionId, pass, clearanceToken) {
  return fetchRetry(`${API}/inventory/holds`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      eventId: ctx.event.id,
      offerId: ctx.offer.id,
      quantity: 1,
      sessionId,
      queuePass: pass,
      ...(clearanceToken ? { clearanceToken } : {}),
    }),
  });
}

async function oneBuyer(i, ctx, holdLat) {
  // Sesión de invitado firmada por el servidor: la fila y el apartado la exigen.
  const ses = await fetchRetry(`${API}/inventory/session`, { method: 'POST' });
  if (!ses.ok) return { ok: false, stage: 'session', status: ses.status, s5: ses.status >= 500 };
  const { sessionId } = await ses.json();
  const join = await fetchRetry(`${API}/waiting-room/${ctx.event.id}/join`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionId }),
  });
  if (!join.ok) {
    return { ok: false, stage: 'join', status: join.status, s5: join.status >= 500 };
  }
  const pass = await waitPass(ctx.event.id, sessionId);
  const t0 = performance.now();
  let holdRes = await hold(ctx, sessionId, pass);
  if (holdRes.status === 428) {
    challenges.asked++;
    const body = await holdRes.json().catch(() => ({}));
    if (!body.challenge?.challengeId) {
      return { ok: false, stage: 'challenge', status: 428, s5: false };
    }
    const counter = solvePow(body.challenge);
    const solved = await fetchRetry(`${API}/inventory/challenge/solve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId, challengeId: body.challenge.challengeId, counter }),
    });
    if (!solved.ok) {
      return {
        ok: false,
        stage: 'challenge-solve',
        status: solved.status,
        s5: solved.status >= 500,
      };
    }
    challenges.solved++;
    const { clearanceToken } = await solved.json();
    holdRes = await hold(ctx, sessionId, pass, clearanceToken);
  }
  holdLat.push(performance.now() - t0);
  if (!holdRes.ok) {
    return { ok: false, stage: 'hold', status: holdRes.status, s5: holdRes.status >= 500 };
  }
  const holdBody = await holdRes.json();
  const holdIds = (holdBody.holds ?? []).map((h) => h.id);
  if (!holdIds.length) return { ok: false, stage: 'hold-empty', status: holdRes.status, s5: false };

  const orderRes = await fetchRetry(`${API}/orders`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': sessionId,
      // La misma sesión con la que se apartó: sin ella POST /orders responde 409.
      'x-session-id': sessionId,
    },
    body: JSON.stringify({
      eventId: ctx.event.id,
      offerId: ctx.offer.id,
      holdIds,
      buyerName: `Carga ${i}`,
      buyerEmail: `carga-${i}-${stamp}@load.local`,
      paymentMethod: PAYMENT_METHOD,
    }),
  });
  if (!orderRes.ok) {
    const detail = (await orderRes.text().catch(() => '')).slice(0, 160);
    return {
      ok: false,
      stage: 'order',
      status: orderRes.status,
      s5: orderRes.status >= 500,
      detail,
    };
  }
  const order = await orderRes.json();
  const publicId = order.publicId ?? order.order?.publicId;
  const accessToken = order.accessToken;
  if (!publicId) return { ok: false, stage: 'order-id', status: orderRes.status, s5: false };
  if (!accessToken) return { ok: false, stage: 'order-token', status: orderRes.status, s5: false };

  const conf = await fetchRetry(
    `${API}/orders/${publicId}/demo-confirm?accessToken=${encodeURIComponent(accessToken)}`,
    { method: 'POST' }
  );
  if (!conf.ok) {
    return { ok: false, stage: 'confirm', status: conf.status, s5: conf.status >= 500 };
  }
  return { ok: true, stage: 'done', status: conf.status, s5: false };
}

function pct(sorted, q) {
  if (!sorted.length) return 0;
  return +sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))].toFixed(0);
}

const ctx = await seed();
console.log(
  JSON.stringify({
    event: ctx.event.slug,
    eventId: ctx.event.id,
    offerId: ctx.offer.id,
    BUYERS,
    WAVE,
    CAPACITY,
  })
);

const holdLat = [];
const results = [];
for (let start = 0; start < BUYERS; start += WAVE) {
  const n = Math.min(WAVE, BUYERS - start);
  const wave = await Promise.all(
    Array.from({ length: n }, (_, j) =>
      oneBuyer(start + j, ctx, holdLat).catch((e) => ({
        ok: false,
        stage: 'error',
        status: 0,
        s5: false,
        detail: String(e).slice(0, 80),
      }))
    )
  );
  results.push(...wave);
  console.log(`wave ${start}-${start + n - 1} ok=${wave.filter((r) => r.ok).length}/${n}`);
}

holdLat.sort((a, b) => a - b);
const sold = await prisma.ticket.count({ where: { eventId: ctx.event.id, status: 'SOLD' } });
const ok = results.filter((r) => r.ok).length;
const s5 = results.filter((r) => r.s5).length;
const fail = results.length - ok;
// La emisión de boletos va en segundo plano: al terminar la ola puede haber órdenes pagadas cuyos
// boletos aún no pasan a SOLD. La sobreventa se mide con lo vendido en órdenes completadas.
const completedQty =
  (
    await prisma.orderItem.aggregate({
      where: { order: { eventId: ctx.event.id, status: 'COMPLETED' } },
      _sum: { quantity: true },
    })
  )._sum.quantity ?? 0;
const oversell = Math.max(sold, completedQty) > CAPACITY;
const byStage = {};
for (const r of results.filter((x) => !x.ok)) {
  byStage[r.stage] = (byStage[r.stage] ?? 0) + 1;
}

const summary = {
  ok,
  fail,
  s5xx: s5,
  sold,
  sold_in_orders: completedQty,
  capacity: CAPACITY,
  oversell,
  hold_p50_ms: pct(holdLat, 0.5),
  hold_p95_ms: pct(holdLat, 0.95),
  hold_n: holdLat.length,
  fail_by_stage: byStage,
  challenges,
  // Las tres primeras fallas con su respuesta: sin esto, «order: 5000» no dice por qué.
  first_failures: results.filter((r) => !r.ok).slice(0, 3),
};
console.log(JSON.stringify(summary));

await prisma.seatHold.deleteMany({ where: { eventId: ctx.event.id } }).catch(() => undefined);
await prisma.ticket.deleteMany({ where: { eventId: ctx.event.id } }).catch(() => undefined);
await prisma.offer.deleteMany({ where: { eventId: ctx.event.id } }).catch(() => undefined);
await prisma.event.delete({ where: { id: ctx.event.id } }).catch(() => undefined);
await prisma.organization.delete({ where: { id: ctx.org.id } }).catch(() => undefined);
await prisma.$disconnect();

process.exit(oversell || s5 > 0 ? 1 : 0);
