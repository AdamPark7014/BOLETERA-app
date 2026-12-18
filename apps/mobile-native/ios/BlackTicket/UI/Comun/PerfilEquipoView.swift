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
///   en los demás la fila dice «Siempre oscura» o «Siempre clara».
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
    /// Lo que un perfil necesita hacer ANTES de cerrar la sesión (la puerta sube lo escaneado sin señal y borra sus
    /// listas). Se espera a que termine; el cierre sigue aunque falle.
    let antesDeCerrarSesion: (() async -> Void)?
    /// Una advertencia propia del perfil que se agrega al texto de «¿Cerrar sesión?» (la taquilla: «Hay una caja abierta con
    /// $X»; la puerta: «Hay N escaneos sin enviar»). `nil` = ninguna.
    let avisoCierre: String?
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
        antesDeCerrarSesion: (() async -> Void)? = nil,
        avisoCierre: String? = nil,
        @ViewBuilder extra: @escaping () -> Extra
    ) {
        self.escala = escala
        self.cifras = cifras
        self.gruposExtra = gruposExtra
        self.conTitulo = conTitulo
        self.antesDeCerrarSesion = antesDeCerrarSesion
        self.avisoCierre = avisoCierre
        self.extra = extra
    }

    var body: some View {
        let usuario = sesion.usuario
        let activo = sesion.perfilActivo
        let esComprador = activo == .comprador
        let variantes = Pieles.tieneVariantes(activo)

        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                if conTitulo {
                    TopBarBT(titulo: "Perfil", margen: 0)
                } else {
                    Spacer().frame(height: Esp.m)
                }

                // Encabezado, alineado a la izquierda.
                Spacer().frame(height: Esp.m)
                AvatarBT(iniciales: inicialesDe(nombre: usuario?.nombreCompleto, correo: usuario?.email), color: activo.color(oscuro: piel.oscura))
                Spacer().frame(height: Esp.m)
                Text(usuario?.nombreCompleto ?? "Tu cuenta")
                    .font(Tipo.grande).foregroundStyle(piel.tinta).lineLimit(2)
                if let correo = usuario?.email {
                    Text(correo).font(Tipo.secundario).foregroundStyle(piel.tintaSuave).lineLimit(1)
                }
                // El comprador no ve su rol ni la organización (eso es del equipo).
                if !esComprador {
                    let linea = [nombreDeRol(usuario?.role), usuario?.organizationName ?? ""]
                        .filter { !$0.isEmpty }.joined(separator: " · ")
                    if !linea.isEmpty {
                        Text(linea).font(Tipo.secundario).foregroundStyle(piel.tintaSuave).lineLimit(2)
                            .padding(.top, Esp.mini)
                    }
                }

                if !cifras.isEmpty {
                    bloque { cifrasDelPerfil }
                }

                if sesion.perfilesAlcanzables.count > 1 {
                    bloque {
                        GrupoBT(titulo: "Cambiar de modo", filas: sesion.perfilesAlcanzables.map { p in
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

                extra()

                bloque {
                    GrupoBT(titulo: "Mi cuenta", filas: filasMiCuenta(usuario: usuario, variantes: variantes))
                }
                bloque {
                    GrupoBT(titulo: "Ayuda", filas: filasAyuda(correo: usuario?.email))
                }
                bloque {
                    GrupoBT(titulo: "Legal", filas: [
                        DatosFila(titulo: "Términos de uso", icono: "doc.text", accion: { legal = .terminos }),
                        DatosFila(titulo: "Aviso de privacidad", icono: "hand.raised", accion: { legal = .privacidad }),
                    ])
                }
                // «Eliminar mi cuenta» va aparte de Legal: es la única acción que no se deshace. Solo el comprador la ve como
                // botón; al equipo se le dice que su administrador da de baja la cuenta (igual que en Android).
                bloque {
                    GrupoBT(filas: [
                        BajaDeCuenta.fila(perfil: activo, alEliminar: { eliminandoCuenta = true }),
                    ])
                }

                bloque {
                    BotonBT(titulo: "Cerrar sesión", estilo: .secundario, icono: "rectangle.portrait.and.arrow.right", cargando: cerrandoSesion) {
                        confirmandoSalida = true
                    }
                }
                Text("Black Ticket · versión \(VersionApp.texto)")
                    .font(Tipo.etiqueta)
                    .foregroundStyle(piel.tintaSuave)
                    .frame(maxWidth: .infinity)
                    .padding(.top, Esp.m)
                    .padding(.bottom, Esp.l)
            }
            .padding(.horizontal, Esp.margen)
            // En iPad el perfil es un formulario centrado, no una tabla de punta a punta (640 pt).
            .columnaCentrada(maximo: MedidasEquipo.perfilMax)
        }
        .scrollIndicators(.hidden)
        .background(piel.fondo.ignoresSafeArea())
        .scrimBarraEstado()
        .hojaConfirmacion(
            $confirmandoSalida,
            titulo: "¿Cerrar sesión?",
            mensaje: TextosSalida.mensaje(
                perfil: activo, aparato: TextosSalida.aparatoActual(), aviso: avisoCierre),
            textoAccion: "Cerrar sesión",
            peligro: true,
            alConfirmar: { cerrarSesion() }
        )
        .hojaEleccion(
            $eligiendoApariencia,
            titulo: "Apariencia",
            opciones: ModoApariencia.allCases.map { modo in
                OpcionHoja(clave: modo.rawValue, titulo: modo.etiqueta, detalle: modo.detalle, elegida: modo == Apariencia.compartida.modo)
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

    // MARK: Piezas

    private func bloque<Contenido: View>(@ViewBuilder _ contenido: () -> Contenido) -> some View {
        contenido().padding(.top, Esp.l)
    }

    private func filasMiCuenta(usuario: Usuario?, variantes: Bool) -> [DatosFila] {
        var filas: [DatosFila] = []
        if let celular = usuario?.phone, !celular.isEmpty {
            filas.append(DatosFila(titulo: "Celular", icono: "iphone", valor: formatoCelularMx(celular), chevron: false))
        }
        let valor = variantes ? Apariencia.compartida.modo.etiqueta : (piel.oscura ? "Siempre oscura" : "Siempre clara")
        filas.append(DatosFila(
            titulo: "Apariencia", icono: variantes ? "circle.lefthalf.filled" : (piel.oscura ? "moon.fill" : "sun.max.fill"), valor: valor, chevron: variantes,
            accion: variantes ? { eligiendoApariencia = true } : nil
        ))
        return filas
    }

    private func filasAyuda(correo: String?) -> [DatosFila] {
        var filas: [DatosFila] = []
        let sufijo = correo.map { " (\($0))" } ?? ""
        if !Soporte.whatsapp.isEmpty {
            filas.append(DatosFila(
                titulo: "Escribir por WhatsApp", icono: "message", subtitulo: "Te respondemos en el día",
                accion: {
                    if let url = Soporte.urlWhatsApp(digitos: Soporte.whatsapp, mensaje: "Hola, necesito ayuda con mi cuenta de Black Ticket\(sufijo).") {
                        abrirURL(url)
                    }
                }
            ))
        }
        filas.append(DatosFila(
            titulo: "Escribir a soporte", icono: "envelope", subtitulo: "Te respondemos por correo",
            accion: {
                if let url = Soporte.urlCorreo(para: Soporte.email, asunto: "Ayuda con Black Ticket", cuerpo: "Hola, necesito ayuda con mi cuenta\(sufijo).\n\n") {
                    abrirURL(url)
                }
            }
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
                    Text(cifra.etiqueta).font(Tipo.etiqueta).foregroundStyle(piel.tintaSuave).lineLimit(3)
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
                    Text(cifra.etiqueta).font(Tipo.etiqueta).foregroundStyle(piel.tintaSuave)
                        .multilineTextAlignment(.center).lineLimit(2)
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
        antesDeCerrarSesion: (() async -> Void)? = nil,
        avisoCierre: String? = nil
    ) {
        self.init(
            escala: escala, cifras: cifras, gruposExtra: gruposExtra, conTitulo: conTitulo,
            antesDeCerrarSesion: antesDeCerrarSesion, avisoCierre: avisoCierre, extra: { EmptyView() }
        )
    }
}

/// Quién puede darse de baja desde la app. Solo el comprador (paridad con Android, `ui/PerfilEquipo.kt`): las cuentas del
/// equipo (admin, promotor, taquilla y puerta) las crea y gobierna el administrador, y borrarlas a mitad de un turno dejaría
/// dinero o puertas sin responsable. Función pura: se prueba sin pantalla (`PerfilRonda5Tests`).
enum BajaDeCuenta {
    static let tituloComprador = "Eliminar mi cuenta"
    static let tituloEquipo = "Baja de esta cuenta"
    static let textoEquipo = "La da de baja tu administrador. Pídesela a él."

    /// Solo el comprador tiene el botón «Eliminar mi cuenta».
    static func puedeEliminarDesdeLaApp(_ perfil: Perfil) -> Bool {
        perfil == .comprador
    }

    /// La fila del grupo de baja: un botón rojo para el comprador; para el equipo, un texto sin acción que dice a quién
    /// pedirla.
    static func fila(perfil: Perfil, alEliminar: @escaping () -> Void) -> DatosFila {
        if puedeEliminarDesdeLaApp(perfil) {
            return DatosFila(titulo: tituloComprador, icono: "trash", chevron: false, peligro: true, accion: alEliminar)
        }
        return DatosFila(titulo: tituloEquipo, icono: "lock.shield", subtitulo: textoEquipo, chevron: false)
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
