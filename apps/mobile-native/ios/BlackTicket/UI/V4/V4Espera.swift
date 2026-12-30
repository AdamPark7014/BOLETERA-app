import SwiftUI

// Agotado, lista de espera y aviso de «se liberó un lugar» con el sistema v4 (maquetas 86 a 89). Lo que se dice, a quién se apunta y lo
// que cuesta lo siguen decidiendo las mismas pantallas y el mismo API: aquí solo cambia cómo se ve.

// MARK: Agotado y «Te apuntamos» (86 y 87)

enum V4EsperaLogica {
    /// Todas las zonas del evento están agotadas (con zonas puestas a la venta). Es la misma cuenta de `EventoZonasView`.
    static func todoAgotado(_ evento: EventoCatalogo) -> Bool {
        !evento.offers.isEmpty && !evento.offers.contains { (o: Oferta) -> Bool in !o.agotada }
    }

    /// «1 boleto · Precio original $502.20». Sin precio en el aviso, solo la cantidad (no se inventa un precio).
    static func lineaDeBoletos(cantidad: Int, precio: Double?) -> String {
        let boletos: String = CompraTextos.boletos(max(1, cantidad))
        guard let precio, precio > 0 else { return boletos }
        return boletos + " · Precio original " + Formato.precio(precio)
    }

    /// La fracción que queda del turno de compra (1 = recién abierto, 0 = vencido). `ventana` es lo que dura el turno según el API; si
    /// el API no lo dice, se usa lo que quedaba al abrir la pantalla.
    static func fraccionDelTurno(segundos: Int?, ventana: Int?, alAbrir: Int?) -> Double {
        guard let segundos, segundos > 0 else { return 0 }
        let total: Int = max(ventana ?? alAbrir ?? segundos, segundos)
        return min(1, max(0, Double(segundos) / Double(total)))
    }
}

/// La tarjeta de un evento sin boletos: «Agotado» con su botón de lista de espera, o, ya apuntada la persona, «Te apuntamos a la lista».
/// Debajo, la invitación a la reventa si el evento la permite.
@MainActor
struct V4EventoAgotado: View {
    @Environment(\.piel) private var piel
    let evento: EventoCatalogo
    let enLista: Bool
    let pedirEspera: () -> Void

    var body: some View {
        let c: V4Colores = piel.v4
        VStack(spacing: V4Espacio.s3) {
            V4Tarjeta(relleno: V4Espacio.s4) {
                VStack(alignment: .leading, spacing: V4Espacio.s4) {
                    HStack(alignment: .top, spacing: V4Espacio.s3) {
                        if enLista {
                            V4IconoDeAccion(clave: "lista_espera_lista", glifo: "check-circle", color: V4Modulos.esmeralda, lado: 52)
                        } else {
                            V4IconoDeAccion(clave: "agotado", glifo: "timer", color: V4Modulos.ambar, lado: 52)
                        }
                        VStack(alignment: .leading, spacing: V4Espacio.s1) {
                            Text(enLista ? "Te apuntamos a la lista de espera" : "Agotado")
                                .font(V4Rol.seccion.font)
                                .foregroundStyle(c.tx)
                                .fixedSize(horizontal: false, vertical: true)
                                .accessibilityAddTraits(.isHeader)
                            Text(enLista
                                 ? "Si se libera un boleto, te avisamos."
                                 : "Únete a la lista de espera y te avisamos si se libera un boleto.")
                                .font(V4Rol.cuerpo.font)
                                .foregroundStyle(c.tx2)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                    }
                    if !enLista {
                        // El nombre accesible conserva «Avisarme si se libera»: es lo que busca VoiceOver y la prueba de capturas.
                        V4Boton(titulo: "Lista de espera", glifo: "bell", estilo: .principal, accion: pedirEspera)
                            .accessibilityLabel("Lista de espera: Avisarme si se libera")
                            .accessibilityIdentifier("agotado.lista-de-espera")
                    }
                }
            }
            .accessibilityElement(children: .contain)
            if evento.allowResale {
                V4InvitacionReventa(evento: evento)
            }
        }
    }
}

/// «¿Prefieres un boleto de reventa?» con su botón: la misma pantalla de reventa de siempre.
@MainActor
struct V4InvitacionReventa: View {
    @Environment(\.piel) private var piel
    let evento: EventoCatalogo

