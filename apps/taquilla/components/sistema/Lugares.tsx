'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Butacas,
  dineroCorto,
  Glifo,
  Leyenda,
  Plano,
  tonosPorPrecio,
  useTema,
  type ButacaSistema,
  type SeccionPlanoSistema,
  type ZonaPlanoSistema,
} from '@boletera/ui/src/sistema';
import { formatTicketAmount } from '@boletera/ui';
import { armarFamilias, type Familia } from '@/components/v5/venta-helpers';
import { cartelDe, dibujoDeFuncion } from '@/lib/arte-evento';
import { Avance, Avisos, Partes, Pasos, PildoraCaja, type Caja } from './comunes';
import { seVende, useEstadosButaca } from './estados';
import { asientoDe, lineaAsiento, resumenLugares } from './lugares-texto';
import type { ModeloVenta } from './modelo';
import { Vistas } from './Vistas';

type Momento = 'zona' | 'asientos';

type Marco = (clase: string, cuerpo: (caja: Caja) => ReactNode, pie?: ReactNode) => ReactNode;

/** «Palcos primeros · Centro» → «Centro»: el nombre de la zona ya está en el título. */
function seccionCorta(nombre: string, familia: string): string {
  if (!nombre.toLowerCase().startsWith(familia.toLowerCase())) return nombre;
  return nombre.slice(familia.length).replace(/^[\s·\-–]+/, '') || nombre;
}

/** La sección del plano que corresponde a cada zona de venta (misma regla que `PosSeatMap`). */
function ofertaDeSeccion(m: ModeloVenta, sec: { name?: string; slug?: string }) {
  const slug = (sec.slug ?? '').toLowerCase();
  const nombre = (sec.name ?? '').toLowerCase();
  return (
    m.ofertas.find((o) => {
      const z = (o.zone ?? '').toLowerCase();
      return z !== '' && (z === slug || z === nombre);
    }) ?? null
  );
}

const libresDeFamilia = (f: Familia) =>
  f.agotada
    ? 'Agotada'
    : f.libres == null
      ? 'En venta'
      : f.libres < 10
        ? `quedan ${f.libres}`
        : `${f.libres.toLocaleString('es-MX')} libres`;

