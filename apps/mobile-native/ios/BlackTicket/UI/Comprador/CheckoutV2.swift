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

/// La confirmación de pago: el sello de éxito, «¡Listo!», el resumen de lo comprado (evento, cuándo, dónde, lugares, total y folio) y
/// lo que sigue (ver los boletos, agregar al calendario o seguir explorando; los botones los pone `CheckoutPagado`).
@MainActor
struct CheckoutPagadoV2: View {
    @Environment(\.piel) private var piel
    let titulo: String
    /// Lo comprado. `nil` (otras pantallas que reusan el sello): solo el sello y la frase.
    var resumen: ResumenDeConfirmacion? = nil

    var body: some View {
        VStack(spacing: Esp.m) {
            ZStack {
                Circle().fill(piel.bt.successWash).frame(width: 88, height: 88)
                Circle().stroke(piel.bt.success.opacity(0.5), lineWidth: 2).frame(width: 88, height: 88)
                IconoBT("ph_check", tam: 40, relleno: false)
                    .foregroundStyle(piel.bt.success)
            }
            .accessibilityHidden(true)
            .padding(.top, Esp.s)
            Text("¡Listo!")
                .btRol(BtLetra.display)
                .foregroundStyle(piel.bt.text1)
                .accessibilityIdentifier("checkout.pagado")
            Text(resumen == nil
                 ? "Pago confirmado. Tus boletos de «\(titulo)» ya están listos."
                 : "Pago confirmado. Tus boletos ya están en tu cuenta.")
                .btRol(BtLetra.body)
                .foregroundStyle(piel.bt.text2)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
            if let resumen { ResumenDeCompraTarjeta(resumen: resumen) }
        }
        .frame(maxWidth: .infinity)
    }
}

/// Lo que se compró, en una tarjeta: el evento arriba (con cuándo y dónde), los boletos y sus lugares en medio y el total y el folio
/// al pie. Cada dato sirve para algo: llegar (cuándo y dónde), reconocer la compra (boletos y lugares) y hablar con soporte (folio).
@MainActor
struct ResumenDeCompraTarjeta: View {
    @Environment(\.piel) private var piel
    let resumen: ResumenDeConfirmacion

