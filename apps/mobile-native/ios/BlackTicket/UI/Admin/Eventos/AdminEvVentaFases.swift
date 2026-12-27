import SwiftUI

// Fases de venta de un evento (preventa, socios, venta general, último momento y puerta): la lista, crear, editar y quitar.
// Es la gemela de `HojaFasesDeVenta` y `HojaDeUnaFase` de Android (`HojasDeVenta.kt`): mismos textos, mismas reglas
// (`AdminEvEdicion.faltasDeFase`) y las fechas en la hora del recinto.

/// Una fase abierta para editar; `fase == nil` es una fase nueva.
private struct AdminEvVentaFaseAbierta: Identifiable {
    let id: String
    let fase: AdminEvFase?
}

// MARK: La lista

/// La hoja con las fases del evento. `alGuardar` se llama después de cada cambio guardado (crear, editar o quitar).
@MainActor
struct AdminEvFasesHoja: View {
    @Environment(\.piel) private var piel
    let evento: AdminEvEditable
    let servicio: AdminEventosServicio
    let alGuardar: () -> Void

    @State private var pantalla = AdminPantallaEstado<AdminEvFasesDeVenta>()
    @State private var abierta: AdminEvVentaFaseAbierta?

    init(evento: AdminEvEditable, servicio: AdminEventosServicio, alGuardar: @escaping () -> Void) {
        self.evento = evento
        self.servicio = servicio
        self.alGuardar = alGuardar
    }

    var body: some View {
        AdminHojaMarco(titulo: "Fases de venta", subtitulo: "Preventa, socios, venta general y puerta") {
            AdminCargaView(
                pantalla: pantalla,
                textoCargando: "Buscando las fases…",
                detalleSinPermiso: AdminEvVentaReglas.sinPermiso,
                reintentar: { Task { await cargar() } }
            ) { (datos: AdminEvFasesDeVenta) in
                contenido(datos)
            }
        }
        .task(id: evento.id) { await cargar() }
        .sheet(item: $abierta) { (a: AdminEvVentaFaseAbierta) in
            AdminEvVentaFaseEditor(evento: evento, servicio: servicio, fase: a.fase) {
                abierta = nil
                Task { await cargar() }
                alGuardar()
            }
        }
    }

    @ViewBuilder private func contenido(_ datos: AdminEvFasesDeVenta) -> some View {
        if let ventana = datos.ventana, !ventana.permitida {
            AdminV2Aviso(texto: AdminEvVentaReglas.mensajeDeVentana(ventana), tipo: .aviso)
        }
        if datos.fases.isEmpty {
            EstadoVacioView(
                icono: "ph_timer", titulo: "Sin fases", detalle: "Todo el evento se vende con las mismas reglas.",
                color: piel.bt.text2, modulo: "calendario")
        } else {
            GrupoBT(filas: datos.fases.map { (f: AdminEvFase) -> DatosFila in fila(f) })
        }
        BotonBT(titulo: "Agregar fase", estilo: .secundario, icono: "ph_plus") {
            abierta = AdminEvVentaFaseAbierta(id: "nueva", fase: nil)
        }
    }

    private func fila(_ f: AdminEvFase) -> DatosFila {
        var d = DatosFila(titulo: AdminEvVentaReglas.tituloDeFase(f))
        d.icono = "ph_timer"
        d.subtitulo = AdminEvVentaReglas.subtituloDeFase(f, zonaId: evento.zonaHoraria)
        d.subtituloCompleto = true
        d.valor = AdminEvVentaReglas.descuentoTexto(f.descuento)
        d.accion = { abierta = AdminEvVentaFaseAbierta(id: f.id, fase: f) }
        return d
    }

    private func cargar() async {
        pantalla.empezar()
        do {
            let datos: AdminEvFasesDeVenta = try await servicio.fases(evento.id)
            pantalla.exito(datos)
        } catch {
            if esCancelacion(error) { return }
            pantalla.fallo(error)
        }
    }
}

// MARK: Una fase

/// Crear (`fase == nil`) o editar una fase. Las fechas son las del recinto. `alGuardado` se llama cuando el servidor aceptó el
/// cambio: quien presenta esta hoja la cierra y vuelve a leer la lista.
@MainActor
struct AdminEvVentaFaseEditor: View {
    let evento: AdminEvEditable
    let servicio: AdminEventosServicio
    let fase: AdminEvFase?
    let alGuardado: () -> Void

    @State private var f: AdminEvFaseParaGuardar
    /// Lo que había al abrir: con algo escrito y sin guardar, arrastrar la hoja hacia abajo ya no la cierra de golpe.
    @State private var original: AdminEvFaseParaGuardar
    @State private var intento = false
    @State private var trabajando = false
    @State private var problema: String?
    @State private var quitando = false

