import SwiftUI

// Rediseño de Vender (pantalla 09 de la maqueta, 20-12-2026): las zonas son renglones planos (barra de color, nombre, precio y
// lugares libres) con su propio «+» / «− N +», sin tarjetas; «Lugar exacto» y «Código o cortesía» son atajos en un renglón, y
// el comprador un renglón más. Una sola acción principal: «Cobrar» en la barra de abajo.

/// Reglas puras de la lista plana de zonas.
enum TaquillaPlano {

    /// Con hasta 6 zonas van como renglones con su contador; con más (un estadio con «Cielo 301»…«Cielo 372») se sigue buscando
    /// la sección por número (`TaquillaZonasView`).
    static func usaRenglones(_ ofertas: [TaquillaOferta]) -> Bool {
        return !ofertas.isEmpty && ofertas.count <= TaquillaZonas.sinAgrupar
    }

    /// «12 disponibles», «1 disponible», «Agotado»; `nil` si el servidor no dijo cuántos quedan.
    static func disponibles(libres: Int?, agotada: Bool) -> String? {
        if agotada { return "Agotado" }
        guard let libres else { return nil }
        return libres == 1 ? "1 disponible" : Formato.entero(libres) + " disponibles"
    }

    /// El renglón bajo el nombre de la zona: «$3,490.00 · 12 disponibles». `conCargos`: el precio es de lista y el servidor suma
    /// cargos e IVA al cotizar («$500.00 + cargos e IVA · 36 disponibles»); lo mismo que decía la tarjeta de antes.
    static func subtitulo(_ oferta: TaquillaOferta, conCargos: Bool = false) -> String {
        var precio: String = TaquillaTextos.precioDeZona(oferta.precio)
        if conCargos { precio += " " + TaquillaTextos.cargosDeZona }
        guard let lugares = disponibles(libres: oferta.libres, agotada: oferta.agotada) else { return precio }
        return precio + " · " + lugares
    }

    /// El lugar de la zona por precio: 0 la más cara. Zonas con el mismo precio comparten lugar.
    static func rango(de oferta: TaquillaOferta, entre ofertas: [TaquillaOferta]) -> Int {
        let mayores: Set<Double> = Set(ofertas.map { (o: TaquillaOferta) -> Double in o.precio }.filter { (p: Double) -> Bool in p > oferta.precio })
        return mayores.count
    }

    /// El título de la cantidad que se lee en voz alta: «2 boletos».
    static func cantidadHablada(_ cantidad: Int) -> String {
        return cantidad == 1 ? "1 boleto" : "\(cantidad) boletos"
    }
}

/// Las zonas como renglones planos. Tocar «+» en una zona la elige; la elegida lleva «− N +».
@MainActor
struct TaquillaZonasPlanas: View {
    @Environment(\.piel) private var piel
    let ofertas: [TaquillaOferta]
    let elegida: String?
    /// Por zona: ¿el servidor suma cargos al precio de lista? (`TaquillaVenderModelo.cargosPorOferta`).
    let cargosPorOferta: [String: Bool]
    let cantidad: Int
    let maximo: Int
    /// Con asientos elegidos en el plano la cantidad es la de asientos: no se cambia con «−» y «+».
    let conAsientos: Bool
    let elegir: (String) -> Void
    let cambiarCantidad: (Int) -> Void

