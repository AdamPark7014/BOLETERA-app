import SwiftUI
import UIKit

// M9 · Equipo: quién tiene cuenta en la organización, darle de alta a alguien y dar de baja o reactivar. La cuenta no se borra:
// su historial se queda. Al dar de alta se genera una contraseña provisional que se ve UNA sola vez, al terminar.

@MainActor
struct AdminEquipoView: View {
    @Environment(\.api) private var api
    @Environment(\.piel) private var piel
    @Environment(SessionStore.self) private var sesion
    @State private var modelo: AdminEquipoModelo = AdminEquipoModelo()
    @State private var agregando: Bool = false
    @State private var objetivo: AdminMiembro?
    @State private var confirmando: Bool = false

    private var rol: String? { sesion.usuario?.role }
    private var organizacionId: String { sesion.usuario?.organizationId ?? "" }
    private var miId: String? { sesion.usuario?.id }
    private var puedeAdministrar: Bool { AdminEquipoCalculo.puedeAdministrar(rol: rol) }

    private var mensajeDeEstaHoja: Binding<MensajeHoja?> {
        Binding<MensajeHoja?>(
            get: { agregando ? nil : modelo.mensaje },
            set: { (nuevo: MensajeHoja?) in modelo.mensaje = nuevo })
    }

    var body: some View {
        AdminHojaMarco(titulo: "Equipo", subtitulo: sesion.usuario?.organizationName) {
            if !AdminEquipoCalculo.puedeVer(rol: rol) {
                AdminSinPermisoView(detalle: "El equipo lo ve quien administra la cuenta o el recinto. Pídele que te dé de alta o te cambie el rol.")
            } else if organizacionId.isEmpty {
                AdminV2Aviso(texto: "No se pudo saber a qué organización pertenece tu cuenta. Vuelve a entrar.", tipo: .error)
            } else {
                // Invitar y dar de baja son de quien administra; el gerente de recinto solo mira y se le dice por qué.
                if puedeAdministrar {
                    BotonBT(titulo: "Agregar a alguien", icono: "ph_plus") { agregando = true }
                } else {
                    AdminV2Aviso(texto: AdminEquipoCalculo.soloLectura, tipo: .info)
                }
                AdminCargaView(
                    pantalla: modelo.pantalla,
                    textoCargando: "Buscando al equipo…",
                    reintentar: { Task { await modelo.cargar(api: api, organizacionId: organizacionId) } }
                ) { (miembros: [AdminMiembro]) in
                    lista(miembros)
                }
            }
        }
        .task(id: organizacionId) {
            guard AdminEquipoCalculo.puedeVer(rol: rol), !organizacionId.isEmpty else { return }
            await modelo.cargar(api: api, organizacionId: organizacionId)
        }
        .sheet(isPresented: $agregando) {
            AdminMiembroNuevoHoja(organizacionId: organizacionId, rolDeQuienDaElAlta: rol, modelo: modelo)
        }
        .hojaConfirmacion(
            $confirmando,
            titulo: (objetivo?.activo ?? true) ? "¿Dar de baja a esta persona?" : "¿Reactivar a esta persona?",
            mensaje: mensajeDeConfirmacion,
            textoAccion: (objetivo?.activo ?? true) ? "Dar de baja" : "Reactivar",
            peligro: objetivo?.activo ?? true
        ) {
            guard let miembro = objetivo else { return }
            Task {
                await modelo.cambiarActivo(api: api, organizacionId: organizacionId, miembro: miembro, activo: !miembro.activo)
            }
        }
        .hojaMensaje(mensajeDeEstaHoja)
    }

    private var mensajeDeConfirmacion: String {
        let nombre: String = objetivo?.nombreCompleto ?? "Esta persona"
        if objetivo?.activo ?? true {
            return "\(nombre) ya no podrá entrar a la app. Su cuenta y su historial se conservan y puedes reactivarla cuando quieras."
        }
        return "\(nombre) vuelve a poder entrar con su cuenta."
    }

    @ViewBuilder private func lista(_ miembros: [AdminMiembro]) -> some View {
        if miembros.isEmpty {
            EstadoVacioView(
                icono: "ph_users", titulo: "Todavía no hay equipo",
                detalle: "Agrega a la gente que va a vender en taquilla, escanear en la puerta o ayudarte a administrar.",
                color: piel.bt.text2)
        } else {
            GrupoBT(titulo: miembros.count == 1 ? "1 persona" : "\(miembros.count) personas", filas: miembros.map { (m: AdminMiembro) -> DatosFila in
                fila(m)
            })
        }
    }

