'use client';

import { venuePlace } from '@/lib/venue-place';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import {
  NamedStatus,
  StageArt,
  TicketButton,
  TicketState,
  formatEventDateTime,
} from '@boletera/ui';
import { ArteEvento } from '@/components/tienda/ArteEvento';
import type { ArteEvento as ArteDelEvento } from '@/lib/tienda/arte';
import type { CardEvent } from '@/components/home/EventCard';
import { ProximosEventos } from '@/components/home/ProximosEventos';
import { SiteHeader } from '@/components/SiteHeader';
import { normalizeCartItem, secondsUntil, useCartStore, type CartItem } from '@/lib/cart-store';
import { formatCountdown } from '@/lib/payment-window';
import { releaseHolds } from '@/lib/release-holds';
import { compactSeatLabels, describeSeats, plainSeatLabel } from '@/components/seatmap/seat-labels';
import { withoutNote } from '@/lib/zone-family';
import { notaDeHora } from '@/lib/tienda/zona-nota';
import { fetchCartPricing, formatMoney, type CartPricing } from '@/lib/pricing';
import { IconoModulo } from '@/components/tienda/IconoModulo';
import { CabeceraCompra, RelojCompra } from '@/components/CabeceraCompra';
import { DesgloseCompra } from '@/components/DesgloseCompra';
import { lineasDeCotizacion } from '@/lib/tienda/cotizacion';
import styles from './cart.module.scss';

const API = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1';

function releaseItem(item: CartItem) {
  const holdIds = item.lines?.flatMap((l) => l.holdIds) ?? item.holdIds ?? [];
  releaseHolds(holdIds);
}

/** «Sáb 2 ene · 21:00» en la hora del recinto; «· hora de Cancún» solo si no es Ciudad de México. */
function fmtDate(iso?: string, timezone?: string) {
  if (!iso) return null;
  const cuando = formatEventDateTime(iso, timezone);
  const nota = notaDeHora({ timezone });
  return nota ? `${cuando} · ${nota}` : cuando;
}

/** Aviso de vista («Visibilidad limitada») de los asientos del carrito, dicho una sola vez. */
function seatViewNote(item: CartItem) {
  const labels = item.lines?.flatMap((l) => l.seatLabels ?? []) ?? item.seatLabels ?? [];
  return describeSeats(labels).note;
}

function seatSummary(item: CartItem) {
  const labels = item.lines?.flatMap((l) => l.seatLabels ?? []) ?? item.seatLabels ?? [];
  if (!labels.length) return null;
  const compact = compactSeatLabels(labels);
  const shown = compact.slice(0, 4).join(' · ');
  return compact.length > 4 ? `${shown}…` : shown;
}

/** Cada asiento con su apartado, para poder quitar uno solo (holdIds y seatLabels van en el mismo orden). */
function seatHolds(item: CartItem) {
  const all = (item.lines ?? []).flatMap((l) =>
    (l.seatLabels ?? []).flatMap((label, i) =>
      l.holdIds[i] ? [{ label: plainSeatLabel(label), holdId: l.holdIds[i] }] : []
    )
  );
  // Con una sola zona, la fila «Zonas» ya la dice: la ficha de cada asiento queda en «Fila A · Asiento 23».
  // La zona puede traer « · » dentro («Nivel 300 · 301»), por eso se separa por «Fila …», no por el primer punto.
  const split = (label: string) => {
    const m = /^(.*?)\s*·\s*(Fila [^·]+·\s*Asiento .+)$/.exec(label);
    return m ? { zone: m[1]!.trim(), rest: m[2]!.trim() } : null;
  };
  const parts = all.map((a) => split(a.label));
  const sameZone =
    all.length > 0 && parts.every((p) => p && p.zone === parts[0]!.zone) && parts[0] !== null;
  return sameZone ? all.map((a, i) => ({ ...a, label: parts[i]!.rest })) : all;
}

function lineBreakdown(item: CartItem) {
  if (!item.lines?.length) return null;
  if (item.lines.length === 1 && !item.lines[0].offerName) return null;
  return item.lines
    .map((l) => `${withoutNote(l.offerName || 'Zona')} ×${l.quantity || l.holdIds.length}`)
    .join(' · ');
}

