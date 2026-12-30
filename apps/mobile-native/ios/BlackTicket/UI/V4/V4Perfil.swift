import SwiftUI

// Perfil del comprador, sistema v4. Tus iniciales con el nombre y el correo; los accesos en tarjetas con su ícono 3D (compras, guardados,
// transferencias, reventa, abonos y siguiendo); luego Mi cuenta, Ayuda y Legal en tarjetas de filas, «Cerrar sesión» y «Eliminar mi
// cuenta». Solo la presentación: cada acceso y cada fila hacen lo mismo que antes, y las hojas son las de siempre.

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

/// Una tarjeta de acceso: su ícono, su nombre corto y, si lo hay, cuántos hay.
struct V4PerfilAcceso: Identifiable {
    let titulo: String
    let dato: String?
    /// La fila de siempre: su ícono, lo que hace y su nombre completo (el que lee VoiceOver).
    let fila: V4PerfilFila

    var id: String { titulo }
}

enum V4PerfilLogica {
    /// Los accesos en el orden en que se ven: nombre completo de la fila y cómo se escribe en la tarjeta. «Mis boletos» no está: tiene su
    /// pestaña.
    private static let orden: [(fila: String, corto: String)] = [
        ("Mis compras", "Mis compras"), ("Guardados", "Guardados"), ("Transferencias", "Transferencias"),
        ("Mis ventas en reventa", "Reventa"), ("Abonos de temporada", "Abonos"), ("Siguiendo", "Siguiendo"),
    ]

    static func accesos(_ filas: [V4PerfilFila], guardados: Int, enReventa: Int) -> [V4PerfilAcceso] {
        orden.compactMap { (par: (fila: String, corto: String)) -> V4PerfilAcceso? in
            guard let fila = filas.first(where: { (f: V4PerfilFila) -> Bool in f.titulo == par.fila }) else { return nil }
            var dato: String?
            if par.corto == "Guardados", guardados > 0 { dato = String(guardados) }
            if par.corto == "Reventa" { dato = anuncios(activos: enReventa) }
            return V4PerfilAcceso(titulo: par.corto, dato: dato, fila: fila)
        }
    }

    /// «1 publicado», «3 publicados»; `nil` sin anuncios.
    static func anuncios(activos: Int) -> String? {
        if activos <= 0 { return nil }
        return activos == 1 ? "1 publicado" : "\(activos) publicados"
    }

    /// Cuántos boletos hay en reventa según las cifras de la cuenta (0 si no vino).
    static func enReventa(_ cifras: [CifraPerfil]) -> Int {
        cifras.first(where: { (c: CifraPerfil) -> Bool in c.etiqueta == "En reventa" }).flatMap { (c: CifraPerfil) -> Int? in Int(c.valor) } ?? 0
    }
}

// MARK: Pantalla

@MainActor
struct V4PerfilComprador: View {
    @Environment(SessionStore.self) private var sesion
    @Environment(\.piel) private var piel
    @Environment(\.openURL) private var abrirURL
    @Environment(\.medidasComprador) private var medidas
    @Environment(\.dynamicTypeSize) private var tamanoDeLetra

    let cifras: [CifraPerfil]
    let compras: [V4PerfilFila]
    let cuenta: [V4PerfilFila]

    @State private var eligiendoPerfil = false
    @State private var confirmandoSalida = false
    @State private var cerrandoSesion = false
    @State private var eligiendoApariencia = false
    @State private var eliminandoCuenta = false
    @State private var legal: PaginaLegal?

