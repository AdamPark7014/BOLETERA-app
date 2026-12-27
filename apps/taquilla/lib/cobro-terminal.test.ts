import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  CANDADO_VIVE_MS,
  NO_SE_GUARDO,
  PORQUE_OTRO_CAJERO,
  PREFIJO,
  TOPE_FILAS_DE_CORTE,
  anotada,
  apartadasAlGerente,
  avisoDeTerminal,
  cierreConTerminal,
  borrarCongelada,
  congeladaDeDevolucion,
  conResto,
  congelaLaCaja,
  devolucionDe,
  devuelta,
  devueltasDeCorte,
  efectivoDeTerminal,
  filaDeCorte,
  guardarCongelada,
  leerCongeladas,
  leerFalla,
  leerFallaDeDevolucion,
  listarCongeladas,
  partesDeDevolucion,
  pendientesDelCorte,
  porReintentar,
  porResolverEnCorte,
  porSubirDevolucion,
  puedeAnotar,
  registrar,
  sinBoleto,
  sinSaber,
  soltarRespaldo,
  tomarRespaldo,
  trasConsultar,
  textoDeCorte,
  trasElCorte,
  yaCobrada,
  type Almacen,
  type FallaDeCobro,
  type FilaDelServidor,
  type Puertas,
  type VentaCongelada,
} from './cobro-terminal.ts';

function almacen(): Almacen & { datos: Map<string, string> } {
  const datos = new Map<string, string>();
  return {
    datos,
    getItem: (k) => datos.get(k) ?? null,
    setItem: (k, v) => void datos.set(k, v),
    removeItem: (k) => void datos.delete(k),
    key: (i) => [...datos.keys()][i] ?? null,
    get length() {
      return datos.size;
    },
  };
}

const venta = (id = 'v1', extra: Partial<VentaCongelada> = {}): VentaCongelada => ({
  id,
  estado: 'EN_TERMINAL',
  creada: '2026-12-25T21:00:00.000Z',
  total: 3000,
  tarjeta: 3000,
  moneda: 'MXN',
  forma: 'CARD',
  evento: 'Noche de Boleros',
  lugares: 'Platea · Fila C',
  boletos: 2,
  cobro: {
    clientSaleId: id,
    eventId: 'e',
    offerId: 'o',
    seatIds: ['A', 'B'],
    holdIds: ['h1', 'h2'],
    sessionId: 's',
    terminalId: 't',
    cashierId: 'c1',
  },
  ...extra,
});

test('una llave por venta: dos pestañas no se pisan y lo dañado se ignora', () => {
  const s = almacen();
  assert.ok(guardarCongelada(s, venta('b', { creada: '2026-12-25T21:05:00.000Z' })));
  assert.ok(guardarCongelada(s, venta('a')));
  s.setItem(PREFIJO + 'roto', '{');
  s.setItem('otra-cosa', '1');
  assert.deepEqual(
    listarCongeladas(s).map((v) => v.id),
    ['a', 'b']
  );
  borrarCongelada(s, 'a');
  assert.deepEqual(
    listarCongeladas(s).map((v) => v.id),
    ['b']
  );
  const lleno: Almacen = {
    ...almacen(),
    setItem: () => {
      throw new Error('quota');
    },
  };
  assert.equal(guardarCongelada(lleno, venta()), false);
});

test('la venta queda congelada mientras la tarjeta o el registro no respondan', () => {
  assert.equal(congelaLaCaja(venta()), true);
  assert.equal(congelaLaCaja(yaCobrada(venta())), true);
  assert.equal(congelaLaCaja(anotada(yaCobrada(venta()), '482913', '')!), false);
  assert.equal(congelaLaCaja(sinBoleto(venta(), 'x')), false);
});

test('anotar para el gerente solo sin red o con el registro fallido, y pide referencia o motivo', () => {
  const cobrada = yaCobrada(venta());
  assert.equal(puedeAnotar(venta(), false), false);
  assert.equal(puedeAnotar(cobrada, true), false);
  assert.equal(puedeAnotar(cobrada, false), true);
  assert.equal(puedeAnotar({ ...cobrada, fallo: 'Sin respuesta' }, true), true);

  assert.equal(anotada(cobrada, '  ', ''), null);
  const conRef = anotada(cobrada, ' 482913 ', 'sobra')!;
  assert.equal(conRef.estado, 'PENDIENTE');
  assert.equal(conRef.referencia, '482913');
  assert.equal(conRef.motivo, undefined);
  assert.equal(conRef.paraGerente, false);
  const sinRef = anotada(cobrada, '', 'La terminal no imprimió')!;
  assert.equal(sinRef.paraGerente, true);
  assert.equal(sinRef.motivo, 'La terminal no imprimió');
});

