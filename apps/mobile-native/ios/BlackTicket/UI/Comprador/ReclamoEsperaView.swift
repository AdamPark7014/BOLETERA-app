import Observation
import SwiftUI

/// Liga de la lista de espera (`boletera://espera/<token>`): el lugar que se liberó, y cuánto tiempo hay para
/// comprarlo. `GET waitlist/claim/{token}` (público).
/// Contrato real del API: la liga NO trae lugares apartados y «convertirla» la gasta (por eso la app ya no tiene ese
/// convertidor). Esta pantalla solo la lee y manda a la ficha del evento con la zona y los boletos ya elegidos, a comprar
/// con el flujo normal (con «¿Quiénes van?») dentro del plazo. El aviso nunca cobra por su cuenta.
@MainActor
@Observable
final class ReclamoModelo {

    private(set) var estado: EstadoCarga<CompraReclamo> = .inicial
    private(set) var segundos: Int?
    /// Por qué no se pudo abrir la liga (404, 400, sin señal u otra); `nil` mientras carga o si se abrió.
    private(set) var falla: FallaEspera?

    /// La liga ya no existe o venció: no tiene caso reintentar.
    var ligaMuerta: Bool { falla == .noEncontrada || falla == .vencida }

    func cargar(token: String, api: ApiComprador) async {
        if estado.valor == nil { estado = .cargando }
        do {
            let datos = try await api.api.get("waitlist/claim/\(ApiComprador.segmento(token))", auth: false)
            let reclamo = try api.api.decodificar(CompraReclamo.self, de: datos)
            if let final = EsperaComprador.fallaDeEstadoFinal(reclamo) {
                // El API dijo 200 pero con un estado final (ya comprada, cancelada o vencida).
                falla = final
                segundos = nil
                estado = .fallo(mensaje: final.detalle, sinSenal: false)
                return
            }
            falla = nil
            segundos = CompraReclamoLogica.segundosRestantes(reclamo)
            estado = .listo(reclamo)
        } catch {
            if esCancelacion(error) { return }
            if estado.valor != nil { return }
            let causa = EsperaComprador.falla(error)
            falla = causa
            estado = .fallo(mensaje: causa.detalle, sinSenal: causa == .sinSenal)
        }
    }

    /// Cuenta atrás hasta que se acabe el plazo.
    func correrReloj() async {
        while !Task.isCancelled {
            guard let reclamo = estado.valor else { return }
            segundos = CompraReclamoLogica.segundosRestantes(reclamo)
            if CompraReloj.haVencido(segundos) { return }
            do {
                try await Task.sleep(nanoseconds: 1_000_000_000)
            } catch {
                return
            }
        }
    }
}

/// Cierra la hoja desde la que se abrió una compra (la liga de la lista de espera). Las pantallas de pago
/// lo usan al llevar a la persona a Mis boletos, para no dejar la hoja abierta encima.
private struct CerrarHojaCompraKey: EnvironmentKey {
    static let defaultValue: (() -> Void)? = nil
}

extension EnvironmentValues {
    var cerrarHojaCompra: (() -> Void)? {
        get { self[CerrarHojaCompraKey.self] }
        set { self[CerrarHojaCompraKey.self] = newValue }
    }
}

@MainActor
struct ReclamoEsperaView: View {
    @Environment(SessionStore.self) private var sesion
    @Environment(CompradorNavegacion.self) private var nav
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    @State private var modelo = ReclamoModelo()
    /// A qué ficha ir: el slug o, si el API no lo mandó, el id del evento.
    @State private var destinoElegido: String?
    let token: String

