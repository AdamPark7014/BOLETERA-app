import SwiftUI

// Perfil del comprador, sistema v4 (maquetas 13 y 14). Cabecera negra con los carteles de la cartelera, el avatar con sus iniciales y la
// tarjeta de cifras encima; luego Compras, Mi cuenta, Ayuda y Legal en tarjetas de filas con su ícono, «Cerrar sesión» y «Eliminar mi
// cuenta». Solo la presentación: cada fila hace lo mismo que antes, y las hojas (cerrar sesión, eliminar la cuenta, apariencia, legal)
// son las de siempre.

// MARK: Lógica

/// El ícono de una fila: el del set v5 (con su respaldo de color) o, para «Cambiar de modo», el símbolo de la interfaz.
enum V4PerfilIcono {
    case modulo(clave: String, glifo: String, color: Color)
    case sistema(nombre: String, color: Color)
}

/// Una fila de una tarjeta del perfil.
struct V4PerfilFila: Identifiable {
    let titulo: String
    var subtitulo: String? = nil
    /// El dato de la fila (un celular, el modo de apariencia): va a la derecha.
    var valor: String? = nil
    var icono: V4PerfilIcono? = nil
    var chevron = true
    var marcada = false
    var accion: (() -> Void)? = nil

    var id: String { titulo }
}

enum V4PerfilLogica {

    /// Cuántos carteles caben en la cabecera.
    static let maximoDeCarteles = 4

    /// Los eventos que ponen cartel en la cabecera: los primeros que traen imagen, hasta `maximoDeCarteles`.
    static func carteles(_ eventos: [EventoCatalogo]) -> [EventoCatalogo] {
        var elegidos: [EventoCatalogo] = []
        for evento in eventos {
            let tieneImagen: Bool = evento.artwork != nil || !(evento.image ?? "").trimmingCharacters(in: .whitespaces).isEmpty
            if tieneImagen { elegidos.append(evento) }
            if elegidos.count == maximoDeCarteles { break }
        }
        return elegidos
    }

    /// Mientras la cabecera negra siga bajo la barra de estado, la hora y la batería van en blanco aunque el tema sea Marfil.
    static func cabeceraALaVista(bajoDeCabecera: CGFloat) -> Bool {
        bajoDeCabecera > 64
    }
}

private struct V4PerfilBajoDeCabecera: PreferenceKey {
    static let defaultValue: CGFloat = 400
    static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) { value = nextValue() }
}

// MARK: Pantalla

@MainActor
struct V4PerfilComprador: View {
    @Environment(SessionStore.self) private var sesion
    @Environment(\.piel) private var piel
    @Environment(\.openURL) private var abrirURL
    @Environment(\.displayScale) private var escala
    @Environment(\.dynamicTypeSize) private var tamanoDeLetra

    let cifras: [CifraPerfil]
    let compras: [V4PerfilFila]
    let cuenta: [V4PerfilFila]

    @State private var carteles: [EventoCatalogo] = []
    @State private var bajoDeCabecera: CGFloat = 400
    @State private var confirmandoSalida = false
    @State private var cerrandoSesion = false
    @State private var eligiendoApariencia = false
    @State private var eliminandoCuenta = false
    @State private var legal: PaginaLegal?

