import SwiftUI

/// Una cifra del encabezado del perfil: «12» / «Boletos vendidos». Cada perfil pasa las suyas (hasta tres).
struct CifraPerfil: Equatable {
    var valor: String
    var etiqueta: String
}

/// Grupo de filas propio de un perfil (por ejemplo «Compras» en el comprador). Va después de «Cambiar de modo».
struct GrupoPerfil {
    var titulo: String? = nil
    var filas: [DatosFila]
}

/// Perfil de la cuenta: lo comparten los cinco perfiles para que se vea y se sienta igual (Android:
/// `ui/PerfilEquipo.kt`).
///
/// De arriba abajo: título «Perfil», encabezado a la izquierda (avatar con las iniciales del NOMBRE, nombre, correo;
/// el equipo ve además su rol y organización, el comprador no), hasta tres cifras del perfil, «Cambiar de modo»,
/// los grupos propios, Mi cuenta (celular y Apariencia), Ayuda, Legal con «Eliminar mi cuenta», «Cerrar sesión» y la
/// versión.
///
/// - Cerrar sesión pide confirmación en una hoja inferior.
/// - Eliminar mi cuenta abre `EliminarCuentaHoja`: reconfirma con la contraseña (o con Apple o Google), enseña los
///   boletos que se perderían y llama a `DELETE /auth/me`. Con el 200 borra todo lo del teléfono y sale a Entrar.
/// - Apariencia (Automática / Clara / Oscura) solo cambia algo en el admin, que es el único con piel clara y oscura;
///   en los demás la fila no se dibuja (decía «Siempre oscura» sin flecha y sin hacer nada: ronda 8, COMP-R6-02).
@MainActor
struct PerfilEquipoView<Extra: View>: View {
    @Environment(SessionStore.self) private var sesion
    @Environment(\.piel) private var piel
    @Environment(\.openURL) private var abrirURL

    /// Se conserva por las llamadas anteriores; la letra ya crece sola con Dynamic Type.
    let escala: CGFloat
    let cifras: [CifraPerfil]
    let gruposExtra: [GrupoPerfil]
    let conTitulo: Bool
    /// Ancho máximo del perfil cuando va en UNA columna (en dos columnas siempre es `MedidasEquipo.perfilDosColumnasMax`).
    let columnaUnica: CGFloat
    /// Lo que un perfil necesita hacer ANTES de cerrar la sesión (la puerta sube lo escaneado sin señal y borra sus
    /// listas). Se espera a que termine; el cierre sigue aunque falle.
    let antesDeCerrarSesion: (() async -> Void)?
    /// Una advertencia propia del perfil que se agrega al texto de «¿Cerrar sesión?» (la taquilla: «Hay una caja abierta con
    /// $X»; la puerta: «Hay N escaneos sin enviar»). `nil` = ninguna.
    let avisoCierre: String?
    /// Sistema v4 en el encabezado y en «Cambiar de modo» (Puerta, Taquilla y Promotor): título en la letra ancha, avatar a la izquierda con
    /// los datos a su derecha y los modos con su ícono 3D de color. Con `false` (Admin y Comprador) todo queda como siempre.
    let estiloV4: Bool
    /// Cabecera fija propia del perfil. Va dentro para que «¿Cerrar sesión?» también la oscurezca con el teléfono acostado.
    let encabezado: AnyView?
    let extra: () -> Extra

    @Environment(\.dynamicTypeSize) private var tamanoLetra
    @State private var confirmandoSalida = false
    @State private var cerrandoSesion = false
    @State private var eligiendoApariencia = false
    @State private var eliminandoCuenta = false
    @State private var legal: PaginaLegal?

    init(
        escala: CGFloat = 1,
        cifras: [CifraPerfil] = [],
        gruposExtra: [GrupoPerfil] = [],
        conTitulo: Bool = true,
        columnaUnica: CGFloat = MedidasEquipo.perfilMax,
        antesDeCerrarSesion: (() async -> Void)? = nil,
        avisoCierre: String? = nil,
        estiloV4: Bool = false,
        encabezado: AnyView? = nil,
        @ViewBuilder extra: @escaping () -> Extra
    ) {
        self.escala = escala
        self.cifras = cifras
        self.gruposExtra = gruposExtra
        self.conTitulo = conTitulo
        self.columnaUnica = columnaUnica
        self.antesDeCerrarSesion = antesDeCerrarSesion
        self.avisoCierre = avisoCierre
        self.estiloV4 = estiloV4
        self.encabezado = encabezado
        self.extra = extra
    }

