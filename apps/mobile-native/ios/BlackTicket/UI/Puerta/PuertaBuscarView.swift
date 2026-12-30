import SwiftUI

/// Pestaña BUSCAR: cuando el QR no se puede leer (pantalla rota, sin batería, boleto impreso).
/// Se busca por nombre, correo o código; al tocar un boleto se abre una hoja con sus datos y el botón
/// «Dejar pasar», que pide escribir el nombre del titular. El servidor decide: el resultado se ve igual
/// que al escanear (verde o rojo).
///
/// Con el teclado abierto (PU-11) la barra de pestañas se esconde (ya lo hace el marco) y la cabecera se reduce a una
/// línea con el modo, para que el campo y al menos tres resultados se vean a la vez, también con letra grande y con el
/// teléfono acostado.
///
/// Identificadores accesibles estables (PU-13, para las capturas): `puerta.buscar.campo`, `puerta.buscar.ayuda`,
/// `puerta.buscar.sinResultados`, `puerta.buscar.resultado.<código>`, y en la hoja `puerta.admision.hoja`,
/// `puerta.admision.titular`, `puerta.admision.nombre`, `puerta.admision.identificacion`, `puerta.admision.dejarPasar`
/// (o `puerta.admision.noPasa` si el boleto no puede pasar ahora) y `puerta.admision.cancelar`.
@MainActor
struct PuertaBuscarView: View {
    let modelo: PuertaModelo
    @Environment(\.piel) var piel
    @Environment(\.verticalSizeClass) var altoClase
    @Environment(\.dynamicTypeSize) var tamanoDeLetra
    @State var tecladoAbierto = false

    /// Con el teléfono acostado o con letra grande no cabe cabecera + campo + resultados en una pantalla: todo vive en UN solo
    /// desplazamiento que arranca arriba, con aire arriba (PU3-12 / PU3-15: antes la columna se desbordaba hacia arriba y el
    /// título quedaba a ~9 pt del borde).
    private var usaScrollUnico: Bool {
        modelo.eventoId != nil && (altoClase == .compact || Adaptable.esLetraGrande(tamanoDeLetra))
    }

    private var idBusqueda: String {
        "\(modelo.eventoId ?? "-")|\(modelo.consulta)"
    }

    private var hojaAdmision: Binding<PuertaBoletoBuscado?> {
        Binding<PuertaBoletoBuscado?>(
            get: { modelo.porAdmitir },
            set: { (nuevo: PuertaBoletoBuscado?) in
                if nuevo == nil { modelo.cancelarAdmision() }
            }
        )
    }

    var body: some View {
        NavigationStack {
            Group {
                if usaScrollUnico {
                    ScrollView {
                        VStack(spacing: 0) {
                            cabeceraDeBuscar
                            CampoBusquedaPuerta(modelo: modelo)
                            resultados(conScroll: false)
                        }
                        // PU7-06: aire bajo lo último del desplazamiento (el texto de ayuda no queda pegado al borde).
                        .padding(.bottom, EstadoVacioPuertaR9.aireAbajoDelDesplazamiento)
                    }
                    .scrollBounceBehavior(.basedOnSize)
                    .scrollDismissesKeyboard(.interactively)
                } else {
                    VStack(spacing: 0) {
                        cabeceraDeBuscar
                        if modelo.eventoId == nil {
                            ScrollView { ListaFuncionesPuertaView(modelo: modelo, conTitulo: false) }
                        } else {
                            CampoBusquedaPuerta(modelo: modelo)
                            resultados(conScroll: true)
                        }
                    }
                }
            }
            .columnaPuerta()
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
            .background(piel.fondo.ignoresSafeArea())
            .toolbar(.hidden, for: .navigationBar)
        }
        .siguiendoTeclado($tecladoAbierto)
        .task(id: idBusqueda) { await esperarYBuscar() }
        .sheet(item: hojaAdmision) { (boleto: PuertaBoletoBuscado) in
            HojaAdmisionPuertaView(modelo: modelo, boleto: boleto)
        }
    }

    // MARK: Cabecera

    /// La cabecera con su aire arriba. Con el teclado abierto solo queda el modo (en una línea).
    @ViewBuilder private var cabeceraDeBuscar: some View {
        if tecladoAbierto && modelo.eventoId != nil {
            BandaModoPuerta(modo: modelo.modo, compacta: true)
                .padding(.horizontal, Esp.margen)
                .padding(.top, altoClase == .compact ? Esp.m : Esp.s)
                .padding(.bottom, Esp.s)
        } else {
            CabeceraPuerta(titulo: "Buscar", modelo: modelo, conModo: true)
        }
    }

    // MARK: Resultados

    /// `conScroll`: con el desplazamiento único (teléfono acostado o letra grande) la lista no lleva el suyo.
    @ViewBuilder private func resultados(conScroll: Bool) -> some View {
        if let estado = modelo.busqueda {
            switch estado {
            case .inicial, .cargando:
                EstadoCargandoPuertaView(texto: "Buscando…")
                Spacer(minLength: 0)
            case .fallo(let mensaje, let sinSenal):
                EstadoErrorPuertaView(mensaje: mensaje, sinSenal: sinSenal, reintentar: {
                    Task { await modelo.buscar() }
                })
                Spacer(minLength: 0)
            case .listo(let lista):
                listaDeBoletos(lista, conScroll: conScroll)
            }
        } else {
            ayudaInicial
            Spacer(minLength: 0)
        }
    }

