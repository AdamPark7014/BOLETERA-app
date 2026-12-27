import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  AVISO_SIN_RED,
  cifraQueManda,
  claveDeVenta,
  apartadosParaLaCifra,
  borradorDeLaCaja,
  deLaCajaAlVolver,
  formaQueQueda,
  formaReal,
  pagoDelEnsayo,
  puedeAbrirTerminal,
  TARJETA_SIN_RED,
  tarjetaSinSenal,
  totalVigente,
} from './forma-de-cobro.ts';

test('de efectivo a mixto con la hoja abierta: el total de efectivo deja de valer y se pide otro, marcado', () => {
  // La hoja está en efectivo y enseña el total de efectivo.
  const enEfectivo = { forma: 'CASH', total: 450 };
  assert.equal(totalVigente(enEfectivo, 'CASH'), enEfectivo);
  // El cajero toca «Mixto»: ese total no se enseña ni se cobra; el que se pide va marcado y sin partes inventadas.
  assert.equal(totalVigente(enEfectivo, 'MIXED'), null);
  assert.deepEqual(pagoDelEnsayo('CASH'), { paymentMethod: 'CASH' });
  assert.deepEqual(pagoDelEnsayo('MIXED'), { paymentMethod: 'CASH', mixed: true });
  assert.deepEqual(pagoDelEnsayo('CARD'), { paymentMethod: 'CARD' });
});

test('con una parte en $0 ya no es mixto', () => {
  const soloTarjeta = [{ method: 'CARD' as const, amount: 500 }];
  const soloEfectivo = [
    { method: 'CASH' as const, amount: 450 },
    { method: 'CARD' as const, amount: 0 },
  ];
  const dos = [
    { method: 'CASH' as const, amount: 100 },
    { method: 'CARD' as const, amount: 400 },
  ];
  assert.equal(formaReal('MIXED', soloTarjeta), 'CARD');
  assert.equal(formaReal('MIXED', soloEfectivo), 'CASH');
  assert.equal(formaReal('MIXED', dos), 'MIXED');
  assert.deepEqual(pagoDelEnsayo('MIXED', soloTarjeta), {
    paymentMethod: 'CARD',
    paymentParts: soloTarjeta,
  });
  assert.deepEqual(pagoDelEnsayo('MIXED', soloEfectivo), {
    paymentMethod: 'CASH',
    paymentParts: [{ method: 'CASH', amount: 450 }],
  });
  assert.equal('mixed' in pagoDelEnsayo('MIXED', soloEfectivo), false);
  assert.deepEqual(pagoDelEnsayo('MIXED', dos), {
    paymentMethod: 'CASH',
    mixed: true,
    paymentParts: dos,
  });
});

test('una sola forma repetida no es mixto: viaja sin `mixed` y en una sola parte', () => {
  for (const method of ['CASH', 'CARD'] as const) {
    const repetida = [
      { method, amount: 100 },
      { method, amount: 350 },
    ];
    assert.deepEqual(pagoDelEnsayo('MIXED', repetida), {
      paymentMethod: method,
      paymentParts: [{ method, amount: 450 }],
    });
  }
});

test('«Cobrar» con una parte en $0: cambia de forma sin cobrar y el total de esa forma se vuelve a pedir', () => {
  // Lo que arma `splitMixedPayment(500, escrito)` (lib/cash.ts no se carga en node: trae la interfaz).
  const reparto = (cash: number, valid = true) => ({
    valid,
    parts: [
      ...(cash > 0 ? [{ method: 'CASH' as const, amount: cash }] : []),
      ...(cash < 500 ? [{ method: 'CARD' as const, amount: 500 - cash }] : []),
    ],
  });
  const conTotalMixto = { forma: 'MIXED', total: 500 };
  for (const [escrito, queda] of [
    ['0', 'CARD'],
    ['500', 'CASH'],
  ] as const) {
    assert.equal(formaQueQueda('MIXED', escrito, reparto(Number(escrito))), queda);
    assert.equal(totalVigente(conTotalMixto, queda), null);
    // El siguiente ensayo, el de antes de la terminal, va con esa forma y sin marca de mixto.
    assert.deepEqual(pagoDelEnsayo(queda), { paymentMethod: queda });
  }
  assert.equal(formaQueQueda('MIXED', '200', reparto(200)), null);
  assert.equal(formaQueQueda('MIXED', '', reparto(0)), null);
  assert.equal(formaQueQueda('MIXED', '900', reparto(500, false)), null);
  assert.equal(formaQueQueda('CASH', '0', reparto(0)), null);
});

