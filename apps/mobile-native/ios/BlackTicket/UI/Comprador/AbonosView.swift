import SwiftUI

/// «Abonos de temporada»: elegir un abono, la cantidad y cómo pagar, y ver los que ya se compraron.
/// Port de `ui/AbonosScreens.kt` (Android). La regla de negocio vive en el API; aquí solo se arma la pantalla.
///
/// No lleva su propio `NavigationStack`: la empuja el Perfil. En teléfono de pie el total y «Pagar» quedan solos abajo,
/// sin la barra de pestañas (`ocultaBarraInferior`), como el pago de boletos: nada tapa el botón. En iPad (720 pt o más)
/// la lista queda a un lado y el detalle, las opciones y el pago al otro.
@MainActor
struct AbonosView: View {
    @Environment(\.piel) private var piel
    @Environment(SessionStore.self) private var sesion
    @Environment(\.dynamicTypeSize) private var tamano
    @Environment(\.medidasComprador) private var medidas
    @Environment(\.dismiss) private var cerrar

    @State private var modelo = AbonosModelo()

    /// Abonos v4 (teléfono vertical, letra normal); en iPad, iPhone acostado o letra enorme sigue la de siempre.
    private var usaV4: Bool { piel.v2 }

    private var disposicion: DisposicionAbonos {
        Abonos.disposicion(ancho: medidas.ancho, alto: medidas.alto)
    }

    private var subtitulo: String? {
        modelo.catalogo?.organizacion
    }

    /// Hay un abono que se puede comprar y la pestaña «A la venta» está a la vista.
    private var hayCompra: Bool {
        modelo.pestana == .aLaVenta && modelo.catalogo != nil && modelo.elegido != nil
    }

    var body: some View {
        contenidoPrincipal
            .background { if usaV4 { V4FondoLavado().ignoresSafeArea() } else { piel.fondo.ignoresSafeArea() } }
            .v4ScrimBarraEstado(activo: usaV4)
            .v4Modulo("abonos")
            .ocultaBarraInferior()
            .navigationTitle("")
            .navigationBarTitleDisplayMode(.inline)
            .toolbarBackground(piel.fondo, for: .navigationBar)
            .toolbarColorScheme(piel.esquema, for: .navigationBar)
            .toolbar(usaV4 ? Visibility.hidden : Visibility.visible, for: .navigationBar)
            .background { if usaV4 { HabilitarGestoDeVolver() } }
            .safeAreaInset(edge: .bottom, spacing: 0) {
                if hayCompra, disposicion == .barraFija {
                    if usaV4 {
                        V4AbonosBarra(modelo: modelo, comprar: comprar)
                            .modifier(V4AbonosFondoBarra())
                    } else {
                        AbonosBarraPago(modelo: modelo, comprar: comprar)
                            .modifier(AbonosFondoBarra())
                    }
                }
            }
            .task { await recargar() }
            .navigationDestination(item: $modelo.irAPago) { (id: String) in
                AbonoPagoView(modelo: modelo, publicId: id)
            }
    }

    // MARK: Disposición

    @ViewBuilder
    private var contenidoPrincipal: some View {
        if disposicion == .dosPaneles, modelo.pestana == .aLaVenta, !modelo.abonos.isEmpty,
           !modelo.cargando, modelo.falla == nil {
            VStack(spacing: 0) {
                cabecera
                    .padding(.horizontal, Esp.margen)
                    .padding(.top, Esp.mini)
                    .padding(.bottom, Esp.s)
                    .compradorAnchoLegible()
                HStack(alignment: .top, spacing: Esp.m) {
                    ScrollView {
                        listaDeAbonos
                            .padding(.bottom, Esp.xl)
                    }
                    .scrollIndicators(.hidden)
                    .refreshable { await recargar() }
                    ScrollView {
                        VStack(alignment: .leading, spacing: 14) {
                            detalleYOpciones
                            pagoEnTarjeta
                        }
                        .padding(.bottom, Esp.xl)
                    }
                    .scrollIndicators(.hidden)
                }
                .padding(.horizontal, Esp.margen)
                .compradorAnchoLegible()
            }
        } else {
            ScrollView {
                VStack(alignment: .leading, spacing: usaV4 ? V4Espacio.s4 : 14) {
                    cabecera
                    contenidoDePestana
                }
                .padding(.horizontal, usaV4 ? V4Espacio.margen : Esp.margen)
                .padding(.top, usaV4 ? V4Espacio.s2 : Esp.mini)
                .padding(.bottom, usaV4 ? V4Espacio.s8 : Esp.xl)
                .compradorAnchoLegible()
            }
            .scrollIndicators(.hidden)
            .refreshable { await recargar() }
        }
    }