    var body: some View {
        VStack(spacing: 0) {
            ForEach(ofertas) { (oferta: TaquillaOferta) in
                if oferta.id != ofertas.first?.id {
                    Rectangle().fill(piel.bt.hairline).frame(height: 1)
                }
                renglon(oferta)
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("taquilla.vender.zonas")
    }

    private func renglon(_ oferta: TaquillaOferta) -> some View {
        let activa: Bool = oferta.id == elegida
        return HStack(spacing: 12) {
            RoundedRectangle(cornerRadius: 3, style: .continuous)
                .fill(colorDeBarra(oferta))
                .frame(width: 6, height: 48)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                Text(oferta.nombre)
                    .font(Tipografia.texto(22, .bold))
                    .foregroundStyle(piel.tinta)
                    .multilineTextAlignment(.leading)
                    .fixedSize(horizontal: false, vertical: true)
                Text(TaquillaPlano.subtitulo(oferta, conCargos: cargosPorOferta[oferta.id] == true))
                    .font(Tipografia.texto(16))
                    .foregroundStyle(oferta.agotada ? piel.peligro : piel.tintaSuave)
                    .multilineTextAlignment(.leading)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            controles(oferta, activa: activa)
        }
        .padding(.vertical, 12)
        .frame(minHeight: 72)
        .contentShape(Rectangle())
        // Tocar el renglón también elige la zona (el «+» sigue siendo el botón para VoiceOver y para el pulgar).
        .onTapGesture {
            if !activa && !oferta.agotada { elegir(oferta.id) }
        }
        .opacity(oferta.agotada ? 0.5 : 1)
        .accessibilityElement(children: .contain)
    }

    @ViewBuilder
    private func controles(_ oferta: TaquillaOferta, activa: Bool) -> some View {
        if activa && !conAsientos {
            HStack(spacing: 8) {
                circulo("minus", etiqueta: "Quitar uno", principal: false, habilitado: cantidad > 1) {
                    cambiarCantidad(cantidad - 1)
                }
                Text("\(cantidad)")
                    .font(Tipografia.cifra(28))
                    .foregroundStyle(piel.tinta)
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
                    .frame(minWidth: 32)
                    .accessibilityLabel(TaquillaPlano.cantidadHablada(cantidad))
                    .accessibilityIdentifier("taquilla.vender.cantidad")
                circulo("plus", etiqueta: "Agregar uno", principal: true, habilitado: cantidad < maximo) {
                    cambiarCantidad(cantidad + 1)
                }
            }
            .sensoryFeedback(.selection, trigger: cantidad)
        } else if activa {
            Image(systemName: "checkmark.circle.fill")
                .font(.system(size: 28))
                .foregroundStyle(piel.acento)
                .frame(width: 56, height: 56)
                .accessibilityLabel("Zona elegida")
        } else {
            circulo("plus", etiqueta: etiquetaDeElegir(oferta), principal: false, habilitado: !oferta.agotada) {
                elegir(oferta.id)
            }
        }
    }

    /// «Elegir la zona Oro. Quedan 12»: lo que lee VoiceOver y lo que las pruebas de captura buscan («Quedan N»).
    private func etiquetaDeElegir(_ oferta: TaquillaOferta) -> String {
        var texto: String = "Elegir la zona " + oferta.nombre
        if oferta.agotada {
            texto += ". Agotado"
        } else if let libres = oferta.libres {
            texto += ". " + TaquillaTextos.quedan(libres)
        }
        return texto
    }

    /// Botón redondo de 56 pt: «+» principal (negro con letra dorada en Marfil), lo demás en superficie con filo.
    private func circulo(
        _ icono: String, etiqueta: String, principal: Bool, habilitado: Bool, accion: @escaping () -> Void
    ) -> some View {
        let c: BtColores = piel.bt
        return Button(action: accion) {
            Image(systemName: icono)
                .font(.system(size: 22, weight: .semibold))
                .foregroundStyle(principal ? c.onPrimary : c.text1)
                .frame(width: 56, height: 56)
                .background(principal ? AnyShapeStyle(c.primaryFill) : AnyShapeStyle(c.surface3), in: Circle())
                .overlay(Circle().stroke(principal ? Color.clear : c.hairline, lineWidth: 1))
                .opacity(habilitado ? 1 : 0.4)
        }
        .buttonStyle(EstiloPresionado())
        .disabled(!habilitado)
        .accessibilityLabel(etiqueta)
    }

    /// La barra de color de la zona: del dorado claro (la más cara) al dorado hondo, siempre de la paleta de la marca.
    private func colorDeBarra(_ oferta: TaquillaOferta) -> Color {
        let c: BtColores = piel.bt
        switch TaquillaPlano.rango(de: oferta, entre: ofertas) {
        case 0: return c.goldSoft
        case 1: return c.gold
        case 2: return c.goldDeep
        default: return c.goldDeep.opacity(0.55)
        }
    }
}

/// Un atajo en forma de píldora: ícono y palabra («Lugar exacto», «Código o cortesía»), 56 pt de alto.
@MainActor
struct TaquillaAtajo: View {
    @Environment(\.piel) private var piel
    let titulo: String
    let icono: String
    var habilitado = true
    /// Ya se aplicó lo que el atajo ofrece (un código o una cortesía): lleva palomita.
    var activo = false
    let accion: () -> Void

    var body: some View {
        let c: BtColores = piel.bt
        Button(action: accion) {
            HStack(spacing: 8) {
                IconoBT(activo ? "ph_check_circle" : icono, tam: 22)
                Text(titulo)
                    .font(Tipografia.texto(17, .semibold))
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
            }
            .foregroundStyle(c.text1)
            .padding(.horizontal, 12)
            .frame(maxWidth: .infinity, minHeight: 56)
            .background(c.surface3, in: Capsule())
            .overlay(Capsule().stroke(c.hairline, lineWidth: 1))
            .opacity(habilitado || activo ? 1 : 0.45)
            .contentShape(Capsule())
        }
        .buttonStyle(EstiloPresionado())
        .disabled(!habilitado && !activo)
        .accessibilityLabel(activo ? titulo + ", aplicado" : titulo)
    }
}

/// El renglón de «Datos del comprador»: plano (un filete arriba, sin caja) en la pantalla 09; con tarjeta en las demás disposiciones.
struct RenglonDelCompradorModificador: ViewModifier {
    let plana: Bool
    let piel: Piel

    @ViewBuilder
    func body(content: Content) -> some View {
        if plana {
            content
                .padding(.vertical, 8)
                .overlay(alignment: .top) {
                    Rectangle().fill(piel.bt.hairline).frame(height: 1)
                }
        } else {
            content.tarjeta(piel)
        }
    }
}
