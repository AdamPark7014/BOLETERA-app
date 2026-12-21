'use client';

import { useEffect, useMemo, useState } from 'react';
import { formatLocalDateTime, parseLocalDateTime, zonedTimeToUtc } from '@boletera/shared';
import { V4Button, V4Card, V4Icon, V4Segmented, V4State, V4Tag, type V4Tone } from '@boletera/ui';
import { ApiError, adminApi } from '@/lib/api';
import { channelLabel } from '../../events/_ticket/holds';
import { Aviso, Contador, panel } from '../Panel';
import {
  CANALES,
  ESTADOS,
  TIPOS,
  cambiosDeFase,
  canalesTexto,
  cuerpoDeFase,
  cupoTexto,
  etiquetaDe,
  faseNueva,
  faseValida,
  leerFases,
  lineaDeCambio,
  lineaDeTiempo,
  type Fase,
} from './fases';
import s from './fases.module.scss';

function aLocal(iso: string, zona: string): string {
  const fecha = new Date(iso);
  return Number.isNaN(fecha.getTime()) ? '' : formatLocalDateTime(fecha, zona);
}

function aIso(local: string, zona: string): string {
  return zonedTimeToUtc(parseLocalDateTime(local), zona).toISOString();
}

function fallo(causa: unknown): string {
  return causa instanceof ApiError ? causa.userMessage : 'No se guardó. Revisa la conexión.';
}

function texto(fecha: number, zona: string, opciones: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat('es-MX', { timeZone: zona, ...opciones })
    .format(fecha)
    .replace(/,/g, '');
}

/** «25 nov 2026, 10:00». */
function cuando(local: string, zona: string): string {
  if (!local) return '—';
  try {
    return texto(new Date(aIso(local, zona)).getTime(), zona, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).replace(/(\d{4}) /, '$1, ');
  } catch {
    return '—';
  }
}

const TONO_TIPO: Record<string, V4Tone> = {
  PRESALE: 'gold',
  MEMBERS: 'info',
  PUBLIC: 'neutral',
  LAST_MINUTE: 'warn',
  DOOR: 'info',
};

const TONO_ESTADO: Record<string, V4Tone> = {
  SCHEDULED: 'warn',
  ACTIVE: 'ok',
  ENDED: 'neutral',
  CANCELLED: 'bad',
};

/**
 * Preventas y códigos de un evento: las fases de venta (preventa, socios, público, último momento y puerta), con su
 * línea de tiempo, y un renglón que se abre para editar cada una. La regla de negocio vive en la API.
 */
