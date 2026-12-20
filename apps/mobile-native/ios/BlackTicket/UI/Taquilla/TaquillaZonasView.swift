import SwiftUI

/// Elegir la zona. Con pocas zonas (hasta 6) son tarjetas grandes en rejilla (una o más columnas según el ancho: en un
/// iPad se ven varias filas y columnas, no una tira de tarjetas con la mitad de la pantalla vacía). Con muchas (un estadio con
/// «Cielo 301»…«Cielo 372») nadie recorre 70 tarjetas: se busca la sección por número, se elige un nivel
/// («Cielo $780 · 6 secciones») y se toca la sección en una cuadrícula. La elegida lleva palomita y borde grueso;
/// una agotada se ve apagada y no se toca.
@MainActor
struct TaquillaZonasView: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    let ofertas: [TaquillaOferta]
    let elegida: String?
    /// Por zona: su última cotización sumó cargos o IVA al precio de lista (TQ5-01). En taquilla casi nunca: sin ese dato las
    /// tarjetas dicen el precio y nada más, para no prometer un cargo que no se cobra.
    var cargosPorOferta: [String: Bool] = [:]
    /// Mostrador de iPad (TQ3-12): tarjetas más altas y letra más grande, para que la pantalla no quede medio vacía y se
    /// lea de pie. Con `false` es el tamaño de siempre.
    var grande: Bool = false
    let elegir: (String) -> Void

    @State private var consulta = ""
    @State private var nivelElegido: String?
    @FocusState private var buscando: Bool

    private var muchas: Bool { return ofertas.count > TaquillaZonas.sinAgrupar }

    private var niveles: [TaquillaNivel] { return TaquillaZonas.agruparPorNivel(ofertas) }

    private var consultaLimpia: String {
        return consulta.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Zona")
                .font(Tipografia.texto(17, .semibold))
                .foregroundStyle(piel.tintaSuave)
            if muchas {
                buscador
                if consultaLimpia.isEmpty {
                    if niveles.count > 1 { chipsDeNivel }
                    seccionesDelNivel
                } else {
                    resultados
                }
            } else {
                LazyVGrid(
                    columns: [GridItem(.adaptive(minimum: CGFloat(TaquillaDisposicion.anchoMinimoDeZona)), spacing: 12)],
                    spacing: 12
                ) {
                    ForEach(ofertas) { oferta in
                        tarjetaZona(oferta)
                    }
                }
            }
        }
    }

    // MARK: Pocas zonas

    /// La tarjeta de una zona. El precio va con el mismo formato que el total y el desglose («$500.00») y dice que son de
    /// lista: «+ cargos e IVA». El total final lo da el servidor al cotizar; la app no lo calcula (TQ-04).
    private func tarjetaZona(_ oferta: TaquillaOferta) -> some View {
        let activa = oferta.id == elegida
        let disposicion: AnyLayout = Adaptable.esLetraGrande(tamanoLetra)
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 8))
            : AnyLayout(HStackLayout(alignment: .center, spacing: 8))
        return Button {
            elegir(oferta.id)
        } label: {
            disposicion {
                VStack(alignment: .leading, spacing: 2) {
                    Text(oferta.nombre)
                        .font(Tipografia.texto(grande ? 26 : 21, .bold))
                        .foregroundStyle(piel.tinta)
                        .multilineTextAlignment(.leading)
                        .fixedSize(horizontal: false, vertical: true)
                    // TQ5-11: «Quedan 36» y «Agotado» a 20 pt (antes 16: se leían apenas de pie).
                    if oferta.agotada {
                        Text("Agotado")
                            .font(Tipografia.texto(19, .semibold))
                            .foregroundStyle(piel.peligro)
                    } else if let libres = oferta.libres {
                        // TQ7-05: «Quedan 36» en UN renglón (espacio sin salto y ancho propio): con la palomita de la zona elegida
                        // la columna quedaba corta y se partía en «Quedan / 36»; ahora el precio es el que se ajusta.
                        Text(TaquillaTextos.quedan(libres))
                            .font(Tipografia.texto(19))
                            .foregroundStyle(piel.tintaSuave)
                            .lineLimit(1)
                            .fixedSize(horizontal: true, vertical: false)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                VStack(alignment: .trailing, spacing: 0) {
                    Text(TaquillaTextos.precioDeZona(oferta.precio))
                        .font(Tipografia.cifra(grande ? 38 : 30))
                        .foregroundStyle(piel.tinta)
                        .lineLimit(1)
                        .minimumScaleFactor(0.7)
                    if cargosPorOferta[oferta.id] == true {
                        Text(TaquillaTextos.cargosDeZona)
                            .font(Tipografia.texto(16))
                            .foregroundStyle(piel.tintaSuave)
                            .lineLimit(1)
                            .minimumScaleFactor(0.8)
                    }
                }
                if activa {
                    // TQ7-05: 22 pt y 8 pt de separación (antes 24 y 12): la tarjeta elegida pierde menos ancho que la otra.
                    Image(systemName: "checkmark.circle.fill")
                        .font(.system(size: 22))
                        .foregroundStyle(piel.acento)
                        .accessibilityHidden(true)
                }
            }
            .taquillaSeleccion(piel, activo: activa)
            .frame(minHeight: grande ? 104 : 76)
            .opacity(oferta.agotada ? 0.5 : 1)
        }
        .buttonStyle(EstiloPresionado())
        .disabled(oferta.agotada)
        .accessibilityLabel(etiquetaAccesible(oferta))
        .accessibilityAddTraits(activa ? AccessibilityTraits([.isSelected, .isButton]) : AccessibilityTraits.isButton)
    }

    private func etiquetaAccesible(_ oferta: TaquillaOferta) -> String {
        var texto = oferta.nombre + ", " + TaquillaTextos.precioDeZona(oferta.precio)
        if cargosPorOferta[oferta.id] == true { texto += " más cargos e IVA" }
        if oferta.agotada { texto += ", agotado" }
        if oferta.id == elegida { texto += ", elegida" }
        return texto
    }

    // MARK: Buscador

    private var buscador: some View {
        HStack(spacing: 10) {
            Image(systemName: "magnifyingglass")
                .font(.system(size: 19, weight: .semibold))
                .foregroundStyle(piel.tintaSuave)
                .accessibilityHidden(true)
            // TQ6-05: marcador con el color legible de la piel (7:1 en el quiosco).
            TextField(
                "Buscar sección (ej. 305)",
                text: $consulta,
                prompt: Text("Buscar sección (ej. 305)").foregroundStyle(piel.marcadorCampo)
            )
                .font(Tipografia.texto(19))
                .foregroundStyle(piel.tinta)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .submitLabel(.search)
                .focused($buscando)
                .accessibilityLabel("Buscar sección")
            if !consulta.isEmpty {
                Button {
                    consulta = ""
                    buscando = false
                } label: {
                    Image(systemName: "xmark.circle.fill")
                        .font(.system(size: 22))
                        .foregroundStyle(piel.tintaSuave)
                        .frame(width: TaquillaQuiosco.toqueMinimo, height: TaquillaQuiosco.toqueMinimo)
                }
                .buttonStyle(EstiloPresionado())
                .accessibilityLabel("Borrar búsqueda")
            }
        }
        .padding(.horizontal, 14)
        .frame(minHeight: 56)
        .background(piel.superficie, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 14, style: .continuous)
                .stroke(buscando ? piel.acento : piel.borde, lineWidth: buscando ? 2 : 1)
        )
    }

    private var resultados: some View {
        let encontradas = TaquillaZonas.buscar(ofertas, consulta: consultaLimpia)
        return VStack(alignment: .leading, spacing: 8) {
            if encontradas.isEmpty {
                Text("Ninguna sección coincide con «\(consultaLimpia)».")
                    .font(Tipografia.texto(17))
                    .foregroundStyle(piel.tintaSuave)
                    .padding(.vertical, 8)
            } else {
                Text(encontradas.count == 1 ? "1 sección" : "\(encontradas.count) secciones")
                    .font(Tipografia.texto(17))
                    .foregroundStyle(piel.tintaSuave)
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 150), spacing: 8)], spacing: 8) {
                    ForEach(encontradas) { oferta in
                        celda(oferta, nombre: oferta.nombre)
                    }
                }
            }
        }
    }

    // MARK: Niveles

    private var nivelActivo: TaquillaNivel? {
        if let clave = nivelElegido, let n = niveles.first(where: { $0.clave == clave }) { return n }
        if let id = elegida {
            for nivel in niveles where nivel.zonas.contains(where: { $0.id == id }) { return nivel }
        }
        return niveles.first
    }

    private var chipsDeNivel: some View {
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 170), spacing: 8)], spacing: 8) {
            ForEach(niveles) { nivel in
                chipDeNivel(nivel)
            }
        }
    }

    private func chipDeNivel(_ nivel: TaquillaNivel) -> some View {
        let activo = nivel.clave == nivelActivo?.clave
        return Button {
            nivelElegido = nivel.clave
            buscando = false
            if nivel.esUnaZona, let zona = nivel.zonas.first, !zona.agotada {
                elegir(zona.id)
            }
        } label: {
            VStack(alignment: .leading, spacing: 2) {
                Text(nivel.etiqueta(precioTexto: TaquillaTextos.precioDeZona(nivel.precio)))
                    .font(Tipografia.texto(17, .bold))
                    .foregroundStyle(activo ? piel.sobreAcento : piel.tinta)
                    .multilineTextAlignment(.leading)
                    .fixedSize(horizontal: false, vertical: true)
                if nivel.agotado {
                    Text("Agotado")
                        .font(Tipografia.texto(17, .semibold))
                        .foregroundStyle(activo ? piel.sobreAcento : piel.peligro)
                } else if let libres = nivel.libres {
                    Text(TaquillaTextos.quedan(libres))
                        .font(Tipografia.texto(17))
                        .foregroundStyle(activo ? piel.sobreAcento : piel.tintaSuave)
                        .lineLimit(1)
                }
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 8)
            .frame(maxWidth: .infinity, minHeight: 64, alignment: .leading)
            .background(
                activo ? piel.acento : piel.superficie,
                in: RoundedRectangle(cornerRadius: 14, style: .continuous)
            )
            .overlay(
                RoundedRectangle(cornerRadius: 14, style: .continuous)
                    .stroke(activo ? piel.acento : piel.borde, lineWidth: 1)
            )
            .opacity(nivel.agotado ? 0.5 : 1)
        }
        .buttonStyle(EstiloPresionado())
        .disabled(nivel.agotado)
        .accessibilityLabel(nivel.etiqueta(precioTexto: Formato.moneda(nivel.precio)) + (nivel.agotado ? ", agotado" : ""))
        .accessibilityAddTraits(activo ? AccessibilityTraits([.isSelected, .isButton]) : AccessibilityTraits.isButton)
    }

    @ViewBuilder
    private var seccionesDelNivel: some View {
        if let nivel = nivelActivo {
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 92), spacing: 8)], spacing: 8) {
                ForEach(nivel.zonas) { oferta in
                    celda(oferta, nombre: TaquillaZonas.nombreCorto(oferta.nombre))
                }
            }
        }
    }

    // MARK: Celda de sección

    private func celda(_ oferta: TaquillaOferta, nombre: String) -> some View {
        let activa = oferta.id == elegida
        return Button {
            buscando = false
            elegir(oferta.id)
        } label: {
            VStack(spacing: 2) {
                Text(nombre)
                    .font(Tipografia.texto(19, .bold))
                    .foregroundStyle(piel.tinta)
                    .lineLimit(2)
                    .multilineTextAlignment(.center)
                    .minimumScaleFactor(0.8)
                if oferta.agotada {
                    Text("Agotado")
                        .font(Tipografia.texto(17, .semibold))
                        .foregroundStyle(piel.peligro)
                        .lineLimit(1)
                        .minimumScaleFactor(0.8)
                } else {
                    Text(TaquillaTextos.precioDeZona(oferta.precio))
                        .font(Tipografia.texto(17))
                        .foregroundStyle(piel.tintaSuave)
                        .lineLimit(1)
                        .minimumScaleFactor(0.8)
                }
            }
            .padding(.horizontal, 8)
            .padding(.vertical, 8)
            .frame(maxWidth: .infinity, minHeight: 64)
            .background(
                activa ? piel.destacado : piel.superficie,
                in: RoundedRectangle(cornerRadius: 14, style: .continuous)
            )
            .overlay(
                RoundedRectangle(cornerRadius: 14, style: .continuous)
                    .stroke(activa ? piel.acento : piel.borde, lineWidth: activa ? 3 : 1)
            )
            .overlay(alignment: .topTrailing) {
                if activa {
                    Image(systemName: "checkmark.circle.fill")
                        .font(.system(size: 18))
                        .foregroundStyle(piel.acento)
                        .padding(4)
                        .accessibilityHidden(true)
                }
            }
            .opacity(oferta.agotada ? 0.45 : 1)
        }
        .buttonStyle(EstiloPresionado())
        .disabled(oferta.agotada)
        .accessibilityLabel(etiquetaAccesible(oferta))
        .accessibilityAddTraits(activa ? AccessibilityTraits([.isSelected, .isButton]) : AccessibilityTraits.isButton)
    }
}
