'use client';

import Link from 'next/link';
import { Suspense, useEffect, useState } from 'react';
import {
  fieldToIso,
  fieldToIsoKeeping,
  instantToField,
  resolveVenueZone,
  zoneCity,
  zoneNote,
} from '@boletera/shared';
import {
  V4Button,
  V4Meter,
  V4Segmented,
  V4SrOnly,
  V4State,
  V4Tag,
  type V4Tone,
} from '@boletera/ui';
import { adminApi, adminDownload } from '@/lib/api';
import { hasCapability } from '@/lib/permissions';
import { actionMessage } from '@/lib/user-message';
import { useSession } from '../../events/_shared/api-state';
import { AdminFrame } from '../../events/_ticket/AdminFrame';
import { cuenta } from '../../_listas/dinero';
import { ListaCabecera } from '../../_listas/ListaCabecera';
import { Pantalla, useCarga } from '../../_listas/Pantalla';
import { Aviso, Cifra, Cifras, Contador, Dialogo, Tarjeta, panel } from '../../_listas/Panel';
import {
  avanceCupo,
  borradorVacio,
  botonesDe,
  campaignCodes,
  descuentoTexto,
  edicionDe,
  eventoInicial,
  leerCampanas,
  leerEventos,
  problemaDeBorrador,
  problemaDeEdicion,
  resumirCampanas,
  statusLabel,
  tarjetaLealtad,
  tipoTexto,
  tonoEstado,
  vigenciaTexto,
  type Borrador,
  type Campaign,
  type Edicion,
  type EventoOpcion,
} from './campanas';
import s from './campanas.module.scss';

type Confirmar = { tipo: 'end' | 'delete'; campana: Campaign };

function fallo(causa: unknown): string {
  return actionMessage(causa, 'No se guardó. Revisa la conexión.');
}

export function CampanasPantalla() {
  return (
    <Suspense fallback={null}>
      <AdminFrame>
        <Cuerpo />
      </AdminFrame>
    </Suspense>
  );
}

function Cuerpo() {
  const sesion = useSession();
  const permiso = hasCapability(sesion.role, 'marketing.manage');
  const { datos, error, cargando, reintentar } = useCarga<EventoOpcion[]>(
    sesion,
    permiso,
    async (token) => leerEventos(await adminApi<unknown>('/admin/events', token))
  );
  return (
    <Pantalla
      etiqueta="Campañas y descuentos"
      titulo="Campañas y descuentos"
      sesion={sesion}
      permiso={permiso}
      error={error}
      cargando={cargando && !datos}
      onReintentar={reintentar}
    >
      {datos ? (
        <Contenido eventos={datos} token={sesion.token ?? ''} orgId={sesion.orgId ?? ''} />
      ) : null}
    </Pantalla>
  );
}

