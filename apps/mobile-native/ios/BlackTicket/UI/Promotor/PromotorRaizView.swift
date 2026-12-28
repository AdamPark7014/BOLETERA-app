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
/// Diseño v4: la barra flotante del sistema (`V4MarcoEquipo`) y la piel Marfil/Noche que el promotor elige en Perfil → Apariencia
/// (`conPielDePromotor()`). `RootView` ya no le pone una piel fija: la raíz se la pone sola.
@MainActor
struct PromotorRaizView: View {
    @Environment(\.api) private var api
    @Environment(\.scenePhase) private var fase
    @Environment(\.verticalSizeClass) private var claseVertical
    @Environment(SessionStore.self) private var sesion

    @State private var seleccion: String = PromotorDestino.ventas.rawValue
    @State private var eventos = PromotorEventosModelo()
    @State private var resumen = PromotorResumenModelo()
    @State private var salaAbierta = false
    @State private var accesosAbiertos = false
    @State private var facturacionAbierta = false
    @State private var eligiendoApariencia = false

    init() {}

    /// Los destinos con el glifo del sistema v4 (barra flotante) y el símbolo de siempre para el riel de iPad y del teléfono acostado.
    private static func destino(_ destino: PromotorDestino) -> V4DestinoEquipo {
        switch destino {
        case .ventas:
            return V4DestinoEquipo(
                id: destino.rawValue, titulo: "Ventas", glifo: "trend-up", simbolo: "chart.line.uptrend.xyaxis",
                colorRiel: V4Modulos.orquidea, modulo: "promotor")
        case .entradas:
            return V4DestinoEquipo(
                id: destino.rawValue, titulo: "Entradas", glifo: "ticket", simbolo: "ticket.fill",
                colorRiel: V4Modulos.azul, modulo: "puerta")
        case .perfil:
            return V4DestinoEquipo(
                id: destino.rawValue, titulo: "Perfil", glifo: "user-circle", simbolo: "person.crop.circle.fill",
                colorRiel: V4Modulos.pizarra, modulo: "promotor")
        }
    }

    /// `false` solo con la lista ya cargada y vacía, o con un 403.
    private var hayEventos: Bool {
        PromotorPestanas.hayEventos(lista: eventos.estado.valor, sinPermiso: eventos.sinPermiso)
    }

    private var destinos: [V4DestinoEquipo] {
        PromotorPestanas.destinos(hayEventos: hayEventos).map { (destino: PromotorDestino) -> V4DestinoEquipo in
            Self.destino(destino)
        }
    }

    var body: some View {
        V4MarcoEquipo(destinos: destinos, seleccion: $seleccion) {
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
                .v4Modulo("soporte")
        }
        .sheet(isPresented: $accesosAbiertos) {
            PromotorAccesosHoja().v4Modulo("equipo")
        }
        .fullScreenCover(isPresented: $facturacionAbierta) {
            V4AdminFacturacionView(
                servicio: FacturacionServicio.de(sesion.api), organizacionId: sesion.usuario?.organizationId,
                alAtras: { facturacionAbierta = false })
                .conPielDePromotor()
        }
        .hojaEleccion(
            $eligiendoApariencia,
            titulo: "Apariencia",
            opciones: V4PromotorTema.opciones(eligio: Apariencia.compartida.eligio, elegido: Apariencia.compartida.modo)
        ) { (opcion: OpcionHoja) in
            Apariencia.compartida.elegir(ModoApariencia.deClave(opcion.clave))
        }
        // Piel v4 (Marfil o Noche), la misma que el resto de las apps del equipo.
        .conPielDePromotor()
    }