/** Solo el precio de lista que trae el carrito: aún sin cargos ni IVA. */
function itemSubtotal(item: CartItem) {
  const fromLines = item.lines?.reduce((s, l) => s + (l.lineTotal ?? 0), 0) ?? 0;
  if (fromLines > 0) return fromLines;
  return item.lineTotal ?? 0;
}

function pricingItemsFor(item: CartItem) {
  return (item.lines ?? [])
    .map((l) => ({
      offerId: l.offerId,
      quantity: l.quantity || l.holdIds.length,
      // Con sus apartados la API cotiza lo que va a cobrar, aunque el precio haya subido después.
      holdIds: l.holdIds,
    }))
    .filter((l) => l.offerId && l.quantity > 0);
}

function goCheckout(router: ReturnType<typeof useRouter>, item: CartItem) {
  const normalized = normalizeCartItem(item);
  const lines = normalized.lines?.length
    ? normalized.lines
    : normalized.offerId && normalized.holdIds
      ? [{ offerId: normalized.offerId, holdIds: normalized.holdIds }]
      : [];
  const params = new URLSearchParams({
    eventId: normalized.eventId,
    holdIds: lines.flatMap((l) => l.holdIds).join(','),
    expiresAt: normalized.expiresAt,
  });
  if (lines.length === 1) params.set('offerId', lines[0].offerId);
  router.push(`/checkout?${params}`);
}

