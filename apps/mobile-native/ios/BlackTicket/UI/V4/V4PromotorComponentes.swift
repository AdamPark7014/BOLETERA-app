import SwiftUI

// Promotor v4 · piezas compartidas por Ventas, Entradas y Perfil: la página que se desplaza, el saludo, el selector de evento con su cartel,
// la tarjeta, el anillo, la barra, los estados (cargando, vacío, error, sin señal, sin permiso) y los botones de acción. Todo lee la piel
// (`piel.v4`) y el tinte (`\.v4Tinte`); ninguna pieza trae un color propio.

extension V4Rol {
    /// Título dentro de una tarjeta («Ritmo de venta», «Por zona»): 17 pt, 650.
    static let promotorTitulo = V4Rol(fuente: V4Fuente.semibold, tam: 17, estilo: .headline, linea: 22, rastro: 0, natural: 1.3)
    /// Nombre del evento en el selector: 15.5 pt, 650.
    static let promotorSelector = V4Rol(fuente: V4Fuente.semibold, tam: 15.5, estilo: .subheadline, linea: 19, rastro: 0, natural: 1.3)
    /// Valor de una fila de tarjeta («Disponibles 203»): 20 pt, ancho.
    static let promotorFila = V4Rol(fuente: V4Fuente.anchoBold, tam: 20, estilo: .title3, linea: 24, rastro: -0.01, natural: 1.088, cifras: true)
    /// La cifra grande de la tarjeta de avance: 46 pt, ancho.
    static let promotorCifra = V4Rol(fuente: V4Fuente.anchoBold, tam: 46, estilo: .largeTitle, linea: 50, rastro: -0.04, natural: 1.088, cifras: true)
    /// Texto de botón de acción: 15 pt.
    static let promotorBoton = V4Rol(fuente: V4Fuente.semibold, tam: 15, estilo: .subheadline, linea: 20, rastro: 0, natural: 1.3)
}

// MARK: Página

/// El marco de una pantalla del promotor: columna que se desplaza (se jala para actualizar), margen de 20, ancho máximo centrado y el fondo v4.
struct V4PromotorPagina<Contenido: View>: View {
    var columnaMax: CGFloat = PromotorMedidas.anchoMaximo
    let alRefrescar: () async -> Void
    @ViewBuilder var contenido: () -> Contenido

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: V4Espacio.s4) {
                contenido()
            }
            .padding(.horizontal, V4Espacio.margen)
            .padding(.top, V4Espacio.s2)
            .padding(.bottom, V4Espacio.s8)
            .columnaCentrada(maximo: columnaMax)
        }
        .scrollIndicators(.hidden)
        .refreshable { await alRefrescar() }
        .v4Fondo()
        .v4ScrimBarraEstado()
    }
}

// MARK: Cabecera

/// Arriba de cada pantalla: el título (con el saludo en Ventas), su renglón de apoyo y, con un evento a la vista, el selector.
struct V4PromotorCabecera: View {
    @Environment(\.piel) private var piel
    let titulo: String
    var subtitulo: String? = nil
    var evento: PromotorEvento? = nil
    /// «1 de 3 eventos»; `nil` con un solo evento.
    var posicion: String? = nil
    var puedeCambiar = false
    var alElegir: () -> Void = {}

