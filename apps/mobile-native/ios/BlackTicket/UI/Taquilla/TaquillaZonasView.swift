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
    /// Teléfono de pie: las tarjetas van en una fila que se desliza, para que la venta quepa sin bajar.
    var enFila: Bool = false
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
            if muchas {
                Text("Zona")
                    .font(V4Taq.texto(17, .semibold))
                    .foregroundStyle(piel.tintaSuave)
                buscador
                if consultaLimpia.isEmpty {
                    if niveles.count > 1 { chipsDeNivel }
                    seccionesDelNivel
                } else {
                    resultados
                }
            } else if enFila && ofertas.count > 2 && !Adaptable.esLetraGrande(tamanoLetra) {
                filaDeZonas
            } else {
                // Maqueta 94: tarjetas de zona de dos en dos; con letra grande, de una en una.
                LazyVGrid(
                    columns: [GridItem(.adaptive(minimum: Adaptable.esLetraGrande(tamanoLetra) ? 300 : (grande ? 230 : 150)), spacing: 12)],
                    spacing: 12
                ) {
                    ForEach(ofertas) { oferta in
                        tarjetaZona(oferta)
                    }
                }
            }
        }
    }

    /// La fila llega de borde a borde (la tercera tarjeta se asoma) y se acomoda sola en la zona elegida.
    private var filaDeZonas: some View {
        ScrollViewReader { (proxy: ScrollViewProxy) in
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 12) {
                    ForEach(ofertas) { (oferta: TaquillaOferta) in
                        tarjetaZona(oferta).frame(width: 164).id(oferta.id)
                    }
                }
                .padding(.vertical, 4)
            }
            .scrollClipDisabled()
            .onChange(of: elegida, initial: true) { (_: String?, nueva: String?) in
                guard let nueva else { return }
                withAnimation(V4Mov.suave) { proxy.scrollTo(nueva, anchor: .center) }
            }
        }
    }

    // MARK: Pocas zonas

    /// La tarjeta de una zona (maqueta 94): una franja del tono de la zona a la izquierda, el nombre, el precio grande, «N disponibles»
    /// (en ámbar si quedan pocas) y, si el servidor dijo el cupo total, una barra con lo que sigue libre. La elegida va en
    /// negro con filo champaña y palomita. El total final lo da el servidor al cotizar; la app no lo calcula (TQ-04).
    private func tarjetaZona(_ oferta: TaquillaOferta) -> some View {
        let activa: Bool = oferta.id == elegida
        let c: V4Colores = piel.v4
        let tinta: Color = activa ? Color.white : c.tx
        let tono: Color = V4TaqZona.tono(oferta, entre: ofertas)
        let forma: RoundedRectangle = RoundedRectangle(cornerRadius: V4Radio.lg, style: .continuous)
        return Button {
            elegir(oferta.id)
        } label: {
            HStack(alignment: .top, spacing: 0) {
                Capsule(style: .continuous)
                    .fill(tono)
                    .frame(width: 5)
                    .padding(.vertical, 14)
                VStack(alignment: .leading, spacing: 6) {
                    // El nombre usa todo el ancho, elegida o no: con la palomita a su lado «Mezanine» se partía («Mezani-ne»).
                    Text(oferta.nombre)
                        .font(V4Taq.nombre(grande ? 24 : 20))
                        .foregroundStyle(tinta)
                        .multilineTextAlignment(.leading)
                        .fixedSize(horizontal: false, vertical: true)
                    Spacer(minLength: 10)
                    HStack(alignment: .center, spacing: 6) {
                        Text(TaquillaTextos.precioDeZona(oferta.precio))
                            .font(V4Taq.cifra(grande ? 34 : 26))
                            .foregroundStyle(tinta)
                            .lineLimit(1)
                            .minimumScaleFactor(0.6)
                        Spacer(minLength: 0)
                        if activa {
                            V4Glifo("check", .negrita, tam: 16)
                                .foregroundStyle(V4Negro.marca)
                                .frame(width: 28, height: 28)
                                .background(Circle().fill(V4Oro.c200))
                                .accessibilityHidden(true)
                        }
                    }
                    if cargosPorOferta[oferta.id] == true {
                        Text(TaquillaTextos.cargosDeZona)
                            .font(V4Taq.texto(14))
                            .foregroundStyle(activa ? V4Oro.c200 : c.tx2)
                            .lineLimit(1)
                            .minimumScaleFactor(0.8)
                    }
                    estadoDeLaZona(oferta, activa: activa)
                    barraDeLaZona(oferta, tono: activa ? V4Oro.c300 : tono, activa: activa)
                }
                .padding(.horizontal, 14)
                .padding(.vertical, 14)
            }
            .frame(maxWidth: .infinity, minHeight: grande ? 190 : 150, alignment: .topLeading)
            // La franja de color no se asoma por la esquina redondeada.
            .clipShape(forma)
            .background {
                forma
                    .fill(activa ? V4Negro.marca : c.card)
                    .v4Sombra(1, radio: V4Radio.lg, c)
            }
            .overlay {
                if activa {
                    forma.strokeBorder(V4Oro.c300, lineWidth: 2)
                }
            }
            .opacity(oferta.agotada ? 0.5 : 1)
        }
        .buttonStyle(V4EstiloPulsado(hundimiento: 0.97))
        .disabled(oferta.agotada)
        .accessibilityLabel(etiquetaAccesible(oferta))
        .accessibilityAddTraits(activa ? AccessibilityTraits([.isSelected, .isButton]) : AccessibilityTraits.isButton)
    }

    @ViewBuilder
    private func estadoDeLaZona(_ oferta: TaquillaOferta, activa: Bool) -> some View {
        let c: V4Colores = piel.v4
        if oferta.agotada {
            Text("Agotado")
                .font(V4Taq.texto(17, .semibold))
                .foregroundStyle(c.bad)
        } else if let libres = oferta.libres {
            Text(V4TaqZona.disponibles(libres))
                .font(V4Taq.texto(17, V4TaqZona.quedanPocas(libres: libres) ? .semibold : .regular))
                .foregroundStyle(activa ? V4Oro.c200 : (V4TaqZona.quedanPocas(libres: libres) ? c.warn : c.tx2))
                .lineLimit(1)
                .minimumScaleFactor(0.8)
        }
    }

    /// La barra de lo que sigue libre; solo si el servidor mandó el cupo total de la zona.
    @ViewBuilder
    private func barraDeLaZona(_ oferta: TaquillaOferta, tono: Color, activa: Bool) -> some View {
        if let fraccion = V4TaqZona.fraccionLibre(libres: oferta.libres, total: oferta.cupoTotal) {
            GeometryReader { (geo: GeometryProxy) in
                ZStack(alignment: .leading) {
                    Capsule(style: .continuous).fill(activa ? Color.white.opacity(0.18) : piel.v4.bg2)
                    Capsule(style: .continuous)
                        .fill(tono)
                        .frame(width: max(6, geo.size.width * CGFloat(fraccion)))
                }
            }
            .frame(height: 8)
            .accessibilityHidden(true)
        }
    }

    private func etiquetaAccesible(_ oferta: TaquillaOferta) -> String {
        var texto = oferta.nombre + ", " + TaquillaTextos.precioDeZona(oferta.precio)
        if cargosPorOferta[oferta.id] == true { texto += " más cargos e IVA" }
        if oferta.agotada {
            texto += ", agotado"
        } else if let libres = oferta.libres {
            texto += ", " + TaquillaTextos.quedan(libres)
        }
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
                .font(V4Taq.texto(19))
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
                    .font(V4Taq.texto(17))
                    .foregroundStyle(piel.tintaSuave)
                    .padding(.vertical, 8)
            } else {
                Text(encontradas.count == 1 ? "1 sección" : "\(encontradas.count) secciones")
                    .font(V4Taq.texto(17))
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
                    .font(V4Taq.texto(17, .bold))
                    .foregroundStyle(activo ? piel.sobreAcento : piel.tinta)
                    .multilineTextAlignment(.leading)
                    .fixedSize(horizontal: false, vertical: true)
                if nivel.agotado {
                    Text("Agotado")
                        .font(V4Taq.texto(17, .semibold))
                        .foregroundStyle(activo ? piel.sobreAcento : piel.peligro)
                } else if let libres = nivel.libres {
                    Text(TaquillaTextos.quedan(libres))
                        .font(V4Taq.texto(17))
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
                    .font(V4Taq.texto(19, .bold))
                    .foregroundStyle(piel.tinta)
                    .lineLimit(2)
                    .multilineTextAlignment(.center)
                    .minimumScaleFactor(0.8)
                if oferta.agotada {
                    Text("Agotado")
                        .font(V4Taq.texto(17, .semibold))
                        .foregroundStyle(piel.peligro)
                        .lineLimit(1)
                        .minimumScaleFactor(0.8)
                } else {
                    Text(TaquillaTextos.precioDeZona(oferta.precio))
                        .font(V4Taq.texto(17))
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
