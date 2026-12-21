'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { V4Button, V4Icon, V4Skeleton, V4State } from '@boletera/ui';
import { ApiError, adminApi } from '@/lib/api';
import { hasCapability } from '@/lib/permissions';
import { CampoArea, CampoFechaHora, CampoSeleccion, CampoTexto } from '../../_v5/campos';
import { AnonymousView, NoOrgView, useSession } from '../../events/_shared/api-state';
import { formatCount } from '../../events/_ticket/read';
import {
  ZONE_LABEL,
  blankBlackout,
  comparable,
  describe,
  emptyBlackout,
  failMessage,
  mainLayout,
  payloadBlackouts,
  readVenue,
  shownWhen,
  text,
  validate,
  venueDraft,
  venuePatchBody,
  zoneOf,
  zoneOptions,
  coordLabel,
  type BlackoutDraft,
  type Venue,
  type VenueDraft,
} from '../_lib/ficha';
import { Dato, Interruptor, Paso } from './controles';
import { IconoCubo } from './Iconos';
import { PlanoMiniatura, type ResumenPlano } from './PlanoMiniatura';
import s from './ficha.module.scss';

function sinFilaVacia(draft: VenueDraft): VenueDraft {
  return { ...draft, blackouts: draft.blackouts.filter((item) => !blankBlackout(item)) };
}