    init(token: String) {
        self.token = token
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: Esp.m) {
                    // Con el sistema v4 el título va en la barra de la hoja y el encabezado grande no se repite (maquetas 88 y 89).
                    if !piel.v2 {
                        EncabezadoPantalla(titulo: "Lista de espera", subtitulo: "Se liberó un lugar para ti")
                    }
                    cuerpo
                }
                .padding(Esp.margen)
                .padding(.bottom, Esp.l)
                .compradorAnchoLegible(Adaptable.anchoForma)
            }
            .refreshable { await modelo.cargar(token: token, api: sesion.comprador) }
            .background((piel.v2 ? piel.v4.bg : piel.fondo).ignoresSafeArea())
            // «Comprar ahora» queda fijo abajo: con letra grande o con el teléfono acostado ya no baja del pliegue (COMP-R4-05).
            .safeAreaInset(edge: .bottom, spacing: 0) { accionAnclada }
            .navigationTitle(piel.v2 ? "Lista de espera" : "")
            .navigationBarTitleDisplayMode(.inline)
            .toolbarBackground(piel.v2 ? piel.v4.bg : piel.fondo, for: .navigationBar)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button {
                        cerrar()
                    } label: {
                        V4Glifo("x", .negrita, tam: 18)
                            .foregroundStyle(piel.v4.tx)
                            .frame(minWidth: Alto.toque, minHeight: Alto.toque)
                            .contentShape(Rectangle())
                    }
                    .accessibilityLabel("Cerrar")
                }
            }
            .navigationDestination(item: $destinoElegido) { (destino: String) in
                destinoEvento(destino)
            }
        }
        .environment(\.cerrarHojaCompra, { cerrar() })
        .presentationDragIndicator(.visible)
        // La hoja abre a ~80 % de la pantalla (y se puede subir): con «Comprar ahora» fijo abajo, a pantalla completa quedaban ~300 pt de
        // negro entre el texto y el botón (captura espera-aviso).
        .presentationDetents([.fraction(0.8), .large])
        .task { await modelo.cargar(token: token, api: sesion.comprador) }
        // La cuenta atrás arranca cuando hay liga cargada, también si se cargó con «Reintentar» o al jalar.
        .task(id: modelo.estado.valor != nil) { await modelo.correrReloj() }
    }

    @ViewBuilder
    private var cuerpo: some View {
        switch modelo.estado {
        case .inicial, .cargando:
            EstadoCargandoView(texto: "Abriendo tu lugar…")
        case .fallo:
            if piel.v2, modelo.falla == .vencida {
                // El turno ya venció cuando se abrió el enlace (400): «Tu tiempo terminó» con lo que dice el API.
                VStack(spacing: V4Espacio.s4) {
                    V4EsperaVencida(titulo: "Tu tiempo terminó", detalle: FallaEspera.vencida.detalle)
                    V4Boton(titulo: "Ver cartelera", glifo: "ticket", estilo: .principal) { irACartelera() }
                        .accessibilityIdentifier("espera.ver-cartelera")
                }
            } else {
                FallaEsperaView(
                    falla: modelo.falla ?? .otra,
                    reintentar: { Task { await modelo.cargar(token: token, api: sesion.comprador) } },
                    verCartelera: { irACartelera() }
                )
            }
        case .listo(let reclamo):
            if piel.v2 {
                V4ReclamoContenido(reclamo: reclamo, segundos: modelo.segundos)
            } else {
                ReclamoContenido(
                    reclamo: reclamo,
                    segundos: modelo.segundos,
                    comprar: { (destino: String) in destinoElegido = destino },
                    verCartelera: { irACartelera() },
                    botonAnclado: true
                )
            }
        }
    }

    /// El botón de la pantalla (comprar o ver la cartelera), fijo abajo sobre una franja con el fondo de la pantalla.
    @ViewBuilder
    private var accionAnclada: some View {
        if let reclamo = modelo.estado.valor {
            if piel.v2 {
                V4ReclamoAcciones(
                    reclamo: reclamo,
                    segundos: modelo.segundos,
                    comprar: { (destino: String) in destinoElegido = destino },
                    verCartelera: { irACartelera() }
                )
                .padding(.horizontal, Esp.margen)
                .padding(.vertical, Esp.s)
                .compradorAnchoLegible(Adaptable.anchoForma)
                .frame(maxWidth: .infinity)
                .v4PieFundido()
            } else {
                ReclamoAccion(
                    reclamo: reclamo,
                    segundos: modelo.segundos,
                    comprar: { (destino: String) in destinoElegido = destino },
                    verCartelera: { irACartelera() }
                )
                .padding(.horizontal, Esp.margen)
                .padding(.vertical, Esp.s)
                .compradorAnchoLegible(Adaptable.anchoForma)
                .background(piel.fondo.ignoresSafeArea(edges: .bottom))
                .overlay(alignment: .top) { Rectangle().fill(piel.borde).frame(height: 1) }
            }
        }
    }

    /// «Ver cartelera»: cierra el aviso y deja Inicio abierto.
    private func irACartelera() {
        nav.pestana = .inicio
        cerrar()
    }

    /// La ficha del evento con la zona y los boletos del aviso ya elegidos; ahí sigue la compra de siempre.
    @ViewBuilder
    private func destinoEvento(_ destino: String) -> some View {
        let reclamo: CompraReclamo? = modelo.estado.valor
        EventoDetalleView(
            slug: destino,
            ofertaSugerida: reclamo?.ofertaId,
            cantidadSugerida: reclamo.map { (r: CompraReclamo) -> Int in EsperaComprador.cantidad(r.cantidad) }
        )
    }
}

