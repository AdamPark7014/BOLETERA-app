'use client';

import { Suspense, useEffect, useState } from 'react';
import { formatLocalDateTime, parseLocalDateTime, zonedTimeToUtc } from '@boletera/shared';
import { V4Button, V4Card, V4Icon, V4Meter, V4State, V4Tag } from '@boletera/ui';
import { ApiError, adminApi } from '@/lib/api';
import { hasCapability } from '@/lib/permissions';
import { useSession } from '../../events/_shared/api-state';
import { AdminFrame } from '../../events/_ticket/AdminFrame';
import { ListaCabecera } from '../../_listas/ListaCabecera';
import { Pantalla, useCarga } from '../../_listas/Pantalla';
import { Aviso, Contador, Dialogo, panel } from '../../_listas/Panel';
import {
  altaVacia,
  avanceAbono,
  borradorDe,
  cuerpoDeAlta,
  cuerpoDeGuardado,
  descripcionDeCambios,
  hayCambios,
  leerAbonos,
  leerEventos,
  opcionesDeMoneda,
  precioTexto,
  problemaDe,
  problemasDeAlta,
  vendidosTexto,
  vigenciaTexto,
  type Abono,
  type Alta,
  type Borrador,
  type Evento,
} from './abonos';
import s from './abonos.module.scss';

const ZONA = 'America/Mexico_City';
const VER = ['ADMIN', 'SUPER_ADMIN', 'PROMOTER', 'VENUE_MANAGER'];

const aLocal = (iso: string): string => {
  const f = new Date(iso);
  if (Number.isNaN(f.getTime())) return '';
  try {
    return formatLocalDateTime(f, ZONA);
  } catch {
    return '';
  }
};
const aIso = (local: string): string =>
  zonedTimeToUtc(parseLocalDateTime(local), ZONA).toISOString();
const cuando = (local: string): string => {
  if (!local) return '—';
  try {
    return new Intl.DateTimeFormat('es-MX', {
      timeZone: ZONA,
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    })
      .format(new Date(aIso(local)))
      .replace(/,/g, '');
  } catch {
    return '—';
  }
};

function fallo(causa: unknown): string {
  return causa instanceof ApiError ? causa.userMessage : 'No se guardó. Revisa la conexión.';
}

type Datos = { abonos: Abono[]; eventos: Evento[] | null; notaEventos: string | null };

