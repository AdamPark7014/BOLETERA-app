import SwiftUI

// «Editar evento» y «Publicar evento» en el sistema v4 (maquetas `50-editar-evento`, `51-editar-abajo` y `52-publicar`): la barra con el
// botón de atrás, la tarjeta del evento con el resplandor de su color, la tarjeta oscura de publicación con su anillo, las filas de
// colores de «Evento», «Venta» y «Más», y la hoja de la lista de comprobación con su botón negro abajo.
// Aquí solo están las piezas; la lógica y las hojas siguen en `AdminEvEditarView` y `AdminEvRiesgoPublicar`.

// MARK: Lógica sin pantalla

enum V4AdminEdicionLogica {

    /// «vie 12 mar · 20:30» (24 h); con año si no es el de este año. Vacío si el texto no es «AAAA-MM-DDTHH:mm».
    static func fechaDelEncabezado(_ local: String, anioActual: Int) -> String {
        guard let momento = AdminEvFecha.partes(local) else { return "" }
        var dia: String = AdminEvFecha.etiquetaDelDia(local)
        if momento.anio != anioActual { dia += " \(momento.anio)" }
        return "\(dia) · " + String(format: "%02d:%02d", momento.hora, momento.minuto)
    }

    /// Los números que trae un texto, en orden («Canales: 80 % (debe ser 100 %)» → «80», «100»).
    static func numeros(_ texto: String) -> [String] {
        var salida: [String] = []
        var actual: String = ""
        func cerrar() {
            let limpio: String = actual.trimmingCharacters(in: CharacterSet(charactersIn: ".,"))
            if !limpio.isEmpty { salida.append(limpio) }
            actual = ""
        }
        for c in texto {
            let esDigito: Bool = c >= "0" && c <= "9"
            if esDigito || ((c == "." || c == ",") && !actual.isEmpty) {
                actual.append(c)
            } else {
                cerrar()
            }
        }
        cerrar()
        return salida
    }

    /// La línea roja de una fila de «Editar evento» («Falta la ventana de venta», «Suman 80 %, deben sumar 100 %»): sale del punto de
    /// la lista de comprobación que bloquea; `nil` si el punto no bloquea. Es el mensaje del servidor, sin el paréntesis ni lo que sigue.
    static func avisoDeUnPunto(_ punto: AdminEvPunto) -> String? {
        guard punto.bloquea else { return nil }
        let mensaje: String = punto.mensaje.trimmingCharacters(in: .whitespacesAndNewlines)
        if punto.id == "channels", let corte = mensaje.range(of: "debe ser") {
            let actual: String? = numeros(String(mensaje[..<corte.lowerBound])).last
            let esperado: String? = numeros(String(mensaje[corte.upperBound...])).first
            if let actual, let esperado { return "Suman \(actual) %, deben sumar \(esperado) %" }
        }
        var corto: String = mensaje
        if let r = corto.range(of: " (") { corto = String(corto[..<r.lowerBound]) }
        if let r = corto.range(of: ". ") { corto = String(corto[..<r.lowerBound]) }
        corto = corto.trimmingCharacters(in: CharacterSet(charactersIn: ". ").union(.whitespacesAndNewlines))
        return corto.isEmpty ? punto.titulo : corto
    }

    /// El aviso de la fila que arregla `arreglo`: el del primer punto que bloquea y lleva a esa hoja.
    static func aviso(para arreglo: AdminEvArreglo, en lista: AdminEvListaDePublicacion?) -> String? {
        guard let lista else { return nil }
        for punto in lista.ordenados where punto.bloquea && AdminEvEdicion.arregloDelPunto(punto) == arreglo {
            return avisoDeUnPunto(punto)
        }
        return nil
    }

