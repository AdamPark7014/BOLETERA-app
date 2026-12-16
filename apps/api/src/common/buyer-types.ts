import { priceBreakdown } from './pricing-rates';
import { BadRequestException } from '@nestjs/common';

/**
 * Tipos de comprador (Niño, INAPAM, Estudiante…): un descuento sobre el precio general de la zona.
 *
 * Toda la regla vive aquí para que la orden, la cotización del carrito y el cobro digan lo mismo.
 * El precio nunca sube respecto a lo cotizado al apartar: el tipo solo descuenta sobre una línea
 * que ya respetó ese tope.
 */

export type BuyerTypeRule = {
  id: string;
  name: string;
  /** 1–100. */
  discountPercent: number;
  /** Zonas donde aplica; vacío = todas. */
  offerIds: string[];
  maxPerOrder: number | null;
  requiresGeneral: boolean;
  doorNote: string | null;
  isActive: boolean;
};

export type BuyerTypeRequest = { buyerTypeId: string; offerId: string; quantity: number };

/** Boletos de una zona que van a un tipo (`null` = general). */
export type BuyerTypeSlot = { buyerType: BuyerTypeRule | null; quantity: number };

export type MoneyLine = {
  quantity: number;
  subtotal: number;
  fees: number;
  taxes: number;
  total: number;
};

export type PricedSlot = MoneyLine & {
  buyerType: BuyerTypeRule | null;
  unitPrice: number;
  unitFees: number;
  /** Lo que el tipo descontó del subtotal (0 en el general). */
  discount: number;
};

export const MAX_BUYER_TYPE_PERCENT = 100;

export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/** «Platea · Niño»: la etiqueta del boleto en PDF, correo, cartera y puerta. */
export function ticketTypeLabel(
  offerName: string | null | undefined,
  buyerTypeName: string | null | undefined
): string | null {
  const parts = [offerName?.trim(), buyerTypeName?.trim()].filter(Boolean);
  return parts.length ? parts.join(' · ') : null;
}

export function buyerTypeAppliesTo(type: Pick<BuyerTypeRule, 'offerIds'>, offerId: string) {
  return type.offerIds.length === 0 || type.offerIds.includes(offerId);
}

/** Precio unitario de un tipo a partir del general (mismo redondeo que la orden). */
export function buyerTypeUnitPrice(generalUnit: number, discountPercent: number): number {
  return roundMoney(generalUnit * (1 - discountPercent / 100));
}

/**
 * Precio final anunciado de un tipo, con cargo e IVA, redondeado pieza por pieza igual que
 * `splitLineByBuyerType`: lo que dice la ficha es lo que cobra la orden (sin precio dinámico).
 */
export function buyerTypeAllInPrice(
  base: number,
  rates: Parameters<typeof priceBreakdown>[1],
  discountPercent: number,
  scope: Parameters<typeof priceBreakdown>[2] = {}
): number {
  // Mismo desglose que la ficha (calculadora única) y el mismo descuento pieza por pieza que la orden.
  const b = priceBreakdown(roundMoney(base), rates, scope);
  return roundMoney(
    buyerTypeUnitPrice(b.base, discountPercent) +
      buyerTypeUnitPrice(b.fees, discountPercent) +
      buyerTypeUnitPrice(b.taxes, discountPercent)
  );
}

/**
 * Reparte los boletos apartados de cada zona entre los tipos pedidos y valida las reglas.
 * Lo que no se pide como tipo es general. Los errores son 400 con un mensaje para el comprador.
 */
