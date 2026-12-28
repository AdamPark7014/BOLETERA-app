import SwiftUI

/// Un recinto que todavía no tiene mapa: en lugar de una tarjeta que dice «Este recinto no tiene mapa», se enseña lo que SÍ hay,
/// las zonas del evento, como un plano esquemático: el escenario (o la cancha) arriba y los niveles de la zona más cara, junto al
/// escenario, a la más barata, hasta el fondo. Cada nivel se toca para elegirlo (igual que en el mapa) y dice cuánto cuesta.
/// No dibuja asientos ni inventa ubicaciones: solo ordena y colorea lo que el API ya dijo.
@MainActor
struct ZonasSinMapaView: View {
    @Environment(\.piel) private var piel
    let modelo: EventoModelo
    let evento: EventoCatalogo

    /// Los niveles como se ven de arriba abajo: los que se pueden comprar, del más caro (junto al escenario) al más barato, y al
    /// final los agotados.
    var niveles: [CompradorNivel] { Self.ordenarParaElPlano(CompradorLogica.agruparZonas(evento.offers, juntandoLados: false)) }

    /// «ESCENARIO», o «CANCHA» en deportes.
    var rotuloDelFrente: String {
        (evento.category ?? "").uppercased() == "SPORTS" ? "CANCHA" : "ESCENARIO"
    }

    var body: some View {
        let lista: [CompradorNivel] = niveles
        VStack(spacing: Esp.s) {
            Text("Elige tu zona")
                .font(Tipo.cuerpoSemi)
                .foregroundStyle(piel.tinta)
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityAddTraits(.isHeader)
            Text(rotuloDelFrente)
                .font(Tipo.etiqueta)
                .tracking(3)
                .foregroundStyle(piel.tintaSuave)
                .frame(maxWidth: .infinity, minHeight: 40)
                .background(piel.fondo, in: RoundedRectangle(cornerRadius: Radio.campo, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: Radio.campo, style: .continuous).stroke(piel.borde, lineWidth: 1))
                .accessibilityHidden(true)
            ForEach(Array(lista.enumerated()), id: \.element.id) { pareja in
                fila(pareja.element, posicion: pareja.offset, de: lista.count)
            }
        }
        .padding(Esp.m)
        .frame(maxWidth: .infinity)
        .background(piel.superficie, in: RoundedRectangle(cornerRadius: Radio.tarjeta, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: Radio.tarjeta, style: .continuous).stroke(piel.borde, lineWidth: 1))
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("mapa.zonasSinMapa")
    }

    private func fila(_ nivel: CompradorNivel, posicion: Int, de total: Int) -> some View {
        let elegido: Bool = nivel.zonas.contains { (z: CompradorZona) -> Bool in z.oferta.id == modelo.ofertaId }
        let color: Color = nivel.agotado
            ? piel.bt.text3
            : BtMapa.rampa[Self.pasoDeLaRampa(posicion: posicion, de: total, pasos: BtMapa.rampa.count)]
        return Button { elegir(nivel) } label: {
            HStack(spacing: Esp.s + Esp.mini) {
                Circle().fill(color).frame(width: 12, height: 12).accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 2) {
                    Text(nivel.nombre)
                        .font(Tipo.cuerpoSemi)
                        .foregroundStyle(nivel.agotado ? piel.tintaSuave : piel.tinta)
                        .multilineTextAlignment(.leading)
                        .fixedSize(horizontal: false, vertical: true)
                    Text(PrecioFicha.resumenNivel(nivel))
                        .font(Tipo.secundario)
                        .foregroundStyle(nivel.agotado ? piel.peligro : piel.tintaSuave)
                        .multilineTextAlignment(.leading)
                        .fixedSize(horizontal: false, vertical: true)
                }
                Spacer(minLength: 0)
                if elegido {
                    IconoBT("checkmark.circle.fill", tam: 22)
                        .foregroundStyle(piel.acento)
                        .accessibilityHidden(true)
                }
            }
            .padding(.horizontal, Esp.m)
            .padding(.vertical, Esp.s + Esp.mini)
            .frame(maxWidth: .infinity, minHeight: Alto.fila, alignment: .leading)
            .background(elegido ? piel.acento.opacity(0.12) : piel.fondo, in: RoundedRectangle(cornerRadius: Radio.campo, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: Radio.campo, style: .continuous)
                    .stroke(elegido ? piel.acento : piel.borde, lineWidth: elegido ? 2 : 1)
            )
            .contentShape(RoundedRectangle(cornerRadius: Radio.campo, style: .continuous))
        }
        .buttonStyle(.plain)
        .disabled(nivel.agotado)
        // Como un plano: lo más cercano al escenario es más angosto y se ensancha hacia el fondo (hasta 4 escalones).
        .padding(.horizontal, Self.sangria(posicion: posicion, de: total))
        .accessibilityLabel(nivel.nombre + ". " + PrecioFicha.resumenNivel(nivel) + (elegido ? ". Elegida." : ""))
        .accessibilityAddTraits(elegido ? [.isButton, .isSelected] : .isButton)
    }

    private func elegir(_ nivel: CompradorNivel) {
        guard let oferta = Self.zonaParaElegir(nivel)?.oferta else { return }
        Haptica.toque(.light)
        modelo.elegirOferta(oferta.id)
    }

    // MARK: Reglas puras (se prueban sin pantalla)

    /// Se pueden comprar primero, del más caro al más barato; los agotados al final, también del más caro al más barato.
    nonisolated static func ordenarParaElPlano(_ niveles: [CompradorNivel]) -> [CompradorNivel] {
        let a: [CompradorNivel] = niveles.filter { (n: CompradorNivel) -> Bool in !n.agotado }
            .sorted { (x: CompradorNivel, y: CompradorNivel) -> Bool in x.desde != y.desde ? x.desde > y.desde : x.nombre < y.nombre }
        let b: [CompradorNivel] = niveles.filter { (n: CompradorNivel) -> Bool in n.agotado }
            .sorted { (x: CompradorNivel, y: CompradorNivel) -> Bool in x.desde != y.desde ? x.desde > y.desde : x.nombre < y.nombre }
        return a + b
    }

    /// Qué zona se elige al tocar un nivel: la más barata de las que quedan.
    nonisolated static func zonaParaElegir(_ nivel: CompradorNivel) -> CompradorZona? {
        nivel.zonas
            .filter { (z: CompradorZona) -> Bool in !z.oferta.agotada }
            .min { (x: CompradorZona, y: CompradorZona) -> Bool in x.oferta.allInPrice < y.oferta.allInPrice }
    }

    /// Qué paso de la rampa dorada del mapa (`BtMapa.rampa`) lleva el punto de un nivel: del más barato (paso 0, oscuro) al más caro
    /// (último paso, claro). La posición 0 es la de arriba, la más cara.
    nonisolated static func pasoDeLaRampa(posicion: Int, de total: Int, pasos: Int) -> Int {
        guard pasos > 1 else { return 0 }
        guard total > 1 else { return pasos - 1 }
        let t: Double = 1 - Double(min(max(posicion, 0), total - 1)) / Double(total - 1)
        return min(max(Int((t * Double(pasos - 1)).rounded()), 0), pasos - 1)
    }

    /// Cuánto se mete de cada lado el nivel de arriba (el más cercano al escenario): 0 para el último y hasta 4 escalones de 10 pt.
    nonisolated static func sangria(posicion: Int, de total: Int) -> CGFloat {
        guard total > 1 else { return 0 }
        let escalones = min(max(total - 1 - posicion, 0), 4)
        return CGFloat(escalones) * 10
    }
}