/** Paso 2: zona y butacas (o cuántos boletos), con la cuenta a la derecha o abajo. */
export function Lugares({ m, marco }: { m: ModeloVenta; marco: Marco }) {
  const { tema } = useTema();
  const familias = useMemo(() => armarFamilias([...m.ofertas]), [m.ofertas]);
  const tonos = useMemo(
    () => tonosPorPrecio(familias.map((f) => ({ id: f.key, precio: f.min }))),
    [familias]
  );
  const familia = familias.find((f) => f.ofertas.some((o) => o.id === m.oferta?.id)) ?? null;

  const [momento, setMomento] = useState<Momento>(() =>
    m.apartados > 0 || familias.length <= 1 || (m.enButacas && m.elegidas.length > 0)
      ? 'asientos'
      : 'zona'
  );
  // Esc o el teclado regresan a la zona.
  useEffect(() => {
    if (m.etapa === 'ZONE') setMomento('zona');
  }, [m.etapa]);
  // Un apartado recuperado tras recargar abre en las butacas.
  const hayApartado = m.apartados > 0;
  useEffect(() => {
    if (hayApartado) setMomento('asientos');
  }, [hayApartado]);

  const { estados, listo, error, reintentar } = useEstadosButaca(m.evento?.id ?? '', m.hayPlano);
  const elegidas = useMemo(() => new Set(m.elegidas), [m.elegidas]);
  const estadoDe = (id: string) =>
    elegidas.has(id)
      ? ('elegida' as const)
      : !listo
        ? ('bloqueada' as const)
        : estados[id] === 'held'
          ? ('apartada' as const)
          : seVende(estados[id])
            ? ('libre' as const)
            : ('vendida' as const);

  const secciones = m.mapData?.sections ?? [];
  const planoSecciones: SeccionPlanoSistema[] = secciones.map((sec, i) => {
    const o = ofertaDeSeccion(m, sec);
    const f = o ? familias.find((x) => x.ofertas.some((y) => y.id === o.id)) : null;
    return {
      id: sec.id ?? sec.name ?? String(i),
      zonaId: f?.key ?? null,
      butacas: (sec.seats ?? []).map((s) => ({
        id: s.id,
        x: s.x,
        y: s.y,
        fila: s.row,
        estado: estadoDe(s.id),
      })),
    };
  });
  const zonas: ZonaPlanoSistema[] = familias.map((f) => ({
    id: f.key,
    nombre: f.nombre,
    precio: f.min,
    tono: tonos.get(f.key) ?? 3,
  }));
  const escenario =
    (m.mapData as { venue?: { stage?: { x: number; y: number; width?: number; depth?: number } } })
      ?.venue?.stage ?? null;

  // Butacas de la zona elegida, por sección si la zona tiene varias (palcos, lados).
  const suyas = secciones.filter((sec) => ofertaDeSeccion(m, sec)?.id === m.oferta?.id);
  const [seccionId, setSeccionId] = useState('');
  const seccion = suyas.find((s) => (s.id ?? s.name) === seccionId) ?? suyas[0] ?? null;
  const butacas: ButacaSistema[] = useMemo(() => {
    const lista = seccion?.seats ?? [];
    const xs = lista.map((s) => s.x);
    const ys = lista.map((s) => s.y);
    const vertical =
      lista.length > 1 &&
      Math.max(...ys) - Math.min(...ys) > (Math.max(...xs) - Math.min(...xs)) * 2;
    return lista.map((s) => {
      const a = asientoDe(s);
      return {
        id: s.id,
        fila: a.fila,
        numero: a.numero,
        orden: vertical ? s.y : s.x,
        estado: 'libre' as const,
      };
    });
  }, [seccion]);
  const butacasConEstado = butacas.map((b) => ({ ...b, estado: estadoDe(b.id) }));

  const elegirFamilia = (f: Familia) => {
    setSeccionId('');
    setMomento('asientos');
    if (m.oferta && f.ofertas.some((o) => o.id === m.oferta!.id)) {
      m.onVerButacas();
      return;
    }
    const primera = f.ofertas.find((o) => o.remainingQuantity !== 0 && o.isAvailable !== false);
    m.onElegirZona((primera ?? f.ofertas[0]!).id);
  };

  const [vista, setVista] = useState<'plano' | '3d' | null>(null);
  // En monitor las filas se desplazan dentro de su tarjeta: la butaca elegida (o la sugerida) queda a la vista.
  const cajaAsientos = useRef<HTMLElement>(null);
  const claveElegidas = m.elegidas.join();
  useEffect(() => {
    const marcoAsientos = cajaAsientos.current;
    const butaca = marcoAsientos?.querySelector<HTMLElement>('.bt.sel');
    if (!marcoAsientos || !butaca || marcoAsientos.scrollHeight <= marcoAsientos.clientHeight)
      return;
    const c = marcoAsientos.getBoundingClientRect();
    const b = butaca.getBoundingClientRect();
    if (b.top < c.top + 80) marcoAsientos.scrollTop -= c.top + 80 - b.top;
    else if (b.bottom > c.bottom - 16) marcoAsientos.scrollTop += b.bottom - c.bottom + 16;
  }, [claveElegidas, seccionId]);
  const [verDescuento, setVerDescuento] = useState(m.descuentoAbierto);

  // ------------------------------------------------------------------ piezas
  const nombreZona = familia
    ? familia.ofertas.length > 1 && m.oferta
      ? (m.oferta.name ?? familia.nombre)
      : familia.nombre
    : (m.oferta?.name ?? m.oferta?.zone ?? 'General');
  const libresZona = familia ? libresDeFamilia(familia) : '';
  const porId = useMemo(() => {
    const out = new Map<string, { id: string; label?: string; row?: string }>();
    for (const sec of m.mapData?.sections ?? []) for (const s of sec.seats ?? []) out.set(s.id, s);
    return out;
  }, [m.mapData]);
  const asientos = m.hayPlano ? m.elegidas.map((id) => porId.get(id) ?? { id }) : [];
  const resumen = [
    `${m.cantidad} ${m.cantidad === 1 ? 'boleto' : 'boletos'}`,
    nombreZona,
    resumenLugares(asientos),
  ]
    .filter(Boolean)
    .join(' · ');
  const total = m.cotizando ? 'Calculando…' : formatTicketAmount(m.total);
  const puedeIr = m.cantidad > 0 && !m.cobrando;
  const cobrarBtn = (clase = '') => (
    <button
      type="button"
      className={`btn pri cobrar ${clase}`}
      disabled={!puedeIr}
      onClick={m.onCobrar}
    >
      Cobrar
    </button>
  );
  const hold = m.reloj ? (
    <p className="hold" role="timer">
      <Glifo nombre="clock-countdown" peso="bold" tam={20} />
      <span>Lugares apartados para esta venta</span>
      <b>{m.reloj}</b>
    </p>
  ) : null;

  // El aviso corto de la venta va en su sitio, junto al total: flotando tapaba el título y los pasos.
  const aviso = m.toast ? (
    <p className="toast-f" role="status">
      {m.toast}
    </p>
  ) : null;

  const zonaLista = (
    <ul className="lista zonas">
      {familias.map((f, i) => (
        <li key={f.key}>
          <button
            type="button"
            className={familia?.key === f.key ? 'zl on' : 'zl'}
            disabled={f.agotada}
            aria-pressed={familia?.key === f.key}
            onClick={() => elegirFamilia(f)}
          >
            <i style={{ background: `var(--z-${tonos.get(f.key) ?? 3})` }} />
            <span className="tx">
              <b className="tt">{f.nombre}</b>
              <span className={f.libres != null && f.libres < 10 ? 'pocas' : undefined}>
                {libresDeFamilia(f)}
              </span>
            </span>
            <b className="pr">
              {f.min !== f.max ? <small>desde </small> : null}
              {dineroCorto(f.min)}
            </b>
            {!m.hayPlano && i < 9 ? <kbd className="tecla">{i + 1}</kbd> : null}
            <span className="ch">
              <Glifo nombre="caret-right" peso="bold" tam={20} />
            </span>
          </button>
        </li>
      ))}
    </ul>
  );

  const boton3D = (texto = '3D') =>
    m.hayPlano ? (
      <button type="button" className="btn lin" onClick={() => setVista('3d')}>
        <Glifo nombre="cube" peso="bold" tam={20} />
        <span>{texto}</span>
      </button>
    ) : null;

  // «Mejor disponible» o cuántos boletos (zona sin plano).
  const contador = (
    <div className="contador" role="group" aria-label="Cantidad de boletos">
      <button
        type="button"
        className="circ"
        aria-label="Quitar un boleto"
        disabled={m.cantidad <= 1}
        onClick={() => m.onCantidad(Math.max(1, m.cantidad - 1))}
      >
        <Glifo nombre="minus" peso="bold" tam={20} />
      </button>
      <output aria-live="polite">{m.cantidad}</output>
      <button
        type="button"
        className="circ"
        aria-label="Agregar un boleto"
        disabled={m.cantidad >= (m.hayPlano ? 20 : 999)}
        onClick={() => m.onCantidad(Math.min(m.hayPlano ? 20 : 999, m.cantidad + 1))}
      >
        <Glifo nombre="plus" peso="bold" tam={20} />
      </button>
    </div>
  );

  const mejor = !m.hayPlano ? null : m.enButacas ? (
    <div className="mejor">
      <span className="sub">Eliges las butacas en el plano.</span>
      <button type="button" className="btn lin" onClick={m.onModo}>
        Mejor disponible
      </button>
    </div>
  ) : (
    <div className="mejor">
      <span className="tx">
        <b className="tt">Mejor disponible</b>
        <span>
          {m.asignan ? (
            <Partes de={`${m.sugerido ? 'Se sugieren' : 'Se asignan'} ${m.asignan}`} />
          ) : (
            'Buscando lugares juntos…'
          )}
        </span>
      </span>
      {contador}
    </div>
  );

  const descuento = (
    <div className="desc">
      {m.tipos.map((t) => {
        const n = m.tipoCant[t.id] ?? 0;
        const contados = Object.values(m.tipoCant).reduce((a, x) => a + x, 0);
        const tope = t.maxPerOrder ?? Infinity;
        return (
          <div className="tipo" key={t.id}>
            <span className="tx">
              <b>{t.name}</b>
              <span>
                −{t.discountPercent} %{t.doorNote ? ` · ${t.doorNote}` : ''}
              </span>
            </span>
            <button
              type="button"
              className="circ"
              aria-label={`Quitar ${t.name}`}
              disabled={n <= 0}
              onClick={() => m.onTipo(t.id, n - 1)}
            >
              <Glifo nombre="minus" peso="bold" tam={20} />
            </button>
            <output>{n}</output>
            <button
              type="button"
              className="circ"
              aria-label={`Agregar ${t.name}`}
              disabled={contados >= m.cantidad || n >= tope}
              onClick={() => m.onTipo(t.id, n + 1)}
            >
              <Glifo nombre="plus" peso="bold" tam={20} />
            </button>
          </div>
        );
      })}
      {m.tipoError ? (
        <p className="aviso mal" role="alert">
          <span>
            <span>{m.tipoError}</span>
          </span>
        </p>
      ) : null}
      {m.descuentoAbierto ? (
        <label className="campo">
          <Glifo nombre="seal-percent" tam={20} />
          <input
            value={m.codigo}
            aria-label="Código de descuento"
            placeholder="Código de descuento"
            autoCapitalize="characters"
            onChange={(e) => m.onCodigo(e.target.value.toUpperCase())}
          />
        </label>
      ) : (
        <button type="button" className="btn lin bloque" onClick={m.onDescuento}>
          Código de descuento (PIN)
        </button>
      )}
    </div>
  );

  const comprador = (
    <div className="comprador">
      <input
        value={m.nombre}
        aria-label="Nombre del comprador"
        placeholder="Nombre"
        autoComplete="off"
        onChange={(e) => m.onNombre(e.target.value)}
      />
      <input
        type="email"
        value={m.correo}
        aria-label="Correo del comprador"
        placeholder="Correo"
        autoComplete="off"
        onChange={(e) => m.onCorreo(e.target.value)}
      />
      <input
        type="tel"
        value={m.telefono}
        aria-label="Teléfono del comprador"
        placeholder="Teléfono"
        autoComplete="off"
        onChange={(e) => m.onTelefono(e.target.value)}
      />
    </div>
  );

  const ops = (
    <ul className="ops">
      <li>
        <button
          type="button"
          className="fila"
          aria-expanded={verDescuento}
          onClick={() => setVerDescuento((v) => !v)}
        >
          <span className="op-i">
            <Glifo nombre="seal-percent" />
          </span>
          <span className="tx">
            <b className="tt">Descuento</b>
            <span>{m.tipos.length ? 'Tipos de comprador o código' : 'Código con PIN'}</span>
          </span>
          <span className="ch">
            <Glifo nombre={verDescuento ? 'caret-down' : 'caret-right'} peso="bold" tam={20} />
          </span>
        </button>
        {verDescuento ? descuento : null}
      </li>
      <li>
        <button
          type="button"
          className="fila"
          aria-expanded={m.compradorAbierto}
          onClick={m.onComprador}
        >
          <span className="op-i">
            <Glifo nombre="user-circle" />
          </span>
          <span className="tx">
            <b className="tt">Datos del comprador</b>
            <span>{m.nombre || m.correo || m.telefono || 'Para mandar boletos'}</span>
          </span>
          <span className="ch">
            <Glifo
              nombre={m.compradorAbierto ? 'caret-down' : 'caret-right'}
              peso="bold"
              tam={20}
            />
          </span>
        </button>
        {m.compradorAbierto ? comprador : null}
      </li>
      {m.hayPlano ? (
        <li>
          <button type="button" className="fila" onClick={() => setVista('plano')}>
            <span className="op-i">
              <Glifo nombre="squares-four" />
            </span>
            <span className="tx">
              <b className="tt">Plano completo</b>
              <span>Niveles, vista y precios</span>
            </span>
            <span className="ch">
              <Glifo nombre="caret-right" peso="bold" tam={20} />
            </span>
          </button>
        </li>
      ) : null}
    </ul>
  );

  const carro = (
    <aside className="card carro" aria-label="Venta en curso">
      <div>
        <h2>
          Venta · {m.cantidad} {m.cantidad === 1 ? 'boleto' : 'boletos'}
        </h2>
        {!m.cotizando && !m.extras.some((x) => x.label === 'Cargo por servicio') ? (
          <p className="sub">Sin cargo por servicio en taquilla</p>
        ) : null}
      </div>
      {m.hayPlano && asientos.length ? (
        <ul className="lineas">
          {asientos.map((a) => (
            <li className="bol" key={a.id}>
              <span className="bq">{asientoDe(a).numero}</span>
              <span className="tx">
                <b className="tt">{lineaAsiento(a)}</b>
                <span>{nombreZona} · General</span>
              </span>
              <b>{formatTicketAmount(m.precio)}</b>
              {m.enButacas ? (
                <button
                  type="button"
                  className="circ quitar"
                  aria-label={`Quitar ${lineaAsiento(a)}`}
                  onClick={() => m.onQuitarButaca(a.id)}
                >
                  <Glifo nombre="x" peso="bold" tam={20} />
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : m.cantidad ? (
        <p className="linea-gral">
          <span>
            {m.cantidad} × {nombreZona}
          </span>
          <b>{formatTicketAmount(m.precio)} c/u</b>
        </p>
      ) : (
        <p className="sub">Toca las butacas para armar la venta.</p>
      )}
      <dl>
        <div>
          <dt>Boletos</dt>
          <dd>{m.cotizando ? '…' : formatTicketAmount(m.subtotal)}</dd>
        </div>
        {m.extras.map((x) => (
          <div key={x.label}>
            <dt>{x.label}</dt>
            <dd>{formatTicketAmount(x.amount)}</dd>
          </div>
        ))}
        <div className="tot">
          <dt>Total</dt>
          <dd aria-live="polite">{total}</dd>
        </div>
      </dl>
      {aviso}
      {hold}
      {cobrarBtn('bloque')}
      {m.ultimaVenta ? <p className="sub ultima">Última venta: {m.ultimaVenta}</p> : null}
      {ops}
    </aside>
  );

  const cuerpo = (caja: Caja) => (
    <>
      <div className="cv">
        <button type="button" className="btn lin" onClick={m.onCambiarFuncion}>
          <Glifo nombre="x" peso="bold" tam={20} />
          <span>Salir</span>
        </button>
        <p className="tt">
          <span>{m.evento?.title}</span>
          <small>{m.evento ? m.cuando(m.evento) : ''}</small>
        </p>
      </div>
      <Avance paso={2} />
      <header className="cab venta">
        <button
          type="button"
          className="circ"
          aria-label="Cambiar de función"
          onClick={m.onCambiarFuncion}
        >
          <Glifo nombre="caret-left" peso="bold" />
        </button>
        <h1>Vender</h1>
        <Pasos paso={2} />
        <div className="acc">
          <PildoraCaja caja={caja} />
        </div>
      </header>
      <Avisos m={m} />
      {m.evento ? (
        <section className="card franja fn">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={cartelDe(m.evento)}
            alt=""
            width={48}
            height={48}
            onError={(e) => (e.currentTarget.src = dibujoDeFuncion(m.evento!))}
          />
          <span className="tx">
            <b className="tt">{m.evento.title}</b>
            <span>{[m.cuando(m.evento), m.evento.venue?.name].filter(Boolean).join(' · ')}</span>
          </span>
          <button type="button" className="btn lin" onClick={m.onCambiarFuncion}>
            Cambiar
          </button>
        </section>
      ) : null}
      {m.ofertas.length === 0 ? (
        <section className="card estado">
          <h2>Sin boletos para taquilla</h2>
          <p>Esta función no tiene boletos para vender en taquilla.</p>
        </section>
      ) : (
        <div className="vd">
          <section className={m.hayPlano ? 'card mapa-v' : 'card mapa-v sin-plano'}>
            <div className="m-titulo">
              <h1 className="solo-tel-t">Elige la zona</h1>
              {boton3D()}
            </div>
            {aviso ? <div className="solo-tel">{aviso}</div> : null}
            {m.hayPlano ? (
              <>
                <div className="m-plano">
                  <Plano
                    modo="zonas"
                    secciones={planoSecciones}
                    zonas={zonas}
                    escenario={escenario}
                    etiqueta={`Plano de ${m.evento?.venue?.name ?? 'la sala'} con precio por zona`}
                    onZona={(id) => {
                      const f = familias.find((x) => x.key === id);
                      if (f && !f.agotada) elegirFamilia(f);
                    }}
                  />
                </div>
                <div className="m-plano-s">
                  <Plano
                    modo="sel"
                    secciones={planoSecciones}
                    zonas={zonas}
                    zonaElegida={familia?.key ?? null}
                    escenario={escenario}
                    etiqueta={`Plano de ${m.evento?.venue?.name ?? 'la sala'} con ${nombreZona} elegida`}
                    onZona={(id) => {
                      const f = familias.find((x) => x.key === id);
                      if (f && !f.agotada) elegirFamilia(f);
                    }}
                  />
                </div>
              </>
            ) : null}
            {zonaLista}
            {m.hayPlano ? <div className="m-3d">{boton3D('Ver en 3D')}</div> : null}
          </section>

          <section className="asientos" aria-label="Lugares" ref={cajaAsientos}>
            {m.hayPlano ? (
              <>
                <h1 className="vh">Elige los asientos en {nombreZona}</h1>
                <section className="card zfila">
                  <button
                    type="button"
                    className="mini-btn"
                    aria-label="Ver el plano completo"
                    onClick={() => setVista('plano')}
                  >
                    <Plano
                      modo="mini"
                      secciones={planoSecciones}
                      zonas={zonas}
                      zonaElegida={familia?.key ?? null}
                      escenario={escenario}
                      etiqueta="Plano"
                    />
                  </button>
                  <span className="tx">
                    <b className="tt">{nombreZona}</b>
                    <span>
                      <Partes de={[dineroCorto(m.precio), libresZona]} />
                    </span>
                  </span>
                  <button
                    type="button"
                    className="btn lin"
                    aria-label="Cambiar zona"
                    onClick={() => setMomento('zona')}
                  >
                    Cambiar
                  </button>
                  {boton3D()}
                </section>
                <div className="zh">
                  <h2>{nombreZona}</h2>
                  <span className="sub">
                    {dineroCorto(m.precio)} · {libresZona}
                  </span>
                </div>
                <div className="asientos-ops">
                  {familia && familia.ofertas.length > 1 ? (
                    <div
                      className="seg secciones"
                      role="group"
                      aria-label={`Secciones de ${familia.nombre}`}
                    >
                      {familia.ofertas.map((o) => (
                        <button
                          key={o.id}
                          type="button"
                          className={o.id === m.oferta?.id ? 'on' : undefined}
                          aria-pressed={o.id === m.oferta?.id}
                          disabled={o.remainingQuantity === 0 || o.isAvailable === false}
                          onClick={() => {
                            if (o.id !== m.oferta?.id) m.onElegirZona(o.id);
                          }}
                        >
                          {seccionCorta(o.name ?? o.zone ?? '', familia.nombre)}
                        </button>
                      ))}
                    </div>
                  ) : null}
                  {suyas.length > 1 ? (
                    <div className="seg secciones" role="group" aria-label="Sección">
                      {suyas.map((s) => (
                        <button
                          key={s.id ?? s.name}
                          type="button"
                          className={s === seccion ? 'on' : undefined}
                          aria-pressed={s === seccion}
                          onClick={() => setSeccionId(s.id ?? s.name ?? '')}
                        >
                          {s.name}
                        </button>
                      ))}
                    </div>
                  ) : null}
                  {mejor}
                </div>
                {m.avisoLugares ? (
                  <div className="aviso" role="alert">
                    <span>
                      <span>{m.avisoLugares}</span>
                    </span>
                    <button type="button" className="btn" onClick={m.onAvisoVisto}>
                      Visto
                    </button>
                  </div>
                ) : null}
                {error && !listo ? (
                  <div className="aviso mal" role="alert">
                    <span>
                      <span>{error}</span>
                    </span>
                    <button type="button" className="btn" onClick={reintentar}>
                      Reintentar
                    </button>
                  </div>
                ) : null}
                <div className="filas-v" aria-busy={!listo}>
                  <Butacas
                    key={seccion?.id ?? seccion?.name ?? ''}
                    butacas={butacasConEstado}
                    onElegir={(id) => m.onButaca(id, m.oferta?.id)}
                  />
                </div>
                <Leyenda apartado={butacasConEstado.some((b) => b.estado === 'apartada')} />
              </>
            ) : (
              <section className="card general">
                <h2>{nombreZona}</h2>
                <p className="sub">
                  {dineroCorto(m.precio)} · {libresZona} · sin butaca numerada
                </p>
                <p className="sub">¿Cuántos boletos? También puedes teclear la cantidad.</p>
                {contador}
              </section>
            )}
            <div className="ops-tel card">{ops}</div>
          </section>
          {carro}
        </div>
      )}
      {vista ? (
        <Vistas modo={vista} m={m} estados={estados} tema={tema} onCerrar={() => setVista(null)} />
      ) : null}
    </>
  );

  const pie = (
    <div className="barra-cobro">
      {aviso ?? <p className="sub">{resumen}</p>}
      <div className="r1">
        <p className="tot">
          <span>Total</span>
          <b aria-live="polite">{total}</b>
        </p>
        {cobrarBtn()}
      </div>
      {hold}
    </div>
  );

  return marco(`p-vender m-${momento}`, cuerpo, pie);
}