export function FichaRecinto() {
  const { id: venueId } = useParams<{ id: string }>();
  const session = useSession();
  const token = session.token;
  const puedeVer = hasCapability(session.role, 'venues.view');
  const puedeEditar = hasCapability(session.role, 'venues.editMap');
  const [venue, setVenue] = useState<Venue | null>(null);
  const [draft, setDraft] = useState<VenueDraft | null>(null);
  const [base, setBase] = useState<VenueDraft | null>(null);
  const [noExiste, setNoExiste] = useState(false);
  const [fallo, setFallo] = useState<string | null>(null);
  const [errorAccion, setErrorAccion] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [intento, setIntento] = useState(0);
  const [resumenPlano, setResumenPlano] = useState<ResumenPlano | null>(null);
  const [copiado, setCopiado] = useState(false);

  const cargar = useCallback(() => setIntento((n) => n + 1), []);

  useEffect(() => {
    if (!token || !puedeVer || !venueId) return;
    let vivo = true;
    setFallo(null);
    adminApi<unknown>('/admin/venues', token)
      .then((payload) => {
        if (!vivo) return;
        const lista = Array.isArray(payload) ? payload : [];
        const encontrado = lista
          .map((item) => readVenue(item))
          .find((item): item is Venue => item?.id === venueId);
        if (!encontrado) {
          setNoExiste(true);
          return;
        }
        const nuevo = sinFilaVacia(venueDraft(encontrado));
        setNoExiste(false);
        setVenue(encontrado);
        setDraft(nuevo);
        setBase(nuevo);
      })
      .catch((cause: unknown) => {
        if (!vivo) return;
        if (cause instanceof ApiError && cause.isNotFound) setNoExiste(true);
        else setFallo(failMessage(cause));
      });
    return () => {
      vivo = false;
    };
  }, [token, puedeVer, venueId, intento]);

  const sucio = useMemo(
    () => (draft && base ? comparable(draft) !== comparable(base) : false),
    [draft, base]
  );

  function tocar(receta: (actual: VenueDraft) => VenueDraft) {
    setDraft((actual) => (actual ? receta(actual) : actual));
    setAviso(null);
    setErrorAccion(null);
  }
  function poner<K extends keyof VenueDraft>(clave: K, valor: VenueDraft[K]) {
    tocar((actual) => ({ ...actual, [clave]: valor }));
  }
  function cambiarBloqueo(key: string, parche: Partial<BlackoutDraft>) {
    tocar((actual) => ({
      ...actual,
      blackouts: actual.blackouts.map((fila) => (fila.key === key ? { ...fila, ...parche } : fila)),
    }));
  }

  async function guardar() {
    if (!token || !draft || !base || guardando) return;
    const problema = validate(draft);
    if (problema) {
      setErrorAccion(problema);
      return;
    }
    let bloqueos: ReturnType<typeof payloadBlackouts>;
    try {
      bloqueos = payloadBlackouts(draft);
    } catch {
      setErrorAccion('La fecha del blackout no se leyó.');
      return;
    }
    setGuardando(true);
    setErrorAccion(null);
    try {
      await adminApi(`/admin/venues/${venueId}`, token, {
        method: 'PATCH',
        body: JSON.stringify(venuePatchBody(draft, bloqueos)),
      });
      setAviso(describe(base, draft) || 'Recinto guardado');
      cargar();
    } catch (cause) {
      setErrorAccion(failMessage(cause));
    } finally {
      setGuardando(false);
    }
  }

  async function copiar(valor: string) {
    try {
      await navigator.clipboard.writeText(valor);
      setCopiado(true);
      window.setTimeout(() => setCopiado(false), 2000);
    } catch {
      setCopiado(false);
    }
  }

  if (session.status === 'loading') return <Cargando />;
  if (session.status === 'anonymous') return <AnonymousView />;
  if (session.status === 'no-org') return <NoOrgView />;
  if (!puedeVer) {
    return (
      <V4State title="Tu rol no ve los recintos" icon="lock-simple">
        Pídele a quien administra la cuenta que te dé el permiso de recintos.
      </V4State>
    );
  }
  if (noExiste) {
    return (
      <V4State
        title="No encontramos este recinto"
        icon="map-trifold"
        action={
          <V4Button as={Link} href="/venues" variant="secondary">
            Ver los recintos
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
        title="No se pudo abrir el recinto"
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
  if (!venue || !draft || !base || !token) return <Cargando />;

  const lectura = !puedeEditar;
  const donde = [draft.city, draft.state]
    .map((parte) => parte.trim())
    .filter(Boolean)
    .join(', ');
  const plano = mainLayout(venue);
  const conPlano = Boolean(plano && (plano.sections ?? 0) > 0);
  const butacasTexto = resumenPlano
    ? `${formatCount(resumenPlano.butacas)} ${resumenPlano.butacas === 1 ? 'butaca' : 'butacas'}`
    : conPlano
      ? `${formatCount(plano?.sections ?? null)} secciones`
      : 'Todavía sin plano';
  const filas = draft.blackouts;
  const zona = zoneOf(draft);
  const total = Math.max(draft.totalCapacity, 1);
  const repartido = draft.generalSeats + draft.premiumSeats + draft.accessibilitySeats;
  const pct = (n: number) => `${Math.min(100, (n / total) * 100)}%`;

  return (
    <div className={s.pagina}>
      <div>
        <Link href="/venues" className={s.volver}>
          <V4Icon name="caret-left" size={16} />
          Todos los recintos
        </Link>
      </div>
      <header className={s.cabeza}>
        <h1 className={s.titulo}>{draft.name.trim() || venue.name}</h1>
        <p className={s.sub}>{donde || 'Sin ubicación capturada'}</p>
      </header>

      <div className={s.accesos}>
        <Link href={`/venues/${venue.id}/map`} className={s.acceso}>
          <span className={s.accesoMarco}>
            {conPlano ? (
              <PlanoMiniatura
                token={token}
                venueId={venue.id}
                className={s.miniatura}
                onResumen={setResumenPlano}
              />
            ) : null}
          </span>
          <span className={s.accesoPie}>
            <span className={s.accesoTexto}>
              <h2>Plano de butacas</h2>
              <p>{butacasTexto}</p>
            </span>
            <span className={s.flecha} aria-hidden="true">
              <V4Icon name="arrow-right" size={18} />
            </span>
          </span>
        </Link>
        <Link href={`/venues/${venue.id}/3d?studio=1`} className={`${s.acceso} ${s.accesoTres}`}>
          <span className={s.accesoMarco}>
            <span className={s.cubo} aria-hidden="true">
              <IconoCubo size={64} />
            </span>
          </span>
          <span className={s.accesoPie}>
            <span className={s.accesoTexto}>
              <h2>Vista 3D</h2>
              <p>Recorre la sala desde cada lugar</p>
            </span>
            <span className={s.flecha} aria-hidden="true">
              <V4Icon name="arrow-right" size={18} />
            </span>
          </span>
        </Link>
      </div>

      <div className={s.columnas}>
        <div className={s.pila}>
          <section className={s.tarjeta} aria-labelledby="f-datos">
            <h2 className={s.h2} id="f-datos">
              Datos generales
            </h2>
            {lectura ? (
              <>
                <Dato etiqueta="Nombre del recinto" valor={text(draft.name)} />
                <Dato etiqueta="Descripción" valor={text(draft.description)} />
              </>
            ) : (
              <>
                <CampoTexto
                  etiqueta="Nombre del recinto"
                  value={draft.name}
                  maxLength={120}
                  onChange={(e) => poner('name', e.target.value)}
                />
                <CampoArea
                  etiqueta="Descripción"
                  rows={2}
                  value={draft.description}
                  onChange={(e) => poner('description', e.target.value)}
                />
              </>
            )}
            <div className={s.dato}>
              <span className={s.etiqueta}>Dirección web</span>
              {venue.slug ? (
                <span className={s.direccion}>
                  <span>/{venue.slug}</span>
                  <V4Button
                    variant="ghost"
                    size="sm"
                    onClick={() => void copiar(`/${venue.slug}`)}
                    aria-live="polite"
                  >
                    {copiado ? 'Copiada' : 'Copiar'}
                  </V4Button>
                </span>
              ) : (
                <span className={s.valor}>—</span>
              )}
            </div>
          </section>

          <section className={s.tarjeta} aria-labelledby="f-ubicacion">
            <h2 className={s.h2} id="f-ubicacion">
              Ubicación
            </h2>
            {lectura ? (
              <div className={s.rejilla2}>
                <Dato etiqueta="Calle y número" valor={text(draft.address)} />
                <Dato etiqueta="Ciudad" valor={text(draft.city)} />
                <Dato etiqueta="Estado" valor={text(draft.state)} />
                <Dato etiqueta="País" valor={text(draft.country)} />
                <Dato etiqueta="Código postal" valor={text(draft.postalCode)} />
                <Dato
                  etiqueta="Zona horaria"
                  valor={ZONE_LABEL[draft.timezone] ?? text(draft.timezone)}
                />
                <Dato etiqueta="Latitud" valor={coordLabel(draft.latitude)} mono />
                <Dato etiqueta="Longitud" valor={coordLabel(draft.longitude)} mono />
              </div>
            ) : (
              <>
                <CampoTexto
                  etiqueta="Calle y número"
                  value={draft.address}
                  onChange={(e) => poner('address', e.target.value)}
                />
                <div className={s.rejilla2}>
                  <CampoTexto
                    etiqueta="Ciudad"
                    value={draft.city}
                    onChange={(e) => poner('city', e.target.value)}
                  />
                  <CampoTexto
                    etiqueta="Estado"
                    value={draft.state}
                    onChange={(e) => poner('state', e.target.value)}
                  />
                  <CampoTexto
                    etiqueta="País"
                    value={draft.country}
                    onChange={(e) => poner('country', e.target.value)}
                  />
                  <CampoTexto
                    etiqueta="Código postal"
                    inputMode="numeric"
                    value={draft.postalCode}
                    onChange={(e) => poner('postalCode', e.target.value)}
                  />
                </div>
                <CampoSeleccion
                  etiqueta="Zona horaria"
                  value={draft.timezone}
                  onChange={(e) => poner('timezone', e.target.value)}
                >
                  {zoneOptions(draft.timezone).map((opcion) => (
                    <option key={opcion.value} value={opcion.value}>
                      {opcion.label}
                    </option>
                  ))}
                </CampoSeleccion>
                <div className={`${s.rejilla2} ${s.mono}`}>
                  <CampoTexto
                    etiqueta="Latitud"
                    inputMode="decimal"
                    value={draft.latitude}
                    onChange={(e) => poner('latitude', e.target.value)}
                  />
                  <CampoTexto
                    etiqueta="Longitud"
                    inputMode="decimal"
                    value={draft.longitude}
                    onChange={(e) => poner('longitude', e.target.value)}
                  />
                </div>
              </>
            )}
          </section>
        </div>

        <div className={s.pila}>
          <section className={s.tarjeta} aria-labelledby="f-cupo">
            <h2 className={s.h2} id="f-cupo">
              Cupo declarado
            </h2>
            <ul className={s.barra} aria-hidden="true">
              {draft.generalSeats > 0 ? (
                <li className={s.segGenerales} style={{ width: pct(draft.generalSeats) }} />
              ) : null}
              {draft.premiumSeats > 0 ? (
                <li className={s.segPremium} style={{ width: pct(draft.premiumSeats) }} />
              ) : null}
              {draft.accessibilitySeats > 0 ? (
                <li className={s.segAccesibles} style={{ width: pct(draft.accessibilitySeats) }} />
              ) : null}
            </ul>
            <ul className={s.leyendaBarra}>
              <li>
                <i className={s.segGenerales} /> Generales
              </li>
              <li>
                <i className={s.segPremium} /> Premium
              </li>
              <li>
                <i className={s.segAccesibles} /> Accesibles
              </li>
            </ul>
            <div className={s.rejilla2}>
              {(
                [
                  ['Aforo total', 'totalCapacity'],
                  ['Butacas generales', 'generalSeats'],
                  ['Butacas premium', 'premiumSeats'],
                  ['Butacas accesibles', 'accessibilitySeats'],
                ] as const
              ).map(([etiqueta, clave]) =>
                lectura ? (
                  <Dato key={clave} etiqueta={etiqueta} valor={formatCount(draft[clave])} />
                ) : (
                  <Paso
                    key={clave}
                    etiqueta={etiqueta}
                    value={draft[clave]}
                    onChange={(n) => poner(clave, n)}
                  />
                )
              )}
            </div>
            {repartido > draft.totalCapacity ? (
              <p className={s.avisoCupo}>
                Generales, premium y accesibles suman {formatCount(repartido)}, más que el aforo
                total.
              </p>
            ) : null}
          </section>

          <section className={s.tarjeta} aria-labelledby="f-contacto">
            <h2 className={s.h2} id="f-contacto">
              Contacto e imagen
            </h2>
            {lectura ? (
              <>
                <div className={s.rejilla2}>
                  <Dato etiqueta="Teléfono" valor={text(draft.phone)} />
                  <Dato etiqueta="Correo" valor={text(draft.email)} />
                </div>
                <Dato etiqueta="Sitio web" valor={text(draft.website)} />
                <Dato etiqueta="Horario de taquilla" valor={text(draft.boxOfficeHours)} />
                <Dato
                  etiqueta="Imagen"
                  valor={draft.image.trim() ? draft.image.trim() : 'Sin imagen'}
                  mono={Boolean(draft.image.trim())}
                />
              </>
            ) : (
              <>
                <div className={s.rejilla2}>
                  <CampoTexto
                    etiqueta="Teléfono"
                    inputMode="tel"
                    value={draft.phone}
                    onChange={(e) => poner('phone', e.target.value)}
                  />
                  <CampoTexto
                    etiqueta="Correo"
                    inputMode="email"
                    value={draft.email}
                    onChange={(e) => poner('email', e.target.value)}
                  />
                </div>
                <CampoTexto
                  etiqueta="Sitio web"
                  inputMode="url"
                  value={draft.website}
                  onChange={(e) => poner('website', e.target.value)}
                />
                <CampoTexto
                  etiqueta="Horario de taquilla"
                  pista="Vacío: sin venta en taquilla."
                  value={draft.boxOfficeHours}
                  onChange={(e) => poner('boxOfficeHours', e.target.value)}
                />
                <div className={s.imagenFila}>
                  <CampoTexto
                    etiqueta="Imagen"
                    pista="Dirección de la foto."
                    inputMode="url"
                    value={draft.image}
                    onChange={(e) => poner('image', e.target.value)}
                  />
                  <VistaImagen url={draft.image} />
                </div>
              </>
            )}
            {lectura && draft.image.trim() ? <VistaImagen url={draft.image} /> : null}
          </section>
        </div>
      </div>

      <section className={s.tarjeta} aria-labelledby="f-bloqueos">
        <div className={s.tarjetaCabeza}>
          <div>
            <h2 className={s.h2} id="f-bloqueos">
              Fechas bloqueadas
            </h2>
            <p className={s.nota}>
              Días en que la sala no recibe funciones: mantenimiento, evento privado…
            </p>
          </div>
          {!lectura && !filas.some((fila) => blankBlackout(fila)) ? (
            <V4Button
              variant="secondary"
              onClick={() =>
                tocar((actual) => ({
                  ...actual,
                  blackouts: [...actual.blackouts, emptyBlackout(`nuevo-${Date.now()}`)],
                }))
              }
            >
              <V4Icon name="plus" size={16} />
              Agregar fecha bloqueada
            </V4Button>
          ) : null}
        </div>
        {filas.length === 0 ? (
          <p className={s.nota}>No hay fechas bloqueadas.</p>
        ) : (
          <ul className={s.bloqueos}>
            {filas.map((fila, i) => (
              <li key={fila.key} className={lectura ? s.lecturaFila : s.bloqueo}>
                <span className={s.numero} aria-hidden="true">
                  {i + 1}
                </span>
                {lectura ? (
                  <>
                    <Dato etiqueta="Motivo" valor={text(fila.reason)} />
                    <Dato etiqueta="Desde" valor={shownWhen(fila.startsAt, zona)} />
                    <Dato etiqueta="Hasta" valor={shownWhen(fila.endsAt, zona)} />
                    <Dato
                      etiqueta="Impide programar"
                      valor={fila.blocking ? 'Sí, bloquea' : 'No, solo avisa'}
                    />
                  </>
                ) : (
                  <>
                    <CampoTexto
                      etiqueta="Motivo"
                      value={fila.reason}
                      onChange={(e) => cambiarBloqueo(fila.key, { reason: e.target.value })}
                    />
                    <CampoFechaHora
                      etiqueta="Desde"
                      value={fila.startsAt}
                      onChange={(e) => cambiarBloqueo(fila.key, { startsAt: e.target.value })}
                    />
                    <CampoFechaHora
                      etiqueta="Hasta"
                      value={fila.endsAt}
                      onChange={(e) => cambiarBloqueo(fila.key, { endsAt: e.target.value })}
                    />
                    <div className={s.impide}>
                      <span className={s.etiqueta}>Impide programar</span>
                      <span className={s.impideFila}>
                        <Interruptor
                          encendido={fila.blocking}
                          etiqueta={`Impide programar, fecha ${i + 1}`}
                          onChange={(next) => cambiarBloqueo(fila.key, { blocking: next })}
                        />
                        {fila.blocking ? 'Sí, bloquea' : 'No, solo avisa'}
                      </span>
                    </div>
                    {!fila.id ? (
                      <button
                        type="button"
                        className={s.quitar}
                        onClick={() =>
                          tocar((actual) => ({
                            ...actual,
                            blackouts: actual.blackouts.filter((otra) => otra.key !== fila.key),
                          }))
                        }
                      >
                        Quitar
                      </button>
                    ) : null}
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {errorAccion ? (
        <p className={s.error} role="alert">
          {errorAccion}
        </p>
      ) : null}
      {lectura ? (
        <p className={s.nota}>Solo lectura: no puedes editar este recinto.</p>
      ) : sucio || guardando ? (
        // La barra de guardar solo aparece cuando hay algo que guardar: sin cambios no tapa nada.
        <div className={s.guardar}>
          <span className={s.guardarSucio} aria-live="polite">
            Cambios sin guardar
          </span>
          <V4Button variant="primary" disabled={guardando} onClick={() => void guardar()}>
            {guardando ? 'Guardando…' : 'Guardar cambios'}
          </V4Button>
        </div>
      ) : aviso ? (
        <p className={s.exito} role="status">
          <V4Icon name="check-circle" size={16} />
          {aviso}
        </p>
      ) : null}
    </div>
  );
}

function VistaImagen({ url }: { url: string }) {
  const limpio = url.trim();
  const [roto, setRoto] = useState(false);
  useEffect(() => setRoto(false), [limpio]);
  if (!limpio || roto || !/^https?:\/\//i.test(limpio)) {
    return <span className={s.imagenVacia}>Sin foto</span>;
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- foto externa que el recinto declara
    <img
      className={s.imagenVista}
      src={limpio}
      alt=""
      loading="lazy"
      onError={() => setRoto(true)}
    />
  );
}

function Cargando() {
  return (
    <div className={s.pagina} aria-busy="true" aria-label="Cargando el recinto">
      <V4Skeleton height={24} width={160} radius={8} />
      <V4Skeleton height={44} width={420} radius={12} />
      <V4Skeleton height={252} radius={24} />
      <V4Skeleton height={360} radius={24} />
    </div>
  );
}