    private var ayudaInicial: some View {
        let faltan = modelo.consultaLimpia.count == 1
        return EstadoVacioPuertaView(
            icono: "magnifyingglass",
            titulo: faltan ? "Escribe una letra más" : "Busca un boleto",
            detalle: "Escribe al menos 2 letras del nombre, el correo o el código del boleto.",
            modulo: "buscar"
        )
        .accessibilityIdentifier("puerta.buscar.ayuda")
    }

    @ViewBuilder private func listaDeBoletos(_ lista: [PuertaBoletoBuscado], conScroll: Bool) -> some View {
        if lista.isEmpty {
            EstadoVacioPuertaView(
                icono: "person.crop.circle.badge.questionmark",
                titulo: "No encontramos boletos",
                detalle: "Revisa cómo escribiste el nombre o prueba con el correo o el código.",
                modulo: "boletos"
            )
            .accessibilityIdentifier("puerta.buscar.sinResultados")
            Spacer(minLength: 0)
        } else if conScroll {
            ScrollView {
                filasDeBoletos(lista)
            }
            .scrollDismissesKeyboard(.interactively)
        } else {
            filasDeBoletos(lista)
        }
    }

    private func filasDeBoletos(_ lista: [PuertaBoletoBuscado]) -> some View {
        LazyVStack(spacing: 10) {
            if modelo.buscando {
                ProgressView().tint(piel.acento).padding(.vertical, 4)
            }
            ForEach(lista) { (boleto: PuertaBoletoBuscado) in
                FilaBoletoPuerta(boleto: boleto, alTocar: { modelo.pedirAdmision(boleto) })
            }
            if lista.count >= 20 {
                Text("Se muestran 20 resultados. Escribe más del nombre para afinar.")
                    .font(Tipografia.texto(16))
                    .foregroundStyle(piel.tintaSuave)
                    .multilineTextAlignment(.center)
                    .padding(.top, 6)
            }
        }
        .padding(.horizontal, 16)
        .padding(.bottom, 24)
    }

    // MARK: Espera antes de buscar

    /// Espera 450 ms tras la última letra; si la persona sigue escribiendo, esta tarea se cancela.
    private func esperarYBuscar() async {
        guard modelo.eventoId != nil else { return }
        if modelo.consultaLimpia.count >= 2 {
            try? await Task.sleep(nanoseconds: 450_000_000)
            if Task.isCancelled { return }
        }
        await modelo.buscar()
    }
}

// MARK: Campo de búsqueda

@MainActor
struct CampoBusquedaPuerta: View {
    let modelo: PuertaModelo
    @Environment(\.piel) var piel
    @FocusState var enfocado: Bool

    /// El MISMO texto de ayuda en toda letra (PU6-05: antes el de letra grande decía «Nombre o código», sin «correo»). Lo que
    /// evita que se corte con letra enorme es el tope de letra del campo (abajo), no acortar el texto.
    private var marcador: String { QuioscoPuerta.marcadorDeBusqueda }

    /// El marcador va con el color de la piel aclarado hasta 7:1 contra la superficie del campo (PU6-05: el gris por omisión
    /// daba 2.47:1).
    private var colorDelMarcador: Color {
        Color(hex: QuioscoPuerta.marcadorLegible(sobre: piel.hex.superficie))
    }

    private var texto: Binding<String> {
        Binding<String>(
            get: { modelo.consulta },
            set: { (nuevo: String) in modelo.consulta = nuevo }
        )
    }

    var body: some View {
        HStack(spacing: 10) {
            Image(systemName: "magnifyingglass")
                .font(.system(size: 18, weight: .semibold))
                .foregroundStyle(piel.v4.tx2)
                .accessibilityHidden(true)
            TextField("", text: texto, prompt: Text(marcador).foregroundStyle(colorDelMarcador))
                .focused($enfocado)
                .lineLimit(1)
                .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
                .accessibilityIdentifier("puerta.buscar.campo")
                .font(Tipografia.texto(18))
                .foregroundStyle(piel.tinta)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled(true)
                .submitLabel(.search)
                .onSubmit { enfocado = false }
                .accessibilityLabel("Buscar por nombre, correo o código")
            if !modelo.consulta.isEmpty {
                Button {
                    modelo.consulta = ""
                } label: {
                    Image(systemName: "xmark.circle.fill")
                        .font(.system(size: 22))
                        .foregroundStyle(piel.tintaSuave)
                        .frame(width: Alto.toque, height: Alto.toque)
                        .contentShape(Rectangle())
                }
                .accessibilityLabel("Borrar búsqueda")
            }
        }
        .padding(.horizontal, 14)
        .frame(minHeight: 56)
        .background(piel.superficie, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 14, style: .continuous)
                .stroke(enfocado ? piel.v4.goldText : piel.borde, lineWidth: enfocado ? 2 : 1)
        )
        .padding(.horizontal, 16)
        .padding(.bottom, 12)
    }
}

