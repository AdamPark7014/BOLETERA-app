'use client';

import Link from 'next/link';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent,
  type KeyboardEvent,
} from 'react';
import { V4Button, V4Icon, V4Segmented, V4Skeleton, V4State } from '@boletera/ui';
import { ApiError } from '@/lib/api';
import {
  applyArt,
  fetchArtSource,
  getArtwork,
  rebuildArt,
  searchArt,
  setArtFocal,
  TAMANOS_ARTE,
  textoPermiso,
  type ArtCandidate,
  type ArtworkPanel,
} from '@/lib/event-art-api';
import { posterToBase64 } from '@/lib/event-ai-api';
import { hasCapability } from '@/lib/permissions';
import { getEventHub } from '@/lib/platform-api';
import { archivosDe, arteDe, srcJpg, type NombreVariante } from '../../../_listas/arte';
import { CampoTexto } from '../../../_v5/campos';
import { AnonymousView, NoOrgView, useSession } from '../../_shared/api-state';
import s from './arte.module.scss';

const API_BASE = process.env.NEXT_PUBLIC_ADMIN_API_URL || 'http://127.0.0.1:4000/api/v1';

type Formato = 'phone' | 'tablet' | 'web';
const FORMATOS: { value: Formato; label: string; ratio: number; razon: string }[] = [
  { value: 'phone', label: 'Celular', ratio: 9 / 19.5, razon: '9:19.5' },
  { value: 'tablet', label: 'Tablet', ratio: 4 / 3, razon: '4:3' },
  { value: 'web', label: 'Web', ratio: 16 / 9, razon: '16:9' },
];

const MIRADA: Record<string, string> = {
  left: 'A la izquierda',
  right: 'A la derecha',
  front: 'De frente',
};

function mensaje(cause: unknown, respaldo: string) {
  if (cause instanceof ApiError) return cause.userMessage;
  if (cause instanceof Error && cause.message) return cause.message;
  return respaldo;
}

const acotar = (n: number) => Math.min(1, Math.max(0, n));

/** Rectángulo (en % de la foto) que ocupa un recorte de esa proporción centrado en el punto, sin salirse. */
function zonaDe(ratio: number, foto: number, x: number, y: number) {
  let w = 1;
  let h = 1;
  if (foto > ratio) w = ratio / foto;
  else h = foto / ratio;
  const left = Math.min(1 - w, Math.max(0, x - w / 2));
  const top = Math.min(1 - h, Math.max(0, y - h / 2));
  return { left: left * 100, top: top * 100, width: w * 100, height: h * 100 };
}

