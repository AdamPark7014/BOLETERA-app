import SwiftUI

// Piezas nuevas del comprador (ronda 2 del capataz): ancho legible en iPad, esqueletos de carga, hoja de desglose,
// hoja de filtros de Buscar, «¿Compraste sin cuenta?» y «Tu boleto de hoy». Cada pieza lee su color de `\.piel`
// y su tamaño de `Escala.swift`; la lógica vive en `CompradorLogicaRonda2.swift`.

// MARK: Ancho legible (iPad)

extension View {
    /// El contenido no se estira de lado a lado: se queda en una columna centrada con tope de ancho, en cualquier
    /// tamaño y orientación (ronda 3: se decide por el ANCHO, no por la clase de tamaño). Con menos ancho que el tope
    /// no cambia nada. Topes: listas 1,040 pt (`Adaptable.anchoContenido`), ficha 720 (`anchoPanel`), formularios,
    /// Mi boleto y pago 640 (`anchoForma`).
    func compradorAnchoLegible(_ maximo: CGFloat = Adaptable.anchoContenido) -> some View {
        contenidoCentrado(maximo: maximo)
    }
}

// MARK: Chips que se acomodan en varias líneas

/// Acomoda sus hijos de izquierda a derecha y salta de línea cuando ya no caben (hoja de filtros).
struct CompradorFlujo: Layout {
    private var espacio: CGFloat { Esp.s }

    /// El tamaño de un hijo: el suyo; si es más ancho que el renglón, el que le quepa. Sin este tope, con la letra más grande un solo
    /// chip («Fila B · Asiento 7») ensanchaba toda la hoja y la dejaba sin márgenes.
    private func medida(_ sub: LayoutSubview, ancho: CGFloat) -> CGSize {
        let ideal: CGSize = sub.sizeThatFits(ProposedViewSize.unspecified)
        guard ancho.isFinite, ideal.width > ancho else { return ideal }
        return sub.sizeThatFits(ProposedViewSize(width: ancho, height: nil))
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let ancho: CGFloat = proposal.width ?? CGFloat.infinity
        var x: CGFloat = 0
        var y: CGFloat = 0
        var altoFila: CGFloat = 0
        var anchoMaximo: CGFloat = 0
        for sub in subviews {
            let tamano: CGSize = medida(sub, ancho: ancho)
            if x > 0, x + tamano.width > ancho {
                x = 0
                y += altoFila + espacio
                altoFila = 0
            }
            x += tamano.width + espacio
            altoFila = max(altoFila, tamano.height)
            anchoMaximo = max(anchoMaximo, x - espacio)
        }
        return CGSize(width: min(anchoMaximo, ancho), height: y + altoFila)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var x: CGFloat = bounds.minX
        var y: CGFloat = bounds.minY
        var altoFila: CGFloat = 0
        for sub in subviews {
            let tamano: CGSize = medida(sub, ancho: bounds.width)
            if x > bounds.minX, x + tamano.width > bounds.maxX {
                x = bounds.minX
                y += altoFila + espacio
                altoFila = 0
            }
            sub.place(at: CGPoint(x: x, y: y), anchor: .topLeading, proposal: ProposedViewSize(tamano))
            x += tamano.width + espacio
            altoFila = max(altoFila, tamano.height)
        }
    }
}

// MARK: Esqueletos de carga

/// La ficha del evento mientras llega: cartel bajo, la línea de cuándo y dónde, la silueta del recinto (escenario y tres
/// gradas en herradura) y tres zonas. Es la misma forma que tiene la ficha con mapa al cargar: nada salta cuando llega
/// lo real (capataz r3, MAPA-R3-03).
struct CompradorEsqueletoFicha: View {
    @Environment(\.piel) private var piel

