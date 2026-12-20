import SwiftUI

// M2 · Cupones del evento: ver los que hay, crear uno (queda en borrador), publicar, pausar, reanudar y terminar, ver su avance
// y bajar los códigos de una preventa. Terminar no se deshace: pide confirmación. Quien solo ve (recinto) no tiene botones.

@MainActor
struct AdminCuponesView: View {
    @Environment(\.api) private var api
    @Environment(\.piel) private var piel
    @Environment(SessionStore.self) private var sesion
    let eventoId: String
    let titulo: String
    @State private var modelo: AdminCuponesModelo = AdminCuponesModelo()
    @State private var creando: Bool = false
    @State private var porTerminar: AdminCupon?
    @State private var confirmandoFin: Bool = false

    private var puedeAdministrar: Bool {
        AdminCuponesCalculo.puedeAdministrar(rol: sesion.usuario?.role)
    }

    /// El mensaje lo muestra esta hoja, salvo mientras el formulario de alta está abierto (ese lo muestra a su manera).
    private var mensajeDeEstaHoja: Binding<MensajeHoja?> {
        Binding<MensajeHoja?>(
            get: { creando ? nil : modelo.mensaje },
            set: { (nuevo: MensajeHoja?) in modelo.mensaje = nuevo })
    }

    var body: some View {
        AdminHojaMarco(titulo: "Cupones", subtitulo: titulo) {
            if puedeAdministrar {
                BotonBT(titulo: "Crear un cupón", icono: "ph_plus") { creando = true }
            }
            AdminCargaView(
                pantalla: modelo.pantalla,
                textoCargando: "Buscando cupones…",
                reintentar: { Task { await modelo.cargar(api: api, eventoId: eventoId) } }
            ) { (lista: [AdminCupon]) in
                contenido(lista)
            }
        }
        .task(id: eventoId) { await modelo.cargar(api: api, eventoId: eventoId) }
        .sheet(isPresented: $creando) {
            AdminCuponNuevoHoja(eventoId: eventoId, modelo: modelo)
        }
        .sheet(item: Binding<PromotorArchivoListo?>(
            get: { modelo.archivo }, set: { (nuevo: PromotorArchivoListo?) in modelo.archivo = nuevo })
        ) { (archivo: PromotorArchivoListo) in
            AdminCodigosListosHoja(archivo: archivo)
        }
        .hojaConfirmacion(
            $confirmandoFin,
            titulo: "¿Terminar este cupón?",
            mensaje: "«\(porTerminar?.nombre ?? "El cupón")» deja de funcionar y no se puede reactivar. Lo ya canjeado no cambia.",
            textoAccion: "Terminar el cupón",
            peligro: true
        ) {
            guard let cupon = porTerminar else { return }
            Task { await modelo.cambiar(api: api, eventoId: eventoId, cupon: cupon, accion: .terminar) }
        }
        .hojaMensaje(mensajeDeEstaHoja)
    }

    @ViewBuilder private func contenido(_ lista: [AdminCupon]) -> some View {
        if lista.isEmpty {
            EstadoVacioView(
                icono: "ph_tag", titulo: "Todavía no hay cupones",
                detalle: puedeAdministrar
                    ? "Crea una preventa con códigos o un precio anticipado para este evento."
                    : "Cuando el equipo cree cupones para este evento, aparecen aquí.",
                color: piel.bt.text2)
        } else {
            ForEach(lista) { (cupon: AdminCupon) in
                AdminCuponTarjeta(
                    cupon: cupon, puedeAdministrar: puedeAdministrar, ocupado: modelo.enCurso == cupon.id
                ) { (accion: AdminCuponAccion) in
                    if accion.pideConfirmacion {
                        porTerminar = cupon
                        confirmandoFin = true
                    } else {
                        Task { await modelo.cambiar(api: api, eventoId: eventoId, cupon: cupon, accion: accion) }
                    }
                } alBajarCodigos: {
                    Task { await modelo.prepararCodigos(api: api, cupon: cupon, eventoSlug: nil) }
                }
            }
        }
    }
}

// MARK: Una tarjeta

struct AdminCuponTarjeta: View {
    @Environment(\.piel) private var piel
    let cupon: AdminCupon
    let puedeAdministrar: Bool
    let ocupado: Bool
    let alElegirAccion: (AdminCuponAccion) -> Void
    let alBajarCodigos: () -> Void
    @State private var avanceAbierto: Bool = false

