import SwiftUI
import UIKit

// Ronda 8 · piezas de pantalla nuevas de la taquilla. La regla de cada una vive en `Data/TaquillaRonda8.swift`.

// MARK: Identificadores de accesibilidad nuevos (ronda 8)

/// Identificadores estables que se suman a los de la ronda 4 (`TaquillaIds`) y a los sueltos de cada pantalla. Los
/// existentes no cambian de nombre.
enum TaquillaIdsR8 {
    // Vender
    static let venderMetodoEfectivo = "taquilla.vender.metodo.efectivo"
    static let venderMetodoTarjeta = "taquilla.vender.metodo.tarjeta"
    static let venderMetodoMixto = "taquilla.vender.metodo.mixto"
    static let venderTotal = "taquilla.vender.total"
    static let venderUltimas = "taquilla.vender.ultimas-ventas"
    // Hoja de cobro
    static let cobroTotal = "taquilla.cobro.total"
    static let cobroVolver = "taquilla.cobro.volver"
    static let cobroSello = "taquilla.cobro.sello-total"
    static let cobroApartado = "taquilla.cobro.apartado"
    static let cobroIncidente = "taquilla.cobro.incidente"
    static let cobroAviso = "taquilla.cobro.aviso"
    static let cobroAbrirTurno = "taquilla.cobro.abrir-turno"
    static let cobroFichaExacto = "taquilla.cobro.efectivo.exacto"
    static let cobroFichaOtroMonto = "taquilla.cobro.efectivo.otro-monto"
    static let cobroRecibido = "taquilla.cobro.efectivo.recibido"
    static let cobroCambio = "taquilla.cobro.efectivo.cambio"
    static let cobroMixtoEfectivo = "taquilla.cobro.mixto.efectivo"
    static let cobroMixtoTarjeta = "taquilla.cobro.mixto.tarjeta"
    static let cobroReferencia = "taquilla.cobro.tarjeta.referencia"
    static let cobroMontoTerminal = "taquilla.cobro.tarjeta.monto-terminal"
    static let cobroTeclado = "taquilla.cobro.teclado"
    /// La ficha de un billete («$500»): `taquilla.cobro.efectivo.billete.500`.
    static func cobroFichaBillete(_ valor: Int) -> String { return "taquilla.cobro.efectivo.billete.\(valor)" }
    // Cobrado
    static let exitoCambio = "taquilla.exito.cambio"
    static let exitoAvisoTotal = "taquilla.exito.aviso-total"
    static let exitoTotal = "taquilla.exito.total"
    // Corte
    static let corteIncidentes = "taquilla.corte.incidentes"
    static func corteResolver(_ id: String) -> String { return "taquilla.corte.incidente.resolver." + id }
    static let corteUltimas = "taquilla.corte.ultimas-ventas"
}

// MARK: Letra de quiosco (TQ5-11)

private struct TaquillaLetraQuiosco: ViewModifier {
    @Environment(\.horizontalSizeClass) private var claseHorizontal

    func body(content: Content) -> some View {
        // «Tableta» = un iPad con ancho regular. Un iPhone Max acostado también es «regular» de ancho: no cuenta.
        let tableta: Bool = UIDevice.current.userInterfaceIdiom == .pad && claseHorizontal == .regular
        content.dynamicTypeSize(TaquillaQuiosco.letraMinimaDinamica(tableta: tableta)...DynamicTypeSize.accessibility5)
    }
}

extension View {
    /// La letra de la taquilla nunca baja de `TaquillaQuiosco.letraMinimaDinamica`: en el iPad se lee de pie, al otro lado
    /// del mostrador; quien tenga más grande el tamaño del sistema conserva el suyo.
    func letraDeQuiosco() -> some View {
        modifier(TaquillaLetraQuiosco())
    }
}

// MARK: Teclado: el último campo no se queda tapado (TQ6-04 / TQ6-12)

/// La marca del final de un formulario: al abrirse el teclado, el formulario se desplaza hasta ella y el campo enfocado
/// (siempre de los últimos) queda a la vista, sobre la barra y sobre el teclado.
enum TaquillaEnfoque {
    static let fin = "taquilla.enfoque.fin"
}

extension View {
    /// Dentro de un `ScrollViewReader`: al abrirse el teclado lleva a la vista la marca `TaquillaEnfoque.fin`.
    func desplazaAlAbrirElTeclado(_ proxy: ScrollViewProxy) -> some View {
        onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardDidShowNotification)) { (_: Notification) in
            let animacion: Animation? = UIAccessibility.isReduceMotionEnabled ? nil : Animation.easeOut(duration: 0.2)
            withAnimation(animacion) {
                proxy.scrollTo(TaquillaEnfoque.fin, anchor: UnitPoint.bottom)
            }
        }
    }
}

