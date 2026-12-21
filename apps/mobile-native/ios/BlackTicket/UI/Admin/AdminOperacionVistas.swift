import SwiftUI

// Operación de un evento desde el teléfono (admin y promotor): venta en vivo (M1), «avísame cuando abra la venta», lista de
// espera (M11), meta de ventas (M6), cupones (M2), exportar (M8) y estado de cuenta (M5). Todo en una hoja alta con tarjetas.
// Cada tarjeta pide lo suyo al abrirse y explica un 403 con palabras; lo que no se puede deshacer pide confirmación.

// MARK: Piezas comunes

/// Una tarjeta de la hoja: título arriba y su contenido en una superficie.
struct AdminV2Tarjeta<Contenido: View>: View {
    @Environment(\.piel) private var piel
    let titulo: String
    @ViewBuilder var contenido: () -> Contenido

    var body: some View {
        VStack(alignment: .leading, spacing: Esp.s) {
            AdminV2TituloGrupo(texto: titulo)
            VStack(alignment: .leading, spacing: Esp.m) {
                contenido()
            }
            .padding(Esp.m)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(piel.bt.surface2, in: RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous).stroke(piel.bt.hairline, lineWidth: 1))
        }
    }
}

/// La etiqueta de un botón de compartir (un `ShareLink` no es un `Button`): contorno, 52 pt de alto y el ícono a la izquierda.
struct AdminV2EtiquetaBoton: View {
    @Environment(\.piel) private var piel
    let texto: String
    let icono: String
    var cargando = false

    var body: some View {
        HStack(spacing: Esp.s) {
            if cargando {
                ProgressView().tint(piel.bt.text1)
            } else {
                IconoBT(icono, tam: 20)
            }
            Text(texto)
                .font(BtFuente.calloutSemibold)
                .lineLimit(2)
                .multilineTextAlignment(.center)
        }
        .foregroundStyle(piel.bt.text1)
        .frame(maxWidth: .infinity, minHeight: BtTamano.boton)
        .padding(.horizontal, Esp.m)
        .background(piel.bt.surface3, in: RoundedRectangle(cornerRadius: BtRadio.sm, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: BtRadio.sm, style: .continuous).stroke(piel.bt.controlLine, lineWidth: 1))
        .contentShape(RoundedRectangle(cornerRadius: BtRadio.sm, style: .continuous))
    }
}

/// Dos cifras lado a lado; con letra de accesibilidad, una debajo de otra.
struct AdminV2Cifras<Contenido: View>: View {
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    @ViewBuilder var contenido: () -> Contenido

    var body: some View {
        if tamanoLetra.isAccessibilitySize {
            VStack(alignment: .leading, spacing: Esp.m) { contenido() }
        } else {
            HStack(alignment: .top, spacing: Esp.m) { contenido() }
        }
    }
}

// MARK: La hoja

/// La hoja «Operación» de un evento. Quien no puede operar (recinto, finanzas) no ve las tarjetas que cambian cosas.
@MainActor
struct AdminOperacionEventoHoja: View {
    @Environment(SessionStore.self) private var sesion
    let eventoId: String
    let titulo: String
    @State private var cuponesAbiertos: Bool = false
    @State private var estadoAbierto: Bool = false

    var body: some View {
        let rol: String? = sesion.usuario?.role
        let puedeOperar: Bool = AdminVentaEnVivoCalculo.puedeOperar(rol: rol)
        AdminHojaMarco(titulo: "Operación", subtitulo: titulo) {
            if puedeOperar {
                AdminVentaEnVivoSeccion(eventoId: eventoId)
                AdminAvisameSeccion(eventoId: eventoId)
            }
            if NegPermisos.puedeVerReportes(rol) {
                AdminAccesoSeccion(eventoId: eventoId)
                AdminApartadosSeccion(eventoId: eventoId, puedeLeerOrdenes: NegPermisos.puedeVerOrdenes(rol))
                AdminReventaSeccion(eventoId: eventoId)
            }
            AdminListaEsperaSeccion(eventoId: eventoId, puedeAvisar: AdminListaEsperaCalculo.puedeAvisar(rol: rol))
            AdminMetaSeccion(eventoId: eventoId, puedeCambiar: AdminMetaCalculo.puedeCambiar(rol: rol))
            if puedeOperar {
                GrupoBT(titulo: "Más", filas: filasExtra(rol: rol))
                AdminExportarSeccion(eventoId: eventoId, titulo: titulo)
            }
        }
        .sheet(isPresented: $cuponesAbiertos) {
            AdminCuponesView(eventoId: eventoId, titulo: titulo)
        }
        .sheet(isPresented: $estadoAbierto) {
            PromotorEstadoCuentaView(eventoId: eventoId, titulo: titulo)
        }
    }

