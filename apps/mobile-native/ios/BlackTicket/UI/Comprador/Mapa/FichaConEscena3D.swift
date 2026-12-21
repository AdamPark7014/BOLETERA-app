import SwiftUI

// La ficha de un evento con recinto en 3D (sistema v2, teléfono vertical), como en la maqueta 02: la escena 3D ES la portada, con los
// botones de vidrio flotando sobre el negro de arriba; debajo, cuántas zonas y asientos hay y «Explorar en 3D»; luego cuándo, el
// título grande, dónde («Cómo llegar») y el rango de precios. Todo sale de datos reales del evento.
//
// Si el 3D no abre o se ve en negro, la ficha cae sola al cartel y al plano de siempre (`EventoContenido.conEscena3D`): nunca un
// rectángulo negro.

/// El bloque de arriba de la ficha con 3D: escena, conteo, título y precios.
@MainActor
struct EventoEscena3DDeFicha: View {
    @Environment(\.piel) private var piel
    let modelo: EventoModelo
    let evento: EventoCatalogo
    /// Alto de la escena (sin contar la franja de los botones de vidrio de arriba).
    let altoEscena: CGFloat
    /// «Explorar en 3D» y un toque en la escena: abren el mapa a pantalla completa.
    let alAbrirMapa: () -> Void
    /// Dónde termina la escena en la pantalla (espacio global): la ficha pone la franja de arriba cuando ya salió.
    var alMedirEscena: (CGFloat) -> Void = { _ in }

    private var colores: BtColores { piel.bt }

    /// «DOM 20 DIC · 20:30» en dorado; con la categoría delante si la hay.
    private var sobretitulo: String {
        var partes: [String] = []
        let categoria: String = CategoriaEvento.nombre(evento.category)
        if !categoria.isEmpty { partes.append(categoria) }
        // La hora en la zona del recinto del evento (no la del teléfono ni la de México por costumbre).
        let cuando: String = CompradorLogica.diaYHora(evento.startsAt, zona: Formato.zonaDelEvento(evento.timezone))
        if !cuando.isEmpty { partes.append(cuando) }
        return partes.joined(separator: " · ").uppercased()
    }

    /// «Arena Monterrey · Monterrey, N. L.»: el recinto y la ciudad (sin repetir lo que el nombre ya trae).
    private var lineaDelRecinto: String? {
        var partes: [String] = []
        if let nombre = evento.venueName, !nombre.isEmpty { partes.append(nombre) }
        if let ciudad = evento.city, !ciudad.isEmpty, !partes.contains(where: { (p: String) -> Bool in p.localizedCaseInsensitiveContains(ciudad) }) {
            partes.append(ciudad)
        }
        return partes.isEmpty ? nil : partes.joined(separator: " · ")
    }