    /// El perfil cambia a dos columnas (identidad y cifras a la izquierda; ajustes y cuenta a la derecha) cuando el ancho
    /// libre lo permite y la letra no es grande (PR4-09, PR3-02): en una tableta o con el teléfono acostado no hay mitades
    /// vacías ni valores lejos de su etiqueta.
    var body: some View {
        GeometryReader { medida in
            let dosColumnas: Bool = MedidasEquipo.perfilEnDosColumnas(
                ancho: medida.size.width, letraGrande: Adaptable.esLetraGrande(tamanoLetra)
            )
            ScrollView {
                contenido(dosColumnas: dosColumnas)
                    .padding(.horizontal, Esp.margen)
                    // En iPad el perfil es un formulario centrado, no una tabla de punta a punta (640 pt, o 1040 en dos columnas).
                    .columnaCentrada(maximo: MedidasEquipo.columnaDePerfil(dosColumnas: dosColumnas, columnaUnica: columnaUnica))
            }
            .scrollIndicators(.hidden)
        }
        .background(piel.fondo.ignoresSafeArea())
        // Con encabezado propio (`conTitulo: false`) el perfil no llega al reloj: el velo tapaba una franja debajo del encabezado.
        .scrimBarraEstado(visible: conTitulo)
        .safeAreaInset(edge: .top, spacing: 0) { encabezado }
        // Un solo botón y una sola hoja de «Cerrar sesión» para todos los perfiles (`CerrarSesion.swift`).
        .hojaCerrarSesion(
            $confirmandoSalida,
            perfil: sesion.perfilActivo,
            aviso: avisoCierre,
            alConfirmar: { cerrarSesion() }
        )
        .hojaEleccion(
            $eligiendoApariencia,
            titulo: "Apariencia",
            opciones: ModoApariencia.allCases.map { modo in
                OpcionHoja(clave: modo.rawValue, titulo: modo.etiqueta, detalle: modo.detalle, elegida: modo == Apariencia.compartida.modoEfectivo(para: sesion.perfilActivo))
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

    // MARK: Disposición

    private func contenido(dosColumnas: Bool) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            if conTitulo && estiloV4 {
                Text("Perfil")
                    .font(V4Taq.titulo(32))
                    .foregroundStyle(piel.v4.tx)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.top, Esp.s)
                    .accessibilityAddTraits(.isHeader)
            } else if conTitulo {
                TopBarBT(titulo: "Perfil", margen: 0)
            } else {
                Spacer().frame(height: Esp.m)
            }
            if dosColumnas {
                HStack(alignment: .top, spacing: Esp.l) {
                    VStack(alignment: .leading, spacing: 0) { columnaDeIdentidad }
                        .frame(maxWidth: .infinity, alignment: .topLeading)
                    VStack(alignment: .leading, spacing: 0) { columnaDeCuenta }
                        .frame(maxWidth: .infinity, alignment: .topLeading)
                }
            } else {
                VStack(alignment: .leading, spacing: 0) {
                    columnaDeIdentidad
                    columnaDeCuenta
                }
            }
            Text("Black Ticket · versión \(VersionApp.texto)")
                .font(piel.tipoEtiqueta)
                .foregroundStyle(piel.tintaSuave)
                .frame(maxWidth: .infinity)
                .padding(.top, Esp.m)
                .padding(.bottom, Esp.l)
        }
    }

