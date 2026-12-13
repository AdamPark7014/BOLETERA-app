import SwiftUI

/// Una cifra del encabezado del perfil: «12» / «Boletos vendidos». Cada perfil pasa las suyas (hasta tres).
struct CifraPerfil: Equatable {
    var valor: String
    var etiqueta: String
}

/// Grupo de filas propio de un perfil (por ejemplo «Compras» en el comprador). Va después de «Cambiar de interfaz».
struct GrupoPerfil {
    var titulo: String? = nil
    var filas: [DatosFila]
}

/// Perfil de la cuenta: lo comparten los cinco perfiles para que se vea y se sienta igual (Android:
/// `ui/PerfilEquipo.kt`).
///
/// De arriba abajo: título «Perfil», encabezado a la izquierda (avatar con las iniciales del NOMBRE, nombre, correo;
/// el equipo ve además su rol y organización, el comprador no), hasta tres cifras del perfil, «Cambiar de interfaz»,
/// los grupos propios, Mi cuenta (celular y Apariencia), Ayuda, Legal con «Eliminar mi cuenta», «Cerrar sesión» y la
/// versión.
///
/// - Cerrar sesión pide confirmación en una hoja inferior.
/// - Eliminar mi cuenta son dos pasos (explicación, luego escribir ELIMINAR). El API aún no tiene un endpoint para que
///   la persona se dé de baja sola, así que el segundo paso abre un correo ya escrito a soporte. PENDIENTE del API:
///   `DELETE /auth/me`; cuando exista, solo cambia `pedirBaja`.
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
    let extra: () -> Extra

    @State private var confirmandoSalida = false
    @State private var eligiendoApariencia = false
    @State private var eliminarPaso1 = false
    @State private var eliminarPaso2 = false
    @State private var confirmacion = ""
    @State private var legal: PaginaLegal?

    init(
        escala: CGFloat = 1,
        cifras: [CifraPerfil] = [],
        gruposExtra: [GrupoPerfil] = [],
        conTitulo: Bool = true,
        @ViewBuilder extra: @escaping () -> Extra
    ) {
        self.escala = escala
        self.cifras = cifras
        self.gruposExtra = gruposExtra
        self.conTitulo = conTitulo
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
                        GrupoBT(titulo: "Cambiar de interfaz", filas: sesion.perfilesAlcanzables.map { p in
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
                        DatosFila(titulo: "Eliminar mi cuenta", icono: "trash", chevron: false, peligro: true, accion: {
                            confirmacion = ""
                            eliminarPaso1 = true
                        }),
                    ])
                }

                bloque {
                    BotonBT(titulo: "Cerrar sesión", estilo: .secundario, icono: "rectangle.portrait.and.arrow.right") {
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
        }
        .scrollIndicators(.hidden)
        .background(piel.fondo.ignoresSafeArea())
        .hojaConfirmacion(
            $confirmandoSalida,
            titulo: "¿Cerrar sesión?",
            mensaje: "Saldrás de tu cuenta en este teléfono. Para volver a entrar necesitas tu correo y tu contraseña. Los boletos guardados en este teléfono se borran.",
            textoAccion: "Cerrar sesión",
            alConfirmar: { sesion.cerrarSesion() }
        )
        .hojaEleccion(
            $eligiendoApariencia,
            titulo: "Apariencia",
            opciones: ModoApariencia.allCases.map { modo in
                OpcionHoja(clave: modo.rawValue, titulo: modo.etiqueta, detalle: modo.detalle, elegida: modo == Apariencia.compartida.modo)
            },
            alElegir: { opcion in Apariencia.compartida.elegir(ModoApariencia.deClave(opcion.clave)) }
        )
        .hojaConfirmacion(
            $eliminarPaso1,
            titulo: "¿Eliminar tu cuenta?",
            mensaje: "Pierdes el acceso a tus boletos, tu historial y tus datos. No se puede deshacer.",
            textoAccion: "Continuar",
            peligro: true,
            alConfirmar: {
                // La primera hoja se está cerrando: la segunda espera a que termine para que iOS la presente.
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { eliminarPaso2 = true }
            }
        )
        .hojaConfirmacion(
            $eliminarPaso2,
            titulo: "Confirma la baja",
            mensaje: "Escribe ELIMINAR para pedirla. Se abre un correo a soporte con tu solicitud y te avisamos por correo cuando tu cuenta quede eliminada.",
            textoAccion: "Pedir la baja",
            peligro: true,
            accionHabilitada: confirmaBajaDeCuenta(confirmacion),
            alConfirmar: { pedirBaja() },
            contenido: {
                CampoBT(titulo: "Escribe ELIMINAR", texto: $confirmacion, mayusculas: .characters, corregir: false)
            }
        )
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
            titulo: "Apariencia", icono: "moon.fill", valor: valor, chevron: variantes,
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
        .background(piel.superficie, in: RoundedRectangle(cornerRadius: Radio.tarjeta, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: Radio.tarjeta, style: .continuous).stroke(piel.borde, lineWidth: 1))
    }

    private func pedirBaja() {
        let usuario = sesion.usuario
        if let url = Soporte.urlBajaDeCuenta(nombre: usuario?.nombreCompleto, correo: usuario?.email) {
            abrirURL(url)
        }
    }
}

extension PerfilEquipoView where Extra == EmptyView {
    init(escala: CGFloat = 1, cifras: [CifraPerfil] = [], gruposExtra: [GrupoPerfil] = [], conTitulo: Bool = true) {
        self.init(escala: escala, cifras: cifras, gruposExtra: gruposExtra, conTitulo: conTitulo, extra: { EmptyView() })
    }
}

/// ¿Escribió ELIMINAR? (sin importar mayúsculas ni espacios en los extremos).
func confirmaBajaDeCuenta(_ texto: String) -> Bool {
    texto.trimmingCharacters(in: .whitespacesAndNewlines).caseInsensitiveCompare("ELIMINAR") == .orderedSame
}