    @ViewBuilder
    private var cabecera: some View {
        if usaV4 {
            VStack(alignment: .leading, spacing: V4Espacio.s4) {
                V4PantallaTitulo(titulo: "Abonos de temporada", subtitulo: subtitulo ?? "", alVolver: { cerrar() })
                selectorV4
            }
        } else {
            VStack(alignment: .leading, spacing: 14) {
                EncabezadoPantalla(titulo: "Abonos de temporada", subtitulo: subtitulo)
                selector
            }
        }
    }

    /// «A la venta» y «Mis abonos» en una pista (v4).
    private var selectorV4: some View {
        let todas: [AbonosPestana] = AbonosPestana.allCases
        let titulos: [String] = todas.map { (opcion: AbonosPestana) -> String in opcion.titulo }
        let indice: Binding<Int> = Binding<Int>(
            get: { () -> Int in todas.firstIndex(of: modelo.pestana) ?? 0 },
            set: { (nuevo: Int) -> Void in
                if nuevo >= 0 && nuevo < todas.count { modelo.pestana = todas[nuevo] }
            }
        )
        return V4Segmentado(opciones: titulos, seleccion: indice, alto: 56)
    }

    // MARK: Selector

    /// «A la venta» y «Mis abonos»: en un solo renglón mientras quepan (también con letra ampliada); solo con letra muy
    /// grande, una debajo de otra para que no se corten (COMP-R4-06).
    private var selector: some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: Esp.mini) {
                ForEach(AbonosPestana.allCases, id: \.self) { (opcion: AbonosPestana) in
                    opcionDelSelector(opcion, enFila: true)
                }
            }
            VStack(alignment: .leading, spacing: Esp.mini) {
                ForEach(AbonosPestana.allCases, id: \.self) { (opcion: AbonosPestana) in
                    opcionDelSelector(opcion, enFila: false)
                }
            }
        }
        .padding(Esp.mini)
        .background(piel.superficie, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 14, style: .continuous).stroke(piel.borde, lineWidth: 1)
        )
        .frame(maxWidth: anchoMaximoDelSelector, alignment: .leading)
    }

    /// En «Mis abonos» con un solo abono en un panel ancho (iPad acostado) la tarjeta mide 720 pt a la izquierda: el selector
    /// mide lo mismo (COMP-R8-02). En cualquier otro caso, `nil` = el ancho de siempre.
    private var anchoMaximoDelSelector: CGFloat? {
        AbonosRonda8.anchoMaximoDelSelector(
            enMisAbonos: modelo.pestana == .misAbonos,
            abonos: modelo.misAbonos?.count ?? 0,
            dosColumnas: disposicion == .dosPaneles
        )
    }

    private func opcionDelSelector(_ opcion: AbonosPestana, enFila: Bool) -> some View {
        let activa: Bool = opcion == modelo.pestana
        return Button {
            if !activa {
                Haptica.toque(.light)
                modelo.pestana = opcion
            }
        } label: {
            Text(opcion.titulo)
                .font(Tipografia.texto(14, activa ? .bold : .semibold))
                .foregroundStyle(activa ? piel.sobreAcento : piel.tinta)
                .lineLimit(enFila ? 1 : 2)
                .fixedSize(horizontal: enFila, vertical: !enFila)
                .multilineTextAlignment(.center)
                .padding(.horizontal, Esp.s)
                .frame(maxWidth: .infinity, minHeight: Alto.toque)
                .background(
                    RoundedRectangle(cornerRadius: 10, style: .continuous)
                        .fill(activa ? piel.acento : Color.clear)
                )
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(opcion.titulo)
        .accessibilityAddTraits(activa ? AccessibilityTraits([.isSelected, .isButton]) : AccessibilityTraits.isButton)
    }

    // MARK: Contenido por pestaña

    @ViewBuilder
    private var contenidoDePestana: some View {
        switch modelo.pestana {
        case .aLaVenta:
            pestanaALaVenta
        case .misAbonos:
            AbonosMisAbonos(modelo: modelo, dosColumnas: disposicion == .dosPaneles, v4: usaV4, recargar: recargarMis)
        }
    }

    @ViewBuilder
    private var pestanaALaVenta: some View {
        if modelo.cargando {
            if usaV4 { V4EsqueletoLista(filas: 2, alto: 300) } else { EsqueletoLista(filas: 3, alto: 150) }
        } else if let falla = modelo.falla {
            if usaV4 {
                V4EstadoError(
                    mensaje: falla.esSinSenal ? "Revisa tu conexión e inténtalo otra vez." : "No pudimos cargar los abonos.",
                    sinSenal: falla.esSinSenal
                ) {
                    Task { await recargarDeCero() }
                }
            } else {
                EstadoErrorView(
                    mensaje: falla.esSinSenal ? "Revisa tu conexión e inténtalo otra vez." : "No pudimos cargar los abonos.",
                    sinSenal: falla.esSinSenal
                ) {
                    Task { await recargarDeCero() }
                }
            }
        } else if modelo.sinOrganizacion {
            if usaV4 {
                V4EstadoPantalla(
                    clave: "abonos", glifo: "ticket", color: V4Modulos.turquesa,
                    titulo: "No encontramos los abonos",
                    detalle: "No pudimos saber de qué organización mostrarte los abonos. Inténtalo de nuevo en un momento.",
                    accionTitulo: "Reintentar", accionGlifo: "arrow-clockwise"
                ) {
                    Task { await recargarDeCero() }
                }
            } else {
                EstadoVacioView(
                    icono: "building.2.fill",
                    titulo: "No encontramos los abonos",
                    detalle: "No pudimos saber de qué organización mostrarte los abonos. Inténtalo de nuevo en un momento.",
                    color: BtAccion.marca,
                    accionTitulo: "Reintentar"
                ) {
                    Task { await recargarDeCero() }
                }
            }
        } else if modelo.abonos.isEmpty {
            if usaV4 {
                V4EstadoPantalla(
                    clave: "abonos", glifo: "ticket", color: V4Modulos.turquesa,
                    titulo: "Por ahora no hay abonos a la venta",
                    detalle: "Cuando se abra una temporada, la verás aquí."
                )
            } else {
                EstadoVacioView(
                    icono: "ticket.fill",
                    titulo: "Por ahora no hay abonos a la venta",
                    detalle: "Cuando se abra una temporada, la verás aquí.",
                    color: BtAccion.marca
                )
            }
        } else {
            ventaConAbonos
        }
    }

    /// Teléfono: la lista, el detalle y las opciones una debajo de otra; el pago queda fijo abajo (o al final si la
    /// pantalla es muy baja).
    @ViewBuilder
    private var ventaConAbonos: some View {
        VStack(alignment: .leading, spacing: usaV4 ? V4Espacio.s4 : 14) {
            listaDeAbonos
            if modelo.elegido != nil {
                detalleYOpciones
                if disposicion == .barraEnLinea {
                    pagoEnTarjeta
                }
            }
        }
    }

    /// El total y «Pagar» dentro de la página (tableta o pantalla baja).
    @ViewBuilder
    private var pagoEnTarjeta: some View {
        if usaV4 {
            V4Tarjeta(relleno: V4Espacio.s4, radio: V4Radio.xl) { V4AbonosBarra(modelo: modelo, comprar: comprar) }
        } else {
            AbonosBarraPago(modelo: modelo, comprar: comprar).tarjeta(piel)
        }
    }

    private var listaDeAbonos: some View {
        VStack(alignment: .leading, spacing: usaV4 ? V4Espacio.s3 : 12) {
            if modelo.elegido == nil {
                if usaV4 {
                    V4PagoAviso(texto: "Todos los abonos están agotados por ahora.", tono: .aviso)
                } else {
                    BannerAviso(texto: "Todos los abonos están agotados por ahora.", tipo: .aviso)
                }
            }
            ForEach(modelo.abonos) { (abono: Abono) in
                if usaV4 {
                    V4AbonoTarjeta(
                        abono: abono,
                        seleccionado: abono.id == modelo.elegido?.id,
                        alTocar: {
                            Haptica.toque(.light)
                            modelo.elegir(abono)
                        }
                    )
                } else {
                    AbonoTarjeta(
                        abono: abono,
                        seleccionado: abono.id == modelo.elegido?.id,
                        alTocar: {
                            Haptica.toque(.light)
                            modelo.elegir(abono)
                        }
                    )
                }
            }
        }
    }

    @ViewBuilder
    private var detalleYOpciones: some View {
        if let elegido = modelo.elegido {
            // Con un solo abono a la venta su tarjeta de arriba ya dice el nombre: no se repite como título del detalle (captura a-la-venta).
            let conNombre: Bool = modelo.abonos.count > 1 || (elegido.beneficios.isEmpty && elegido.eventos.isEmpty)
            if usaV4 {
                V4AbonoDetalle(abono: elegido, conNombre: conNombre)
                V4AbonosOpciones(modelo: modelo)
            } else {
                AbonoDetalleTarjeta(abono: elegido, conNombre: conNombre)
                AbonosOpciones(modelo: modelo)
            }
        }
    }

    // MARK: Acciones

    private func recargar() async {
        async let venta: Void = modelo.cargar(api: sesion.comprador)
        async let mis: Void = modelo.cargarMisAbonos(api: sesion.comprador)
        await venta
        await mis
    }

    private func recargarDeCero() async {
        async let venta: Void = modelo.cargar(api: sesion.comprador, forzar: true)
        async let mis: Void = modelo.cargarMisAbonos(api: sesion.comprador)
        await venta
        await mis
    }

    private func recargarMis() {
        Task { await modelo.cargarMisAbonos(api: sesion.comprador) }
    }

    private func comprar() {
        Task { await modelo.comprar(api: sesion.comprador) }
    }
}

