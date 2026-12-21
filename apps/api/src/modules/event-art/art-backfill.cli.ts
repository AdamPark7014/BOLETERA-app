/**
 * Uso (desde apps/api):
 *   pnpm art:backfill                          mira qué eventos no tienen arte (no cambia nada)
 *   pnpm art:backfill --dry-run --artists      lo mismo, incluyendo artistas
 *   pnpm art:backfill --apply --limit 20       genera el arte de los 20 más recientes
 * Opciones: --org <id> · --limit <n> · --artists · --all-status · --pause-ms <ms> · --apply
 * --apply solo corre contra la base local; en cualquier otra base el comando se niega.
 */
import '../../load-env';
import { PrismaClient } from '@prisma/client';
import { ArtVision } from './art-vision';
import { isLocalDatabase, parseArgs, runBackfill } from './art-backfill';
import { EventArtService } from './event-art.service';

function hostOf(url: string | undefined): string {
  try {
    return url ? new URL(url).host : '(sin DATABASE_URL)';
  } catch {
    return '(DATABASE_URL ilegible)';
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    console.log(
      'Uso: art:backfill [--dry-run|--apply] [--org id] [--limit n] [--artists] [--all-status] [--pause-ms ms]'
    );
    return;
  }
  if (options.apply && !isLocalDatabase(process.env.DATABASE_URL)) {
    console.error(
      `--apply solo corre contra la base local (esta es ${hostOf(process.env.DATABASE_URL)}). Usa --dry-run para mirar.`
    );
    process.exitCode = 1;
    return;
  }
  const prisma = new PrismaClient();
  try {
    const service = new EventArtService(prisma as never, new ArtVision());
    console.log(
      `Base de datos: ${hostOf(process.env.DATABASE_URL)} · modo: ${options.apply ? 'GENERAR' : 'solo mirar (dry-run)'}`
    );
    const report = await runBackfill(prisma as never, service, options);
    for (const row of report.rows) {
      const tail = row.result ? ` -> ${row.result}${row.note ? ` (${row.note})` : ''}` : '';
      console.log(`${row.kind} ${row.id} · ${row.name} · ${row.action}${tail}`);
    }
    console.log(
      `Resumen: ${report.toBuild} por generar, ${report.respected} con imagen del promotor (se respetan)` +
        (report.dryRun
          ? '. No se cambió nada; usa --apply para generar.'
          : `, ${report.built} listos, ${report.failed} sin arte o con error.`)
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error((error as Error).message);
  process.exitCode = 1;
});