    var body: some View {
        let colores: BtColores = piel.bt
        VStack(alignment: .leading, spacing: Esp.s + 4) {
            HStack(alignment: .top, spacing: Esp.s) {
                Text(cupon.nombre)
                    .btRol(BtLetra.bodyStrong)
                    .foregroundStyle(colores.text1)
                    .fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: .infinity, alignment: .leading)
                AdminV2Estado(texto: cupon.estado.titulo, tono: cupon.estado.tono)
            }
            VStack(alignment: .leading, spacing: 2) {
                Text("\(cupon.tipo.titulo) · \(AdminCuponesCalculo.descuentoTexto(cupon))")
                    .btRol(BtLetra.callout)
                    .foregroundStyle(colores.text2)
                let vigencia: String = AdminCuponesCalculo.vigenciaTexto(cupon)
                if !vigencia.isEmpty {
                    Text(vigencia).btRol(BtLetra.callout).foregroundStyle(colores.text2)
                }
                Text(AdminCuponesCalculo.canjesTexto(cupon))
                    .btRol(BtLetra.callout)
                    .foregroundStyle(colores.text1)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            if avanceAbierto {
                AdminCuponAvance(cuponId: cupon.id)
            } else if cupon.estado != .borrador {
                BotonBT(titulo: "Ver avance", estilo: .texto, icono: "ph_chart_bar") { avanceAbierto = true }
            }
            if puedeAdministrar {
                acciones
            }
        }
        .padding(Esp.m)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(colores.surface2, in: RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous).stroke(colores.hairline, lineWidth: 1))
    }

    @ViewBuilder private var acciones: some View {
        let lista: [AdminCuponAccion] = AdminCuponesCalculo.acciones(cupon.estado)
        VStack(spacing: Esp.s) {
            ForEach(lista, id: \.rawValue) { (accion: AdminCuponAccion) in
                BotonBT(
                    titulo: accion.titulo,
                    estilo: accion == .publicar ? .primario : .secundario,
                    icono: accion.icono,
                    cargando: ocupado,
                    peligro: accion == .terminar
                ) { alElegirAccion(accion) }
            }
            if cupon.tipo == .preventa && cupon.codigos > 0 {
                BotonBT(titulo: "Descargar los códigos", estilo: .texto, icono: "ph_download_simple", cargando: ocupado) {
                    alBajarCodigos()
                }
            }
        }
    }
}

/// El avance de un cupón: canjeados, cupo y cuánto falta. Se pide al abrirlo.
@MainActor
struct AdminCuponAvance: View {
    @Environment(\.api) private var api
    @Environment(\.piel) private var piel
    let cuponId: String
    @State private var modelo: AdminCuponAnaliticaModelo = AdminCuponAnaliticaModelo()

    var body: some View {
        AdminCargaView(
            pantalla: modelo.pantalla,
            textoCargando: "Leyendo el avance…",
            reintentar: { Task { await modelo.cargar(api: api, cuponId: cuponId) } }
        ) { (datos: AdminCuponAnalitica) in
            VStack(alignment: .leading, spacing: Esp.s) {
                GeometryReader { (geo: GeometryProxy) in
                    ZStack(alignment: .leading) {
                        Capsule().fill(piel.bt.surface4)
                        Capsule()
                            .fill(piel.bt.gold)
                            .frame(width: geo.size.width * CGFloat(min(max(datos.porcentajeCanjeado, 0), 100) / 100))
                    }
                }
                .frame(height: 8)
                .accessibilityHidden(true)
                Text("\(Formato.entero(datos.canjeados)) canjeados · quedan \(Formato.entero(datos.quedan)) de \(Formato.entero(datos.cupo))")
                    .btRol(BtLetra.caption)
                    .foregroundStyle(piel.bt.text2)
            }
        }
        .task(id: cuponId) { await modelo.cargar(api: api, cuponId: cuponId) }
    }
}

// MARK: Crear

@MainActor
struct AdminCuponNuevoHoja: View {
    @Environment(\.api) private var api
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    @Environment(SessionStore.self) private var sesion
    let eventoId: String
    let modelo: AdminCuponesModelo
    @State private var borrador: AdminCuponBorrador = AdminCuponBorrador()
    @State private var valorTexto: String = "10"

    private var valorLeido: AdminCampoNumero { AdminMetaCalculo.leer(valorTexto) }

    var body: some View {
        AdminHojaMarco(titulo: "Nuevo cupón", subtitulo: "Queda en borrador hasta que lo publiques") {
            CampoBT(titulo: "Nombre", texto: $borrador.nombre, marcador: "Ej. Preventa amigos", mayusculas: .sentences)
            tipo
            descuento
            vigencia
            cupos
            BotonBT(titulo: "Crear el cupón", cargando: modelo.creando) {
                Task { await crear() }
            }
        }
        .hojaMensaje(Binding<MensajeHoja?>(get: { modelo.mensaje }, set: { (nuevo: MensajeHoja?) in modelo.mensaje = nuevo }))
    }