// MARK: Fondo de la barra de pago

/// El fondo de la barra fija: a todo el ancho, con la columna del botón centrada (640 pt) y una línea arriba.
private struct AbonosFondoBarra: ViewModifier {
    @Environment(\.piel) private var piel

    func body(content: Content) -> some View {
        content
            .compradorAnchoLegible(Adaptable.anchoForma)
            .padding(.horizontal, Esp.margen)
            .padding(.top, 10)
            .padding(.bottom, Esp.s)
            .frame(maxWidth: .infinity)
            .background(piel.superficie.ignoresSafeArea(edges: .bottom))
            .overlay(alignment: .top) { Rectangle().fill(piel.borde).frame(height: 1) }
    }
}

// MARK: Tarjeta de un abono

/// Un abono a la venta. Se toca para elegirlo; uno agotado se ve apagado y no se puede elegir.
struct AbonoTarjeta: View {
    @Environment(\.piel) private var piel

    let abono: Abono
    let seleccionado: Bool
    let alTocar: () -> Void

    private var detalleDeFechas: String? {
        var partes: [String] = []
        if let rango = Abonos.rangoDeTemporada(empieza: abono.empieza, termina: abono.termina) { partes.append(rango) }
        if let sede = abono.sede { partes.append(sede) }
        return partes.isEmpty ? nil : partes.joined(separator: " · ")
    }