    init(evento: AdminEvEditable, servicio: AdminEventosServicio, fase: AdminEvFase?, alGuardado: @escaping () -> Void) {
        self.evento = evento
        self.servicio = servicio
        self.fase = fase
        self.alGuardado = alGuardado
        let inicial: AdminEvFaseParaGuardar
        if let fase {
            inicial = AdminEvEdicion.faseParaEditar(fase, zonaId: evento.zonaHoraria)
        } else {
            inicial = AdminEvVentaReglas.faseNueva(ahora: Date(), zonaId: evento.zonaHoraria, inicioLocal: evento.inicioLocal)
        }
        _f = State(initialValue: inicial)
        _original = State(initialValue: inicial)
    }

    private var esNueva: Bool { fase == nil }

    private var faltas: [String: String] {
        AdminEvEdicion.faltasDeFase(f, inicioDelEvento: evento.inicioLocal)
    }

    /// El error de un campo; solo después de intentar guardar.
    private func falta(_ clave: String) -> String? {
        intento ? faltas[clave] : nil
    }

    private var titulo: String {
        guard let fase else { return "Fase nueva" }
        return fase.nombre.isEmpty ? "Fase" : fase.nombre
    }

    private var subtitulo: String {
        let lugar: String = evento.recintoNombre.isEmpty ? "el recinto" : evento.recintoNombre
        return "Hora de " + lugar
    }

    var body: some View {
        AdminHojaMarco(titulo: titulo, subtitulo: subtitulo) {
            tipoDeFase
            CampoBT(titulo: "Nombre", texto: $f.nombre, marcador: "Preventa Banamex, Socios…", error: falta("nombre"))
            AdminEvCampoFecha(titulo: "Abre", texto: $f.abre, zonaId: evento.zonaHoraria, error: falta("abre"))
            AdminEvCampoFecha(titulo: "Cierra", texto: $f.cierra, zonaId: evento.zonaHoraria, error: falta("cierra"))
            CampoBT(
                titulo: "Código de acceso (opcional)", texto: $f.codigo, marcador: "Ej. BANAMEX",
                mayusculas: .characters, corregir: false,
                ayuda: "Si lo pones, solo quien lo tenga puede comprar en esta fase.",
                formato: { (t: String) -> String in String(t.uppercased().prefix(40)) })
            CampoBT(
                titulo: "Descuento % (opcional)", texto: $f.descuentoPct, marcador: "Ej. 15",
                teclado: .decimalPad, error: falta("descuento"))
            CampoBT(
                titulo: "Máximo de boletos por compra (opcional)", texto: $f.maximoPorOrden, marcador: "Ej. 4",
                teclado: .numberPad, error: falta("maximo"),
                formato: { (t: String) -> String in AdminEvVentaReglas.soloDigitos(t, maximo: 3) })
            if !esNueva {
                BotonBT(titulo: "Quitar esta fase", estilo: .secundario, icono: "ph_trash", peligro: true) {
                    quitando = true
                }
            }
        }
        .scrollDismissesKeyboard(.interactively)
        .interactiveDismissDisabled(trabajando || f != original)
        .safeAreaInset(edge: .bottom, spacing: 0) {
            AdminEvVentaPie(textoDelBoton: esNueva ? "Crear fase" : "Guardar cambios", problema: problema, trabajando: trabajando) {
                guardar()
            }
        }
        .hojaConfirmacion(
            $quitando,
            titulo: "¿Quitar la fase «\(nombreParaElMensaje)»?",
            mensaje: "Las compras que ya se hicieron no cambian. Desde ahora esa fase deja de existir.",
            textoAccion: "Quitar fase",
            peligro: true
        ) {
            quitar()
        }
    }

    private var nombreParaElMensaje: String {
        guard let fase else { return "" }
        return AdminEvVentaReglas.tituloDeFase(fase)
    }

    private var tipoDeFase: some View {
        VStack(alignment: .leading, spacing: Esp.s) {
            AdminV2TituloGrupo(texto: "Tipo")
            AdminFlujoChips(espacio: Esp.s) {
                ForEach(AdminEvVentaReglas.tiposDeFase) { (o: AdminEvVentaOpcion) in
                    ChipBT(titulo: o.nombre, elegido: f.tipo == o.id) {
                        f.tipo = o.id
                    }
                }
            }
        }
    }

    private func guardar() {
        intento = true
        guard !trabajando, faltas.isEmpty else { return }
        problema = nil
        trabajando = true
        let editada: AdminEvFase? = fase
        Task {
            do {
                let cuerpo: [String: Any] = AdminEvEdicion.cuerpoDeFase(f, zonaId: evento.zonaHoraria)
                if let editada {
                    try await servicio.cambiarFase(eventoId: evento.id, faseId: editada.id, cuerpo)
                } else {
                    try await servicio.crearFase(eventoId: evento.id, cuerpo)
                }
                trabajando = false
                alGuardado()
            } catch {
                trabajando = false
                if esCancelacion(error) { return }
                problema = AdminEvErrores.mensaje(error)
            }
        }
    }

    private func quitar() {
        guard let fase, !trabajando else { return }
        problema = nil
        trabajando = true
        Task {
            do {
                try await servicio.quitarFase(eventoId: evento.id, faseId: fase.id)
                trabajando = false
                alGuardado()
            } catch {
                trabajando = false
                if esCancelacion(error) { return }
                problema = AdminEvErrores.mensaje(error)
            }
        }
    }
}