export function AbonosPantalla() {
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
  const permiso =
    sesion.role === 'SUPER_ADMIN' || (sesion.role != null && VER.includes(sesion.role));
  const puedeEditar = hasCapability(sesion.role, 'events.manage');
  const { datos, error, cargando, reintentar } = useCarga<Datos>(
    sesion,
    permiso,
    async (token, orgId) => {
      const pases = await adminApi<unknown>(`/season/org/${orgId}`, token);
      const abonos = leerAbonos(pases);
      if (!puedeEditar) return { abonos, eventos: null, notaEventos: null };
      const crudos = await adminApi<unknown>('/admin/events', token).catch(() => null);
      if (!Array.isArray(crudos)) {
        return {
          abonos,
          eventos: [],
          notaEventos: 'No se cargó la lista de funciones. El resto sí se guarda.',
        };
      }
      return { abonos, eventos: leerEventos(crudos), notaEventos: null };
    }
  );

  const [borradores, setBorradores] = useState<Record<string, Borrador>>({});
  const [bases, setBases] = useState<Record<string, Borrador>>({});
  const [abierto, setAbierto] = useState<string | null>(null);
  const [guardando, setGuardando] = useState<string | null>(null);
  const [aviso, setAviso] = useState<{ id: string; texto: string } | null>(null);
  const [errorAccion, setErrorAccion] = useState<{ id: string; texto: string } | null>(null);
  const [creando, setCreando] = useState(false);

  useEffect(() => {
    if (!datos) return;
    const base = Object.fromEntries(datos.abonos.map((a) => [a.id, borradorDe(a, aLocal)]));
    setBorradores(base);
    setBases(base);
    setAbierto((actual) =>
      actual && datos.abonos.some((a) => a.id === actual) ? actual : (datos.abonos[0]?.id ?? null)
    );
  }, [datos]);

  function cambiar(id: string, parcial: Partial<Borrador>) {
    setBorradores((actuales) =>
      actuales[id] ? { ...actuales, [id]: { ...actuales[id], ...parcial } } : actuales
    );
    setAviso(null);
    setErrorAccion(null);
  }

  async function guardar(abono: Abono) {
    const b = borradores[abono.id];
    const base = bases[abono.id];
    if (!b || !base || guardando || !sesion.token || !sesion.orgId || !datos) return;
    const problema = problemaDe(b, aIso);
    if (problema) {
      setErrorAccion({ id: abono.id, texto: problema });
      return;
    }
    setGuardando(abono.id);
    setErrorAccion(null);
    try {
      await adminApi(`/season/org/${sesion.orgId}/${abono.id}`, sesion.token, {
        method: 'PATCH',
        body: JSON.stringify(cuerpoDeGuardado(b, aIso, !datos.notaEventos)),
      });
      setAviso({
        id: abono.id,
        texto:
          descripcionDeCambios(base, b, datos.eventos ?? [], abono.eventos, cuando) ||
          'Abono guardado',
      });
      reintentar();
    } catch (causa) {
      setErrorAccion({ id: abono.id, texto: fallo(causa) });
    } finally {
      setGuardando(null);
    }
  }

  return (
    <Pantalla
      etiqueta="Abonos"
      titulo="Abonos"
      sesion={sesion}
      permiso={permiso}
      error={error}
      cargando={cargando && !datos}
      onReintentar={reintentar}
    >
      {datos ? (
        <div className={panel.pila}>
          <ListaCabecera
            titulo="Abonos"
            accion={
              puedeEditar ? (
                <V4Button variant="primary" onClick={() => setCreando(true)}>
                  <V4Icon name="plus" size={18} />
                  Nuevo abono
                </V4Button>
              ) : undefined
            }
          />

          {datos.abonos.length === 0 ? (
            <V4Card>
              <V4State
                icon="ticket"
                title="Aún no hay abonos"
                action={
                  puedeEditar ? (
                    <V4Button variant="primary" onClick={() => setCreando(true)}>
                      Crear el primero
                    </V4Button>
                  ) : undefined
                }
              >
                Un abono agrupa varias funciones en una sola compra.
              </V4State>
            </V4Card>
          ) : (
            <V4Card className={s.lista} aria-label="Abonos de la organización">
              {datos.abonos.map((abono) => {
                const b = borradores[abono.id];
                const base = bases[abono.id];
                const abiertoAhora = abierto === abono.id;
                const sucio = b && base ? hayCambios(b, base) : false;
                const avance = avanceAbono(abono);
                return (
                  <div key={abono.id} className={s.abono} data-abierto={abiertoAhora}>
                    <button
                      type="button"
                      className={s.fila}
                      aria-expanded={abiertoAhora}
                      onClick={() => setAbierto(abiertoAhora ? null : abono.id)}
                    >
                      <span className={s.nombre}>
                        <strong>{b?.nombre.trim() || abono.nombre}</strong>
                        <span>
                          {vendidosTexto(abono)} · <b>{vigenciaTexto(abono)}</b>
                        </span>
                      </span>
                      {!abono.activo ? <V4Tag tone="neutral">Inactivo</V4Tag> : <span />}
                      {avance !== null ? (
                        <V4Meter
                          value={avance}
                          label={`${avance} % vendido`}
                          tone={avance >= 100 ? 'gold' : 'ink'}
                          className={s.medidor}
                        />
                      ) : (
                        <span />
                      )}
                      <span className={s.precio}>
                        {precioTexto(b?.precio ?? abono.precio, b?.moneda ?? abono.moneda).replace(
                          / ([A-Z]{3})$/,
                          ''
                        )}
                        {(b?.moneda ?? abono.moneda) ? <em> {b?.moneda ?? abono.moneda}</em> : null}
                      </span>
                      <V4Icon name="caret-down" size={18} />
                    </button>

                    {abiertoAhora && b ? (
                      <>
                        <Formulario
                          abono={abono}
                          b={b}
                          puedeEditar={puedeEditar}
                          eventos={datos.eventos}
                          notaEventos={datos.notaEventos}
                          onCambio={(p) => cambiar(abono.id, p)}
                        />
                        {errorAccion?.id === abono.id ? (
                          <div className={s.pieAviso}>
                            <Aviso tono="malo">{errorAccion.texto}</Aviso>
                          </div>
                        ) : null}
                        {puedeEditar ? (
                          <div className={panel.guardaBarra}>
                            <p aria-live="polite">
                              {sucio
                                ? 'Sin guardar'
                                : aviso?.id === abono.id
                                  ? aviso.texto
                                  : 'No hay cambios'}
                            </p>
                            <V4Button
                              variant="primary"
                              disabled={!sucio || guardando === abono.id}
                              onClick={() => void guardar(abono)}
                            >
                              {guardando === abono.id ? 'Guardando' : 'Guardar cambios'}
                            </V4Button>
                          </div>
                        ) : null}
                      </>
                    ) : null}
                  </div>
                );
              })}
            </V4Card>
          )}
        </div>
      ) : null}

      <NuevoAbono
        abierto={creando}
        token={sesion.token ?? ''}
        orgId={sesion.orgId ?? ''}
        onCerrar={() => setCreando(false)}
        onCreado={(id) => {
          setCreando(false);
          if (id) setAbierto(id);
          reintentar();
        }}
      />
    </Pantalla>
  );
}