test('«Marcar devuelto» exige la referencia de la devolución', () => {
  const perdida = sinBoleto(yaCobrada(venta()), 'x');
  assert.equal(devuelta(perdida, ' '), null);
  assert.equal(devuelta(venta(), 'D1'), null);
  assert.equal(devuelta(perdida, 'D1')!.referenciaDevolucion, 'D1');
});

test('cada respuesta del registro tiene su salida', () => {
  const de = (f: Partial<FallaDeCobro>) => leerFalla({ mensaje: 'x', ...f }).kind;
  assert.equal(
    de({
      conflicto: { kind: 'TOTAL_CHANGED', expectedTotal: 1, total: 2, currency: 'MXN' },
    }),
    'SIN_BOLETO'
  );
  assert.equal(
    de({ conflicto: { kind: 'ORDER_PENDING', publicId: null, message: null } }),
    'EN_PROCESO'
  );
  assert.equal(
    de({ conflicto: { kind: 'ORDER_FAILED', publicId: null, message: null } }),
    'SIN_BOLETO'
  );
  // El apartado vencido lo resuelve el servidor con la venta anotada: la caja no vuelve a apartar.
  assert.equal(de({ status: 400, mensaje: 'Some holds expired or missing' }), 'NO_SUBIO');
  assert.equal(de({ status: 409, code: 'VENTA_POR_DEVOLVER' }), 'SIN_BOLETO');
  assert.equal(de({ status: 409, code: 'VENTA_ANULADA' }), 'SIN_BOLETO');
  assert.equal(de({ status: 409, code: 'VENTA_DEVUELTA' }), 'DEVUELTA');
  assert.equal(de({ status: 403 }), 'NO_SUBIO');
  assert.equal(de({ status: 500 }), 'NO_SUBIO');
  assert.equal(de({ mensaje: 'Sin conexión' }), 'NO_SUBIO');
});

type Paso = 'ok' | FallaDeCobro;

function puertas(
  respuestas: Paso[],
  extra: Partial<Puertas<string>> = {}
): Puertas<string> & {
  enviados: unknown[];
  anotadas: string[];
  guardadas: VentaCongelada[];
  soltados: string[][];
} {
  const enviados: unknown[] = [];
  const anotadas: string[] = [];
  const guardadas: VentaCongelada[] = [];
  const soltados: string[][] = [];
  return {
    enviados,
    anotadas,
    guardadas,
    soltados,
    anotar: async (v) => void anotadas.push(v.id),
    cobrar: async (cobro) => {
      enviados.push(structuredClone(cobro));
      const r = respuestas.shift();
      if (r === 'ok') return 'orden';
      throw r;
    },
    soltar: async (ids) => void soltados.push(ids),
    falla: (e) => (e instanceof Error ? { mensaje: e.message } : (e as FallaDeCobro)),
    cajero: () => 'c1',
    conRed: () => true,
    guardar: (v) => {
      guardadas.push(v);
      return true;
    },
    ...extra,
  };
}

test('se registra con lo congelado; sin respuesta queda cobrada y se reintenta con la misma clave', async () => {
  const p = puertas([{ mensaje: 'Sin conexión' }, 'ok']);
  const uno = await registrar(yaCobrada(venta()), p);
  assert.equal(uno.kind, 'NO_SUBIO');
  assert.equal(uno.v.estado, 'COBRADA');
  assert.equal(uno.v.fallo, 'Sin conexión');
  const dos = await registrar(uno.v, p);
  assert.equal(dos.kind, 'VENDIDA');
  assert.deepEqual(p.enviados[0], p.enviados[1]);
});

test('se anota antes de cobrar, una sola vez; si anotar falla, el cobro va igual con su clave', async () => {
  const p = puertas([{ mensaje: 'Sin conexión' }, 'ok']);
  const uno = await registrar(yaCobrada(venta()), p);
  assert.equal(uno.v.conocida, true);
  await registrar(uno.v, p);
  assert.deepEqual(p.anotadas, ['v1']);
  assert.equal(p.enviados.length, 2);

  const callado = puertas(['ok'], {
    anotar: async () => {
      throw new Error('Sin conexión');
    },
  });
  assert.equal((await registrar(yaCobrada(venta()), callado)).kind, 'VENDIDA');
  assert.equal((callado.enviados[0] as { clientSaleId: string }).clientSaleId, 'v1');
});