    /// El título de la tarjeta de publicación: lo que falta (en un evento publicado, «por corregir»); si no falta nada, el resumen de siempre.
    static func titularDeLaRevision(_ lista: AdminEvListaDePublicacion, borrador: Bool) -> String {
        if !lista.listo { return V4AdminLogica.cosasPorCorregir(max(lista.bloqueos, 1), publicado: !borrador) }
        return lista.resumen
    }

    /// «7/9» en el anillo.
    static func textoDelAnillo(_ lista: AdminEvListaDePublicacion) -> String {
        "\(max(lista.cumplidos, 0))/\(max(lista.total, 0))"
    }
}

// MARK: Barra de arriba

/// El encabezado fijo de una pantalla o una hoja: lo que se desliza por debajo se funde con el fondo en vez de cortarse a secas.
private struct V4CabeceraFundida: ViewModifier {
    @Environment(\.piel) private var piel
    let fondo: Color?

    func body(content: Content) -> some View {
        content
            .background { pintura }
            .overlay(alignment: .bottom) {
                pintura
                    .frame(height: V4Espacio.s3)
                    .mask(LinearGradient(colors: [.black, .clear], startPoint: .top, endPoint: .bottom))
                    .offset(y: V4Espacio.s3)
                    .allowsHitTesting(false)
                    .accessibilityHidden(true)
            }
            .zIndex(1)
    }

    /// El color de quien lo pide o el fondo de la pantalla, con el baño del módulo si lo hay.
    @ViewBuilder private var pintura: some View {
        if let fondo { fondo } else { V4FondoLavado() }
    }
}

/// El pie fijo de una pantalla o una hoja: el contenido se funde con él al llegar abajo, igual que con el encabezado.
private struct V4PieFundido: ViewModifier {
    @Environment(\.piel) private var piel
    let fondo: Color?

    func body(content: Content) -> some View {
        let bg: Color = fondo ?? piel.v4.bg
        content
            .background(bg.ignoresSafeArea(edges: .bottom))
            .overlay(alignment: .top) {
                LinearGradient(colors: [bg.opacity(0), bg], startPoint: .top, endPoint: .bottom)
                    .frame(height: V4Espacio.s5)
                    .offset(y: -V4Espacio.s5)
                    .allowsHitTesting(false)
                    .accessibilityHidden(true)
            }
    }
}

extension View {
    func v4PieFundido(fondo: Color? = nil) -> some View { modifier(V4PieFundido(fondo: fondo)) }
    /// `fondo`: el de la pantalla, si no es el del sistema v4 (la Puerta).
    func v4CabeceraFundida(fondo: Color? = nil) -> some View { modifier(V4CabeceraFundida(fondo: fondo)) }
}

/// El botón de atrás en vidrio a la izquierda y el título al centro (la pantalla de edición no lleva barra del sistema).
struct V4AdminBarraEdicion: View {
    @Environment(\.piel) private var piel
    @Environment(\.v4Modulo) private var modulo
    let titulo: String
    /// Con dos columnas el contenido llega a 1080; la barra empieza siempre en la misma línea que lo de abajo.
    var dosColumnas = false
    let alAtras: () -> Void

    var body: some View {
        let c: V4Colores = piel.v4
        VStack(alignment: .leading, spacing: V4Espacio.s3) {
            V4BotonRedondo(glifo: "caret-left", etiqueta: "Atrás", peso: .negrita, lado: 44, accion: alAtras)
            HStack(spacing: V4Espacio.s3) {
                if let modulo { V4IconoModulo(modulo, lado: 52) }
                Text(titulo)
                    .v4(.titulo)
                    .foregroundStyle(c.tx)
                    .lineLimit(2)
                    .minimumScaleFactor(0.8)
                    .accessibilityAddTraits(.isHeader)
            }
        }
        .frame(maxWidth: dosColumnas ? 1080 : Adaptable.anchoPanel, alignment: .leading)
        .frame(maxWidth: .infinity)
        .padding(.horizontal, V4Espacio.margen)
        .padding(.vertical, V4Espacio.s2)
        .v4CabeceraFundida()
    }
}