    var body: some View {
        Button(action: alTocar) {
            HStack(alignment: .top, spacing: Esp.m) {
                VStack(alignment: .leading, spacing: 6) {
                    Text(abono.nombre)
                        .font(Tipo.cuerpoNegrita)
                        .foregroundStyle(abono.agotado ? piel.tintaSuave : piel.tinta)
                        .lineLimit(3)
                        .multilineTextAlignment(.leading)
                    if let temporada = abono.temporada {
                        Text(temporada)
                            .font(Tipo.secundarioSemi)
                            .foregroundStyle(piel.acento)
                    }
                    if let fechas = detalleDeFechas {
                        Text(fechas)
                            .font(Tipo.secundario)
                            .foregroundStyle(piel.tintaSuave)
                            .multilineTextAlignment(.leading)
                    }
                    if let descripcion = abono.descripcion {
                        Text(descripcion)
                            .font(Tipo.secundario)
                            .foregroundStyle(piel.tintaSuave)
                            .lineLimit(3)
                            .multilineTextAlignment(.leading)
                    }
                    HStack(alignment: .firstTextBaseline, spacing: 6) {
                        Text(Formato.precio(abono.precio))
                            .font(Tipografia.cifra(22))
                            .foregroundStyle(abono.agotado ? piel.tintaSuave : piel.tinta)
                        Text("por abono")
                            .font(Tipo.etiqueta)
                            .foregroundStyle(piel.tintaSuave)
                    }
                    // Sin «Incluye 0 eventos»: si el API no trae cuántos eventos son, no se dice (COMP-R4-06).
                    if let eventos = Abonos.textoEventosSiHay(abono.numEventos) {
                        Text(eventos)
                            .font(Tipo.etiqueta)
                            .foregroundStyle(piel.tintaSuave)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                indicador
            }
            .tarjeta(piel)
            .overlay(
                RoundedRectangle(cornerRadius: Radio.tarjeta, style: .continuous)
                    .stroke(piel.acento, lineWidth: seleccionado ? 2 : 0)
            )
            .contentShape(RoundedRectangle(cornerRadius: Radio.tarjeta, style: .continuous))
        }
        .buttonStyle(EstiloPresionado())
        .disabled(abono.agotado)
        // Agotado se apaga con el color del texto y su etiqueta, no bajando la opacidad de toda la tarjeta (el texto y la
        // etiqueta «Agotado» no llegaban a 4.5:1, COMP-R5-01).
        .accessibilityElement(children: .combine)
        .accessibilityLabel(etiquetaHablada)
        .accessibilityHint(abono.agotado ? "" : "Toca para elegir este abono")
        .accessibilityAddTraits(seleccionado ? AccessibilityTraits([.isSelected, .isButton]) : AccessibilityTraits.isButton)
    }

    @ViewBuilder
    private var indicador: some View {
        if abono.agotado {
            InsigniaLegible(texto: "Agotado", hex: piel.hex.peligro, tamano: 12)
        } else {
            IconoBT(seleccionado ? "checkmark.circle.fill" : "circle", tam: 26)
                .font(.system(size: 24, weight: .semibold))
                .foregroundStyle(seleccionado ? piel.acento : piel.borde)
                .accessibilityHidden(true)
        }
    }

    /// Lo que lee VoiceOver: nombre, temporada, precio, eventos y si está agotado o elegido.
    private var etiquetaHablada: String {
        var partes: [String] = [abono.nombre]
        if let temporada = abono.temporada { partes.append(temporada) }
        partes.append("\(Formato.precio(abono.precio)) por abono")
        if let eventos = Abonos.textoEventosSiHay(abono.numEventos) { partes.append(eventos) }
        if abono.agotado { partes.append("Agotado") } else if seleccionado { partes.append("Elegido") }
        return partes.joined(separator: ". ")
    }
}

// MARK: Detalle del abono elegido

/// Qué incluye el abono y a qué eventos da entrada.
struct AbonoDetalleTarjeta: View {
    @Environment(\.piel) private var piel

    let abono: Abono
    /// El nombre del abono como título del detalle (con varios abonos a la venta); sin él, el detalle sigue a la tarjeta elegida.
    var conNombre = true

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            if conNombre {
                Text(abono.nombre)
                    .font(Tipo.subtitulo)
                    .foregroundStyle(piel.tinta)
                    .accessibilityAddTraits(.isHeader)
            }
            if !abono.beneficios.isEmpty {
                VStack(alignment: .leading, spacing: 8) {
                    EtiquetaDeSeccionAbono(texto: "Incluye")
                    ForEach(0..<abono.beneficios.count, id: \.self) { (i: Int) in
                        HStack(alignment: .top, spacing: 10) {
                            IconoBT("checkmark.circle.fill", tam: 18)
                                .font(.system(size: 16, weight: .semibold))
                                .foregroundStyle(piel.exito)
                                .padding(.top, 2)
                                .accessibilityHidden(true)
                            Text(abono.beneficios[i])
                                .font(Tipo.cuerpo)
                                .foregroundStyle(piel.tinta)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                    }
                }
            }
            if !abono.eventos.isEmpty {
                VStack(alignment: .leading, spacing: 10) {
                    EtiquetaDeSeccionAbono(texto: "Eventos del abono")
                    ForEach(0..<abono.eventos.count, id: \.self) { (i: Int) in
                        let evento: AbonoEvento = abono.eventos[i]
                        VStack(alignment: .leading, spacing: 2) {
                            Text(evento.titulo)
                                .font(Tipo.cuerpoSemi)
                                .foregroundStyle(piel.tinta)
                                .fixedSize(horizontal: false, vertical: true)
                            if evento.empieza != nil {
                                Text(Formato.fechaEvento(evento.empieza))
                                    .font(Tipo.secundario)
                                    .foregroundStyle(piel.tintaSuave)
                            }
                        }
                        .accessibilityElement(children: .combine)
                    }
                    if let faltan = Abonos.textoEventosFaltan(total: abono.numEventos, mostrados: abono.eventos.count) {
                        Text(faltan)
                            .font(Tipo.secundarioSemi)
                            .foregroundStyle(piel.tintaSuave)
                    }
                }
            }
        }
        .tarjeta(piel)
    }
}

/// El título pequeño de una parte de una tarjeta («Incluye», «¿Cuántos abonos?»).
struct EtiquetaDeSeccionAbono: View {
    @Environment(\.piel) private var piel