    /// Quién es: avatar, nombre, correo, rol; sus cifras, «Cambiar de modo» y los grupos propios del perfil.
    @ViewBuilder private var columnaDeIdentidad: some View {
        let usuario = sesion.usuario
        let activo = sesion.perfilActivo
        let esComprador = activo == .comprador

        // Encabezado, alineado a la izquierda.
        Spacer().frame(height: Esp.m)
        if estiloV4 {
            encabezadoV4(usuario: usuario, activo: activo, esComprador: esComprador)
        } else {
            AvatarBT(iniciales: inicialesDe(nombre: usuario?.nombreCompleto, correo: usuario?.email), color: activo.colorAvatar)
            Spacer().frame(height: Esp.m)
            Text(usuario?.nombreCompleto ?? "Tu cuenta")
                .font(Tipo.grande).foregroundStyle(piel.tinta).lineLimit(2)
            if let correo = usuario?.email {
                // Con letra grande el correo pasa a dos renglones, con el corte en la arroba (antes: «scanner@ci.exa…»).
                Text(CorreoPerfilR8.paraMostrar(correo))
                    .font(piel.tipoSecundario).foregroundStyle(piel.tintaSuave)
                    .lineLimit(CorreoPerfilR8.renglones(letraGrande: Adaptable.esLetraGrande(tamanoLetra)))
                    .accessibilityLabel(correo)
            }
            // El comprador no ve su rol ni la organización (eso es del equipo).
            if !esComprador {
                let linea = [nombreDeRol(usuario?.role), usuario?.organizationName ?? ""]
                    .filter { !$0.isEmpty }.joined(separator: " · ")
                if !linea.isEmpty {
                    V4TextoConPunto(linea).font(piel.tipoSecundario).foregroundStyle(piel.tintaSuave).v4Lineas(2)
                        .padding(.top, Esp.mini)
                }
            }
        }

        if !cifras.isEmpty {
            bloque { cifrasDelPerfil }
        }

        if sesion.perfilesAlcanzables.count > 1 && estiloV4 {
            bloque {
                V4PerfilGrupo(titulo: "Cambiar de perfil", filas: sesion.perfilesAlcanzables.map { (p: Perfil) -> V4PerfilFila in
                    let esActivo: Bool = p == activo
                    return V4PerfilFila(
                        titulo: p.etiqueta, subtitulo: p.descripcion,
                        icono: V4PerfilIcono.modulo(clave: Self.claveDeIcono(p), glifo: "user-circle", color: p.color(oscuro: piel.oscura)),
                        chevron: !esActivo, marcada: esActivo,
                        accion: esActivo ? nil : {
                            Haptica.toque(.medium)
                            sesion.elegirPerfil(p)
                        }
                    )
                })
            }
        } else if sesion.perfilesAlcanzables.count > 1 {
            bloque {
                GrupoBT(titulo: "Cambiar de perfil", filas: sesion.perfilesAlcanzables.map { p in
                    let esActivo = p == activo
                    return DatosFila(
                        titulo: p.etiqueta, icono: p.icono, subtitulo: p.descripcion, chevron: !esActivo,
                        colorIcono: p.color(oscuro: piel.oscura), marcada: esActivo,
                        accion: esActivo ? nil : {
                            Haptica.toque(.medium)
                            sesion.elegirPerfil(p)
                        }
                    )
                })
            }
        }

        ForEach(Array(gruposExtra.enumerated()), id: \.offset) { _, grupo in
            bloque { GrupoBT(titulo: grupo.titulo, filas: grupo.filas) }
        }
    }

    /// El ícono 3D de color de cada modo (`v4_mod_<clave>`): el comprador lleva el de los boletos, el admin el del equipo.
    private static func claveDeIcono(_ perfil: Perfil) -> String {
        switch perfil {
        case .comprador: return "boletos"
        case .admin: return "equipo"
        case .promotor: return "promotor"
        case .taquilla: return "taquilla"
        case .puerta: return "puerta"
        }
    }

    /// El mismo círculo negro con filo champaña de «Más», en todos los perfiles del equipo.
    private func circuloDeCuenta(_ iniciales: String) -> some View {
        Text(iniciales)
            .font(Font.custom(V4Fuente.anchoBold, fixedSize: 24))
            .foregroundStyle(V4Oro.c300)
            .lineLimit(1)
            .minimumScaleFactor(0.5)
            .frame(width: 72, height: 72)
            .background(Circle().fill(V4Negro.marca))
            .overlay(Circle().strokeBorder(V4Oro.c500, lineWidth: 1.5))
            .accessibilityHidden(true)
    }