    private func filasExtra(rol: String?) -> [DatosFila] {
        var filas: [DatosFila] = []
        if AdminCuponesCalculo.puedeAdministrar(rol: rol) {
            var cupones = DatosFila(titulo: "Cupones")
            cupones.icono = "ph_tag"
            cupones.subtitulo = "Crea, pausa y revisa los códigos de descuento"
            cupones.subtituloCompleto = true
            cupones.accion = { cuponesAbiertos = true }
            filas.append(cupones)
        }
        var estado = DatosFila(titulo: "Estado de cuenta")
        estado.icono = "ph_bank"
        estado.subtitulo = "Cobrado, descuentos, reserva y neto"
        estado.subtituloCompleto = true
        estado.accion = { estadoAbierto = true }
        filas.append(estado)
        return filas
    }
}

// MARK: M1 · Venta en vivo

@MainActor
struct AdminVentaEnVivoSeccion: View {
    @Environment(\.api) private var api
    @Environment(\.piel) private var piel
    @Environment(\.scenePhase) private var escena
    let eventoId: String
    @State private var modelo: AdminVentaEnVivoModelo = AdminVentaEnVivoModelo()
    @State private var confirmarFila: Bool = false
    @State private var confirmarVenta: Bool = false

    var body: some View {
        AdminV2Tarjeta(titulo: "Venta en vivo") {
            AdminCargaView(
                pantalla: modelo.pantalla,
                textoCargando: "Leyendo la venta…",
                reintentar: { Task { await modelo.cargar(api: api, eventoId: eventoId) } }
            ) { (vivo: AdminVentaEnVivo) in
                contenido(vivo)
            }
        }
        .task(id: eventoId) {
            // Se refresca cada 15 s mientras la hoja se ve.
            while !Task.isCancelled {
                if escena == .active { await modelo.cargar(api: api, eventoId: eventoId) }
                try? await Task.sleep(nanoseconds: 15_000_000_000)
            }
        }
        .hojaMensaje($modelo.mensaje)
    }

    private func tono(_ vivo: AdminVentaEnVivo) -> AdminTono {
        if vivo.ventaCerrada { return .neutro }
        if vivo.sala.activa && vivo.sala.pausada { return .aviso }
        return .exito
    }