export function ArteEditor({ eventId }: { eventId: string }) {
  const session = useSession();
  const token = session.token;
  const puede = hasCapability(session.role, 'events.manage');

  const [titulo, setTitulo] = useState<string | null>(null);
  const [arte, setArte] = useState<ArtworkPanel | null | undefined>(undefined);
  const [fallo, setFallo] = useState<string | null>(null);
  const [noExiste, setNoExiste] = useState(false);
  const [formato, setFormato] = useState<Formato>('phone');
  const [guardando, setGuardando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [panel, setPanel] = useState<null | 'buscar' | 'subir'>(null);
  const [confirmarRehacer, setConfirmarRehacer] = useState(false);

  const cargar = useCallback(() => {
    if (!token) return;
    setFallo(null);
    Promise.all([getEventHub(token, eventId), getArtwork(token, eventId)])
      .then(([hub, r]) => {
        setTitulo(hub.event.title);
        setArte(r.artwork);
      })
      .catch((cause: unknown) => {
        if (cause instanceof ApiError && cause.isNotFound) setNoExiste(true);
        else setFallo(mensaje(cause, 'No se pudo cargar el arte. Revisa la conexión.'));
      });
  }, [token, eventId]);

  useEffect(() => {
    if (session.status === 'ready' && puede) cargar();
  }, [session.status, puede, cargar]);

  async function ejecutar(
    trabajo: () => Promise<{ ok: boolean; artwork: ArtworkPanel | null; notes: string[] }>,
    listo: string
  ) {
    setGuardando(true);
    setError(null);
    setAviso(null);
    try {
      const r = await trabajo();
      if (!r.ok || !r.artwork) {
        setError(r.notes[0] ?? 'No se pudo hacer el arte. Prueba con otra imagen.');
      } else {
        setArte(r.artwork);
        setAviso(listo);
        setPanel(null);
      }
    } catch (cause) {
      setError(mensaje(cause, 'No se guardó. Revisa la conexión.'));
    } finally {
      setGuardando(false);
    }
  }

  if (session.status === 'loading') {
    return (
      <div className={s.pagina} aria-busy="true" aria-label="Cargando el arte del evento">
        <V4Skeleton height={44} width={320} radius={12} />
        <V4Skeleton height={420} radius={24} />
      </div>
    );
  }
  if (session.status === 'anonymous') return <AnonymousView />;
  if (session.status === 'no-org') return <NoOrgView />;
  if (!puede) {
    return (
      <V4State title="Tu rol no cambia el arte del evento" icon="lock-simple">
        Pídele a quien administra el evento que lo haga, o que te dé el permiso de eventos.
      </V4State>
    );
  }
  if (noExiste) {
    return (
      <V4State
        title="No encontramos este evento"
        icon="calendar-blank"
        action={
          <V4Button as={Link} href="/events" variant="secondary">
            Ver los eventos
          </V4Button>
        }
      >
        Puede que ya no exista o que sea de otra organización.
      </V4State>
    );
  }
  if (fallo) {
    return (
      <V4State
        kind="error"
        title="No se pudo cargar el arte"
        action={
          <V4Button variant="secondary" onClick={cargar}>
            Reintentar
          </V4Button>
        }
      >
        {fallo}
      </V4State>
    );
  }
  if (arte === undefined) {
    return (
      <div className={s.pagina} aria-busy="true" aria-label="Cargando el arte del evento">
        <V4Skeleton height={44} width={320} radius={12} />
        <V4Skeleton height={420} radius={24} />
      </div>
    );
  }

  const datos = arteDe(arte);
  const fuente = arte?.source;
  const analisis = arte?.analysis;

  return (
    <div className={s.pagina}>
      <nav aria-label="Dónde estás">
        <ol className={s.migas}>
          <li>
            <Link href="/events">Eventos</Link>
          </li>
          <li>
            <Link href={`/events/${eventId}`}>{titulo ?? 'Evento'}</Link>
          </li>
          <li aria-current="page">Arte</li>
        </ol>
      </nav>

      <header className={s.cabeza}>
        <div className={s.cabezaTitulo}>
          <h1 className={s.titulo}>Arte del evento</h1>
          <span className={s.insignia} data-tono={arte ? undefined : 'aviso'}>
            <V4Icon name={arte ? 'check' : 'warning'} size={14} />
            {arte ? 'Listo' : 'Sin arte'}
          </span>
        </div>
        <div className={s.cabezaAcciones}>
          <span className={s.guardado} role="status" aria-live="polite">
            {guardando ? (
              'Guardando…'
            ) : (
              <>
                <V4Icon name="check" size={14} />
                Se guarda solo
              </>
            )}
          </span>
          <V4Button as={Link} href={`/events/${eventId}`} variant="secondary">
            Volver al evento
          </V4Button>
        </div>
      </header>

      {error ? (
        <p className={s.error} role="alert">
          {error}
        </p>
      ) : null}
      {aviso ? (
        <p className={s.avisoSuave} role="status">
          {aviso}
        </p>
      ) : null}

      {!arte ? (
        <section className={s.tarjeta} aria-labelledby="arte-sin">
          <div className={s.tarjetaCabeza}>
            <h2 id="arte-sin">Este evento todavía no tiene arte</h2>
          </div>
          <p className={s.avisoSuave}>
            Se arma sola con el título y el artista, o la puedes poner tú. Mientras tanto la tienda
            muestra el fondo de la marca.
          </p>
          <div className={s.dosBotones}>
            <V4Button
              variant="primary"
              disabled={guardando}
              onClick={() =>
                void ejecutar(() => rebuildArt(token!, eventId), 'Listo: el arte ya está armado.')
              }
            >
              <V4Icon name="sparkle" size={16} />
              Armar el arte ahora
            </V4Button>
            <V4Button variant="secondary" onClick={() => setPanel('subir')}>
              <V4Icon name="export" size={16} />
              Subir la mía
            </V4Button>
          </div>
        </section>
      ) : (
        <div className={s.cuerpo}>
          <div className={s.columna}>
            <section className={s.tarjeta} aria-labelledby="arte-vista">
              <div className={s.tarjetaCabeza}>
                <h2 id="arte-vista">Así se ve y cómo se encuadra</h2>
                <V4Segmented
                  label="Tamaño de la vista"
                  value={formato}
                  options={FORMATOS.map((f) => ({ value: f.value, label: f.label }))}
                  onChange={setFormato}
                />
              </div>
              <div className={s.paneles}>
                <VistaFormato
                  arte={datos}
                  formato={formato}
                  rotulo={FORMATOS.find((f) => f.value === formato)!}
                />
                <PuntoFocal
                  token={token!}
                  eventId={eventId}
                  arte={arte}
                  ratio={FORMATOS.find((f) => f.value === formato)!.ratio}
                  bloqueado={guardando}
                  onGuardar={(punto) =>
                    void ejecutar(
                      () => setArtFocal(token!, eventId, punto),
                      'Listo: se rehicieron los recortes con el punto nuevo.'
                    )
                  }
                />
              </div>
            </section>
          </div>

          <div className={s.columna}>
            <section className={s.tarjeta} aria-labelledby="arte-fuente">
              <div className={s.tarjetaCabeza}>
                <h2 id="arte-fuente">De dónde salió</h2>
                {fuente?.matchedName ? (
                  <span className={s.insignia}>
                    <V4Icon name="check" size={14} />
                    Coincide con el nombre
                  </span>
                ) : null}
              </div>
              <div className={s.fuente}>
                <div className={s.fuenteTop}>
                  <MiniFuente arte={datos} />
                  <div>
                    <b>{fuente?.label ?? 'Sin fuente'}</b>
                    <span>{textoPermiso(fuente?.permission)}</span>
                  </div>
                  {fuente?.pageUrl ? (
                    <a
                      className={s.enlaceIcono}
                      href={fuente.pageUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label="Ver la fuente de la foto (se abre en otra pestaña)"
                    >
                      <V4Icon name="arrow-up-right" size={18} />
                    </a>
                  ) : null}
                </div>
                <dl className={s.datos}>
                  {fuente?.matchedName ? (
                    <div>
                      <dt>Nombre encontrado</dt>
                      <dd>{fuente.matchedName}</dd>
                    </div>
                  ) : null}
                  {fuente?.width && fuente.height ? (
                    <div>
                      <dt>Tamaño</dt>
                      <dd>
                        {fuente.width.toLocaleString('es-MX')} ×{' '}
                        {fuente.height.toLocaleString('es-MX')} px
                      </dd>
                    </div>
                  ) : null}
                </dl>
                {fuente?.credit ? (
                  <div className={s.credito}>
                    <b>
                      <V4Icon name="lock-simple" size={16} />
                      {fuente.attributionRequired ? 'Crédito obligatorio' : 'Crédito'}
                    </b>
                    <p>{fuente.credit}</p>
                    {fuente.attributionRequired ? (
                      <p className={s.nota}>
                        Se muestra en la ficha del evento. La licencia lo exige.
                      </p>
                    ) : null}
                  </div>
                ) : null}
                <div className={s.dosBotones}>
                  <V4Button
                    variant="secondary"
                    aria-expanded={panel === 'buscar'}
                    onClick={() => setPanel(panel === 'buscar' ? null : 'buscar')}
                  >
                    <V4Icon name="magnifying-glass" size={16} />
                    Buscar otra
                  </V4Button>
                  <V4Button
                    variant="secondary"
                    aria-expanded={panel === 'subir'}
                    onClick={() => setPanel(panel === 'subir' ? null : 'subir')}
                  >
                    <V4Icon name="export" size={16} />
                    Subir la mía
                  </V4Button>
                </div>
                {confirmarRehacer ? (
                  <div className={s.rehacer} role="group" aria-label="Rehacer el arte">
                    <p className={s.nota}>
                      Vuelve a buscar la foto y a armar los siete tamaños. Lo que hiciste a mano
                      (punto, foto elegida) se pierde.
                    </p>
                    <div className={s.dosBotones}>
                      <V4Button
                        variant="secondary"
                        disabled={guardando}
                        onClick={() => {
                          setConfirmarRehacer(false);
                          void ejecutar(
                            () => rebuildArt(token!, eventId),
                            'Listo: el arte se rehízo desde cero.'
                          );
                        }}
                      >
                        Sí, rehacer
                      </V4Button>
                      <V4Button variant="ghost" onClick={() => setConfirmarRehacer(false)}>
                        Cancelar
                      </V4Button>
                    </div>
                  </div>
                ) : (
                  <V4Button variant="ghost" onClick={() => setConfirmarRehacer(true)}>
                    <V4Icon name="arrows-clockwise" size={16} />
                    Rehacer desde cero
                  </V4Button>
                )}
              </div>
            </section>

            {analisis ? (
              <section className={s.tarjeta} aria-labelledby="arte-entendio">
                <div className={s.tarjetaCabeza}>
                  <h2 id="arte-entendio">Lo que se entendió</h2>
                  <span className={s.insignia} data-tono="neutro">
                    {analisis.by === 'reglas' ? 'Reglas' : 'IA'}
                  </span>
                </div>
                <ul className={s.filas}>
                  {analisis.eventKind ? (
                    <li>
                      Tipo de evento <b>{analisis.eventKind}</b>
                    </li>
                  ) : null}
                  {typeof analisis.hasText === 'boolean' ? (
                    <li>
                      Letras en la foto <b>{analisis.hasText ? 'Trae letras' : 'Ninguna'}</b>
                    </li>
                  ) : null}
                  {arte.focal.gaze ? (
                    <li>
                      Hacia dónde mira <b>{MIRADA[arte.focal.gaze] ?? arte.focal.gaze}</b>
                    </li>
                  ) : null}
                  {arte.palette?.accent ? (
                    <li>
                      Acento
                      <b>
                        <span
                          className={s.muestra}
                          style={{ background: arte.palette.accent }}
                          aria-hidden="true"
                        />
                        {arte.palette.accent.toUpperCase()}
                      </b>
                    </li>
                  ) : null}
                </ul>
              </section>
            ) : null}
          </div>
        </div>
      )}

      {panel === 'buscar' && token ? (
        <BuscarOtra
          token={token}
          eventId={eventId}
          sugerido={fuente?.matchedName ?? ''}
          ocupado={guardando}
          onAplicar={(body) =>
            void ejecutar(
              () => applyArt(token, eventId, body),
              'Listo: la foto nueva ya está en los siete tamaños.'
            )
          }
        />
      ) : null}
      {panel === 'subir' && token ? (
        <SubirMia
          ocupado={guardando}
          onAplicar={async (file) => {
            const upload = await posterToBase64(file);
            await ejecutar(
              () => applyArt(token, eventId, { upload, confirmRights: true }),
              'Listo: tu imagen ya está en los siete tamaños.'
            );
          }}
        />
      ) : null}

      {arte ? (
        <section className={s.tarjeta} aria-labelledby="arte-siete">
          <div className={s.tarjetaCabeza}>
            <h2 id="arte-siete">Los siete tamaños, listos solos</h2>
          </div>
          <div className={s.siete}>
            {TAMANOS_ARTE.map((t) => {
              const a = archivosDe(datos, t.clave as NombreVariante, true);
              return (
                <figure className={s.tamano} key={t.clave}>
                  {a ? (
                    // eslint-disable-next-line @next/next/no-img-element -- arte servido por la API con su propio tamaño
                    <img
                      src={srcJpg(a, 360, API_BASE)}
                      alt=""
                      width={a.width}
                      height={a.height ?? undefined}
                      loading="lazy"
                      decoding="async"
                      style={{ aspectRatio: String(t.ratio) }}
                    />
                  ) : null}
                  <figcaption>
                    {t.nombre}
                    <small>{t.razon}</small>
                  </figcaption>
                  <span className={s.uso}>{t.uso}</span>
                </figure>
              );
            })}
          </div>
        </section>
      ) : null}
    </div>
  );
}

function MiniFuente({ arte }: { arte: ReturnType<typeof arteDe> }) {
  const a = archivosDe(arte, 'icon');
  if (!a) return <span />;
  // eslint-disable-next-line @next/next/no-img-element -- ícono 1:1 del arte
  return <img src={srcJpg(a, 128, API_BASE)} alt="" width={56} height={56} decoding="async" />;
}

function VistaFormato({
  arte,
  formato,
  rotulo,
}: {
  arte: ReturnType<typeof arteDe>;
  formato: Formato;
  rotulo: { label: string; razon: string };
}) {
  const a = archivosDe(arte, formato, true);
  return (
    <div className={s.panel}>
      <div className={s.panelCabeza}>
        {rotulo.label} · {rotulo.razon}
        <span>{a ? 'Con título y fecha' : 'Sin imagen'}</span>
      </div>
      <div className={s.marcoVista}>
        {a ? (
          <span className={formato === 'phone' ? s.vistaCelular : undefined}>
            {/* eslint-disable-next-line @next/next/no-img-element -- vista del recorte real que sirve la API */}
            <img
              className={s.vista}
              src={srcJpg(a, formato === 'phone' ? 720 : 960, API_BASE)}
              alt="Vista del arte en este tamaño"
              width={a.width}
              height={a.height ?? undefined}
              decoding="async"
            />
          </span>
        ) : (
          <p className={s.avisoSuave}>Este tamaño todavía no está listo.</p>
        )}
      </div>
    </div>
  );
}

/** La foto original con el punto que nunca se corta: se arrastra (o con flechas) y al soltar la API rehace los recortes. */
function PuntoFocal({
  token,
  eventId,
  arte,
  ratio,
  bloqueado,
  onGuardar,
}: {
  token: string;
  eventId: string;
  arte: ArtworkPanel;
  ratio: number;
  bloqueado: boolean;
  onGuardar: (punto: { x: number; y: number }) => void;
}) {
  const [foto, setFoto] = useState<{ url: string; ratio: number } | null | 'sin'>(null);
  const [fallo, setFallo] = useState(false);
  const [punto, setPunto] = useState({ x: arte.focal.x, y: arte.focal.y });
  const arrastrando = useRef(false);
  const caja = useRef<HTMLSpanElement>(null);
  const urlRef = useRef<string | null>(null);
  const temporizador = useRef<number | undefined>(undefined);

  useEffect(() => {
    setPunto({ x: arte.focal.x, y: arte.focal.y });
  }, [arte.id, arte.focal.x, arte.focal.y]);

  useEffect(() => {
    let vivo = true;
    setFoto(null);
    setFallo(false);
    fetchArtSource(token, eventId)
      .then((blob) => {
        if (!vivo) return;
        if (!blob) {
          setFoto('sin');
          return;
        }
        const url = URL.createObjectURL(blob);
        urlRef.current = url;
        const img = new Image();
        img.onload = () => {
          if (vivo) setFoto({ url, ratio: img.naturalWidth / img.naturalHeight });
        };
        img.onerror = () => vivo && setFallo(true);
        img.src = url;
      })
      .catch(() => vivo && setFallo(true));
    return () => {
      vivo = false;
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
      urlRef.current = null;
    };
  }, [token, eventId, arte.id]);

  useEffect(() => () => window.clearTimeout(temporizador.current), []);

  function desde(e: PointerEvent) {
    const r = caja.current?.getBoundingClientRect();
    if (!r || r.width === 0 || r.height === 0) return;
    setPunto({
      x: acotar((e.clientX - r.left) / r.width),
      y: acotar((e.clientY - r.top) / r.height),
    });
  }

  function alSoltar() {
    if (!arrastrando.current) return;
    arrastrando.current = false;
    onGuardar(punto);
  }

  function alTeclear(e: KeyboardEvent<HTMLButtonElement>) {
    const paso = e.shiftKey ? 0.1 : 0.02;
    const d =
      e.key === 'ArrowLeft'
        ? [-paso, 0]
        : e.key === 'ArrowRight'
          ? [paso, 0]
          : e.key === 'ArrowUp'
            ? [0, -paso]
            : e.key === 'ArrowDown'
              ? [0, paso]
              : null;
    if (!d) return;
    e.preventDefault();
    const siguiente = { x: acotar(punto.x + d[0]!), y: acotar(punto.y + d[1]!) };
    setPunto(siguiente);
    window.clearTimeout(temporizador.current);
    temporizador.current = window.setTimeout(() => onGuardar(siguiente), 700);
  }

  const lista = foto !== null && foto !== 'sin' ? foto : null;
  const zona = lista ? zonaDe(ratio, lista.ratio, punto.x, punto.y) : null;

  return (
    <div className={s.panel}>
      <div className={s.panelCabeza}>
        Punto que nunca se corta
        <span>{arte.focal.by === 'promotor' ? 'Lo pusiste tú' : 'Foto original'}</span>
      </div>
      {lista && zona ? (
        <span
          ref={caja}
          className={s.lienzoFoco}
          onPointerDown={(e) => {
            if (bloqueado) return;
            arrastrando.current = true;
            (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
            desde(e);
          }}
          onPointerMove={(e) => arrastrando.current && desde(e)}
          onPointerUp={alSoltar}
          onPointerCancel={alSoltar}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- foto original bajada con la sesión (blob:) */}
          <img src={lista.url} alt="Foto original del evento" draggable={false} />
          <span
            className={s.zona}
            style={{
              left: `${zona.left}%`,
              top: `${zona.top}%`,
              width: `${zona.width}%`,
              height: `${zona.height}%`,
            }}
          />
          <button
            type="button"
            className={s.punto}
            style={{ left: `${punto.x * 100}%`, top: `${punto.y * 100}%` }}
            aria-label={`Punto que nunca se corta: ${Math.round(punto.x * 100)} % desde la izquierda, ${Math.round(punto.y * 100)} % desde arriba. Usa las flechas para moverlo.`}
            disabled={bloqueado}
            onKeyDown={alTeclear}
          />
        </span>
      ) : foto === 'sin' || fallo ? (
        <p className={s.avisoSuave}>
          {fallo
            ? 'No se pudo cargar la foto original. Reintenta más tarde.'
            : 'Este arte no guardó la foto original; para mover el punto, elige o sube una imagen.'}
        </p>
      ) : (
        <V4Skeleton height={280} radius={12} />
      )}
      <p className={s.ayudaFoco}>
        <V4Icon name="info" size={16} />
        Arrastra el punto: la zona clara es lo que se ve en ese tamaño (aproximada; el resultado
        real está a la izquierda).
      </p>
    </div>
  );
}

function BuscarOtra({
  token,
  eventId,
  sugerido,
  ocupado,
  onAplicar,
}: {
  token: string;
  eventId: string;
  sugerido: string;
  ocupado: boolean;
  onAplicar: (body: { candidateId: string; confirmRights: boolean }) => void;
}) {
  const [nombre, setNombre] = useState('');
  const [estado, setEstado] = useState<
    | { fase: 'buscando' }
    | { fase: 'listo'; candidatos: ArtCandidate[]; notas: string[] }
    | { fase: 'error'; mensaje: string }
  >({ fase: 'buscando' });
  const [permisos, setPermisos] = useState<Record<string, boolean>>({});
  const [intento, setIntento] = useState(0);
  const buscado = useRef('');

  useEffect(() => {
    let vivo = true;
    setEstado({ fase: 'buscando' });
    searchArt(token, eventId, buscado.current || undefined)
      .then((r) => vivo && setEstado({ fase: 'listo', candidatos: r.candidates, notas: r.notes }))
      .catch(
        (cause: unknown) =>
          vivo && setEstado({ fase: 'error', mensaje: mensaje(cause, 'No se pudo buscar.') })
      );
    return () => {
      vivo = false;
    };
  }, [token, eventId, intento]);

  return (
    <section className={s.tarjeta} aria-labelledby="arte-buscar">
      <div className={s.tarjetaCabeza}>
        <h2 id="arte-buscar">Buscar otra foto</h2>
      </div>
      <form
        className={s.formulario}
        onSubmit={(e) => {
          e.preventDefault();
          buscado.current = nombre.trim();
          setIntento((n) => n + 1);
        }}
      >
        <CampoTexto
          etiqueta="Buscar con otro nombre"
          nota="(opcional)"
          value={nombre}
          maxLength={80}
          placeholder={sugerido}
          onChange={(e) => setNombre(e.target.value)}
        />
        <V4Button type="submit" variant="secondary" disabled={estado.fase === 'buscando'}>
          <V4Icon name="magnifying-glass" size={16} />
          Volver a buscar
        </V4Button>
      </form>
      {estado.fase === 'buscando' ? (
        <div role="status" aria-label="Buscando fotos">
          <V4Skeleton height={180} radius={12} />
        </div>
      ) : estado.fase === 'error' ? (
        <p className={s.error} role="alert">
          {estado.mensaje}
        </p>
      ) : estado.candidatos.length === 0 ? (
        <p className={s.avisoSuave}>
          No salió ninguna foto con permiso claro. Prueba con otro nombre o sube la tuya.
        </p>
      ) : (
        <ul className={s.opcionesLista}>
          {estado.candidatos.map((c) => {
            const pide = c.permission === 'sin-confirmar';
            const ok = permisos[c.id] === true;
            return (
              <li key={c.id} className={s.opcion}>
                {/* eslint-disable-next-line @next/next/no-img-element -- opción externa */}
                <img src={c.previewUrl} alt="" loading="lazy" decoding="async" />
                <b>{c.label}</b>
                <span className={s.opcionMeta}>
                  {c.matchedName}
                  {c.credit ? ` · ${c.credit}` : ''}
                </span>
                <span className={s.insignia} data-tono={pide ? 'aviso' : undefined}>
                  <V4Icon name={pide ? 'lock-simple' : 'check'} size={14} />
                  {pide ? 'Sin confirmar' : 'Licencia abierta'}
                </span>
                {pide ? (
                  <label className={s.confirma}>
                    <input
                      type="checkbox"
                      checked={ok}
                      onChange={(e) => setPermisos((p) => ({ ...p, [c.id]: e.target.checked }))}
                    />
                    <span>Tengo permiso de usar esta foto</span>
                  </label>
                ) : null}
                <V4Button
                  variant="secondary"
                  block
                  disabled={ocupado || (pide && !ok)}
                  onClick={() => onAplicar({ candidateId: c.id, confirmRights: ok || !pide })}
                >
                  Usar esta
                </V4Button>
              </li>
            );
          })}
        </ul>
      )}
      {estado.fase === 'listo' && estado.notas.length > 0 && estado.candidatos.length === 0 ? (
        <p className={s.nota}>{estado.notas[0]}</p>
      ) : null}
    </section>
  );
}

function SubirMia({
  ocupado,
  onAplicar,
}: {
  ocupado: boolean;
  onAplicar: (file: File) => Promise<void>;
}) {
  const entrada = useRef<HTMLInputElement>(null);
  const [archivo, setArchivo] = useState<{ file: File; url: string } | null>(null);
  const [derechos, setDerechos] = useState(false);
  const [mal, setMal] = useState<string | null>(null);

  useEffect(() => () => (archivo ? URL.revokeObjectURL(archivo.url) : undefined), [archivo]);

  function elegir(file: File | undefined) {
    if (!file) return;
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) {
      setMal('La imagen debe ser JPG, PNG o WebP.');
      return;
    }
    setMal(null);
    setDerechos(false);
    setArchivo({ file, url: URL.createObjectURL(file) });
  }

  return (
    <section className={s.tarjeta} aria-labelledby="arte-subir">
      <div className={s.tarjetaCabeza}>
        <h2 id="arte-subir">Subir mi imagen</h2>
      </div>
      <div className={s.subir}>
        <p className={s.nota}>
          Tu imagen manda sobre cualquier foto de internet. De ella salen los siete tamaños; si ya
          trae título y fecha, no se le vuelve a escribir encima.
        </p>
        <div className={s.acciones}>
          <V4Button variant="secondary" onClick={() => entrada.current?.click()}>
            <V4Icon name="export" size={16} />
            {archivo ? 'Cambiar imagen' : 'Elegir imagen'}
          </V4Button>
          <input
            ref={entrada}
            hidden
            type="file"
            accept="image/jpeg,image/png,image/webp"
            aria-label="Elegir la imagen del evento"
            onChange={(e) => {
              elegir(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          {archivo ? <span className={s.nota}>{archivo.file.name}</span> : null}
        </div>
        {mal ? (
          <p className={s.error} role="alert">
            {mal}
          </p>
        ) : null}
        {archivo ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element -- vista local (blob:) */}
            <img
              src={archivo.url}
              alt="Imagen elegida"
              style={{ maxHeight: 220, width: 'auto', maxWidth: '100%', borderRadius: 12 }}
            />
            <label className={s.confirma}>
              <input
                type="checkbox"
                checked={derechos}
                onChange={(e) => setDerechos(e.target.checked)}
              />
              <span>Tengo los derechos para usar esta imagen en la venta del evento.</span>
            </label>
            <V4Button
              variant="primary"
              disabled={!derechos || ocupado}
              onClick={() => void onAplicar(archivo.file)}
            >
              {ocupado ? 'Armando el arte…' : 'Usar esta imagen'}
            </V4Button>
          </>
        ) : null}
      </div>
    </section>
  );
}