test('una pendiente que no sube sigue pendiente y no vuelve a congelar la caja', async () => {
  const pendiente = anotada(yaCobrada(venta()), '482913', '')!;
  const r = await registrar(pendiente, puertas([{ mensaje: 'Sin conexión' }]));
  assert.equal(r.v.estado, 'PENDIENTE');
  assert.equal(congelaLaCaja(r.v), false);
});

test('una venta cobrada nunca cambia de clave: si el servidor la cerró sin boletos, queda por devolver', async () => {
  const p = puertas([
    { conflicto: { kind: 'ORDER_FAILED', publicId: null, message: null }, mensaje: 'x' },
  ]);
  const r = await registrar(yaCobrada(venta()), p);
  assert.equal(r.kind, 'SIN_BOLETO');
  assert.equal(r.v.cobro.clientSaleId, 'v1');
  assert.equal(p.enviados.length, 1);
  assert.deepEqual(p.soltados, [['h1', 'h2']]);
});

test('con otro cajero no se manda nada y la venta queda para quien la cobró', async () => {
  for (const cajero of ['c2', null]) {
    const p = puertas(['ok'], { cajero: () => cajero });
    const r = await registrar(anotada(yaCobrada(venta()), '482913', '')!, p);
    assert.equal(r.kind, 'NO_SUBIO');
    assert.equal(r.v.estado, 'PENDIENTE');
    assert.equal(r.v.fallo, PORQUE_OTRO_CAJERO);
    assert.equal(p.anotadas.length + p.enviados.length, 0);
  }
});

test('sin respuesta a tiempo se trata como sin red: se puede reintentar o anotar', async () => {
  const p = puertas([], { topeMs: 20, cobrar: () => new Promise<string>(() => undefined) });
  const r = await registrar(yaCobrada(venta()), p);
  assert.equal(r.kind, 'NO_SUBIO');
  assert.equal(r.v.estado, 'COBRADA');
  assert.equal(puedeAnotar(r.v, true), true);
});

test('«Cobrado sin boleto» entra a las devoluciones: tarjeta y, en mixto, el efectivo', () => {
  const solo = devolucionDe(sinBoleto(venta(), 'x'), 'hoy');
  assert.deepEqual([solo.amount, solo.cash, solo.card], [3000, 0, 3000]);
  const mixta = devolucionDe(
    venta('m', {
      forma: 'MIXED',
      tarjeta: 2000,
      efectivo: { importe: 1000, recibido: 1000, cambio: 0 },
    }),
    'hoy'
  );
  assert.deepEqual([mixta.amount, mixta.cash, mixta.card], [3000, 1000, 2000]);
});

test('el corte no cierra con cobros sin resolver y con gerente salen anotados', () => {
  const s = almacen();
  const pendiente = anotada(yaCobrada(venta('p')), '', 'La terminal no imprimió')!;
  const devuelto = devuelta(sinBoleto(venta('d'), 'x'), 'DEV-1')!;
  for (const v of [venta('t'), pendiente, sinBoleto(venta('s'), 'x'), devuelto]) {
    guardarCongelada(s, v);
  }
  const lista = porResolverEnCorte(listarCongeladas(s));
  // Lo devuelto no detiene el corte.
  assert.deepEqual(lista.map((v) => v.id).sort(), ['p', 's', 't']);

  const fila = filaDeCorte(pendiente);
  assert.deepEqual([fila.clientSaleId, fila.total, fila.forma], ['p', 3000, 'CARD']);
  assert.equal(fila.vendedorId, 'c1');
  assert.match(fila.razon, /sin referencia · La terminal no imprimió/);
  assert.match(filaDeCorte(devuelto).razon, /devolución ref\. DEV-1/);

  // Lo dicho en este corte no vuelve a detener el siguiente; solo a las devueltas se les quita el aviso.
  assert.deepEqual(trasElCorte(s, ['p', 's', 't', 'd', 'no-existe']), ['d']);
  assert.deepEqual(porResolverEnCorte(listarCongeladas(s)), []);
  assert.deepEqual(devueltasDeCorte(listarCongeladas(s)), []);
  // Nada se borra: la devuelta se conserva para subirla.
  assert.equal(listarCongeladas(s).length, 4);
});