    @ViewBuilder private func contenido(_ vivo: AdminVentaEnVivo) -> some View {
        let colores: BtColores = piel.bt
        VStack(alignment: .leading, spacing: Esp.m) {
            AdminV2Estado(texto: AdminVentaEnVivoCalculo.estado(vivo), tono: tono(vivo))
            AdminV2Cifras {
                AdminV2Cifra(
                    etiqueta: "En la fila", valor: Formato.entero(vivo.sala.enFila),
                    apoyo: vivo.sala.activa ? nil : "La fila no está activa")
                AdminV2Cifra(etiqueta: "Apartados", valor: Formato.entero(vivo.apartados), apoyo: "Boletos reservados al pagar")
            }
            AdminV2Cifras {
                AdminV2Cifra(
                    etiqueta: "Vendido, últimos 30 min", valor: AdminHoyCalculo.pesos(vivo.ultimos.ingresos),
                    apoyo: "\(AdminHoyV2Vista.ordenes(vivo.ultimos.ordenes)) · \(AdminHoyV2Vista.boletos(vivo.ultimos.boletos))")
                AdminV2Cifra(
                    etiqueta: "Pagos aprobados", valor: vivo.ultimos.tasaTexto,
                    apoyo: vivo.ultimos.falladas == 0 ? nil : "\(Formato.entero(vivo.ultimos.falladas)) rechazados")
            }
            if vivo.erroresDelServidor > 0 {
                AdminV2Aviso(
                    texto: "El servidor dio \(Formato.entero(vivo.erroresDelServidor)) errores en el último rato. Si la venta va lenta, avisa al equipo técnico.",
                    tipo: .aviso)
            }
            if vivo.sala.activa && !vivo.ventaCerrada {
                BotonBT(
                    titulo: vivo.sala.pausada ? "Reanudar la fila" : "Pausar la fila",
                    estilo: .secundario,
                    icono: vivo.sala.pausada ? "ph_arrow_clockwise" : "ph_hourglass",
                    cargando: modelo.enCurso
                ) { confirmarFila = true }
                .hojaConfirmacion(
                    $confirmarFila,
                    titulo: vivo.sala.pausada ? "¿Reanudar la fila?" : "¿Pausar la fila?",
                    mensaje: vivo.sala.pausada
                        ? "La fila vuelve a dejar pasar gente a comprar."
                        : "La fila deja de dejar pasar gente. Quien ya está pagando termina su compra.",
                    textoAccion: vivo.sala.pausada ? "Reanudar" : "Pausar"
                ) {
                    Task { await modelo.cambiar(api: api, eventoId: eventoId, pausarAdmision: !vivo.sala.pausada) }
                }
            }
            BotonBT(
                titulo: vivo.ventaCerrada ? "Reabrir la venta" : "Cerrar la venta",
                estilo: vivo.ventaCerrada ? .primario : .secundario,
                icono: vivo.ventaCerrada ? "ph_lock_open" : "ph_prohibit",
                cargando: modelo.enCurso,
                peligro: !vivo.ventaCerrada
            ) { confirmarVenta = true }
            .hojaConfirmacion(
                $confirmarVenta,
                titulo: vivo.ventaCerrada ? "¿Reabrir la venta?" : "¿Cerrar la venta?",
                mensaje: vivo.ventaCerrada
                    ? "La gente vuelve a poder comprar boletos de este evento."
                    : "Nadie podrá comprar boletos de este evento hasta que la reabras. Las órdenes ya pagadas no cambian.",
                textoAccion: vivo.ventaCerrada ? "Reabrir" : "Cerrar la venta",
                peligro: !vivo.ventaCerrada
            ) {
                Task { await modelo.cambiar(api: api, eventoId: eventoId, cerrarVenta: !vivo.ventaCerrada) }
            }
            Text(vivo.ventaCerrada
                ? "Con la venta cerrada el evento sigue visible, pero sin botón de compra."
                : "Cerrar la venta es la salida de emergencia: se puede reabrir en cualquier momento.")
                .btRol(BtLetra.caption)
                .foregroundStyle(colores.text3)
        }
    }
}

// MARK: «Avísame cuando abra la venta»

@MainActor
struct AdminAvisameSeccion: View {
    @Environment(\.api) private var api
    let eventoId: String
    @State private var modelo: AdminAvisameModelo = AdminAvisameModelo()
    @State private var confirmando: Bool = false

    var body: some View {
        AdminV2Tarjeta(titulo: "Avísame cuando abra la venta") {
            AdminCargaView(
                pantalla: modelo.pantalla,
                textoCargando: "Contando a quién espera…",
                reintentar: { Task { await modelo.cargar(api: api, eventoId: eventoId) } }
            ) { (datos: AdminAvisameDatos) in
                contenido(datos)
            }
        }
        .task(id: eventoId) { await modelo.cargar(api: api, eventoId: eventoId) }
        .hojaMensaje($modelo.mensaje)
    }

    private func tonoDelResultado(_ r: AdminAvisameResultado) -> AdminV2Aviso.Tipo {
        r.razon == .enviado ? .exito : .info
    }