    var body: some View {
        // Sistema v2 en el teléfono vertical: la ficha empieza con el cartel a sangre (mitad de la pantalla, entre 380 y 480 pt, con
        // el sobretítulo y el título al pie), así que el esqueleto también: nada salta cuando llega lo real.
        GeometryReader { (g: GeometryProxy) in
            if piel.v2 && g.size.width < Adaptable.corteMedia {
                esqueletoConCartel(alto: min(max(g.size.height * 0.5, 380), 480))
            } else {
                esqueletoClasico
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Abriendo el evento")
    }

    private func esqueletoConCartel(alto: CGFloat) -> some View {
        let superior: CGFloat = MainActor.assumeIsolated { AreaSegura.arriba }
        return ScrollView {
            VStack(alignment: .leading, spacing: Esp.m) {
                ZStack(alignment: .bottomLeading) {
                    Esqueleto(alto: alto, radio: 0)
                    VStack(alignment: .leading, spacing: Esp.s) {
                        Esqueleto(ancho: 150, alto: 12, radio: 6)
                        Esqueleto(ancho: 270, alto: 34, radio: 10)
                    }
                    .padding(.horizontal, Esp.margen)
                    .padding(.bottom, Esp.m)
                }
                .padding(.top, -superior)
                VStack(alignment: .leading, spacing: Esp.m) {
                    Esqueleto(ancho: 220, alto: 18, radio: 9)
                    Esqueleto(ancho: 180, alto: 18, radio: 9)
                    EsqueletoMapa()
                        .frame(maxWidth: .infinity)
                        .frame(height: 300)
                    Esqueleto(ancho: 120, alto: 24, radio: 8)
                    ForEach(0..<2, id: \.self) { _ in
                        Esqueleto(alto: 72, radio: Radio.tarjeta)
                    }
                }
                .padding(.horizontal, Esp.margen)
            }
        }
        .scrollDisabled(true)
    }

    private var esqueletoClasico: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Esp.m) {
                Esqueleto(alto: CompradorMedidas.altoCartelCompacto, radio: 0)
                VStack(alignment: .leading, spacing: Esp.m) {
                    Esqueleto(ancho: 220, alto: 20, radio: 10)
                    EsqueletoMapa()
                        .frame(maxWidth: .infinity)
                        .frame(height: 300)
                    Esqueleto(ancho: 120, alto: 24, radio: 8)
                    ForEach(0..<3, id: \.self) { _ in
                        Esqueleto(alto: 72, radio: Radio.tarjeta)
                    }
                }
                .padding(.horizontal, Esp.margen)
            }
            .compradorAnchoLegible(Adaptable.anchoPanel)
        }
        .scrollDisabled(true)
    }
}

