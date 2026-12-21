/**
 * Uso (desde apps/api):
 *   pnpm holds:backfill-claims             mira qué lugares de órdenes abiertas faltan por reclamar (no cambia nada)
 *   pnpm holds:backfill-claims --apply     los reclama (idempotente: solo toca lugares sin orden)
 * Correr con --dry-run primero y repetir --apply cuando el último contenedor viejo ya no reciba tráfico.
 */
import '../../load-env';
import { PrismaClient } from '@prisma/client';
import { runHoldClaimBackfill, type BackfillPrisma } from './hold-claim-backfill';

function hostOf(url: string | undefined): string {
  try {
    return url ? new URL(url).host : '(sin DATABASE_URL)';
  } catch {
    return '(DATABASE_URL ilegible)';
  }
}

async function main() {
  const apply = process.argv.includes('--apply');
  const prisma = new PrismaClient();
  try {
    console.log(
      `Base de datos: ${hostOf(process.env.DATABASE_URL)} · modo: ${apply ? 'RECLAMAR' : 'solo mirar (dry-run)'}`
    );
    const report = await runHoldClaimBackfill(prisma as unknown as BackfillPrisma, { apply });
    for (const row of report.rows) {
      console.log(`${row.orderPublicId} · ${row.holdIds.length} lugar(es)`);
    }
    for (const c of report.conflicts) {
      console.log(
        `CONFLICTO lugar ${c.holdId} listado por ${c.orderPublicIds.join(', ')}: decidir a mano`
      );
    }
    console.log(
      `Resumen: ${report.openOrders} órdenes abiertas, ${report.assigned} lugares ${apply ? 'reclamados' : 'por reclamar'}, ` +
        `${report.alreadyClaimed} ya reclamados, ${report.notActive} ya no vigentes, ${report.conflicts.length} en conflicto.` +
        (apply ? '' : ' No se cambió nada; usa --apply para reclamar.')
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error((error as Error).message);
  process.exitCode = 1;
});
