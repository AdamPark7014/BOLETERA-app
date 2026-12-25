import { generateTicketCode } from '@boletera/crypto';
import { Prisma, ResaleStatus, TicketStatus, TransferStatus } from '@prisma/client';

/**
 * Quitarle un boleto a su dueño y devolver el lugar a la venta (25-12-2026): reembolso, anulación, contracargo o
 * cancelación. Antes cada sitio soltaba el boleto a su manera y el QR del comprador reembolsado seguía abriendo.
 *
 * Sube `keyEpoch`: el QR que el dueño anterior tiene en el teléfono deja de abrir, en línea y en la puerta sin red (al
 * volver a vender el lugar, la lista trae esa clave como revocada). Cambia el código impreso, que en ventanilla entra
 * sin firma. Retira las transferencias y el anuncio de reventa: quien lo recibió regalado seguía siendo su titular al
 * quedarse sin orden y se le daba un QR nuevo, y un anuncio vivo vendería un lugar que ya no es de nadie.
 *
 * `cuales` se vuelve a comprobar al escribir: filtra por lo que ata el boleto a su dueño (`{ orderItemId }`), no solo
 * por id, para no quitárselo a quien lo recibió entretanto. No toca los contadores de la oferta: quien llama descuenta
 * con el número que devuelve.
 */
export async function liberarBoletos(
  tx: Prisma.TransactionClient,
  cuales: Prisma.TicketWhereInput
): Promise<number> {
  const ids = (await tx.ticket.findMany({ where: cuales, select: { id: true } })).map((t) => t.id);
  if (!ids.length) return 0;

  const retira = async (deQuien: string[], estados: TransferStatus[]) => {
    await tx.ticketTransfer.updateMany({
      where: { ticketId: { in: deQuien }, status: { in: estados } },
      data: { status: 'CANCELLED' },
    });
    await tx.resaleListing.updateMany({
      where: { ticketId: { in: deQuien }, status: ResaleStatus.ACTIVE },
      data: { status: ResaleStatus.CANCELLED },
    });
  };
  // El orden de candados importa. Lo pendiente y lo anunciado, antes que el boleto, como al aceptar una transferencia o
  // cobrar una reventa. Lo aceptado, después, como al borrar una cuenta.
  await retira(ids, ['PENDING']);

  const liberados: string[] = [];
  for (const id of ids) {
    // Uno por uno: cada boleto estrena su propio código.
    const hecho = await tx.ticket.updateMany({
      where: { AND: [cuales, { id }] },
      data: {
        status: TicketStatus.AVAILABLE,
        orderItemId: null,
        buyerName: null,
        buyerEmail: null,
        checkedInAt: null,
        usedAt: null,
        resalePrice: null,
        keyEpoch: { increment: 1 },
        code: generateTicketCode(),
      },
    });
    if (hecho.count) liberados.push(id);
  }
  // Con el boleto ya tomado: la transferencia aceptada (conserva `acceptedAt` como historia) y lo que se haya publicado
  // entre la primera pasada y aquí.
  if (liberados.length) await retira(liberados, ['PENDING', 'ACCEPTED']);
  return liberados.length;
}