// MARK: Tarjeta del evento

/// Un estado con su punto («● Borrador»): gris para un borrador, de color para lo demás.
struct V4AdminChipConPunto: View {
    @Environment(\.piel) private var piel
    let texto: String
    var tono: V4TonoChip = .neutro

    var body: some View {
        let c: V4Colores = piel.v4
        let par: (fondo: Color, letra: Color) = colores(c)
        HStack(spacing: V4Espacio.s2) {
            Circle().fill(par.letra).frame(width: 8, height: 8).accessibilityHidden(true)
            Text(texto)
                .font(V4Rol.etiqueta.font)
                .lineLimit(1)
        }
        .foregroundStyle(par.letra)
        .padding(.horizontal, V4Espacio.s3)
        .frame(minHeight: 30)
        .background(Capsule(style: .continuous).fill(par.fondo))
        .fixedSize(horizontal: true, vertical: false)
        .accessibilityElement(children: .combine)
    }

    private func colores(_ c: V4Colores) -> (fondo: Color, letra: Color) {
        switch tono {
        case .ok: return (c.okBg, c.ok)
        case .aviso: return (c.warnBg, c.warn)
        case .malo: return (c.badBg, c.bad)
        case .info: return (c.infoBg, c.info)
        default: return (c.bg2, c.tx2)
        }
    }
}