/// Pantalla de cada falla del aviso: enlace que no existe (404), turno vencido (400), sin señal y error general.
/// Las dos primeras mandan a la cartelera; las otras ofrecen «Reintentar».
struct FallaEsperaView: View {
    let falla: FallaEspera
    let reintentar: () -> Void
    let verCartelera: () -> Void

    private var icono: String {
        switch falla {
        case .noEncontrada: return "link.badge.plus"
        case .vencida: return "clock.badge.xmark.fill"
        case .sinSenal: return "wifi.slash"
        case .otra: return "exclamationmark.triangle.fill"
        }
    }

    private var color: Color {
        switch falla {
        case .noEncontrada, .vencida: return BtAccion.aviso
        case .sinSenal: return BtAccion.marca
        case .otra: return BtAccion.peligro
        }
    }

    var body: some View {
        EstadoVacioView(
            icono: icono,
            titulo: falla.titulo,
            detalle: falla.detalle,
            color: color,
            accionTitulo: falla.boton,
            accion: { falla.sePuedeReintentar ? reintentar() : verCartelera() }
        )
    }
}

/// Lo que dice la liga: evento, día y hora, boletos, precio original, el reloj y el botón para comprar.
struct ReclamoContenido: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    let reclamo: CompraReclamo
    let segundos: Int?
    let comprar: (String) -> Void
    let verCartelera: () -> Void
    /// `true` cuando quien la usa pone el botón fijo abajo (`ReclamoAccion`): aquí no se repite.
    var botonAnclado = false
    /// Lo que mide de ancho el contenido ahora: en iPad la hoja es ancha y el texto de apoyo sube a 16 pt (COMP-R4-05).
    @State private var anchoMedido: CGFloat = 0

    private var vencida: Bool { CompraReloj.haVencido(segundos) }
    private var destino: String? { EsperaComprador.destino(reclamo) }
    private var apoyo: Font { Tipografia.texto(TabletaRonda8.apoyo(ancho: anchoMedido)) }

    var body: some View {
        VStack(alignment: .leading, spacing: Esp.m) {
            datos
            if segundos != nil { reloj }
            if vencida {
                if !botonAnclado {
                    BotonPrincipal(titulo: "Ver cartelera", icono: "ticket.fill") { verCartelera() }
                }
            } else {
                Text("Al pagar eliges quiénes van: adultos, niños u otros tipos de boleto, y ves el precio de cada uno antes de pagar.")
                    .font(apoyo)
                    .foregroundStyle(piel.tintaSuave)
                    .fixedSize(horizontal: false, vertical: true)
                if destino == nil {
                    BannerAviso(
                        texto: "No pudimos abrir el evento desde este aviso. Búscalo en la cartelera.",
                        tipo: .aviso
                    )
                }
                if !botonAnclado {
                    ReclamoAccion(
                        reclamo: reclamo, segundos: segundos, comprar: comprar, verCartelera: verCartelera
                    )
                }
            }
        }
        .midiAncho { (ancho: CGFloat) in anchoMedido = ancho }
    }

    private var datos: some View {
        VStack(alignment: .leading, spacing: Esp.m) {
            HStack(alignment: .top, spacing: Esp.m) {
                CarteleraCartel(
                    url: Configuracion.urlImagen(reclamo.imagenEvento),
                    categoria: nil,
                    id: reclamo.slugEvento ?? reclamo.eventoId ?? reclamo.tituloEvento
                )
                .frame(width: 64, height: 84)
                .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
                .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: Esp.mini) {
                    // Sin la etiqueta «LISTA DE ESPERA»: ya es el título de la pantalla (COMP-R4-05).
                    Text(reclamo.tituloEvento)
                        .font(Tipo.subtitulo)
                        .foregroundStyle(piel.tinta)
                        .lineLimit(4)
                        .accessibilityAddTraits(.isHeader)
                    let cuando = Formato.fechaEvento(reclamo.inicioEvento, zona: Formato.zonaDelEvento(reclamo.zonaHorariaId))
                    if !cuando.isEmpty {
                        Text(cuando)
                            .font(apoyo)
                            .foregroundStyle(piel.tintaSuave)
                    }
                    Text(CompraTextos.boletos(EsperaComprador.cantidad(reclamo.cantidad)))
                        .font(Tipo.cuerpoSemi)
                        .foregroundStyle(piel.acento)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            precio
            if let correo = reclamo.correoOculto, !correo.isEmpty {
                CarteleraDato(
                    icono: "envelope.fill", color: BtAccion.marca, texto: "Reservado para " + correo,
                    tamano: TabletaRonda8.apoyo(ancho: anchoMedido)
                )
            }
        }
    }

    /// Cuánto se paga: el precio de cada boleto y, con precio, el TOTAL a pagar (boletos × precio). El API manda el precio
    /// original de un boleto (`facePrice`); sin precio solo se dice que es el original del evento (COMP-R4-05).
    private var precio: some View {
        let cantidad: Int = EsperaComprador.cantidad(reclamo.cantidad)
        return VStack(alignment: .leading, spacing: Esp.mini) {
            Text(EsperaRonda8.precioPorBoleto(reclamo.precio))
                .font(Tipo.cuerpo)
                .foregroundStyle(piel.tinta)
                .tnum()
                .fixedSize(horizontal: false, vertical: true)
            if let total = EsperaRonda8.totalAPagar(precio: reclamo.precio, cantidad: cantidad) {
                Text(total)
                    .font(Tipografia.cifra(24))
                    .foregroundStyle(piel.acento)
                    .fixedSize(horizontal: false, vertical: true)
                if let cuenta = EsperaRonda8.detalleDelTotal(precio: reclamo.precio, cantidad: cantidad) {
                    Text(cuenta)
                        .font(apoyo)
                        .foregroundStyle(piel.tintaSuave)
                        .tnum()
                }
                Text(EsperaRonda8.notaTotal)
                    .font(apoyo)
                    .foregroundStyle(piel.tintaSuave)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .accessibilityElement(children: .combine)
    }

    /// «Tiempo para comprar» con el reloj grande; en rojo con menos de 2 minutos o ya vencido. Si el API no manda la hora,
    /// esta tarjeta no se dibuja (no se inventa un reloj).
    private var reloj: some View {
        let urgente: Bool = vencida || EsperaComprador.esUrgente(segundos)
        let color: Color = urgente ? piel.peligroTexto : piel.acento
        return VStack(alignment: .leading, spacing: Esp.mini) {
            Text("Tiempo para comprar")
                .font(Tipo.etiquetaNegrita)
                .foregroundStyle(piel.tintaSuave)
            Text(vencida ? "Se acabó" : EsperaComprador.tiempoRestanteTexto(segundos ?? 0))
                .font(Tipo.grande)
                .foregroundStyle(color)
                .tnum()
            Text(
                vencida
                    ? "El tiempo se acabó. El lugar pasó al siguiente."
                    : "Si no compras, el lugar pasa al siguiente de la lista."
            )
            .font(apoyo)
            .foregroundStyle(piel.tintaSuave)
            .fixedSize(horizontal: false, vertical: true)
        }
        .tarjeta(piel)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Tiempo para comprar")
        .accessibilityValue(EsperaComprador.tiempoHablado(segundos ?? 0))
        .accessibilityAddTraits(.updatesFrequently)
    }
}

/// El botón de la pantalla del aviso: «Comprar ahora» mientras hay tiempo, «Ver cartelera» si se acabó o si el aviso no
/// trae a dónde ir. Va fijo abajo en `ReclamoEsperaView` (o dentro del contenido si no se ancla).
struct ReclamoAccion: View {
    let reclamo: CompraReclamo
    let segundos: Int?
    let comprar: (String) -> Void
    let verCartelera: () -> Void

    var body: some View {
        if CompraReloj.haVencido(segundos) {
            BotonPrincipal(titulo: "Ver cartelera", icono: "ticket.fill") { verCartelera() }
        } else if let destino = EsperaComprador.destino(reclamo) {
            BotonPrincipal(titulo: "Comprar ahora", icono: "ticket.fill") { comprar(destino) }
        } else {
            BotonSecundario(titulo: "Ver cartelera") { verCartelera() }
        }
    }
}
