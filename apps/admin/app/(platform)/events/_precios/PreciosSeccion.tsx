'use client';

import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { V4Button, V4Card, V4Icon, V4SrOnly, V4State } from '@boletera/ui';
import { ApiError, adminApi } from '@/lib/api';
import { updateOffer } from '@/lib/platform-api';
import { Aviso, Dialogo, Esqueleto, useRetraso } from '../../_listas/Panel';
import { IconoModulo } from '../../_v5/IconoModulo';
import { entero } from '../../_v5/numeros';
import { useAvisoSalida } from '../[id]/edit/useAvisoSalida';
import { formatWhen, readOffers, type OfferView } from '../_ticket/read';
import {
  MAX_DESCUENTO,
  METODOS,
  NOMBRE_METODO,
  borradorDe,
  cambiosDe,
  cuerpoDePrecios,
  errorDeZona,
  escribirMonto,
  precioDelEvento,
  preciosDe,
  type Borrador,
  type BorradorZona,
  type CambioZona,
  type Metodo,
  type PreciosGuardados,
  type PreciosZona,
  type ZonaGuardada,
} from './precios';
import s from './precios.module.scss';

const pesos = (n: number | null) =>
  n == null
    ? '—'
    : n.toLocaleString('es-MX', {
        style: 'currency',
        currency: 'MXN',
        currencyDisplay: 'narrowSymbol',
      });

function fallo(causa: unknown): string {
  return causa instanceof ApiError ? causa.userMessage : 'No se guardó. Revisa tu conexión.';
}