test('el efectivo de un mixto sin registrar se aparta del cajón', () => {
  const mixta = venta('m', { efectivo: { importe: 500, recibido: 600, cambio: 100 } });
  assert.equal(efectivoDeTerminal([mixta, venta()]), 500);
  assert.equal(efectivoDeTerminal([{ ...mixta, estado: 'DEVUELTA' }]), 0);
});

test('«Marcar devuelto» también vale en una anotada y detiene el reintento', () => {
  const pendiente = anotada(yaCobrada(venta()), '482913', '')!;
  assert.equal(devuelta(pendiente, 'DEV-2')!.estado, 'DEVUELTA');
  assert.equal(devuelta(yaCobrada(venta()), 'DEV-2'), null);
});

test('candado de respaldo: un dueño a la vez, y el abandonado se puede tomar', () => {
  const s = almacen();
  assert.equal(tomarRespaldo(s, 'v1', 'uno', 1_000), true);
  assert.equal(tomarRespaldo(s, 'v1', 'dos', 2_000), false);
  assert.equal(tomarRespaldo(s, 'v1', 'uno', 3_000), true);
  assert.equal(tomarRespaldo(s, 'v1', 'dos', 3_000 + CANDADO_VIVE_MS), true);
  soltarRespaldo(s, 'v1', 'uno');
  assert.equal(tomarRespaldo(s, 'v1', 'uno', 4_000 + CANDADO_VIVE_MS), false);
  soltarRespaldo(s, 'v1', 'dos');
  assert.equal(tomarRespaldo(s, 'v1', 'uno', 4_000 + CANDADO_VIVE_MS), true);
  assert.deepEqual(listarCongeladas(s), []);
  const lleno: Almacen = {
    ...almacen(),
    setItem: () => {
      throw new Error('quota');
    },
  };
  assert.equal(tomarRespaldo(lleno, 'v1', 'uno', 1_000), false);
});

test('lo que no se puede leer no pasa por lista vacía', () => {
  const s = almacen();
  guardarCongelada(s, venta());
  assert.equal(leerCongeladas(s)!.length, 1);
  const falla = () => {
    throw new Error('SecurityError');
  };
  assert.equal(leerCongeladas({ ...s, length: 1, key: falla }), null);
  assert.equal(leerCongeladas({ ...s, length: 1, key: s.key, getItem: falla }), null);
});

const SIN_RED: FallaDeCobro = { mensaje: 'Sin conexión' };

test('un cobro enviado sin respuesta queda en duda: no se marca devuelto hasta preguntar', async () => {
  for (const falla of [SIN_RED, { status: 500, mensaje: 'x' }, { status: 408, mensaje: 'x' }]) {
    const r = await registrar(yaCobrada(venta()), puertas([falla]));
    assert.equal(sinSaber(r.v), true, falla.mensaje);
    const anotadaEnDuda = anotada(r.v, '482913', '')!;
    assert.equal(devuelta(anotadaEnDuda, 'D1'), null);
    assert.equal(devuelta(sinBoleto(r.v, 'x'), 'D1'), null);
    assert.equal(trasConsultar(anotadaEnDuda, 'SOLD'), 'VENDIDA');
    assert.equal(trasConsultar(anotadaEnDuda, 'PENDING'), 'EN_PROCESO');
    const libre = trasConsultar(anotadaEnDuda, 'RELEASE') as VentaCongelada;
    assert.equal(devuelta(libre, 'D1')!.estado, 'DEVUELTA');
  }
});

test('un «no» del servidor no deja duda; una pestaña cerrada a medias sí, aunque luego diga que no', async () => {
  const no: FallaDeCobro = {
    status: 409,
    conflicto: { kind: 'TOTAL_CHANGED', expectedTotal: 1, total: 2, currency: 'MXN' },
    mensaje: 'x',
  };
  const limpia = await registrar(yaCobrada(venta()), puertas([no]));
  assert.equal(limpia.kind, 'SIN_BOLETO');
  assert.equal(sinSaber(limpia.v), false);

  const aMedias = await registrar({ ...yaCobrada(venta()), enVuelo: true }, puertas([no]));
  assert.equal(sinSaber(aMedias.v), true);

  // La orden buscada por su clave y cerrada sin boletos sí resuelve la duda.
  const cerrada = await registrar(
    { ...yaCobrada(venta()), incierta: true },
    puertas([
      {
        status: 409,
        conflicto: { kind: 'ORDER_FAILED', publicId: null, message: null },
        mensaje: 'x',
      },
    ])
  );
  assert.equal(sinSaber(cerrada.v), false);
});