    private var tipo: some View {
        VStack(alignment: .leading, spacing: Esp.s) {
            AdminV2TituloGrupo(texto: "Tipo")
            HStack(spacing: Esp.s) {
                ForEach(AdminCuponTipo.creables, id: \.clave) { (tipo: AdminCuponTipo) in
                    ChipBT(titulo: tipo.titulo, elegido: borrador.tipo == tipo) { borrador.tipo = tipo }
                }
            }
        }
    }

    private var descuento: some View {
        VStack(alignment: .leading, spacing: Esp.s) {
            AdminV2TituloGrupo(texto: "Descuento")
            HStack(spacing: Esp.s) {
                ChipBT(titulo: "Porcentaje", elegido: borrador.esPorcentaje) { borrador.esPorcentaje = true }
                ChipBT(titulo: "Monto fijo", elegido: !borrador.esPorcentaje) { borrador.esPorcentaje = false }
            }
            CampoBT(
                titulo: borrador.esPorcentaje ? "Porcentaje de descuento" : "Pesos de descuento",
                texto: $valorTexto, marcador: borrador.esPorcentaje ? "Ej. 15" : "Ej. 100", teclado: .decimalPad,
                error: valorLeido == .invalido ? "Escribe un número." : nil)
        }
    }

    private var vigencia: some View {
        VStack(alignment: .leading, spacing: Esp.s) {
            AdminV2TituloGrupo(texto: "Vigencia")
            DatePicker("Empieza", selection: $borrador.empieza, displayedComponents: [.date, .hourAndMinute])
                .font(Tipo.cuerpo)
                .foregroundStyle(piel.bt.text1)
                .frame(minHeight: BtTamano.tactilMinimo)
            DatePicker("Termina", selection: $borrador.termina, in: borrador.empieza..., displayedComponents: [.date, .hourAndMinute])
                .font(Tipo.cuerpo)
                .foregroundStyle(piel.bt.text1)
                .frame(minHeight: BtTamano.tactilMinimo)
        }
        .tint(piel.acento)
    }

    private var cupos: some View {
        VStack(alignment: .leading, spacing: Esp.s) {
            AdminV2TituloGrupo(texto: "Cupos")
            Stepper(value: $borrador.cupo, in: 1...AdminCuponesCalculo.cupoMaximo) {
                Text("\(borrador.cupo) \(borrador.cupo == 1 ? "uso" : "usos") en total")
                    .btRol(BtLetra.body)
                    .foregroundStyle(piel.bt.text1)
            }
            .frame(minHeight: BtTamano.tactilMinimo)
            Stepper(value: $borrador.porPersona, in: 1...10) {
                Text("\(borrador.porPersona) \(borrador.porPersona == 1 ? "uso" : "usos") por persona")
                    .btRol(BtLetra.body)
                    .foregroundStyle(piel.bt.text1)
            }
            .frame(minHeight: BtTamano.tactilMinimo)
        }
    }

    private func crear() async {
        guard let organizacion = sesion.usuario?.organizationId, !organizacion.isEmpty else {
            modelo.mensaje = MensajeHoja.error("No se pudo saber a qué organización pertenece tu cuenta. Vuelve a entrar.", titulo: "No se pudo crear")
            return
        }
        var listo: AdminCuponBorrador = borrador
        if case .valor(let n) = valorLeido {
            listo.valor = n
        } else {
            listo.valor = 0
        }
        let creado: Bool = await modelo.crear(api: api, organizacionId: organizacion, eventoId: eventoId, borrador: listo)
        if creado { cerrar() }
    }
}

// MARK: Códigos listos

/// Los códigos de una preventa ya están en un archivo: se comparten con la hoja de iOS.
struct AdminCodigosListosHoja: View {
    @Environment(\.piel) private var piel
    let archivo: PromotorArchivoListo

    var body: some View {
        AdminHojaMarco(titulo: "Códigos listos", subtitulo: archivo.nombre) {
            AdminV2Texto(texto: "Compártelos solo con quien deba usarlos: cada código es un descuento.")
            ShareLink(item: archivo.url, preview: SharePreview(archivo.nombre)) {
                AdminV2EtiquetaBoton(texto: "Compartir el archivo", icono: "ph_export")
            }
            .buttonStyle(EstiloPresionado())
        }
    }
}