export default function CartPage() {
  const rawItems = useCartStore((s) => s.items);
  const removeAt = useCartStore((s) => s.removeAt);
  const removeSeat = useCartStore((s) => s.removeSeat);
  const clear = useCartStore((s) => s.clear);
  const router = useRouter();
  const [tick, setTick] = useState(0);
  // Los carritos nuevos traen la foto (`item.image`); los guardados antes no: esa foto se pide a la ficha pública.
  const [images, setImages] = useState<
    Record<string, { image: string | null; arte: ArteDelEvento | null; hay: boolean }>
  >({});

  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(id);
  }, []);

  // Sin boletos apartados, lo que hay a la venta (la tienda en grande ya pone su cartelera debajo).
  const vacio = rawItems.length === 0;
  const [enVenta, setEnVenta] = useState<CardEvent[]>([]);
  useEffect(() => {
    if (!vacio || document.documentElement.dataset.tienda === 'grande') return;
    const controller = new AbortController();
    fetch(`${API}/discovery/events?limit=20`, { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : []))
      .then((lista: CardEvent[]) => setEnVenta(Array.isArray(lista) ? lista : []))
      .catch(() => {});
    return () => controller.abort();
  }, [vacio]);

  const slugsKey = rawItems
    .filter((i) => !i.image)
    .map((i) => i.slug)
    .filter(Boolean)
    .join('|');
  useEffect(() => {
    const controller = new AbortController();
    for (const slug of slugsKey ? slugsKey.split('|') : []) {
      fetch(`${API}/discovery/events/${encodeURIComponent(slug)}`, { signal: controller.signal })
        .then((r) => (r.ok ? r.json() : null))
        .then(
          (
            data: {
              image?: string | null;
              bannerImage?: string | null;
              artwork?: ArteDelEvento | null;
            } | null
          ) => {
            if (!data) return;
            const image = data.image || data.bannerImage || null;
            const arte = data.artwork ?? null;
            setImages((prev) => ({
              ...prev,
              [slug]: { image, arte, hay: Boolean(image || arte) },
            }));
          }
        )
        .catch(() => {});
    }
    return () => controller.abort();
  }, [slugsKey]);

  const items = useMemo(() => rawItems.map(normalizeCartItem), [rawItems, tick]);

  const active = items.filter((i) => secondsUntil(i.expiresAt) > 0);
  const expired = items.filter((i) => secondsUntil(i.expiresAt) <= 0);
  const listSubtotal = active.reduce((s, i) => s + itemSubtotal(i), 0);
  const seatCount = active.reduce((s, i) => s + i.seatCount, 0);
  const currency = active[0]?.currency || 'MXN';
  const soonest = active.reduce(
    (min, i) => Math.min(min, secondsUntil(i.expiresAt)),
    Number.POSITIVE_INFINITY
  );

  // Precio final con cargos e IVA, ya en el carrito.
  //
  // Enseñar aquí un «estimado» de $800 y cobrar $1,044 al final es exactamente
  // lo que la ley mexicana no permite: el precio anunciado tiene que ser el que
  // se paga. `pricing/calculate-cart` es público y devuelve el desglose, así que
  // se pide por evento (el endpoint es de un solo evento) y se suma.
  const pricingKey = active
    .map(
      (i) =>
        `${i.eventId}:${pricingItemsFor(i)
          .map((l) => `${l.offerId}x${l.quantity}:${l.holdIds?.join('+') ?? ''}`)
          .join(',')}`
    )
    .join('|');
  const [pricingByEvent, setPricingByEvent] = useState<Record<string, CartPricing>>({});
  const [pricingLoading, setPricingLoading] = useState(false);

  useEffect(() => {
    const targets = active
      .map((item) => ({ eventId: item.eventId, items: pricingItemsFor(item) }))
      .filter((t) => t.items.length);
    if (!targets.length) {
      setPricingByEvent({});
      return;
    }
    const controller = new AbortController();
    setPricingLoading(true);
    void Promise.all(
      targets.map((t) =>
        fetchCartPricing(API, { eventId: t.eventId, items: t.items }, controller.signal).then(
          (data) => [t.eventId, data] as const
        )
      )
    )
      .then((entries) => {
        if (controller.signal.aborted) return;
        const next: Record<string, CartPricing> = {};
        for (const [eventId, data] of entries) if (data) next[eventId] = data;
        setPricingByEvent(next);
      })
      .finally(() => {
        if (!controller.signal.aborted) setPricingLoading(false);
      });
    return () => controller.abort();
    // `pricingKey` resume qué se está cotizando; `active` cambia de identidad
    // cada segundo por el tick del temporizador y dispararía una petición por
    // segundo.
  }, [pricingKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const priced = active.filter((i) => pricingByEvent[i.eventId]);
  const allPriced = priced.length === active.length && active.length > 0;
  const grandTotal = priced.reduce((s, i) => s + Number(pricingByEvent[i.eventId].total || 0), 0);
  const suma = (campo: 'subtotal' | 'fees' | 'taxes' | 'discount') =>
    priced.reduce((s, i) => s + Number(pricingByEvent[i.eventId][campo] || 0), 0);
  const renglones = [
    ...(active.length > 1
      ? [
          { clave: 'eventos', texto: 'Eventos', valor: active.length },
          { clave: 'asientos', texto: 'Asientos', valor: seatCount },
        ]
      : []),
    ...lineasDeCotizacion(
      allPriced
        ? {
            subtotal: suma('subtotal'),
            fees: suma('fees'),
            taxes: suma('taxes'),
            discount: suma('discount'),
          }
        : { subtotal: listSubtotal },
      'Precio de los boletos'
    ).map((linea) => ({ ...linea, valor: formatMoney(linea.valor, currency) })),
  ];

  return (
    <>
      <SiteHeader />
      <main
        id="contenido"
        tabIndex={-1}
        className={styles.page}
        data-vacio={items.length ? undefined : ''}
        data-uno={active.length === 1 ? '' : undefined}
      >
        {/* Sin boletos no hay pasos que contar. */}
        <CabeceraCompra
          titulo="Tu apartado"
          paso={active.length ? 1 : undefined}
          volver={
            active.length === 1 && active[0]!.slug
              ? { href: `/events/${active[0]!.slug}`, etiqueta: 'Volver al evento' }
              : { href: '/', etiqueta: 'Volver a la cartelera' }
          }
        >
          {active.length === 1 ? (
            <RelojCompra segundos={soonest} etiqueta="Tiempo que queda de tu apartado" />
          ) : null}
        </CabeceraCompra>

        {!items.length ? (
          <>
            <TicketState
              title="Aún no apartas boletos"
              body="Cuando elijas tus lugares, aquí los verás apartados mientras pagas."
              icon={<IconoModulo id="boletos" tam={96} />}
              minHeight={240}
              action={
                <Link href="/" className="bt-action">
                  Ver la cartelera
                </Link>
              }
            />
            <ProximosEventos eventos={enVenta} />
          </>
        ) : (
          <div className={styles.grid}>
            <section className={styles.list} aria-label="Reservas en carrito">
              {active.map((item) => {
                const idx = rawItems.findIndex((r) => r.eventId === item.eventId);
                const sec = secondsUntil(item.expiresAt);
                const urgent = sec > 0 && sec < 120;
                const listPrice = itemSubtotal(item);
                const pricing = pricingByEvent[item.eventId];
                const itemCurrency = item.currency || currency;
                const seats = seatSummary(item);
                const zones = lineBreakdown(item);
                const when = fmtDate(item.startsAt, item.timezone);

                return (
                  <article key={item.eventId} className={styles.card}>
                    <div className={styles.cardInner}>
                      <div className={styles.posterThumb} aria-hidden="true">
                        {item.image || images[item.slug ?? '']?.hay ? (
                          <ArteEvento
                            arte={images[item.slug ?? '']?.arte ?? null}
                            variante="card"
                            respaldo={item.image || images[item.slug ?? '']?.image || null}
                            alt=""
                            sizes="(max-width: 560px) 480px, 240px"
                          />
                        ) : (
                          <StageArt seed={item.slug ?? item.eventId} fade={false} />
                        )}
                      </div>
                      <div className={styles.cardContent}>
                        <div className={styles.cardTop}>
                          <div className={styles.cardHead}>
                            <NamedStatus status="apartado" />
                            <h2>
                              {item.slug ? (
                                <Link href={`/events/${item.slug}`}>{item.eventTitle}</Link>
                              ) : (
                                item.eventTitle
                              )}
                            </h2>
                            <p className={styles.meta}>
                              {[venuePlace(item.venueName, item.venueCity), when]
                                .filter(Boolean)
                                .join(' · ')}
                            </p>
                          </div>
                          <div
                            className={`${styles.timer} ${urgent ? styles.timerUrgent : ''}`}
                            role="timer"
                            aria-label={`Tiempo restante de la reserva para ${item.eventTitle}`}
                          >
                            <span>Tiempo</span>
                            <strong>{formatCountdown(sec)}</strong>
                          </div>
                        </div>

                        <dl className={styles.facts}>
                          <div className={styles.factBoletos}>
                            <dt>Boletos</dt>
                            <dd>
                              {item.seatCount} asiento{item.seatCount === 1 ? '' : 's'}
                            </dd>
                          </div>
                          {zones && (
                            <div>
                              <dt>Zonas</dt>
                              <dd>{zones}</dd>
                            </div>
                          )}
                          {seats && (
                            <div>
                              <dt>Asientos</dt>
                              <dd>
                                {seatHolds(item).length > 1 ? (
                                  <ul className={styles.seatChips} aria-label="Asientos apartados">
                                    {seatHolds(item).map((seat) => (
                                      <li key={seat.holdId}>
                                        <span>{seat.label}</span>
                                        <button
                                          type="button"
                                          aria-label={`Quitar ${seat.label}`}
                                          title="Quitar"
                                          onClick={() => {
                                            releaseHolds([seat.holdId]);
                                            removeSeat(item.eventId, seat.holdId);
                                          }}
                                        >
                                          <svg
                                            aria-hidden="true"
                                            width="14"
                                            height="14"
                                            viewBox="0 0 24 24"
                                            fill="none"
                                            stroke="currentColor"
                                            strokeWidth="2.4"
                                          >
                                            <path d="M6 6l12 12M18 6L6 18" />
                                          </svg>
                                        </button>
                                      </li>
                                    ))}
                                  </ul>
                                ) : (
                                  <span>{seatHolds(item)[0]?.label ?? seats}</span>
                                )}
                              </dd>
                            </div>
                          )}
                          {seatViewNote(item) ? (
                            <div>
                              <dt>Vista</dt>
                              <dd>{seatViewNote(item)}</dd>
                            </div>
                          ) : null}
                          {pricing ? (
                            <>
                              <div className={styles.factPrecio}>
                                <dt>Precio de los boletos</dt>
                                <dd>{formatMoney(pricing.subtotal, itemCurrency)}</dd>
                              </div>
                              <div className={styles.factPrecio}>
                                <dt>Cargo por servicio + IVA</dt>
                                <dd>
                                  {formatMoney(
                                    Number(pricing.fees || 0) + Number(pricing.taxes || 0),
                                    itemCurrency
                                  )}
                                </dd>
                              </div>
                              {Number(pricing.discount) > 0 && (
                                <div className={styles.factDescuento}>
                                  <dt>Descuento</dt>
                                  <dd>−{formatMoney(pricing.discount, itemCurrency)}</dd>
                                </div>
                              )}
                              <div className={styles.factTotal}>
                                <dt>Total a pagar</dt>
                                <dd>{formatMoney(pricing.total, itemCurrency)}</dd>
                              </div>
                            </>
                          ) : listPrice > 0 ? (
                            <div>
                              <dt>Precio de los boletos</dt>
                              <dd>
                                {formatMoney(listPrice, itemCurrency)}
                                <span className={styles.factNote}>
                                  {pricingLoading
                                    ? ' · calculando cargos e IVA…'
                                    : ' · falta sumar cargos e IVA'}
                                </span>
                              </dd>
                            </div>
                          ) : null}
                        </dl>

                        <div className={styles.actions}>
                          {/* Con un solo evento la primaria es «Continuar al pago» del
                              resumen; aquí va secundario para no tener dos primarias. */}
                          <TicketButton
                            type="button"
                            className={styles.irAPagar}
                            variant={active.length === 1 ? 'secondary' : 'primary'}
                            onClick={() => goCheckout(router, item)}
                          >
                            Ir a pagar
                          </TicketButton>
                          {item.slug && (
                            <Link href={`/events/${item.slug}`} className={styles.textLink}>
                              Ver evento
                            </Link>
                          )}
                          <button
                            type="button"
                            className={styles.quitar}
                            onClick={() => {
                              if (idx < 0) return;
                              releaseItem(item);
                              removeAt(idx);
                            }}
                          >
                            <svg
                              aria-hidden="true"
                              width="14"
                              height="14"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2.4"
                            >
                              <path d="M6 6l12 12M18 6L6 18" />
                            </svg>
                            Quitar
                          </button>
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}

              {expired.length > 0 && (
                <section className={styles.expiredBlock} aria-labelledby="cart-expired">
                  <h3 id="cart-expired">Reservas vencidas</h3>
                  <p className={styles.hint}>
                    El apartado se liberó. Vuelve al evento para elegir de nuevo.
                  </p>
                  <ul>
                    {expired.map((item) => {
                      const idx = rawItems.findIndex((r) => r.eventId === item.eventId);
                      return (
                        <li key={`exp-${item.eventId}`}>
                          <span>{item.eventTitle}</span>
                          <div>
                            {item.slug && <Link href={`/events/${item.slug}`}>Reelegir</Link>}
                            <button type="button" onClick={() => idx >= 0 && removeAt(idx)}>
                              Limpiar
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              )}
            </section>

            <aside className={styles.summary} aria-label="Resumen">
              <div className={styles.summaryCard}>
                <h2>Resumen</h2>
                <DesgloseCompra
                  renglones={renglones}
                  total={allPriced ? formatMoney(grandTotal, currency) : undefined}
                  nota="Incluye cargos e IVA"
                />

                {allPriced ? null : (
                  <p className={styles.hint}>
                    {pricingLoading
                      ? 'Calculando el total con cargo por servicio e IVA…'
                      : 'El total con cargo por servicio e IVA se muestra en el pago, antes de cualquier cobro.'}
                  </p>
                )}

                {active.length === 1 ? (
                  <TicketButton
                    type="button"
                    fullWidth
                    className={styles.continuar}
                    onClick={() => goCheckout(router, active[0])}
                  >
                    Continuar al pago
                  </TicketButton>
                ) : active.length > 1 ? (
                  <p className={styles.multiNote}>
                    Paga cada evento por separado para conservar cada apartado.
                  </p>
                ) : null}

                <p className={styles.trust}>Boletos oficiales · Pago seguro</p>

                <div className={styles.summaryFooter}>
                  <Link href="/events">Seguir explorando</Link>
                  <button
                    type="button"
                    className={styles.quitar}
                    onClick={() => {
                      active.forEach((item) => releaseItem(item));
                      clear();
                    }}
                  >
                    <svg
                      aria-hidden="true"
                      width="14"
                      height="14"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.4"
                    >
                      <path d="M6 6l12 12M18 6L6 18" />
                    </svg>
                    Vaciar carrito
                  </button>
                </div>
              </div>
            </aside>
          </div>
        )}
        {/* Teléfono y tableta: el total y seguir, siempre a la mano. */}
        {active.length === 1 ? (
          <div className={styles.barra}>
            <span>
              <small>{allPriced ? 'Total a pagar' : 'Precio de los boletos'}</small>
              <strong>{formatMoney(allPriced ? grandTotal : listSubtotal, currency)}</strong>
            </span>
            <TicketButton type="button" onClick={() => goCheckout(router, active[0])}>
              Continuar al pago
            </TicketButton>
          </div>
        ) : null}
      </main>
    </>
  );
}