function Contenido({
  eventos,
  token,
  orgId,
}: {
  eventos: EventoOpcion[];
  token: string;
  orgId: string;
}) {
  const [eventoId, setEventoId] = useState<string | null>(() => eventoInicial(eventos, null));
  const [campanas, setCampanas] = useState<Campaign[]>([]);
  const [cargando, setCargando] = useState(true);
  const [errorCarga, setErrorCarga] = useState<string | null>(null);
  const [intento, setIntento] = useState(0);
  // Las fechas de una campaña se leen y se escriben en la hora del RECINTO de su evento.
  const zona = resolveVenueZone(eventos.find((e) => e.id === eventoId)?.zona);
  const [borrador, setBorrador] = useState<Borrador>(() =>
    borradorVacio(new Date(), (fecha) => instantToField(fecha, zona))
  );
  const [guardando, setGuardando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [errorAccion, setErrorAccion] = useState<string | null>(null);
  const [ocupada, setOcupada] = useState<string | null>(null);
  const [editando, setEditando] = useState<Campaign | null>(null);
  const [confirmar, setConfirmar] = useState<Confirmar | null>(null);
  const evento = eventos.find((e) => e.id === eventoId) ?? null;

  useEffect(() => {
    if (!eventoId) {
      setCargando(false);
      return;
    }
    let vivo = true;
    setCargando(true);
    setErrorCarga(null);
    adminApi<unknown>(`/campaigns/list/${eventoId}`, token)
      .then((raw) => vivo && setCampanas(leerCampanas(raw)))
      .catch((causa: unknown) => vivo && setErrorCarga(fallo(causa)))
      .finally(() => vivo && setCargando(false));
    return () => {
      vivo = false;
    };
  }, [token, eventoId, intento]);

  const recargar = () => setIntento((n) => n + 1);
  const ahora = new Date();
  const resumen = resumirCampanas(campanas, ahora);
  const lealtad = tarjetaLealtad(campanas, ahora);
  const creando = borrador.nombre.trim().length > 0;

  async function crear() {
    if (!eventoId || !orgId || !creando || guardando) return;
    const problema = problemaDeBorrador(borrador);
    if (problema) {
      setErrorAccion(problema);
      return;
    }
    setGuardando(true);
    setErrorAccion(null);
    try {
      await adminApi(`/campaigns/create/${orgId}/${eventoId}`, token, {
        method: 'POST',
        body: JSON.stringify({
          name: borrador.nombre.trim(),
          type: borrador.tipo,
          startsAt: fieldToIso(borrador.desde, zona),
          endsAt: fieldToIso(borrador.hasta, zona),
          allocation: borrador.cupo,
          quantityPerUser: borrador.porPersona,
          discountType: borrador.descuentoTipo,
          discountValue: Number(borrador.descuento),
        }),
      });
      setAviso(
        `Campaña creada en borrador: ${borrador.nombre.trim()}. Publícala para que su código valga en la tienda.`
      );
      setBorrador(borradorVacio(new Date(), (fecha) => instantToField(fecha, zona)));
      recargar();
    } catch (causa) {
      setErrorAccion(fallo(causa));
    } finally {
      setGuardando(false);
    }
  }

  /** Publicar, pausar y reanudar se deshacen con un toque: van directo, sin confirmar. */
  async function correr(c: Campaign, accion: 'publish' | 'pause' | 'resume') {
    if (ocupada) return;
    setOcupada(c.id);
    setErrorAccion(null);
    setAviso(null);
    try {
      await adminApi(`/campaigns/${c.id}/${accion}`, token, { method: 'POST', body: '{}' });
      setAviso(
        accion === 'publish'
          ? `«${c.name}» está publicada: su código ya vale en la tienda.`
          : accion === 'pause'
            ? `«${c.name}» en pausa: su código no descuenta hasta reanudarla.`
            : `«${c.name}» reanudada.`
      );
      recargar();
    } catch (causa) {
      setErrorAccion(fallo(causa));
    } finally {
      setOcupada(null);
    }
  }

  async function copiar(c: Campaign) {
    const codigos = campaignCodes(c);
    if (codigos.length === 0) return;
    try {
      await navigator.clipboard.writeText(codigos.join('\n'));
      setAviso(
        codigos.length === 1
          ? `Código ${codigos[0]} copiado.`
          : `${codigos.length} códigos copiados.`
      );
    } catch {
      setErrorAccion('No se pudo copiar. Descarga el archivo de códigos.');
    }
  }

  async function descargar(c: Campaign) {
    try {
      await adminDownload(`/campaigns/${c.id}/codes/export`, token, 'codigos-preventa.csv');
    } catch (causa) {
      setErrorAccion(fallo(causa));
    }
  }

  return (
    <div className={panel.pila}>
      <ListaCabecera titulo="Campañas y descuentos">
        {eventos.length > 0 ? (
          <label className={`${panel.campo} ${s.evento}`}>
            <span>Evento</span>
            <select
              value={eventoId ?? ''}
              onChange={(e) => {
                setEventoId(e.target.value);
                setAviso(null);
                setErrorAccion(null);
              }}
            >
              {eventos.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.etiqueta}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </ListaCabecera>

      {eventos.length === 0 ? (
        <Tarjeta>
          <V4State
            icon="calendar-blank"
            title="Todavía no hay eventos"
            action={
              <V4Button as={Link} href="/events/new" variant="primary">
                Crear evento
              </V4Button>
            }
          >
            Las campañas se crean dentro de cada evento.
          </V4State>
        </Tarjeta>
      ) : null}

      {evento ? (
        <Cifras columnas={4} etiqueta="Cifras de campañas">
          <Cifra
            etiqueta="Campañas activas"
            valor={cuenta(resumen.activas)}
            nota={`de ${cuenta(resumen.total)} en este evento`}
            ancla="lista-campanas"
          />
          <Cifra
            etiqueta="Canjes"
            valor={cuenta(resumen.canjes)}
            nota="entre todas las campañas"
            ancla="lista-campanas"
          />
          <Cifra
            etiqueta="Códigos"
            valor={cuenta(resumen.codigos)}
            nota="para escribir en la tienda"
            ancla="lista-campanas"
          />
          <Cifra
            etiqueta="Puntos de lealtad"
            valor={lealtad.valor}
            nota={lealtad.nota}
            ancla="lista-campanas"
          />
        </Cifras>
      ) : null}

      {aviso ? <Aviso tono="ok">{aviso}</Aviso> : null}
      {errorAccion ? <Aviso tono="malo">{errorAccion}</Aviso> : null}

      {evento ? (
        <Tarjeta id="lista-campanas" plana etiqueta="Campañas del evento">
          {errorCarga ? (
            <V4State
              kind="error"
              title="No pudimos cargar las campañas"
              action={
                <V4Button variant="primary" onClick={recargar}>
                  Reintentar
                </V4Button>
              }
            >
              {errorCarga}
            </V4State>
          ) : cargando && campanas.length === 0 ? (
            <div className={panel.esqueleto} aria-busy="true" aria-label="Cargando campañas" />
          ) : campanas.length === 0 ? (
            <V4State icon="seal-percent" title="Este evento aún no tiene campañas">
              Crea una preventa o un descuento con el formulario de abajo.
            </V4State>
          ) : (
            <table className={panel.tabla} aria-busy={cargando}>
              <thead>
                <tr>
                  <th scope="col">Campaña</th>
                  <th scope="col">Código</th>
                  <th scope="col" className={panel.num}>
                    Descuento
                  </th>
                  <th scope="col">Canjes</th>
                  <th scope="col">Vigencia</th>
                  <th scope="col">Estado</th>
                  <th scope="col">
                    <V4SrOnly>Acciones</V4SrOnly>
                  </th>
                </tr>
              </thead>
              <tbody>
                {campanas.map((c) => {
                  const etiqueta = statusLabel(c, ahora);
                  const codigos = campaignCodes(c);
                  const cupo = c.allocation > 0 ? c.allocation : null;
                  const b = botonesDe(c);
                  const trabajando = ocupada === c.id;
                  return (
                    <tr key={c.id}>
                      <td>
                        <div className={s.nombre}>
                          <strong>{c.name}</strong>
                          <span>
                            {tipoTexto(c.type)} · máx. {cuenta(c.quantityPerUser)} por persona
                          </span>
                        </div>
                      </td>
                      <td data-etiqueta="Código">
                        {codigos[0] ? (
                          <div className={s.codigo}>
                            <span>
                              {codigos[0]}
                              {codigos.length > 1 ? ` +${codigos.length - 1}` : ''}
                            </span>
                            <span className={s.codigoAcciones}>
                              <button
                                type="button"
                                className={panel.accionTexto}
                                onClick={() => void copiar(c)}
                              >
                                {codigos.length > 1 ? 'Copiar todos' : 'Copiar'}
                              </button>
                              {c.type === 'presale' && codigos.length > 1 ? (
                                <button
                                  type="button"
                                  className={panel.accionTexto}
                                  onClick={() => void descargar(c)}
                                >
                                  Descargar
                                </button>
                              ) : null}
                            </span>
                          </div>
                        ) : (
                          <span className={panel.suave}>Sin código</span>
                        )}
                      </td>
                      <td className={`${panel.num} ${panel.fuerte}`} data-etiqueta="Descuento">
                        {descuentoTexto(c.discountType, c.discountValue)}
                      </td>
                      <td data-etiqueta="Canjes">
                        <div className={s.canjes}>
                          {cupo ? (
                            <V4Meter
                              value={avanceCupo(c.redeemed, cupo)}
                              label={`${c.redeemed} de ${cupo} canjes`}
                            />
                          ) : null}
                          <span>
                            {cuenta(c.redeemed)}
                            {cupo ? ` / ${cuenta(cupo)}` : ''}
                          </span>
                        </div>
                      </td>
                      <td data-etiqueta="Vigencia">
                        <div className={s.vigencia}>
                          <span>
                            <em>Desde</em> {vigenciaTexto(c.startsAt)}
                          </span>
                          <span>
                            <em>Hasta</em> {vigenciaTexto(c.endsAt)}
                          </span>
                        </div>
                      </td>
                      <td data-etiqueta="Estado">
                        <V4Tag tone={tonoEstado(etiqueta) as V4Tone}>{etiqueta}</V4Tag>
                      </td>
                      <td className={s.celdaAcciones}>
                        <div className={s.acciones}>
                          {b.principal ? (
                            <V4Button
                              variant="secondary"
                              disabled={trabajando}
                              onClick={() => void correr(c, b.principal!)}
                            >
                              {b.principal === 'publish'
                                ? trabajando
                                  ? 'Publicando'
                                  : 'Publicar'
                                : b.principal === 'pause'
                                  ? 'Pausar'
                                  : 'Reanudar'}
                            </V4Button>
                          ) : null}
                          <span className={s.accionesTexto}>
                            {b.editar ? (
                              <button
                                type="button"
                                className={panel.accionTexto}
                                aria-label={`Editar ${c.name}`}
                                onClick={() => setEditando(c)}
                              >
                                Editar
                              </button>
                            ) : null}
                            {b.terminar ? (
                              <button
                                type="button"
                                className={panel.accionTexto}
                                aria-label={`Terminar ${c.name}`}
                                onClick={() => setConfirmar({ tipo: 'end', campana: c })}
                              >
                                Terminar
                              </button>
                            ) : null}
                            {b.eliminar ? (
                              <button
                                type="button"
                                className={panel.accionTexto}
                                aria-label={`Eliminar ${c.name}`}
                                onClick={() => setConfirmar({ tipo: 'delete', campana: c })}
                              >
                                Eliminar
                              </button>
                            ) : null}
                          </span>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </Tarjeta>
      ) : null}

      {evento ? (
        <Tarjeta titulo={`Nueva campaña para ${evento.titulo}`} etiqueta="Nueva campaña">
          <div className={s.formulario}>
            <label className={panel.campo}>
              <span>Nombre del descuento</span>
              <input
                value={borrador.nombre}
                placeholder="Ej. Amigos de la gira"
                autoComplete="off"
                onChange={(e) => {
                  setBorrador((b) => ({ ...b, nombre: e.target.value }));
                  setAviso(null);
                }}
              />
            </label>
            <div className={panel.campo}>
              <span>Tipo de campaña</span>
              <V4Segmented
                label="Tipo de campaña"
                value={borrador.tipo}
                options={[
                  { value: 'presale', label: 'Preventa' },
                  { value: 'early_bird', label: 'Anticipada' },
                ]}
                onChange={(tipo) => setBorrador((b) => ({ ...b, tipo }))}
              />
              <small>
                La preventa da un código por boleto; la anticipada, un solo código que tú compartes.
                En ambas la persona lo escribe en la tienda.
              </small>
            </div>
            <div className={panel.campo}>
              <span>Tipo de descuento</span>
              <V4Segmented
                label="Tipo de descuento"
                value={borrador.descuentoTipo}
                options={[
                  { value: 'percentage', label: 'Porcentaje' },
                  { value: 'fixed', label: 'Monto fijo' },
                ]}
                onChange={(descuentoTipo) => setBorrador((b) => ({ ...b, descuentoTipo }))}
              />
            </div>
            <div className={panel.campo}>
              <span>Valor del descuento</span>
              {borrador.descuentoTipo === 'fixed' ? (
                <input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step="0.01"
                  aria-label="Valor del descuento en pesos"
                  value={borrador.descuento}
                  onChange={(e) => setBorrador((b) => ({ ...b, descuento: e.target.value }))}
                />
              ) : (
                <Contador
                  etiqueta="valor del descuento"
                  valor={Number(borrador.descuento) || 0}
                  min={0}
                  max={100}
                  sufijo="%"
                  onCambio={(n) => setBorrador((b) => ({ ...b, descuento: String(n) }))}
                />
              )}
              <small>Cuánto se descuenta a cada boleto.</small>
            </div>
            <div className={panel.campo}>
              <span>Cupo de preventa</span>
              <Contador
                etiqueta="cupo de preventa"
                valor={borrador.cupo}
                min={0}
                max={100}
                onCambio={(n) => setBorrador((b) => ({ ...b, cupo: n }))}
              />
            </div>
            <div className={panel.campo}>
              <span>Usos por persona</span>
              <Contador
                etiqueta="usos por persona"
                valor={borrador.porPersona}
                min={1}
                max={null}
                onCambio={(n) => setBorrador((b) => ({ ...b, porPersona: n }))}
              />
            </div>
            <label className={panel.campo}>
              <span>
                Descuento desde {zoneNote(zona) ? <small>Hora de {zoneCity(zona)}</small> : null}
              </span>
              <input
                type="datetime-local"
                value={borrador.desde}
                onChange={(e) => setBorrador((b) => ({ ...b, desde: e.target.value }))}
              />
            </label>
            <label className={panel.campo}>
              <span>
                Descuento hasta {zoneNote(zona) ? <small>Hora de {zoneCity(zona)}</small> : null}
              </span>
              <input
                type="datetime-local"
                value={borrador.hasta}
                onChange={(e) => setBorrador((b) => ({ ...b, hasta: e.target.value }))}
              />
            </label>
          </div>
          <div className={panel.guardaBarra}>
            <p aria-live="polite">
              {creando
                ? 'Se crea en borrador; la publicas desde la lista.'
                : 'Escribe un nombre para crear una campaña.'}
            </p>
            <V4Button
              variant="primary"
              disabled={!creando || guardando}
              onClick={() => void crear()}
            >
              {guardando ? 'Creando' : 'Crear campaña'}
            </V4Button>
          </div>
        </Tarjeta>
      ) : null}

      <EditarCampana
        campana={editando}
        zona={zona}
        token={token}
        onCerrar={() => setEditando(null)}
        onGuardada={(nombre) => {
          setAviso(`«${nombre}» actualizada.`);
          setEditando(null);
          recargar();
        }}
      />
      <ConfirmarCampana
        objetivo={confirmar}
        token={token}
        onCerrar={() => setConfirmar(null)}
        onHecho={(texto) => {
          setAviso(texto);
          setConfirmar(null);
          recargar();
        }}
      />
    </div>
  );
}

// ------------------------------------------------------------------ editar

function EditarCampana({
  campana,
  zona,
  token,
  onCerrar,
  onGuardada,
}: {
  campana: Campaign | null;
  /** Zona horaria del recinto del evento. */
  zona: string;
  token: string;
  onCerrar: () => void;
  onGuardada: (nombre: string) => void;
}) {
  const [e, setE] = useState<Edicion | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [previa, setPrevia] = useState<Campaign | null>(null);

  // Al abrir otra campaña se parte de sus datos (se compara con la última que se abrió).
  if (campana !== previa) {
    setPrevia(campana);
    setE(campana ? edicionDe(campana, (iso) => instantToField(iso, zona)) : null);
    setError(null);
  }

  async function guardar() {
    if (!campana || !e || ocupado) return;
    const problema = problemaDeEdicion(e, campana.redeemed);
    if (problema) {
      setError(problema);
      return;
    }
    setOcupado(true);
    setError(null);
    try {
      await adminApi(`/campaigns/${campana.id}`, token, {
        method: 'PATCH',
        body: JSON.stringify({
          name: e.nombre.trim(),
          discountType: e.descuentoTipo,
          discountValue: Number(e.descuento),
          allocation: Number(e.cupo),
          quantityPerUser: Number(e.porPersona),
          startsAt: fieldToIsoKeeping(e.desde, campana.startsAt, zona),
          endsAt: fieldToIsoKeeping(e.hasta, campana.endsAt, zona),
        }),
      });
      onGuardada(e.nombre.trim());
    } catch (causa) {
      setError(fallo(causa));
    } finally {
      setOcupado(false);
    }
  }

  return (
    <Dialogo
      abierto={campana !== null && e !== null}
      ocupado={ocupado}
      onCerrar={onCerrar}
      titulo="Editar campaña"
      descripcion={
        campana
          ? `${tipoTexto(campana.type)}: el tipo no se cambia, los códigos ya repartidos siguen valiendo.`
          : undefined
      }
      pie={
        <>
          <V4Button variant="ghost" disabled={ocupado} onClick={onCerrar}>
            Cancelar
          </V4Button>
          <V4Button variant="primary" disabled={ocupado} onClick={() => void guardar()}>
            {ocupado ? 'Guardando' : 'Guardar cambios'}
          </V4Button>
        </>
      }
    >
      {e ? (
        <form
          className={s.formularioDialogo}
          onSubmit={(ev) => {
            ev.preventDefault();
            void guardar();
          }}
        >
          <label className={panel.campo}>
            <span>Nombre</span>
            <input value={e.nombre} onChange={(ev) => setE({ ...e, nombre: ev.target.value })} />
          </label>
          <div className={panel.campo}>
            <span>Tipo de descuento</span>
            <V4Segmented
              label="Tipo de descuento"
              value={e.descuentoTipo}
              options={[
                { value: 'percentage', label: 'Porcentaje' },
                { value: 'fixed', label: 'Monto fijo' },
              ]}
              onChange={(descuentoTipo) => setE({ ...e, descuentoTipo })}
            />
          </div>
          <div className={panel.dosCampos}>
            <label className={panel.campo}>
              <span>{e.descuentoTipo === 'fixed' ? 'Descuento por boleto' : 'Descuento (%)'}</span>
              <input
                type="number"
                inputMode="decimal"
                min={0}
                value={e.descuento}
                onChange={(ev) => setE({ ...e, descuento: ev.target.value })}
              />
            </label>
            <label className={panel.campo}>
              <span>Cupo (boletos)</span>
              <input
                type="number"
                inputMode="numeric"
                min={0}
                max={100}
                value={e.cupo}
                onChange={(ev) => setE({ ...e, cupo: ev.target.value })}
              />
            </label>
          </div>
          <label className={panel.campo}>
            <span>Usos por persona</span>
            <input
              type="number"
              inputMode="numeric"
              min={1}
              value={e.porPersona}
              onChange={(ev) => setE({ ...e, porPersona: ev.target.value })}
            />
          </label>
          <div className={panel.dosCampos}>
            <label className={panel.campo}>
              <span>Desde {zoneNote(zona) ? <small>Hora de {zoneCity(zona)}</small> : null}</span>
              <input
                type="datetime-local"
                value={e.desde}
                onChange={(ev) => setE({ ...e, desde: ev.target.value })}
              />
            </label>
            <label className={panel.campo}>
              <span>Hasta {zoneNote(zona) ? <small>Hora de {zoneCity(zona)}</small> : null}</span>
              <input
                type="datetime-local"
                value={e.hasta}
                onChange={(ev) => setE({ ...e, hasta: ev.target.value })}
              />
            </label>
          </div>
          {error ? <Aviso tono="malo">{error}</Aviso> : null}
        </form>
      ) : null}
    </Dialogo>
  );
}

// ------------------------------------------------------------------ terminar y eliminar

/** Terminar (no se reactiva) y eliminar (solo si nadie la usó) piden confirmación; lo demás es reversible. */
function ConfirmarCampana({
  objetivo,
  token,
  onCerrar,
  onHecho,
}: {
  objetivo: Confirmar | null;
  token: string;
  onCerrar: () => void;
  onHecho: (texto: string) => void;
}) {
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [previo, setPrevio] = useState<Confirmar | null>(null);
  if (objetivo !== previo) {
    setPrevio(objetivo);
    setError(null);
  }
  const terminando = objetivo?.tipo === 'end';

  async function confirmar() {
    if (!objetivo || ocupado) return;
    setOcupado(true);
    setError(null);
    try {
      if (terminando) {
        await adminApi(`/campaigns/${objetivo.campana.id}/end`, token, {
          method: 'POST',
          body: '{}',
        });
        onHecho(`«${objetivo.campana.name}» terminada.`);
      } else {
        await adminApi(`/campaigns/${objetivo.campana.id}`, token, { method: 'DELETE' });
        onHecho(`«${objetivo.campana.name}» eliminada.`);
      }
    } catch (causa) {
      setError(fallo(causa));
    } finally {
      setOcupado(false);
    }
  }

  return (
    <Dialogo
      abierto={objetivo !== null}
      ocupado={ocupado}
      onCerrar={onCerrar}
      titulo={terminando ? 'Terminar campaña' : 'Eliminar campaña'}
      descripcion={
        objetivo
          ? terminando
            ? `«${objetivo.campana.name}» deja de aceptar su código en la tienda y no se puede reactivar. Lo que ya se canjeó se conserva.`
            : `«${objetivo.campana.name}» se borra junto con su código. Solo se puede si nadie la ha usado.`
          : undefined
      }
      pie={
        <>
          <V4Button variant="ghost" disabled={ocupado} onClick={onCerrar}>
            Cancelar
          </V4Button>
          <V4Button variant="danger" disabled={ocupado} onClick={() => void confirmar()}>
            {ocupado ? 'Un momento' : terminando ? 'Terminar' : 'Eliminar'}
          </V4Button>
        </>
      }
    >
      {error ? <Aviso tono="malo">{error}</Aviso> : null}
    </Dialogo>
  );
}