test('queda dicho en el aparato antes de enviar; si no se puede guardar, no se envía', async () => {
  let alEnviar: VentaCongelada | undefined;
  const p = puertas([], {
    cobrar: async () => {
      alEnviar = p.guardadas.at(-1);
      return 'orden';
    },
  });
  await registrar(yaCobrada(venta()), p);
  assert.equal(alEnviar!.enVuelo, true);

  const sinSitio = puertas(['ok'], { guardar: () => false });
  const r = await registrar(yaCobrada(venta()), sinSitio);
  assert.equal(r.kind, 'NO_SUBIO');
  assert.equal(r.v.fallo, NO_SE_GUARDO);
  assert.equal(sinSitio.enviados.length, 0);
  assert.equal(sinSaber(r.v), false);
});

test('sin red no se envía nada ni queda en duda', async () => {
  const p = puertas(['ok'], { conRed: () => false });
  const r = await registrar(yaCobrada(venta()), p);
  assert.equal(r.kind, 'NO_SUBIO');
  assert.equal(p.enviados.length, 0);
  assert.equal(sinSaber(r.v), false);
});

test('al vencer la espera se aborta la petición', async () => {
  let senal: AbortSignal | undefined;
  const colgado = puertas([], {
    topeMs: 20,
    cobrar: (_cobro, s) => {
      senal = s;
      return new Promise<string>(() => undefined);
    },
  });
  await registrar(yaCobrada(venta()), colgado);
  assert.equal(senal!.aborted, true);
});

test('lo que va a session/end: primero la terminal, hasta 200, y dicho si no se pudo leer', () => {
  const lista = [
    anotada(yaCobrada(venta('p')), '482913', '')!,
    sinBoleto(venta('s'), 'x'),
    devuelta(sinBoleto(venta('d'), 'x'), 'D1')!,
    { ...sinBoleto(venta('vieja'), 'x'), enCorte: true },
  ];
  const cola = [{ clientSaleId: 'c1', total: 10 }];
  const envio = cierreConTerminal(lista, cola);
  assert.deepEqual(
    envio.pendientes.map((f) => f.clientSaleId),
    ['p', 's', 'c1']
  );
  assert.equal(envio.sinLeer, false);
  assert.deepEqual(envio.anotadas, ['p', 's']);

  const muchas = Array.from({ length: TOPE_FILAS_DE_CORTE + 5 }, (_, i) => ({
    clientSaleId: `q${i}`,
    total: 1,
  }));
  assert.equal(cierreConTerminal(lista, muchas).pendientes.length, TOPE_FILAS_DE_CORTE);
  assert.equal(cierreConTerminal(null, cola).sinLeer, true);
  assert.equal(cierreConTerminal(lista, null).sinLeer, true);
  // Sin nada de la terminal, va la cola tal cual.
  assert.deepEqual(cierreConTerminal([], cola).pendientes, cola);
});

test('el aviso del corte: cuántos y cuánto, y por dónde se resuelve', () => {
  const dinero = (n: number) => `$${n}`;
  assert.equal(avisoDeTerminal([], dinero, true), null);
  assert.equal(
    avisoDeTerminal([venta()], dinero, true),
    'La terminal tiene 1 cobro sin registrar por $3000. Resuélvelo en Venta.'
  );
  assert.equal(
    avisoDeTerminal([venta(), venta('b')], dinero, false),
    'La terminal tiene 2 cobros sin registrar por $6000. El corte se cierra con el PIN de gerente.'
  );
});

test('el reintento de fondo solo toma las anotadas', () => {
  const lista = [
    venta('t'),
    yaCobrada(venta('c')),
    anotada(yaCobrada(venta('p')), '1', '')!,
    sinBoleto(venta('s'), 'x'),
    devuelta(sinBoleto(venta('d'), 'x'), 'D1')!,
  ];
  assert.deepEqual(
    porReintentar(lista).map((v) => v.id),
    ['p']
  );
});