export function allocateBuyerTypes(
  lines: { offerId: string; quantity: number }[],
  requests: BuyerTypeRequest[] | undefined,
  types: BuyerTypeRule[]
): Map<string, BuyerTypeSlot[]> {
  const byId = new Map(types.map((t) => [t.id, t]));
  const held = new Map<string, number>();
  for (const line of lines) held.set(line.offerId, (held.get(line.offerId) ?? 0) + line.quantity);

  // (zona, tipo) → cantidad pedida
  const asked = new Map<string, Map<string, number>>();
  const perType = new Map<string, number>();
  for (const req of requests ?? []) {
    if (!Number.isInteger(req.quantity) || req.quantity < 0) {
      throw new BadRequestException(
        'La cantidad de cada tipo de boleto tiene que ser un número entero.'
      );
    }
    if (req.quantity === 0) continue;
    const type = byId.get(req.buyerTypeId);
    if (!type || !type.isActive) {
      throw new BadRequestException(
        'Ese tipo de boleto ya no está disponible. Actualiza la página.'
      );
    }
    if (!held.has(req.offerId)) {
      throw new BadRequestException(
        `«${type.name}» se pidió para una zona que no está en tu compra.`
      );
    }
    if (!buyerTypeAppliesTo(type, req.offerId)) {
      throw new BadRequestException(`«${type.name}» no aplica en esa zona.`);
    }
    const zone = asked.get(req.offerId) ?? new Map<string, number>();
    zone.set(type.id, (zone.get(type.id) ?? 0) + req.quantity);
    asked.set(req.offerId, zone);
    perType.set(type.id, (perType.get(type.id) ?? 0) + req.quantity);
  }

  for (const [typeId, qty] of perType) {
    const type = byId.get(typeId)!;
    if (type.maxPerOrder != null && qty > type.maxPerOrder) {
      throw new BadRequestException(
        `«${type.name}»: máximo ${type.maxPerOrder} ${type.maxPerOrder === 1 ? 'boleto' : 'boletos'} por compra.`
      );
    }
  }

  const result = new Map<string, BuyerTypeSlot[]>();
  let generalTotal = 0;
  for (const [offerId, quantity] of held) {
    const zone = asked.get(offerId);
    const typedTotal = zone ? Array.from(zone.values()).reduce((a, b) => a + b, 0) : 0;
    if (typedTotal > quantity) {
      throw new BadRequestException(
        `Elegiste ${typedTotal} boletos con descuento pero apartaste ${quantity} en esa zona.`
      );
    }
    const general = quantity - typedTotal;
    generalTotal += general;
    const slots: BuyerTypeSlot[] = [];
    if (general > 0) slots.push({ buyerType: null, quantity: general });
    // El orden de los tipos es el del evento (sortOrder), no el del cuerpo.
    for (const type of types) {
      const q = zone?.get(type.id) ?? 0;
      if (q > 0) slots.push({ buyerType: type, quantity: q });
    }
    result.set(offerId, slots);
  }

  for (const typeId of perType.keys()) {
    const type = byId.get(typeId)!;
    if (type.requiresGeneral && generalTotal === 0) {
      throw new BadRequestException(
        `«${type.name}» necesita al menos un boleto general en la misma compra.`
      );
    }
  }
  return result;
}

/**
 * Divide el importe de una zona entre sus tipos. Cargo e IVA bajan en la misma proporción que el
 * subtotal porque son porcentaje de él. El general se queda con el resto exacto, así que la suma de
 * las partidas sin descuento reproduce la línea original al centavo.
 */
export function splitLineByBuyerType(line: MoneyLine, slots: BuyerTypeSlot[]): PricedSlot[] {
  const qty = line.quantity;
  if (qty <= 0 || slots.length === 0) return [];
  const unit = { s: line.subtotal / qty, f: line.fees / qty, t: line.taxes / qty };

  const typed: PricedSlot[] = [];
  let typedShare = { s: 0, f: 0, t: 0 };
  let generalQty = 0;
  for (const slot of slots) {
    if (!slot.buyerType) {
      generalQty += slot.quantity;
      continue;
    }
    const pct = Math.min(Math.max(slot.buyerType.discountPercent, 0), MAX_BUYER_TYPE_PERCENT);
    const us = buyerTypeUnitPrice(unit.s, pct);
    const uf = buyerTypeUnitPrice(unit.f, pct);
    const ut = buyerTypeUnitPrice(unit.t, pct);
    const subtotal = roundMoney(us * slot.quantity);
    const fees = roundMoney(uf * slot.quantity);
    const taxes = roundMoney(ut * slot.quantity);
    const undiscounted = {
      s: roundMoney(unit.s * slot.quantity),
      f: roundMoney(unit.f * slot.quantity),
      t: roundMoney(unit.t * slot.quantity),
    };
    typedShare = {
      s: typedShare.s + undiscounted.s,
      f: typedShare.f + undiscounted.f,
      t: typedShare.t + undiscounted.t,
    };
    typed.push({
      buyerType: slot.buyerType,
      quantity: slot.quantity,
      subtotal,
      fees,
      taxes,
      total: roundMoney(subtotal + fees + taxes),
      unitPrice: us,
      unitFees: uf,
      discount: roundMoney(Math.max(undiscounted.s - subtotal, 0)),
    });
  }

  const out: PricedSlot[] = [];
  if (generalQty > 0) {
    const subtotal = roundMoney(Math.max(line.subtotal - typedShare.s, 0));
    const fees = roundMoney(Math.max(line.fees - typedShare.f, 0));
    const taxes = roundMoney(Math.max(line.taxes - typedShare.t, 0));
    out.push({
      buyerType: null,
      quantity: generalQty,
      subtotal,
      fees,
      taxes,
      total: roundMoney(subtotal + fees + taxes),
      unitPrice: subtotal / generalQty,
      unitFees: fees / generalQty,
      discount: 0,
    });
  }
  return [...out, ...typed];
}