/** Precios del evento: uno por zona y, si está activado, menor por transferencia o en efectivo. */
export function PreciosSeccion({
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
  const [guardado, setGuardado] = useState<PreciosGuardados | null>(null);
  const [borrador, setBorrador] = useState<Borrador | null>(null);
  const [errorCarga, setErrorCarga] = useState<string | null>(null);
  const [revisando, setRevisando] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [listo, setListo] = useState(false);
  const [zonaVista, setZonaVista] = useState<string | null>(null);
  const ofertas = useMemo(() => new Map(readOffers(event).map((o) => [o.id, o])), [event]);
  const husoRaw = (event as { timezone?: unknown } | null)?.timezone;
  const huso = typeof husoRaw === 'string' && husoRaw ? husoRaw : 'America/Mexico_City';

  const leer = useCallback(
    () => adminApi<PreciosGuardados>(`/events/manage/${eventId}/prices`, token),
    [eventId, token]
  );
  const cargar = useCallback(async () => {
    setErrorCarga(null);
    try {
      const datos = await leer();
      setGuardado(datos);
      setBorrador(borradorDe(datos));
      setZonaVista((z) => z ?? datos.zones[0]?.id ?? null);
    } catch (causa) {
      setErrorCarga(
        causa instanceof ApiError ? causa.userMessage : 'Revisa tu conexión e intenta de nuevo.'
      );
    }
  }, [leer]);
  useEffect(() => {
    void cargar();
  }, [cargar]);

  const cambios = useMemo(
    () => (guardado && borrador ? cambiosDe(guardado, borrador) : []),
    [guardado, borrador]
  );
  const cuerpo = guardado && borrador ? cuerpoDePrecios(guardado, borrador) : null;
  const sucio = cambios.length > 0 || cuerpo != null;
  const salida = useAvisoSalida(sucio, { porSeccion: true });

  if (errorCarga) {
    return (
      <V4State
        kind="error"
        heading="h2"
        title="No pudimos cargar los precios"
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
  if (!guardado || !borrador) return <Esqueleto filas={5} etiqueta="Cargando precios" />;
  if (guardado.zones.length === 0) {
    return (
      <V4Card>
        <V4State
          icon="ticket"
          heading="h2"
          title="Este evento todavía no tiene zonas"
          action={
            canWrite ? (
              <V4Button variant="primary" href="/venues">
                Ver recintos y planos
              </V4Button>
            ) : null
          }
        >
          Agrega las zonas en el plano del recinto y aquí les pones precio.
        </V4State>
      </V4Card>
    );
  }

  const { byMethod } = guardado;
  const errores = new Map(
    guardado.zones.map((z) => [
      z.id,
      errorDeZona(borrador.zonas[z.id]!, borrador.descuento, z.basePrice === 0),
    ])
  );
  const conError = guardado.zones.filter((z) => errores.get(z.id));

  const tocar = () => {
    setListo(false);
    setError(null);
  };
  const cambiarZona = (id: string, parcial: Partial<BorradorZona>) => {
    tocar();
    setZonaVista(id);
    setBorrador((b) => b && { ...b, zonas: { ...b.zonas, [id]: { ...b.zonas[id]!, ...parcial } } });
  };
  const cambiarDescuento = (metodo: 'TRANSFER' | 'CASH', n: number) => {
    tocar();
    setBorrador((b) => b && { ...b, descuento: { ...b.descuento, [metodo]: n } });
  };

  async function guardar() {
    if (!guardado || !borrador || guardando || conError.length || !sucio) return;
    setGuardando(true);
    setError(null);
    try {
      if (cuerpo) {
        await adminApi(`/events/manage/${eventId}/prices`, token, {
          method: 'PUT',
          body: JSON.stringify(cuerpo),
        });
      }
      for (const c of cambios) {
        if (c.nombreAntes == null && c.aLaVenta == null) continue;
        await updateOffer(token, eventId, c.id, {
          ...(c.nombreAntes != null ? { name: c.nombre } : {}),
          ...(c.aLaVenta != null ? { isAvailable: c.aLaVenta } : {}),
        });
      }
      const datos = await leer();
      setGuardado(datos);
      setBorrador(borradorDe(datos));
      setListo(true);
      setRevisando(false);
    } catch (causa) {
      setError(fallo(causa));
      // Lo que sí alcanzó a guardarse deja de contar como cambio; lo escrito se conserva.
      await leer().then(setGuardado, () => undefined);
    } finally {
      setGuardando(false);
    }
  }

  const nPrecios = cambios.reduce((n, c) => n + c.filas.length, 0);
  const estado = conError.length
    ? 'Hay un dato por corregir'
    : nPrecios
      ? nPrecios === 1
        ? '1 precio sin guardar'
        : `${entero(nPrecios)} precios sin guardar`
      : sucio
        ? 'Cambios sin guardar'
        : 'Cambios guardados';
  const detalle = conError.length
    ? `Está marcado en ${conError[0]!.name}`
    : sucio
      ? resumenZonas(cambios)
      : 'Ya se cobran en la tienda, la taquilla y las apps';
  const zona = guardado.zones.find((z) => z.id === zonaVista) ?? guardado.zones[0]!;

  return (
    <section className={s.seccion} aria-label="Precios">
      <div className={s.dos}>
        <div className={s.pila}>
          {byMethod ? (
            <V4Card className={s.tarjeta}>
              <h2>Precio según la forma de pago</h2>
              <p className={s.sub}>Se aplica a todas las zonas.</p>
              <div className={s.regla}>
                <div className={s.metodo}>
                  <FormaDePago icono="tarjeta" nombre="Tarjeta" nota="Se anuncia" />
                  <strong className={s.normal}>Precio normal</strong>
                </div>
                <div className={s.metodo}>
                  <FormaDePago
                    icono="spei"
                    nombre="Transferencia"
                    nota={guardado.online.SPEI ? 'En línea' : 'Apagada en la tienda'}
                  />
                  <Descuento
                    nombre="transferencia"
                    valor={borrador.descuento.TRANSFER}
                    puedeEditar={canWrite}
                    onCambio={(n) => cambiarDescuento('TRANSFER', n)}
                  />
                </div>
                <div className={s.metodo}>
                  <FormaDePago
                    icono="efectivo"
                    nombre="Efectivo"
                    nota={guardado.online.OXXO ? 'Taquilla y OXXO' : 'Taquilla'}
                  />
                  <Descuento
                    nombre="efectivo"
                    valor={borrador.descuento.CASH}
                    puedeEditar={canWrite}
                    onCambio={(n) => cambiarDescuento('CASH', n)}
                  />
                </div>
              </div>
            </V4Card>
          ) : null}

          <V4Card className={s.tarjeta}>
            <h2>Precio por zona</h2>
            <div className={s.encabezado} data-metodos={byMethod || undefined} aria-hidden="true">
              <span>Zona</span>
              {byMethod ? (
                METODOS.map((m) => <span key={m}>{NOMBRE_METODO[m]}</span>)
              ) : (
                <span>Precio</span>
              )}
            </div>
            <ul className={s.zonas}>
              {guardado.zones.map((z) => (
                <FilaZona
                  key={z.id}
                  zona={z}
                  borrador={borrador.zonas[z.id]!}
                  descuento={borrador.descuento}
                  error={errores.get(z.id) ?? null}
                  oferta={ofertas.get(z.id)}
                  huso={huso}
                  byMethod={byMethod}
                  puedeEditar={canWrite}
                  onCambio={(parcial) => cambiarZona(z.id, parcial)}
                  onVer={() => setZonaVista(z.id)}
                />
              ))}
            </ul>
          </V4Card>
        </div>

        <LoQuePaga
          eventId={eventId}
          token={token}
          zonas={guardado.zones}
          zona={zona}
          precios={preciosDe(borrador.zonas[zona.id]!, borrador.descuento)}
          byMethod={byMethod}
          valida={!errores.get(zona.id)}
          onZona={setZonaVista}
        />
      </div>

      {canWrite && (sucio || listo) ? (
        <div className={s.guardar} data-barra-accion="">
          <div aria-live="polite">
            <strong>{estado}</strong>
            <span>{detalle}</span>
          </div>
          <V4Button
            variant="primary"
            disabled={!sucio || conError.length > 0}
            onClick={() => {
              setError(null);
              setRevisando(true);
            }}
          >
            Revisar
          </V4Button>
        </div>
      ) : null}

      <Dialogo
        abierto={revisando}
        titulo="Revisa los precios nuevos"
        ocupado={guardando}
        onCerrar={() => setRevisando(false)}
        pie={
          <>
            <V4Button variant="secondary" disabled={guardando} onClick={() => setRevisando(false)}>
              Seguir editando
            </V4Button>
            <V4Button variant="primary" disabled={guardando} onClick={() => void guardar()}>
              {guardando ? 'Guardando' : 'Guardar precios'}
            </V4Button>
          </>
        }
      >
        <div className={s.revision}>
          {error ? <Aviso tono="malo">{error}</Aviso> : null}
          <div className={s.donde}>
            <strong>Se cobra en la tienda, la taquilla y las apps</strong>
            <p>Quien ya apartó un lugar nunca paga más de lo que vio. Si baja, paga el nuevo.</p>
          </div>
          {cambios.map((c) => (
            <Cambio key={c.id} cambio={c} byMethod={byMethod} />
          ))}
          {cambios.length === 0 ? <p>El precio de cada zona queda igual.</p> : null}
        </div>
      </Dialogo>
      {salida.dialogo}
    </section>
  );
}

function resumenZonas(cambios: CambioZona[]): string {
  const nombres = cambios.slice(0, 3).map((c) => c.nombre);
  const mas = cambios.length - nombres.length;
  if (!nombres.length) return 'Regla del evento';
  return nombres.join(', ') + (mas > 0 ? ` y ${entero(mas)} más` : '');
}

function FormaDePago({
  icono,
  nombre,
  nota,
}: {
  icono: 'tarjeta' | 'spei' | 'efectivo';
  nombre: string;
  nota: string;
}) {
  return (
    <div className={s.forma}>
      <IconoModulo id={icono} size={40} />
      <div>
        <strong>{nombre}</strong>
        <span>{nota}</span>
      </div>
    </div>
  );
}

function Descuento({
  nombre,
  valor,
  puedeEditar,
  onCambio,
}: {
  nombre: string;
  valor: number;
  puedeEditar: boolean;
  onCambio: (n: number) => void;
}) {
  const cifra = `${valor.toLocaleString('es-MX')} %`;
  const texto = valor > 0 ? `−${cifra}` : 'Igual';
  if (!puedeEditar) return <strong className={s.normal}>{texto}</strong>;
  return (
    <div className={s.paso} role="group" aria-label={`Descuento con ${nombre}`}>
      <button
        type="button"
        aria-label={`Menos descuento con ${nombre}`}
        disabled={valor <= 0}
        onClick={() => onCambio(Math.max(0, valor - 1))}
      >
        <V4Icon name="minus" size={18} />
      </button>
      <strong aria-live="polite">
        <span aria-hidden="true">{texto}</span>
        <V4SrOnly>{valor > 0 ? `${cifra} menos` : texto}</V4SrOnly>
      </strong>
      <button
        type="button"
        aria-label={`Más descuento con ${nombre}`}
        disabled={valor >= MAX_DESCUENTO}
        onClick={() => onCambio(Math.min(MAX_DESCUENTO, valor + 1))}
      >
        <V4Icon name="plus" size={18} />
      </button>
    </div>
  );
}

function FilaZona({
  zona,
  borrador,
  descuento,
  error,
  oferta,
  huso,
  byMethod,
  puedeEditar,
  onCambio,
  onVer,
}: {
  zona: ZonaGuardada;
  borrador: BorradorZona;
  descuento: Borrador['descuento'];
  error: ReturnType<typeof errorDeZona>;
  oferta: OfferView | undefined;
  huso: string;
  byMethod: boolean;
  puedeEditar: boolean;
  onCambio: (parcial: Partial<BorradorZona>) => void;
  onVer: () => void;
}) {
  const [abierta, setAbierta] = useState(false);
  const id = useId();
  const nombre = borrador.nombre.trim() || zona.name;
  const precios = preciosDe(borrador, descuento);
  const metodos: readonly Metodo[] = byMethod ? METODOS : ['CARD'];
  return (
    <li className={s.zona}>
      <div className={s.fila} data-metodos={byMethod || undefined}>
        <button
          type="button"
          className={s.nombre}
          aria-expanded={abierta}
          aria-controls={`${id}-datos`}
          onClick={() => setAbierta((v) => !v)}
        >
          <span>
            <strong>{nombre}</strong>
            <span>
              {borrador.aLaVenta
                ? `${entero(zona.remaining)} libres de ${entero(zona.total)}`
                : 'No está a la venta'}
            </span>
          </span>
          <V4Icon name="caret-down" size={16} />
        </button>
        {metodos.map((m) => {
          const etiqueta = byMethod
            ? `${nombre}, precio con ${NOMBRE_METODO[m].toLowerCase()}`
            : `${nombre}, precio`;
          const delEvento = m === 'CARD' ? null : precioDelEvento(borrador, m, descuento);
          return (
            <div key={m} className={s.campo}>
              {byMethod ? (
                <span className={s.etiqueta} aria-hidden="true">
                  {m === 'TRANSFER' ? 'Transfer.' : NOMBRE_METODO[m]}
                </span>
              ) : null}
              {puedeEditar ? (
                <label className={s.dinero} data-mal={error?.campo === m || undefined}>
                  <V4SrOnly>{etiqueta}</V4SrOnly>
                  <span aria-hidden="true">$</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    value={borrador[m] ?? escribirMonto(precios[m])}
                    aria-invalid={error?.campo === m || undefined}
                    aria-describedby={error?.campo === m ? `${id}-error` : undefined}
                    onFocus={onVer}
                    onChange={(e) => onCambio({ [m]: e.target.value })}
                  />
                </label>
              ) : (
                <strong className={s.fijo}>{pesos(precios[m])}</strong>
              )}
              {puedeEditar && m !== 'CARD' && borrador[m] != null && delEvento !== precios[m] ? (
                <button
                  type="button"
                  className={s.volver}
                  aria-label={`${nombre}, ${NOMBRE_METODO[m].toLowerCase()}: volver a ${pesos(delEvento)}`}
                  onClick={() => onCambio({ [m]: null })}
                >
                  Volver a {pesos(delEvento)}
                </button>
              ) : null}
            </div>
          );
        })}
      </div>
      {error ? (
        <p id={`${id}-error`} className={s.error} role="alert">
          {error.texto}
        </p>
      ) : null}
      {abierta ? (
        <div id={`${id}-datos`} className={s.datos}>
          {puedeEditar ? (
            <div className={s.editar}>
              <label className={s.texto}>
                <span>Nombre de la zona</span>
                <input
                  type="text"
                  maxLength={120}
                  value={borrador.nombre}
                  aria-invalid={error?.campo === 'nombre' || undefined}
                  onChange={(e) => onCambio({ nombre: e.target.value })}
                />
              </label>
              <label className={s.venta}>
                <input
                  type="checkbox"
                  role="switch"
                  checked={borrador.aLaVenta}
                  onChange={(e) => onCambio({ aLaVenta: e.target.checked })}
                />
                <span>A la venta</span>
              </label>
            </div>
          ) : null}
          <DatosZona zona={zona} oferta={oferta} huso={huso} />
        </div>
      ) : null}
    </li>
  );
}

function DatosZona({
  zona,
  oferta,
  huso,
}: {
  zona: ZonaGuardada;
  oferta: OfferView | undefined;
  huso: string;
}) {
  const datos: [string, string][] = [['En el plano', zona.zone]];
  if (oferta) {
    datos.push(
      ['Vendidos', entero(oferta.soldQuantity)],
      ['Apartados', entero(oferta.holdQuantity)],
      ['Boletos por compra', `${entero(oferta.minPerOrder)} a ${entero(oferta.maxPerOrder)}`],
      ['Edad mínima', oferta.minAge ? `${entero(oferta.minAge)} años` : 'Sin mínimo'],
      ['Se vende desde', formatWhen(oferta.startDate, huso)],
      ['Se vende hasta', formatWhen(oferta.endDate, huso)]
    );
    if (oferta.description) datos.push(['Descripción', oferta.description]);
    if (oferta.cards !== 'Ninguna') datos.push(['Solo con tarjetas', oferta.cards]);
  }
  return (
    <dl className={s.lista}>
      {datos.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function Cambio({ cambio, byMethod }: { cambio: CambioZona; byMethod: boolean }) {
  const filas: [string, string, string][] = cambio.filas
    .filter((f) => byMethod || f.metodo === 'CARD')
    .map((f) => [byMethod ? NOMBRE_METODO[f.metodo] : 'Precio', pesos(f.antes), pesos(f.despues)]);
  if (cambio.nombreAntes != null) filas.push(['Nombre', cambio.nombreAntes, cambio.nombre]);
  if (cambio.aLaVenta != null) {
    filas.push(['A la venta', cambio.aLaVenta ? 'No' : 'Sí', cambio.aLaVenta ? 'Sí' : 'No']);
  }
  return (
    <div className={s.cambio}>
      <h3>{cambio.nombre}</h3>
      <dl>
        {filas.map(([que, antes, despues]) => (
          <div key={que}>
            <dt>{que}</dt>
            <dd>
              <V4SrOnly>Antes </V4SrOnly>
              <s>{antes}</s>
              <V4SrOnly>, ahora </V4SrOnly>
              <strong>{despues}</strong>
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

type Cotizacion = {
  offerId: string;
  quotes: { channel: 'WEB' | 'TAQUILLA'; method: string; price: number; total: number }[];
};

const COMO: Record<string, string> = {
  CARD: 'Tarjeta',
  SPEI: 'Transferencia',
  OXXO: 'Efectivo en OXXO',
  CASH: 'Efectivo',
};

/** Lo que pagaría una persona por un boleto con lo que está escrito, calculado por la API con los cargos de la venta. */
function LoQuePaga({
  eventId,
  token,
  zonas,
  zona,
  precios,
  byMethod,
  valida,
  onZona,
}: {
  eventId: string;
  token: string;
  zonas: ZonaGuardada[];
  zona: ZonaGuardada;
  precios: PreciosZona;
  byMethod: boolean;
  valida: boolean;
  onZona: (id: string) => void;
}) {
  const id = useId();
  const [cotizacion, setCotizacion] = useState<Cotizacion | null>(null);
  const [fallida, setFallida] = useState(false);
  const consulta = useRetraso(
    valida && precios.CARD
      ? new URLSearchParams({
          offerId: zona.id,
          card: String(precios.CARD),
          transfer: String(precios.TRANSFER ?? precios.CARD),
          cash: String(precios.CASH ?? precios.CARD),
        }).toString()
      : null
  );
  useEffect(() => {
    if (!consulta) return;
    let vivo = true;
    adminApi<Cotizacion>(`/events/manage/${eventId}/prices/preview?${consulta}`, token, {
      silent: true,
    }).then(
      (datos) => {
        if (!vivo) return;
        setCotizacion(datos);
        setFallida(false);
      },
      () => vivo && setFallida(true)
    );
    return () => {
      vivo = false;
    };
  }, [consulta, eventId, token]);

  const actual = cotizacion?.offerId === zona.id ? cotizacion : null;
  const grupos = [
    { titulo: 'En línea', filas: actual?.quotes.filter((q) => q.channel === 'WEB') ?? [] },
    { titulo: 'En taquilla', filas: actual?.quotes.filter((q) => q.channel === 'TAQUILLA') ?? [] },
  ];
  return (
    <V4Card className={`${s.tarjeta} ${s.vista}`}>
      <h2>Lo que paga el cliente</h2>
      <label htmlFor={`${id}-zona`}>
        <V4SrOnly>Zona</V4SrOnly>
      </label>
      <select id={`${id}-zona`} value={zona.id} onChange={(e) => onZona(e.target.value)}>
        {zonas.map((z) => (
          <option key={z.id} value={z.id}>
            {z.name}, un boleto
          </option>
        ))}
      </select>
      {!precios.CARD && valida ? <p className={s.sub}>Esta zona es gratis.</p> : null}
      {!valida ? <p className={s.sub}>Corrige el precio de la zona para ver el total.</p> : null}
      {valida && fallida ? (
        <p className={s.sub}>No se pudo calcular el total. Revisa tu conexión.</p>
      ) : null}
      {valida && precios.CARD && !fallida && !actual ? (
        <p className={s.sub} role="status">
          Calculando
        </p>
      ) : null}
      {valida && precios.CARD && !fallida && actual ? (
        <>
          {grupos.map((g) => {
            // Con un solo precio, las formas de pago que cuestan lo mismo van en un renglón.
            const iguales = !byMethod && new Set(g.filas.map((f) => f.total)).size === 1;
            const filas = iguales ? g.filas.slice(0, 1) : g.filas;
            return filas.length ? (
              <div key={g.titulo} className={s.grupo}>
                <h3>{g.titulo}</h3>
                <dl>
                  {filas.map((f) => (
                    <div key={f.method}>
                      <dt>{iguales ? 'Un boleto' : (COMO[f.method] ?? f.method)}</dt>
                      <dd>
                        <strong>{pesos(f.total)}</strong>
                        <span>Recibes {pesos(f.price)}</span>
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
            ) : null;
          })}
          <p className={s.sub}>En línea se suma el cargo por servicio con su IVA.</p>
        </>
      ) : null}
    </V4Card>
  );
}