/// Inicio mientras llega la cartelera: chips, tarjeta grande y una fila. Va dentro del ScrollView de Inicio.
struct CompradorEsqueletoInicio: View {
    var body: some View {
        VStack(alignment: .leading, spacing: Esp.m) {
            HStack(spacing: Esp.s) {
                Esqueleto(ancho: 96, alto: 40, radio: Radio.chip)
                Esqueleto(ancho: 112, alto: 40, radio: Radio.chip)
                Esqueleto(ancho: 88, alto: 40, radio: Radio.chip)
            }
            Esqueleto(alto: 360, radio: Radio.tarjeta)
            Esqueleto(ancho: 160, alto: 24, radio: 8)
            HStack(spacing: Esp.m) {
                Esqueleto(ancho: 158, alto: 260, radio: Radio.boton)
                Esqueleto(ancho: 158, alto: 260, radio: Radio.boton)
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Cargando la cartelera")
        .accessibilityIdentifier(CargandoRonda8.inicio)
    }
}

/// Boletos mientras llegan: tres tarjetas de evento.
struct CompradorEsqueletoBoletos: View {
    @Environment(\.piel) private var piel

    var body: some View {
        VStack(spacing: Esp.m) {
            ForEach(0..<3, id: \.self) { _ in
                HStack(spacing: Esp.m) {
                    Esqueleto(ancho: 64, alto: 64, radio: 14)
                    VStack(alignment: .leading, spacing: Esp.s) {
                        Esqueleto(alto: 18)
                        Esqueleto(ancho: 150, alto: 14)
                        Esqueleto(ancho: 100, alto: 12)
                    }
                }
                .padding(Esp.m)
                .background(piel.superficie, in: RoundedRectangle(cornerRadius: Radio.tarjeta, style: .continuous))
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Cargando tus boletos")
        .accessibilityIdentifier(CargandoRonda8.boletos)
    }
}

// MARK: Desglose del precio

/// «Ver desglose»: de qué se compone lo que se paga. Cada línea trae su importe a la derecha.
struct CompradorHojaDesglose: View {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    let zona: String
    let lineas: [CompradorLineaDesglose]

    var body: some View {
        HojaAjustada {
            VStack(alignment: .leading, spacing: Esp.m) {
                VStack(alignment: .leading, spacing: Esp.mini) {
                    Text("Desglose")
                        .font(Tipo.subtitulo)
                        .foregroundStyle(piel.tinta)
                        .accessibilityAddTraits(.isHeader)
                    Text(zona)
                        .font(Tipo.secundario)
                        .foregroundStyle(piel.tintaSuave)
                }
                VStack(spacing: Esp.s) {
                    ForEach(0..<lineas.count, id: \.self) { (posicion: Int) in
                        let linea: CompradorLineaDesglose = lineas[posicion]
                        if linea.esTotal {
                            Divider().overlay(piel.borde)
                        }
                        // Concepto e importe en una fila; con letra grande, el importe baja y nada se corta.
                        ViewThatFits(in: .horizontal) {
                            HStack(alignment: .firstTextBaseline) {
                                etiquetaDe(linea)
                                Spacer(minLength: Esp.m)
                                valorDe(linea)
                            }
                            VStack(alignment: .leading, spacing: Esp.mini) {
                                etiquetaDe(linea)
                                valorDe(linea)
                            }
                        }
                        .accessibilityElement(children: .combine)
                    }
                }
                .tarjeta(piel)
                Text("El precio ya incluye cargos e IVA. Lo que ves aquí es lo que pagas.")
                    .font(Tipo.secundario)
                    .foregroundStyle(piel.tintaSuave)
                    .fixedSize(horizontal: false, vertical: true)
                BotonBT(titulo: "Entendido", estilo: .secundario) { cerrar() }
            }
        }
    }

    private func etiquetaDe(_ linea: CompradorLineaDesglose) -> some View {
        Text(linea.etiqueta)
            .font(linea.esTotal ? Tipo.cuerpoNegrita : Tipo.cuerpo)
            .foregroundStyle(linea.esTotal ? piel.tinta : piel.tintaSuave)
            .multilineTextAlignment(.leading)
            .fixedSize(horizontal: false, vertical: true)
    }

    private func valorDe(_ linea: CompradorLineaDesglose) -> some View {
        Text(linea.valor)
            .font(linea.esTotal ? Tipografia.cifra(24, .bold) : Tipografia.cifra(16, .semibold))
            .foregroundStyle(linea.esTotal ? piel.acento : piel.tinta)
            .fixedSize(horizontal: false, vertical: true)
    }
}

// MARK: Filtros de Buscar

/// Hoja con los filtros de fecha, precio y ciudad. Los cambios se aplican al momento; «Ver resultados» solo cierra.
@MainActor
struct CompradorHojaFiltros: View {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    @Binding var filtros: CompradorFiltros
    let ciudades: [String]

    var body: some View {
        HojaAjustada {
            VStack(alignment: .leading, spacing: Esp.l) {
                HStack {
                    Text("Filtros")
                        .font(Tipo.subtitulo)
                        .foregroundStyle(piel.tinta)
                        .accessibilityAddTraits(.isHeader)
                    Spacer(minLength: Esp.m)
                    if filtros.activos > 0 {
                        BotonTexto(titulo: "Limpiar") { filtros = CompradorFiltros() }
                    }
                }
                grupo("Fecha") {
                    CompradorFlujo {
                        ForEach(CompradorFiltroFecha.allCases) { (opcion: CompradorFiltroFecha) in
                            ChipBT(titulo: opcion.etiqueta, elegido: filtros.fecha == opcion) { filtros.fecha = opcion }
                        }
                    }
                }
                grupo("Precio") {
                    CompradorFlujo {
                        ForEach(CompradorFiltroPrecio.allCases) { (opcion: CompradorFiltroPrecio) in
                            ChipBT(titulo: opcion.etiqueta, elegido: filtros.precio == opcion) { filtros.precio = opcion }
                        }
                    }
                }
                if !ciudades.isEmpty {
                    grupo("Ciudad") {
                        CompradorFlujo {
                            ChipBT(titulo: "Todas", elegido: filtros.ciudad == nil) { filtros.ciudad = nil }
                            ForEach(ciudades, id: \.self) { (ciudad: String) in
                                ChipBT(titulo: ciudad, elegido: CompradorLogica.mismaCiudad(filtros.ciudad, ciudad)) {
                                    filtros.ciudad = ciudad
                                }
                            }
                        }
                    }
                }
                BotonBT(titulo: "Ver resultados") { cerrar() }
            }
        }
    }

    private func grupo<Contenido: View>(_ titulo: String, @ViewBuilder _ contenido: () -> Contenido) -> some View {
        VStack(alignment: .leading, spacing: Esp.s) {
            Text(titulo)
                .font(Tipo.cuerpoSemi)
                .foregroundStyle(piel.tinta)
            contenido()
        }
    }
}

// MARK: ¿Compraste sin cuenta?

/// Tarjeta de borde punteado al final de Boletos: para quien compró como invitado y tiene su código de orden.
struct CompradorSinCuentaTarjeta: View {
    @Environment(\.piel) private var piel
    let accion: () -> Void

    var body: some View {
        Button(action: accion) {
            HStack(spacing: Esp.m) {
                IconoBT("envelope.badge", tam: 24)
                    .font(.system(size: 22, weight: .semibold))
                    .foregroundStyle(piel.acento)
                    .frame(width: 44, height: 44)
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: Esp.mini) {
                    Text("¿Compraste sin cuenta?")
                        .font(Tipo.cuerpoNegrita)
                        .foregroundStyle(piel.tinta)
                    Text("Agregar con código de orden")
                        .font(Tipo.secundarioSemi)
                        .foregroundStyle(piel.acento)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                IconoBT("chevron.right", tam: 15)
                    .font(.system(size: 14, weight: .semibold))
                    .foregroundStyle(piel.tintaSuave)
                    .accessibilityHidden(true)
            }
            .padding(Esp.m)
            .frame(minHeight: Alto.fila)
            .background(
                RoundedRectangle(cornerRadius: Radio.tarjeta, style: .continuous)
                    .strokeBorder(piel.borde, style: StrokeStyle(lineWidth: 1.5, dash: [6, 5]))
            )
            .contentShape(RoundedRectangle(cornerRadius: Radio.tarjeta, style: .continuous))
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("¿Compraste sin cuenta? Agregar con código de orden")
        .accessibilityAddTraits(.isButton)
    }
}

/// Hoja donde se escribe el código de la orden (el que llega por correo, «BLT-…»). `agregar` devuelve el mensaje de
/// error, o `nil` cuando se pudo añadir y la hoja se cierra sola.
@MainActor
struct CompradorHojaCodigoOrden: View {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    let agregar: (String) async -> String?
    @State private var codigo = ""
    @State private var error: String?
    @State private var cargando = false

    var body: some View {
        HojaAjustada {
            VStack(alignment: .leading, spacing: Esp.m) {
                VStack(alignment: .leading, spacing: Esp.s) {
                    Text("Agregar con código de orden")
                        .font(Tipo.subtitulo)
                        .foregroundStyle(piel.tinta)
                        .accessibilityAddTraits(.isHeader)
                    Text("Lo encuentras en el correo de tu compra. Empieza con BLT-.")
                        .font(Tipo.cuerpo)
                        .foregroundStyle(piel.tintaSuave)
                        .fixedSize(horizontal: false, vertical: true)
                }
                CampoBT(
                    titulo: "Código de orden",
                    texto: $codigo,
                    marcador: "BLT-XXXXXX",
                    mayusculas: .characters,
                    corregir: false,
                    error: error,
                    alAceptar: { enviar() }
                )
                BotonBT(titulo: "Añadir", icono: "plus", cargando: cargando) { enviar() }
                BotonBT(titulo: "Cancelar", estilo: .texto) { cerrar() }
            }
        }
    }

    private func enviar() {
        let limpio: String = codigo.trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
        guard !limpio.isEmpty else {
            error = "Escribe el código de tu orden."
            return
        }
        guard !cargando else { return }
        error = nil
        cargando = true
        Task {
            let mensaje: String? = await agregar(limpio)
            cargando = false
            if let mensaje {
                error = mensaje
            } else {
                cerrar()
            }
        }
    }
}

// MARK: Tu boleto de hoy

/// Atajo de Inicio: si hay un evento hoy y la persona tiene boleto, lo primero que ve es la manera de abrirlo.
struct CompradorBoletoDeHoyTarjeta: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamano
    let boletos: [CompradorBoletoDeEvento]
    let accion: () -> Void

    private var evento: WalletEvent? { boletos.first?.cartera.event }

    private var cuantos: Int {
        guard let evento else { return 0 }
        return boletos.filter { (b: CompradorBoletoDeEvento) -> Bool in b.cartera.event.id == evento.id }.count
    }

    private var detalle: String {
        guard let evento else { return "" }
        var partes: [String] = []
        let hora: String = CompradorLogica.horaDe(evento.startsAt, zona: Formato.zonaDelEvento(evento.timezone))
        if !hora.isEmpty { partes.append("Hoy " + hora) }
        if let lugar = CompradorLogica.recintoCorto(evento.venue) { partes.append(lugar) }
        partes.append(Formato.boletos(cuantos))
        return partes.joined(separator: " · ")
    }

    var body: some View {
        if let evento {
            Button(action: accion) {
                HStack(spacing: Esp.m) {
                    IconoBT("qrcode", tam: 29)
                        .font(.system(size: 26, weight: .semibold))
                        .foregroundStyle(piel.sobreAcento)
                        .frame(width: 56, height: 56)
                        .background(piel.acento, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                        .accessibilityHidden(true)
                    VStack(alignment: .leading, spacing: Esp.mini) {
                        Text(boletos.count > 1 && cuantos > 1 ? "Tus boletos de hoy" : "Tu boleto de hoy")
                            .font(Tipo.etiquetaNegrita)
                            .foregroundStyle(piel.acento)
                        // Con letra grande el título y la hora crecen hacia abajo: la tarjeta no corta ni la hora ni el lugar.
                        Text(evento.title)
                            .font(Tipo.cuerpoNegrita)
                            .foregroundStyle(piel.tinta)
                            .lineLimit(Adaptable.esLetraGrande(tamano) ? nil : 2)
                            .fixedSize(horizontal: false, vertical: true)
                            .multilineTextAlignment(.leading)
                        Text(detalle)
                            .font(Tipografia.cifra(14, .regular))
                            .foregroundStyle(piel.tintaSuave)
                            .lineLimit(Adaptable.esLetraGrande(tamano) ? nil : 2)
                            .fixedSize(horizontal: false, vertical: true)
                            .multilineTextAlignment(.leading)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    IconoBT("chevron.right", tam: 15)
                        .font(.system(size: 14, weight: .semibold))
                        .foregroundStyle(piel.tintaSuave)
                        .accessibilityHidden(true)
                }
                .padding(Esp.m)
                .frame(minHeight: Alto.fila)
                .background(piel.superficie, in: RoundedRectangle(cornerRadius: Radio.tarjeta, style: .continuous))
                .overlay(
                    RoundedRectangle(cornerRadius: Radio.tarjeta, style: .continuous)
                        .stroke(piel.acento, lineWidth: 1.5)
                )
                .contentShape(RoundedRectangle(cornerRadius: Radio.tarjeta, style: .continuous))
            }
            .buttonStyle(EstiloPresionado())
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("Tu boleto de hoy: \(evento.title). \(detalle). Abrir")
            .accessibilityAddTraits(.isButton)
        }
    }
}
