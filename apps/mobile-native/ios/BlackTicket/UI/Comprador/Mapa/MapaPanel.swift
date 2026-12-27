import Observation
import SwiftUI
import UIKit

// Lo que se ve DEBAJO del plano del mapa: el aviso de qué hacer, la leyenda y la tarjeta de la zona (ronda 7, informe de la
// ronda 6). Antes la tarjeta vivía dentro de la sección del mapa, en el mismo scroll que la leyenda y la barra de compra; con
// letra grande el plano quedaba en una tira y, con el teléfono acostado, el scroll lo sacaba de la pantalla. Ahora la tarjeta
// depende de un estado compartido (`EstadoDelMapa`) y la ficha la pone donde convenga: debajo del plano (teléfono vertical),
// fija arriba de la lista (iPad) o al principio de lo que se desplaza (teléfono acostado y letra grande).

/// Lo que comparten el plano del mapa y la ficha: la zona o el asiento tocado y si el mapa ya está acercado a los asientos.
@Observable
final class EstadoDelMapa {
    /// La zona (o el asiento) de la tarjeta; `nil`: ninguna tarjeta.
    var pastilla: EstadoPastilla?
    /// Los asientos ya se dibujan y se pueden tocar.
    var acercado: Bool = false
    /// La pantalla trae, aparte del mapa, una lista con su propio «Elegir asientos» (la ficha del comprador). En la taquilla no la hay:
    /// el botón solo existe en la tarjeta de la zona y el aviso no lo nombra si la tarjeta está cerrada.
    @ObservationIgnored var botonEnLaLista: Bool = true

    init() {}
}

// MARK: La tarjeta de la zona

/// La zona o el asiento tocado, en una tarjeta OPACA fuera del plano: nombre, precio y cuántos quedan, y, si la zona tiene
/// asientos numerados, el botón «Elegir asientos» (relleno, 48 pt). El precio es parte fija (MAPA-R6-06): si falta espacio
/// baja a otro renglón, nunca se omite. Los márgenes de la tarjeta son parejos (MAPA-R6-10).
@MainActor
struct TarjetaDeZonaMapa: View {
    @Environment(\.piel) private var piel

    let zona: ZonaMapa
    let zonaIdx: Int
    let estado: EstadoPastilla
    let ui: MapaUi
    let elegidos: [AsientoElegido]
    let colorTramo: Color
    let alCerrar: () -> Void
    let alVerAsientos: () -> Void
    /// «Avisarme si se libera» (zona agotada con lista de espera); `nil` si la ficha no lo ofrece.
    let alAvisarme: (() -> Void)?

    private var contenido: ContenidoDeTarjeta {
        var indice: Int? = nil
        var elegido: Bool = false
        var estadoAsiento: EstadoAsiento? = nil
        if estado.asiento >= 0, let a = zona.seccion.asientos, estado.asiento < a.cantidad {
            indice = estado.asiento
            let id: String = a.ids[estado.asiento]
            elegido = elegidos.contains { (e: AsientoElegido) -> Bool in e.id == id }
            estadoAsiento = ui.faseAsientos == .lista
                ? ui.estados?.estado(seccion: zonaIdx, indice: estado.asiento)
                : nil
        }
        return TarjetaDeZona.contenido(
            zona: zona, indiceAsiento: indice, estadoAsiento: estadoAsiento, elegido: elegido, mensaje: estado.mensaje,
            elegidos: elegidos
        )
    }

    /// Lo que ofrece la tarjeta de la zona (MAPA-R4-01 y MAPA-R4-02).
    private var accion: AccionDeTarjetaDeZona {
        MapaTarjetaReglas.accion(
            elegible: zona.elegible, agotada: zona.agotada, tieneOferta: zona.oferta != nil,
            tieneAsientos: zona.seccion.tieneAsientos, esDeAsiento: estado.asiento >= 0
        )
    }