    @ViewBuilder private func contenido(_ datos: AdminAvisameDatos) -> some View {
        VStack(alignment: .leading, spacing: Esp.m) {
            AdminV2Cifra(
                etiqueta: "Piden aviso", valor: Formato.entero(datos.esperan),
                apoyo: AdminAvisameCalculo.esperanTexto(datos.esperan))
            if !datos.envioActivo {
                AdminV2Aviso(
                    texto: "El envío de correos está apagado. Por ahora solo puedes ver a quién llegaría el aviso; no sale nada hasta que se encienda.",
                    tipo: .aviso)
            }
            if let resultado = modelo.resultado {
                AdminV2Aviso(texto: AdminAvisameCalculo.resumen(resultado), tipo: tonoDelResultado(resultado))
            }
            if datos.esperan > 0 {
                BotonBT(
                    titulo: "Ver a quién llegaría", estilo: .secundario, icono: "ph_envelope_simple", cargando: modelo.ocupado
                ) {
                    Task { await modelo.avisar(api: api, eventoId: eventoId, enviar: false) }
                }
                if AdminAvisameCalculo.puedeEnviar(datos) {
                    BotonBT(
                        titulo: "Avisar a los \(Formato.entero(datos.esperan))", icono: "ph_paper_plane_tilt", cargando: modelo.ocupado
                    ) { confirmando = true }
                    .hojaConfirmacion(
                        $confirmando,
                        titulo: "¿Avisar a \(Formato.entero(datos.esperan))?",
                        mensaje: "Mandamos un correo a las personas que pidieron aviso para decirles que la venta ya abrió. Esto no se puede deshacer.",
                        textoAccion: "Avisar"
                    ) {
                        Task { await modelo.avisar(api: api, eventoId: eventoId, enviar: true) }
                    }
                }
            }
        }
    }
}

// MARK: M11 · Lista de espera

@MainActor
struct AdminListaEsperaSeccion: View {
    @Environment(\.api) private var api
    let eventoId: String
    let puedeAvisar: Bool
    @State private var modelo: AdminListaEsperaModelo = AdminListaEsperaModelo()

    var body: some View {
        AdminV2Tarjeta(titulo: "Lista de espera") {
            AdminCargaView(
                pantalla: modelo.pantalla,
                textoCargando: "Leyendo la lista…",
                reintentar: { Task { await modelo.cargar(api: api, eventoId: eventoId) } }
            ) { (lista: AdminListaEspera) in
                contenido(lista)
            }
        }
        .task(id: eventoId) { await modelo.cargar(api: api, eventoId: eventoId) }
        .hojaMensaje($modelo.mensaje)
    }

    @ViewBuilder private func contenido(_ lista: AdminListaEspera) -> some View {
        VStack(alignment: .leading, spacing: Esp.m) {
            if lista.total == 0 {
                AdminV2Texto(texto: "Nadie se ha anotado. Cuando un evento se agota, la gente puede pedir su lugar aquí.")
            } else {
                AdminV2Cifras {
                    AdminV2Cifra(etiqueta: "Esperando", valor: Formato.entero(lista.pendientes))
                    AdminV2Cifra(etiqueta: "Ya avisados", valor: Formato.entero(lista.avisados))
                }
                AdminV2Cifras {
                    AdminV2Cifra(etiqueta: "Compraron", valor: Formato.entero(lista.convertidos))
                    AdminV2Cifra(etiqueta: "Se les venció", valor: Formato.entero(lista.vencidos))
                }
            }
            if puedeAvisar && lista.pendientes > 0 {
                AdminAvisoListaEsperaControl(pendientes: lista.pendientes, avisando: modelo.avisando) { (cantidad: Int) in
                    Task { await modelo.avisar(api: api, eventoId: eventoId, cantidad: cantidad) }
                }
            }
        }
    }
}

/// Un texto de apoyo con el tono secundario de la hoja.
struct AdminV2Texto: View {
    @Environment(\.piel) private var piel
    let texto: String

