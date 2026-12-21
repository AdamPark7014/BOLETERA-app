import SwiftUI

/// Los tres destinos de la barra inferior del promotor.
enum PromotorDestino: String {
    case ventas
    case entradas
    case perfil
}

/// Interfaz del promotor: Ventas, Entradas y Perfil. Solo ve los eventos que el equipo le dio y nunca el cargo por
/// servicio ni la comisión (el servicio no se los manda y esta interfaz no los modela).
///
/// Sin eventos la barra queda con Ventas y Perfil (Entradas no tendría nada que enseñar) y Ventas explica qué pasa,
/// con «Actualizar» y «Escribir a Black Ticket». La lista de eventos se vuelve a pedir sola cada minuto mientras la
/// app está a la vista, así un evento nuevo aparece sin cerrar la app.
///
/// `RootView` la monta con la piel Promotor ya aplicada (`.conPiel(.promotor)`); aquí solo se lee `piel`.
@MainActor
struct PromotorRaizView: View {
    @Environment(\.piel) private var piel
    @Environment(\.api) private var api
    @Environment(\.scenePhase) private var fase
    @Environment(\.verticalSizeClass) private var claseVertical

    @State private var seleccion: String = PromotorDestino.ventas.rawValue
    @State private var eventos = PromotorEventosModelo()
    @State private var resumen = PromotorResumenModelo()
    @State private var salaAbierta = false
    @State private var accesosAbiertos = false

    init() {}

    /// Un solo acento para toda la barra: el verde del promotor (PR-07). Antes cada destino tenía su color y Perfil, en
    /// rojo, parecía una alerta.
    private static func item(_ destino: PromotorDestino) -> ItemPestana {
        switch destino {
        case .ventas:
            return ItemPestana(id: destino.rawValue, titulo: "Ventas", icono: "chart.line.uptrend.xyaxis", color: ColorModulo.verde)
        case .entradas:
            return ItemPestana(id: destino.rawValue, titulo: "Entradas", icono: "person.2.fill", color: ColorModulo.verde)
        case .perfil:
            return ItemPestana(id: destino.rawValue, titulo: "Perfil", icono: "person.crop.circle.fill", color: ColorModulo.verde)
        }
    }

    /// `false` solo con la lista ya cargada y vacía, o con un 403.
    private var hayEventos: Bool {
        PromotorPestanas.hayEventos(lista: eventos.estado.valor, sinPermiso: eventos.sinPermiso)
    }

    private var items: [ItemPestana] {
        PromotorPestanas.destinos(hayEventos: hayEventos).map { (destino: PromotorDestino) -> ItemPestana in
            Self.item(destino)
        }
    }

    var body: some View {
        MarcoConBarra(items: items, seleccion: $seleccion) {
            destinoActual
        }
        .task(id: fase == .active) {
            // Con la app en segundo plano no se pide nada; al volver se pide de inmediato y sigue cada minuto.
            guard fase == .active else { return }
            await eventos.vigilar(api: api)
        }
        .onChange(of: hayEventos) { _, hay in
            if !hay && seleccion == PromotorDestino.entradas.rawValue {
                seleccion = PromotorDestino.ventas.rawValue
            }
        }
        .sheet(isPresented: $salaAbierta) {
            PromotorSalaHoja(eventos: eventos.estado.valor ?? [], eventoInicial: eventos.elegidoId)
        }
        .sheet(isPresented: $accesosAbiertos) {
            PromotorAccesosHoja()
        }
        // Sistema v2 (Noche / Marfil), igual que el admin: botones, filas, chips y tarjetas se pintan con la marca única.
        .pielV2()
    }

    /// «Con Black Ticket» del Perfil: la Sala (conversaciones del evento con el equipo) y los Accesos de la organización. La Sala
    /// necesita un evento; sin eventos no se ofrece. Los Accesos son de la organización y siempre están.
    private var gruposDelPerfil: [GrupoPerfil] {
        var filas: [DatosFila] = []
        if hayEventos {
            var sala = DatosFila(titulo: "Sala con Black Ticket")
            sala.icono = "ph_chat_circle"
            sala.subtitulo = "Preguntas, incidencias y avisos de tu evento"
            sala.subtituloCompleto = true
            sala.accion = { salaAbierta = true }
            filas.append(sala)
        }
        var accesos = DatosFila(titulo: "Accesos")
        accesos.icono = "ph_key"
        accesos.subtitulo = "Las cuentas de tu taquilla y puerta: habilitar o pedir contraseña"
        accesos.subtituloCompleto = true
        accesos.accion = { accesosAbiertos = true }
        filas.append(accesos)
        return [GrupoPerfil(titulo: "Con Black Ticket", filas: filas)]
    }