test('lo que apartó el gerente se sigue avisando, también después del corte, hasta devolverlo', () => {
  const s = sinBoleto(venta('s'), 'x');
  assert.deepEqual(apartadasAlGerente([s]), []);
  assert.deepEqual(apartadasAlGerente([{ ...s, apartadaAlGerente: true }]), [
    devolucionDe(s, 'hoy').id,
  ]);
  assert.deepEqual(apartadasAlGerente([{ ...s, apartadaAlGerente: true, enCorte: true }]), [
    devolucionDe(s, 'hoy').id,
  ]);
  const devuelta_ = { ...s, apartadaAlGerente: true, estado: 'DEVUELTA' as const };
  assert.deepEqual(apartadasAlGerente([devuelta_]), []);
});

test('el corte y la devolución leen lo guardado aunque el interruptor esté apagado', () => {
  const leer = (ruta: string) => readFileSync(new URL(ruta, import.meta.url), 'utf8');
  const corte = leer('../app/corte/page.tsx');
  assert.match(corte, /const deTerminal = useCobrosDeTerminal\(\s*SISTEMA,/);
  assert.doesNotMatch(corte, /SISTEMA (&&|\?) [^\n]*deTerminal/);
  // Del aparato se lee siempre; el interruptor solo decide si además se pregunta al servidor.
  const hook = leer('../components/sistema/corte-terminal.tsx');
  assert.match(hook, /actual = leerCongeladas\(localStorage\);/);
  assert.match(hook, /const turno = conServidor \? getSessionId\(\) : null;/);
  // Lo que el servidor ya cuenta en el esperado no se pide apartar.
  assert.match(corte, /contadas\?\.includes\(v\.cobro\.clientSaleId \?\? v\.id\)/);
  assert.match(leer('../components/PendingRefundScreen.tsx'), /  if \(esDevolucionDeCaja\(/);
});

test('la devolución de un mixto son dos, cada una con su llave; la de tarjeta, una', () => {
  const sola = devuelta(sinBoleto({ ...venta(), devolucionId: 'k' }, 'x'), 'D1')!;
  assert.deepEqual(partesDeDevolucion(sola), [
    { devolucionId: 'k', monto: 3000, delCajon: false, referencia: 'D1' },
  ]);
  const mixta = devuelta(
    sinBoleto(
      venta('m', {
        forma: 'MIXED',
        tarjeta: 2000,
        efectivo: { importe: 1000, recibido: 1000, cambio: 0 },
        devolucionId: 'k',
      }),
      'x'
    ),
    'D2'
  )!;
  const cobro = { cobroEfectivo: 1000, cobroTarjeta: 2000 };
  assert.deepEqual(partesDeDevolucion(mixta), [
    { devolucionId: 'k-efectivo', monto: 1000, delCajon: true, ...cobro },
    { devolucionId: 'k', monto: 2000, delCajon: false, referencia: 'D2', ...cobro },
  ]);
});

test('el efectivo de una venta rechazada se devuelve anotándolo: una sola salida del cajón, sin referencia', () => {
  const v = congeladaDeDevolucion(
    { amount: 500, cash: 500, card: 0, currency: 'MXN', createdAt: '2026-12-26T18:00:00.000Z' },
    {
      cobro: { ...venta('c').cobro, clientSaleId: 'c' },
      evento: 'Función',
      lugares: 'General',
      boletos: 1,
      recibido: 1000,
      cambio: 500,
    }
  );
  assert.deepEqual(
    [v.id, v.estado, v.forma, v.total, v.tarjeta, v.efectivo, v.conocida],
    ['c', 'SIN_BOLETO', 'CASH', 500, 0, { importe: 500, recibido: 1000, cambio: 500 }, true]
  );
  const pendiente = devolucionDe(v, 'hoy');
  assert.deepEqual([pendiente.amount, pendiente.cash, pendiente.card], [500, 500, 0]);
  assert.doesNotMatch(textoDeCorte(v), /sin referencia/);
  const devuelto = devuelta({ ...v, devolucionId: 'k', tarjetaEnEfectivo: true }, '')!;
  assert.deepEqual(partesDeDevolucion(devuelto), [
    { devolucionId: 'k', monto: 500, delCajon: true },
  ]);
  // Si el servidor dice que aún falta una parte, sigue siendo efectivo.
  const resto = conResto(v, 200);
  assert.deepEqual([resto.total, resto.tarjeta, devolucionDe(resto, 'hoy').cash], [200, 0, 200]);
});

test('la tarjeta de una venta rechazada también se anota: con su referencia y sin tocar el cajón', () => {
  const v = congeladaDeDevolucion(
    { amount: 500, cash: 0, card: 500, currency: 'MXN', createdAt: '2026-12-26T18:00:00.000Z' },
    { cobro: { ...venta('c').cobro, clientSaleId: 'c' }, evento: 'F', lugares: 'G', boletos: 1 }
  );
  assert.deepEqual([v.forma, v.tarjeta, v.efectivo], ['CARD', 500, undefined]);
  const pendiente = devolucionDe(v, 'hoy');
  assert.deepEqual([pendiente.cash, pendiente.card], [0, 500]);
  const devuelto = devuelta({ ...v, devolucionId: 'k' }, 'REF-1')!;
  assert.deepEqual(partesDeDevolucion(devuelto), [
    { devolucionId: 'k', monto: 500, delCajon: false, referencia: 'REF-1' },
  ]);
});

test('una venta en efectivo que el corte trae del servidor se asienta por su total', () => {
  const [fila] = pendientesDelCorte(
    [],
    [
      {
        clientSaleId: 'z',
        estado: 'POR_DEVOLVER',
        monto: 300,
        porDevolver: 300,
        moneda: 'MXN',
        forma: 'CASH',
        referencia: null,
        motivo: null,
        terminalId: 't',
        sessionId: 's',
        cashierId: 'c',
        creada: '2026-12-26T18:00:00.000Z',
      },
    ]
  );
  assert.deepEqual(
    partesDeDevolucion(fila!).map((p) => [p.monto, p.delCajon]),
    [[300, true]]
  );
  assert.equal(devolucionDe(fila!, 'hoy').cash, 300);
});

test('tarjeta devuelta en efectivo: no pide referencia, sale del cajón y se sube para que se registre', () => {
  const v = devuelta(
    sinBoleto({ ...venta(), devolucionId: 'k', tarjetaEnEfectivo: true }, 'x'),
    ''
  )!;
  assert.equal(v.estado, 'DEVUELTA');
  assert.equal(v.referenciaDevolucion, undefined);
  assert.equal(partesDeDevolucion(v)[0].delCajon, true);
  assert.deepEqual(
    porSubirDevolucion([v]).map((x) => x.id),
    [v.id]
  );
  // Ya subida y «por registrar», no se vuelve a mandar.
  assert.deepEqual(porSubirDevolucion([{ ...v, porRegistrar: true }]), []);
  assert.match(filaDeCorte(v).razon, /devuelta en efectivo del cajón/);
  const conTerminal = devuelta(sinBoleto(venta('t'), 'x'), 'D1')!;
  assert.deepEqual(
    porSubirDevolucion([conTerminal]).map((x) => x.id),
    ['t']
  );
});

test('lo que el servidor aún tiene por devolver queda con esa cifra y sin la llave usada', () => {
  const mixta = venta('m', {
    forma: 'MIXED',
    tarjeta: 2000,
    efectivo: { importe: 1000, recibido: 1000, cambio: 0 },
    devolucionId: 'k',
    referenciaDevolucion: 'D1',
  });
  // El efectivo sale primero: lo que falta es de la tarjeta.
  const falta = conResto(mixta, 2000);
  assert.deepEqual(
    [falta.estado, falta.total, falta.tarjeta, falta.efectivo, falta.devolucionId],
    ['SIN_BOLETO', 2000, 2000, undefined, undefined]
  );
  assert.equal(conResto(venta(), 100).total, 100);

  const fila: FilaDelServidor = {
    clientSaleId: 'v1',
    estado: 'POR_DEVOLVER',
    monto: 3000,
    porDevolver: 100,
    moneda: 'MXN',
    forma: 'CARD',
    referencia: null,
    motivo: null,
    terminalId: 't',
    sessionId: 's',
    cashierId: 'c1',
    creada: '2026-12-25T21:00:00.000Z',
  };
  assert.equal(pendientesDelCorte([sinBoleto(venta(), 'x')], [fila])[0].total, 100);
  assert.equal(pendientesDelCorte([], [fila])[0].total, 100);
  const sinCifra = pendientesDelCorte([], [{ ...fila, monto: null, porDevolver: null }])[0];
  assert.equal(sinCifra.porConfirmar, true);
  // Una sin registrar trae cero por devolver: se enseña lo cobrado.
  const abierta = { ...fila, estado: 'SIN_REGISTRAR' as const, porDevolver: 0 };
  assert.equal(pendientesDelCorte([], [abierta])[0].total, 3000);
});

test('lo devuelto por registrar detiene el corte, no se vuelve a pedir ni se aparta del cajón', () => {
  const fila: FilaDelServidor = {
    clientSaleId: 'v1',
    estado: 'POR_DEVOLVER',
    monto: 3000,
    porDevolver: 0,
    porRegistrar: 3000,
    moneda: 'MXN',
    forma: 'MIXED',
    referencia: null,
    motivo: null,
    terminalId: 't',
    sessionId: 's',
    cashierId: 'c1',
    creada: '2026-12-25T21:00:00.000Z',
  };
  const mixta = venta('v1', { efectivo: { importe: 1000, recibido: 1000, cambio: 0 } });
  for (const lista of [
    pendientesDelCorte([], [fila]),
    pendientesDelCorte([{ ...mixta, estado: 'DEVUELTA', porRegistrar: true }], [fila]),
  ]) {
    assert.deepEqual(
      [lista.length, lista[0].total, lista[0].porRegistrar, lista[0].yaDevuelta],
      [1, 3000, true, true]
    );
    assert.equal(efectivoDeTerminal(lista), 0);
    assert.doesNotMatch(textoDeCorte(lista[0]), /por devolver/);
  }
  // La que no se pudo subir también detiene el corte, para que la registre un gerente.
  const sinSubida = pendientesDelCorte([{ ...mixta, estado: 'DEVUELTA' }], []);
  assert.deepEqual([sinSubida.length, sinSubida[0].porRegistrar], [1, false]);
  assert.deepEqual(pendientesDelCorte([{ ...mixta, estado: 'DEVUELTA', subida: true }], []), []);
});

test('lo que contesta el servidor al devolver', () => {
  const de = (f: Partial<FallaDeCobro>) => leerFallaDeDevolucion({ mensaje: 'x', ...f });
  assert.equal(de({ status: 403, code: 'PIN_REQUERIDO' }), 'PIDE_PIN');
  assert.equal(de({ status: 400, code: 'MOTIVO_REQUERIDO' }), 'PIDE_PIN');
  assert.equal(de({ status: 409, code: 'TRANSICION_INVALIDA' }), 'VENDIDA');
  assert.equal(de({ status: 409, code: 'SALE_SYNCING' }), 'EN_PROCESO');
  assert.equal(de({ status: 409, code: 'DEVOLUCION_DISTINTA' }), 'RECHAZADA');
  assert.equal(de({ status: 409, code: 'REEMBOLSO_EN_CURSO' }), 'RECHAZADA');
  assert.equal(de({ status: 500 }), 'SIN_RED');
  assert.equal(de({ status: 404 }), 'SIN_RED');
});

test('un cobro que el servidor nunca guardó se anota al devolver, y toda devolución de la caja nueva queda anotada', () => {
  const v = congeladaDeDevolucion(
    { amount: 900, cash: 0, card: 900, currency: 'MXN', createdAt: '2026-12-27T07:00:00.000Z' },
    {
      cobro: { ...venta('t').cobro, clientSaleId: 't' },
      evento: 'Venta anterior',
      lugares: 'Venta sin registrar',
      boletos: 0,
      conocida: false,
    }
  );
  assert.deepEqual([v.estado, v.forma, v.tarjeta, v.conocida], ['SIN_BOLETO', 'CARD', 900, false]);
  // Detiene el corte aunque el servidor no la tenga.
  assert.deepEqual(
    pendientesDelCorte([v], []).map((x) => x.id),
    ['t']
  );
  const caja = readFileSync(new URL('../app/venta/page.tsx', import.meta.url), 'utf8');
  const sueltas = [...caja.matchAll(/^.*\baddRefund\(.*$/gm)].map((m) => m[0].trim());
  assert.deepEqual(sueltas, [
    'addRefund(devolucionDe(v, devolucion.createdAt));',
    'addRefund(devolucion);',
    'addRefund(devolucion);',
    '} else addRefund(devolucion);',
    '} else addRefund(plan.refund);',
    '} else addRefund(devolucion);',
  ]);
});