// MARK: Un boleto de la lista

@MainActor
struct FilaBoletoPuerta: View {
    let boleto: PuertaBoletoBuscado
    let alTocar: () -> Void
    @Environment(\.piel) var piel
    @Environment(\.dynamicTypeSize) var tamanoDeLetra

    private var letraGrande: Bool { Adaptable.esLetraGrande(tamanoDeLetra) }

    /// «Entró a las 8:42 p. m. por Puerta 2» / «Salió a las 9:10 p. m. por Puerta 1»; vacío si el servidor no lo manda.
    private var movimientos: [String] { MovimientosDeBoletoPuerta.renglones(de: boleto) }

    /// Lo que lee VoiceOver de la fila: nombre, código, lugar, estado y, si el servidor lo manda, cuándo entró o salió.
    private var etiquetaDeVoz: String {
        let base: String = "\(boleto.titular ?? "Sin nombre"). Código \(boleto.codigo). \(boleto.lugar). \(boleto.estadoLegible)."
        if movimientos.isEmpty { return base }
        return base + " " + MovimientosDeBoletoPuerta.paraVoz(de: boleto)
    }

    var body: some View {
        let c: V4Colores = piel.v4
        return Button(action: alTocar) {
            HStack(alignment: .top, spacing: 14) {
                if !letraGrande { V4PuertaIniciales(nombre: boleto.titular ?? "") }
                VStack(alignment: .leading, spacing: 3) {
                    // Primero quién es y cómo está (el estado queda al lado del nombre; con letra grande, debajo), luego dónde se sienta
                    // en UN renglón, lo que ya hizo en la puerta y el correo. El código va en la hoja.
                    HStack(alignment: .top, spacing: 10) {
                        Text(boleto.titular ?? "Sin nombre en el boleto")
                            .font(V4Taq.nombre(20))
                            .foregroundStyle(c.tx)
                            .multilineTextAlignment(.leading)
                            .lineLimit(2)
                            .frame(maxWidth: .infinity, alignment: .leading)
                        if !letraGrande {
                            EstadoBoletoPuerta(boleto: boleto)
                        }
                    }
                    if letraGrande {
                        EstadoBoletoPuerta(boleto: boleto)
                    }
                    if letraGrande {
                        // «Sección VIP · Fila VIP / Asiento 3»: parte por dato, sin «·» colgado.
                        TextoPorDatosPuerta(texto: boleto.lugar, lineasPorDato: 2)
                            .font(V4Taq.texto(16))
                            .foregroundStyle(c.tx2)
                    } else {
                        Text(boleto.lugar)
                            .font(V4Taq.texto(16))
                            .foregroundStyle(c.tx2)
                            .lineLimit(1)
                            .minimumScaleFactor(0.72)
                    }
                    // Lo que ya hizo en la puerta («Entró a las 20:42 por Puerta 2»): también separa a dos personas con el
                    // mismo nombre cuando el correo llega enmascarado.
                    ForEach(movimientos, id: \.self) { (renglon: String) in
                        Text(V4Hora.a24(renglon))
                            .font(V4Taq.texto(16, .semibold))
                            .foregroundStyle(c.tx)
                            .multilineTextAlignment(.leading)
                    }
                    if let correo = boleto.correo {
                        CorreoSinCortarPuerta(correo: correo)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 14)
            // Cada tarjeta mide lo que lleva: antes se igualaban a 150 pt y la que no trae lugar ni movimiento dejaba un hueco abajo.
            .frame(maxWidth: .infinity, minHeight: 76, alignment: .topLeading)
            .background(piel.superficie, in: RoundedRectangle(cornerRadius: V4Radio.lg, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: V4Radio.lg, style: .continuous).stroke(piel.borde, lineWidth: 1)
            )
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(etiquetaDeVoz)
        .accessibilityHint("Toca para ver los datos y dejar pasar")
        .accessibilityIdentifier("puerta.buscar.resultado.\(boleto.codigo)")
    }
}

/// Las iniciales de quien trae el boleto, en su círculo. No crecen con la letra del sistema: son un dibujo.
struct V4PuertaIniciales: View {
    @Environment(\.piel) private var piel
    let nombre: String

    var body: some View {
        let c: V4Colores = piel.v4
        Text(V4TaqIniciales.de(nombre))
            .font(Font.custom(V4Fuente.anchoBold, fixedSize: 16))
            .foregroundStyle(c.tx)
            .frame(width: 46, height: 46)
            .background(Circle().fill(c.bg2))
            .accessibilityHidden(true)
    }
}

/// El correo del buscador, que llega ENMASCARADO («a***@mail.com»): se enseña tal cual y sin cortarlo. En un renglón si cabe;
/// si no, partido en la «@» (nunca con «…» ni a media palabra) y a 16 pt como mínimo.
@MainActor
struct CorreoSinCortarPuerta: View {
    let correo: String
    @Environment(\.piel) var piel

    var body: some View {
        if let partes = PuertaFormatos.partirCorreo(correo) {
            ViewThatFits(in: .horizontal) {
                Text(correo)
                    .lineLimit(1)
                VStack(alignment: .leading, spacing: 0) {
                    Text(partes.local)
                    Text(partes.dominio)
                }
            }
            .font(Tipografia.texto(16))
            .foregroundStyle(piel.tintaSuave)
            .frame(maxWidth: .infinity, alignment: .leading)
        } else {
            Text(correo)
                .font(Tipografia.texto(16))
                .foregroundStyle(piel.tintaSuave)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

/// Estado del boleto en palabras (no solo color) para la lista y la hoja.
@MainActor
struct EstadoBoletoPuerta: View {
    let boleto: PuertaBoletoBuscado

    /// El color de marca de cada estado en 0xRRGGBB (el chip lo aclara hasta 7:1 contra SU fondo, PU6-06).
    private var colorHex: UInt32 {
        switch boleto.estado.uppercased() {
        case "SOLD": return 0x4ADE80
        case "USED": return 0xF2B54A
        case "RESOLD": return 0x7FC4FF
        default: return 0xFF6B6B
        }
    }

    var body: some View {
        ChipEstadoPuerta(texto: boleto.estadoLegible, colorHex: colorHex)
    }
}

// MARK: Hoja para dejar pasar

/// Datos del boleto y confirmación del nombre. El nombre del titular ya viene puesto (se corrige solo si su
/// identificación lo escribe distinto) y «Dejar pasar» se activa al marcar «Vi su identificación». Un boleto que no
/// puede pasar en el modo de ahora (ya entró, revendido, todavía no entra) lleva el botón en rojo y apagado, nunca verde.
@MainActor
struct HojaAdmisionPuertaView: View {
    let modelo: PuertaModelo
    let boleto: PuertaBoletoBuscado
    @Environment(\.piel) var piel
    @Environment(\.dynamicTypeSize) var tamanoDeLetra
    @State var nombre: String
    @State var identificacionVista = false
    /// Alto del contenido y del pie, medido: la hoja del teléfono se ajusta a él (PU3-03).
    @State private var altoMedido: CGFloat = 520
    /// Teléfono acostado: «Cancelar» y «Dejar pasar» van lado a lado para que el pie fijo no se coma la hoja (PU4-01).
    @Environment(\.verticalSizeClass) private var claseVertical
    /// El campo del nombre vive en el pie fijo solo si el boleto no trae nombre (sin él no se puede pasar).
    private let nombreEnPie: Bool

    init(modelo: PuertaModelo, boleto: PuertaBoletoBuscado) {
        self.modelo = modelo
        self.boleto = boleto
        self._nombre = State(initialValue: boleto.nombreParaConfirmar)
        self.nombreEnPie = PuertaAdmisionReglas.nombreVaEnElPie(nombreInicial: boleto.nombreParaConfirmar)
    }

    /// Qué falta para poder dejar pasar (PU4-01): se dice en una línea junto al botón apagado.
    private var motivoApagado: String? {
        PuertaAdmisionReglas.motivoApagado(
            puedePasar: puedePasar,
            puedeConfirmar: boleto.puedeConfirmar,
            identificacionVista: identificacionVista,
            nombre: nombre,
            enviando: modelo.admitiendo
        )
    }

    private var puedePasar: Bool { boleto.puedePasar(modo: modelo.modo) }

    private var puedeEnviar: Bool {
        boleto.puedeConfirmar
            && puedePasar
            && identificacionVista
            && !modelo.admitiendo
            && !nombre.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    private var nombreBinding: Binding<String> {
        Binding<String>(
            get: { nombre },
            set: { (nuevo: String) in nombre = nuevo }
        )
    }

    /// El cuerpo se desplaza y el pie (Dejar pasar / Cancelar) queda fijo debajo, SIEMPRE a la vista: el cuerpo reserva
    /// el alto del pie porque no están encimados, sino uno sobre otro (PU3-03). En iPad la hoja tiene alto fijo del
    /// sistema: lo que no cabe se desplaza y «Cancelar» sigue ahí. En el teléfono la hoja mide su contenido (con `.large`
    /// por si la letra es enorme): «ya entró» no deja medio teléfono vacío.
    var body: some View {
        VStack(spacing: 0) {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    encabezado
                    // PU5-01: la razón («Este boleto ya entró. Para registrar su salida cambia a Salida.») va ARRIBA de la
                    // tabla de datos: al final del desplazamiento se cortaba con letra grande y con el teléfono acostado.
                    avisos
                    datos
                    if boleto.puedeConfirmar {
                        confirmacion
                    }
                }
                .padding(.horizontal, 20)
                .padding(.top, 20)
                // Aire al pie para que el degradado no tape lo último del cuerpo.
                .padding(.bottom, Esp.l + Esp.s)
                .frame(maxWidth: 560)
                .frame(maxWidth: .infinity)
                .background(medidorDeAlto)
            }
            .scrollBounceBehavior(.basedOnSize)
            .scrollDismissesKeyboard(.interactively)
            .overlay(alignment: .bottom) {
                // PU6-11: el cuerpo termina sobre el pie fijo con un degradado: lo que sigue desplazándose se desvanece en vez
                // de quedar cortado a media línea contra la barra.
                LinearGradient(
                    colors: [piel.fondo.opacity(0), piel.fondo],
                    startPoint: .top,
                    endPoint: .bottom
                )
                .frame(height: 28)
                .allowsHitTesting(false)
                .accessibilityHidden(true)
            }
            // PU7-02/03: el pie se acomoda ANTES que el cuerpo desplazable. Con letra grande el reparto proporcional lo
            // apretaba: «Vi su identi…» truncado y «Dejar pasar» con el texto fuera del relleno.
            pie
                .layoutPriority(HojaAdmisionR9.prioridadDelPie)
        }
        // PU7-09: la hoja dibuja con la letra acotada al tope de las barras (1.35×): con letra máxima el nombre y la razón roja
        // de «Ya entró» llenaban la pantalla y la razón quedaba bajo el degradado.
        .letraAcotada()
        .onPreferenceChange(AltoDeHojaAdmisionClave.self) { (alto: CGFloat) in
            if alto > 0 { altoMedido = alto }
        }
        .background(piel.fondo.ignoresSafeArea())
        .accessibilityIdentifier("puerta.admision.hoja")
        .presentationDetents(detentes)
        .presentationDragIndicator(.visible)
        .interactiveDismissDisabled(modelo.admitiendo)
    }

    /// La hoja mide su contenido; si no cabe cómoda (letra grande), va directo a pantalla casi completa (PU4-01).
    private var detentes: Set<PresentationDetent> {
        if PuertaAdmisionReglas.hojaAPantallaCompleta(altoMedido: altoMedido) { return [.large] }
        return [.height(PuertaAdmisionReglas.altoDeHoja(altoMedido: altoMedido)), .large]
    }

    /// Mide el alto de lo que lo lleva de fondo y lo suma al de los demás (`AltoDeHojaAdmisionClave`).
    private var medidorDeAlto: some View {
        GeometryReader { (geo: GeometryProxy) in
            Color.clear.preference(key: AltoDeHojaAdmisionClave.self, value: geo.size.height)
        }
    }

    /// Lo que no se desplaza (PU4-01): la casilla «Vi su identificación» (y el nombre si hay que escribirlo), la línea que
    /// dice qué falta, la acción principal y «Cancelar». Nada de lo que decide si se puede pasar queda bajo el pliegue.
    private var pie: some View {
        VStack(spacing: Esp.s) {
            if boleto.puedeConfirmar && puedePasar {
                if nombreEnPie {
                    campoNombre
                }
                FilaIdentificacionPuerta(marcada: $identificacionVista)
                lineaDeEstado
            }
            botonesDelPie
        }
        .padding(.horizontal, 20)
        .padding(.top, Esp.m - 4)
        .padding(.bottom, Esp.m)
        .frame(maxWidth: 560)
        .frame(maxWidth: .infinity)
        .background(piel.fondo.ignoresSafeArea(edges: .bottom))
        .overlay(alignment: .top) {
            Rectangle().fill(piel.borde).frame(height: 1)
        }
        .background(medidorDeAlto)
    }

    /// Qué falta («Marca «Vi su identificación»…») o «Listo»: SIEMPRE ocupa el mismo alto, el del motivo más largo. Antes la
    /// línea desaparecía al marcar la casilla y el pie se encogía ~24 pt: la casilla se movía bajo el dedo (PU5-03).
    private var lineaDeEstado: some View {
        ZStack(alignment: .topLeading) {
            Text(PuertaAdmisionReglas.textoMasLargo(nombreEnPie: nombreEnPie))
                .font(Tipografia.texto(16, .semibold))
                .multilineTextAlignment(.leading)
                .hidden()
                .accessibilityHidden(true)
            if let motivo = motivoApagado {
                Text(motivo)
                    .font(Tipografia.texto(16, .semibold))
                    .foregroundStyle(ColoresPuerta.letra(.ambar, piel))
                    .multilineTextAlignment(.leading)
                    .accessibilityIdentifier("puerta.admision.motivo")
            } else if puedeEnviar {
                Text(PuertaAdmisionReglas.listoParaPasar)
                    .font(Tipografia.texto(16, .semibold))
                    .foregroundStyle(ColoresPuerta.letra(.verde, piel))
                    .multilineTextAlignment(.leading)
                    .accessibilityIdentifier("puerta.admision.listo")
            }
        }
        .fixedSize(horizontal: false, vertical: true)
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    /// Lado a lado con el teléfono acostado y, con letra normal, cuando el boleto no puede pasar («Ya entró»: «Cambiar a Salida»
    /// y «Cancelar» no necesitan dos renglones y el pie baja ~64 pt, PU5-01); en cualquier otro caso, una sobre otra.
    @ViewBuilder private var botonesDelPie: some View {
        if PuertaAdmisionReglas.botonesLadoALado(
            telefonoAcostado: claseVertical == .compact,
            puedeConfirmar: boleto.puedeConfirmar,
            puedePasar: puedePasar,
            letraGrande: Adaptable.esLetraGrande(tamanoDeLetra)
        ) {
            HStack(spacing: Esp.s) {
                botonCancelar
                    .frame(maxWidth: 128)
                botonAdmision
            }
        } else {
            if boleto.puedeConfirmar {
                botonAdmision
            }
            botonCancelar
        }
    }

    private var botonCancelar: some View {
        V4Boton(titulo: "Cancelar", estilo: .secundario) {
            modelo.cancelarAdmision()
        }
        .disabled(modelo.admitiendo)
        .accessibilityIdentifier("puerta.admision.cancelar")
    }

    private var campoNombre: some View {
        CampoBT(
            titulo: "Nombre del titular",
            texto: nombreBinding,
            marcador: "Nombre completo",
            mayusculas: .words,
            corregir: false,
            tamano: 19
        )
        .accessibilityIdentifier("puerta.admision.nombre")
    }

    // MARK: Partes

    private var encabezado: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(boleto.titular ?? "Sin nombre en el boleto")
                .font(Tipografia.texto(28, .bold))
                .foregroundStyle(piel.tinta)
                .accessibilityAddTraits(.isHeader)
                .accessibilityIdentifier("puerta.admision.titular")
            codigoYEstado
            movimientosDelBoleto
        }
    }

    private var codigoDelBoleto: some View {
        // PU8-01: crece con la letra hasta el tope de las barras (`CodigoDeBoletoPuerta`), igual que en la fila de la lista.
        Text(boleto.codigo)
            .font(Tipografia.codigo(CodigoDeBoletoPuerta.puntos(escalaDeLetra: Adaptable.escalaDeLetra(tamanoDeLetra))))
            .foregroundStyle(piel.tintaSuave)
            .multilineTextAlignment(.leading)
            .fixedSize(horizontal: false, vertical: true)
    }

    /// El código y el chip de estado («Ya entró»). Con letra grande el chip baja a su PROPIA fila, debajo del código (antes se
    /// quedaba sin ancho y salía «Ya e…»); con letra normal van lado a lado si caben y, si no, uno sobre otro.
    @ViewBuilder private var codigoYEstado: some View {
        if EtiquetasDePuertaR8.chipEnSuPropiaFila(escalaDeLetra: Adaptable.escalaDeLetra(tamanoDeLetra)) {
            VStack(alignment: .leading, spacing: Esp.s) {
                codigoDelBoleto
                EstadoBoletoPuerta(boleto: boleto)
            }
        } else {
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 10) {
                    codigoDelBoleto
                    EstadoBoletoPuerta(boleto: boleto)
                }
                VStack(alignment: .leading, spacing: Esp.s) {
                    codigoDelBoleto
                    EstadoBoletoPuerta(boleto: boleto)
                }
            }
        }
    }

    /// Cuándo y por dónde entró o salió («Entró a las 8:42 p. m. por Puerta 2»). Un renglón por movimiento, con la tinta
    /// principal y 16 pt: el que está en la puerta lo necesita para decidir. Sin esos datos (un API anterior) no hay renglón.
    @ViewBuilder private var movimientosDelBoleto: some View {
        let renglones: [String] = MovimientosDeBoletoPuerta.renglones(de: boleto)
        if !renglones.isEmpty {
            VStack(alignment: .leading, spacing: Esp.mini) {
                ForEach(renglones, id: \.self) { (renglon: String) in
                    Text(V4Hora.a24(renglon))
                        .font(Tipografia.texto(16, .semibold))
                        .foregroundStyle(piel.tinta)
                        .multilineTextAlignment(.leading)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityElement(children: .combine)
            .accessibilityIdentifier("puerta.admision.movimientos")
        }
    }

    private var datos: some View {
        VStack(alignment: .leading, spacing: 8) {
            filaDato("Lugar", boleto.lugar)
            if let tipo = boleto.tipo { filaDato("Tipo", tipo) }
            if let correo = boleto.correo { filaDato("Correo", correo, esCorreo: true) }
            if let funcion = modelo.funcionActual { filaDato("Función", funcion.titulo) }
            filaDato("Modo", modelo.modo.etiqueta)
        }
        .tarjeta(piel)
    }

    /// Etiqueta y valor: en un renglón con letra normal; apilados con letra grande (nada se parte ni se corta).
    @ViewBuilder private func filaDato(_ titulo: String, _ valor: String, esCorreo: Bool = false) -> some View {
        if Adaptable.esLetraGrande(tamanoDeLetra) {
            VStack(alignment: .leading, spacing: Esp.mini) {
                Text(titulo)
                    .font(Tipografia.texto(16, .semibold))
                    .foregroundStyle(piel.tintaSuave)
                valorDeDato(valor, esCorreo: esCorreo)
            }
            .accessibilityElement(children: .combine)
        } else {
            HStack(alignment: .firstTextBaseline, spacing: 10) {
                Text(titulo)
                    .font(Tipografia.texto(16, .semibold))
                    .foregroundStyle(piel.tintaSuave)
                    .frame(width: 84, alignment: .leading)
                valorDeDato(valor, esCorreo: esCorreo)
            }
            .accessibilityElement(children: .combine)
        }
    }

    /// El valor de un dato. Un correo que no cabe en un renglón se parte en la «@» («ana.lopez» / «@correo.com»), nunca a
    /// media palabra (PU3-10).
    @ViewBuilder private func valorDeDato(_ valor: String, esCorreo: Bool) -> some View {
        if esCorreo, let partes = PuertaFormatos.partirCorreo(valor) {
            ViewThatFits(in: .horizontal) {
                Text(valor)
                    .lineLimit(1)
                VStack(alignment: .leading, spacing: 0) {
                    Text(partes.local)
                    Text(partes.dominio)
                }
            }
            .font(Tipografia.texto(16))
            .foregroundStyle(piel.tinta)
            .frame(maxWidth: .infinity, alignment: .leading)
        } else {
            Text(valor)
                .font(Tipografia.texto(16))
                .foregroundStyle(piel.tinta)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    @ViewBuilder private var avisos: some View {
        if let nota = boleto.nota {
            BannerAviso(texto: "Revisa antes de dejar pasar: \(nota)", tipo: .aviso, tamano: 16)
        }
        if !puedePasar {
            BannerAviso(texto: motivoDeBloqueo, tipo: .error, tamano: 16)
        }
        if !boleto.puedeConfirmar {
            BannerAviso(
                texto: "Este boleto no tiene nombre registrado, así que no se puede dejar pasar a mano. Escanea su QR.",
                tipo: .error,
                tamano: 16
            )
        }
        if let error = modelo.errorAdmision {
            BannerAviso(texto: error, tipo: .error, tamano: 16)
        }
    }

    /// Por qué este boleto no puede pasar ahora, en una frase.
    private var motivoDeBloqueo: String {
        switch boleto.estado.uppercased() {
        case "USED": return "Este boleto ya entró. Para registrar su salida cambia a Salida."
        case "SOLD": return "Este boleto todavía no entra. Para dejarlo pasar cambia a Entrada."
        case "RESOLD": return "Este boleto se revendió: el QR nuevo es de otra persona. No pasa."
        default: return "Este boleto no es válido para pasar."
        }
    }

    @ViewBuilder private var confirmacion: some View {
        if puedePasar {
            VStack(alignment: .leading, spacing: 12) {
                Text("Compara el nombre con su identificación y corrígelo solo si ahí aparece distinto.")
                    .font(Tipografia.texto(16))
                    .foregroundStyle(piel.tintaSuave)
                if !nombreEnPie {
                    campoNombre
                }
            }
        }
    }

    /// Verde de PASE (letra negra) cuando puede pasar; hueco liso con letra tenue mientras falta marcar algo (se ve apagado, y la
    /// línea de arriba dice qué falta); y borde ROJO cuando el boleto no puede pasar.
    @ViewBuilder private var botonAdmision: some View {
        if let sugerido = PuertaCambioDeModo.modoSugerido(boleto: boleto, modoActual: modelo.modo) {
            // PU4-04: la acción útil es cambiar de modo; un botón que no hace nada, en rojo, engañaba al dedo.
            Button {
                modelo.cambiarModo(sugerido)
            } label: {
                etiquetaBoton(
                    PuertaCambioDeModo.textoDelBoton(sugerido),
                    icono: sugerido == .salida ? "arrow.up.circle.fill" : "arrow.down.circle.fill",
                    fondo: ColoresPuerta.fondo(de: sugerido),
                    letra: ColoresPuerta.letra(de: sugerido)
                )
            }
            .buttonStyle(EstiloPresionado())
            .accessibilityLabel(PuertaCambioDeModo.textoDelBoton(sugerido))
            .accessibilityHint("Cambia la puerta a \(sugerido.etiqueta.lowercased()) para este boleto")
            .accessibilityIdentifier("puerta.admision.cambiarModo")
        } else if !puedePasar {
            // Revendido o no válido: no pasa en ningún modo. Etiqueta de estado, no un botón lleno.
            contenidoDeBoton(boleto.textoDelBoton(modo: modelo.modo), icono: "nosign")
            .foregroundStyle(piel.peligro)
            .frame(maxWidth: .infinity, minHeight: 64)
            .overlay(
                RoundedRectangle(cornerRadius: Radio.boton, style: .continuous)
                    .stroke(piel.peligro, lineWidth: 2)
            )
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(boleto.textoDelBoton(modo: modelo.modo))
            .accessibilityHint("Este boleto no puede pasar ahora")
            .accessibilityIdentifier("puerta.admision.noPasa")
        } else {
            Button {
                enviar()
            } label: {
                if modelo.admitiendo {
                    HStack(spacing: 10) {
                        ProgressView().tint(ColoresPuerta.letra(de: modelo.modo))
                        Text("Enviando…")
                            .font(Tipografia.texto(20, .bold))
                            .multilineTextAlignment(.center)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    .padding(.horizontal, EtiquetasDePuertaR8.paddingHorizontalDeBoton)
                    .padding(.vertical, Esp.s)
                    .foregroundStyle(ColoresPuerta.letra(de: modelo.modo))
                    .frame(maxWidth: .infinity, minHeight: 64)
                    .background(ColoresPuerta.fondo(de: modelo.modo), in: RoundedRectangle(cornerRadius: Radio.boton, style: .continuous))
                } else {
                    etiquetaBoton(
                        modelo.modo.textoDeAdmision,
                        icono: modelo.modo == .entrada ? "checkmark.circle.fill" : "arrow.up.circle.fill",
                        // Apagado se nota apagado (21-12-2026): hueco liso y letra tenue, como los botones del sistema; el verde (o el azul de
                        // Salida) con su letra solo cuando de verdad se puede dejar pasar. La razón va en la línea de arriba.
                        fondo: puedeEnviar ? ColoresPuerta.fondo(de: modelo.modo) : piel.v4.bg2,
                        letra: puedeEnviar ? ColoresPuerta.letra(de: modelo.modo) : piel.v4.tx3
                    )
                }
            }
            .buttonStyle(EstiloPresionado())
            .disabled(!puedeEnviar)
            .accessibilityHint(puedeEnviar ? "" : "Primero marca que viste su identificación")
            .accessibilityIdentifier("puerta.admision.dejarPasar")
        }
    }

    /// La escala con que se dibuja la hoja (acotada al tope de las barras, PU7-09): de ella dependen los renglones del botón.
    private var escalaDeLetra: CGFloat { HojaAdmisionR9.escalaEfectiva(Adaptable.escalaDeLetra(tamanoDeLetra)) }

    private func simboloDeBoton(_ icono: String) -> some View {
        Image(systemName: icono)
            .font(.system(size: 22, weight: .bold))
            .accessibilityHidden(true)
    }

    /// El texto de un botón: centrado y, si no cabe, en más renglones; nunca encogido ni con «…».
    private func palabraDeBoton(_ texto: String) -> some View {
        Text(texto)
            .font(Tipografia.texto(20, .bold))
            .multilineTextAlignment(.center)
            .lineLimit(EtiquetasDePuertaR8.renglonesMaximos(escalaDeLetra: escalaDeLetra))
            .fixedSize(horizontal: false, vertical: true)
    }

    /// Icono y texto de un botón de la hoja, con 16 pt de aire a los lados. Con letra grande el icono va encima del texto para
    /// que el texto use todo el ancho del botón.
    private func contenidoDeBoton(_ texto: String, icono: String) -> some View {
        Group {
            if EtiquetasDePuertaR8.iconoArriba(escalaDeLetra: escalaDeLetra) {
                VStack(spacing: Esp.mini) {
                    simboloDeBoton(icono)
                    palabraDeBoton(texto)
                }
            } else {
                HStack(spacing: 10) {
                    simboloDeBoton(icono)
                    palabraDeBoton(texto)
                }
            }
        }
        .padding(.horizontal, EtiquetasDePuertaR8.paddingHorizontalDeBoton)
        .padding(.vertical, Esp.s)
        // PU7-02: alto mínimo que CRECE con el texto (sin altura fija): el ícono y las patas de «j» y «p» siempre caen dentro
        // del relleno, centrados.
        .fixedSize(horizontal: false, vertical: true)
    }

    private func etiquetaBoton(_ texto: String, icono: String, fondo: Color, letra: Color) -> some View {
        contenidoDeBoton(texto, icono: icono)
            .foregroundStyle(letra)
            .frame(maxWidth: .infinity, minHeight: 64)
            .background(fondo, in: RoundedRectangle(cornerRadius: Radio.boton, style: .continuous))
    }

    private func enviar() {
        let escrito = nombre
        Task { await modelo.admitir(nombre: escrito) }
    }
}

// MARK: Piezas de la hoja

/// Suma los altos que las partes de la hoja (cuerpo y pie) reportan: es lo que mide el contenido completo.
private struct AltoDeHojaAdmisionClave: PreferenceKey {
    static let defaultValue: CGFloat = 0
    static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) { value += nextValue() }
}

/// «Vi su identificación»: TODA la fila responde al toque (no solo el cuadrito), con alto táctil de 48 y la letra del
/// cuerpo (PU3-10). `CasillaBT` solo respondía en el cuadro.
@MainActor
private struct FilaIdentificacionPuerta: View {
    @Binding var marcada: Bool
    @Environment(\.piel) var piel

    var body: some View {
        Button {
            marcada.toggle()
            Haptica.toque(.light)
        } label: {
            HStack(spacing: Esp.m) {
                Image(systemName: marcada ? "checkmark.square.fill" : "square")
                    .font(.system(size: 28))
                    .foregroundStyle(marcada ? ColoresPuerta.letra(.verde, piel) : piel.tintaSuave)
                    .accessibilityHidden(true)
                // PU7-03: en las líneas que hagan falta, sin «…» (con letra grande se partía en «Vi su identi…»).
                Text("Vi su identificación")
                    .font(Tipo.cuerpoSemi)
                    .foregroundStyle(piel.tinta)
                    .multilineTextAlignment(.leading)
                    .lineLimit(nil)
                    .fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            .padding(.vertical, Esp.s)
            .frame(minHeight: Alto.toque)
            .padding(.horizontal, Esp.m - 4)
            .background(piel.superficie, in: RoundedRectangle(cornerRadius: Radio.campo, style: .continuous))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Vi su identificación")
        .accessibilityValue(marcada ? "Marcada" : "Sin marcar")
        .accessibilityAddTraits(.isButton)
        .accessibilityIdentifier("puerta.admision.identificacion")
    }
}