    /// Un `NavigationStack` por destino. Las pestañas guardan sus datos en `eventos` y `resumen`, que viven aquí:
    /// al cambiar de pestaña no se pierde el evento elegido ni lo ya cargado.
    @ViewBuilder
    private var destinoActual: some View {
        switch PromotorPestanas.valido(PromotorDestino(rawValue: seleccion) ?? .ventas, hayEventos: hayEventos) {
        case .ventas:
            NavigationStack {
                PromotorMarcoEventos(titulo: "Ventas", eventos: eventos) { (evento: PromotorEvento) in
                    PromotorVentasView(evento: evento, eventos: eventos, resumen: resumen)
                }
            }
        case .entradas:
            NavigationStack {
                PromotorMarcoEventos(
                    titulo: "Entradas",
                    eventos: eventos,
                    columnaMax: PromotorMedidas.columnaDeEntradas(telefonoApaisado: claseVertical == .compact)
                ) { (evento: PromotorEvento) in
                    PromotorEntradasView(evento: evento, eventos: eventos, resumen: resumen)
                }
            }
        case .perfil:
            NavigationStack {
                // El título de Perfil va en la misma columna que Ventas y Entradas (`PromotorMedidas.anchoMaximo`, PR3-02, ronda 7:
                // la misma x en las tres pestañas): una cabecera propia sobre el perfil común, que ya no pone su título. Su fondo
                // y su línea de abajo llegan juntos a las áreas seguras (PR3-03) y la línea separa lo que se desplaza por debajo
                // («Mi cuenta» ya no se corta a media letra, PR3-04). Las cifras dicen que suman todos sus eventos (PR5-01).
                PerfilEquipoView(
                    cifras: PromotorCifrasPerfil.cifrasDelTotal(eventos.estado.valor), gruposExtra: gruposDelPerfil, conTitulo: false,
                    columnaUnica: PromotorMedidas.anchoMaximo
                )
                    .safeAreaInset(edge: .top, spacing: 0) {
                        EncabezadoPantalla(titulo: "Perfil", tamano: 30)
                            .padding(.horizontal, 16)
                            .padding(.top, claseVertical == .compact ? 16 : 8)
                            .padding(.bottom, 8)
                            .columnaCentrada(maximo: PromotorMedidas.anchoMaximo)
                            .background {
                                ZStack(alignment: .bottom) {
                                    piel.fondo
                                    Rectangle().fill(piel.borde).frame(height: 1)
                                }
                                .ignoresSafeArea(edges: [.top, .horizontal])
                                .accessibilityHidden(true)
                            }
                    }
                    .toolbar(.hidden, for: .navigationBar)
            }
        }
    }
}

/// Lo que comparten Ventas y Entradas: el título de la pantalla, el selector de evento arriba y los estados de la
/// lista de eventos (cargando, sin permiso, error, sin eventos). Con un evento a la vista, enseña `contenido`.
@MainActor
struct PromotorMarcoEventos<Contenido: View>: View {
    @Environment(\.piel) private var piel
    @Environment(\.api) private var api

    let titulo: String
    let eventos: PromotorEventosModelo
    /// Ancho de la columna centrada del título, del selector de evento y del contenido de la pantalla.
    var columnaMax: CGFloat = PromotorMedidas.anchoMaximo
    @ViewBuilder var contenido: (PromotorEvento) -> Contenido

    /// Teléfono acostado: poca altura. El título se junta con el selector de evento en un solo renglón (PR-11).
    @Environment(\.verticalSizeClass) private var claseVertical

    @State private var eligiendo = false
    @State private var actualizando = false

    /// Solo con un evento a la vista y el teléfono acostado: sin evento (cargando, error, vacío) el título va aparte.
    private var tituloEnLinea: Bool {
        guard claseVertical == .compact else { return false }
        if case .listo = eventos.estado { return eventos.actual != nil }
        return false
    }

