'use client';

/**
 * La puerta con el sistema único: cámara en el visor, tres respuestas grandes y lo demás debajo. Validar (con y sin
 * red), dejar pasar a mano, buscar sin teléfono, la lista descargada y la cola siguen en `app/acceso/page.tsx`.
 */
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { eventWhen } from '@boletera/shared';
import { formatDateTime, formatEventDate, formatTime } from '@boletera/ui';
import { Cabecera, Glifo, Estado } from '@boletera/ui/src/sistema';
import { crearLector } from '@/components/v5/EscanerCamara';
import { useLectorUsb } from '@/lib/use-lector-usb';
import { getTaquillaUser } from '@/lib/auth';
import { puedeAbrir, useModulos } from '@/lib/modulos';
import { CajaMarco } from './CajaMarco';
import { Partes } from './comunes';
import './caja-sistema.scss';

export type LecturaPuerta = {
  verdict: string;
  title: string;
  detail: string;
  extra?: string;
  at: number;
  tone?: 'warn';
  decide?: unknown;
  code?: string;
  eventTitle?: string;
  section?: string | null;
  row?: string | null;
  seat?: string | null;
  holderName?: string | null;
  ticketType?: string | null;
  doorNote?: string | null;
};

type Evento = {
  id: string;
  title: string;
  startsAt: string;
  timezone?: string | null;
  venue?: { name: string; timezone?: string | null };
};

export type ModeloPuerta = {
  eventos: readonly Evento[];
  eventosListos: boolean;
  eventoId: string;
  zonaHoraria?: string;
  onEvento: (id: string) => void;
  zona: string;
  onZona: (z: string) => void;
  modo: 'ENTRY' | 'EXIT';
  onModo: (m: 'ENTRY' | 'EXIT') => void;
  codigo: string;
  entrada: RefObject<HTMLInputElement | null>;
  onCodigo: (c: string) => void;
  onEscanear: (raw: string) => void;
  ocupado: boolean;
  resultado: LecturaPuerta | null;
  historial: readonly LecturaPuerta[];
  onSiguiente: () => void;
  preguntaPasar: boolean;
  quien: string;
  onPreguntarPasar: (v: boolean) => void;
  onDejarPasar: () => void;
  vivo: {
    admitted: number;
    expected: number;
    remaining: number;
    insideNow?: number;
    exited?: number;
    lastTenMinutes: number;
    byGate: readonly {
      zoneId: string | null;
      name: string;
      admitted: number;
      exited?: number;
      inside?: number;
    }[];
  } | null;
  turno: { pasaron: number; porMinuto: number; rechazos: number };
  enLinea: boolean;
  porSubir: number;
  onSubir: () => void;
  lista: { count: number; complete: boolean; issuedAt: string } | null;
  descargando: number | null;
  onDescargar: () => void;
  conflictos: readonly {
    id?: number | string;
    ticketId: string;
    kind?: string;
    reason?: string;
    firstScanAt?: string | null;
    firstScanZoneId?: string | null;
    firstScanBy?: string | null;
    attemptedAt: string;
  }[];
  onRevisados: () => void;
  busqueda: {
    q: string;
    onQ: (q: string) => void;
    onBuscar: () => void;
    ocupado: boolean;
    error: string | null;
    hallados: readonly {
      id: string;
      code: string;
      buyerName: string | null;
      holderName: string | null;
      section: string | null;
      ticketType: string | null;
    }[];
    confirmar: string | null;
    nombre: string;
    onElegir: (id: string, nombre: string) => void;
    onNombre: (n: string) => void;
    onAdmitir: (id: string) => void;
  };
  aviso: string | null;
};

type Tono = 'ok' | 'ya' | 'no';

function tonoDe(o: LecturaPuerta): Tono {
  if (o.verdict === 'OK' || o.verdict === 'OFFLINE_OK') return 'ok';
  if (o.verdict === 'DUPLICATE' || o.verdict === 'CHECK' || o.verdict === 'OFFLINE_UNVERIFIABLE') {
    return 'ya';
  }
  return o.tone === 'warn' ? 'ya' : 'no';
}