/** Valida lo que llega del admin para crear o editar un tipo. */
export function readBuyerTypeInput(
  body: Record<string, unknown>,
  eventOfferIds: string[],
  partial: boolean
): Partial<Omit<BuyerTypeRule, 'id'>> & { sortOrder?: number } {
  const out: Partial<Omit<BuyerTypeRule, 'id'>> & { sortOrder?: number } = {};
  const has = (k: string) => Object.prototype.hasOwnProperty.call(body, k) && body[k] !== undefined;

  if (has('name') || !partial) {
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (name.length < 2 || name.length > 40) {
      throw new BadRequestException(
        'El nombre del tipo va de 2 a 40 caracteres (p. ej. «Niño», «INAPAM»).'
      );
    }
    out.name = name;
  }
  if (has('discountPercent') || !partial) {
    const pct = Number(body.discountPercent);
    if (!Number.isInteger(pct) || pct < 1 || pct > MAX_BUYER_TYPE_PERCENT) {
      throw new BadRequestException('El descuento es un porcentaje entero de 1 a 100.');
    }
    out.discountPercent = pct;
  }
  if (has('offerIds')) {
    if (!Array.isArray(body.offerIds) || body.offerIds.some((x) => typeof x !== 'string')) {
      throw new BadRequestException('Las zonas del tipo deben ser una lista.');
    }
    const ids = Array.from(new Set(body.offerIds as string[]));
    const unknown = ids.filter((id) => !eventOfferIds.includes(id));
    if (unknown.length) throw new BadRequestException('Una de las zonas no es de este evento.');
    out.offerIds = ids;
  } else if (!partial) {
    out.offerIds = [];
  }
  if (has('maxPerOrder')) {
    if (body.maxPerOrder === null || body.maxPerOrder === '') out.maxPerOrder = null;
    else {
      const max = Number(body.maxPerOrder);
      if (!Number.isInteger(max) || max < 1 || max > 50) {
        throw new BadRequestException(
          'El máximo por compra va de 1 a 50, o vacío para no limitar.'
        );
      }
      out.maxPerOrder = max;
    }
  }
  if (has('requiresGeneral')) {
    if (typeof body.requiresGeneral !== 'boolean') {
      throw new BadRequestException('«Solo con un boleto general» es sí o no.');
    }
    out.requiresGeneral = body.requiresGeneral;
  }
  if (has('doorNote')) {
    if (body.doorNote === null || body.doorNote === '') out.doorNote = null;
    else if (typeof body.doorNote !== 'string' || body.doorNote.trim().length > 120) {
      throw new BadRequestException('La nota para la puerta cabe en 120 caracteres.');
    } else out.doorNote = body.doorNote.trim();
  }
  if (has('isActive')) {
    if (typeof body.isActive !== 'boolean') throw new BadRequestException('Activo es sí o no.');
    out.isActive = body.isActive;
  }
  if (has('sortOrder')) {
    const order = Number(body.sortOrder);
    if (!Number.isInteger(order) || order < 0 || order > 999) {
      throw new BadRequestException('El orden va de 0 a 999.');
    }
    out.sortOrder = order;
  }
  return out;
}
