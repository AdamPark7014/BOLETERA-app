'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  canalDe,
  conteos,
  grupos,
  LETRAS_MOTIVO,
  lugaresDe,
  MOTIVOS_APARTAR,
  MOTIVOS_BLOQUEAR,
  nombreCategoria,
  numeros,
  origenDe,
  quienEs,
  reloj,
  resumir,
  ubicacion,
  type EstadoLugar,
  type GrupoApartado,
  type Lugar,
  type Resumen,
} from './estado';
import { PlanoSvg } from './PlanoSvg';
import type { AccionesPlano, DatosPlano, GeometriaPlano, MotivoPlano } from './tipos';
import { usePlano } from './usePlano';
import s from './plano.module.scss';

type Hoja = 'apartar' | 'soltar' | 'bloquear' | 'desbloquear' | 'duracion' | 'lista';

const LEYENDA: Array<{
  estado: 'libre' | 'vendido' | 'linea' | 'taquilla' | 'bloqueo';
  largo: string;
  corto: string;
}> = [
  { estado: 'libre', largo: 'Libres', corto: 'Libres' },
  { estado: 'vendido', largo: 'Vendidos', corto: 'Vendidos' },
  { estado: 'linea', largo: 'Apartados en línea', corto: 'En línea' },
  { estado: 'taquilla', largo: 'Taquilla y staff', corto: 'Taquilla' },
  { estado: 'bloqueo', largo: 'Bloqueados', corto: 'Bloqueo' },
];

const DURACIONES = [
  { minutos: 15, texto: '15 min' },
  { minutos: 60, texto: '1 h' },
  { minutos: 240, texto: '4 h' },
  { minutos: 1440, texto: '24 h' },
];

const pesos = (n: number) =>
  n.toLocaleString('es-MX', {
    style: 'currency',
    currency: 'MXN',
    maximumFractionDigits: n % 1 ? 2 : 0,
  });
const hora = (ms: number) =>
  new Date(ms).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', hour12: false });
const lugares_ = (n: number) => `${n} ${n === 1 ? 'lugar' : 'lugares'}`;
const juntar = (...clases: Array<string | false | undefined>) => clases.filter(Boolean).join(' ');

function mensajeDe(error: unknown): string {
  const e = error as { userMessage?: string; message?: string; body?: unknown };
  const cuerpo = e?.body as { message?: unknown } | undefined;
  if (typeof cuerpo?.message === 'string') return cuerpo.message;
  const crudo = e?.userMessage || e?.message || '';
  if (/sin conexi|failed to fetch|networkerror|load failed/i.test(crudo))
    return 'Sin conexión: no se hizo el cambio.';
  return e?.userMessage || e?.message || 'No se pudo completar. Inténtalo de nuevo.';
}