    var body: some View {
        let c: V4Colores = piel.v4
        VStack(alignment: .leading, spacing: V4Espacio.s3) {
            VStack(alignment: .leading, spacing: 2) {
                Text(titulo)
                    .v4(.titulo)
                    .foregroundStyle(c.tx)
                    .lineLimit(2)
                    .minimumScaleFactor(0.7)
                    .accessibilityAddTraits(.isHeader)
                if let subtitulo, !subtitulo.isEmpty {
                    Text(subtitulo)
                        .font(V4Rol.etiqueta.font)
                        .foregroundStyle(c.tx3)
                        .lineLimit(2)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            if let evento {
                V4PromotorSelector(evento: evento, posicion: posicion, puedeCambiar: puedeCambiar, accion: alElegir)
            }
        }
    }
}

/// El selector de evento: una pastilla de 52 pt con el cartel, el nombre, la fecha y, si hay más de un evento, la flecha. Con varios
/// eventos es un botón que abre la lista; con uno solo, solo informa.
struct V4PromotorSelector: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    let evento: PromotorEvento
    var posicion: String? = nil
    let puedeCambiar: Bool
    let accion: () -> Void

    private var letraGrande: Bool { Adaptable.esLetraGrande(tamanoLetra) }

    var body: some View {
        if puedeCambiar {
            Button {
                Haptica.toque(.light)
                accion()
            } label: {
                pastilla
            }
            .buttonStyle(V4EstiloPulsado(hundimiento: 0.98))
            .accessibilityLabel("Evento: \(evento.titulo). \(posicion ?? ""). Toca para cambiar de evento.")
            .accessibilityIdentifier(PromotorEstadosLista.identificador(.variosEventos))
        } else {
            pastilla
                .accessibilityElement(children: .combine)
                .accessibilityIdentifier(PromotorEstadosLista.identificador(.unEvento))
        }
    }

    /// La fecha del evento. Con letra muy grande se parte entre el día y la hora («lun 28 dic» / «06:45 · hoy»), nunca a media fecha.
    @ViewBuilder private var cuando: some View {
        let texto: String = V4PromotorTexto.cuandoDelEvento(evento, ahora: Date())
        let partes: [String] = texto.components(separatedBy: PromotorTextoLinea.separador)
        if letraGrande, partes.count > 1 {
            V4Renglones([partes[0], partes.dropFirst().joined(separator: PromotorTextoLinea.separador)])
        } else {
            Text(texto).lineLimit(letraGrande ? 2 : 1)
        }
    }

    private var pastilla: some View {
        let c: V4Colores = piel.v4
        let forma: RoundedRectangle = RoundedRectangle(cornerRadius: 26, style: .continuous)
        return HStack(spacing: V4Espacio.s3) {
            V4Arte(url: Configuracion.urlImagen(evento.imagen), glifo: "ticket")
                .frame(width: 34, height: 38)
                .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
            VStack(alignment: .leading, spacing: 1) {
                Text(evento.titulo)
                    .font(V4Rol.promotorSelector.font)
                    .foregroundStyle(c.tx)
                    .lineLimit(letraGrande ? 3 : 1)
                cuando
                    .font(V4Rol.meta.font)
                    .foregroundStyle(c.tx3)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            if puedeCambiar {
                V4Glifo("caret-down", .regular, tam: 18)
                    .foregroundStyle(c.tx3)
            }
        }
        .padding(.leading, 8)
        .padding(.trailing, V4Espacio.s4)
        .padding(.vertical, 7)
        .frame(minHeight: 52)
        .background {
            forma.fill(c.card).v4Sombra(1, radio: 26, c)
        }
        .overlay {
            forma.strokeBorder(c.line, lineWidth: 1)
        }
        .contentShape(forma)
    }
}

// MARK: Tarjeta

/// Una tarjeta del promotor: la de v4 (una capa, esquinas de 22, sombra 1) con el relleno de la maqueta (14 arriba y 16 a los lados).
struct V4PromotorTarjeta<Contenido: View>: View {
    var relleno: EdgeInsets = EdgeInsets(top: 14, leading: 16, bottom: 14, trailing: 16)
    var espacio: CGFloat = 10
    @ViewBuilder var contenido: () -> Contenido

    var body: some View {
        V4Tarjeta(relleno: 0) {
            VStack(alignment: .leading, spacing: espacio) {
                contenido()
            }
            .padding(relleno)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

/// El título de una tarjeta («Por zona»).
struct V4PromotorTitulo: View {
    @Environment(\.piel) private var piel
    let texto: String

    var body: some View {
        Text(texto)
            .v4(.promotorTitulo)
            .foregroundStyle(piel.v4.tx)
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityAddTraits(.isHeader)
    }
}

// MARK: Anillo y barra

/// El anillo de avance: pista del lavado del evento y arco del acento, con algo en el centro. `fraccion` va de 0 a 1.
struct V4PromotorAnillo<Centro: View>: View {
    @Environment(\.v4Tinte) private var tinte
    @Environment(\.piel) private var piel
    let fraccion: Double
    var lado: CGFloat = 118
    var grosor: CGFloat = 12
    @ViewBuilder var centro: () -> Centro

    var body: some View {
        let f: CGFloat = CGFloat(min(1, max(0, fraccion)))
        ZStack {
            Circle()
                .stroke(piel.sobre == nil ? tinte.evSoft : piel.v4.bg2, lineWidth: grosor)
            if f > 0 {
                Circle()
                    .trim(from: 0, to: f)
                    .stroke(piel.sobre == nil ? tinte.ev : V4Degradado.brillo, style: StrokeStyle(lineWidth: grosor, lineCap: .round))
                    .rotationEffect(.degrees(-90))
                    .animation(V4Mov.suave, value: f)
            }
            centro()
        }
        .padding(grosor / 2)
        .frame(width: lado, height: lado)
    }
}

/// Una barra de 9 pt sobre la pista `bg2`. La cifra que la acompaña dice lo mismo: la barra sola no se lee con VoiceOver.
struct V4PromotorBarra: View {
    @Environment(\.piel) private var piel
    let fraccion: Double
    let color: Color
    var alto: CGFloat = 9

    var body: some View {
        let f: CGFloat = CGFloat(min(1, max(0, fraccion)))
        GeometryReader { (geo: GeometryProxy) in
            ZStack(alignment: .leading) {
                Capsule(style: .continuous).fill(piel.v4.bg2)
                if f > 0 {
                    Capsule(style: .continuous)
                        .fill(color)
                        .frame(width: max(alto, geo.size.width * f))
                }
            }
        }
        .frame(height: alto)
        .accessibilityHidden(true)
    }
}

// MARK: Estados

/// Cuando no hay nada que enseñar (sin eventos, sin acceso, sin señal o error al cargar): un glifo, qué pasa y dos salidas, «Actualizar» o
/// «Reintentar» y «Escribir a Black Ticket». Con el teléfono acostado el glifo va al lado del texto.
struct V4PromotorEstadoVacio: View {
    @Environment(\.piel) private var piel
    @Environment(\.openURL) private var abrirURL
    @Environment(\.verticalSizeClass) private var altoClase
    @Environment(SessionStore.self) private var sesion

    let titulo: String
    let detalle: String
    var estado: PromotorEstadoLista = .sinEventos
    var actualizando = false
    /// «Escribir a Black Ticket»: sobra cuando lo que falló es solo una pantalla y no la lista de eventos.
    var conSoporte = true
    let alActualizar: () -> Void

    private var apaisado: Bool { altoClase == .compact }

    var body: some View {
        Group {
            if apaisado {
                HStack(alignment: .center, spacing: V4Espacio.s6) {
                    insignia
                    textos
                }
            } else {
                VStack(spacing: V4Espacio.s4) {
                    insignia
                    textos
                }
            }
        }
        .padding(.vertical, apaisado ? V4Espacio.s4 : V4Espacio.s8)
        .frame(maxWidth: 520)
        .frame(maxWidth: .infinity)
    }

    private var insignia: some View {
        let c: V4Colores = piel.v4
        return ZStack {
            Circle().fill(c.bg2)
            V4Glifo(V4PromotorEstadoVista.glifo(estado), V4PromotorEstadoVista.pesoDelGlifo(estado), tam: 34)
                .foregroundStyle(c.tx3)
        }
        .frame(width: 84, height: 84)
        .accessibilityHidden(true)
    }

    private var textos: some View {
        let c: V4Colores = piel.v4
        return VStack(spacing: V4Espacio.s3) {
            Text(titulo)
                .v4(.seccion)
                .foregroundStyle(c.tx)
                .multilineTextAlignment(.center)
                .accessibilityAddTraits(.isHeader)
                .accessibilityIdentifier(PromotorEstadosLista.identificador(estado))
            Text(detalle)
                .font(V4Rol.cuerpo.font)
                .foregroundStyle(c.tx2)
                .multilineTextAlignment(.center)
            VStack(spacing: 10) {
                V4Boton(
                    titulo: PromotorEstadosLista.boton(estado), estilo: .principal, alto: 52, cargando: actualizando,
                    accion: alActualizar
                )
                .accessibilityIdentifier(PromotorEstadosLista.identificador(estado) + "-boton")
                if conSoporte {
                    V4Boton(titulo: "Escribir a Black Ticket", estilo: .tonal, alto: 52, accion: escribir)
                }
            }
            .padding(.top, V4Espacio.s1)
        }
    }

    private func escribir() {
        let cuenta: String? = PromotorSoporteTexto.cuenta(nombre: sesion.usuario?.nombreCompleto, correo: sesion.usuario?.email)
        if let url = Soporte.urlCorreo(
            para: Soporte.email,
            asunto: PromotorSoporteTexto.asunto,
            cuerpo: PromotorSoporteTexto.cuerpo(cuenta: cuenta)
        ) {
            abrirURL(url)
        }
    }
}

/// Mientras carga: la forma de lo que viene (el selector y tres tarjetas) en el gris de la tarjeta, con un latido suave.
struct V4PromotorEsqueleto: View {
    @Environment(\.piel) private var piel
    @Environment(\.accessibilityReduceMotion) private var sinMovimiento
    let texto: String
    var conSelector = true
    @State private var tenue = false

    var body: some View {
        let c: V4Colores = piel.v4
        VStack(spacing: V4Espacio.s4) {
            if conSelector {
                RoundedRectangle(cornerRadius: 26, style: .continuous).fill(c.card).frame(height: 52)
            }
            RoundedRectangle(cornerRadius: V4Radio.lg, style: .continuous).fill(c.card).frame(height: 150)
            RoundedRectangle(cornerRadius: V4Radio.lg, style: .continuous).fill(c.card).frame(height: 170)
            RoundedRectangle(cornerRadius: V4Radio.lg, style: .continuous).fill(c.card).frame(height: 150)
        }
        .opacity(tenue ? 0.5 : 1)
        .animation(
            sinMovimiento ? nil : Animation.easeInOut(duration: 0.9).repeatForever(autoreverses: true), value: tenue
        )
        .onAppear {
            if !sinMovimiento { tenue = true }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(texto)
    }
}

// MARK: Actualizado y avisos

/// «Actualizado hace 12 s», con un girador mientras se pide y «Actualizar» a mano. Con letra grande el texto y el botón van uno sobre otro.
struct V4PromotorActualizado: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    let actualizado: Date?
    let refrescando: Bool
    var alActualizar: (() -> Void)? = nil

    var body: some View {
        let apilar: Bool = PromotorLetraGrande.actualizadoApilado(
            letraGrande: Adaptable.esLetraGrande(tamanoLetra), conBoton: alActualizar != nil)
        Group {
            if apilar {
                apilado
            } else {
                ViewThatFits(in: .horizontal) {
                    enFila
                    apilado
                }
            }
        }
        .frame(maxWidth: .infinity)
        .frame(minHeight: V4Espacio.toqueMinimo)
    }

    private func mensaje(enUnaLinea: Bool) -> some View {
        let c: V4Colores = piel.v4
        return HStack(alignment: enUnaLinea ? VerticalAlignment.center : VerticalAlignment.top, spacing: 6) {
            if refrescando {
                ProgressView().controlSize(.small)
            } else {
                V4Glifo("clock-counter-clockwise", .regular, tam: 16)
                    .foregroundStyle(c.tx3)
            }
            TimelineView(.periodic(from: Date(), by: 1)) { contexto in
                Text(PromotorTiempo.haceTexto(desde: actualizado, ahora: contexto.date))
                    .font(V4Rol.meta.font)
                    .foregroundStyle(c.tx3)
                    .lineLimit(enUnaLinea ? 1 : nil)
                    .fixedSize(horizontal: enUnaLinea, vertical: true)
            }
        }
    }

    private var botonActualizar: some View {
        Button {
            alActualizar?()
        } label: {
            Text("Actualizar")
                .font(V4Rol.etiqueta.font)
                .foregroundStyle(piel.v4.goldText)
                .frame(minWidth: V4Espacio.toqueMinimo, minHeight: V4Espacio.toqueMinimo)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    private var enFila: some View {
        HStack(spacing: V4Espacio.s2) {
            mensaje(enUnaLinea: true)
            if alActualizar != nil {
                botonActualizar
            }
        }
    }

    private var apilado: some View {
        VStack(alignment: .center, spacing: 0) {
            mensaje(enUnaLinea: false)
            if alActualizar != nil {
                botonActualizar
            }
        }
    }
}

/// Un aviso en línea: lo que pasó con el refresco o una nota sobre el dinero. Una franja suave, sin borde.
struct V4PromotorAviso: View {
    enum Tono {
        case info
        case aviso
    }

    @Environment(\.piel) private var piel
    let texto: String
    var tono: Tono = .info

    var body: some View {
        let c: V4Colores = piel.v4
        let letra: Color = tono == .info ? c.info : c.warn
        let fondo: Color = tono == .info ? c.infoBg : c.warnBg
        return HStack(alignment: .top, spacing: 10) {
            V4Glifo(tono == .info ? "info" : "warning", .relleno, tam: 18)
                .foregroundStyle(letra)
            Text(texto)
                .font(V4Rol.meta.font)
                .foregroundStyle(c.tx)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(12)
        .background(RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous).fill(fondo))
        .accessibilityElement(children: .combine)
    }
}

/// Si el refresco falló pero ya hay datos a la vista, se dejan y se avisa (no se borra la pantalla).
struct V4PromotorAvisoRefresco: View {
    let resumen: PromotorResumenModelo

    var body: some View {
        if let aviso = resumen.aviso, resumen.estado.valor != nil {
            V4PromotorAviso(
                texto: "No se pudo actualizar. \(aviso) Se muestran los últimos datos que llegaron.", tono: .aviso)
        }
    }
}

// MARK: Botones

/// El estilo de los dos botones de acción de Ventas: pastilla de 48 pt, negra con letra champaña (principal) o gris tonal.
struct V4PromotorEstiloAccion: ButtonStyle {
    var principal = true

    func makeBody(configuration: Configuration) -> some View {
        V4PromotorCuerpoAccion(configuracion: configuration, principal: principal)
    }
}

private struct V4PromotorCuerpoAccion: View {
    @Environment(\.piel) private var piel
    @Environment(\.isEnabled) private var habilitado
    let configuracion: ButtonStyleConfiguration
    let principal: Bool

    var body: some View {
        let c: V4Colores = piel.v4
        let fondo: Color = habilitado ? (principal ? c.ink : c.bg2) : c.bg2
        let letra: Color = habilitado ? (principal ? c.onInk : c.tx) : c.tx3
        return configuracion.label
            .foregroundStyle(letra)
            .padding(.horizontal, 14)
            .frame(maxWidth: .infinity, minHeight: V4Espacio.toque)
            .background(Capsule(style: .continuous).fill(fondo))
            .scaleEffect(configuracion.isPressed ? 0.98 : 1)
            .brightness(configuracion.isPressed ? (c.oscuro ? 0.06 : -0.04) : 0)
            .animation(V4Mov.suave, value: configuracion.isPressed)
            .contentShape(Capsule(style: .continuous))
    }
}

/// La cara de un botón de acción: el glifo (o el girador) y el texto, en un renglón y a su ancho natural.
struct V4PromotorEtiquetaAccion: View {
    @Environment(\.dynamicTypeSize) private var tamanoDeLetra
    let texto: String
    let glifo: String
    var cargando = false

    var body: some View {
        HStack(spacing: 8) {
            if cargando {
                ProgressView()
                    .controlSize(.small)
                    .frame(width: 20, height: 20)
            } else {
                V4Glifo(glifo, .regular, tam: 20)
            }
            Text(texto)
                .font(V4Rol.promotorBoton.font)
                .v4Lineas(1)
                .multilineTextAlignment(.center)
        }
        .padding(.vertical, Adaptable.esLetraGrande(tamanoDeLetra) ? V4Espacio.s2 : 0)
        .fixedSize(horizontal: !Adaptable.esLetraGrande(tamanoDeLetra), vertical: false)
    }
}

/// Un renglón que abre otra pantalla («Estado de cuenta»): glifo en círculo, título, detalle y flecha, dentro de una tarjeta.
struct V4PromotorFilaAccion: View {
    @Environment(\.piel) private var piel
    let glifo: String
    var peso: V4Peso = .relleno
    let titulo: String
    var detalle: String? = nil
    /// Clave del ícono 3D; sin ella, el glifo en su círculo.
    var modulo: String? = nil
    let accion: () -> Void

    var body: some View {
        let c: V4Colores = piel.v4
        Button {
            Haptica.toque(.light)
            accion()
        } label: {
            HStack(spacing: V4Espacio.s3) {
                if let modulo, V4IconoModulo.tieneImagen(modulo) {
                    V4IconoModulo(modulo, lado: 40)
                } else {
                    ZStack {
                        Circle().fill(c.bg2)
                        V4Glifo(glifo, peso, tam: 20)
                            .foregroundStyle(c.tx2)
                    }
                    .frame(width: 40, height: 40)
                }
                VStack(alignment: .leading, spacing: 2) {
                    Text(titulo)
                        .font(V4Rol.fuerte.font)
                        .foregroundStyle(c.tx)
                        .multilineTextAlignment(.leading)
                    if let detalle {
                        Text(detalle)
                            .font(V4Rol.meta.font)
                            .foregroundStyle(c.tx3)
                            .multilineTextAlignment(.leading)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                V4Glifo("caret-right", .regular, tam: 16)
                    .foregroundStyle(c.tx3)
            }
            .padding(.horizontal, V4Espacio.s4)
            .padding(.vertical, V4Espacio.s3)
            .frame(maxWidth: .infinity, minHeight: 64, alignment: .leading)
            .contentShape(Rectangle())
        }
        .buttonStyle(V4EstiloPulsado(hundimiento: 0.98))
        .background {
            RoundedRectangle(cornerRadius: V4Radio.lg, style: .continuous)
                .fill(c.card)
                .v4Sombra(1, radio: V4Radio.lg, c)
        }
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isButton)
    }
}
