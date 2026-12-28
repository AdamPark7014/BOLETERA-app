import { PrismaClient } from '@prisma/client';
import { TaquillaPosService } from '../taquilla-pos/taquilla-pos.service';
import { leerEscPos } from './impresora-simulada';
import { esDireccionLocal, ImpresionService } from './impresion.service';

/**
 * Imprimir contra Postgres de verdad: qué boletos salen, cuándo es reimpresión y que dos toques no sacan dos papeles.
 *
 * Solo corre si `HOLD_CLAIM_DB_URL` apunta a una base DESECHABLE (nombre terminado en `_test`) con las migraciones.
 */
const url = process.env.HOLD_CLAIM_DB_URL;
const suite = url && /_test(\?|$)/.test(url) ? describe : describe.skip;
jest.setTimeout(40_000);

const TAG = 'impresion';
const RUN = Date.now().toString(36);

describe('Dirección de la impresora', () => {
  it('solo la red del recinto', () => {
    for (const si of ['192.168.1.50', '10.0.0.9', '172.16.4.1', '169.254.3.3', 'caja-1.local'])
      expect(esDireccionLocal(si)).toBe(true);
    for (const no of [
      '8.8.8.8',
      '172.32.0.1',
      '127.0.0.1',
      '0192.168.1.1',
      '192.168.1.256',
      'ejemplo.com',
      '192.168.1.50.evil.com',
      'http://192.168.1.50',
      '',
    ])
      expect(esDireccionLocal(no)).toBe(false);
  });
});