    var body: some View {
        let c: V4Colores = piel.v4
        V4Tarjeta(relleno: V4Espacio.s4) {
            VStack(alignment: .leading, spacing: V4Espacio.s3) {
                HStack(alignment: .top, spacing: V4Espacio.s3) {
                    V4IconoModulo("reventa", lado: 44)
                    VStack(alignment: .leading, spacing: V4Espacio.s1) {
                        Text("¿Prefieres un boleto de reventa?")
                            .font(V4Rol.fuerte.font)
                            .foregroundStyle(c.tx)
                            .fixedSize(horizontal: false, vertical: true)
                        Text("Boletos de otros compradores, verificados, con QR nuevo al comprar.")
                            .font(Font.custom(V4Fuente.regular, size: 15, relativeTo: .subheadline))
                            .foregroundStyle(c.tx2)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
                NavigationLink {
                    ReventaView(eventId: evento.id, tituloEvento: evento.title)
                } label: {
                    Text("Ver boletos en reventa")
                        .font(V4Rol.fuerte.font)
                        .foregroundStyle(c.tx)
                        .frame(maxWidth: .infinity, minHeight: 52)
                        .background(Capsule(style: .continuous).fill(c.bg2))
                        .contentShape(Capsule(style: .continuous))
                }
                .buttonStyle(V4EstiloPulsado(hundimiento: 0.97))
                .accessibilityIdentifier("agotado.ver-reventa")
            }
        }
    }
}

// MARK: Aviso «se liberó un lugar» (88 y 89)

/// El encabezado del aviso: cartel, el evento, cuándo y cuántos boletos con su precio original.
@MainActor
struct V4EsperaEncabezado: View {
    @Environment(\.piel) private var piel
    let reclamo: CompraReclamo
    /// El turno ya se acabó: el encabezado se atenúa.
    var atenuado = false

    var body: some View {
        let c: V4Colores = piel.v4
        let cantidad: Int = EsperaComprador.cantidad(reclamo.cantidad)
        let cuando: String = Formato.fechaEvento(reclamo.inicioEvento, zona: Formato.zonaDelEvento(reclamo.zonaHorariaId)).conInicialMayuscula
        V4Tarjeta(relleno: V4Espacio.s3) {
            HStack(alignment: .top, spacing: V4Espacio.s3) {
                CarteleraCartel(
                    url: Configuracion.urlImagen(reclamo.imagenEvento),
                    categoria: nil,
                    id: reclamo.slugEvento ?? reclamo.eventoId ?? reclamo.tituloEvento,
                    titulo: reclamo.tituloEvento
                )
                .frame(width: 64, height: 84)
                .clipShape(RoundedRectangle(cornerRadius: V4Radio.sm, style: .continuous))
                .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: V4Espacio.s1) {
                    Text(reclamo.tituloEvento)
                        .font(V4Rol.seccion.font)
                        .foregroundStyle(c.tx)
                        .lineLimit(3)
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityAddTraits(.isHeader)
                    if !cuando.isEmpty {
                        V4Renglones(linea: cuando)
                            .font(Font.custom(V4Fuente.regular, size: 15, relativeTo: .subheadline))
                            .foregroundStyle(c.tx2)
                    }
                    V4Renglones(linea: V4EsperaLogica.lineaDeBoletos(cantidad: cantidad, precio: reclamo.precio))
                        .font(Font.custom(V4Fuente.regular, size: 15, relativeTo: .subheadline))
                        .foregroundStyle(c.tx2)
                        .fixedSize(horizontal: false, vertical: true)
                    if !atenuado, let total = EsperaRonda8.totalAPagar(precio: reclamo.precio, cantidad: cantidad) {
                        Text(total + ". " + EsperaRonda8.notaTotal)
                            .font(Font.custom(V4Fuente.regular, size: 14, relativeTo: .footnote))
                            .foregroundStyle(c.tx3)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
        .opacity(atenuado ? 0.62 : 1)
        .accessibilityElement(children: .combine)
    }
}

/// «Tiempo para comprar»: el anillo que se vacía con el turno, los minutos grandes y lo que pasa si no se compra. En rojo con menos de
/// 2 minutos. Si el API no manda cuándo vence, esta tarjeta no se dibuja (se decide fuera).
@MainActor
struct V4EsperaReloj: View {
    @Environment(\.piel) private var piel
    @ScaledMetric(relativeTo: .largeTitle) private var lado: CGFloat = 140
    let segundos: Int
    /// Cuánto dura el turno según el API (`claimWindowSeconds`); `nil` si el API no lo dice.
    let ventana: Int?
    /// Lo que quedaba cuando se abrió la pantalla: la referencia del anillo si el API no dice la ventana.
    let alAbrir: Int?
    /// En la hoja baja del iPad: anillo chico a la izquierda y el texto al lado, para que la cuenta se vea sin desplazar.
    var compacto = false

    var body: some View {
        let c: V4Colores = piel.v4
        let urgente: Bool = EsperaComprador.esUrgente(segundos)
        let color: Color = urgente ? c.bad : V4Oro.c500
        let fraccion: Double = V4EsperaLogica.fraccionDelTurno(segundos: segundos, ventana: ventana, alAbrir: alAbrir)
        V4Tarjeta(relleno: V4Espacio.s4) {
            if compacto {
                HStack(spacing: V4Espacio.s4) {
                    ZStack {
                        anillo(fraccion, color, c, grosor: 8)
                        Text(EsperaComprador.tiempoRestanteTexto(segundos))
                            .v4(.cifraS)
                            .foregroundStyle(urgente ? c.bad : c.tx)
                            .minimumScaleFactor(0.6)
                            .lineLimit(1)
                            .padding(.horizontal, V4Espacio.s3)
                    }
                    .frame(width: 96, height: 96)
                    VStack(alignment: .leading, spacing: V4Espacio.s1) {
                        Text("Tiempo para comprar")
                            .font(V4Rol.fuerte.font)
                            .foregroundStyle(c.tx)
                        Text("Si no compras, el lugar pasa al siguiente de la lista.")
                            .font(Font.custom(V4Fuente.regular, size: 15, relativeTo: .subheadline))
                            .foregroundStyle(c.tx2)
                    }
                    .fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
            } else {
            VStack(spacing: V4Espacio.s3) {
                Text("Tiempo para comprar")
                    .font(V4Rol.fuerte.font)
                    .foregroundStyle(c.tx)
                ZStack {
                    anillo(fraccion, color, c, grosor: 10)
                    VStack(spacing: 0) {
                        Text(EsperaComprador.tiempoRestanteTexto(segundos))
                            .v4(.cifraXL)
                            .foregroundStyle(urgente ? c.bad : c.tx)
                            .minimumScaleFactor(0.6)
                            .lineLimit(1)
                        Text("para comprar")
                            .font(Font.custom(V4Fuente.regular, size: 14, relativeTo: .footnote))
                            .foregroundStyle(c.tx2)
                    }
                    .padding(.horizontal, V4Espacio.s6)
                }
                .frame(width: min(lado, 240), height: min(lado, 240))
                .padding(.vertical, V4Espacio.s2)
                Text("Si no compras, el lugar pasa al siguiente de la lista.")
                    .font(Font.custom(V4Fuente.regular, size: 15, relativeTo: .subheadline))
                    .foregroundStyle(c.tx2)
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .frame(maxWidth: .infinity)
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Tiempo para comprar")
        .accessibilityValue(EsperaComprador.tiempoHablado(segundos))
        .accessibilityAddTraits(.updatesFrequently)
    }

    @ViewBuilder private func anillo(_ fraccion: Double, _ color: Color, _ c: V4Colores, grosor: CGFloat) -> some View {
        Circle().stroke(c.line, lineWidth: grosor)
        Circle()
            .trim(from: 0, to: fraccion)
            .stroke(color, style: StrokeStyle(lineWidth: grosor, lineCap: .round))
            .rotationEffect(.degrees(-90))
            .animation(.linear(duration: 1), value: fraccion)
    }
}

/// Tarjeta de lo que se acabó: «Tu tiempo terminó» (el turno corrió y se agotó) o el motivo de la falla del enlace.
@MainActor
struct V4EsperaVencida: View {
    @Environment(\.piel) private var piel
    let titulo: String
    let detalle: String

    var body: some View {
        let c: V4Colores = piel.v4
        V4Tarjeta(relleno: V4Espacio.s5) {
            VStack(spacing: V4Espacio.s3) {
                ZStack {
                    Circle().fill(c.badBg).frame(width: 72, height: 72)
                    V4Glifo("timer", .relleno, tam: 34)
                        .foregroundStyle(c.bad)
                }
                .accessibilityHidden(true)
                Text(titulo)
                    .font(V4Rol.titulo.font)
                    .foregroundStyle(c.tx)
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityAddTraits(.isHeader)
                Text(detalle)
                    .font(V4Rol.cuerpo.font)
                    .foregroundStyle(c.tx2)
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .frame(maxWidth: .infinity)
        }
    }
}

/// Lo que se ve en la pantalla del aviso con el sistema v4. Las decisiones (a dónde ir, cuándo se acabó) las toma `ReclamoEsperaView`.
@MainActor
struct V4ReclamoContenido: View {
    @Environment(\.piel) private var piel
    let reclamo: CompraReclamo
    let segundos: Int?
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    @State private var alAbrir: Int? = nil

    private var vencida: Bool { CompraReloj.haVencido(segundos) }

    var body: some View {
        let c: V4Colores = piel.v4
        VStack(spacing: V4Espacio.s4) {
            if !vencida {
                // El aviso de siempre («Se liberó un lugar para ti») sigue a la vista, ahora como encabezado de la pantalla.
                Text("Se liberó un lugar para ti")
                    .font(V4Rol.seccion.font)
                    .foregroundStyle(c.tx)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityAddTraits(.isHeader)
            }
            V4EsperaEncabezado(reclamo: reclamo, atenuado: vencida)
            if vencida {
                V4EsperaVencida(titulo: "Tu tiempo terminó", detalle: "El lugar pasó al siguiente de la lista.")
                if reclamo.eventoId != nil {
                    reventa
                }
            } else {
                if let segundos {
                    V4EsperaReloj(segundos: segundos, ventana: reclamo.ventanaSegundos, alAbrir: alAbrir,
                        compacto: UIDevice.current.userInterfaceIdiom == .pad && !Adaptable.esLetraGrande(tamanoLetra))
                }
                V4Tarjeta(relleno: V4Espacio.s4) {
                    HStack(alignment: .top, spacing: V4Espacio.s3) {
                        V4Glifo("users", .relleno, tam: 22)
                            .foregroundStyle(c.goldText)
                            .accessibilityHidden(true)
                        Text("Al pagar eliges quiénes van: adultos, niños u otros tipos de boleto, y ves el precio de cada uno antes de pagar.")
                            .font(Font.custom(V4Fuente.regular, size: 15, relativeTo: .subheadline))
                            .foregroundStyle(c.tx2)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
                if EsperaComprador.destino(reclamo) == nil {
                    BannerAviso(texto: "No pudimos abrir el evento desde este aviso. Búscalo en la cartelera.", tipo: .aviso)
                }
            }
        }
        .onChange(of: segundos, initial: true) { _, nuevo in
            if alAbrir == nil, let nuevo, nuevo > 0 { alAbrir = nuevo }
        }
    }

    @ViewBuilder
    private var reventa: some View {
        if let id = reclamo.eventoId {
            V4InvitacionReventaPorId(eventId: id, titulo: reclamo.tituloEvento)
        }
    }
}

/// «¿Prefieres un boleto de reventa?» cuando solo se conoce el evento por su id (el aviso no trae el catálogo).
@MainActor
struct V4InvitacionReventaPorId: View {
    @Environment(\.piel) private var piel
    let eventId: String
    let titulo: String

    var body: some View {
        let c: V4Colores = piel.v4
        V4Tarjeta(relleno: V4Espacio.s4) {
            VStack(alignment: .leading, spacing: V4Espacio.s3) {
                HStack(alignment: .top, spacing: V4Espacio.s3) {
                    V4IconoModulo("reventa", lado: 44)
                    VStack(alignment: .leading, spacing: V4Espacio.s1) {
                        Text("¿Prefieres un boleto de reventa?")
                            .font(V4Rol.fuerte.font)
                            .foregroundStyle(c.tx)
                            .fixedSize(horizontal: false, vertical: true)
                        Text("Boletos de otros compradores, verificados, con QR nuevo al comprar.")
                            .font(Font.custom(V4Fuente.regular, size: 15, relativeTo: .subheadline))
                            .foregroundStyle(c.tx2)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
                NavigationLink {
                    ReventaView(eventId: eventId, tituloEvento: titulo)
                } label: {
                    Text("Ver boletos en reventa")
                        .font(V4Rol.fuerte.font)
                        .foregroundStyle(c.tx)
                        .frame(maxWidth: .infinity, minHeight: 52)
                        .background(Capsule(style: .continuous).fill(c.bg2))
                        .contentShape(Capsule(style: .continuous))
                }
                .buttonStyle(V4EstiloPulsado(hundimiento: 0.97))
                .accessibilityIdentifier("espera.ver-reventa")
            }
        }
    }
}

/// Los botones de abajo del aviso: «Comprar ahora» mientras hay tiempo y «Ver cartelera» siempre.
@MainActor
struct V4ReclamoAcciones: View {
    @Environment(\.piel) private var piel
    let reclamo: CompraReclamo
    let segundos: Int?
    let comprar: (String) -> Void
    let verCartelera: () -> Void

    var body: some View {
        VStack(spacing: V4Espacio.s1) {
            if !CompraReloj.haVencido(segundos), let destino = EsperaComprador.destino(reclamo) {
                V4Boton(titulo: "Comprar ahora", glifo: "ticket", estilo: .principal) { comprar(destino) }
                    .accessibilityIdentifier("espera.comprar-ahora")
                V4Boton(titulo: "Ver cartelera", estilo: .texto, accion: verCartelera)
                    .accessibilityIdentifier("espera.ver-cartelera")
            } else {
                // Se acabó el tiempo, o el aviso no trae a dónde ir: «Ver cartelera» es la acción de la pantalla.
                V4Boton(titulo: "Ver cartelera", glifo: "ticket", estilo: .principal, accion: verCartelera)
                    .accessibilityIdentifier("espera.ver-cartelera")
            }
        }
    }
}