test('en la caja ese cambio sale antes de la terminal', () => {
  const caja = readFileSync(new URL('../app/venta/page.tsx', import.meta.url), 'utf8');
  // En las dos puertas: al confirmar el total (terminal) y en `sell`. Nunca con la terminal ya cobrada.
  const alCongelar = caja.search(
    /const sola =\s+method === 'MIXED' && !intentoRef\.current\?\.terminalCobrada\s+\? formaQueQueda/
  );
  const alCobrar = caja.search(
    /const sola =\s+SISTEMA && !arranque\.intento\.terminalCobrada\s+\? formaQueQueda/
  );
  for (const cambio of [alCongelar, alCobrar]) {
    assert.ok(cambio > 0);
    const hastaSalir = caja.slice(cambio, caja.indexOf('return;', cambio));
    assert.ok(hastaSalir.includes('setMethod(sola);'));
    assert.ok(
      !/sell\(|posCheckout|setConfirm|setCongelada/.test(
        hastaSalir.replace(/showToast\([\s\S]*/, '')
      )
    );
  }
  assert.ok(alCongelar < caja.indexOf('conTope(confirmarTotalDeTerminal, 20_000)'));
  assert.ok(alCobrar < caja.indexOf('const needsCard ='));
});

const lista = {
  conRed: true,
  forma: 'CARD',
  apartados: ['h1', 'h2'],
  lugares: 2,
  butacas: ['A', 'B'],
  ensayo: { total: 540, forma: 'CARD', apartados: 'h1,h2', butacas: 'A,B' },
  total: 540,
};

test('la terminal solo se abre con los lugares de la venta y su ensayo vigente de esa forma', () => {
  assert.equal(puedeAbrirTerminal(lista), true);
  // Abierta sin señal: total estimado, sin apartar ni ensayar; vuelve la señal y se elige tarjeta o mixto.
  assert.equal(puedeAbrirTerminal({ ...lista, apartados: [], ensayo: null, total: 500 }), false);
  assert.equal(puedeAbrirTerminal({ ...lista, ensayo: null }), false);
  // Mixto con el ensayo de efectivo, tarjeta con el de mixto.
  assert.equal(
    puedeAbrirTerminal({ ...lista, forma: 'MIXED', ensayo: { ...lista.ensayo, forma: 'CASH' } }),
    false
  );
  assert.equal(
    puedeAbrirTerminal({ ...lista, ensayo: { ...lista.ensayo, forma: 'MIXED' } }),
    false
  );
  // Ensayo de otro apartado, apartado que no es el de la venta u otro total.
  assert.equal(puedeAbrirTerminal({ ...lista, apartados: ['h1', 'h3'] }), false);
  assert.equal(puedeAbrirTerminal({ ...lista, lugares: 3 }), false);
  assert.equal(puedeAbrirTerminal({ ...lista, total: 500 }), false);
  assert.equal(puedeAbrirTerminal({ ...lista, lugares: 0, apartados: [] }), false);
  // Sin señal no vale ni un ensayo de hace un momento.
  assert.equal(puedeAbrirTerminal({ ...lista, conRed: false }), false);
});

test('pasar de A,B a B,C se detiene antes de la terminal, aunque sean la misma cantidad y los mismos apartados', () => {
  assert.equal(puedeAbrirTerminal({ ...lista, butacas: ['B', 'C'] }), false);
  // El orden no importa; admisión general va sin butacas.
  assert.equal(puedeAbrirTerminal({ ...lista, butacas: ['B', 'A'] }), true);
  assert.equal(
    puedeAbrirTerminal({ ...lista, butacas: [], ensayo: { ...lista.ensayo, butacas: '' } }),
    true
  );
});

test('cambiar butacas, cantidad, forma, tipos o código es otra venta', () => {
  const v = {
    eventId: 'e',
    offerId: 'o',
    forma: 'CARD',
    cantidad: 2,
    butacas: ['A', 'B'],
    tipos: [],
    codigo: '',
  };
  const antes = claveDeVenta(v);
  assert.equal(claveDeVenta({ ...v, butacas: ['B', 'A'] }), antes);
  for (const otra of [
    { ...v, butacas: ['B', 'C'] },
    { ...v, cantidad: 3 },
    { ...v, forma: 'CASH' },
    { ...v, offerId: 'otra' },
    { ...v, tipos: [{ buyerTypeId: 'nino', quantity: 1 }] },
    { ...v, codigo: 'X' },
  ]) {
    assert.notEqual(claveDeVenta(otra), antes);
  }
});

test('si la recotización automática falla, no pisa la cifra ensayada de la misma venta', () => {
  type Cifra = { total: number; apartado?: string; venta?: string };
  const ensayada: Cifra = { total: 540, apartado: 'h1,h2', venta: 'v1' };
  const suelta: Cifra = { total: 500, venta: 'v1' };
  assert.equal(cifraQueManda(ensayada, suelta, 'h1,h2', 'v1'), ensayada);
  assert.equal(cifraQueManda(ensayada, null, 'h1,h2', 'v1'), ensayada);
  // Otro ensayo, otros apartados u otra venta sí la reemplazan.
  const otra: Cifra = { total: 600, apartado: 'h1,h2', venta: 'v1' };
  assert.equal(cifraQueManda(ensayada, otra, 'h1,h2', 'v1'), otra);
  assert.equal(cifraQueManda(ensayada, suelta, 'h3,h4', 'v1'), suelta);
  assert.equal(cifraQueManda(ensayada, suelta, 'h1,h2', 'v2'), suelta);
  assert.equal(cifraQueManda(ensayada, null, '', 'v1'), null);
});

test('sin señal no se cobra con tarjeta ni mixto; el efectivo y lo ya cobrado siguen', () => {
  assert.equal(TARJETA_SIN_RED, false);
  assert.equal(AVISO_SIN_RED, 'Sin conexión: cobra en efectivo o espera la señal');
  const sin = { conRed: false, yaCobrada: false };
  assert.equal(tarjetaSinSenal({ ...sin, forma: 'CARD' }), true);
  assert.equal(tarjetaSinSenal({ ...sin, forma: 'MIXED' }), true);
  assert.equal(tarjetaSinSenal({ ...sin, forma: 'CASH' }), false);
  assert.equal(tarjetaSinSenal({ ...sin, forma: 'COMP' }), false);
  assert.equal(tarjetaSinSenal({ ...sin, forma: 'CARD', yaCobrada: true }), false);
  assert.equal(tarjetaSinSenal({ forma: 'CARD', conRed: true, yaCobrada: false }), false);
});

const leer = (ruta: string) => readFileSync(new URL(ruta, import.meta.url), 'utf8');

test('el bloqueo sin señal y la confirmación de la cifra son solo del sistema único', () => {
  const caja = leer('../app/venta/page.tsx');
  assert.match(caja, /const tarjetaSinRed =\s+SISTEMA &&\s+tarjetaSinSenal\(/);
  assert.match(caja, /const porConfirmarTotal =\s+SISTEMA &&/);
  // `sell` no abre la terminal con el sistema único: es la única otra puerta.
  assert.match(caja, /if \(SISTEMA && needsCard\) \{\s+showToast\([^)]*\);\s+return;/);
  assert.match(caja, /SISTEMA &&\s+tarjetaSinSenal\(\{\s+forma: method === 'MIXED'/);
});

const trozo = (texto: string, desde: string, hasta: string) => {
  const i = texto.indexOf(desde);
  assert.ok(i > 0, desde);
  const j = texto.indexOf(hasta, i);
  assert.ok(j > i, hasta);
  return texto.slice(i, j);
};

test('en la caja se pregunta al confirmar la cifra y justo antes de congelar la venta', () => {
  const caja = leer('../app/venta/page.tsx');
  const cobrar = caja.slice(caja.indexOf('const cobrar = async () => {'));
  assert.ok(cobrar.indexOf('if (porConfirmarTotal) {') > 0);
  assert.ok(cobrar.indexOf('if (porConfirmarTotal) {') < cobrar.indexOf('setConfirmando(true);'));
  assert.ok(cobrar.indexOf('if (porConfirmarTotal) {') < cobrar.indexOf('void sell();'));
  const paso = trozo(caja, 'const congelarParaTerminal = async () => {', 'setCongelada(v);');
  // Confirmar, comparar la cifra, preguntar la puerta, guardar en el aparato: en ese orden y antes de la terminal.
  const orden = [
    'conTope(confirmarTotalDeTerminal',
    'setCambioDeTotal({ antes, ahora: lista.total });',
    'puedeAbrirTerminal({',
    'if (!abierta) {',
    'guardarCongelada(localStorage, v)',
  ].map((t) => paso.indexOf(t));
  assert.ok(
    orden.every((n, k) => n > 0 && (k === 0 || n > orden[k - 1]!)),
    orden.join()
  );
  assert.doesNotMatch(paso, /posCheckout/);
});

test('la puerta compara lo que la pantalla dice vender AHORA con lo ensayado: A,B no autoriza B,C', () => {
  const caja = leer('../app/venta/page.tsx');
  const puerta = trozo(caja, 'const abierta =', 'if (!abierta) {');
  assert.match(puerta, /ventaRef\.current === lista\.venta &&/);
  assert.match(puerta, /apartados: holdRef\.current,/);
  assert.match(puerta, /lugares: cuantosRef\.current,/);
  assert.match(puerta, /butacas: butacasRef\.current,/);
  assert.match(puerta, /butacas: claveDeButacas\(lista\.butacas\),/);
  assert.match(puerta, /apartados: lista\.holds\.join\(\),/);
  assert.match(caja, /butacasRef\.current = butacasDeVenta;/);
  assert.match(caja, /cuantosRef\.current = ticketCount;/);
  // Y el apartado se alarga para cobrar antes de dar la cifra.
  const confirma = trozo(
    caja,
    'const confirmarTotalDeTerminal = async',
    'const congelarParaTerminal'
  );
  assert.match(confirma, /renovarPosHold\(holds, sessionId, true, senal\);/);
  // Al vencer la espera se corta lo de atrás: apartar, ensayar y alargar llevan la señal y ya no tocan la venta.
  assert.match(confirma, /apartarConLlave\(sessionId, senal\)/);
  assert.match(confirma, /\{ signal: senal \}/);
  assert.match(caja, /await createPosHold\(pedido, \{ signal \}\)/);
  assert.match(confirma, /if \(senal\.aborted\) return null;\s+if \(!ensayo\)/);
  assert.match(confirma, /if \(senal\.aborted\) return null;\s+aplicarApartado\(/);
  // Y nunca hay dos confirmaciones a la vez.
  assert.match(caja, /if \(apartandoRef\.current \|\| soltandoRef\.current\) return;/);
  assert.ok(confirma.indexOf('motivoParaNoCobrar(estado)') < confirma.indexOf('setCotizado({'));
});

test('lo cobrado en la terminal se guarda en el aparato antes de enviar nada', () => {
  const caja = leer('../app/venta/page.tsx');
  const hueco = caja.indexOf('// Hueco del pinpad');
  const cobrada = caja.indexOf('intento = conTerminalCobrada(', hueco);
  const guardada = caja.indexOf('fijarIntento(intento);', cobrada);
  const envio = caja.indexOf('await posCheckout(', hueco);
  assert.ok(hueco > 0 && cobrada > hueco && guardada > cobrada && envio > guardada);
  // Sistema único: «Ya cobré» se guarda antes de registrar.
  const pantalla = leer('../components/sistema/CobroTerminal.tsx');
  const ya = trozo(pantalla, 'yaCobre: () => {', 'noPaso: () => {');
  // Si no se puede guardar, se dice y no se envía.
  assert.match(
    ya,
    /!guardarCongelada\(localStorage, v\) \|\|\s+leerCongelada\(localStorage, v\.id\)\?\.estado !== 'COBRADA'\s+\) \{\s+setSinGuardar\(true\);\s+return;/
  );
  assert.ok(ya.indexOf('guardarCongelada(localStorage, v)') < ya.indexOf('void enviar(v);'));
});

test('los tres ensayos mandan las butacas y confirmar deja la venta fija', () => {
  const caja = leer('../app/venta/page.tsx');
  const ensayos = caja.split('ensayarCobro(').slice(1);
  assert.equal(ensayos.length, 3);
  for (const e of ensayos) assert.match(e.slice(0, 500), /seatIds: butacas/);
  // La venta congelada lleva sus apartados; los lugares los guarda el servidor al anotarla.
  assert.match(leer('../lib/venta-de-caja.ts'), /holdIds: v\.cobro\.holdIds,/);
  assert.match(
    caja,
    /apartandoRef\.current = true;\s+setConfirmandoTotal\(true\);\s+await congelarParaTerminal\(\)/
  );
  assert.match(
    caja,
    /const ocupada = \(\) =>\s+SISTEMA && \(apartandoRef\.current \|\| enCursoRef\.current \|\| congeladaRef\.current != null\);/
  );
  assert.match(caja, /if \(ventaRef\.current !== alConfirmar\) \{/);
  for (const manejador of [
    /const onMetodo = \(m: PayMethod\) => \{\s+if \(ocupada\(\)\) return;/,
    /onCantidad: \(n\) => \{\s+if \(!ocupada\(\)\) setQty\(n\);/,
    /if \(apartandoRef\.current \|\| soltandoRef\.current \|\| ocupada\(\)\) return;/,
    /const changeEvent = \(\) => \{\s+if \(ocupada\(\)\) return;/,
    /const cambiarCantidad = useCallback\([^\n]*\{\s+if \(ocupada\(\)\) return;/,
    /const back = useCallback\(\(\) => \{\s+if \(ocupada\(\)\) return;/,
    /run: \(\) => !ocupada\(\) && cambiarForma\('CASH'\),/,
    /run: \(\) => !ocupada\(\) && cambiarForma\('CARD'\),/,
    /SISTEMA \? !ocupada\(\) && cambiarForma\('MIXED'\) : setMethod\('MIXED'\)/,
    /if \(SISTEMA && congelada\) return \[\];/,
  ]) {
    assert.match(caja, manejador);
  }
});

test('la pantalla nueva no pide pasar la tarjeta antes de la última revisión; la de hoy conserva sus textos', () => {
  const nueva = leer('../components/sistema/Cobrar.tsx');
  for (const viejo of [/Pásalo en la terminal/, /Pasa la tarjeta/, /en la terminal y confirma/]) {
    assert.doesNotMatch(nueva, viejo);
  }
  // La orden de cobrar solo está en la pantalla de la venta ya congelada.
  assert.match(nueva, /Primero confirma el total\. Todavía no pases la tarjeta\./);
  assert.doesNotMatch(nueva, /Cobra en la terminal|Teclea esta cifra/);
  assert.match(leer('../components/sistema/CobroTerminal.tsx'), /'Cobra en la terminal'/);
  // La caja de hoy (sin el interruptor) no estrena textos.
  const hoy = leer('../components/v5/CobroV5.tsx') + leer('../components/MixedTenderPanel.tsx');
  assert.doesNotMatch(hoy, /Todavía no pases|Total revisado|después de revisar el total/);
  assert.match(leer('../app/venta/page.tsx'), /\? 'Al confirmar, cobra en la terminal bancaria\.'/);
});

test('la caja pide el total con esas reglas, otra vez al cambiar de forma, y sin partes de sondeo', () => {
  const caja = readFileSync(new URL('../app/venta/page.tsx', import.meta.url), 'utf8');
  assert.ok(caja.includes('...pagoDelEnsayo(method),'));
  assert.ok(caja.includes('totalVigente(cotizado, method)'));
  assert.ok(caja.includes('...pagoDelEnsayo(forma, intent.paymentParts),'));
  assert.ok(!caja.includes('partesDeSondeo'));
});

test('subir la cantidad después de confirmar: suelta lo que apartó la caja y aparta lo de ahora', async () => {
  let apartados: string[] = [];
  let deLaCaja = '';
  let sueltos = 0;
  const confirmar = (lugares: number) =>
    apartadosParaLaCifra({
      actuales: apartados,
      lugares,
      deLaCaja: deLaCaja === apartados.join(),
      soltar: async () => {
        sueltos++;
        apartados = [];
        return true;
      },
      apartar: async () => {
        apartados = Array.from({ length: lugares }, (_, i) => `h${lugares}-${i}`);
        deLaCaja = apartados.join();
        return apartados;
      },
    });
  assert.deepEqual(await confirmar(2), ['h2-0', 'h2-1']);
  assert.deepEqual(await confirmar(2), ['h2-0', 'h2-1']); // misma cantidad: los mismos
  assert.equal(sueltos, 0);
  assert.deepEqual(await confirmar(3), ['h3-0', 'h3-1', 'h3-2']);
  assert.equal(sueltos, 1);
});

test('lo que eligió la persona no se suelta solo, y si no se puede soltar no se aparta encima', async () => {
  const nunca = async (): Promise<string[]> => assert.fail('no debía apartar');
  assert.deepEqual(
    await apartadosParaLaCifra({
      actuales: ['a'],
      lugares: 2,
      deLaCaja: false,
      soltar: async () => assert.fail('no debía soltar'),
      apartar: nunca,
    }),
    ['a']
  );
  assert.equal(
    await apartadosParaLaCifra({
      actuales: ['a'],
      lugares: 2,
      deLaCaja: true,
      soltar: async () => false,
      apartar: nunca,
    }),
    null
  );
});

test('tras recargar, lo que apartó la caja sigue siendo suyo: con otra cantidad se suelta y se aparta', async () => {
  // La caja apartó 2 en admisión general y el borrador se guardó; la página se recarga.
  const borrador = JSON.parse(
    JSON.stringify({ holdIds: ['h1', 'h2'], ...borradorDeLaCaja('h1,h2', ['h1', 'h2']) })
  );
  let deLaCaja = deLaCajaAlVolver(borrador, borrador.holdIds);
  let apartados: string[] = borrador.holdIds;
  let sueltos = 0;
  const nuevos = await apartadosParaLaCifra({
    actuales: apartados,
    lugares: 3,
    deLaCaja: deLaCaja === apartados.join(),
    soltar: async () => {
      sueltos++;
      apartados = [];
      return true;
    },
    apartar: async () => ['n1', 'n2', 'n3'],
  });
  assert.equal(sueltos, 1);
  assert.deepEqual(nuevos, ['n1', 'n2', 'n3']);
  // Lo que eligió la persona (butacas) no lleva marca y no se suelta solo.
  assert.deepEqual(borradorDeLaCaja('', ['a']), {});
  assert.deepEqual(borradorDeLaCaja('h1,h2', ['otro']), {});
  assert.deepEqual(borradorDeLaCaja('', []), {});
  deLaCaja = deLaCajaAlVolver({}, ['a']);
  assert.equal(deLaCaja, '');
});

test('la venta guarda la marca en el borrador y la recupera solo con el apartado vivo', () => {
  const caja = leer('../app/venta/page.tsx');
  assert.match(caja, /\.\.\.borradorDeLaCaja\(apartadoAlCobrarRef\.current, holdIds\),/);
  const recupera = caja.slice(
    caja.indexOf('// Tras recargar la página: se pregunta por lo apartado')
  );
  const vuelve = recupera.indexOf('apartadoAlCobrarRef.current = deLaCajaAlVolver(d, ids);');
  // Después de preguntar al servidor y de salir si el apartado ya no está vivo.
  assert.ok(vuelve > recupera.indexOf('await estadoPosHold(ids,'));
  assert.ok(vuelve > recupera.indexOf("r.tipo === 'VENCIDO'"));
  assert.ok(vuelve > recupera.indexOf('if (vence <= Date.now()) return;'));
  assert.ok(vuelve < recupera.indexOf('setHoldIds(ids);'));
});

test('las butacas de la venta son estables y `sell` se vuelve a armar cuando cambian', () => {
  const caja = leer('../app/venta/page.tsx');
  assert.match(caja, /const butacasDeVenta = useMemo\(/);
  const sell = caja.slice(caja.indexOf('const sell = useCallback('));
  const deps = sell.slice(sell.indexOf('\n  }, ['), sell.indexOf('\n  ]);'));
  assert.match(deps, /\n {4}butacasDeVenta,/);
  assert.match(deps, /\n {4}holdIds,/);
  assert.match(deps, /\n {4}asignadas,/);
  assert.match(deps, /\n {4}hasMap,/);
});

test('confirmar el total usa la regla de los apartados con lo que apartó la caja', () => {
  const caja = leer('../app/venta/page.tsx');
  assert.match(
    caja,
    /apartadosParaLaCifra\(\{\s+actuales: holdRef\.current,\s+lugares: ticketCount,\s+deLaCaja: apartadoAlCobrarRef\.current === holdRef\.current\.join\(\),/
  );
});

test('con el interruptor apagado el botón de Cobrar pide lo mismo que antes', () => {
  const caja = leer('../app/venta/page.tsx');
  assert.match(caja, /\(SISTEMA && formaQueQueda\(method, cashPart, mixed\) !== null\) \|\|/);
});