export function PlanoApartados({
  clave,
  cargarGeometria,
  cargarDatos,
  acciones,
  hrefBitacora,
  enVivoAfuera,
  butacaMin,
}: {
  /** Cambia la función: vuelve a cargar todo. */
  clave: string;
  cargarGeometria: () => Promise<GeometriaPlano>;
  cargarDatos: () => Promise<DatosPlano>;
  acciones: AccionesPlano;
  hrefBitacora?: string;
  /** El marco de la app ya dice «En vivo»: aquí solo se avisa lo que no sea normal. */
  enVivoAfuera?: boolean;
  /** Lado mínimo de una butaca con la zona abierta, en px (44 si no se dice). */
  butacaMin?: number;
}) {
  const plano = usePlano({ clave, cargarGeometria, cargarDatos });
  const { datos, geometria, desfase, sinConexion } = plano;

  const [ahora, setAhora] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setAhora(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  const servidor = ahora + desfase;

  const [zona, setZona] = useState<string | null>(null);
  const [filtro, setFiltro] = useState<EstadoLugar | null>(null);
  const [seleccion, setSeleccion] = useState<Set<string>>(() => new Set());
  const [varios, setVarios] = useState(false);
  /** La butaca que se tocó: titula el detalle aunque se hayan elegido las de su grupo. */
  const [foco, setFoco] = useState<string | null>(null);
  const [hoja, setHoja] = useState<Hoja | null>(null);
  const [aviso, setAviso] = useState<{ mal: boolean; texto: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);
  useEffect(() => {
    if (!aviso || aviso.mal) return;
    const id = window.setTimeout(() => setAviso(null), 6000);
    return () => window.clearTimeout(id);
  }, [aviso]);

  // En teléfono la hoja no debe tapar la butaca que se tocó.
  const raiz = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!foco || !seleccion.has(foco) || window.innerWidth >= 1100) return;
    const id = window.requestAnimationFrame(() => asomar(raiz.current, foco));
    return () => window.cancelAnimationFrame(id);
  }, [foco, seleccion]);

  const lugares = useMemo(
    () => (datos && geometria ? lugaresDe(geometria, datos) : []),
    [datos, geometria]
  );
  const cuenta = useMemo(() => conteos(lugares), [lugares]);
  const porVencer = useMemo(() => grupos(lugares), [lugares]);
  const elegidos = useMemo(() => lugares.filter((l) => seleccion.has(l.id)), [lugares, seleccion]);
  const resumen = useMemo(() => resumir(elegidos), [elegidos]);

  const zonas = useMemo(() => {
    if (!geometria || !datos) return [];
    const precios = new Map<string, number>();
    for (const o of datos.offers) {
      const clave_ = o.zone.toLocaleLowerCase('es-MX');
      precios.set(clave_, Math.min(o.price, precios.get(clave_) ?? Infinity));
    }
    return geometria.secciones
      .filter((sec) => lugares.some((l) => l.seccionId === sec.id))
      .map((sec) => {
        const precio =
          precios.get((sec.zona ?? '').toLocaleLowerCase('es-MX')) ??
          precios.get(sec.nombre.toLocaleLowerCase('es-MX'));
        return { nombre: sec.nombre, precio: precio == null ? '' : pesos(precio) };
      })
      .filter((z, i, todas) => todas.findIndex((o) => o.nombre === z.nombre) === i);
  }, [geometria, datos, lugares]);
  const precioDe = useMemo(() => new Map(zonas.map((z) => [z.nombre, z.precio])), [zonas]);
  // Con una sola zona no hay nada que elegir: se abre de una vez.
  const zonaAbierta = zona ?? (zonas.length === 1 ? zonas[0]!.nombre : null);

  const acceso = datos?.access ?? 'read';
  const bloqueado = sinConexion || acceso === 'read' || ocupado;
  const administra = acceso === 'manage';

  function cerrar() {
    setSeleccion(new Set());
    setHoja(null);
  }

  /** Otra zona empieza limpia: no se arrastran elegidos que ya no se ven (se bloquearían sin saber cuáles). */
  function abrirZona(nueva: string | null) {
    if (nueva !== zonaAbierta) cerrar();
    setZona(nueva);
  }

  function tocar(id: string) {
    setHoja(null);
    setAviso(null);
    if (!lugares.some((l) => l.id === id)) return;
    setFoco(id);
    setSeleccion((actual) => {
      if (varios) {
        const nueva = new Set(actual);
        if (nueva.has(id)) nueva.delete(id);
        else nueva.add(id);
        return nueva;
      }
      if (actual.has(id) && actual.size === 1) return new Set();
      const grupo = porVencer.find((g) => g.lugares.some((l) => l.id === id));
      return new Set(grupo ? grupo.lugares.map((l) => l.id) : [id]);
    });
  }

  function verGrupo(g: GrupoApartado) {
    setHoja(null);
    setFoco(g.lugares[0]!.id);
    setZona(g.lugares[0]!.zona || null);
    setSeleccion(new Set(g.lugares.map((l) => l.id)));
  }

  async function ejecutar(accion: () => Promise<string>) {
    setOcupado(true);
    setAviso(null);
    try {
      const texto = await accion();
      setAviso({ mal: false, texto });
      cerrar();
      setVarios(false);
    } catch (error) {
      const vence = (error as { body?: { venceEn?: string } })?.body?.venceEn;
      setAviso({
        mal: true,
        texto: vence
          ? `${mensajeDe(error)} Vence a las ${hora(Date.parse(vence))}.`
          : mensajeDe(error),
      });
      setHoja(null);
    } finally {
      setOcupado(false);
      void plano.recargar();
    }
  }

  const soltarYa = (motivo: MotivoPlano) =>
    ejecutar(() =>
      acciones.soltar(
        {
          holdIds: resumen.soltables.map((l) => l.apartado!.id),
          seatIds: resumen.soltables.map((l) => l.id),
        },
        motivo
      )
    );

  if (!datos || !geometria) {
    return (
      <div className={s.raiz}>
        {plano.error ? (
          <div className={s.nota} role="alert">
            <h3>No se pudo abrir el plano</h3>
            <p>{mensajeDe(plano.error)}</p>
            <button type="button" className={juntar(s.btn, s.pri)} onClick={plano.reintentar}>
              Reintentar
            </button>
          </div>
        ) : (
          <div className={s.cargando} role="status" aria-label="Cargando plano" />
        )}
      </div>
    );
  }

  const sinPlano = !lugares.length;
  const estadoVivo = sinConexion ? 'Sin conexión' : acceso === 'read' ? 'Solo lectura' : 'En vivo';

  const cabecera = (titulo: string, detalle: string, conCierre = true) => (
    <header className={s.tituloHoja}>
      <div>
        <h2>{titulo}</h2>
        <p>{detalle}</p>
      </div>
      {conCierre ? (
        <button type="button" className={s.cerrar} aria-label="Cerrar" onClick={cerrar}>
          ×
        </button>
      ) : null}
    </header>
  );

  const soloLectura =
    acceso === 'read' ? (
      <p className={s.avisoGris}>
        Tu perfil es de solo lectura. Para apartar o soltar, pide acceso a un administrador.
      </p>
    ) : null;

  const botonSoltar = (r: Resumen) => {
    const n = r.soltables.length;
    if (r.pagando.length && !n) {
      const vence = Math.max(...r.pagando.map((l) => Date.parse(l.apartado!.expiresAt)));
      return (
        <button type="button" className={s.btn} disabled data-testid="esta-pagando">
          Está pagando · vence {hora(vence)}
        </button>
      );
    }
    if (!r.apartados.length) return null;
    return (
      <button
        type="button"
        className={juntar(s.btn, s.peligro)}
        disabled={bloqueado || !n}
        onClick={() => setHoja('soltar')}
      >
        {n > 1
          ? `Soltar ${lugares_(n)}`
          : n === 1
            ? r.total > 1
              ? 'Soltar 1'
              : 'Soltar este lugar'
            : 'Soltar'}
      </button>
    );
  };

  const detalle = (lugar: Lugar, juntos: Lugar[]) => {
    const a = lugar.apartado;
    const b = lugar.bloqueo;
    const titulo = `${lugar.zona} · Fila ${lugar.fila}, asiento ${lugar.numero}`;
    const clase = a
      ? 'Apartado temporal'
      : lugar.estado === 'libre'
        ? 'Libre'
        : lugar.estado === 'bloqueo'
          ? 'Fuera de la venta'
          : lugar.estado === 'vendido'
            ? 'Vendido'
            : 'En proceso de compra';
    const fila = lugares.filter((l) => l.seccionId === lugar.seccionId && l.fila === lugar.fila);
    const elegirFila = (
      <button
        type="button"
        className={s.btn}
        onClick={() => {
          setVarios(true);
          setSeleccion(new Set(fila.filter((l) => l.estado !== 'fuera').map((l) => l.id)));
        }}
      >
        Elegir los {fila.length} de la fila
      </button>
    );
    const r = resumir(juntos);
    let cuerpo: ReactNode;
    if (a) {
      const falta = Date.parse(a.expiresAt) - servidor;
      const dura = Date.parse(a.expiresAt) - Date.parse(a.createdAt);
      const otros = juntos.filter((l) => l.id !== lugar.id);
      cuerpo = (
        <>
          <div className={juntar(s.tarjeta, a.kind === 'online' ? s.enLinea : s.enTaquilla)}>
            <div className={s.renglon}>
              <b>
                <i className={juntar(s.muestra, s[lugar.estado])} />
                {a.paying
                  ? 'Está pagando'
                  : a.kind === 'online'
                    ? 'Apartado en línea'
                    : 'Apartado por el personal'}
              </b>
              <span className={s.reloj}>{reloj(falta)}</span>
            </div>
            <div className={s.avance}>
              <i style={{ width: `${Math.max(0, Math.min(100, (falta / dura) * 100))}%` }} />
            </div>
            <small>
              Apartado {hora(Date.parse(a.createdAt))} · vence {hora(Date.parse(a.expiresAt))}
            </small>
          </div>
          <dl className={s.datos}>
            <div>
              <dt>Canal</dt>
              <dd>{canalDe(a)}</dd>
            </div>
            <div>
              <dt>Quién</dt>
              <dd>
                {acceso === 'read'
                  ? 'Visible para quien opera'
                  : a.kind === 'online'
                    ? quienEs(a)
                    : (a.who ?? quienEs(a))}
              </dd>
            </div>
            {otros.length ? (
              <div>
                <dt>Junto con</dt>
                <dd>
                  {otros.length > 3
                    ? `${otros.length} lugares más`
                    : `${lugar.fila} ${numeros(otros.map((l) => l.numero))}`}
                </dd>
              </div>
            ) : null}
          </dl>
          {soloLectura}
          {acceso === 'box' && !a.mine ? (
            <p className={s.avisoGris}>
              No es tuyo: lo suelta quien lo apartó o administración, o vuelve solo a la venta al
              vencer.
            </p>
          ) : null}
          <div className={s.acciones}>{botonSoltar(r)}</div>
          {r.pagando.length ? (
            <p className={s.ayuda}>Con un pago en camino nadie lo suelta.</p>
          ) : null}
        </>
      );
    } else if (lugar.estado === 'bloqueo') {
      cuerpo = (
        <>
          <div className={s.tarjeta}>
            <div className={s.renglon}>
              <b>
                <i className={juntar(s.muestra, s.bloqueo)} />
                Bloqueado{b ? ` · ${nombreCategoria(b.category)}` : ''}
              </b>
              <small>No vence</small>
            </div>
          </div>
          {b && (b.label || b.reason || b.by) ? (
            <dl className={s.datos}>
              {b.label ? (
                <div>
                  <dt>Etiqueta</dt>
                  <dd>{b.label}</dd>
                </div>
              ) : null}
              {b.reason ? (
                <div>
                  <dt>Motivo</dt>
                  <dd>{b.reason}</dd>
                </div>
              ) : null}
              {b.by ? (
                <div>
                  <dt>Bloqueó</dt>
                  <dd>{b.by}</dd>
                </div>
              ) : null}
            </dl>
          ) : null}
          {soloLectura}
          <div className={s.acciones}>
            {administra && acciones.desbloquear ? (
              <button
                type="button"
                className={juntar(s.btn, s.pri)}
                disabled={bloqueado}
                onClick={() => setHoja('desbloquear')}
              >
                Desbloquear este lugar
              </button>
            ) : null}
            {administra ? elegirFila : null}
          </div>
        </>
      );
    } else if (lugar.estado === 'libre') {
      cuerpo = (
        <>
          {soloLectura}
          {acceso === 'box' ? (
            <p className={s.avisoGris}>Para venderlo, usa la pantalla de venta.</p>
          ) : null}
          <div className={s.acciones}>
            {acciones.apartar ? (
              <button
                type="button"
                className={juntar(s.btn, s.pri)}
                disabled={bloqueado}
                onClick={() => setHoja('apartar')}
              >
                Apartar este lugar
              </button>
            ) : null}
            {acciones.bloquear ? (
              <button
                type="button"
                className={s.btn}
                disabled={bloqueado}
                onClick={() => setHoja('bloquear')}
              >
                Bloquear
              </button>
            ) : null}
            {administra ? elegirFila : null}
          </div>
        </>
      );
    } else {
      cuerpo = <p className={s.avisoGris}>Este lugar no se toca desde aquí.</p>;
    }
    return (
      <>
        {cabecera(titulo, [precioDe.get(lugar.zona), clase].filter(Boolean).join(' · '))}
        {cuerpo}
      </>
    );
  };

  const desglose = (r: Resumen) => {
    const porDueno = grupos(r.apartados);
    const precios = [...new Set(elegidos.map((l) => precioDe.get(l.zona)).filter(Boolean))];
    return (
      <>
        {cabecera(
          lugares_(r.total),
          [ubicacion(elegidos), precios.length === 1 ? precios[0] : ''].filter(Boolean).join(' · ')
        )}
        <ul className={s.desglose}>
          {r.libres.length ? (
            <li>
              <i className={juntar(s.muestra, s.libre)} />
              <span>Libres</span>
              <b>{r.libres.length}</b>
            </li>
          ) : null}
          {porDueno.map((g) => (
            <li key={g.clave}>
              <i
                className={juntar(s.muestra, g.apartado.kind === 'online' ? s.linea : s.taquilla)}
              />
              <span>
                {g.apartado.kind === 'online' ? 'En línea' : 'Taquilla y staff'}
                <small>
                  {[
                    acceso === 'read' ? '' : quienEs(g.apartado),
                    g.apartado.paying ? 'está pagando' : '',
                    `vence en ${reloj(Date.parse(g.apartado.expiresAt) - servidor)}`,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
              </span>
              <b>{g.lugares.length}</b>
            </li>
          ))}
          {r.bloqueados.length ? (
            <li>
              <i className={juntar(s.muestra, s.bloqueo)} />
              <span>
                Bloqueados<small>No vencen</small>
              </span>
              <b>{r.bloqueados.length}</b>
            </li>
          ) : null}
          {r.vendidos.length ? (
            <li>
              <i className={juntar(s.muestra, s.vendido)} />
              <span>
                Vendidos<small>No se tocan desde aquí</small>
              </span>
              <b>{r.vendidos.length}</b>
            </li>
          ) : null}
        </ul>
        {soloLectura}
        {r.pagando.length ? (
          <p className={s.aviso}>
            {lugares_(r.pagando.length)} con un pago en camino: nadie los suelta.
          </p>
        ) : null}
        <div className={s.pie}>
          {acciones.apartar && r.libres.length ? (
            <button
              type="button"
              className={juntar(s.btn, s.pri)}
              disabled={bloqueado}
              onClick={() => setHoja('apartar')}
            >
              {r.libres.length === 1 ? 'Apartar el libre' : `Apartar los ${r.libres.length} libres`}
            </button>
          ) : null}
          <div className={s.dos}>
            {acciones.bloquear && r.libres.length ? (
              <button
                type="button"
                className={s.btn}
                disabled={bloqueado}
                onClick={() => setHoja('bloquear')}
              >
                Bloquear {r.libres.length}
              </button>
            ) : null}
            {botonSoltar(r)}
            {acciones.desbloquear && r.bloqueados.length ? (
              <button
                type="button"
                className={s.btn}
                disabled={bloqueado}
                onClick={() => setHoja('desbloquear')}
              >
                Desbloquear {r.bloqueados.length}
              </button>
            ) : null}
          </div>
          {administra ? (
            <p className={s.ayuda}>Todo pide motivo. El apartado vence solo; el bloqueo, no.</p>
          ) : null}
        </div>
      </>
    );
  };

  const lista = () => (
    <ListaApartados grupos={porVencer} ahora={servidor} acceso={acceso} onVer={verGrupo} />
  );

  const unico = elegidos.find((l) => l.id === foco) ?? elegidos[0];
  const unGrupo =
    !varios &&
    unico?.apartado &&
    porVencer.some(
      (g) => g.lugares.length === elegidos.length && g.lugares.every((l) => seleccion.has(l.id))
    );

  let contenido: ReactNode;
  if (hoja === 'duracion') {
    contenido = (
      <HojaDuracion
        segundos={datos.holdSeconds}
        ocupado={ocupado || sinConexion}
        cabecera={cabecera}
        onCancelar={() => setHoja(null)}
        onGuardar={(minutos) => void ejecutar(() => acciones.guardarDuracion!(minutos))}
      />
    );
  } else if (hoja === 'apartar') {
    contenido = (
      <HojaMotivo
        key="apartar"
        titulo={`Apartar ${lugares_(resumen.libres.length)}`}
        detalle={`${ubicacion(resumen.libres)} · solo los libres`}
        cabecera={cabecera}
        categorias={MOTIVOS_APARTAR}
        confirmar={`Apartar ${resumen.libres.length}`}
        ocupado={ocupado || sinConexion}
        conDuracion
        ahora={servidor}
        onVolver={() => setHoja(null)}
        onConfirmar={(motivo, minutos) =>
          void ejecutar(() =>
            acciones.apartar!(
              resumen.libres.map((l) => l.id),
              minutos,
              motivo
            )
          )
        }
      />
    );
  } else if (hoja === 'bloquear') {
    contenido = (
      <HojaMotivo
        key="bloquear"
        titulo={`Bloquear ${lugares_(resumen.libres.length)}`}
        detalle="Salen de la venta y no vencen: solo administración los regresa."
        cabecera={cabecera}
        categorias={MOTIVOS_BLOQUEAR}
        confirmar={`Bloquear ${resumen.libres.length}`}
        ocupado={ocupado || sinConexion}
        onVolver={() => setHoja(null)}
        onConfirmar={(motivo) =>
          void ejecutar(() =>
            acciones.bloquear!(
              resumen.libres.map((l) => l.id),
              motivo
            )
          )
        }
      />
    );
  } else if (hoja === 'desbloquear') {
    contenido = (
      <HojaMotivo
        key="desbloquear"
        titulo={`Desbloquear ${lugares_(resumen.bloqueados.length)}`}
        detalle="Vuelven a la venta en cuanto confirmes."
        cabecera={cabecera}
        categorias={MOTIVOS_BLOQUEAR}
        confirmar={`Desbloquear ${resumen.bloqueados.length}`}
        ocupado={ocupado || sinConexion}
        onVolver={() => setHoja(null)}
        onConfirmar={(motivo) =>
          void ejecutar(() =>
            acciones.desbloquear!(
              resumen.bloqueados.map((l) => l.id),
              motivo
            )
          )
        }
      />
    );
  } else if (hoja === 'soltar') {
    const enLinea = resumen.soltables.filter((l) => l.apartado!.kind === 'online').length;
    contenido = (
      <HojaMotivo
        key="soltar"
        titulo={`Soltar ${resumen.soltables.length} ${resumen.soltables.length === 1 ? 'apartado' : 'apartados'}`}
        detalle="Vuelven a la venta en cuanto confirmes"
        cabecera={cabecera}
        categorias={['INCIDENCIA', 'TECNICO', 'FRAUDE', 'OTRO']}
        confirmar={`Soltar ${resumen.soltables.length}`}
        peligro
        ocupado={ocupado || sinConexion}
        antes={
          <>
            <dl className={s.datos}>
              {grupos(resumen.soltables).map((g) => (
                <div key={g.clave}>
                  <dt>{ubicacion(g.lugares)}</dt>
                  <dd>{quienEs(g.apartado)}</dd>
                </div>
              ))}
            </dl>
            {enLinea ? (
              <p className={s.aviso}>
                {enLinea === 1 ? '1 es' : `${enLinea} son`} de un comprador en línea que todavía no
                paga: lo pierde.
              </p>
            ) : null}
          </>
        }
        onVolver={() => setHoja(null)}
        onConfirmar={(motivo) => void soltarYa(motivo)}
      />
    );
  } else if (hoja === 'lista') {
    contenido = (
      <>
        {cabecera(
          'Apartados activos',
          `${cuenta.linea} en línea · ${cuenta.taquilla} en taquilla y staff`
        )}
        {lista()}
      </>
    );
  } else if (unico && (elegidos.length === 1 || unGrupo)) {
    contenido = detalle(unico, elegidos);
  } else if (elegidos.length) {
    contenido = desglose(resumen);
  } else {
    contenido = (
      <>
        {cabecera(
          'Apartados activos',
          `${cuenta.linea} en línea · ${cuenta.taquilla} en taquilla y staff`,
          false
        )}
        {lista()}
        <p className={s.ayuda}>
          {zonaAbierta === null
            ? 'Elige una zona en el plano para ver y tocar sus lugares.'
            : 'Toca un lugar para ver quién lo tiene, o usa «Elegir varios».'}
        </p>
      </>
    );
  }
  const hojaAbierta = hoja !== null || elegidos.length > 0;

  return (
    <div
      ref={raiz}
      className={juntar(s.raiz, hojaAbierta && s.conHoja)}
      data-testid="plano-apartados"
      data-acceso={acceso}
    >
      <div className={s.barra}>
        {enVivoAfuera && !sinConexion && acceso !== 'read' ? null : (
          <span
            className={juntar(s.vivo, sinConexion && s.mal, acceso === 'read' && s.gris)}
            role="status"
          >
            {estadoVivo}
          </span>
        )}
        <span className={s.espacio} />
        {acciones.guardarDuracion ? (
          <button
            type="button"
            className={s.pildora}
            disabled={sinConexion}
            onClick={() => setHoja('duracion')}
          >
            Apartado:{' '}
            {datos.holdSeconds ? `${Math.round(datos.holdSeconds / 60)} min` : 'sin fijar'}
          </button>
        ) : null}
        {hrefBitacora ? (
          <a className={s.pildora} href={hrefBitacora}>
            Bitácora
          </a>
        ) : null}
      </div>

      {sinConexion ? (
        <div className={s.banda} role="alert">
          <span>
            <b>Sin conexión.</b> Ves el plano de las {plano.leidoEn ? hora(plano.leidoEn) : '—'}. No
            se puede apartar ni soltar.
          </span>
          <button type="button" className={s.pildora} onClick={() => void plano.recargar()}>
            Reintentar
          </button>
        </div>
      ) : null}
      {aviso ? (
        <div
          className={juntar(s.brindis, aviso.mal && s.brindisMal)}
          role={aviso.mal ? 'alert' : 'status'}
        >
          <span>{aviso.texto}</span>
          <button
            type="button"
            className={s.cerrar}
            aria-label="Cerrar aviso"
            onClick={() => setAviso(null)}
          >
            ×
          </button>
        </div>
      ) : null}

      <div className={s.herramientas}>
        <div className={s.leyenda} role="group" aria-label="Conteos por estado; toca para filtrar">
          {LEYENDA.map((l) => (
            <button
              key={l.estado}
              type="button"
              className={juntar(s.conteo, filtro === l.estado && s.conteoActivo)}
              aria-pressed={filtro === l.estado}
              data-conteo={l.estado}
              onClick={() => setFiltro((f) => (f === l.estado ? null : l.estado))}
            >
              <i className={juntar(s.muestra, s[l.estado])} />
              <b>{cuenta[l.estado].toLocaleString('es-MX')}</b>
              <small>
                <span className={s.largo}>{l.largo}</span>
                <span className={s.corto}>{l.corto}</span>
              </small>
            </button>
          ))}
        </div>
        {zonas.length > 1 ? (
          <div className={s.zonas} role="group" aria-label="Zona">
            <button type="button" aria-pressed={!zona} onClick={() => abrirZona(null)}>
              Todo
              <small>
                {lugares.filter((l) => l.estado !== 'fuera').length.toLocaleString('es-MX')}
              </small>
            </button>
            {zonas.map((z) => (
              <button
                key={z.nombre}
                type="button"
                aria-pressed={zona === z.nombre}
                onClick={() => abrirZona(z.nombre)}
              >
                {z.nombre}
                <small>{z.precio}</small>
              </button>
            ))}
          </div>
        ) : null}
      </div>

      <div className={s.cuerpo}>
        <div
          className={juntar(
            s.plano,
            sinConexion && s.apagado,
            !sinPlano && zonaAbierta !== null && s.enZona
          )}
        >
          {sinPlano ? (
            <div className={s.nota}>
              <h3>Este evento no tiene butacas numeradas</h3>
              <p>El plano de apartados aplica a lugares con asiento.</p>
            </div>
          ) : (
            <PlanoSvg
              lugares={lugares}
              geometria={geometria}
              precios={precioDe}
              zona={zonaAbierta}
              filtro={filtro}
              seleccion={seleccion}
              varios={varios}
              butacaMin={butacaMin}
              onTocar={tocar}
              onBarrer={(ids) => {
                setHoja(null);
                setSeleccion((actual) => new Set([...actual, ...ids]));
              }}
              onVarios={() => setVarios((v) => !v)}
              onZona={abrirZona}
            />
          )}
        </div>
        <aside
          className={juntar(s.panel, hojaAbierta && s.abierta, varios && !hoja && s.compacta)}
          aria-label="Detalle del plano"
        >
          <span className={s.asa} aria-hidden="true" />
          {contenido}
        </aside>
      </div>

      {porVencer.length ? (
        <section className={s.porVencer} aria-label="Apartados por vencer">
          <header>
            <b>
              {porVencer.length} {porVencer.length === 1 ? 'apartado' : 'apartados'} · por vencer
            </b>
            <button type="button" onClick={() => setHoja('lista')}>
              Ver lista ›
            </button>
          </header>
          <ListaApartados
            grupos={porVencer.slice(0, 2)}
            ahora={servidor}
            acceso={acceso}
            onVer={verGrupo}
          />
        </section>
      ) : null}
    </div>
  );
}

/** Sube lo necesario para que la butaca quede arriba de la hoja. */
function asomar(raiz: HTMLElement | null, id: string) {
  const butaca = raiz?.querySelector(`[data-lugar="${window.CSS.escape(id)}"]`);
  const hoja = raiz?.querySelector('aside');
  if (!butaca || !hoja) return;
  const sobra = butaca.getBoundingClientRect().bottom + 16 - hoja.getBoundingClientRect().top;
  if (sobra <= 0) return;
  for (let el = raiz!.parentElement; el; el = el.parentElement) {
    if (el.scrollHeight > el.clientHeight && /auto|scroll/.test(getComputedStyle(el).overflowY)) {
      el.scrollBy({ top: sobra });
      return;
    }
  }
  window.scrollBy({ top: sobra });
}

function ListaApartados({
  grupos: lista,
  ahora,
  acceso,
  onVer,
}: {
  grupos: GrupoApartado[];
  ahora: number;
  acceso: DatosPlano['access'];
  onVer: (g: GrupoApartado) => void;
}) {
  if (!lista.length) return <p className={s.avisoGris}>No hay apartados en este momento.</p>;
  return (
    <ul className={s.lista}>
      {lista.map((g) => {
        const falta = Date.parse(g.apartado.expiresAt) - ahora;
        return (
          <li key={g.clave}>
            <button type="button" onClick={() => onVer(g)}>
              <span className={juntar(s.tiempo, falta < 180_000 && s.urge)}>{reloj(falta)}</span>
              <span className={s.que}>
                <b>
                  <i
                    className={juntar(
                      s.muestra,
                      g.apartado.kind === 'online' ? s.linea : s.taquilla
                    )}
                  />
                  {ubicacion(g.lugares)}
                </b>
                <small>
                  {acceso === 'read' ? canalDe(g.apartado) : origenDe(g.apartado)}
                  {g.apartado.paying ? ' · está pagando' : ''}
                </small>
              </span>
              <span aria-hidden="true">›</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

type Cabecera = (titulo: string, detalle: string, conCierre?: boolean) => ReactNode;

function HojaMotivo({
  titulo,
  detalle,
  cabecera,
  categorias,
  confirmar,
  ocupado,
  peligro,
  antes,
  conDuracion,
  ahora,
  onVolver,
  onConfirmar,
}: {
  titulo: string;
  detalle: string;
  cabecera: Cabecera;
  categorias: string[];
  confirmar: string;
  ocupado: boolean;
  peligro?: boolean;
  antes?: ReactNode;
  conDuracion?: boolean;
  ahora?: number;
  onVolver: () => void;
  onConfirmar: (motivo: MotivoPlano, minutos: number) => void;
}) {
  const [minutos, setMinutos] = useState(60);
  const [categoria, setCategoria] = useState(categorias[0]!);
  const [motivo, setMotivo] = useState('');
  const letras = motivo.trim().length;
  const falta = letras < LETRAS_MOTIVO;
  return (
    <form
      className={s.formulario}
      onSubmit={(e) => {
        e.preventDefault();
        if (!falta && !ocupado)
          onConfirmar({ reason: motivo.trim(), category: categoria }, minutos);
      }}
    >
      {cabecera(titulo, detalle)}
      {conDuracion ? (
        <>
          <div className={s.cuatro} role="group" aria-label="Duración">
            {DURACIONES.map((d) => (
              <button
                key={d.minutos}
                type="button"
                className={s.opcion}
                aria-pressed={minutos === d.minutos}
                onClick={() => setMinutos(d.minutos)}
              >
                {d.texto}
              </button>
            ))}
          </div>
          <p className={s.avisoGris}>
            Vence a las {hora((ahora ?? Date.now()) + minutos * 60_000)} y vuelve solo a la venta.
            Cortesía, prensa y producción no vencen: usa Bloquear.
          </p>
        </>
      ) : null}
      {antes}
      <div className={s.opciones} role="group" aria-label="Tipo de motivo">
        {categorias.map((c) => (
          <button
            key={c}
            type="button"
            className={s.opcion}
            aria-pressed={categoria === c}
            onClick={() => setCategoria(c)}
          >
            {nombreCategoria(c)}
          </button>
        ))}
      </div>
      <label className={s.campo}>
        <span>Motivo (obligatorio)</span>
        <textarea
          value={motivo}
          rows={2}
          maxLength={300}
          onChange={(e) => setMotivo(e.target.value)}
        />
        <small>
          Mínimo {LETRAS_MOTIVO} letras
          <b>{letras >= LETRAS_MOTIVO ? `${letras} letras` : ''}</b>
        </small>
      </label>
      <div className={s.dos}>
        <button type="button" className={s.btn} onClick={onVolver}>
          Volver
        </button>
        <button
          type="submit"
          className={juntar(s.btn, peligro ? s.peligroLleno : s.pri)}
          disabled={ocupado || falta}
        >
          {confirmar}
        </button>
      </div>
    </form>
  );
}

function HojaDuracion({
  segundos,
  ocupado,
  cabecera,
  onCancelar,
  onGuardar,
}: {
  segundos: number | null;
  ocupado: boolean;
  cabecera: Cabecera;
  onCancelar: () => void;
  onGuardar: (minutos: number) => void;
}) {
  const actual = segundos ? Math.round(segundos / 60) : 15;
  const [minutos, setMinutos] = useState(actual);
  const poner = (n: number) => setMinutos(Math.min(1440, Math.max(1, n)));
  return (
    <>
      {cabecera(
        'Duración del apartado',
        segundos
          ? `Solo para este evento · ahora ${actual} min`
          : 'Solo para este evento · sin fijar'
      )}
      <div className={s.paso}>
        <button type="button" aria-label="Restar un minuto" onClick={() => poner(minutos - 1)}>
          −
        </button>
        <b>
          {minutos}
          <small>min</small>
        </b>
        <button type="button" aria-label="Sumar un minuto" onClick={() => poner(minutos + 1)}>
          +
        </button>
      </div>
      <div className={s.cuatro}>
        {[5, 10, 15, 30].map((n) => (
          <button
            key={n}
            type="button"
            className={s.opcion}
            aria-pressed={minutos === n}
            onClick={() => poner(n)}
          >
            {n} min
          </button>
        ))}
      </div>
      <p className={s.avisoGris}>
        Aplica a los apartados nuevos; los que ya corren conservan su hora. Va de 1 min a 24 h.
      </p>
      <div className={s.dos}>
        <button type="button" className={s.btn} onClick={onCancelar}>
          Cancelar
        </button>
        <button
          type="button"
          className={juntar(s.btn, s.pri)}
          disabled={ocupado}
          onClick={() => onGuardar(minutos)}
        >
          Guardar {minutos} min
        </button>
      </div>
    </>
  );
}