    /// «Con Black Ticket» del Perfil: la Sala (conversaciones del evento con el equipo) y los Accesos de la organización. La Sala
    /// necesita un evento; sin eventos no se ofrece. Los Accesos son de la organización y siempre están. «Pantalla» trae la apariencia
    /// (Clara, Oscura o Automática), que antes el promotor no podía cambiar.
    private var gruposDelPerfil: [GrupoPerfil] {
        var filas: [DatosFila] = []
        if hayEventos {
            var sala = DatosFila(titulo: "Sala")
            sala.icono = "ph_chat_circle"
            sala.modulo = "soporte"
            sala.subtitulo = "Preguntas, incidencias y avisos de tu evento"
            sala.subtituloCompleto = true
            sala.accion = { salaAbierta = true }
            filas.append(sala)
        }
        var accesos = DatosFila(titulo: "Accesos")
        accesos.icono = "ph_key"
        accesos.modulo = "equipo"
        accesos.subtitulo = "Las cuentas de tu taquilla y puerta: habilitar o pedir contraseña"
        accesos.subtituloCompleto = true
        accesos.accion = { accesosAbiertos = true }
        filas.append(accesos)
        var facturacion = DatosFila(titulo: "Facturación")
        facturacion.icono = "ph_receipt"
        facturacion.modulo = "ordenes"
        facturacion.subtitulo = "Datos fiscales y facturas de tus boletos"
        facturacion.subtituloCompleto = true
        facturacion.accion = { facturacionAbierta = true }
        filas.append(facturacion)
        let apariencia: Apariencia = Apariencia.compartida
        var tema = DatosFila(titulo: "Apariencia")
        tema.icono = "circle.lefthalf.filled"
        tema.modulo = "apariencia"
        tema.valor = V4PromotorTema.etiqueta(eligio: apariencia.eligio, elegido: apariencia.modo)
        tema.accion = { eligiendoApariencia = true }
        // «Pantalla» va antes que «Con Black Ticket»: los renglones largos de la Sala y los Accesos quedan al final del Perfil sin
        // esconderse bajo el título al llegar abajo.
        return [
            GrupoPerfil(titulo: "Pantalla", filas: [tema]),
            GrupoPerfil(titulo: "Con Black Ticket", filas: filas),
        ]
    }

    /// El saludo de Ventas: «Hola, Rodrigo».
    private var saludo: String {
        V4PromotorTexto.saludo(nombre: sesion.usuario?.firstName ?? sesion.usuario?.nombreCompleto)
    }

    /// «Promotor · Escenario Puebla».
    private var subtituloDeVentas: String {
        V4PromotorTexto.subtitulo(rol: sesion.usuario?.role, organizacion: sesion.usuario?.organizationName)
    }

    /// Un `NavigationStack` por destino. Las pestañas guardan sus datos en `eventos` y `resumen`, que viven aquí:
    /// al cambiar de pestaña no se pierde el evento elegido ni lo ya cargado.
    @ViewBuilder
    private var destinoActual: some View {
        switch PromotorPestanas.valido(PromotorDestino(rawValue: seleccion) ?? .ventas, hayEventos: hayEventos) {
        case .ventas:
            NavigationStack {
                PromotorMarcoEventos(titulo: saludo, subtitulo: subtituloDeVentas, eventos: eventos) {
                    (evento: PromotorEvento, cabecera: V4PromotorCabecera) in
                    PromotorVentasView(evento: evento, eventos: eventos, resumen: resumen, cabecera: cabecera)
                }
            }
            .v4Modulo("promotor")
        case .entradas:
            NavigationStack {
                PromotorMarcoEventos(
                    titulo: "Entradas",
                    eventos: eventos,
                    columnaMax: PromotorMedidas.columnaDeEntradas(telefonoApaisado: claseVertical == .compact)
                ) { (evento: PromotorEvento, cabecera: V4PromotorCabecera) in
                    PromotorEntradasView(evento: evento, eventos: eventos, resumen: resumen, cabecera: cabecera)
                }
            }
            .v4Modulo("puerta")
            .conMatizDePromotor(V4PromotorMatiz.entradas)
        case .perfil:
            NavigationStack {
                // Las cifras dicen que suman todos sus eventos. El título va en una cabecera propia sobre el perfil común, que ya no
                // pone el suyo, y su fondo llega junto a las áreas seguras.
                PerfilEquipoView(
                    cifras: PromotorCifrasPerfil.cifrasDelTotal(eventos.estado.valor), gruposExtra: gruposDelPerfil, conTitulo: false,
                    columnaUnica: PromotorMedidas.anchoMaximo, estiloV4: true,
                    encabezado: AnyView(V4PromotorTituloPerfil())
                )
                .toolbar(.hidden, for: .navigationBar)
            }
            .v4Modulo("promotor")
        }
    }
}

/// El título de Perfil, en la misma columna que el perfil común.
private struct V4PromotorTituloPerfil: View {
    @Environment(\.piel) private var piel
    @Environment(\.verticalSizeClass) private var claseVertical

    var body: some View {
        Text("Perfil")
            .v4(.titulo)
            .foregroundStyle(piel.v4.tx)
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityAddTraits(.isHeader)
            .padding(.horizontal, Esp.margen)
            .padding(.top, claseVertical == .compact ? 12 : 8)
            .padding(.bottom, 8)
            .columnaCentrada(maximo: MedidasEquipo.columnaDePerfil(dosColumnas: false, columnaUnica: PromotorMedidas.anchoMaximo))
            .background {
                V4FondoLavado()
                    .ignoresSafeArea(edges: [.top, .horizontal])
                    .accessibilityHidden(true)
            }
            .v4CabeceraFundida()
    }
}