    let texto: String

    var body: some View {
        Text(texto)
            .font(Tipo.etiquetaNegrita)
            .foregroundStyle(piel.tintaSuave)
            .accessibilityAddTraits(.isHeader)
    }
}

// MARK: Cantidad y método de pago

/// «¿Cuántos abonos?» y «¿Cómo pagas?».
struct AbonosOpciones: View {
    @Environment(\.piel) private var piel

    let modelo: AbonosModelo

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            VStack(alignment: .leading, spacing: 10) {
                EtiquetaDeSeccionAbono(texto: "¿Cuántos abonos?")
                cantidad
            }
            VStack(alignment: .leading, spacing: 10) {
                EtiquetaDeSeccionAbono(texto: "¿Cómo pagas?")
                ForEach(0..<modelo.metodos.count, id: \.self) { (i: Int) in
                    let metodo: String = modelo.metodos[i]
                    AbonoMetodoFila(
                        metodo: metodo,
                        elegido: metodo == modelo.metodo,
                        alTocar: {
                            Haptica.toque(.light)
                            modelo.elegirMetodo(metodo)
                        }
                    )
                }
            }
        }
        .tarjeta(piel)
    }

    private var cantidad: some View {
        HStack(spacing: Esp.m) {
            boton(icono: "minus", etiqueta: "Quitar un abono", activo: modelo.puedeQuitar) {
                modelo.cambiarCantidad(-1)
            }
            Text(Abonos.textoCantidad(modelo.cantidad))
                .font(Tipo.cuerpoNegrita)
                .foregroundStyle(piel.tinta)
                .monospacedDigit()
                .frame(maxWidth: .infinity)
                .accessibilityLabel("Cantidad: \(Abonos.textoCantidad(modelo.cantidad))")
            boton(icono: "plus", etiqueta: "Agregar un abono", activo: modelo.puedeAgregar) {
                modelo.cambiarCantidad(1)
            }
        }
    }

    private func boton(icono: String, etiqueta: String, activo: Bool, accion: @escaping () -> Void) -> some View {
        Button {
            Haptica.toque(.light)
            accion()
        } label: {
            IconoBT(icono, tam: 20)
                .font(.system(size: 18, weight: .bold))
                .foregroundStyle(activo ? piel.acento : piel.tintaSuave)
                .frame(width: Alto.toque, height: Alto.toque)
                .background(piel.fondo, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                .overlay(
                    RoundedRectangle(cornerRadius: 12, style: .continuous).stroke(piel.borde, lineWidth: 1)
                )
        }
        .buttonStyle(.plain)
        .disabled(!activo)
        .opacity(activo ? 1 : 0.5)
        .accessibilityLabel(etiqueta)
    }
}