/// La marca invisible del final de un formulario.
struct TaquillaMarcaDeFin: View {
    var body: some View {
        Color.clear
            .frame(height: 1)
            .id(TaquillaEnfoque.fin)
            .accessibilityHidden(true)
    }
}

// MARK: Sello del total (TQ6-07)

/// «✓ Total confirmado por el servidor: $500.00», en un renglón sin cromo (no un banner de tres renglones).
@MainActor
struct TaquillaSelloTotalVista: View {
    @Environment(\.piel) private var piel
    let texto: String

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            // Es una constancia, no la noticia: el ícono va en verde y la frase en tinta suave y de un tamaño menor, para que el
            // total, lo recibido y el cambio pesen más que ella.
            Image(systemName: "checkmark.seal.fill")
                .font(.system(size: 15))
                .foregroundStyle(piel.exito)
                .accessibilityHidden(true)
            Text(texto)
                .font(Tipografia.texto(15))
                .foregroundStyle(piel.tintaSuave)
                .fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 0)
        }
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier(TaquillaIdsR8.cobroSello)
    }
}

// MARK: Asientos apartados (TQ6-02)

@MainActor
struct TaquillaApartadoLinea: View {
    @Environment(\.piel) private var piel
    let estado: TaquillaEstadoApartado

    var body: some View {
        switch estado {
        case .ninguno:
            EmptyView()
        case .apartando:
            fila(icono: "hourglass", texto: TaquillaApartados.apartando, color: piel.tintaSuave)
        case .listo(let apartado):
            TimelineView(.periodic(from: Date(), by: 15)) { contexto in
                fila(
                    icono: "lock.fill",
                    texto: TaquillaApartados.etiqueta(segundos: apartado.segundosRestantes(ahora: contexto.date)),
                    color: piel.exito
                )
            }
        case .ocupado(let mensaje):
            BannerAviso(texto: mensaje, tipo: .error, tamano: 17)
                .accessibilityIdentifier(TaquillaIdsR8.cobroApartado)
        case .sinApartar(let mensaje):
            BannerAviso(texto: mensaje, tipo: .aviso, tamano: 17)
                .accessibilityIdentifier(TaquillaIdsR8.cobroApartado)
        }
    }

    private func fila(icono: String, texto: String, color: Color) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            Image(systemName: icono)
                .font(.system(size: 15))
                .foregroundStyle(color)
                .accessibilityHidden(true)
            Text(texto)
                .font(Tipografia.texto(15))
                .foregroundStyle(piel.tintaSuave)
                .fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 0)
        }
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier(TaquillaIdsR8.cobroApartado)
    }
}

// MARK: Cobro sin venta (TQ6-01)

/// El aviso grande de la hoja de cobro: «COBRO SIN VENTA: devuelve $500.00 en la terminal».
@MainActor
struct TaquillaIncidenteAviso: View {
    @Environment(\.piel) private var piel
    let incidente: TaquillaIncidenteCobro

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .top, spacing: 10) {
                Image(systemName: "exclamationmark.octagon.fill")
                    .font(Tipografia.texto(22, .bold))
                    .foregroundStyle(piel.peligro)
                    .accessibilityHidden(true)
                // La letra va en la tinta de la piel (≥ 7:1); el rojo queda en el ícono y el borde.
                Text(TaquillaCobroPerdido.titulo(incidente))
                    .font(Tipografia.texto(19, .bold))
                    .foregroundStyle(piel.tinta)
                    .fixedSize(horizontal: false, vertical: true)
            }
            Text(TaquillaCobroPerdido.detalle(incidente))
                .font(Tipografia.texto(17))
                .foregroundStyle(piel.tinta)
                .fixedSize(horizontal: false, vertical: true)
        }
        .padding(14)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(piel.peligro.opacity(0.14), in: RoundedRectangle(cornerRadius: 14, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 14, style: .continuous).stroke(piel.peligro, lineWidth: 2)
        )
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier(TaquillaIdsR8.cobroIncidente)
    }
}