    var body: some View {
        VStack(spacing: 0) {
            if !tituloEnLinea {
                EncabezadoPantalla(titulo: titulo, tamano: 30)
                    .padding(.horizontal, 16)
                    // Con el teléfono acostado el título no se pega al borde de arriba (PR3-03).
                    .padding(.top, claseVertical == .compact ? 16 : 8)
                    .padding(.bottom, 8)
                    .columnaCentrada(maximo: columnaMax)
            }
            cuerpo
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(piel.fondo.ignoresSafeArea())
        .toolbar(.hidden, for: .navigationBar)
    }

    @ViewBuilder
    private var cuerpo: some View {
        switch eventos.estado {
        case .inicial, .cargando:
            // PR3-07: cada estado de la lista lleva su identificador (ver `PromotorEstadosLista`).
            EstadoCargandoView(texto: "Cargando tus eventos…")
                .accessibilityIdentifier(PromotorEstadosLista.identificador(.cargando))
            Spacer(minLength: 0)
        case .fallo(let detalle, let sinSenal):
            ScrollView {
                if eventos.sinPermiso {
                    sinAcceso
                } else if sinSenal {
                    // Sin señal se distingue de un error del servidor: otro título, otro texto y «Reintentar».
                    PromotorSinEventosView(
                        titulo: PromotorEstadosLista.titulo(.sinSenal) ?? "Sin señal",
                        detalle: PromotorEstadosLista.detalleSinSenal,
                        estado: .sinSenal,
                        actualizando: actualizando,
                        alActualizar: actualizar)
                } else {
                    PromotorSinEventosView(
                        titulo: PromotorEstadosLista.titulo(.errorServidor) ?? "No pudimos cargar tus eventos",
                        detalle: detalle,
                        estado: .errorServidor,
                        actualizando: actualizando,
                        alActualizar: actualizar)
                }
            }
            .refreshable { await eventos.cargar(api: api) }
        case .listo(let lista):
            if let actual = eventos.actual {
                conEvento(lista, actual)
            } else {
                ScrollView { sinEventos }
                    .refreshable { await eventos.cargar(api: api) }
            }
        }
    }

    private func actualizar() {
        guard !actualizando else { return }
        actualizando = true
        Task { @MainActor in
            await eventos.cargar(api: api)
            actualizando = false
        }
    }

    private var sinEventos: some View {
        PromotorSinEventosView(
            titulo: PromotorEstadosLista.titulo(.sinEventos) ?? "Aún no tienes eventos",
            detalle: "Cuando el equipo de Black Ticket te dé acceso a uno, aquí verás sus ventas y entradas.",
            estado: .sinEventos,
            actualizando: actualizando,
            alActualizar: actualizar)
    }

    private var sinAcceso: some View {
        PromotorSinEventosView(
            titulo: PromotorEstadosLista.titulo(.sinPermiso) ?? "Tu cuenta no tiene acceso a esta sección",
            detalle: "El portal del promotor es para cuentas de promotor. Si crees que es un error, escríbele al equipo de Black Ticket.",
            estado: .sinPermiso,
            actualizando: actualizando,
            alActualizar: actualizar)
    }

    private func conEvento(_ lista: [PromotorEvento], _ actual: PromotorEvento) -> some View {
        VStack(spacing: 0) {
            PromotorSelectorEvento(
                evento: actual,
                posicion: PromotorSelectorTexto.texto(actualId: actual.id, lista: lista, ahora: Date()),
                titulo: tituloEnLinea ? titulo : nil,
                columnaMax: columnaMax,
                puedeCambiar: lista.count > 1
            ) {
                eligiendo = true
            }
            contenido(actual)
        }
        .sheet(isPresented: $eligiendo) {
            PromotorHojaEventos(lista: lista, actualId: actual.id) { (id: String) in
                eventos.elegir(id)
                eligiendo = false
            }
        }
    }
}

/// Cuando no hay nada que enseñar (sin eventos, sin acceso o sin poder cargarlos): una ilustración de boleto, qué pasa,
/// y dos salidas: «Actualizar» y «Escribir a Black Ticket» (un correo ya escrito con la cuenta de quien lo manda).
struct PromotorSinEventosView: View {
    @Environment(\.piel) private var piel
    @Environment(\.openURL) private var abrirURL
    @Environment(SessionStore.self) private var sesion