    var body: some View {
        let colores = piel.bt
        VStack(alignment: .leading, spacing: Esp.m) {
            VStack(alignment: .leading, spacing: Esp.mini) {
                Text(resumen.evento)
                    .btRol(BtLetra.headline)
                    .foregroundStyle(colores.text1)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityAddTraits(.isHeader)
                Text(resumen.cuando)
                    .btRol(BtLetra.callout)
                    .foregroundStyle(colores.goldText)
                if let donde = resumen.donde {
                    Text(donde)
                        .btRol(BtLetra.callout)
                        .foregroundStyle(colores.text2)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            Rectangle().fill(colores.line).frame(height: 1)
            VStack(alignment: .leading, spacing: Esp.mini) {
                Text(resumen.boletos)
                    .btRol(BtLetra.bodyStrong)
                    .foregroundStyle(colores.text1)
                    .fixedSize(horizontal: false, vertical: true)
                if let lugares = resumen.lugares {
                    Text(lugares)
                        .btRol(BtLetra.callout)
                        .foregroundStyle(colores.text2)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            if resumen.total != nil || resumen.folio != nil {
                Rectangle().fill(colores.line).frame(height: 1)
                HStack(alignment: .firstTextBaseline) {
                    if let folio = resumen.folio {
                        VStack(alignment: .leading, spacing: 2) {
                            Text("Folio").btRol(BtLetra.caption).foregroundStyle(colores.text3)
                            Text(folio)
                                .btRol(BtLetra.callout)
                                .foregroundStyle(colores.text2)
                                .textSelection(.enabled)
                        }
                    }
                    Spacer(minLength: Esp.m)
                    if let total = resumen.total {
                        VStack(alignment: .trailing, spacing: 2) {
                            Text("Total pagado").btRol(BtLetra.caption).foregroundStyle(colores.text3)
                            Text(total).btRol(BtLetra.money).foregroundStyle(colores.text1)
                        }
                    }
                }
            }
        }
        .padding(Esp.m)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(colores.surface2, in: RoundedRectangle(cornerRadius: Radio.tarjeta, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: Radio.tarjeta, style: .continuous).strokeBorder(colores.line, lineWidth: 1))
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("checkout.resumen")
    }
}

/// «Agregar al calendario»: arma el `.ics` de la compra y lo ofrece con la hoja de compartir del sistema (que trae «Calendario»);
/// así no hay que pedir permiso del calendario. Si el evento no tiene fecha, el botón no aparece.
@MainActor
struct BotonAgregarAlCalendario: View {
    @Environment(\.piel) private var piel
    let apartado: CompraApartado
    let resumen: ResumenDeConfirmacion
    let folio: String?
    /// La compra terminada v4: el botón tonal del sistema nuevo.
    var v4 = false
    @State private var archivo: URL?

    var body: some View {
        Group {
            if let archivo, v4 {
                let c: V4Colores = piel.v4
                ShareLink(item: archivo) {
                    HStack(spacing: V4Espacio.s2) {
                        V4Glifo("calendar-plus", .relleno, tam: 20)
                        Text("Agregar al calendario").font(V4Rol.fuerte.font)
                    }
                    .foregroundStyle(c.tx)
                    .frame(maxWidth: .infinity, minHeight: 56)
                    .background(Capsule(style: .continuous).fill(c.bg2))
                    .contentShape(Capsule(style: .continuous))
                }
                .buttonStyle(V4EstiloPulsado(hundimiento: 0.98))
                .accessibilityLabel("Agregar el evento al calendario")
                .accessibilityIdentifier("checkout.calendario")
            } else if let archivo {
                ShareLink(item: archivo) {
                    HStack(spacing: Esp.s) {
                        IconoBT("ph_calendar_plus", tam: BtTamano.iconoFila)
                        Text("Agregar al calendario").btRol(BtLetra.bodyStrong)
                    }
                    .foregroundStyle(piel.bt.goldText)
                    .frame(maxWidth: .infinity, minHeight: Alto.boton)
                    .background(piel.bt.goldWash, in: RoundedRectangle(cornerRadius: Radio.boton, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: Radio.boton, style: .continuous).strokeBorder(piel.bt.goldDeep, lineWidth: 1))
                    .contentShape(RoundedRectangle(cornerRadius: Radio.boton, style: .continuous))
                }
                .accessibilityLabel("Agregar el evento al calendario")
                .accessibilityIdentifier("checkout.calendario")
            }
        }
        .task { archivo = Self.crearArchivo(apartado: apartado, resumen: resumen, folio: folio) }
    }

    /// Escribe el `.ics` en la carpeta temporal. `nil` si el evento no tiene fecha o no se pudo escribir.
    static func crearArchivo(apartado: CompraApartado, resumen: ResumenDeConfirmacion, folio: String?) -> URL? {
        guard let inicio = Formato.fecha(apartado.evento.startsAt) else { return nil }
        let notas = [resumen.boletos, resumen.lugares, folio.map { "Folio \($0)" }]
            .compactMap { (t: String?) -> String? in t }
            .joined(separator: " · ")
        let texto = ArchivoCalendario.contenido(
            titulo: apartado.evento.title, inicio: inicio, lugar: resumen.donde, notas: notas,
            identificador: folio ?? apartado.evento.id, zona: Formato.zonaDelEvento(apartado.evento.timezone)
        )
        let url = FileManager.default.temporaryDirectory.appendingPathComponent(ArchivoCalendario.nombreDeArchivo(apartado.evento.title))
        do {
            try texto.write(to: url, atomically: true, encoding: .utf8)
            return url
        } catch {
            return nil
        }
    }
}