    var body: some View {
        let c: V4Colores = piel.v4
        let aLaVista: Bool = V4PerfilLogica.cabeceraALaVista(bajoDeCabecera: bajoDeCabecera)
        let esquema: ColorScheme? = (!piel.oscura && aLaVista) ? ColorScheme.dark : nil
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                cabecera
                if !cifras.isEmpty {
                    V4PerfilCifras(cifras: Array(cifras.prefix(3)))
                        .padding(.horizontal, V4Espacio.margen)
                        .padding(.top, -V4Espacio.s10)
                }
                VStack(alignment: .leading, spacing: V4Espacio.seccion) {
                    if sesion.perfilesAlcanzables.count > 1 {
                        V4PerfilGrupo(titulo: "Cambiar de modo", filas: filasDeModo)
                    }
                    V4PerfilGrupo(titulo: "Compras", filas: compras)
                    V4PerfilGrupo(titulo: "Mi cuenta", filas: cuenta + filasMiCuenta)
                    V4PerfilGrupo(titulo: "Ayuda", filas: filasAyuda)
                    V4PerfilGrupo(titulo: "Legal", filas: filasLegal)
                    pie
                }
                .padding(.horizontal, V4Espacio.margen)
                .padding(.top, V4Espacio.seccion)
                .padding(.bottom, V4Espacio.s8)
            }
        }
        .coordinateSpace(name: "v4perfil")
        .scrollIndicators(.hidden)
        .onPreferenceChange(V4PerfilBajoDeCabecera.self) { (valor: CGFloat) in bajoDeCabecera = valor }
        .background(c.bg.ignoresSafeArea())
        .preferredColorScheme(esquema)
        .task { await cargarCarteles() }
        .hojaCerrarSesion($confirmandoSalida, perfil: sesion.perfilActivo, aviso: nil, alConfirmar: { cerrarSesion() })
        .hojaEleccion(
            $eligiendoApariencia,
            titulo: "Apariencia",
            opciones: ModoApariencia.allCases.map { modo in
                OpcionHoja(
                    clave: modo.rawValue, titulo: modo.etiqueta, detalle: modo.detalle,
                    elegida: modo == Apariencia.compartida.modoEfectivo(para: sesion.perfilActivo))
            },
            alElegir: { opcion in Apariencia.compartida.elegir(ModoApariencia.deClave(opcion.clave)) }
        )
        .sheet(isPresented: $eliminandoCuenta) {
            EliminarCuentaHoja(sesion: sesion)
        }
        .sheet(item: $legal) { pagina in
            VistaSafari(url: pagina.url).ignoresSafeArea()
        }
    }

    // MARK: Cabecera

    private var cabecera: some View {
        let usuario: Usuario? = sesion.usuario
        let iniciales: String = inicialesDe(nombre: usuario?.nombreCompleto, correo: usuario?.email)
        // Letra grande: el avatar se achica y el nombre y el correo pasan a los renglones que necesiten (nada se corta).
        let grande: Bool = Adaptable.esLetraGrande(tamanoDeLetra)
        return VStack(alignment: .leading, spacing: V4Espacio.s6) {
            Text("Perfil")
                .v4(.display)
                .foregroundStyle(Color.white)
                .accessibilityAddTraits(.isHeader)
            HStack(spacing: V4Espacio.s4) {
                ZStack {
                    Circle().fill(V4Negro.boleto)
                    Circle().strokeBorder(V4Oro.c300, lineWidth: 2)
                    Text(iniciales)
                        .v4(.display)
                        .foregroundStyle(V4Oro.c200)
                        .minimumScaleFactor(0.6)
                        .lineLimit(1)
                }
                .frame(width: grande ? 72 : 100, height: grande ? 72 : 100)
                .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: V4Espacio.s1) {
                    Text(usuario?.nombreCompleto ?? "Tu cuenta")
                        .v4(.cifraM)
                        .foregroundStyle(Color.white)
                        .lineLimit(grande ? nil : 2)
                        .minimumScaleFactor(grande ? 1 : 0.7)
                        .fixedSize(horizontal: false, vertical: true)
                    if let correo = usuario?.email {
                        Text(CorreoPerfilR8.paraMostrar(correo))
                            .font(V4Rol.cuerpo.font)
                            .foregroundStyle(Color.white.opacity(0.72))
                            .lineLimit(grande ? nil : 2)
                            .fixedSize(horizontal: false, vertical: true)
                            .accessibilityLabel(correo)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
        .padding(.horizontal, V4Espacio.margen)
        .padding(.top, V4Espacio.s4)
        .padding(.bottom, cifras.isEmpty ? V4Espacio.s8 : V4Espacio.s10 + V4Espacio.s8)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(alignment: .top) { fondoDeCabecera.ignoresSafeArea(edges: .top) }
        .background(
            GeometryReader { (geo: GeometryProxy) in
                Color.clear.preference(key: V4PerfilBajoDeCabecera.self, value: geo.frame(in: .named("v4perfil")).maxY)
            }
        )
    }

    /// Negro de marca, los carteles de la cartelera desenfocados y un velo que los hunde hacia abajo; las esquinas de abajo, redondas.
    private var fondoDeCabecera: some View {
        let forma: UnevenRoundedRectangle = UnevenRoundedRectangle(
            bottomLeadingRadius: V4Radio.xxl, bottomTrailingRadius: V4Radio.xxl, style: .continuous)
        return ZStack {
            V4Negro.boleto
            HStack(spacing: V4Espacio.s2) {
                ForEach(carteles, id: \.id) { evento in
                    V4Arte(V4Imagen.fuente(evento, variante: "poster", ancho: 140, escala: escala), glifo: V4Imagen.glifo(evento))
                        .frame(width: 140)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .blur(radius: 5)
            .opacity(0.5)
            LinearGradient(
                stops: [
                    Gradient.Stop(color: V4Negro.boleto.opacity(0.35), location: 0),
                    Gradient.Stop(color: V4Negro.boleto.opacity(0.8), location: 0.55),
                    Gradient.Stop(color: V4Negro.boleto, location: 1),
                ],
                startPoint: .top, endPoint: .bottom)
        }
        .clipShape(forma)
        .accessibilityHidden(true)
    }

    private func cargarCarteles() async {
        guard carteles.isEmpty else { return }
        guard let lista = try? await sesion.comprador.eventos(limite: 12) else { return }
        carteles = V4PerfilLogica.carteles(lista)
    }

    // MARK: Filas

    /// «Cambiar de modo»: quien tiene más de una interfaz elige con cuál mira la app.
    private var filasDeModo: [V4PerfilFila] {
        let activo: Perfil = sesion.perfilActivo
        let oscuro: Bool = piel.oscura
        var filas: [V4PerfilFila] = []
        for p in sesion.perfilesAlcanzables {
            let esActivo: Bool = p == activo
            let cambiar: () -> Void = {
                Haptica.toque(.medium)
                sesion.elegirPerfil(p)
            }
            filas.append(V4PerfilFila(
                titulo: p.etiqueta,
                subtitulo: p.descripcion,
                icono: V4PerfilIcono.sistema(nombre: p.icono, color: p.color(oscuro: oscuro)),
                chevron: !esActivo,
                marcada: esActivo,
                accion: esActivo ? nil : cambiar
            ))
        }
        return filas
    }

    /// El celular de la cuenta y «Apariencia» (solo donde de verdad cambia algo).
    private var filasMiCuenta: [V4PerfilFila] {
        var filas: [V4PerfilFila] = []
        if let celular = sesion.usuario?.phone, !celular.isEmpty {
            filas.append(V4PerfilFila(
                titulo: "Celular",
                valor: formatoCelularMx(celular),
                icono: V4PerfilIcono.modulo(clave: "celular", glifo: "device-mobile", color: V4Modulos.pizarra),
                chevron: false
            ))
        }
        if PerfilFilasR8.muestraApariencia(perfil: sesion.perfilActivo) {
            let elegir: () -> Void = { eligiendoApariencia = true }
            filas.append(V4PerfilFila(
                titulo: "Apariencia",
                valor: Apariencia.compartida.modoEfectivo(para: sesion.perfilActivo).etiqueta,
                icono: V4PerfilIcono.modulo(clave: "apariencia", glifo: "circle-half", color: V4Modulos.violeta),
                accion: elegir
            ))
        }
        return filas
    }

    private var filasAyuda: [V4PerfilFila] {
        let correoDeLaCuenta: String? = sesion.usuario?.email
        let sufijo: String = correoDeLaCuenta.map { (correo: String) -> String in " (\(correo))" } ?? ""
        var filas: [V4PerfilFila] = []
        if !Soporte.whatsapp.isEmpty {
            let escribir: () -> Void = {
                let mensaje: String = "Hola, necesito ayuda con mi cuenta de Black Ticket\(sufijo)."
                if let url = Soporte.urlWhatsApp(digitos: Soporte.whatsapp, mensaje: mensaje) { abrirURL(url) }
            }
            filas.append(V4PerfilFila(
                titulo: "Escribir por WhatsApp",
                subtitulo: "Te respondemos en el día",
                icono: V4PerfilIcono.modulo(clave: "ayuda", glifo: "chat-circle-dots", color: V4Modulos.coral),
                accion: escribir
            ))
        }
        let correo: () -> Void = {
            let cuerpo: String = "Hola, necesito ayuda con mi cuenta\(sufijo).\n\n"
            if let url = Soporte.urlCorreo(para: Soporte.email, asunto: "Ayuda con Black Ticket", cuerpo: cuerpo) { abrirURL(url) }
        }
        filas.append(V4PerfilFila(
            titulo: "Escribir a soporte",
            subtitulo: "Te respondemos por correo",
            icono: V4PerfilIcono.modulo(clave: "soporte", glifo: "info", color: V4Modulos.pizarra),
            accion: correo
        ))
        return filas
    }

    private var filasLegal: [V4PerfilFila] {
        let terminos: () -> Void = { legal = .terminos }
        let privacidad: () -> Void = { legal = .privacidad }
        return [
            V4PerfilFila(titulo: "Términos de uso", accion: terminos),
            V4PerfilFila(titulo: "Aviso de privacidad", accion: privacidad),
        ]
    }

    // MARK: Pie

    @ViewBuilder
    private var pie: some View {
        let c: V4Colores = piel.v4
        let sePuedeEliminar: Bool = BajaDeCuenta.separaDeCerrarSesion(
            perfil: sesion.perfilActivo, cuentaDeComprador: puedeBorrarseDesdeComprador(sesion.rol))
        VStack(spacing: V4Espacio.s4) {
            V4Boton(titulo: "Cerrar sesión", glifo: "sign-out", estilo: .tonal, cargando: cerrandoSesion) {
                confirmandoSalida = true
            }
            .accessibilityIdentifier("perfil.cerrarSesion")
            if sePuedeEliminar {
                Button {
                    eliminandoCuenta = true
                } label: {
                    Text(BajaDeCuenta.tituloComprador)
                        .font(V4Rol.fuerte.font)
                        .foregroundStyle(c.bad)
                        .frame(maxWidth: .infinity, minHeight: V4Espacio.toque)
                        .contentShape(Rectangle())
                }
                .buttonStyle(V4EstiloPulsado(hundimiento: 0.97))
                .padding(.top, V4Espacio.s2)
                .accessibilityLabel(BajaDeCuenta.tituloComprador)
            } else {
                // Una cuenta del equipo no se da de baja desde aquí: se dice a quién pedirlo.
                VStack(spacing: V4Espacio.s1) {
                    Text(BajaDeCuenta.tituloEquipo)
                        .font(V4Rol.fuerte.font)
                        .foregroundStyle(c.tx)
                    Text(BajaDeCuenta.textoEquipo)
                        .font(V4Rol.meta.font)
                        .foregroundStyle(c.tx2)
                        .multilineTextAlignment(.center)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .padding(.top, V4Espacio.s2)
                .accessibilityElement(children: .combine)
            }
            Text("Black Ticket · versión \(VersionApp.texto)")
                .font(V4Rol.meta.font)
                .foregroundStyle(c.tx2)
                .frame(maxWidth: .infinity)
                .padding(.top, V4Espacio.s2)
        }
    }

    /// Un segundo toque mientras la sesión se cierra no hace nada.
    private func cerrarSesion() {
        guard !cerrandoSesion else { return }
        cerrandoSesion = true
        sesion.cerrarSesion()
        cerrandoSesion = false
    }
}

// MARK: Cifras

/// Boletos próximos, eventos asistidos y ventas activas (solo las que tienen datos), sobre la tarjeta que monta la cabecera.
struct V4PerfilCifras: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoDeLetra
    let cifras: [CifraPerfil]

    var body: some View {
        let c: V4Colores = piel.v4
        if Adaptable.esLetraGrande(tamanoDeLetra) {
            enColumna(c)
        } else {
            enFila(c)
        }
    }

    /// Letra grande: una cifra por renglón, con su rótulo al lado; así ninguna etiqueta se corta.
    private func enColumna(_ c: V4Colores) -> some View {
        V4Tarjeta(relleno: 0, radio: V4Radio.xl, nivel: 2) {
            VStack(spacing: 0) {
                ForEach(0..<cifras.count, id: \.self) { indice in
                    if indice > 0 {
                        Rectangle().fill(c.line).frame(height: 1)
                    }
                    HStack(alignment: .firstTextBaseline, spacing: V4Espacio.s3) {
                        Text(cifras[indice].valor)
                            .v4(.cifraL)
                            .foregroundStyle(c.tx)
                            .lineLimit(1)
                        Text(cifras[indice].etiqueta)
                            .font(V4Rol.cuerpo.font)
                            .foregroundStyle(c.tx2)
                            .fixedSize(horizontal: false, vertical: true)
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }
                    .padding(.vertical, V4Espacio.s3)
                    .padding(.horizontal, V4Espacio.s4)
                    .accessibilityElement(children: .combine)
                }
            }
        }
    }

    private func enFila(_ c: V4Colores) -> some View {
        V4Tarjeta(relleno: 0, radio: V4Radio.xl, nivel: 2) {
            HStack(spacing: 0) {
                ForEach(0..<cifras.count, id: \.self) { indice in
                    if indice > 0 {
                        Rectangle().fill(c.line).frame(width: 1, height: 44)
                    }
                    VStack(spacing: V4Espacio.s1) {
                        Text(cifras[indice].valor)
                            .v4(.cifraL)
                            .foregroundStyle(c.tx)
                            .lineLimit(1)
                            .minimumScaleFactor(0.7)
                        Text(cifras[indice].etiqueta)
                            .font(V4Rol.meta.font)
                            .foregroundStyle(c.tx2)
                            .multilineTextAlignment(.center)
                            .lineLimit(2)
                    }
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, V4Espacio.s4)
                    .padding(.horizontal, V4Espacio.s2)
                    .accessibilityElement(children: .combine)
                }
            }
        }
    }
}

// MARK: Grupos y filas

/// Un título de sección y su tarjeta de filas.
struct V4PerfilGrupo: View {
    @Environment(\.piel) private var piel
    let titulo: String
    let filas: [V4PerfilFila]

    var body: some View {
        let c: V4Colores = piel.v4
        VStack(alignment: .leading, spacing: V4Espacio.tituloContenido) {
            Text(titulo)
                .v4(.seccion)
                .foregroundStyle(c.tx)
                .accessibilityAddTraits(.isHeader)
            V4Tarjeta(relleno: 0) {
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(filas) { fila in
                        V4PerfilFilaVista(fila: fila, ultima: fila.id == filas.last?.id)
                    }
                }
            }
        }
    }
}

struct V4PerfilFilaVista: View {
    @Environment(\.piel) private var piel
    let fila: V4PerfilFila
    let ultima: Bool

    var body: some View {
        let c: V4Colores = piel.v4
        if let accion = fila.accion {
            Button {
                Haptica.toque(.light)
                accion()
            } label: {
                contenido
            }
            .buttonStyle(V4EstiloPulsado(hundimiento: 0.98))
            .overlay(alignment: .bottom) { separador(c) }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(fila.titulo)
            .accessibilityValue(fila.valor ?? fila.subtitulo ?? "")
            .accessibilityAddTraits(fila.marcada ? AccessibilityTraits.isSelected : AccessibilityTraits())
        } else {
            contenido
                .overlay(alignment: .bottom) { separador(c) }
                .accessibilityElement(children: .combine)
        }
    }

    private var contenido: some View {
        let c: V4Colores = piel.v4
        return HStack(spacing: V4Espacio.s4) {
            if let icono = fila.icono {
                icono.vista(lado: 48)
            }
            VStack(alignment: .leading, spacing: V4Espacio.s1) {
                Text(fila.titulo)
                    .font(V4Rol.fuerte.font)
                    .foregroundStyle(c.tx)
                    .multilineTextAlignment(.leading)
                if let subtitulo = fila.subtitulo {
                    Text(subtitulo)
                        .font(V4Rol.cuerpo.font)
                        .foregroundStyle(c.tx2)
                        .multilineTextAlignment(.leading)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            if let valor = fila.valor {
                Text(valor)
                    .font(V4Rol.cuerpo.font)
                    .foregroundStyle(c.tx2)
                    .multilineTextAlignment(.trailing)
            }
            if fila.marcada {
                V4Glifo("check", .negrita, tam: 18).foregroundStyle(c.tx)
            } else if fila.chevron && fila.accion != nil {
                V4Glifo("caret-right", .regular, tam: 18).foregroundStyle(c.tx3)
            }
        }
        .padding(.horizontal, V4Espacio.s4)
        .padding(.vertical, V4Espacio.s3)
        .frame(minHeight: fila.icono == nil ? 64 : 72)
        .contentShape(Rectangle())
    }

    @ViewBuilder
    private func separador(_ c: V4Colores) -> some View {
        if !ultima {
            let sangria: CGFloat = fila.icono == nil ? V4Espacio.s4 : V4Espacio.s4 + 48 + V4Espacio.s4
            Rectangle()
                .fill(c.line)
                .frame(height: 1)
                .padding(.leading, sangria)
                .padding(.trailing, V4Espacio.s4)
        }
    }
}

extension V4PerfilIcono {
    @ViewBuilder
    func vista(lado: CGFloat) -> some View {
        switch self {
        case .modulo(let clave, let glifo, let color):
            V4IconoDeAccion(clave: clave, glifo: glifo, color: color, lado: lado)
        case .sistema(let nombre, let color):
            let forma: RoundedRectangle = RoundedRectangle(cornerRadius: lado * V4Radio.tile, style: .continuous)
            ZStack {
                forma.fill(LinearGradient(colors: [color.opacity(0.86), color], startPoint: .top, endPoint: .bottom))
                Image(systemName: nombre)
                    .font(.system(size: lado * 0.42, weight: .semibold))
                    .foregroundStyle(Color.white)
            }
            .frame(width: lado, height: lado)
            .accessibilityHidden(true)
        }
    }
}