    let titulo: String
    let detalle: String
    /// Cuál de los estados es (PR3-07): decide el texto del botón («Reintentar» en los errores de carga) y los identificadores.
    var estado: PromotorEstadoLista = .sinEventos
    var actualizando = false
    let alActualizar: () -> Void
    /// Teléfono acostado: poca altura, así que la ilustración va al lado del texto y no encima.
    @Environment(\.verticalSizeClass) private var altoClase

    private var apaisado: Bool { altoClase == .compact }

    var body: some View {
        Group {
            if apaisado {
                HStack(alignment: .center, spacing: Esp.l) {
                    ilustracion
                    textos
                }
            } else {
                VStack(spacing: 16) {
                    ilustracion
                    textos
                }
            }
        }
        .padding(.horizontal, 24)
        .padding(.vertical, apaisado ? 16 : 32)
        .columnaCentrada(maximo: apaisado ? MedidasEquipo.promotorMax : 520, alineacion: .center)
    }

    /// Título, qué pasa y las dos salidas, una debajo de la otra: con letra grande cada botón ocupa su renglón entero y
    /// su texto baja de línea en vez de cortarse.
    private var textos: some View {
        VStack(spacing: 16) {
            Text(titulo)
                .font(Tipografia.texto(20, .bold))
                .foregroundStyle(piel.tinta)
                .multilineTextAlignment(.center)
                .accessibilityAddTraits(.isHeader)
                .accessibilityIdentifier(PromotorEstadosLista.identificador(estado))
            Text(detalle)
                .font(Tipografia.texto(15))
                .foregroundStyle(piel.tintaSuave)
                .multilineTextAlignment(.center)
            VStack(spacing: 10) {
                BotonBT(
                    titulo: PromotorEstadosLista.boton(estado), estilo: .primario, icono: "arrow.clockwise",
                    cargando: actualizando, accion: alActualizar)
                    .accessibilityIdentifier(PromotorEstadosLista.identificador(estado) + "-boton")
                BotonBT(
                    titulo: "Escribir a Black Ticket", estilo: .secundario, icono: "envelope",
                    accion: escribir)
            }
            .padding(.top, 4)
        }
    }

    private func escribir() {
        let cuenta = PromotorSoporteTexto.cuenta(nombre: sesion.usuario?.nombreCompleto, correo: sesion.usuario?.email)
        if let url = Soporte.urlCorreo(
            para: Soporte.email,
            asunto: PromotorSoporteTexto.asunto,
            cuerpo: PromotorSoporteTexto.cuerpo(cuenta: cuenta)
        ) {
            abrirURL(url)
        }
    }

    /// Un boleto dibujado con formas: cuerpo, muescas a los lados, línea punteada y renglones. Solo adorno.
    private var ilustracion: some View {
        ZStack {
            RoundedRectangle(cornerRadius: 16, style: .continuous)
                .fill(piel.superficie)
            RoundedRectangle(cornerRadius: 16, style: .continuous)
                .stroke(piel.borde, lineWidth: 1)
            HStack(spacing: 0) {
                Image(systemName: "calendar")
                    .font(.system(size: 30, weight: .semibold))
                    .foregroundStyle(piel.acento)
                    .frame(maxWidth: .infinity)
                VStack(spacing: 5) {
                    ForEach(0..<7, id: \.self) { _ in
                        Capsule().fill(piel.borde).frame(width: 2, height: 6)
                    }
                }
                VStack(alignment: .leading, spacing: 8) {
                    Capsule().fill(piel.borde).frame(width: 52, height: 8)
                    Capsule().fill(piel.borde).frame(width: 36, height: 8)
                    Capsule().fill(piel.borde).frame(width: 44, height: 8)
                }
                .frame(maxWidth: .infinity)
            }
            .padding(.horizontal, 14)
            Circle()
                .fill(piel.fondo)
                .frame(width: 24, height: 24)
                .offset(x: -90)
            Circle()
                .fill(piel.fondo)
                .frame(width: 24, height: 24)
                .offset(x: 90)
        }
        .frame(width: 180, height: 96)
        .accessibilityHidden(true)
    }
}