/// Lo que comparten Ventas y Entradas: la cabecera (título, saludo y selector de evento) y los estados de la lista de eventos
/// (cargando, sin permiso, error, sin eventos). Con un evento a la vista, enseña `contenido` y le pasa la cabecera para que la ponga
/// arriba de su propia columna, de modo que se desplace con ella.
@MainActor
struct PromotorMarcoEventos<Contenido: View>: View {
    @Environment(\.api) private var api

    let titulo: String
    var subtitulo: String? = nil
    let eventos: PromotorEventosModelo
    /// Ancho de la columna centrada del título, del selector de evento y del contenido de la pantalla.
    var columnaMax: CGFloat = PromotorMedidas.anchoMaximo
    @ViewBuilder var contenido: (PromotorEvento, V4PromotorCabecera) -> Contenido

    @State private var eligiendo = false
    @State private var actualizando = false

    var body: some View {
        cuerpo
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .v4Fondo()
            .toolbar(.hidden, for: .navigationBar)
    }

    private var cabeceraSinEvento: V4PromotorCabecera {
        V4PromotorCabecera(titulo: titulo, subtitulo: subtitulo)
    }

    @ViewBuilder
    private var cuerpo: some View {
        switch eventos.estado {
        case .inicial, .cargando:
            V4PromotorPagina(columnaMax: columnaMax, alRefrescar: recargar) {
                cabeceraSinEvento
                // Cada estado de la lista lleva su identificador (ver `PromotorEstadosLista`).
                V4PromotorEsqueleto(texto: "Cargando tus eventos…")
                    .accessibilityIdentifier(PromotorEstadosLista.identificador(.cargando))
            }
        case .fallo(let detalle, let sinSenal):
            V4PromotorPagina(columnaMax: columnaMax, alRefrescar: recargar) {
                cabeceraSinEvento
                if eventos.sinPermiso {
                    sinAcceso
                } else if sinSenal {
                    // Sin señal se distingue de un error del servidor: otro título, otro texto y «Reintentar».
                    V4PromotorEstadoVacio(
                        titulo: PromotorEstadosLista.titulo(.sinSenal) ?? "Sin señal",
                        detalle: PromotorEstadosLista.detalleSinSenal,
                        estado: .sinSenal,
                        actualizando: actualizando,
                        alActualizar: actualizar)
                } else {
                    V4PromotorEstadoVacio(
                        titulo: PromotorEstadosLista.titulo(.errorServidor) ?? "No pudimos cargar tus eventos",
                        detalle: detalle,
                        estado: .errorServidor,
                        actualizando: actualizando,
                        alActualizar: actualizar)
                }
            }
        case .listo(let lista):
            if let actual = eventos.actual {
                conEvento(lista, actual)
            } else {
                V4PromotorPagina(columnaMax: columnaMax, alRefrescar: recargar) {
                    cabeceraSinEvento
                    sinEventos
                }
            }
        }
    }

    private func recargar() async {
        await eventos.cargar(api: api)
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
        V4PromotorEstadoVacio(
            titulo: PromotorEstadosLista.titulo(.sinEventos) ?? "Aún no tienes eventos",
            detalle: "Cuando el equipo de Black Ticket te dé acceso a uno, aquí verás sus ventas y entradas.",
            estado: .sinEventos,
            actualizando: actualizando,
            alActualizar: actualizar)
    }

    private var sinAcceso: some View {
        V4PromotorEstadoVacio(
            titulo: PromotorEstadosLista.titulo(.sinPermiso) ?? "Tu cuenta no tiene acceso a esta sección",
            detalle: "El portal del promotor es para cuentas de promotor. Si crees que es un error, escríbele al equipo de Black Ticket.",
            estado: .sinPermiso,
            actualizando: actualizando,
            alActualizar: actualizar)
    }

    private func conEvento(_ lista: [PromotorEvento], _ actual: PromotorEvento) -> some View {
        let cabecera: V4PromotorCabecera = V4PromotorCabecera(
            titulo: titulo,
            subtitulo: subtitulo,
            evento: actual,
            posicion: PromotorSelectorTexto.texto(actualId: actual.id, lista: lista, ahora: Date()),
            puedeCambiar: lista.count > 1,
            alElegir: { eligiendo = true }
        )
        return contenido(actual, cabecera)
            .sheet(isPresented: $eligiendo) {
                PromotorHojaEventos(lista: lista, actualId: actual.id) { (id: String) in
                    eventos.elegir(id)
                    eligiendo = false
                }
            }
    }
}