/// Una forma de pago: toda la fila se toca; el círculo dice cuál está elegida.
struct AbonoMetodoFila: View {
    @Environment(\.piel) private var piel

    let metodo: String
    let elegido: Bool
    let alTocar: () -> Void

    private var icono: String {
        switch metodo.uppercased() {
        case "SPEI": return "building.columns.fill"
        case "OXXO": return "storefront.fill"
        default: return "creditcard.fill"
        }
    }

    var body: some View {
        Button(action: alTocar) {
            HStack(spacing: 12) {
                IconoBT(icono, tam: 20)
                    .font(.system(size: 18, weight: .semibold))
                    .foregroundStyle(piel.acento)
                    .frame(width: 28)
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 2) {
                    Text(Abonos.etiquetaMetodo(metodo))
                        .font(Tipo.cuerpoSemi)
                        .foregroundStyle(piel.tinta)
                        .multilineTextAlignment(.leading)
                    let detalle: String = Abonos.detalleMetodo(metodo)
                    if !detalle.isEmpty {
                        Text(detalle)
                            .font(Tipo.etiqueta)
                            .foregroundStyle(piel.tintaSuave)
                            .multilineTextAlignment(.leading)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                IconoBT(elegido ? "largecircle.fill.circle" : "circle", tam: 24)
                    .font(.system(size: 22, weight: .semibold))
                    .foregroundStyle(elegido ? piel.acento : piel.borde)
                    .accessibilityHidden(true)
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 10)
            .frame(maxWidth: .infinity, minHeight: Alto.fila, alignment: .leading)
            .background(piel.fondo, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: 12, style: .continuous)
                    .stroke(elegido ? piel.acento : piel.borde, lineWidth: elegido ? 2 : 1)
            )
            .contentShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(elegido ? AccessibilityTraits([.isSelected, .isButton]) : AccessibilityTraits.isButton)
    }
}

// MARK: Barra de pago

/// El total y el botón «Pagar». Se usa fija abajo (teléfono), dentro de una tarjeta (iPad) o al final del contenido.
struct AbonosBarraPago: View {
    @Environment(\.piel) private var piel