    /// Sistema v4: el avatar a la izquierda y, a su derecha, el nombre en la letra ancha, el correo y el rol. Con letra grande los datos
    /// bajan debajo del avatar para que nada se corte.
    @ViewBuilder private func encabezadoV4(usuario: Usuario?, activo: Perfil, esComprador: Bool) -> some View {
        let iniciales: String = inicialesDe(nombre: usuario?.nombreCompleto, correo: usuario?.email)
        let linea: String = [nombreDeRol(usuario?.role), usuario?.organizationName ?? ""]
            .filter { !$0.isEmpty }.joined(separator: " · ")
        let datos: some View = VStack(alignment: .leading, spacing: 2) {
            Text(usuario?.nombreCompleto ?? "Tu cuenta")
                .font(V4Taq.nombre(22)).foregroundStyle(piel.tinta).v4Lineas(2)
                .fixedSize(horizontal: false, vertical: true)
            if let correo = usuario?.email {
                Text(CorreoPerfilR8.paraMostrar(correo))
                    .font(V4Taq.texto(16)).foregroundStyle(piel.tintaSuave)
                    .lineLimit(CorreoPerfilR8.renglones(letraGrande: Adaptable.esLetraGrande(tamanoLetra)))
                    .accessibilityLabel(correo)
            }
            if !esComprador && !linea.isEmpty {
                V4TextoConPunto(linea).font(V4Taq.texto(16)).foregroundStyle(piel.tintaSuave).v4Lineas(2)
            }
        }
        if Adaptable.esLetraGrande(tamanoLetra) {
            VStack(alignment: .leading, spacing: Esp.s) {
                circuloDeCuenta(iniciales)
                datos
            }
        } else {
            HStack(alignment: .center, spacing: Esp.m) {
                circuloDeCuenta(iniciales)
                datos.frame(maxWidth: .infinity, alignment: .leading)
            }
        }
    }

    /// Lo que se ajusta: lo propio del perfil (`extra`), Mi cuenta, Ayuda, Legal, la baja de la cuenta y «Cerrar sesión».
    @ViewBuilder private var columnaDeCuenta: some View {
        let usuario = sesion.usuario
        let activo = sesion.perfilActivo
        let variantes = Pieles.tieneVariantes(activo)

        extra()

        let miCuenta: [DatosFila] = filasMiCuenta(usuario: usuario, variantes: variantes)
        if !miCuenta.isEmpty {
            bloque {
                GrupoBT(titulo: "Mi cuenta", filas: miCuenta)
            }
        }
        bloque {
            GrupoBT(titulo: "Ayuda", filas: filasAyuda(correo: usuario?.email))
        }
        bloque {
            GrupoBT(titulo: "Legal", filas: [
                DatosFila(titulo: "Términos de uso", icono: "doc.text", colorIcono: ColoresDelPerfil.legal, accion: { legal = .terminos }, modulo: "ordenes"),
                DatosFila(titulo: "Aviso de privacidad", icono: "hand.raised", colorIcono: ColoresDelPerfil.legal, accion: { legal = .privacidad }, modulo: "seguridad"),
            ])
        }
        // «Eliminar mi cuenta» va aparte de Legal: es la única acción que no se deshace. Solo el comprador la ve como
        // botón; al equipo se le dice que quien administra su cuenta la da de baja (igual que en Android).
        if BajaDeCuenta.separaDeCerrarSesion(perfil: activo, cuentaDeComprador: puedeBorrarseDesdeComprador(sesion.rol)) {
            // Comprador: «Cerrar sesión» cierra la lista y «Eliminar mi cuenta» queda al final, con aire de sobra: dos acciones
            // destructivas pegadas se tocaban sin querer (captura perfil-abajo). El equipo conserva su disposición de siempre.
            bloque { botonCerrarSesion }
            bloque { filaDeBaja(activo) }
                .padding(.top, Esp.xl)
        } else {
            bloque { filaDeBaja(activo) }
            bloque { botonCerrarSesion }
        }
    }

    private func filaDeBaja(_ activo: Perfil) -> some View {
        GrupoBT(filas: [
            BajaDeCuenta.fila(
                perfil: activo, cuentaDeComprador: puedeBorrarseDesdeComprador(sesion.rol),
                alEliminar: { eliminandoCuenta = true }),
        ])
    }

    private var botonCerrarSesion: some View {
        BotonCerrarSesion(cargando: cerrandoSesion) {
            confirmandoSalida = true
        }
    }

    // MARK: Piezas

    private func bloque<Contenido: View>(@ViewBuilder _ contenido: () -> Contenido) -> some View {
        contenido().padding(.top, Esp.l)
    }