/// El evento que se edita: cartel, estado, título, cuándo y dónde, sobre un resplandor del color del evento.
struct V4AdminEncabezadoEdicion: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    let evento: AdminEvEditable
    /// El año que se da por «este año» (los eventos de otro año llevan el suyo).
    var anioActual: Int = Calendar.current.component(.year, from: Date())

    private var apilado: Bool { tamanoLetra >= .accessibility2 }

    private var cuando: String {
        let texto: String = V4AdminEdicionLogica.fechaDelEncabezado(evento.inicioLocal, anioActual: anioActual)
        if texto.isEmpty { return "Sin fecha" }
        // Fuera de Ciudad de México la hora dice de dónde es: «Hora de Cancún».
        if let nota = AdminEvFecha.notaDeZona(evento.zonaHoraria, en: Formato.fecha(evento.inicioIso)) { return texto + " · " + nota }
        return texto
    }

    var body: some View {
        let estado: (texto: String, tono: V4TonoChip) = V4AdminLogica.estadoDelEvento(evento.estado)
        V4Tarjeta(relleno: V4Espacio.s4, radio: V4Radio.xl) {
            Group {
                if apilado {
                    VStack(alignment: .leading, spacing: V4Espacio.s4) {
                        cartel
                        datos(estado)
                    }
                } else {
                    HStack(alignment: .top, spacing: V4Espacio.s4) {
                        cartel
                        datos(estado)
                    }
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    private var cartel: some View {
        let url: URL? = Configuracion.urlImagen(evento.imagen ?? evento.portada)
        return V4Arte(url: url, glifo: V4Modulo.glifoDelEvento(icono: nil, categoria: evento.categoria))
            .frame(width: 76, height: 101)
            .clipShape(RoundedRectangle(cornerRadius: V4Radio.sm, style: .continuous))
            .accessibilityHidden(true)
    }

    private func datos(_ estado: (texto: String, tono: V4TonoChip)) -> some View {
        let c: V4Colores = piel.v4
        let lugar: String = evento.recintoNombre.isEmpty ? "Sin recinto" : evento.recintoNombre
        return VStack(alignment: .leading, spacing: V4Espacio.s1) {
            V4AdminChipConPunto(texto: estado.texto, tono: estado.tono)
            Text(evento.titulo)
                .font(Font.custom(V4Fuente.anchoBold, size: 24, relativeTo: .title2))
                .foregroundStyle(c.tx)
                .lineLimit(3)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.top, V4Espacio.s1)
            Text(cuando)
                .font(V4Rol.cuerpo.font)
                .foregroundStyle(c.tx2)
                .monospacedDigit()
            Text(lugar)
                .font(V4Rol.cuerpo.font)
                .foregroundStyle(c.tx2)
                .fixedSize(horizontal: false, vertical: true)
            if let aviso = evento.avisoDeZona {
                Text(aviso)
                    .font(V4Rol.meta.font)
                    .foregroundStyle(c.warn)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.top, 2)
            }
            if evento.vendidos > 0 {
                let total: Int = evento.boletos > 0 ? evento.boletos : evento.aforo
                Text("\(Formato.entero(evento.vendidos)) vendidos de \(Formato.entero(total))")
                    .font(V4Rol.meta.font)
                    .foregroundStyle(c.tx3)
                    .padding(.top, 2)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
    }
}

// MARK: Tarjeta oscura de publicación

/// El anillo de «7/9»: lo cumplido en champaña sobre un riel tenue.
struct V4AdminAnilloDeRevision: View {
    /// 0 a 1.
    let parte: Double
    let texto: String
    var lado: CGFloat = 76
    var grosor: CGFloat = 8

    var body: some View {
        ZStack {
            Circle().stroke(Color.white.opacity(0.14), lineWidth: grosor)
            Circle()
                .trim(from: 0, to: CGFloat(V4AdminLogica.fraccion(parte)))
                .stroke(V4Oro.c300, style: StrokeStyle(lineWidth: grosor, lineCap: .round))
                .rotationEffect(.degrees(-90))
            Text(texto)
                .font(Font.custom(V4Fuente.anchoBold, size: 20, relativeTo: .title3))
                .monospacedDigit()
                .foregroundStyle(Color.white)
                .lineLimit(1)
                .minimumScaleFactor(0.6)
                .padding(.horizontal, grosor + 4)
        }
        .padding(grosor / 2)
        .frame(width: lado, height: lado)
        .accessibilityHidden(true)
    }
}

/// «Publicación · Faltan 2 cosas para publicar» con su anillo, una línea de apoyo y un botón champaña. Siempre oscura (Marfil y Noche).
struct V4AdminTarjetaDePublicacion: View {
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    let etiqueta: String
    let titular: String
    var apoyo: String? = nil
    /// 0 a 1; `nil` mientras no hay lista (el anillo queda vacío).
    var parte: Double? = nil
    var textoDelAnillo: String = "–"
    let botonTitulo: String
    let alTocar: () -> Void

    private var apilada: Bool { tamanoLetra >= .accessibility2 }

    var body: some View {
        let forma: RoundedRectangle = RoundedRectangle(cornerRadius: V4Radio.xl, style: .continuous)
        VStack(alignment: .leading, spacing: V4Espacio.s4) {
            if apilada {
                VStack(alignment: .leading, spacing: V4Espacio.s3) {
                    V4AdminAnilloDeRevision(parte: parte ?? 0, texto: textoDelAnillo)
                    textos
                }
            } else {
                HStack(alignment: .center, spacing: V4Espacio.s4) {
                    V4AdminAnilloDeRevision(parte: parte ?? 0, texto: textoDelAnillo)
                    textos
                }
            }
            if let apoyo, !apoyo.isEmpty {
                Text(apoyo)
                    .font(V4Rol.cuerpo.font)
                    .foregroundStyle(Color.white.opacity(0.72))
                    .fixedSize(horizontal: false, vertical: true)
            }
            Button {
                Haptica.toque(.light)
                alTocar()
            } label: {
                Text(botonTitulo)
                    .font(V4Rol.fuerte.font)
                    .foregroundStyle(V4Negro.marca)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
                    .frame(maxWidth: .infinity, minHeight: 56)
                    .background(Capsule(style: .continuous).fill(V4Oro.c200))
                    .contentShape(Capsule(style: .continuous))
            }
            .buttonStyle(V4EstiloPulsado(hundimiento: 0.98))
            .accessibilityLabel(botonTitulo)
        }
        .padding(V4Espacio.s5)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background {
            ZStack {
                forma.fill(V4Negro.marca)
                RadialGradient(
                    colors: [V4Oro.c500.opacity(0.28), Color.clear], center: .topTrailing, startRadius: 0, endRadius: 300
                )
                .clipShape(forma)
            }
        }
        .overlay(forma.strokeBorder(Color.white.opacity(0.08), lineWidth: 1))
        .shadow(color: Color.black.opacity(0.18), radius: 18, x: 0, y: 10)
    }

    private var textos: some View {
        VStack(alignment: .leading, spacing: V4Espacio.s1) {
            Text(etiqueta)
                .font(V4Rol.cuerpo.font)
                .foregroundStyle(V4Oro.c300)
            Text(titular)
                .font(Font.custom(V4Fuente.anchoSemibold, size: 22, relativeTo: .title3))
                .foregroundStyle(Color.white)
                .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
    }
}

// MARK: Hoja

/// El marco de una hoja v4 de pantalla alta: título grande con el nombre del evento debajo, el botón redondo de cerrar y el
/// contenido que se desplaza en una columna con tope de ancho. El fondo es el de la pantalla.
struct V4AdminHoja<Contenido: View>: View {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    @Environment(\.adminAlCerrar) private var alCerrar

    let titulo: String
    var subtitulo: String? = nil
    @ViewBuilder var contenido: () -> Contenido

    var body: some View {
        let c: V4Colores = piel.v4
        VStack(spacing: 0) {
            HStack(alignment: .top, spacing: V4Espacio.s3) {
                VStack(alignment: .leading, spacing: V4Espacio.s1) {
                    Text(titulo)
                        .v4(.titulo)
                        .foregroundStyle(c.tx)
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityAddTraits(.isHeader)
                    if let subtitulo, !subtitulo.isEmpty {
                        Text(subtitulo)
                            .font(V4Rol.cuerpo.font)
                            .foregroundStyle(c.tx2)
                            .lineLimit(2)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                V4BotonRedondo(glifo: "x", etiqueta: "Cerrar", peso: .negrita, lado: 48) {
                    if let alCerrar { alCerrar() } else { cerrar() }
                }
            }
            .padding(.horizontal, V4Espacio.margen)
            .padding(.top, V4Espacio.s5)
            .padding(.bottom, V4Espacio.s2)
            .frame(maxWidth: Adaptable.anchoPanel)
            .frame(maxWidth: .infinity)
            .v4CabeceraFundida()
            ScrollView {
                VStack(alignment: .leading, spacing: V4Espacio.s4) {
                    contenido()
                }
                .frame(maxWidth: Adaptable.anchoPanel, alignment: .leading)
                .frame(maxWidth: .infinity)
                .padding(.horizontal, V4Espacio.margen)
                .padding(.top, V4Espacio.s2)
                .padding(.bottom, V4Espacio.s8)
            }
            .scrollBounceBehavior(.basedOnSize)
        }
        .v4Fondo()
        .presentationDetents([.large])
        .presentationDragIndicator(.visible)
        .presentationCornerRadius(V4Radio.xxl)
    }
}

/// La barra fija de abajo de una hoja: se funde con el fondo y deja el botón siempre a la vista.
struct V4AdminPieDeHoja<Contenido: View>: View {
    @Environment(\.piel) private var piel
    @ViewBuilder var contenido: () -> Contenido

    var body: some View {
        let c: V4Colores = piel.v4
        VStack(spacing: V4Espacio.s2) {
            contenido()
        }
        .padding(.horizontal, V4Espacio.margen)
        .padding(.top, V4Espacio.s5)
        .padding(.bottom, V4Espacio.s2)
        .frame(maxWidth: Adaptable.anchoPanel)
        .frame(maxWidth: .infinity)
        .background {
            // Se funde solo en el aire de arriba: la lista ya no se lee detrás del primer renglón del pie.
            VStack(spacing: 0) {
                LinearGradient(colors: [c.bg.opacity(0), c.bg], startPoint: .top, endPoint: .bottom)
                    .frame(height: V4Espacio.s5)
                c.bg
            }
            .ignoresSafeArea(edges: .bottom)
        }
    }
}

// MARK: Lista de comprobación

/// «Faltan 2 cosas para publicar», su barra y «7 de 9 puntos en orden».
struct V4AdminResumenDeRevision: View {
    @Environment(\.piel) private var piel
    let titular: String
    let parte: Double
    let detalle: String
    /// `bloquea`, `avisa` o ninguno: el color del título y de la barra.
    var bloquea = false
    var avisa = false

    var body: some View {
        let c: V4Colores = piel.v4
        let color: Color = bloquea ? c.bad : (avisa ? c.warn : c.ok)
        V4Tarjeta(relleno: V4Espacio.s5, radio: V4Radio.xl) {
            VStack(alignment: .leading, spacing: V4Espacio.s3) {
                Text(titular)
                    .font(Font.custom(V4Fuente.anchoSemibold, size: 20, relativeTo: .title3))
                    .foregroundStyle(color)
                    .fixedSize(horizontal: false, vertical: true)
                V4AdminBarraAvance(avance: parte, color: color, alto: 8)
                Text(detalle)
                    .font(V4Rol.cuerpo.font)
                    .foregroundStyle(c.tx2)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityElement(children: .combine)
        }
    }
}

/// Un punto de la lista: octágono rojo, triángulo ámbar o círculo verde; lo que dice el servidor y, si hay cómo arreglarlo, su botón.
struct V4AdminPuntoDeRevision: View {
    @Environment(\.piel) private var piel
    let punto: AdminEvPunto
    let trabajando: Bool
    let alArreglar: (AdminEvArreglo) -> Void

    private var estadoParaVoz: String {
        if punto.bloquea { return "Falta" }
        if punto.avisa { return "Aviso" }
        return "En orden"
    }

    var body: some View {
        let c: V4Colores = piel.v4
        let arreglo: AdminEvArreglo = AdminEvEdicion.arregloDelPunto(punto)
        let textoDelBoton: String = AdminEvRiesgoReglas.textoDelArreglo(arreglo, etiquetaDelServidor: punto.accion?.etiqueta)
        let glifo: String = punto.bloquea ? "warning-octagon" : (punto.avisa ? "warning" : "check-circle")
        let color: Color = punto.bloquea ? c.bad : (punto.avisa ? c.warn : c.ok)
        HStack(alignment: .top, spacing: V4Espacio.s3) {
            V4Glifo(glifo, .relleno, tam: 28)
                .foregroundStyle(color)
                .frame(width: 30, height: 30)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: V4Espacio.s1) {
                Text(punto.titulo)
                    .font(Font.custom(V4Fuente.anchoSemibold, size: 18, relativeTo: .headline))
                    .foregroundStyle(c.tx)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityLabel("\(estadoParaVoz): \(punto.titulo)")
                if !punto.mensaje.isEmpty {
                    Text(punto.mensaje)
                        .font(V4Rol.cuerpo.font)
                        .foregroundStyle(c.tx2)
                        .fixedSize(horizontal: false, vertical: true)
                }
                if !punto.detalle.isEmpty {
                    Text(punto.detalle)
                        .font(V4Rol.cuerpo.font)
                        .foregroundStyle(c.tx2)
                        .fixedSize(horizontal: false, vertical: true)
                }
                if AdminEvRiesgoReglas.llevaBoton(punto) {
                    V4Boton(titulo: textoDelBoton, estilo: .tonal, alto: 48, ancho: false) {
                        alArreglar(arreglo)
                    }
                    .disabled(trabajando)
                    .padding(.top, V4Espacio.s2)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(.horizontal, V4Espacio.s4)
        .padding(.vertical, V4Espacio.s4)
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}