    private func fila(_ miembro: AdminMiembro) -> DatosFila {
        let esYo: Bool = miembro.id == miId
        // Quien solo mira no actúa sobre nadie. Quien administra ve la baja solo donde el API la deja; en el resto, tocar la fila
        // dice por qué no (en lugar de no hacer nada).
        let motivo: String? = AdminEquipoCalculo.motivoSinActuar(actor: rol, miembro: miembro, esYo: esYo)
        let puede: Bool = motivo == nil
        var d = DatosFila(titulo: miembro.nombreCompleto + (esYo ? " (tú)" : ""))
        d.icono = miembro.activo ? "ph_user" : "ph_user_circle_dashed"
        if miembro.activo {
            d.iniciales = inicialesDe(nombre: miembro.nombreCompleto, correo: miembro.correo)
            d.moduloDeIniciales = AdminEquipoCalculo.moduloDeRol(miembro.rol)
        }
        d.subtitulo = "\(AdminEquipoCalculo.rolTexto(miembro.rol)) · \(CorreoPerfilR8.paraMostrar(miembro.correo))"
        d.subtituloCompleto = true
        d.valor = miembro.activo ? nil : "De baja"
        d.chevron = puede
        if puede {
            d.accion = {
                objetivo = miembro
                confirmando = true
            }
        } else if puedeAdministrar, let motivo {
            d.accion = {
                modelo.mensaje = MensajeHoja(tipo: .info, titulo: "No se puede cambiar", detalle: motivo)
            }
        }
        return d
    }
}

// MARK: Alta

@MainActor
struct AdminMiembroNuevoHoja: View {
    @Environment(\.api) private var api
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    let organizacionId: String
    let rolDeQuienDaElAlta: String?
    let modelo: AdminEquipoModelo
    @State private var borrador: AdminMiembroBorrador = AdminMiembroBorrador()
    @State private var modo: Modo = .contrasena
    @State private var descartando: Bool = false

    private var hayAlgoEscrito: Bool { AdminDescartar.hayAlgoEscrito(borrador) }

    /// Dos maneras de dar de alta: crear la cuenta con una contraseña provisional, o invitar por correo.
    enum Modo { case contrasena, invitar }

    private var roles: [String] {
        AdminEquipoCalculo.rolesQueSePuedenDar(actor: rolDeQuienDaElAlta)
    }

    var body: some View {
        Group {
            if let alta = modelo.altaCreada {
                AdminAltaListaVista(alta: alta) {
                    modelo.altaCreada = nil
                    cerrar()
                }
            } else if let invitacion = modelo.invitacionHecha {
                AdminInvitacionListaVista(invitacion: invitacion) {
                    modelo.invitacionHecha = nil
                    cerrar()
                }
            } else {
                formulario
            }
        }
        // Con algo escrito, ni el deslizón ni la «X» tiran el formulario sin preguntar. Al terminar (cuenta creada o invitación
        // hecha) ya no hay nada que perder.
        .interactiveDismissDisabled(
            modelo.altaCreada == nil && modelo.invitacionHecha == nil
                && AdminDescartar.bloqueaElDeslizon(hayAlgo: hayAlgoEscrito, trabajando: modelo.creando))
        .hojaConfirmacion(
            $descartando, titulo: AdminDescartar.titulo, mensaje: AdminDescartar.mensaje,
            textoAccion: AdminDescartar.accion, peligro: true
        ) {
            cerrar()
        }
        .hojaMensaje(Binding<MensajeHoja?>(get: { modelo.mensaje }, set: { (nuevo: MensajeHoja?) in modelo.mensaje = nuevo }))
    }

    private func intentarCerrar() {
        if hayAlgoEscrito && !modelo.creando { descartando = true } else { cerrar() }
    }

