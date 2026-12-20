import SwiftUI

// Pago y confirmación, sistema v2 (solo el comprador): primero lo que importa (cuánto se paga y cuánto tiempo queda), luego
// lo que se compra y lo que se llena. La confirmación es un sello de éxito y «¡Listo!».

/// El monto a pagar en grande y, debajo, la cuenta atrás del apartado. Es lo primero de la pantalla de pago.
@MainActor
struct CheckoutHeroeV2: View {
    @Environment(\.piel) private var piel
    @Environment(SessionStore.self) private var sesion
    let modelo: CheckoutModelo

    var body: some View {
        VStack(alignment: .leading, spacing: Esp.s) {
            Text("Total a pagar")
                .btRol(BtLetra.overline)
                .foregroundStyle(piel.bt.text2)
            monto
            Text("Incluye cargos e IVA")
                .btRol(BtLetra.caption)
                .foregroundStyle(piel.bt.text3)
            descuento
            reloj
            if let error = modelo.errorCotizacion {
                BannerAviso(texto: error, tipo: .error)
                BotonSecundario(titulo: "Volver a calcular", icono: "arrow.clockwise") {
                    Task { await modelo.cotizar(api: sesion.comprador) }
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .contain)
    }

    @ViewBuilder
    private var monto: some View {
        if let total = modelo.total {
            Text(Formato.precio(total))
                .btRol(BtLetra.moneyXL)
                .foregroundStyle(piel.bt.text1)
                .lineLimit(1)
                .minimumScaleFactor(0.6)
        } else if modelo.errorCotizacion == nil && modelo.avisoTipos == nil {
            HStack(spacing: Esp.s) {
                ProgressView().tint(piel.bt.gold)
                Text("Calculando el total…").btRol(BtLetra.callout).foregroundStyle(piel.bt.text2)
            }
        } else {
            Text("—").btRol(BtLetra.moneyXL).foregroundStyle(piel.bt.text3)
        }
    }

    @ViewBuilder
    private var descuento: some View {
        if modelo.hayTotal, let cotizacion = modelo.cotizacion, cotizacion.discount > 0 {
            Text("Descuento aplicado: " + Formato.precio(cotizacion.discount))
                .btRol(BtLetra.callout)
                .foregroundStyle(piel.bt.success)
        }
    }

    /// La cuenta atrás como una pastilla: dorada con tiempo y roja cuando queda poco; «Venció» si se acabó.
    @ViewBuilder
    private var reloj: some View {
        if modelo.orden == nil {
            if modelo.vencido {
                pastilla(icono: "ph_lock", texto: "Venció", color: piel.bt.danger, fondo: piel.bt.dangerWash)
            } else if let segundos = modelo.segundos {
                let poco: Bool = CompraReloj.estaPorVencer(segundos)
                pastilla(
                    icono: "ph_timer",
                    texto: "Tu apartado vence en \(CompraReloj.texto(segundos))",
                    color: poco ? piel.bt.danger : piel.bt.goldText,
                    fondo: poco ? piel.bt.dangerWash : piel.bt.goldWash
                )
            }
        }
    }

    private func pastilla(icono: String, texto: String, color: Color, fondo: Color) -> some View {
        HStack(spacing: Esp.s) {
            IconoBT(icono, tam: 18, relleno: false)
            Text(texto)
                .btRol(BtLetra.callout)
                .fixedSize(horizontal: false, vertical: true)
        }
        .foregroundStyle(color)
        .padding(.horizontal, Esp.m)
        .padding(.vertical, Esp.s)
        .background(fondo, in: Capsule())
        .accessibilityElement(children: .combine)
    }
}

/// La confirmación de pago: el sello de éxito, «¡Listo!» y lo que viene (ver los boletos o seguir explorando).
@MainActor
struct CheckoutPagadoV2: View {
    @Environment(\.piel) private var piel
    let titulo: String

    var body: some View {
        VStack(spacing: Esp.m) {
            ZStack {
                Circle().fill(piel.bt.successWash).frame(width: 104, height: 104)
                Circle().stroke(piel.bt.success.opacity(0.5), lineWidth: 2).frame(width: 104, height: 104)
                IconoBT("ph_check", tam: 48, relleno: false)
                    .foregroundStyle(piel.bt.success)
            }
            .accessibilityHidden(true)
            .padding(.top, Esp.m)
            Text("¡Listo!")
                .btRol(BtLetra.display)
                .foregroundStyle(piel.bt.text1)
                .accessibilityIdentifier("checkout.pagado")
            Text("Pago confirmado. Tus boletos de «\(titulo)» ya están listos.")
                .btRol(BtLetra.body)
                .foregroundStyle(piel.bt.text2)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity)
    }
}
