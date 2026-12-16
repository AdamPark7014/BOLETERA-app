# Encargo: motor de conceptos de cobro (Black Ticket)

Fuente: `docs/CONCEPTOS-DE-COBRO.md` (investigación y comparativa, 16-12-2026). Leer primero ese documento, `BITACORA.md` y `.ai/RELEVO.md`.

## Objetivo

Reemplazar las dos tasas sueltas (`serviceFeeRate`, `taxRate` en `Organization.settings`) por un **motor de reglas de cobro parametrizable con herencia**, sin romper lo que ya funciona (precio final mostrado desde catálogo hasta pago).

## Alcance (en este orden)

1. **Modelo `ChargeRule`** (Prisma + migración aditiva): `concept` (enum: SERVICE_FEE, ORDER_FEE, PAYMENT_METHOD_FEE, FACILITY_FEE, DELIVERY_FEE, ADDON_FEE, RESALE_SELLER_FEE, RESALE_BUYER_FEE, PROMOTER_COMMISSION, COURTESY_FEE, CHARGEBACK_FEE, MUNICIPAL_TAX_INFO), `scope` (PLATFORM, ORGANIZATION, EVENT, OFFER), ids opcionales (`organizationId`, `eventId`, `offerId`), `channel` opcional (WEB, APP, TAQUILLA…; null = todos), `paymentMethod` opcional, `percent` (Decimal, 0–1), `fixedAmount` (Decimal), `minAmount`, `maxAmount`, `tiers` (Json opcional: escalones por rango de precio), `perUnit` (TICKET | ORDER), `payer` (BUYER | PROMOTER | VENUE), `absorbedByPromoter` (bool), `beneficiary` (PLATFORM | VENUE | PROMOTER) y `rebatePercent` opcional, `vatRate` (Decimal), `refundable` (bool), `optional` (bool, nunca premarcado), `activeFrom`, `activeTo`, `version`, `createdBy`, timestamps. Índices por scope.
2. **Bandera fiscal del evento**: `Event.ticketVatTreatment` (EXEMPT | TAXED, default EXEMPT) y `Event.municipalTaxRate` (Decimal opcional, informativo; Puebla 8% general, 4% teatro/circo).
3. **Resolución por herencia** (función pura, con pruebas): canal > oferta/zona > evento > organización > plataforma. La regla más específica vigente gana por concepto. Si no hay ninguna regla en BD, se usan los defaults de plataforma de abajo (sembrados en seed y también como constante).
4. **Calculadora única** `computeCharges(input)` en `apps/api/src/common/` (función pura, sin BD), usada por catálogo («desde»), ficha del evento, checkout, taquilla y reventa. Orden: precio zona → dinámico → descuento (solo sobre boleto) = base. Base $0 o cortesía ⇒ todos los cargos al comprador $0. Cargo por servicio = clamp(% × base + fijo, mín, máx) o escalón. IVA por concepto: boleto solo si el evento es TAXED; cargos al `vatRate` de la regla (16% por defecto). Cargos por orden se suman una vez. Recargo de método de pago solo si aplica y se muestra antes de pagar. Redondeo por línea a centavos (half-up); total = suma de líneas redondeadas. Si `absorbedByPromoter`, el comprador no ve el cargo y se registra como descuento en la liquidación del promotor. Devuelve **líneas** (concepto, monto, IVA, pagador, beneficiario, reembolsable).
5. **Cotización congelada**: guardar el desglose por líneas en la orden (`Order.chargeLines` Json o tabla `OrderChargeLine`) al crear el checkout; el cobro usa exactamente esa cotización. Mantener `subtotal/fees/taxAmount/totalAmount` llenos para compatibilidad.
6. **Reventa**: precio topado al pagado original (rechazo 400 si lo supera); comisión al vendedor con tope (regla RESALE_SELLER_FEE); comprador paga cargo normal.
7. **Reembolsos por causa**: `refundPolicyFor(cause, lines)` que dice qué líneas se devuelven (cancelación del proveedor: boleto + cargos + 20% bonificación; fuerza mayor: boleto + cargos; voluntario: solo lo que permita el evento, sin cargos). Pruebas.
8. **Liquidación línea por línea**: `PromoterPayoutLine` (concepto, monto, IVA, referencia de orden opcional) + `reserveAmount`, `reserveReleaseAt` en `PromoterPayout`. Servicio que arma el estado de cuenta del evento: venta bruta por zona/canal, cortesías, descuentos, cargos por concepto (parte plataforma / rebate / recinto), comisión con IVA, costos absorbidos, reembolsos, contracargos, ISEP informativo, anticipos, reserva (5% 90 días por defecto), neto. Endpoint GET para admin y promotor.
9. **API admin**: CRUD de reglas (`/pricing/charge-rules`) solo ADMIN y SUPER_ADMIN escriben (regla existente de Adam); PROMOTER/VENUE_MANAGER leen. Auditoría en cada cambio. Endpoint `POST /pricing/charge-rules/preview` que simula un boleto con su desglose. Mantener `PATCH /pricing/rates` funcionando (mapea a reglas de organización).
10. **Pantalla admin** «Conceptos de cobro» (en Precios o Configuración), limpia, sin leyendas explicativas largas, estilo Black Ticket (#A68A6B): tabla de reglas por nivel con herencia visible («hereda de plataforma»), editor por regla, y **simulador** a la derecha (precio, canal, método de pago → desglose y total). En la ficha del evento, pestaña o bloque «Cobros» con override por evento/zona y la bandera fiscal.
11. **Estado de cuenta del promotor** en el portal del promotor y admin, con exportar CSV.

## Defaults de plataforma (sembrar)

- SERVICE_FEE: 10% por boleto, mín $15, máx $250, IVA 16%, comprador, reembolsable en cancelación.
- ORDER_FEE: $0.
- PAYMENT_METHOD_FEE: $0 contado; MSI configurable por evento (absorbe promotor por defecto).
- FACILITY_FEE: $0. DELIVERY_FEE: digital $0.
- Canal TAQUILLA: SERVICE_FEE 0 al comprador; COURTESY/servicio de taquilla al promotor configurable (dejar 0 por ahora).
- RESALE_SELLER_FEE: 5% tope $100. Tope de precio = precio original.
- PROMOTER_COMMISSION: 0% cuando el comprador paga el cargo.
- CHARGEBACK_FEE: $150 al promotor.
- Cortesías: $0 todo.
- Boleto: EXEMPT por defecto (pendiente de confirmar con la contadora; parametrizable por evento).

## Criterio de terminado

- Pruebas unitarias de la calculadora (gratis, cortesía, mín/máx, escalones, absorbido, IVA exento/gravado, redondeo, taquilla, MSI), herencia, reventa topada, reembolsos y liquidación.
- `pnpm lint`, `format:check`, `check-types`, `test` en verde.
- Catálogo, ficha, checkout y taquilla muestran el mismo total que se cobra (prueba e2e o de integración).
- Migraciones solo aditivas. Nada a producción. Commits en `main` con bitácora actualizada.