    private func filasMiCuenta(usuario: Usuario?, variantes: Bool) -> [DatosFila] {
        var filas: [DatosFila] = []
        if let celular = usuario?.phone, !celular.isEmpty {
            filas.append(DatosFila(
                titulo: "Celular", icono: "iphone", valor: formatoCelularMx(celular), chevron: false,
                colorIcono: ColoresDelPerfil.miCuenta))
        }
        // Solo donde se puede cambiar (el admin): una fila que parece botón y no hace nada no se dibuja.
        if PerfilFilasR8.muestraApariencia(perfil: sesion.perfilActivo) && variantes {
            filas.append(DatosFila(
                titulo: "Apariencia", icono: "circle.lefthalf.filled", valor: Apariencia.compartida.modoEfectivo(para: sesion.perfilActivo).etiqueta, chevron: true,
                colorIcono: ColoresDelPerfil.miCuenta,
                accion: { eligiendoApariencia = true }, modulo: "apariencia"
            ))
        }
        return filas
    }

    private func filasAyuda(correo: String?) -> [DatosFila] {
        var filas: [DatosFila] = []
        let sufijo = correo.map { " (\($0))" } ?? ""
        if !Soporte.whatsapp.isEmpty {
            filas.append(DatosFila(
                titulo: "Escribir por WhatsApp", icono: "message", subtitulo: "Te respondemos en el día",
                colorIcono: ColoresDelPerfil.ayuda,
                accion: {
                    if let url = Soporte.urlWhatsApp(digitos: Soporte.whatsapp, mensaje: "Hola, necesito ayuda con mi cuenta de Black Ticket\(sufijo).") {
                        abrirURL(url)
                    }
                }, modulo: "ayuda"
            ))
        }
        filas.append(DatosFila(
            titulo: "Escribir a soporte", icono: "envelope", subtitulo: "Te respondemos por correo",
            colorIcono: ColoresDelPerfil.ayuda,
            accion: {
                if let url = Soporte.urlCorreo(para: Soporte.email, asunto: "Ayuda con Black Ticket", cuerpo: "Hola, necesito ayuda con mi cuenta\(sufijo).\n\n") {
                    abrirURL(url)
                }
            }, modulo: "soporte"
        ))
        return filas
    }

    private var cifrasDelPerfil: some View {
        Group {
            if Adaptable.esLetraGrande(tamanoLetra) {
                cifrasApiladas
            } else {
                cifrasEnFila
            }
        }
        .background(piel.superficie, in: RoundedRectangle(cornerRadius: Radio.tarjeta, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: Radio.tarjeta, style: .continuous).stroke(piel.borde, lineWidth: 1))
    }

    /// Con letra grande cada cifra va en su renglón (etiqueta y valor apilados): en columnas, «Escaneos» se partía.
    private var cifrasApiladas: some View {
        VStack(spacing: 0) {
            ForEach(Array(cifras.prefix(3).enumerated()), id: \.offset) { indice, cifra in
                if indice > 0 {
                    Rectangle().fill(piel.borde).frame(height: 1)
                }
                VStack(alignment: .leading, spacing: Esp.mini) {
                    Text(cifra.valor).font(Tipo.grande).monospacedDigit().foregroundStyle(piel.tinta)
                        .lineLimit(1).minimumScaleFactor(0.7)
                    Text(cifra.etiqueta).font(piel.tipoEtiqueta).foregroundStyle(piel.tintaSuave).lineLimit(3)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(Esp.m)
                .accessibilityElement(children: .combine)
            }
        }
    }

    private var cifrasEnFila: some View {
        HStack(spacing: 0) {
            ForEach(Array(cifras.prefix(3).enumerated()), id: \.offset) { indice, cifra in
                if indice > 0 {
                    Rectangle().fill(piel.borde).frame(width: 1)
                }
                VStack(spacing: Esp.mini) {
                    Text(cifra.valor).font(Tipo.grande).monospacedDigit().foregroundStyle(piel.tinta).lineLimit(1)
                        .minimumScaleFactor(0.7)
                    Text(cifra.etiqueta).font(piel.tipoEtiqueta).foregroundStyle(piel.tintaSuave)
                        .multilineTextAlignment(.center).lineLimit(3)
                }
                .frame(maxWidth: .infinity)
                .padding(.vertical, Esp.m)
                .padding(.horizontal, Esp.s)
                .accessibilityElement(children: .combine)
            }
        }
        .fixedSize(horizontal: false, vertical: true)
    }

    /// Primero lo que el perfil necesita hacer antes de salir (sin pasar de 8 s: la puerta lo acota por dentro), después el
    /// cierre. Un segundo toque mientras tanto no hace nada.
    private func cerrarSesion() {
        guard !cerrandoSesion else { return }
        cerrandoSesion = true
        Task {
            await antesDeCerrarSesion?()
            sesion.cerrarSesion()
            cerrandoSesion = false
        }
    }
}

extension PerfilEquipoView where Extra == EmptyView {
    init(
        escala: CGFloat = 1,
        cifras: [CifraPerfil] = [],
        gruposExtra: [GrupoPerfil] = [],
        conTitulo: Bool = true,
        columnaUnica: CGFloat = MedidasEquipo.perfilMax,
        antesDeCerrarSesion: (() async -> Void)? = nil,
        avisoCierre: String? = nil,
        estiloV4: Bool = false,
        encabezado: AnyView? = nil
    ) {
        self.init(
            escala: escala, cifras: cifras, gruposExtra: gruposExtra, conTitulo: conTitulo, columnaUnica: columnaUnica,
            antesDeCerrarSesion: antesDeCerrarSesion, avisoCierre: avisoCierre, estiloV4: estiloV4,
            encabezado: encabezado, extra: { EmptyView() }
        )
    }
}

/// Quién puede darse de baja desde la app. Solo el comprador (paridad con Android, `ui/PerfilEquipo.kt`): las cuentas del
/// equipo (admin, promotor, taquilla y puerta) las crea y gobierna el administrador, y borrarlas a mitad de un turno dejaría
/// dinero o puertas sin responsable. Función pura: se prueba sin pantalla (`PerfilRonda5Tests`).
enum BajaDeCuenta {
    static let tituloComprador = "Eliminar mi cuenta"
    static let tituloEquipo = "Baja de esta cuenta"
    static let textoEquipo = "La da de baja el administrador de tu cuenta. Pídesela a esa persona."