export function FasesSeccion({
  eventId,
  event,
  token,
  canWrite,
}: {
  eventId: string;
  event: unknown;
  token: string;
  canWrite: boolean;
}) {
  const evento = (typeof event === 'object' && event !== null ? event : {}) as Record<
    string,
    unknown
  >;
  const zona =
    typeof evento.timezone === 'string' && evento.timezone
      ? evento.timezone
      : 'America/Mexico_City';
  const empiezaEvento = typeof evento.startsAt === 'string' ? evento.startsAt : null;
  const [guardadas, setGuardadas] = useState<Fase[]>([]);
  const [borradores, setBorradores] = useState<Fase[]>([]);
  const [abierta, setAbierta] = useState<string | null>(null);
  const [cargando, setCargando] = useState(true);
  const [errorCarga, setErrorCarga] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const local = (iso: string) => aLocal(iso, zona);
  const iso = (l: string) => aIso(l, zona);

  async function cargar() {
    setCargando(true);
    setErrorCarga(null);
    try {
      const payload = await adminApi<unknown>(`/events/manage/${eventId}/sale-phases`, token);
      const lista = leerFases(payload, local);
      setGuardadas(lista);
      setBorradores(lista);
      setAbierta((actual) =>
        actual && lista.some((f) => f.id === actual) ? actual : (lista[0]?.id ?? null)
      );
    } catch (causa) {
      setErrorCarga(fallo(causa));
    } finally {
      setCargando(false);
    }
  }

  useEffect(() => {
    void cargar();
    // La zona y el evento no cambian la lista: se vuelve a leer al guardar.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventId, token]);

  function cambiar(id: string, parcial: Partial<Fase>) {
    setBorradores((actuales) => actuales.map((f) => (f.id === id ? { ...f, ...parcial } : f)));
    setAviso(null);
    setError(null);
  }

  function agregar() {
    const existente = borradores.find((f) => f.nueva);
    if (existente) {
      setAbierta(existente.id);
      return;
    }
    const creada = faseNueva((d) => formatLocalDateTime(d, zona), empiezaEvento);
    setBorradores((actuales) => [...actuales, creada]);
    setAbierta(creada.id);
    setAviso(null);
  }

  const pendientes = borradores.filter((f) => {
    if (f.nueva) return true;
    const base = guardadas.find((g) => g.id === f.id);
    return !base || Object.keys(cambiosDeFase(f, base, iso)).length > 0;
  });
  const sucio = pendientes.length > 0;
  const valido = pendientes.every(faseValida);

  async function guardar() {
    if (!sucio || !valido || guardando || !canWrite) return;
    setGuardando(true);
    setError(null);
    const lineas: string[] = [];
    const hechas = new Set<string>();
    let fallida: string | null = null;
    for (const f of pendientes) {
      const base = guardadas.find((g) => g.id === f.id) ?? null;
      try {
        if (f.nueva) {
          await adminApi(`/events/manage/${eventId}/sale-phases`, token, {
            method: 'POST',
            body: JSON.stringify(cuerpoDeFase(f, iso)),
          });
        } else if (base) {
          const cuerpo = cambiosDeFase(f, base, iso);
          if (Object.keys(cuerpo).length === 0) continue;
          await adminApi(`/events/manage/${eventId}/sale-phases/${f.id}`, token, {
            method: 'PUT',
            body: JSON.stringify(cuerpo),
          });
        }
        hechas.add(f.id);
        lineas.push(lineaDeCambio(f, base, channelLabel));
      } catch (causa) {
        fallida = fallo(causa);
        break;
      }
    }
    const pendientesAun = pendientes.filter((f) => !hechas.has(f.id));
    try {
      const lista = leerFases(
        await adminApi<unknown>(`/events/manage/${eventId}/sale-phases`, token),
        local
      );
      const conservadas = new Map(pendientesAun.filter((f) => !f.nueva).map((f) => [f.id, f]));
      const mezcladas = [
        ...lista.map((f) => conservadas.get(f.id) ?? f),
        ...pendientesAun.filter((f) => f.nueva),
      ];
      setGuardadas(lista);
      setBorradores(mezcladas);
      setAbierta((actual) => {
        if (pendientesAun[0]) return pendientesAun[0].id;
        if (actual && mezcladas.some((f) => f.id === actual)) return actual;
        return mezcladas.at(-1)?.id ?? null;
      });
    } catch (causa) {
      fallida = fallida ?? fallo(causa);
    }
    if (lineas.length) setAviso(lineas.join(' · '));
    if (fallida) setError(fallida);
    setGuardando(false);
  }

  const linea = useMemo(
    () =>
      lineaDeTiempo(
        borradores.flatMap((f) => {
          if (!f.desde || !f.hasta) return [];
          try {
            return [
              {
                id: f.id,
                nombre: f.nombre.trim() || 'Sin nombre',
                desde: new Date(aIso(f.desde, zona)).getTime(),
                hasta: new Date(aIso(f.hasta, zona)).getTime(),
                estado: f.estado,
              },
            ];
          } catch {
            return [];
          }
        }),
        Date.now()
      ),
    [borradores, zona]
  );

  if (cargando)
    return <div className={panel.esqueleto} aria-busy="true" aria-label="Cargando fases" />;
  if (errorCarga) {
    return (
      <V4State
        kind="error"
        title="No pudimos cargar las fases"
        action={
          <V4Button variant="primary" onClick={() => void cargar()}>
            Reintentar
          </V4Button>
        }
      >
        {errorCarga}
      </V4State>
    );
  }

  return (
    <section className={s.seccion} aria-label="Fases de venta">
      <header className={s.cabeza}>
        <div>
          <h2>Fases</h2>
          <p>Una fase abierta a la vez.</p>
        </div>
        {canWrite ? (
          <V4Button variant="secondary" onClick={agregar}>
            <V4Icon name="plus" size={18} />
            Agregar fase
          </V4Button>
        ) : null}
      </header>

      {linea.tramos.length > 0 ? (
        <V4Card className={s.lineaTarjeta} aria-label="Línea de tiempo de las fases">
          <div className={s.linea}>
            <div className={s.barra} aria-hidden="true">
              {linea.tramos.map((t) => (
                <span
                  key={t.id}
                  className={s.tramo}
                  data-estado={t.estado}
                  style={{ left: `${t.izquierda}%`, width: `${t.ancho}%` }}
                />
              ))}
              {linea.hoy != null ? (
                <span className={s.hoy} style={{ left: `${linea.hoy}%` }}>
                  <em>
                    Hoy ·{' '}
                    {texto(Date.now(), zona, { weekday: 'short', day: 'numeric', month: 'short' })}
                  </em>
                </span>
              ) : null}
            </div>
            <ol className={s.nombresLinea}>
              {linea.tramos.map((t) => (
                <li key={t.id} style={{ left: `${t.izquierda}%` }}>
                  <strong>{t.nombre}</strong>
                  <span>
                    {texto(t.desde, zona, { day: 'numeric', month: 'short' })} –{' '}
                    {texto(t.hasta, zona, { day: 'numeric', month: 'short' })}
                  </span>
                </li>
              ))}
            </ol>
          </div>
        </V4Card>
      ) : null}

      {borradores.length === 0 ? (
        <V4Card>
          <V4State
            icon="ticket"
            title="Todavía no hay fases"
            action={
              canWrite ? (
                <V4Button variant="primary" onClick={agregar}>
                  Agregar fase
                </V4Button>
              ) : undefined
            }
          >
            Una fase es un periodo de venta con su precio, su cupo y, si quieres, su código.
          </V4State>
        </V4Card>
      ) : (
        <V4Card className={s.lista}>
          {borradores.map((f) => {
            const abiertaAhora = abierta === f.id;
            return (
              <div key={f.id} className={s.fase} data-abierta={abiertaAhora}>
                <button
                  type="button"
                  className={s.fila}
                  aria-expanded={abiertaAhora}
                  onClick={() => setAbierta(abiertaAhora ? null : f.id)}
                >
                  <span className={s.nombreFase}>
                    <strong>{f.nombre.trim() || 'Sin nombre'}</strong>
                    <span>
                      {cuando(f.desde, zona)} → {cuando(f.hasta, zona)}
                    </span>
                  </span>
                  <V4Tag tone={TONO_TIPO[f.tipo] ?? 'neutral'}>{etiquetaDe(TIPOS, f.tipo)}</V4Tag>
                  <V4Tag tone={TONO_ESTADO[f.estado] ?? 'neutral'}>
                    {etiquetaDe(ESTADOS, f.estado)}
                  </V4Tag>
                  <span className={s.cupoFila}>
                    <em>Cupo</em> <strong>{cupoTexto(f.cupo)}</strong>
                  </span>
                  <V4Icon name="caret-down" size={18} />
                </button>
                {abiertaAhora ? (
                  <FormularioFase
                    fase={f}
                    zona={zona}
                    puedeEditar={canWrite}
                    onCambio={(p) => cambiar(f.id, p)}
                  />
                ) : null}
              </div>
            );
          })}
          {error ? (
            <div className={s.pieAviso}>
              <Aviso tono="malo">{error}</Aviso>
            </div>
          ) : null}
          {canWrite ? (
            <div className={panel.guardaBarra}>
              <p aria-live="polite">
                {sucio && !valido
                  ? 'La fase necesita nombre, inicio y un fin posterior.'
                  : sucio
                    ? 'Sin guardar'
                    : (aviso ?? 'No hay cambios')}
              </p>
              <V4Button
                variant="primary"
                disabled={!sucio || !valido || guardando}
                onClick={() => void guardar()}
              >
                {guardando ? 'Guardando' : 'Guardar cambios'}
              </V4Button>
            </div>
          ) : null}
        </V4Card>
      )}
    </section>
  );
}

function FormularioFase({
  fase,
  zona,
  puedeEditar,
  onCambio,
}: {
  fase: Fase;
  zona: string;
  puedeEditar: boolean;
  onCambio: (parcial: Partial<Fase>) => void;
}) {
  const sol = !puedeEditar;
  return (
    <div className={s.formulario}>
      <label className={panel.campo}>
        <span>Nombre de la fase</span>
        <input
          value={fase.nombre}
          readOnly={sol}
          onChange={(e) => onCambio({ nombre: e.target.value })}
        />
        <small>Único por evento.</small>
      </label>
      <div className={panel.campo}>
        <span>Tipo de fase</span>
        <V4Segmented
          label="Tipo de fase"
          value={fase.tipo}
          options={TIPOS.map((t) => ({ value: t.value, label: t.label }))}
          onChange={(tipo) => !sol && onCambio({ tipo })}
        />
      </div>
      <label className={panel.campo}>
        <span>Código de acceso</span>
        <input
          value={fase.codigo}
          readOnly={sol}
          placeholder="Ninguno"
          autoComplete="off"
          onChange={(e) => onCambio({ codigo: e.target.value })}
        />
        <small>
          {fase.codigo.trim()
            ? 'Solo entra quien escriba este código.'
            : 'Sin código, entra cualquiera que pueda comprar.'}
        </small>
      </label>
      <div className={panel.campo}>
        <span>Estado de la fase</span>
        <V4Segmented
          label="Estado de la fase"
          value={fase.estado}
          options={ESTADOS.map((t) => ({ value: t.value, label: t.label }))}
          onChange={(estado) => !sol && onCambio({ estado })}
        />
      </div>
      <label className={panel.campo}>
        <span>Inicio de la fase</span>
        <input
          type="datetime-local"
          value={fase.desde}
          readOnly={sol}
          onChange={(e) => onCambio({ desde: e.target.value })}
        />
        <small>Abre la venta de esta fase.</small>
      </label>
      <label className={panel.campo}>
        <span>Fin de la fase</span>
        <input
          type="datetime-local"
          value={fase.hasta}
          readOnly={sol}
          onChange={(e) => onCambio({ hasta: e.target.value })}
        />
        <small>
          No puede pasar del inicio del evento, salvo en puerta. Hora de{' '}
          {zona.split('/').pop()?.replace(/_/g, ' ')}.
        </small>
      </label>
      <div className={panel.campo}>
        <span>Canales de la fase</span>
        <Canales
          valor={fase.canales}
          puedeEditar={puedeEditar}
          onCambio={(canales) => onCambio({ canales })}
        />
        <small>
          {fase.canales.length === 0
            ? 'Se vende en todos los canales.'
            : 'Solo se vende en los canales elegidos.'}
        </small>
      </div>
      <div className={panel.campo}>
        <span>Cupo de la fase</span>
        <div className={s.contadorConAccion}>
          {puedeEditar ? (
            <Contador
              etiqueta="cupo de la fase"
              valor={fase.cupo}
              min={1}
              max={100}
              sufijo="%"
              onCambio={(cupo) => onCambio({ cupo })}
            />
          ) : (
            <strong>{cupoTexto(fase.cupo)}</strong>
          )}
          {puedeEditar && fase.cupo != null ? (
            <button
              type="button"
              className={panel.accionTexto}
              onClick={() => onCambio({ cupo: null })}
            >
              Sin tope
            </button>
          ) : (
            <span className={panel.suave}>Sin tope</span>
          )}
        </div>
        <small>Qué parte del aforo puede vender esta fase.</small>
      </div>
      <div className={panel.campo}>
        <span>Máximo por orden en la fase</span>
        <div className={s.contadorConAccion}>
          {puedeEditar ? (
            <Contador
              etiqueta="máximo por orden en la fase"
              valor={fase.maximoPorOrden}
              min={1}
              max={null}
              onCambio={(maximoPorOrden) => onCambio({ maximoPorOrden })}
            />
          ) : (
            <strong>{fase.maximoPorOrden ?? 'El de la zona'}</strong>
          )}
          {puedeEditar && fase.maximoPorOrden != null ? (
            <button
              type="button"
              className={panel.accionTexto}
              onClick={() => onCambio({ maximoPorOrden: null })}
            >
              El de la zona
            </button>
          ) : (
            <span className={panel.suave}>El de la zona</span>
          )}
        </div>
        <small>Si no lo fijas, vale el máximo de cada zona.</small>
      </div>
      <div className={panel.campo}>
        <span>Descuento de la fase</span>
        {puedeEditar ? (
          <Contador
            etiqueta="descuento de la fase"
            valor={fase.descuento}
            min={0}
            max={100}
            sufijo="%"
            onCambio={(descuento) => onCambio({ descuento })}
          />
        ) : (
          <strong>{fase.descuento} %</strong>
        )}
      </div>
      <div className={panel.campo}>
        <span>Prioridad</span>
        {puedeEditar ? (
          <Contador
            etiqueta="prioridad"
            valor={fase.prioridad}
            min={0}
            max={null}
            onCambio={(prioridad) => onCambio({ prioridad })}
          />
        ) : (
          <strong>{fase.prioridad}</strong>
        )}
        <small>Si dos fases coinciden, va primero la de número menor.</small>
      </div>
      <label className={panel.campo}>
        <span>Notas de la fase</span>
        <input
          value={fase.notas}
          readOnly={sol}
          placeholder="—"
          onChange={(e) => onCambio({ notas: e.target.value })}
        />
        <small>Solo lo ve tu equipo.</small>
      </label>
    </div>
  );
}

function Canales({
  valor,
  puedeEditar,
  onCambio,
}: {
  valor: string[];
  puedeEditar: boolean;
  onCambio: (canales: string[]) => void;
}) {
  const texto = canalesTexto(valor, channelLabel);
  if (!puedeEditar) return <strong>{texto}</strong>;
  return (
    <details className={s.canales}>
      <summary>
        <span className={s.chips}>
          {valor.length === 0 ? (
            <V4Tag tone="gold">Todos</V4Tag>
          ) : (
            valor.map((c) => (
              <V4Tag key={c} tone="gold">
                {channelLabel(c)}
              </V4Tag>
            ))
          )}
        </span>
        <V4Icon name="caret-down" size={18} />
      </summary>
      <div className={s.opciones} role="group" aria-label="Canales de la fase">
        <p>Sin elegir ninguno se venden en los trece canales.</p>
        {CANALES.map((c) => (
          <label key={c} className={s.opcion}>
            <input
              type="checkbox"
              checked={valor.includes(c)}
              onChange={(e) =>
                onCambio(e.target.checked ? [...valor, c] : valor.filter((x) => x !== c))
              }
            />
            <span>{channelLabel(c)}</span>
          </label>
        ))}
      </div>
    </details>
  );
}