/** El título llega en mayúsculas («YA ENTRÓ»): se dice como frase. */
function frase(t: string): string {
  if (t === 'OTRA FUNCIÓN') return 'No es de esta función';
  return t.charAt(0) + t.slice(1).toLowerCase();
}

function lugarDe(o: LecturaPuerta): string {
  if (o.row === 'GA') return [o.section, 'Entrada general'].filter(Boolean).join(' · ');
  return [o.section, o.row ? `Fila ${o.row}` : null, o.seat].filter(Boolean).join(' · ');
}

const hora = (ms: number | string, zona?: string) => formatTime(new Date(ms), zona);

type EstadoCamara =
  | 'apagada'
  | 'pidiendo'
  | 'leyendo'
  | 'sinPermiso'
  | 'sinCamara'
  | 'ocupada'
  | 'inseguro'
  | 'error';

const SIN_CAMARA: Partial<Record<EstadoCamara, string>> = {
  sinPermiso: 'Sin permiso de cámara. Actívalo junto a la dirección, o usa el lector o el teclado.',
  sinCamara: 'Este equipo no tiene cámara. Usa el lector USB o escribe el código.',
  ocupada: 'La cámara está ocupada en otra aplicación.',
  inseguro: 'La cámara pide conexión segura (https).',
  error: 'No se pudo abrir la cámara.',
};

type Linterna = { encendida: boolean; alternar: () => void } | null;

/**
 * Cámara encendida en el visor: lee sola un código tras otro. El mismo código no se vuelve a leer mientras siga a la
 * vista (quien muestra su boleto no queda como «ya entró»).
 */
function useCamara(video: RefObject<HTMLVideoElement | null>, onCodigo: (raw: string) => boolean) {
  const [estado, setEstado] = useState<EstadoCamara>('apagada');
  const [quiere, setQuiere] = useState(false);
  const [linterna, setLinterna] = useState<Linterna>(null);
  const cb = useRef(onCodigo);
  cb.current = onCodigo;

  // Con el permiso ya dado, se enciende sola; si no, espera el toque (el navegador lo pregunta entonces).
  useEffect(() => {
    let vivo = true;
    navigator.permissions
      ?.query({ name: 'camera' as PermissionName })
      .then((p) => {
        if (vivo && p.state === 'granted') setQuiere(true);
      })
      .catch(() => undefined);
    return () => {
      vivo = false;
    };
  }, []);

  useEffect(() => {
    if (!quiere) return;
    let stream: MediaStream | null = null;
    let raf = 0;
    let parado = false;
    let leyendo = false;
    let ultimo = 0;
    let visto = { codigo: '', en: 0 };

    async function arrancar() {
      if (!window.isSecureContext) return setEstado('inseguro');
      if (!navigator.mediaDevices?.getUserMedia) return setEstado('sinCamara');
      setEstado('pidiendo');
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
      } catch (cause) {
        const nombre = cause instanceof DOMException ? cause.name : '';
        if (!parado) {
          setEstado(
            nombre === 'NotAllowedError' || nombre === 'SecurityError'
              ? 'sinPermiso'
              : nombre === 'NotFoundError' || nombre === 'OverconstrainedError'
                ? 'sinCamara'
                : nombre === 'NotReadableError'
                  ? 'ocupada'
                  : 'error'
          );
        }
        return;
      }
      if (parado) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      const v = video.current;
      if (!v) return;
      v.srcObject = stream;
      try {
        await v.play();
      } catch {
        /* autoplay lo resuelve */
      }
      const pista = stream.getVideoTracks()[0];
      const caps = pista?.getCapabilities?.() as { torch?: boolean } | undefined;
      if (pista && caps?.torch) {
        let encendida = false;
        const alternar = () => {
          encendida = !encendida;
          void pista
            .applyConstraints({ advanced: [{ torch: encendida } as MediaTrackConstraintSet] })
            .then(() => setLinterna({ encendida, alternar }))
            .catch(() => undefined);
        };
        setLinterna({ encendida: false, alternar });
      }
      let leer: (v: HTMLVideoElement) => Promise<string | null>;
      try {
        leer = await crearLector();
      } catch {
        if (!parado) setEstado('error');
        return;
      }
      if (parado) return;
      setEstado('leyendo');
      const paso = () => {
        if (parado) return;
        raf = requestAnimationFrame(paso);
        const cuadro = video.current;
        const ahora = performance.now();
        if (!cuadro || cuadro.readyState < 2 || leyendo || ahora - ultimo < 160) return;
        ultimo = ahora;
        leyendo = true;
        leer(cuadro)
          .then((valor) => {
            if (!valor || parado) return;
            const t = performance.now();
            if (valor === visto.codigo && t - visto.en < 3000) {
              visto.en = t;
              return;
            }
            if (cb.current(valor)) {
              visto = { codigo: valor, en: t };
              navigator.vibrate?.(60);
            }
          })
          .catch(() => undefined)
          .finally(() => {
            leyendo = false;
          });
      };
      raf = requestAnimationFrame(paso);
    }

    const alOcultar = () => {
      if (document.visibilityState === 'hidden') setQuiere(false);
    };
    document.addEventListener('visibilitychange', alOcultar);
    void arrancar();
    return () => {
      parado = true;
      cancelAnimationFrame(raf);
      document.removeEventListener('visibilitychange', alOcultar);
      stream?.getTracks().forEach((t) => t.stop());
      setLinterna(null);
      setEstado('apagada');
    };
  }, [quiere, video]);

  const activar = useCallback(() => {
    setQuiere(false);
    window.setTimeout(() => setQuiere(true), 0);
  }, []);

  return { estado, activar, linterna };
}