    let modelo: AbonosModelo
    let comprar: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .firstTextBaseline) {
                    etiquetaTotal
                    Spacer(minLength: Esp.s)
                    montoTotal
                }
                VStack(alignment: .leading, spacing: Esp.mini) {
                    etiquetaTotal
                    montoTotal
                }
            }
            .accessibilityElement(children: .combine)
            if let error = modelo.errorCompra {
                Text(error)
                    .font(Tipo.secundario)
                    .foregroundStyle(piel.peligroTexto)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityAddTraits(.updatesFrequently)
            }
            BotonPrincipal(
                titulo: "Pagar \(Formato.precio(modelo.total))",
                icono: "lock.fill",
                cargando: modelo.comprando,
                accion: comprar
            )
            .disabled(modelo.comprando)
        }
    }

    private var etiquetaTotal: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text("Total")
                .font(Tipografia.texto(15, .semibold))
                .foregroundStyle(piel.tintaSuave)
            Text(Abonos.textoCantidad(modelo.cantidad))
                .font(Tipo.etiqueta)
                .foregroundStyle(piel.tintaSuave)
        }
    }

    private var montoTotal: some View {
        Text(Formato.precio(modelo.total))
            .font(Tipografia.cifra(24))
            .foregroundStyle(piel.acento)
            .fixedSize(horizontal: false, vertical: true)
    }
}

// MARK: Mis abonos

/// La pestaña «Mis abonos»: los abonos que ya se pagaron.
struct AbonosMisAbonos: View {
    @Environment(\.piel) private var piel
    // Opcional: sin `CompradorNavegacion` (hojas, vistas previas) el botón «Ver cartelera» simplemente no sale.
    @Environment(CompradorNavegacion.self) private var nav: CompradorNavegacion?

    let modelo: AbonosModelo
    let dosColumnas: Bool
    /// Las tarjetas y los estados en sistema v4 (teléfono vertical).
    var v4 = false
    let recargar: () -> Void

    private var cuantosAbonos: Int {
        modelo.misAbonos?.count ?? 0
    }

    /// Un solo abono en un panel ancho: una columna (COMP-R7-02), no la tarjeta a media pantalla.
    private var columnas: [GridItem] {
        let cuantas: Int = AbonosRonda8.columnas(abonos: cuantosAbonos, dosColumnas: dosColumnas)
        return Array(repeating: GridItem(.flexible(), spacing: Esp.m, alignment: .top), count: cuantas)
    }

    /// «Ver cartelera» de cada abono: deja Inicio abierto. `nil` si no hay `CompradorNavegacion` en el entorno.
    private var irACartelera: (() -> Void)? {
        guard let nav else { return nil }
        return { nav.pestana = .inicio }
    }

    @ViewBuilder
    var body: some View {
        if let lista = modelo.misAbonos {
            if lista.isEmpty {
                if v4 {
                    V4EstadoPantalla(
                        clave: "abonos", glifo: "ticket", color: V4Modulos.turquesa,
                        titulo: "Todavía no tienes abonos",
                        detalle: "Cuando pagues uno, aparece aquí.",
                        accionTitulo: "Ver abonos a la venta"
                    ) {
                        modelo.pestana = .aLaVenta
                    }
                } else {
                    EstadoVacioView(
                        icono: "ticket.fill",
                        titulo: "Todavía no tienes abonos",
                        detalle: "Cuando pagues uno, aparece aquí.",
                        color: BtAccion.marca,
                        accionTitulo: "Ver abonos a la venta"
                    ) {
                        modelo.pestana = .aLaVenta
                    }
                }
            } else {
                VStack(alignment: .leading, spacing: v4 ? V4Espacio.s3 : 12) {
                    if let error = modelo.errorMis {
                        if v4 {
                            V4LineaSinSenal(texto: error.esSinSenal ? "Sin señal. Esto puede no estar al día." : "No se pudo actualizar.")
                        } else {
                            BannerAviso(
                                texto: error.esSinSenal ? "Sin señal. Esto puede no estar al día." : "No se pudo actualizar.",
                                tipo: .aviso
                            )
                        }
                    }
                    LazyVGrid(columns: columnas, alignment: .leading, spacing: v4 ? V4Espacio.s3 : Esp.m) {
                        ForEach(lista) { (compra: AbonoComprado) in
                            if v4 {
                                V4AbonoComprado(
                                    compra: compra,
                                    eventos: AbonosRonda8.eventos(de: compra, catalogo: modelo.abonos),
                                    verCartelera: irACartelera
                                )
                            } else {
                                AbonoCompradoTarjeta(
                                    compra: compra,
                                    eventos: AbonosRonda8.eventos(de: compra, catalogo: modelo.abonos),
                                    verCartelera: irACartelera
                                )
                            }
                        }
                    }
                    .frame(
                        maxWidth: AbonosRonda8.anchoMaximoDeLista(abonos: lista.count, dosColumnas: dosColumnas),
                        alignment: .leading
                    )
                }
            }
        } else if let error = modelo.errorMis {
            if v4 {
                V4EstadoError(
                    mensaje: error.esSinSenal ? "Revisa tu conexión e inténtalo otra vez." : "No pudimos cargar tus abonos.",
                    sinSenal: error.esSinSenal,
                    reintentar: recargar
                )
            } else {
                EstadoErrorView(
                    mensaje: error.esSinSenal ? "Revisa tu conexión e inténtalo otra vez." : "No pudimos cargar tus abonos.",
                    sinSenal: error.esSinSenal,
                    reintentar: recargar
                )
            }
        } else {
            if v4 { V4EsqueletoLista(filas: 2, alto: 220) } else { EsqueletoLista(filas: 2, alto: 130) }
        }
    }
}