    /// Solo el comprador tiene el botón «Eliminar mi cuenta».
    static func puedeEliminarDesdeLaApp(_ perfil: Perfil) -> Bool {
        perfil == .comprador
    }

    /// «Eliminar mi cuenta» es un botón rojo de verdad (solo el comprador con cuenta de comprador): va debajo de «Cerrar sesión» y
    /// lejos de él, no pegado encima. Para el equipo la fila es un texto sin acción y todo queda como estaba.
    static func separaDeCerrarSesion(perfil: Perfil, cuentaDeComprador: Bool = true) -> Bool {
        puedeEliminarDesdeLaApp(perfil) && cuentaDeComprador
    }

    /// La fila del grupo de baja: un botón rojo para el comprador; para el equipo, un texto sin acción que dice a quién
    /// pedirla.
    ///
    /// `cuentaDeComprador`: falso si la cuenta es del equipo aunque esté usando el modo Comprador (un admin que mira la
    /// cartelera no se da de baja desde ahí).
    static func fila(perfil: Perfil, cuentaDeComprador: Bool = true, alEliminar: @escaping () -> Void) -> DatosFila {
        if puedeEliminarDesdeLaApp(perfil) && cuentaDeComprador {
            return DatosFila(titulo: tituloComprador, icono: "trash", chevron: false, peligro: true, accion: alEliminar)
        }
        // PR6-03: el texto completo, sin «…» (con letra grande se cortaba a media frase); con el color del grupo de la cuenta.
        return DatosFila(
            titulo: tituloEquipo, icono: "lock.shield", subtitulo: textoEquipo, chevron: false,
            colorIcono: ColoresDelPerfil.miCuenta, subtituloCompleto: true, modulo: "equipo")
    }
}

/// El texto de «¿Cerrar sesión?» según quién sale y desde qué aparato. Función pura: se prueba sin pantalla.
enum TextosSalida {
    /// «teléfono» o «iPad»: el texto nunca dice «teléfono» en una tableta.
    @MainActor
    static func aparatoActual() -> String {
        UIDevice.current.userInterfaceIdiom == .pad ? "iPad" : "teléfono"
    }

    static func mensaje(perfil: Perfil, aparato: String, aviso: String?) -> String {
        var texto = "Saldrás de tu cuenta en este \(aparato). Para volver a entrar necesitas tu correo y tu contraseña."
        // Solo el comprador guarda boletos en el aparato.
        if perfil == .comprador {
            texto += " Los boletos guardados en este \(aparato) se borran."
        }
        if let aviso, !aviso.isEmpty {
            texto += " " + aviso
        }
        return texto
    }
}