/** A quien la API no deja escanear no se le abre la cámara ni se le pide una función. */
export function Puerta({ m }: { m: ModeloPuerta }) {
  const [role, setRole] = useState<string | null>(null);
  useEffect(() => setRole(getTaquillaUser()?.role ?? ''), []);
  const modulos = useModulos(role);
  if (!modulos) return null;
  if (puedeAbrir('/acceso', modulos)) return <PuertaAbierta m={m} />;
  return (
    <CajaMarco activo="/acceso" clase="p-puerta">
      {() => (
        <>
          <Cabecera titulo="Puerta" />
          <Estado glifo="lock-simple" titulo="Tu perfil no opera la puerta">
            La opera el personal de puerta, la taquilla o un administrador.
          </Estado>
        </>
      )}
    </CajaMarco>
  );
}

function PuertaAbierta({ m }: { m: ModeloPuerta }) {
  const video = useRef<HTMLVideoElement>(null);
  const ocupado = useRef(m.ocupado);
  ocupado.current = m.ocupado;
  const escanear = useRef(m.onEscanear);
  escanear.current = m.onEscanear;
  const camara = useCamara(video, (raw) => {
    if (ocupado.current) return false;
    escanear.current(raw);
    return true;
  });
  useLectorUsb((raw) => escanear.current(raw));
  const [escribiendo, setEscribiendo] = useState(false);
  const [verCifras, setVerCifras] = useState(false);

  const r = m.resultado;
  const tono = r ? tonoDe(r) : null;
  const solo = Boolean(r && !r.decide && !r.doorNote);
  const siguiente = useRef(m.onSiguiente);
  siguiente.current = m.onSiguiente;
  const marca = r?.at;
  useEffect(() => {
    if (!marca || !solo) return;
    const t = window.setTimeout(() => siguiente.current(), tono === 'ok' ? 2500 : 6000);
    return () => window.clearTimeout(t);
  }, [marca, solo, tono]);

  const evento = m.eventos.find((e) => e.id === m.eventoId) ?? null;
  const cuando = evento ? eventWhen(evento.startsAt, evento) : null;
  const sub = evento
    ? [
        cuando
          ? `${cuando.today ? 'Hoy' : formatEventDate(evento.startsAt, cuando.zone)} · ${cuando.time}`
          : '',
        cuando?.note ?? '',
        evento.title,
        m.zona.trim() ? `Puerta ${m.zona.trim()}` : '',
      ]
        .filter(Boolean)
        .join(' · ')
    : m.eventosListos
      ? 'Elige la función de esta puerta'
      : 'Cargando funciones…';

  const dentro = m.vivo ? (m.vivo.insideNow ?? m.vivo.admitted) : 0;
  const avance = m.vivo?.expected ? Math.min(100, (dentro / m.vivo.expected) * 100) : 0;
  const motivoCamara = SIN_CAMARA[camara.estado];

  return (
    <CajaMarco activo="/acceso" clase="p-puerta">
      {() => (
        <>
          <Cabecera
            titulo="Puerta"
            sub={<Partes de={sub} />}
            acciones={
              <>
                {m.porSubir > 0 ? (
                  <button type="button" className="pill warn" onClick={m.onSubir}>
                    {m.porSubir} por subir
                  </button>
                ) : null}
                {camara.linterna ? (
                  <button
                    type="button"
                    className="circ"
                    aria-label="Linterna"
                    aria-pressed={camara.linterna.encendida}
                    onClick={camara.linterna.alternar}
                  >
                    <Glifo nombre="flashlight" tam={24} />
                  </button>
                ) : null}
              </>
            }
          />

          {m.enLinea ? null : (
            <p className="aviso" role="status">
              <Glifo nombre="wifi-slash" tam={20} />
              <span>
                <b>Sin señal: se sigue validando</b>
                <span>
                  {m.lista
                    ? `Con la lista descargada a las ${hora(m.lista.issuedAt, m.zonaHoraria)}.`
                    : 'No hay lista descargada: solo se puede volver cuando haya señal.'}
                  {m.porSubir > 0 ? ` ${m.porSubir} escaneos suben solos al volver la señal.` : ''}
                </span>
              </span>
            </p>
          )}
          {m.aviso ? (
            <p className="aviso" role="status">
              <span>
                <b>{m.aviso}</b>
              </span>
            </p>
          ) : null}
          {m.eventoId && !m.lista ? (
            <div className="aviso">
              <span>
                <b>Sin lista descargada</b>
                <span>Descárgala antes de abrir puertas para validar sin señal.</span>
              </span>
              <button
                type="button"
                className="btn"
                disabled={m.descargando != null}
                onClick={m.onDescargar}
              >
                {m.descargando != null ? 'Descargando…' : 'Descargar lista'}
              </button>
            </div>
          ) : null}

          <div className="dos puerta">
            <div className="col">
              <div className="seg modo" role="group" aria-label="Modo de escaneo">
                <button
                  type="button"
                  className={m.modo === 'ENTRY' ? 'on' : undefined}
                  aria-pressed={m.modo === 'ENTRY'}
                  onClick={() => m.onModo('ENTRY')}
                >
                  Entrada
                </button>
                <button
                  type="button"
                  className={m.modo === 'EXIT' ? 'on' : undefined}
                  aria-pressed={m.modo === 'EXIT'}
                  onClick={() => m.onModo('EXIT')}
                >
                  Salida
                </button>
              </div>

              <div className={`visor${camara.estado === 'leyendo' ? ' viva' : ''}`}>
                <video ref={video} autoPlay muted playsInline aria-hidden="true" />
                <span className="marco" aria-hidden="true">
                  <Glifo nombre="qr-code" tam={64} />
                </span>
                {camara.estado === 'leyendo' ? (
                  <p>{m.modo === 'EXIT' ? 'Salida: a' : 'A'}punta al código del boleto</p>
                ) : motivoCamara ? (
                  <p>{motivoCamara}</p>
                ) : (
                  <button type="button" className="btn pri" onClick={camara.activar}>
                    <Glifo nombre="camera" tam={20} />
                    <span>
                      {camara.estado === 'pidiendo' ? 'Abriendo la cámara…' : 'Leer con la cámara'}
                    </span>
                  </button>
                )}

                <div aria-live="assertive" aria-atomic="true">
                  {r && tono ? (
                    <div className={`res ${tono}`} key={r.at}>
                      <span className="sello" aria-hidden="true">
                        <Glifo
                          nombre={tono === 'ok' ? 'check' : tono === 'ya' ? 'warning' : 'x'}
                          peso="bold"
                          tam={48}
                        />
                      </span>
                      <b>{frase(r.title)}</b>
                      {tono === 'ok' ? (
                        <>
                          {r.holderName ? <p>{r.holderName}</p> : null}
                          <p>
                            {[r.ticketType, lugarDe(r) || r.eventTitle || r.detail]
                              .filter(Boolean)
                              .join(' · ')}
                            {r.verdict === 'OFFLINE_OK' ? ' · sin red' : ''}
                          </p>
                          {r.doorNote ? <p className="nota">Revisa: {r.doorNote}</p> : null}
                        </>
                      ) : (
                        <>
                          <p>{r.detail}</p>
                          {r.extra ? <p className="chico">{r.extra}</p> : null}
                          {lugarDe(r) ? <p className="chico">{lugarDe(r)}</p> : null}
                        </>
                      )}
                      {r.code ? <code>{r.code}</code> : null}

                      {r.decide ? (
                        m.preguntaPasar ? (
                          <div className="botones">
                            <p className="chico">
                              ¿Lo dejas pasar? Queda anotado a nombre de {m.quien}.
                            </p>
                            <button
                              type="button"
                              className="btn"
                              disabled={m.ocupado}
                              onClick={m.onDejarPasar}
                            >
                              Sí, dejar pasar
                            </button>
                            <button
                              type="button"
                              className="btn"
                              onClick={() => m.onPreguntarPasar(false)}
                            >
                              No
                            </button>
                          </div>
                        ) : (
                          <div className="botones">
                            <button
                              type="button"
                              className="btn"
                              onClick={() => m.onPreguntarPasar(true)}
                            >
                              Dejar pasar a mano
                            </button>
                          </div>
                        )
                      ) : null}
                      {solo ? (
                        <>
                          <button type="button" className="vuelve" onClick={m.onSiguiente}>
                            Vuelve a leer solo
                          </button>
                          <span
                            className="cuenta"
                            aria-hidden="true"
                            style={{ animationDuration: tono === 'ok' ? '2.5s' : '6s' }}
                          />
                        </>
                      ) : (
                        <button type="button" className="btn sigue" onClick={m.onSiguiente}>
                          Escanear siguiente
                        </button>
                      )}
                    </div>
                  ) : null}
                </div>
              </div>

              {escribiendo ? (
                <form
                  className="busca"
                  onSubmit={(e) => {
                    e.preventDefault();
                    m.onEscanear(m.codigo);
                  }}
                >
                  <label className="campo">
                    <Glifo nombre="keyboard" tam={20} />
                    <span className="vh">
                      {m.modo === 'EXIT' ? 'Código para salida' : 'Código del boleto'}
                    </span>
                    <input
                      ref={m.entrada}
                      id="access-scan"
                      autoFocus
                      autoComplete="off"
                      spellCheck={false}
                      placeholder="Escanea o escribe"
                      value={m.codigo}
                      onChange={(e) => m.onCodigo(e.target.value)}
                    />
                  </label>
                  <button
                    type="submit"
                    className="btn pri"
                    disabled={m.ocupado || !m.codigo.trim()}
                  >
                    {m.ocupado ? 'Validando…' : m.modo === 'EXIT' ? 'Registrar salida' : 'Validar'}
                  </button>
                </form>
              ) : (
                <button
                  type="button"
                  className="btn lin bloque"
                  onClick={() => setEscribiendo(true)}
                >
                  <Glifo nombre="keyboard" tam={20} />
                  <span>Escribir código</span>
                </button>
              )}
            </div>

            <div className="col">
              <section className="card aforo" aria-label="Toda la función">
                <button
                  type="button"
                  className="figs"
                  aria-expanded={verCifras}
                  onClick={() => setVerCifras((v) => !v)}
                >
                  <span className="fig grande">
                    <span>
                      Entraron <Glifo nombre={verCifras ? 'caret-down' : 'caret-right'} tam={16} />
                    </span>
                    <b>{m.vivo ? m.vivo.admitted.toLocaleString('es-MX') : '—'}</b>
                  </span>
                  <span className="fig grande">
                    <span>Faltan</span>
                    <b>{m.vivo ? m.vivo.remaining.toLocaleString('es-MX') : '—'}</b>
                  </span>
                </button>
                <span
                  className="barra"
                  role="progressbar"
                  aria-label="Personas dentro del recinto"
                  aria-valuemin={0}
                  aria-valuemax={m.vivo?.expected || 1}
                  aria-valuenow={dentro}
                >
                  <u style={{ width: `${avance}%` }} />
                </span>
                {verCifras ? (
                  <dl className="cifras">
                    <dt>Dentro ahora</dt>
                    <dd>{m.vivo ? dentro.toLocaleString('es-MX') : '—'}</dd>
                    <dt>Salieron</dt>
                    <dd>{m.vivo ? (m.vivo.exited ?? 0).toLocaleString('es-MX') : '—'}</dd>
                    <dt>Últimos 10 min</dt>
                    <dd>{m.vivo ? m.vivo.lastTenMinutes.toLocaleString('es-MX') : '—'}</dd>
                    {m.vivo?.byGate.map((g) => (
                      <div key={g.zoneId ?? 'sin'} className="puertas">
                        <dt>{g.name}</dt>
                        <dd>{(g.inside ?? g.admitted).toLocaleString('es-MX')}</dd>
                      </div>
                    ))}
                  </dl>
                ) : null}
                <p className="sub">
                  <Partes
                    de={[
                      `Tú: ${m.turno.pasaron} pasaron`,
                      `${m.turno.porMinuto} por minuto`,
                      `${m.turno.rechazos} rechazos`,
                    ]}
                  />
                </p>
              </section>

              <h2>Últimos escaneos</h2>
              {m.historial.length === 0 ? (
                <p className="sub">Aún no hay escaneos en esta sesión.</p>
              ) : (
                <ul className="lista">
                  {m.historial.slice(0, 6).map((h) => {
                    const t = tonoDe(h);
                    return (
                      <li key={h.at}>
                        <div className="fila">
                          <span className="tx">
                            <b className="tt">{lugarDe(h) || h.eventTitle || h.code || '—'}</b>
                            <span>{hora(h.at, m.zonaHoraria)}</span>
                          </span>
                          <span
                            className={
                              t === 'ok' ? 'pill ok' : t === 'ya' ? 'pill warn' : 'pill bad'
                            }
                          >
                            {frase(h.title)}
                          </span>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}

              <details className="card plegable">
                <summary>Buscar sin teléfono</summary>
                <p className="sub">
                  Nombre, correo o folio. Confirma el nombre antes de dejar pasar.
                </p>
                <form
                  className="busca"
                  onSubmit={(e) => {
                    e.preventDefault();
                    m.busqueda.onBuscar();
                  }}
                >
                  <label className="campo">
                    <Glifo nombre="magnifying-glass" tam={20} />
                    <span className="vh">Nombre, correo o folio</span>
                    <input
                      id="access-lookup"
                      autoComplete="off"
                      placeholder="Nombre, correo o folio"
                      value={m.busqueda.q}
                      onChange={(e) => m.busqueda.onQ(e.target.value)}
                    />
                  </label>
                  <button
                    type="submit"
                    className="btn"
                    disabled={m.busqueda.ocupado || m.busqueda.q.trim().length < 2 || !m.eventoId}
                  >
                    {m.busqueda.ocupado ? 'Buscando…' : 'Buscar'}
                  </button>
                </form>
                {m.busqueda.error ? <p className="sub">{m.busqueda.error}</p> : null}
                <ul>
                  {m.busqueda.hallados.map((t) => (
                    <li key={t.id} className="hallado">
                      <span className="tx">
                        <b>{t.holderName || t.buyerName || 'Sin nombre'}</b>
                        <span>{[t.code, t.ticketType, t.section].filter(Boolean).join(' · ')}</span>
                      </span>
                      {m.busqueda.confirmar === t.id ? (
                        <form
                          className="busca"
                          onSubmit={(e) => {
                            e.preventDefault();
                            m.busqueda.onAdmitir(t.id);
                          }}
                        >
                          <label className="campo">
                            <span className="vh">Escribe el nombre del titular</span>
                            <input
                              autoComplete="off"
                              placeholder="Nombre del titular"
                              value={m.busqueda.nombre}
                              onChange={(e) => m.busqueda.onNombre(e.target.value)}
                            />
                          </label>
                          <button
                            type="submit"
                            className="btn pri"
                            disabled={m.busqueda.ocupado || !m.busqueda.nombre.trim()}
                          >
                            {m.modo === 'EXIT' ? 'Registrar salida' : 'Admitir'}
                          </button>
                        </form>
                      ) : (
                        <button
                          type="button"
                          className="btn"
                          onClick={() => m.busqueda.onElegir(t.id, t.buyerName || '')}
                        >
                          Elegir
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </details>

              <details
                className="card plegable"
                open={m.eventosListos && !m.eventoId ? true : undefined}
              >
                <summary>Ajustes de la puerta</summary>
                <label className="rotulo">
                  <span>Función</span>
                  <span className="campo">
                    <select value={m.eventoId} onChange={(e) => m.onEvento(e.target.value)}>
                      {m.eventoId ? null : <option value="">Sin función</option>}
                      {m.eventos.map((e) => (
                        <option key={e.id} value={e.id}>
                          {e.title}
                        </option>
                      ))}
                    </select>
                  </span>
                </label>
                <label className="rotulo">
                  <span>Zona de acceso</span>
                  <span className="campo">
                    <input
                      id="access-zone"
                      autoComplete="off"
                      placeholder="Zona (opcional)"
                      value={m.zona}
                      onChange={(e) => m.onZona(e.target.value)}
                    />
                  </span>
                </label>
                <div className="lista-descargada">
                  <span className="tx">
                    <b>
                      {m.lista
                        ? m.lista.complete
                          ? 'Lista completa'
                          : 'Lista incompleta'
                        : 'Sin lista descargada'}
                    </b>
                    <span>
                      {m.lista
                        ? `${m.lista.count} boletos · ${formatDateTime(new Date(m.lista.issuedAt), m.zonaHoraria)}`
                        : 'Para validar sin señal.'}
                    </span>
                  </span>
                  <button
                    type="button"
                    className="btn"
                    disabled={m.descargando != null || !m.eventoId}
                    onClick={m.onDescargar}
                  >
                    {m.descargando != null ? `Descargando ${m.descargando}` : 'Descargar'}
                  </button>
                </div>
              </details>

              {m.conflictos.length > 0 ? (
                <details className="card plegable" open>
                  <summary>
                    {m.conflictos.length} {m.conflictos.length === 1 ? 'conflicto' : 'conflictos'}{' '}
                    al subir
                  </summary>
                  <p className="sub">
                    El resto del lote sí se aplicó. Estos no, o quedan por revisar en el panel.
                  </p>
                  <ul>
                    {m.conflictos.slice(0, 25).map((c) => (
                      <li key={c.id ?? c.ticketId} className="hallado">
                        <span className="tx">
                          <code>{c.ticketId}</code>
                          <span>
                            {c.kind === 'unverified'
                              ? 'Entró sin comprobar · revisar en el panel'
                              : c.kind === 'rejected'
                                ? `Rechazado: ${c.reason ?? 'sin motivo'}`
                                : `Ya usado · primer paso ${
                                    c.firstScanAt
                                      ? formatDateTime(new Date(c.firstScanAt), m.zonaHoraria)
                                      : 'desconocido'
                                  }${c.firstScanZoneId ? ` · puerta ${c.firstScanZoneId}` : ''}${
                                    c.firstScanBy ? ` · operador ${c.firstScanBy}` : ''
                                  }`}{' '}
                            · {hora(c.attemptedAt, m.zonaHoraria)}
                          </span>
                        </span>
                      </li>
                    ))}
                  </ul>
                  <button type="button" className="btn" onClick={m.onRevisados}>
                    Marcar revisados
                  </button>
                </details>
              ) : null}

              <details className="card plegable">
                <summary>Qué valida sin red</summary>
                <ul className="notas">
                  <li>Que el boleto pertenecía a la función al descargar la lista.</li>
                  <li>El estado (vendido o ya usado) es el de ese momento.</li>
                  <li>Detecta repetidos del mismo boleto en este equipo.</li>
                  <li>Nada se pierde: se guarda y se concilia al volver la red.</li>
                  <li>No verifica la firma del QR: esa validación necesita conexión.</li>
                  <li>No conoce reembolsos ni cancelaciones posteriores a la descarga.</li>
                  <li>No detecta repetidos de otra puerta que también esté sin red.</li>
                  <li>No resuelve códigos escritos a mano: la lista lleva el QR.</li>
                </ul>
              </details>
            </div>
          </div>
        </>
      )}
    </CajaMarco>
  );
}