    var body: some View {
        let c: V4Colores = piel.v4
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                cabecera
                VStack(alignment: .leading, spacing: V4Espacio.seccion) {
                    accesos
                    if sesion.perfilesAlcanzables.count > 1 {
                        V4PerfilGrupo(titulo: nil, filas: [V4PerfilFila(
                            titulo: "Cambiar de perfil",
                            icono: V4PerfilIcono.modulo(clave: "boletos", glifo: "user-circle", color: V4Modulos.firma),
                            chevron: true,
                            accion: { eligiendoPerfil = true }
                        )])
                        .elegirPerfil($eligiendoPerfil)
                    }
                    V4PerfilGrupo(titulo: "Mi cuenta", filas: filasMiCuenta)
                    V4PerfilGrupo(titulo: "Ayuda", filas: filasAyuda)
                    V4PerfilGrupo(titulo: "Legal", filas: filasLegal)
                    pie
                }
                .padding(.horizontal, V4Espacio.margen)
                .padding(.top, V4Espacio.s6)
                .padding(.bottom, V4Espacio.s8)
            }
            .contenidoCentrado(maximo: Adaptable.anchoPanel)
        }
        .scrollIndicators(.hidden)
        .v4Fondo()
        .v4ScrimBarraEstado()
        .v4Modulo("hoy")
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
            PaginaLegalView(pagina)
        }
    }

    // MARK: Cabecera

    /// Las iniciales en su círculo negro con filo champaña, el nombre grande y el correo.
    private var cabecera: some View {
        let c: V4Colores = piel.v4
        let usuario: Usuario? = sesion.usuario
        return HStack(spacing: V4Espacio.s4) {
            Text(inicialesDe(nombre: usuario?.nombreCompleto, correo: usuario?.email))
                // Las iniciales no crecen con la letra del sistema: son un dibujo y el círculo no cambia de tamaño.
                .font(Font.custom(V4Fuente.anchoBold, fixedSize: 24))
                .foregroundStyle(V4Oro.c200)
                .lineLimit(1)
                .frame(width: 68, height: 68)
                .background(Circle().fill(V4Negro.marca))
                .overlay(Circle().strokeBorder(V4Oro.c300, lineWidth: 1.5))
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                Text(usuario?.nombreCompleto ?? "Tu cuenta")
                    .font(Font.custom(V4Fuente.anchoBold, size: 28, relativeTo: .title))
                    .tracking(-0.7)
                    .foregroundStyle(c.tx)
                    .lineLimit(3)
                    .minimumScaleFactor(0.8)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityAddTraits(.isHeader)
                if let correo = usuario?.email {
                    Text(CorreoPerfilR8.paraMostrar(correo))
                        .font(V4Rol.cuerpo.font)
                        .foregroundStyle(c.tx2)
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityLabel(correo)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(.horizontal, V4Espacio.margen)
        .padding(.top, V4Espacio.s5)
    }

    // MARK: Accesos

    /// En tarjetas de dos en dos (tres con más ancho; una por renglón con la letra más grande).
    private var accesos: some View {
        let lista: [V4PerfilAcceso] = V4PerfilLogica.accesos(
            compras, guardados: GuardadosModelo.compartido.ids.count, enReventa: V4PerfilLogica.enReventa(cifras))
        let columnas: [GridItem] = V4Cuadricula.columnas(ancho: medidas.ancho, escalaDeLetra: Adaptable.escalaDeLetra(tamanoDeLetra))
        return LazyVGrid(columns: columnas, spacing: V4Espacio.s3) {
            ForEach(lista) { (a: V4PerfilAcceso) in tarjetaDeAcceso(a, enRenglon: columnas.count == 1) }
        }
    }

    /// `enRenglon`: una por renglón (letra muy grande). El ícono va al lado y cabe el doble de accesos, igual que en Android.
    private func tarjetaDeAcceso(_ a: V4PerfilAcceso, enRenglon: Bool) -> some View {
        let c: V4Colores = piel.v4
        let forma: RoundedRectangle = RoundedRectangle(cornerRadius: V4Radio.xl, style: .continuous)
        return Button {
            Haptica.toque(.light)
            a.fila.accion?()
        } label: {
            Group {
                if enRenglon {
                    HStack(spacing: 14) {
                        if let icono = a.fila.icono { icono.vista(lado: 52) }
                        VStack(alignment: .leading, spacing: 2) {
                            Text(a.titulo)
                                .font(V4Rol.fuerte.font)
                                .foregroundStyle(c.tx)
                                .lineLimit(2)
                            if let dato = a.dato {
                                Text(dato)
                                    .font(V4Rol.etiqueta.font)
                                    .foregroundStyle(c.tx2)
                                    .lineLimit(2)
                            }
                        }
                    }
                } else {
                    VStack(alignment: .leading, spacing: 0) {
                        if let icono = a.fila.icono { icono.vista(lado: 56) }
                        Spacer(minLength: 14)
                        Text(a.titulo)
                            .font(V4Rol.fuerte.font)
                            .foregroundStyle(c.tx)
                            .lineLimit(2)
                        // El renglón del dato se guarda aunque no haya: todas las tarjetas miden lo mismo.
                        Text(a.dato ?? " ")
                            .font(V4Rol.etiqueta.font)
                            .foregroundStyle(c.tx2)
                            .lineLimit(1)
                            .minimumScaleFactor(0.8)
                    }
                }
            }
            .multilineTextAlignment(.leading)
            .padding(V4Espacio.s4)
            .frame(maxWidth: .infinity, minHeight: enRenglon ? 84 : 142, alignment: .leading)
            .background(forma.fill(c.card).v4Sombra(1, radio: V4Radio.xl, c))
            .overlay { if c.oscuro { forma.strokeBorder(c.line, lineWidth: 1) } }
            .contentShape(forma)
        }
        .buttonStyle(V4EstiloPulsado(hundimiento: 0.97))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(a.fila.titulo)
        .accessibilityValue(a.dato ?? "")
        .accessibilityAddTraits(.isButton)
    }

    // MARK: Filas

    /// «Datos y seguridad» con tu celular, «Recordatorios» con su estado y «Apariencia» (solo donde de verdad cambia algo).
    private var filasMiCuenta: [V4PerfilFila] {
        let celular: String = sesion.usuario?.phone ?? ""
        var filas: [V4PerfilFila] = cuenta.map { (fila: V4PerfilFila) -> V4PerfilFila in
            var f: V4PerfilFila = fila
            f.subtitulo = nil
            if f.titulo == "Datos y seguridad", !celular.isEmpty { f.subtitulo = formatoCelularMx(celular) }
            if f.titulo == "Recordatorios" { f.valor = RecordatoriosLocales.activos ? "Encendidos" : "Apagados" }
            return f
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

// MARK: Grupos y filas

/// Un título de sección y su tarjeta de filas.
struct V4PerfilGrupo: View {
    @Environment(\.piel) private var piel
    let titulo: String?
    let filas: [V4PerfilFila]

    var body: some View {
        let c: V4Colores = piel.v4
        VStack(alignment: .leading, spacing: V4Espacio.tituloContenido) {
            if let titulo {
                Text(titulo)
                    .v4(.seccion)
                    .foregroundStyle(c.tx)
                    .accessibilityAddTraits(.isHeader)
            }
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
    @Environment(\.dynamicTypeSize) private var tamanoDeLetra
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

    private var letraGrande: Bool { Adaptable.esLetraGrande(tamanoDeLetra) }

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
                // Con letra grande el valor baja debajo del título: a un lado partía las palabras («Aparien-cia»).
                if letraGrande, let valor = fila.valor {
                    Text(valor)
                        .font(V4Rol.cuerpo.font)
                        .foregroundStyle(c.tx2)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            if !letraGrande, let valor = fila.valor {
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