suite('Impresión de boletos · contra Postgres', () => {
  let prisma: PrismaClient;
  let servicio: ImpresionService;
  let seq = 0;
  const orgs: string[] = [];

  beforeAll(() => {
    prisma = new PrismaClient({ datasources: { db: { url: url! } } });
    servicio = new ImpresionService(
      prisma as never,
      new TaquillaPosService(prisma as never, {} as never, {} as never)
    );
  });

  afterAll(async () => {
    for (const organizationId of orgs) {
      const de = { where: { organizationId } };
      await prisma.posImpresion.deleteMany(de);
      await prisma.posImpresora.deleteMany(de);
      await prisma.ticketTransfer.deleteMany({ where: { ticket: { event: { organizationId } } } });
      await prisma.ticket.deleteMany({ where: { event: { organizationId } } });
      await prisma.orderItem.deleteMany({ where: { order: { organizationId } } });
      await prisma.order.deleteMany(de);
      await prisma.offer.deleteMany({ where: { event: { organizationId } } });
      await prisma.auditEvent.deleteMany(de);
      await prisma.event.deleteMany(de);
      await prisma.venue.deleteMany(de);
      await prisma.organization.delete({ where: { id: organizationId } });
    }
    await prisma.user.deleteMany({ where: { email: { endsWith: `@${TAG}.test` } } });
    await prisma.$disconnect();
  }, 60_000);

  /** Venta cobrada en efectivo con `cuantos` boletos y una impresora con cajón. */
  async function venta(cuantos = 2, opciones: { muestra?: boolean; sinImpresora?: boolean } = {}) {
    seq += 1;
    const slug = `${TAG}-${RUN}-${seq}`;
    const org = await prisma.organization.create({
      data: { name: slug, slug, email: `${slug}@${TAG}.test`, country: 'MX' },
    });
    orgs.push(org.id);
    const user = await prisma.user.create({
      data: {
        email: `${slug}@${TAG}.test`,
        firstName: 'Comprador',
        lastName: 'De prueba',
        password: 'x',
      },
    });
    const venue = await prisma.venue.create({
      data: {
        organizationId: org.id,
        name: 'Teatro',
        slug,
        address: 'Calle 1',
        city: 'Puebla',
        state: 'Puebla',
        country: 'MX',
        timezone: 'America/Mexico_City',
        totalCapacity: 100,
      },
    });
    const event = await prisma.event.create({
      data: {
        slug,
        organizationId: org.id,
        venueId: venue.id,
        title: 'Función de prueba',
        startsAt: new Date(Date.now() + 86_400_000),
        timezone: 'America/Mexico_City',
        status: 'SCHEDULED',
        totalCapacity: 100,
        esMuestra: opciones.muestra ?? false,
      },
    });
    const offer = await prisma.offer.create({
      data: {
        eventId: event.id,
        name: 'General',
        zone: 'General',
        basePrice: '100.00',
        totalQuantity: 50,
        remainingQuantity: 50,
        startDate: new Date(Date.now() - 86_400_000),
        endDate: new Date(Date.now() + 86_400_000),
      },
    });
    const order = await prisma.order.create({
      data: {
        publicId: `ORD-${slug}`,
        organizationId: org.id,
        eventId: event.id,
        userId: user.id,
        status: 'COMPLETED',
        completedAt: new Date(Date.now() - 60_000),
        buyerEmail: user.email,
        buyerName: 'Comprador',
        subtotal: 100 * cuantos,
        fees: 0,
        taxAmount: 0,
        totalAmount: 100 * cuantos,
        commissionAmount: 0,
        paymentMethod: 'CASH',
        channel: 'TAQUILLA',
        cashierId: 'caja-1',
        expiresAt: new Date(),
        items: {
          create: {
            offerId: offer.id,
            quantity: cuantos,
            unitPrice: 100,
            unitFees: 0,
            subtotal: 100 * cuantos,
          },
        },
      },
      include: { items: true },
    });
    const codigos = Array.from({ length: cuantos }, (_, i) => `BLT-${slug}-${i + 1}`);
    await prisma.ticket.createMany({
      data: codigos.map((code) => ({
        code,
        eventId: event.id,
        offerId: offer.id,
        orderItemId: order.items[0].id,
        status: 'SOLD' as const,
        buyerEmail: user.email,
      })),
    });
    const impresora = opciones.sinImpresora
      ? null
      : await servicio.crear(org.id, 'admin', {
          nombre: 'Caja 1',
          host: '192.168.1.50',
          perfil: 'generica-80',
          ajustes: { cajon: true },
        });
    return { org: org.id, order, codigos, impresora, user };
  }
  const caja = { userId: 'caja-1' };
  const papel = (r: { datos: string | null }) => leerEscPos(Buffer.from(r.datos!, 'base64'));
  const pide = (orderId: string, llave: string, mas = {}) => ({
    llave,
    tipo: 'BOLETOS' as const,
    orderId,
    ...mas,
  });

  it('el original sale una vez; repetir la llave ya impresa no saca otro papel', async () => {
    const v = await venta();
    const r = await servicio.imprimir(v.org, caja, pide(v.order.id, 'a'));
    expect(r).toMatchObject({ copia: 0, boletos: 2, estado: 'PENDIENTE', consultaEstado: true });
    expect(r.impresora).toMatchObject({ host: '192.168.1.50', puerto: 9100 });
    expect(papel(r).qr).toEqual(v.codigos);

    await servicio.resultado(v.org, caja, r.id, { estado: 'IMPRESA' });
    const otra = await servicio.imprimir(v.org, caja, pide(v.order.id, 'a'));
    expect(otra).toMatchObject({ id: r.id, estado: 'IMPRESA', datos: null });

    const nueva = await servicio.imprimir(v.org, caja, pide(v.order.id, 'b'));
    expect(nueva.copia).toBe(1);
    expect(papel(nueva).renglones[0].texto).toContain('REIMPRESI');
  });

  it('si no salió nada, el reintento sigue siendo el original', async () => {
    const v = await venta(1);
    const r = await servicio.imprimir(v.org, caja, pide(v.order.id, 'a'));
    await servicio.resultado(v.org, caja, r.id, { estado: 'FALLO', detalle: 'Sin papel' });
    const [impresora] = await servicio.impresoras(v.org);
    expect(impresora.ultimoError).toBe('Sin papel');

    const mismo = await servicio.imprimir(v.org, caja, pide(v.order.id, 'a'));
    expect(mismo).toMatchObject({ id: r.id, copia: 0, estado: 'PENDIENTE' });
    expect(papel(mismo).qr).toEqual(v.codigos);
    await servicio.resultado(v.org, caja, r.id, { estado: 'FALLO' });
    expect((await servicio.imprimir(v.org, caja, pide(v.order.id, 'b'))).copia).toBe(0);
  });

  it('si entre el fallo y el reintento salió otro papel, el reintento es reimpresión', async () => {
    const v = await venta(1);
    const a = await servicio.imprimir(v.org, caja, pide(v.order.id, 'a'));
    await servicio.resultado(v.org, caja, a.id, { estado: 'FALLO', intento: 1 });
    const b = await servicio.imprimir(v.org, caja, pide(v.order.id, 'b'));
    await servicio.resultado(v.org, caja, b.id, { estado: 'IMPRESA' });
    const otra = await servicio.imprimir(v.org, caja, pide(v.order.id, 'a'));
    expect(otra).toMatchObject({ id: a.id, copia: 1, intento: 2 });
    expect(papel(otra).renglones[0].texto).toContain('REIMPRESI');
    // El aviso del primer intento llega tarde y no tapa el segundo.
    const tarde = await servicio.resultado(v.org, caja, a.id, { estado: 'FALLO', intento: 1 });
    expect(tarde.estado).toBe('PENDIENTE');
  });

  it('si un boleto deja de valer tras el fallo, el reintento saca los demás', async () => {
    const v = await venta(2);
    const r = await servicio.imprimir(v.org, caja, pide(v.order.id, 'a'));
    await servicio.resultado(v.org, caja, r.id, { estado: 'FALLO' });
    await prisma.ticket.update({ where: { code: v.codigos[0] }, data: { status: 'USED' } });
    const otra = await servicio.imprimir(v.org, caja, pide(v.order.id, 'a'));
    expect(papel(otra).qr).toEqual([v.codigos[1]]);
  });

  it('sin nombre, dirección o tipo la impresora no se crea', async () => {
    const v = await venta(1);
    await expect(servicio.crear(v.org, 'admin', {} as never)).rejects.toThrow('Falta el nombre');
    await expect(
      servicio
        .imprimir(v.org, caja, pide(v.order.id, 'a'))
        .then(() => servicio.imprimir(v.org, caja, pide(v.order.id, 'a', { impresoraId: 'otra' })))
    ).rejects.toThrow('otra impresora');
  });

  it('si se cortó a medias, el siguiente papel es reimpresión', async () => {
    const v = await venta(1);
    const r = await servicio.imprimir(v.org, caja, pide(v.order.id, 'a'));
    await servicio.resultado(v.org, caja, r.id, { estado: 'INCIERTA' });
    // Un aviso tardío no cambia lo ya cerrado.
    const tarde = await servicio.resultado(v.org, caja, r.id, { estado: 'FALLO' });
    expect(tarde.estado).toBe('INCIERTA');
    expect((await servicio.imprimir(v.org, caja, pide(v.order.id, 'a'))).datos).toBeNull();
    expect((await servicio.imprimir(v.org, caja, pide(v.order.id, 'b'))).copia).toBe(1);
  });

  it('dos toques a la vez con la misma llave son una impresión; dos teléfonos, un solo original', async () => {
    const v = await venta(1);
    const dos = await Promise.all([
      servicio.imprimir(v.org, caja, pide(v.order.id, 'a')),
      servicio.imprimir(v.org, caja, pide(v.order.id, 'a')),
    ]);
    expect(dos[0].id).toBe(dos[1].id);
    const w = await venta(1);
    const copias = await Promise.all(
      ['x', 'y', 'z'].map((k) => servicio.imprimir(w.org, caja, pide(w.order.id, k)))
    );
    expect(copias.map((c) => c.copia).sort()).toEqual([0, 1, 2]);
  });

  it('un boleto suelto no convierte en reimpresión a los demás', async () => {
    const v = await venta(2);
    await servicio.imprimir(v.org, caja, pide(v.order.id, 'a', { codigos: [v.codigos[0]] }));
    const segundo = await servicio.imprimir(
      v.org,
      caja,
      pide(v.order.id, 'b', { codigos: [v.codigos[1]] })
    );
    expect(segundo).toMatchObject({ copia: 0, boletos: 1 });
    expect(papel(segundo).qr).toEqual([v.codigos[1]]);
    await expect(
      servicio.imprimir(v.org, caja, pide(v.order.id, 'c', { codigos: ['BLT-AJENO'] }))
    ).rejects.toThrow('ya no se puede imprimir');
  });

  it('no imprime lo devuelto, lo de muestra ni lo que ya se regaló', async () => {
    const v = await venta(1);
    await prisma.order.update({ where: { id: v.order.id }, data: { status: 'REFUNDED' } });
    await expect(servicio.imprimir(v.org, caja, pide(v.order.id, 'a'))).rejects.toThrow(
      'no está cobrada'
    );

    const m = await venta(1, { muestra: true });
    await expect(servicio.imprimir(m.org, caja, pide(m.order.id, 'a'))).rejects.toThrow('muestra');

    const t = await venta(2);
    const otro = await prisma.user.create({
      data: {
        email: `otro-${RUN}@${TAG}.test`,
        firstName: 'Otro',
        lastName: 'De prueba',
        password: 'x',
      },
    });
    const regalado = await prisma.ticket.findUniqueOrThrow({ where: { code: t.codigos[0] } });
    await prisma.ticketTransfer.create({
      data: {
        ticketId: regalado.id,
        fromUserId: t.user.id,
        toUserId: otro.id,
        toEmail: otro.email,
        status: 'ACCEPTED',
        acceptedAt: new Date(),
        transferCode: `tk-${RUN}`,
        expiresAt: new Date(Date.now() + 1000),
      },
    });
    const r = await servicio.imprimir(t.org, caja, pide(t.order.id, 'a'));
    expect(papel(r).qr).toEqual([t.codigos[1]]);
  });

  it('si la venta se devolvió entre el fallo y el reintento, ya no sale', async () => {
    const v = await venta(1);
    const r = await servicio.imprimir(v.org, caja, pide(v.order.id, 'a'));
    await servicio.resultado(v.org, caja, r.id, { estado: 'FALLO' });
    await prisma.order.update({ where: { id: v.order.id }, data: { status: 'REFUNDED' } });
    await expect(servicio.imprimir(v.org, caja, pide(v.order.id, 'a'))).rejects.toThrow(
      'no está cobrada'
    );
  });

  it('otra organización, otro cajero o el gerente con venta ajena no llegan', async () => {
    const v = await venta(1);
    const w = await venta(1);
    await expect(servicio.imprimir(w.org, caja, pide(v.order.id, 'a'))).rejects.toThrow(
      'No se encontró esa venta'
    );
    await expect(
      servicio.imprimir(w.org, caja, pide(w.order.id, 'a', { impresoraId: v.impresora!.id }))
    ).rejects.toThrow('ya no está disponible');
    await expect(
      servicio.imprimir(v.org, { userId: 'gerente', soloSusVentas: true }, pide(v.order.id, 'a'))
    ).rejects.toThrow('No se encontró esa venta');
    const r = await servicio.imprimir(v.org, caja, pide(v.order.id, 'a'));
    await expect(
      servicio.resultado(v.org, { userId: 'caja-2' }, r.id, { estado: 'IMPRESA' })
    ).rejects.toThrow('No se encontró');
    await expect(
      servicio.imprimir(v.org, { userId: 'caja-2' }, pide(v.order.id, 'a'))
    ).rejects.toThrow('No se encontró');
    await expect(servicio.editar(w.org, 'x', v.impresora!.id, { nombre: 'Mía' })).rejects.toThrow(
      'No se encontró esa impresora'
    );
  });

  it('recibo: abre el cajón una sola vez y la reimpresión no', async () => {
    const v = await venta(1);
    const recibo = (llave: string) => ({ llave, tipo: 'RECIBO' as const, orderId: v.order.id });
    const r = await servicio.imprimir(v.org, caja, recibo('r1'));
    expect(papel(r).cajon).toBe(1);
    const dos = await servicio.imprimir(v.org, caja, recibo('r2'));
    expect(dos.copia).toBe(1);
    expect(papel(dos).cajon).toBe(0);
    await expect(servicio.imprimir(v.org, caja, pide(v.order.id, 'r1'))).rejects.toThrow(
      'otra impresión'
    );
    expect(await servicio.historial(v.org, caja, v.order.id)).toHaveLength(2);
    const audit = await prisma.auditEvent.findMany({ where: { organizationId: v.org } });
    expect(audit.map((a) => a.action).sort()).toEqual([
      'pos.printed',
      'pos.printer_created',
      'pos.reprinted',
    ]);
  });

  it('impresoras: la primera queda predeterminada y solo hay una; sin ninguna, lo dice', async () => {
    const v = await venta(1, { sinImpresora: true });
    await expect(servicio.imprimir(v.org, caja, pide(v.order.id, 'a'))).rejects.toMatchObject({
      response: { code: 'NO_PRINTER' },
    });
    const alta = (nombre: string, mas = {}) =>
      servicio.crear(v.org, 'admin', { nombre, host: '10.0.0.2', perfil: 'generica-58', ...mas });
    const una = await alta('Una');
    expect(una.predeterminada).toBe(true);
    const dos = await alta('Dos', { predeterminada: true });
    const lista = await servicio.impresoras(v.org);
    expect(lista.filter((i) => i.predeterminada).map((i) => i.id)).toEqual([dos.id]);

    await expect(alta('Mala', { host: 'ejemplo.com' })).rejects.toThrow('red del recinto');
    await expect(alta('Mala', { ajustes: { columnas: 1 } })).rejects.toThrow('columnas');
    const prueba = await servicio.imprimir(v.org, caja, { llave: 'p', tipo: 'PRUEBA' });
    expect(prueba.impresora?.id).toBe(dos.id);
    expect(papel(prueba).qr).toEqual(['PRUEBA']);

    await servicio.editar(v.org, 'admin', dos.id, { activa: false });
    const r = await servicio.imprimir(v.org, caja, pide(v.order.id, 'a'));
    expect(r.impresora?.id).toBe(una.id);
    await servicio.borrar(v.org, 'admin', una.id);
    expect(await servicio.impresoras(v.org)).toHaveLength(1);
  });
});