    private var conteo: String? {
        var asientos: Int = 0
        let zonas: [ZonaMapa] = modelo.zonasMapa?.zonas ?? []
        for zona in zonas { asientos += zona.seccion.asientos?.cantidad ?? 0 }
        return FichaTresD.conteo(zonas: zonas.count, asientos: asientos)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            // La franja de los botones de vidrio (volver, guardar, compartir) queda sobre el negro, no sobre la escena.
            Color.clear.frame(height: BtTamano.tactilMinimo + Esp.mini * 2)
            Mapa3DDeFicha(
                modelo: modelo, alto: altoEscena, conControles: false, esquinas: false, alTocarEscena: alAbrirMapa
            )
            .background {
                GeometryReader { (g: GeometryProxy) in
                    Color.clear
                        .onChange(of: g.frame(in: .global).maxY, initial: true) { _, bajo in alMedirEscena(bajo) }
                }
            }
            VStack(alignment: .leading, spacing: Esp.m) {
                filaDelConteo
                titulo
                precios
            }
            .padding(.horizontal, Esp.margen)
            .padding(.top, Esp.m)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    // MARK: Piezas

    private var filaDelConteo: some View {
        HStack(alignment: .center, spacing: Esp.s) {
            if let conteo {
                Text(conteo)
                    .btRol(BtLetra.callout)
                    .foregroundStyle(colores.text2)
                    .lineLimit(2)
                    .fixedSize(horizontal: false, vertical: true)
            }
            Spacer(minLength: Esp.s)
            Button(action: alAbrirMapa) {
                HStack(spacing: Esp.mini + 2) {
                    IconoBT("ph_arrows_out", tam: 18)
                    Text("Explorar en 3D")
                        .font(BtFuente.calloutSemibold)
                        .lineLimit(1)
                        .fixedSize(horizontal: true, vertical: false)
                }
                .foregroundStyle(colores.goldText)
                .frame(minHeight: BtTamano.tactilMinimo)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Explorar el recinto en 3D")
            .accessibilityHint("Abre el mapa a pantalla completa")
            .accessibilityIdentifier("ficha.explorar-3d")
        }
    }

    private var titulo: some View {
        VStack(alignment: .leading, spacing: Esp.s) {
            if !sobretitulo.isEmpty {
                Text(sobretitulo)
                    .btRol(BtLetra.overline)
                    .foregroundStyle(colores.goldText)
                    .lineLimit(2)
            }
            Text(evento.title)
                .btRol(BtLetra.hero)
                .foregroundStyle(colores.text1)
                .multilineTextAlignment(.leading)
                .lineLimit(4)
                .minimumScaleFactor(0.7)
                .accessibilityAddTraits(.isHeader)
            if let linea = lineaDelRecinto {
                HStack(alignment: .firstTextBaseline, spacing: Esp.s) {
                    Text(linea)
                        .btRol(BtLetra.callout)
                        .foregroundStyle(colores.text2)
                        .lineLimit(2)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    comoLlegar
                }
            }
        }
    }

    @ViewBuilder
    private var comoLlegar: some View {
        if let url = CompraEnlaces.urlMaps(
            recinto: evento.venueName, ciudad: evento.city, latitud: evento.venueLat, longitud: evento.venueLng
        ) {
            Link(destination: url) {
                Text("Cómo llegar")
                    .font(BtFuente.calloutSemibold)
                    .foregroundStyle(colores.goldText)
                    .lineLimit(1)
                    .fixedSize(horizontal: true, vertical: false)
                    .frame(minHeight: BtTamano.tactilMinimo)
                    .contentShape(Rectangle())
            }
            .accessibilityHint("Abre el mapa")
        }
    }

    /// «Precio final, con cargos e IVA» y la barra de dorado oscuro a dorado claro con el más barato y el más caro de la izquierda a la
    /// derecha. Con una sola zona o un solo precio no hay rango: queda el precio solo.
    @ViewBuilder
    private var precios: some View {
        if let rango = FichaTresD.rangoDePrecios(evento.offers) {
            VStack(alignment: .leading, spacing: Esp.s) {
                Text("Precio final, con cargos e IVA")
                    .btRol(BtLetra.callout)
                    .foregroundStyle(colores.text2)
                if rango.hasta - rango.desde >= 0.005 {
                    Capsule()
                        .fill(LinearGradient(colors: [colores.goldDeep, colores.gold], startPoint: .leading, endPoint: .trailing))
                        .frame(height: 8)
                        .accessibilityHidden(true)
                    HStack {
                        Text(PrecioFicha.texto(rango.desde)).btRol(BtLetra.headline)
                        Spacer(minLength: Esp.s)
                        Text(PrecioFicha.texto(rango.hasta)).btRol(BtLetra.headline)
                    }
                    .foregroundStyle(colores.text1)
                    .accessibilityElement(children: .ignore)
                    .accessibilityLabel("Desde \(PrecioFicha.texto(rango.desde)) hasta \(PrecioFicha.texto(rango.hasta))")
                } else {
                    Text(PrecioFicha.texto(rango.desde))
                        .btRol(BtLetra.headline)
                        .foregroundStyle(colores.text1)
                }
            }
        }
    }
}