    var body: some View {
        Text(texto)
            .btRol(BtLetra.callout)
            .foregroundStyle(piel.bt.text2)
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// «Avisar a N»: se elige cuántos y se confirma, porque el aviso sale por correo y no se recoge.
struct AdminAvisoListaEsperaControl: View {
    @Environment(\.piel) private var piel
    let pendientes: Int
    let avisando: Bool
    let alAvisar: (Int) -> Void
    @State private var cantidad: Int
    @State private var confirmando: Bool = false

    init(pendientes: Int, avisando: Bool, alAvisar: @escaping (Int) -> Void) {
        self.pendientes = pendientes
        self.avisando = avisando
        self.alAvisar = alAvisar
        _cantidad = State(initialValue: max(1, AdminListaEsperaCalculo.cuantosDeEntrada(pendientes: pendientes)))
    }

    private var tope: Int { max(1, AdminListaEsperaCalculo.tope(pendientes: pendientes)) }

    var body: some View {
        VStack(alignment: .leading, spacing: Esp.s + 4) {
            Stepper(value: $cantidad, in: 1...tope) {
                Text(cantidad == 1 ? "Avisar a 1 persona" : "Avisar a \(cantidad) personas")
                    .btRol(BtLetra.bodyStrong)
                    .foregroundStyle(piel.bt.text1)
            }
            .frame(minHeight: BtTamano.tactilMinimo)
            BotonBT(
                titulo: cantidad == 1 ? "Avisar a 1 persona" : "Avisar a \(cantidad)",
                icono: "ph_paper_plane_tilt", cargando: avisando
            ) { confirmando = true }
            .hojaConfirmacion(
                $confirmando,
                titulo: cantidad == 1 ? "¿Avisar a 1 persona?" : "¿Avisar a \(cantidad) personas?",
                mensaje: AdminListaEsperaCalculo.mensajeDeConfirmacion(cantidad: cantidad),
                textoAccion: "Avisar"
            ) {
                alAvisar(cantidad)
            }
            .onChange(of: pendientes) { _, nuevo in
                cantidad = min(max(1, cantidad), max(1, AdminListaEsperaCalculo.tope(pendientes: nuevo)))
            }
        }
    }
}

// MARK: M6 · Meta de ventas

@MainActor
struct AdminMetaSeccion: View {
    @Environment(\.api) private var api
    let eventoId: String
    let puedeCambiar: Bool
    @State private var modelo: AdminMetaModelo = AdminMetaModelo()
    @State private var editando: Bool = false

    var body: some View {
        AdminV2Tarjeta(titulo: "Meta de ventas") {
            AdminCargaView(
                pantalla: modelo.pantalla,
                textoCargando: "Leyendo la meta…",
                reintentar: { Task { await modelo.cargar(api: api, eventoId: eventoId) } }
            ) { (meta: AdminMetaVentas) in
                contenido(meta)
            }
        }
        .task(id: eventoId) { await modelo.cargar(api: api, eventoId: eventoId) }
        .sheet(isPresented: $editando) {
            AdminMetaHoja(eventoId: eventoId, meta: modelo.pantalla.valor ?? AdminMetaVentas.ninguna, modelo: modelo)
        }
    }

    @ViewBuilder private func contenido(_ meta: AdminMetaVentas) -> some View {
        VStack(alignment: .leading, spacing: Esp.m) {
            if meta.definida {
                AdminV2Cifras {
                    AdminV2Cifra(etiqueta: "Meta de boletos", valor: AdminMetaCalculo.texto(boletos: meta))
                    AdminV2Cifra(etiqueta: "Meta de ingresos", valor: AdminMetaCalculo.texto(ingresos: meta))
                }
            } else {
                AdminV2Texto(texto: "Todavía no hay meta. Ponla para saber si el evento va a buen paso.")
            }
            if puedeCambiar {
                BotonBT(
                    titulo: meta.definida ? "Cambiar la meta" : "Poner una meta", estilo: .secundario, icono: "ph_chart_line_up"
                ) { editando = true }
            }
        }
    }
}

/// Dos campos: boletos e ingresos. Vacío quita la meta; solo números positivos.
@MainActor
struct AdminMetaHoja: View {
    @Environment(\.api) private var api
    @Environment(\.dismiss) private var cerrar
    let eventoId: String
    let meta: AdminMetaVentas
    let modelo: AdminMetaModelo
    @State private var boletos: String = ""
    @State private var ingresos: String = ""
    @State private var cargado: Bool = false

    private var campoBoletos: AdminCampoNumero { AdminMetaCalculo.leer(boletos) }
    private var campoIngresos: AdminCampoNumero { AdminMetaCalculo.leer(ingresos) }
    private var hayError: Bool { campoBoletos == .invalido || campoIngresos == .invalido }

    var body: some View {
        AdminHojaMarco(titulo: "Meta de ventas", subtitulo: "Déjalo vacío para quitar la meta") {
            CampoBT(
                titulo: "Boletos por vender", texto: $boletos, marcador: "Ej. 500", teclado: .numberPad,
                error: campoBoletos == .invalido ? "Escribe un número de boletos." : nil)
            CampoBT(
                titulo: "Ingresos por lograr (MXN)", texto: $ingresos, marcador: "Ej. 250000", teclado: .decimalPad,
                error: campoIngresos == .invalido ? "Escribe un monto." : nil)
            BotonBT(titulo: "Guardar la meta", cargando: modelo.guardando) {
                guard !hayError else { return }
                Task { await modelo.guardar(api: api, eventoId: eventoId, boletos: campoBoletos, ingresos: campoIngresos) }
            }
            .disabled(hayError)
        }
        .onAppear {
            guard !cargado else { return }
            cargado = true
            if let b = meta.boletos { boletos = String(b) }
            if let i = meta.ingresos { ingresos = i.rounded() == i ? String(Int(i)) : String(i) }
        }
        .onChange(of: modelo.guardada) { _, _ in
            modelo.mensaje = nil
            cerrar()
        }
        .hojaMensaje(Binding<MensajeHoja?>(get: { modelo.mensaje }, set: { (nuevo: MensajeHoja?) in modelo.mensaje = nuevo }))
    }
}

// MARK: M8 · Exportar

struct AdminExportarSeccion: View {
    let eventoId: String
    let titulo: String?

    var body: some View {
        AdminV2Tarjeta(titulo: "Exportar") {
            ForEach(AdminExportacion.allCases) { (tipo: AdminExportacion) in
                AdminExportarFila(tipo: tipo, eventoId: eventoId, titulo: titulo)
            }
        }
    }
}

/// Un archivo CSV: se prepara con un toque y luego aparece «Compartir» (la hoja de compartir de iOS).
@MainActor
struct AdminExportarFila: View {
    @Environment(\.api) private var api
    @Environment(\.piel) private var piel
    let tipo: AdminExportacion
    let eventoId: String
    let titulo: String?
    @State private var preparando: Bool = false
    @State private var archivo: PromotorArchivoListo?
    @State private var mensaje: MensajeHoja?

    var body: some View {
        VStack(alignment: .leading, spacing: Esp.s) {
            HStack(alignment: .top, spacing: Esp.s + 4) {
                IconoBT(tipo.icono, tam: 22).foregroundStyle(piel.bt.acentoGlifo)
                VStack(alignment: .leading, spacing: 2) {
                    Text(tipo.titulo).btRol(BtLetra.bodyStrong).foregroundStyle(piel.bt.text1)
                    Text(tipo.detalle)
                        .btRol(BtLetra.caption)
                        .foregroundStyle(piel.bt.text2)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            if let archivo {
                ShareLink(item: archivo.url, preview: SharePreview(archivo.nombre)) {
                    AdminV2EtiquetaBoton(texto: "Compartir \(tipo.titulo.lowercased())", icono: "ph_export")
                }
                .buttonStyle(EstiloPresionado())
            } else {
                BotonBT(
                    titulo: "Preparar el archivo", estilo: .secundario, icono: "ph_download_simple", cargando: preparando
                ) {
                    Task { await preparar() }
                }
            }
        }
        .hojaMensaje($mensaje)
    }

    private func preparar() async {
        guard !preparando else { return }
        preparando = true
        defer { preparando = false }
        do {
            let url: URL = try await AdminExportador.preparar(
                api: api, tipo: tipo, eventoId: eventoId, slug: nil, titulo: titulo)
            PromotorArchivos.borrarDespues(url, segundos: 600)
            archivo = PromotorArchivoListo(url: url, nombre: url.lastPathComponent)
            Haptica.exito()
        } catch {
            if esCancelacion(error) { return }
            Haptica.error()
            let texto: String = (error as? PromotorArchivoError)?.mensaje ?? AdminErrores.mensaje(error)
            mensaje = MensajeHoja.error(texto, titulo: "No se pudo preparar el archivo")
        }
    }
}
