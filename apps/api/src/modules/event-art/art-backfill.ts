/**
 * Relleno de arte para eventos (y artistas) que ya existían antes de que el arte fuera automático.
 *
 * Por omisión solo MIRA (dry-run): lista qué se haría y no cambia nada. Con `apply` genera el arte, uno por
 * uno y con pausa (las fuentes abiertas tienen límite de peticiones). No pisa la imagen que el promotor
 * puso por su cuenta. Se puede repetir: lo que ya tiene arte no se vuelve a tocar.
 */
import { Prisma } from '@prisma/client';
import { isPromoterCopy } from './external-image';

export type BackfillOptions = {
  apply: boolean;
  orgId?: string;
  limit?: number;
  artists?: boolean;
  /** Por omisión se saltan los eventos ya terminados o cancelados. */
  allStatus?: boolean;
  pauseMs?: number;
};

export type BackfillRow = {
  kind: 'event' | 'artist';
  id: string;
  orgId: string;
  name: string;
  /** `generar`: se hará arte; `respetar`: tiene la imagen que puso el promotor y no se toca. */
  action: 'generar' | 'respetar';
  result?: 'listo' | 'sin-arte' | 'error';
  note?: string;
};

export type BackfillReport = {
  dryRun: boolean;
  rows: BackfillRow[];
  toBuild: number;
  respected: number;
  built: number;
  failed: number;
};

type Db = {
  event: { findMany(args: unknown): Promise<Array<Record<string, unknown>>> };
  artist: { findMany(args: unknown): Promise<Array<Record<string, unknown>>> };
};

type Builder = {
  buildForEvent(orgId: string, id: string): Promise<{ artwork: unknown; notes: string[] }>;
  buildForArtist(orgId: string, id: string): Promise<{ artwork: unknown; notes: string[] }>;
};

const ONGOING = ['DRAFT', 'SCHEDULED', 'LIVE', 'RESCHEDULED'];

/** Mismo criterio que el servicio: una imagen que no es nuestra es del promotor y se respeta. */
export function ownsImage(image: unknown): boolean {
  if (!image || typeof image !== 'string') return true;
  if (isPromoterCopy(image)) return false;
  return image.startsWith('/media/art/') || image.startsWith('/media/posters/');
}

export async function runBackfill(
  db: Db,
  builder: Builder,
  options: BackfillOptions,
  sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms))
): Promise<BackfillReport> {
  const limit = options.limit && options.limit > 0 ? options.limit : undefined;
  const events = await db.event.findMany({
    where: {
      artwork: { equals: Prisma.DbNull },
      ...(options.orgId ? { organizationId: options.orgId } : {}),
      ...(options.allStatus ? {} : { status: { in: ONGOING } }),
    },
    select: { id: true, organizationId: true, title: true, image: true },
    orderBy: { createdAt: 'desc' },
    ...(limit ? { take: limit } : {}),
  });
  const rows: BackfillRow[] = events.map((e) => ({
    kind: 'event' as const,
    id: String(e.id),
    orgId: String(e.organizationId),
    name: String(e.title),
    action: ownsImage(e.image) ? ('generar' as const) : ('respetar' as const),
  }));
  if (options.artists) {
    const artists = await db.artist.findMany({
      where: {
        artwork: { equals: Prisma.DbNull },
        ...(options.orgId ? { organizationId: options.orgId } : {}),
      },
      select: { id: true, organizationId: true, name: true, image: true },
      orderBy: { createdAt: 'desc' },
      ...(limit ? { take: limit } : {}),
    });
    for (const a of artists) {
      rows.push({
        kind: 'artist',
        id: String(a.id),
        orgId: String(a.organizationId),
        name: String(a.name),
        action: ownsImage(a.image) ? 'generar' : 'respetar',
      });
    }
  }

  const report: BackfillReport = {
    dryRun: !options.apply,
    rows,
    toBuild: rows.filter((r) => r.action === 'generar').length,
    respected: rows.filter((r) => r.action === 'respetar').length,
    built: 0,
    failed: 0,
  };
  if (!options.apply) return report;

  const pauseMs = options.pauseMs ?? 4000;
  let first = true;
  for (const row of rows) {
    if (row.action !== 'generar') continue;
    if (!first && pauseMs > 0) await sleep(pauseMs);
    first = false;
    try {
      const out =
        row.kind === 'event'
          ? await builder.buildForEvent(row.orgId, row.id)
          : await builder.buildForArtist(row.orgId, row.id);
      row.result = out.artwork ? 'listo' : 'sin-arte';
      row.note = out.notes[0];
    } catch (error) {
      row.result = 'error';
      row.note = (error as Error).message;
    }
    if (row.result === 'listo') report.built++;
    else report.failed++;
  }
  return report;
}

/**
 * `--apply` solo corre contra la base local (Adam, 21-12-2026: nunca contra otra). Mirar (dry-run) sí se puede
 * en cualquier base. Se juzga por el host de DATABASE_URL.
 */
export function isLocalDatabase(databaseUrl: string | undefined): boolean {
  if (!databaseUrl) return false;
  try {
    const host = new URL(databaseUrl).hostname.toLowerCase();
    return host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1';
  } catch {
    return false;
  }
}

export function parseArgs(argv: string[]): BackfillOptions & { help: boolean } {
  const options: BackfillOptions & { help: boolean } = { apply: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--apply') options.apply = true;
    else if (arg === '--dry-run') options.apply = false;
    else if (arg === '--artists') options.artists = true;
    else if (arg === '--all-status') options.allStatus = true;
    else if (arg === '--org') options.orgId = argv[++i];
    else if (arg === '--limit') options.limit = Number.parseInt(argv[++i] ?? '', 10) || undefined;
    else if (arg === '--pause-ms') options.pauseMs = Number.parseInt(argv[++i] ?? '', 10);
    else if (arg === '--help' || arg === '-h') options.help = true;
  }
  return options;
}