/// Un abono ya pagado.
struct AbonoCompradoTarjeta: View {
    @Environment(\.piel) private var piel

    let compra: AbonoComprado
    /// Los eventos que cubre el abono (salen del catálogo a la venta; «Mis abonos» del API no los trae). Vacío = no se enseña.
    var eventos: [AbonoEvento] = []
    /// «Ver cartelera»: lleva a Inicio. `nil` = no hay botón.
    var verCartelera: (() -> Void)? = nil

    private var cantidadYTemporada: String {
        var texto: String = Abonos.textoCantidad(compra.cantidad)
        if let temporada = compra.temporada { texto += " · \(temporada)" }
        return texto
    }

    private var fechasYSede: String? {
        var partes: [String] = []
        if let rango = Abonos.rangoDeTemporada(empieza: compra.empieza, termina: compra.termina) { partes.append(rango) }
        if let sede = compra.sede { partes.append(sede) }
        return partes.isEmpty ? nil : partes.joined(separator: " · ")
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(compra.nombre)
                .font(Tipo.cuerpoNegrita)
                .foregroundStyle(piel.tinta)
                .lineLimit(3)
            Text(cantidadYTemporada)
                .font(Tipo.secundarioSemi)
                .foregroundStyle(piel.acento)
            if let fechas = fechasYSede {
                Text(fechas)
                    .font(Tipo.secundario)
                    .foregroundStyle(piel.tintaSuave)
            }
            EtiquetaValorBT {
                Text("Total pagado")
                    .font(Tipo.secundario)
                    .foregroundStyle(piel.tintaSuave)
            } valor: {
                Text(Formato.precio(compra.total))
                    .font(Tipografia.cifra(20))
                    .foregroundStyle(piel.tinta)
            }
            if let fecha = Abonos.fechaDeCompra(compra.comprado) {
                Text("Comprado el \(fecha)")
                    .font(Tipo.secundario)
                    .foregroundStyle(piel.tintaSuave)
            }
            if !eventos.isEmpty { listaDeEventos }
            if let verCartelera {
                BotonSecundario(titulo: "Ver cartelera", icono: "ticket.fill") { verCartelera() }
                    .accessibilityIdentifier("abonos.ver-cartelera")
            }
        }
        .tarjeta(piel)
    }

    /// Los eventos del abono con su fecha: la tarjeta deja de ser solo un recibo (COMP-R4-06).
    private var listaDeEventos: some View {
        let visibles: Int = min(eventos.count, AbonosRonda8.eventosVisibles)
        return VStack(alignment: .leading, spacing: 10) {
            Rectangle().fill(piel.borde).frame(height: 1)
            EtiquetaDeSeccionAbono(texto: "Eventos del abono")
            ForEach(0..<visibles, id: \.self) { (i: Int) in
                let evento: AbonoEvento = eventos[i]
                VStack(alignment: .leading, spacing: 2) {
                    Text(evento.titulo)
                        .font(Tipo.cuerpoSemi)
                        .foregroundStyle(piel.tinta)
                        .fixedSize(horizontal: false, vertical: true)
                    if evento.empieza != nil {
                        Text(Formato.fechaEvento(evento.empieza))
                            .font(Tipo.secundario)
                            .foregroundStyle(piel.tintaSuave)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityElement(children: .combine)
            }
            if eventos.count > visibles {
                Text("y \(eventos.count - visibles) más")
                    .font(Tipo.secundarioSemi)
                    .foregroundStyle(piel.tintaSuave)
            }
        }
    }
}