    private var formulario: some View {
        AdminHojaMarco(
            titulo: "Agregar a alguien",
            subtitulo: modo == .contrasena ? "Le damos una contraseña provisional" : "Entra con su correo y queda en el equipo"
        ) {
            HStack(spacing: Esp.s) {
                ChipBT(titulo: "Con contraseña", elegido: modo == .contrasena) { modo = .contrasena }
                ChipBT(titulo: "Invitar por correo", elegido: modo == .invitar) { modo = .invitar }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            if modo == .contrasena {
                CampoBT(titulo: "Nombre", texto: $borrador.nombre, contenido: .givenName, mayusculas: .words)
                CampoBT(titulo: "Apellido", texto: $borrador.apellido, contenido: .familyName, mayusculas: .words)
            }
            CampoBT(
                titulo: "Correo", texto: $borrador.correo, marcador: "nombre@correo.com", teclado: .emailAddress,
                contenido: .emailAddress, mayusculas: .never, corregir: false)
            VStack(alignment: .leading, spacing: Esp.s) {
                AdminV2TituloGrupo(texto: "Qué va a hacer")
                GrupoBT(filas: roles.map { (rol: String) -> DatosFila in filaDeRol(rol) })
            }
            BotonBT(titulo: modo == .contrasena ? "Dar de alta" : "Enviar invitación", cargando: modelo.creando) {
                Task {
                    if modo == .contrasena {
                        _ = await modelo.agregar(api: api, organizacionId: organizacionId, borrador: borrador)
                    } else {
                        _ = await modelo.invitar(api: api, organizacionId: organizacionId, borrador: borrador)
                    }
                }
            }
        }
        .adminAlCerrar { intentarCerrar() }
    }

    private func filaDeRol(_ rol: String) -> DatosFila {
        var d = DatosFila(titulo: AdminEquipoCalculo.rolTexto(rol))
        d.chevron = false
        d.marcada = borrador.rol == rol
        d.accion = { borrador.rol = rol }
        return d
    }
}

/// La invitación quedó guardada. Dice con claridad si el correo salió o si está apagado y hay que avisar a mano.
struct AdminInvitacionListaVista: View {
    let invitacion: AdminInvitacionHecha
    let alTerminar: () -> Void

    var body: some View {
        AdminHojaMarco(titulo: "Invitación lista", subtitulo: invitacion.correo) {
            AdminV2Aviso(
                texto: AdminInvitacionCalculo.texto(correo: invitacion.correo, enviado: invitacion.enviado),
                tipo: invitacion.enviado ? .exito : .aviso)
            BotonBT(titulo: "Listo", accion: alTerminar)
        }
    }
}

/// La cuenta quedó creada: la contraseña provisional se ve ahora y no vuelve a verse.
struct AdminAltaListaVista: View {
    @Environment(\.piel) private var piel
    let alta: AdminAltaCreada
    let alTerminar: () -> Void
    @State private var copiada: Bool = false

    private var textoParaCompartir: String {
        "Tu cuenta de Black Ticket está lista.\nCorreo: \(alta.correo)\nContraseña provisional: \(alta.contrasena)\nCámbiala al entrar."
    }

    var body: some View {
        AdminHojaMarco(titulo: "Cuenta creada", subtitulo: alta.nombre.isEmpty ? alta.correo : alta.nombre) {
            AdminV2Aviso(
                texto: "Esta contraseña solo se ve ahora. Pásasela a la persona por un medio privado y pídele que la cambie al entrar.",
                tipo: .aviso)
            VStack(alignment: .leading, spacing: Esp.s) {
                AdminV2TituloGrupo(texto: "Contraseña provisional")
                Text(alta.contrasena)
                    .font(.system(.title3, design: .monospaced).weight(.semibold))
                    .foregroundStyle(piel.bt.text1)
                    .textSelection(.enabled)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(Esp.m)
                    .background(piel.bt.surface2, in: RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous).stroke(piel.bt.hairline, lineWidth: 1))
                    .accessibilityLabel("Contraseña provisional: \(alta.contrasena)")
            }
            BotonBT(titulo: copiada ? "Copiada" : "Copiar la contraseña", estilo: .secundario, icono: copiada ? "ph_check" : "ph_copy") {
                UIPasteboard.general.string = alta.contrasena
                copiada = true
                Haptica.toque()
            }
            ShareLink(item: textoParaCompartir, subject: Text("Tu cuenta de Black Ticket")) {
                AdminV2EtiquetaBoton(texto: "Compartir el acceso", icono: "ph_export")
            }
            .buttonStyle(EstiloPresionado())
            BotonBT(titulo: "Listo", estilo: .texto, accion: alTerminar)
        }
    }
}