function Formulario({
  abono,
  b,
  puedeEditar,
  eventos,
  notaEventos,
  onCambio,
}: {
  abono: Abono;
  b: Borrador;
  puedeEditar: boolean;
  eventos: Evento[] | null;
  notaEventos: string | null;
  onCambio: (parcial: Partial<Borrador>) => void;
}) {
  const sol = !puedeEditar;
  const puedeElegir = puedeEditar && !notaEventos && eventos !== null;
  const catalogo = eventos ?? [];
  const nombreDe = (id: string) =>
    catalogo.find((e) => e.id === id)?.titulo ??
    abono.eventos.find((e) => e.id === id)?.titulo ??
    id;
  return (
    <div className={s.formulario}>
      <label className={panel.campo}>
        <span>Nombre</span>
        <input
          value={b.nombre}
          readOnly={sol}
          autoComplete="off"
          onChange={(e) => onCambio({ nombre: e.target.value })}
        />
      </label>
      <label className={panel.campo}>
        <span>Clave</span>
        <input
          className={panel.mono}
          value={b.clave}
          readOnly={sol}
          autoComplete="off"
          onChange={(e) => onCambio({ clave: e.target.value })}
        />
        <small>Única en la organización.</small>
      </label>
      <label className={`${panel.campo} ${s.ancho}`}>
        <span>Descripción</span>
        <input
          value={b.descripcion}
          readOnly={sol}
          onChange={(e) => onCambio({ descripcion: e.target.value })}
        />
      </label>
      <label className={panel.campo}>
        <span>Temporada</span>
        <input
          value={b.temporada}
          readOnly={sol}
          autoComplete="off"
          onChange={(e) => onCambio({ temporada: e.target.value })}
        />
      </label>
      <div className={panel.campo}>
        <span>Activo</span>
        <label className={s.interruptor}>
          <input
            type="checkbox"
            role="switch"
            checked={b.activo}
            disabled={sol}
            onChange={(e) => onCambio({ activo: e.target.checked })}
          />
          <span aria-hidden="true" className={s.pista} />
          <span>{b.activo ? 'Sí' : 'No'}</span>
        </label>
        <small>Apagado, no se vende.</small>
      </div>
      <label className={panel.campo}>
        <span>Desde</span>
        <input
          type="datetime-local"
          value={b.desde}
          readOnly={sol}
          onChange={(e) => onCambio({ desde: e.target.value })}
        />
      </label>
      <label className={panel.campo}>
        <span>Hasta</span>
        <input
          type="datetime-local"
          value={b.hasta}
          readOnly={sol}
          onChange={(e) => onCambio({ hasta: e.target.value })}
        />
      </label>
      <label className={panel.campo}>
        <span>Precio</span>
        <input
          type="number"
          inputMode="decimal"
          min={0}
          step="0.01"
          value={b.precio}
          readOnly={sol}
          onChange={(e) => onCambio({ precio: e.target.value })}
        />
      </label>
      <label className={panel.campo}>
        <span>Moneda</span>
        <select
          value={b.moneda}
          disabled={sol}
          onChange={(e) => onCambio({ moneda: e.target.value })}
        >
          {opcionesDeMoneda(b.moneda).map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
      </label>
      <div className={panel.campo}>
        <span>Cupo</span>
        {puedeEditar ? (
          <Contador
            etiqueta="cupo del abono"
            valor={b.cupo}
            min={0}
            max={null}
            onCambio={(cupo) => onCambio({ cupo })}
          />
        ) : (
          <strong>{b.cupo}</strong>
        )}
      </div>
      <div className={panel.campo}>
        <span>Vendidos</span>
        <strong className={s.vendidos}>
          {abono.vendidos ?? 0} <em>de {b.cupo}</em>
        </strong>
      </div>
      <label className={`${panel.campo} ${s.ancho}`}>
        <span>Beneficios</span>
        <input
          value={b.beneficios}
          readOnly={sol}
          onChange={(e) => onCambio({ beneficios: e.target.value })}
        />
      </label>
      <div className={`${panel.campo} ${s.ancho}`}>
        <span>Eventos</span>
        {puedeElegir ? (
          <details className={s.selector}>
            <summary>
              {b.eventos.length === 0
                ? 'Ninguno'
                : `${b.eventos.length} ${b.eventos.length === 1 ? 'evento' : 'eventos'}`}
              <V4Icon name="caret-down" size={18} />
            </summary>
            <div className={s.opciones} role="group" aria-label="Eventos del abono">
              {catalogo.map((e) => (
                <label key={e.id} className={s.opcion}>
                  <input
                    type="checkbox"
                    checked={b.eventos.includes(e.id)}
                    onChange={(ev) =>
                      onCambio({
                        eventos: ev.target.checked
                          ? [...b.eventos, e.id]
                          : b.eventos.filter((x) => x !== e.id),
                      })
                    }
                  />
                  <span>{e.titulo}</span>
                </label>
              ))}
            </div>
          </details>
        ) : null}
        {b.eventos.length > 0 ? (
          <span className={s.chips}>
            {b.eventos.map((id) => (
              <V4Tag key={id} tone="neutral">
                {nombreDe(id)}
              </V4Tag>
            ))}
          </span>
        ) : puedeElegir ? null : (
          <small>Ninguno</small>
        )}
        {notaEventos ? <small>{notaEventos}</small> : null}
      </div>
    </div>
  );
}

function NuevoAbono({
  abierto,
  token,
  orgId,
  onCerrar,
  onCreado,
}: {
  abierto: boolean;
  token: string;
  orgId: string;
  onCerrar: () => void;
  onCreado: (id: string | null) => void;
}) {
  const [alta, setAlta] = useState<Alta>(() => altaVacia());
  const [intentado, setIntentado] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const problemas = problemasDeAlta(alta);
  const ver = (k: keyof Alta) => (intentado ? problemas[k] : undefined);
  const poner = (k: keyof Alta, v: string) => {
    setAlta((a) => ({ ...a, [k]: v }));
    setError(null);
  };

  async function crear() {
    if (ocupado) return;
    setIntentado(true);
    if (Object.keys(problemas).length > 0) return;
    setOcupado(true);
    setError(null);
    try {
      const creado = await adminApi<{ id?: string }>(`/season/org/${orgId}`, token, {
        method: 'POST',
        body: JSON.stringify(cuerpoDeAlta(alta, Date.now().toString(36))),
      });
      setAlta(altaVacia());
      setIntentado(false);
      onCreado(creado?.id ?? null);
    } catch (causa) {
      setError(fallo(causa));
    } finally {
      setOcupado(false);
    }
  }

  return (
    <Dialogo
      abierto={abierto}
      ocupado={ocupado}
      onCerrar={onCerrar}
      titulo="Nuevo abono"
      descripcion="Se crea sin funciones. Al terminar se abre para que elijas cuáles incluye."
      pie={
        <>
          <V4Button variant="ghost" disabled={ocupado} onClick={onCerrar}>
            Cancelar
          </V4Button>
          <V4Button variant="primary" disabled={ocupado} onClick={() => void crear()}>
            {ocupado ? 'Creando' : 'Crear abono'}
          </V4Button>
        </>
      }
    >
      <form
        className={s.formularioDialogo}
        onSubmit={(e) => {
          e.preventDefault();
          void crear();
        }}
      >
        <label className={panel.campo}>
          <span>Nombre</span>
          <input
            value={alta.nombre}
            autoComplete="off"
            placeholder="Ej. Abono Temporada 2027"
            onChange={(e) => poner('nombre', e.target.value)}
          />
          {ver('nombre') ? (
            <small className={s.mal}>{ver('nombre')}</small>
          ) : (
            <small>Como lo ve el público.</small>
          )}
        </label>
        <div className={panel.dosCampos}>
          <label className={panel.campo}>
            <span>Temporada</span>
            <input
              value={alta.temporada}
              autoComplete="off"
              onChange={(e) => poner('temporada', e.target.value)}
            />
            {ver('temporada') ? <small className={s.mal}>{ver('temporada')}</small> : null}
          </label>
          <label className={panel.campo}>
            <span>Precio (MXN)</span>
            <input
              type="number"
              inputMode="decimal"
              min={0}
              step="0.01"
              value={alta.precio}
              onChange={(e) => poner('precio', e.target.value)}
            />
            {ver('precio') ? <small className={s.mal}>{ver('precio')}</small> : null}
          </label>
        </div>
        <div className={panel.dosCampos}>
          <label className={panel.campo}>
            <span>Empieza</span>
            <input
              type="date"
              value={alta.desde}
              onChange={(e) => poner('desde', e.target.value)}
            />
          </label>
          <label className={panel.campo}>
            <span>Termina</span>
            <input
              type="date"
              value={alta.hasta}
              onChange={(e) => poner('hasta', e.target.value)}
            />
            {ver('hasta') ? <small className={s.mal}>{ver('hasta')}</small> : null}
          </label>
        </div>
        {error ? <Aviso tono="malo">{error}</Aviso> : null}
      </form>
    </Dialogo>
  );
}