/// La tarjeta del Corte con los cobros que pasaron en la terminal y no tienen venta, hasta que se resuelvan.
@MainActor
struct TaquillaIncidentesCorte: View {
    @Environment(\.piel) private var piel
    let incidentes: [TaquillaIncidenteCobro]
    let resolver: (String) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .top, spacing: 10) {
                Image(systemName: "exclamationmark.octagon.fill")
                    .font(Tipografia.texto(22, .bold))
                    .foregroundStyle(piel.peligro)
                    .accessibilityHidden(true)
                Text(TaquillaCobroPerdido.tituloDelCorte(cantidad: incidentes.count))
                    .font(Tipografia.texto(19, .bold))
                    .foregroundStyle(piel.tinta)
                    .fixedSize(horizontal: false, vertical: true)
            }
            Text(TaquillaCobroPerdido.ayudaDelCorte)
                .font(Tipografia.texto(17))
                .foregroundStyle(piel.tintaSuave)
                .fixedSize(horizontal: false, vertical: true)
            ForEach(incidentes) { (incidente: TaquillaIncidenteCobro) in
                VStack(alignment: .leading, spacing: 8) {
                    Text(TaquillaCobroPerdido.linea(incidente))
                        .font(Tipografia.texto(17, .semibold))
                        .foregroundStyle(piel.tinta)
                        .fixedSize(horizontal: false, vertical: true)
                    Button {
                        resolver(incidente.id)
                    } label: {
                        Text(TaquillaCobroPerdido.resolver)
                            .font(Tipografia.texto(17, .bold))
                            .foregroundStyle(piel.tinta)
                            .frame(maxWidth: .infinity, minHeight: TaquillaQuiosco.toqueMinimo)
                            .background(piel.superficie, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                            .overlay(
                                RoundedRectangle(cornerRadius: 12, style: .continuous).stroke(piel.peligro, lineWidth: 1.5)
                            )
                    }
                    .buttonStyle(EstiloPresionado())
                    .accessibilityIdentifier(TaquillaIdsR8.corteResolver(incidente.id))
                }
                .padding(.top, 4)
            }
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(piel.peligro.opacity(0.14), in: RoundedRectangle(cornerRadius: 16, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 16, style: .continuous).stroke(piel.peligro, lineWidth: 2)
        )
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier(TaquillaIdsR8.corteIncidentes)
    }
}

// MARK: Últimas ventas del turno en el panel del iPad (TQ3-12)

/// Las ventas más recientes del turno (las que manda el servidor, sin inventar nada) bajo la tarjeta de la venta del iPad:
/// llenan el panel alto con lo que el cajero consulta entre venta y venta.
@MainActor
struct TaquillaUltimasVentas: View {
    @Environment(\.piel) private var piel
    let ventas: [TaquillaVentaReciente]

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Últimas ventas del turno")
                .font(Tipografia.texto(17, .semibold))
                .foregroundStyle(piel.tintaSuave)
            ForEach(ventas) { (venta: TaquillaVentaReciente) in
                fila(venta)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier(TaquillaIdsR8.venderUltimas)
    }

    private func fila(_ venta: TaquillaVentaReciente) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                Text(venta.funcion.isEmpty ? "Venta" : venta.funcion)
                    .font(Tipografia.texto(19, .semibold))
                    .foregroundStyle(piel.tinta)
                    .lineLimit(2)
                TaquillaLineaDePartes(texto: detalle(de: venta))
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            Text(Formato.moneda(venta.total))
                .font(Tipografia.cifra(24, .semibold))
                .foregroundStyle(piel.tinta)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
        }
        .tarjeta(piel, relleno: 14)
        .accessibilityElement(children: .combine)
    }

    private func detalle(de venta: TaquillaVentaReciente) -> String {
        var partes: [String] = []
        let hora: String = Formato.hora(iso: venta.creada)
        if !hora.isEmpty { partes.append(hora) }
        if venta.boletos > 0 { partes.append(venta.boletos == 1 ? "1 boleto" : "\(venta.boletos) boletos") }
        if let metodo = venta.etiquetaMetodo { partes.append(metodo) }
        return TaquillaTextos.unir(partes)
    }
}

// MARK: Degradado de entrada bajo la barra de estado (TQ5-10)

private struct TaquillaDegradadoDeEntrada: ViewModifier {
    @Environment(\.piel) private var piel

    func body(content: Content) -> some View {
        content.overlay(alignment: .top) {
            let arriba: CGFloat = MainActor.assumeIsolated { AreaSegura.arriba }
            VStack(spacing: 0) {
                // Debajo del fondo sólido y del degradado de 10 pt que ya pone `scrimBarraEstado`.
                Color.clear.frame(height: arriba > 0 ? arriba + 10 : 0)
                LinearGradient(
                    colors: [piel.fondo.opacity(0.85), piel.fondo.opacity(0)],
                    startPoint: .top,
                    endPoint: .bottom
                )
                .frame(height: 14)
            }
            .allowsHitTesting(false)
            .accessibilityHidden(true)
            .ignoresSafeArea(edges: .top)
        }
    }
}

extension View {
    /// Lo que se desplaza no choca de golpe con el reloj: un degradado corto sigue al fondo sólido de la barra de estado.
    func degradadoDeEntrada() -> some View {
        modifier(TaquillaDegradadoDeEntrada())
    }
}