    var body: some View {
        let t: ContenidoDeTarjeta = contenido
        VStack(alignment: .leading, spacing: Esp.s) {
            HStack(alignment: .top, spacing: Esp.s) {
                VStack(alignment: .leading, spacing: 2) {
                    HStack(alignment: .firstTextBaseline, spacing: Esp.s) {
                        if zona.tramo >= 0 {
                            Circle().fill(colorTramo).frame(width: 10, height: 10)
                        }
                        Text(t.titulo)
                            .font(Tipo.cuerpoSemi)
                            .foregroundStyle(piel.tinta)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    if let subtitulo = t.subtitulo {
                        Text(subtitulo)
                            .font(Tipo.secundario)
                            .foregroundStyle(piel.tintaSuave)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    precioYEstado(t)
                    if let nota = t.nota {
                        Text(nota)
                            .font(Tipo.etiqueta)
                            .foregroundStyle(estado.mensaje != nil ? piel.aviso : piel.tintaSuave)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
                .padding(.top, Esp.mini)
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityElement(children: .combine)

                Button(action: alCerrar) {
                    IconoBT("xmark", tam: 15)
                        .font(.system(size: 14, weight: .semibold))
                        .foregroundStyle(piel.tintaSuave)
                        .frame(width: Alto.toque, height: Alto.toque)
                        .contentShape(Rectangle())
                }
                .buttonStyle(EstiloPresionado())
                .accessibilityLabel("Cerrar")
            }
            .padding(.leading, Esp.m)
            .padding(.trailing, Esp.mini)
            // «Elegir asientos» sale SIEMPRE que la zona tiene asientos numerados, aunque el mapa ya esté lo bastante cerca
            // para tocarlos: llevar el mapa a ellos es la acción clara de zona a asientos en toda variante (MAPA-R4-01).
            // El botón lleva el MISMO margen a los dos lados (MAPA-R6-10: ≈16 pt a la izquierda y ≈4 a la derecha).
            switch accion {
            case .elegirAsientos:
                BotonBT(titulo: "Elegir asientos", estilo: piel.v2 ? .secundario : .primario, alto: Alto.toque, tamano: 16) {
                    alVerAsientos()
                }
                .padding(.horizontal, Esp.m)
                .accessibilityIdentifier("mapa.zona.elegirAsientos")
            case .avisarmeSiSeLibera:
                if let alAvisarme {
                    BotonBT(titulo: "Avisarme si se libera", estilo: .secundario, icono: "bell.badge.fill", color: BtAccion.marca, alto: Alto.toque, tamano: 16) {
                        alAvisarme()
                    }
                    .padding(.horizontal, Esp.m)
                    .accessibilityIdentifier("mapa.zona.avisarme")
                }
            case .ninguna:
                EmptyView()
            }
        }
        .padding(.top, Esp.s)
        .padding(.bottom, Esp.m)
        .frame(maxWidth: .infinity, alignment: .leading)
        // Opaca: sin transparencia, nada se ve a través del texto.
        .background(piel.superficie, in: RoundedRectangle(cornerRadius: Radio.tarjeta, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: Radio.tarjeta, style: .continuous).stroke(colorTramo.opacity(0.7), lineWidth: 1))
        .dynamicTypeSize(...DynamicTypeSize.accessibility2)
        .onAppear { anunciar(t) }
    }

    /// El precio y, junto a él, cuántos quedan; si no caben en un renglón, uno debajo del otro. El precio NUNCA se omite.
    @ViewBuilder
    private func precioYEstado(_ t: ContenidoDeTarjeta) -> some View {
        let colorEstado: Color = estado.mensaje != nil ? piel.aviso : piel.tintaSuave
        let colorPrecio: Color = zona.agotada ? piel.tintaSuave : piel.doradoTexto
        let hayEstado: Bool = !t.estado.isEmpty
        if let precio = t.precio {
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .firstTextBaseline, spacing: Esp.s) {
                    Text(precio)
                        .font(Tipo.secundarioNegrita)
                        .monospacedDigit()
                        .foregroundStyle(colorPrecio)
                        .fixedSize()
                    if hayEstado {
                        Text("·")
                            .font(Tipo.secundario)
                            .foregroundStyle(piel.tintaSuave)
                            .accessibilityHidden(true)
                        Text(t.estado)
                            .font(Tipo.secundario)
                            .foregroundStyle(colorEstado)
                            .fixedSize()
                    }
                }
                VStack(alignment: .leading, spacing: 2) {
                    Text(precio)
                        .font(Tipo.secundarioNegrita)
                        .monospacedDigit()
                        .foregroundStyle(colorPrecio)
                        .fixedSize(horizontal: false, vertical: true)
                    if hayEstado {
                        Text(t.estado)
                            .font(Tipo.secundario)
                            .foregroundStyle(colorEstado)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
            }
        } else if hayEstado {
            Text(t.estado)
                .font(Tipo.secundario)
                .foregroundStyle(colorEstado)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    /// Con VoiceOver, la tarjeta se lee sola al aparecer (es una región viva, como en Android).
    private func anunciar(_ t: ContenidoDeTarjeta) {
        guard UIAccessibility.isVoiceOverRunning else { return }
        var partes: [String] = [t.titulo]
        if let precio = t.precio { partes.append(precio) }
        if !t.estado.isEmpty { partes.append(t.estado) }
        if let nota = t.nota { partes.append(nota) }
        AccessibilityNotification.Announcement(partes.joined(separator: ". ")).post()
    }
}

// MARK: El pie del mapa: aviso, leyenda y tarjeta

/// Lo que va debajo (o al lado) del plano: la tarjeta de la zona, el único aviso de qué hacer y la leyenda. Cada disposición
/// (`DisposicionMapa`) decide qué parte pinta aquí y cuál otra la pinta la ficha.
@MainActor
struct PieDelMapa: View {
    @Environment(\.piel) private var piel
    @Environment(\.accessibilityReduceMotion) private var sinMovimiento

    let panel: EstadoDelMapa
    let ui: MapaUi
    let zonas: MapaZonas
    let elegidos: [AsientoElegido]
    let ofertaElegidaId: String?
    /// El mapa tiene asientos numerados.
    let conAsientos: Bool
    let conTarjeta: Bool
    let conLeyenda: Bool
    /// La tarjeta antes que el aviso y la leyenda (cuando el pie va al principio de lo que se desplaza).
    var tarjetaPrimero: Bool = false
    /// La leyenda se pliega en una fila de un renglón (letra grande).
    var plegarLeyenda: Bool = false
    /// La leyenda se pliega en una fila de un renglón solo cuando hay una zona elegida (letra grande, MAPA-R6-01 y R4-06).
    var plegarLeyendaConZona: Bool = false
    let alVerAsientos: (Int) -> Void
    let alAvisarme: ((Oferta) -> Void)?

    @State private var leyendaAbierta: Bool = false

    private var leyendaPlegada: Bool {
        DisposicionMapa.leyendaPlegadaAhora(
            plegada: plegarLeyenda, plegadaConZona: plegarLeyendaConZona, hayZona: indiceDeLaZona != nil
        )
    }

    /// La zona de la que se habla: la de la tarjeta o, si no hay, la elegida en la lista.
    private var indiceDeLaZona: Int? {
        if let p = panel.pastilla, p.zona >= 0, p.zona < zonas.zonas.count { return p.zona }
        return zonas.indiceDeOferta(ofertaElegidaId)
    }

    private var textoDelAviso: String? {
        let indice: Int? = indiceDeLaZona
        var zonaConAsientos: Bool = false
        if let i = indice, i >= 0, i < zonas.zonas.count {
            zonaConAsientos = zonas.zonas[i].elegible && zonas.zonas[i].seccion.tieneAsientos
        }
        let estado: HintDelMapa.Estado = HintDelMapa.estado(hayZona: indice != nil, acercado: conAsientos && panel.acercado)
        return HintDelMapa.texto(estado: estado, zonaConAsientos: zonaConAsientos, hayEleccion: !elegidos.isEmpty,
                                 hayBoton: panel.botonEnLaLista || panel.pastilla != nil)
    }

    var body: some View {
        VStack(spacing: Esp.s) {
            if tarjetaPrimero {
                tarjeta
                avisoYLeyenda
            } else {
                avisoYLeyenda
                tarjeta
            }
        }
        .animation(sinMovimiento ? nil : Animation.easeOut(duration: 0.2), value: panel.pastilla)
    }

    @ViewBuilder
    private var tarjeta: some View {
        if conTarjeta, let p = panel.pastilla, p.zona >= 0, p.zona < zonas.zonas.count {
            let zona: ZonaMapa = zonas.zonas[p.zona]
            TarjetaDeZonaMapa(
                zona: zona, zonaIdx: p.zona, estado: p, ui: ui, elegidos: elegidos,
                colorTramo: colorDeTramo(zona),
                alCerrar: { panel.pastilla = nil },
                alVerAsientos: { alVerAsientos(p.zona) },
                alAvisarme: avisarmeDe(zona)
            )
            .id("\(p.zona)|\(p.asiento)")
            .transition(.opacity)
        }
    }

    @ViewBuilder
    private var avisoYLeyenda: some View {
        if conLeyenda {
            VStack(alignment: .leading, spacing: 0) {
                if let aviso = textoDelAviso {
                    Text(aviso)
                        .font(Tipo.etiqueta)
                        .foregroundStyle(piel.tintaSuave)
                        .fixedSize(horizontal: false, vertical: true)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(.horizontal, Esp.s + Esp.mini)
                        .padding(.top, Esp.s)
                        .accessibilityIdentifier("mapa.aviso")
                }
                if leyendaPlegada {
                    leyendaPlegable
                } else {
                    leyenda
                }
            }
        }
    }

    private var leyenda: some View {
        LeyendaMapa(
            tramos: zonas.tramos,
            hayAgotadas: zonas.hayAgotadas,
            estados: LeyendaDelMapa.estadosDeAsiento(
                conAsientos: conAsientos, acercado: panel.acercado, hayEleccion: !elegidos.isEmpty
            )
        )
    }

    /// Letra grande: la leyenda se abre con un toque en vez de comerse la pantalla.
    private var leyendaPlegable: some View {
        VStack(alignment: .leading, spacing: 0) {
            Button {
                leyendaAbierta.toggle()
            } label: {
                HStack(spacing: Esp.s) {
                    Text("Leyenda de colores")
                        .font(Tipo.secundarioSemi)
                        .foregroundStyle(piel.tinta)
                    Spacer(minLength: Esp.s)
                    IconoBT(leyendaAbierta ? "chevron.up" : "chevron.down", tam: 15)
                        .font(.system(size: 14, weight: .semibold))
                        .foregroundStyle(piel.doradoTexto)
                        .accessibilityHidden(true)
                }
                .padding(.horizontal, Esp.s + Esp.mini)
                .frame(maxWidth: .infinity, minHeight: Alto.toque, alignment: .leading)
                .contentShape(Rectangle())
            }
            .buttonStyle(EstiloPresionado())
            .accessibilityLabel(leyendaAbierta ? "Ocultar la leyenda de colores" : "Mostrar la leyenda de colores")
            .accessibilityIdentifier("mapa.leyenda.alternar")
            if leyendaAbierta { leyenda }
        }
    }

    private func colorDeTramo(_ z: ZonaMapa) -> Color {
        if z.tramo >= 0, z.tramo < zonas.tramos.count { return Color(hex: zonas.tramos[z.tramo].color) }
        return Color(hex: z.borde)
    }

    /// «Avisarme si se libera» de una zona agotada, si la ficha lo ofrece.
    private func avisarmeDe(_ z: ZonaMapa) -> (() -> Void)? {
        guard let oferta = z.oferta, z.agotada, let alAvisarme else { return nil }
        return { alAvisarme(oferta) }
    }
}
