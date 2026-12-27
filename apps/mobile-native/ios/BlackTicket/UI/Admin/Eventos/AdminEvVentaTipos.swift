import SwiftUI

// Tipos de comprador de un evento (Niño, INAPAM, estudiante…): un descuento para quien lo elige, que se muestra en la puerta.
// Es la gemela de `HojaTiposDeComprador` y `HojaDeUnTipo` de Android (`HojasDeVenta.kt`): mismos textos y mismas reglas
// (`AdminEvEdicion.faltasDeTipo`).

/// Un tipo abierto para editar; `tipo == nil` es un tipo nuevo.
private struct AdminEvVentaTipoAbierto: Identifiable {
    let id: String
    let tipo: AdminEvTipoDeComprador?
}

// MARK: La lista

/// La hoja con los tipos de comprador del evento. `alGuardar` se llama después de cada cambio guardado.
@MainActor
struct AdminEvTiposHoja: View {
    @Environment(\.piel) private var piel
    let evento: AdminEvEditable
    let servicio: AdminEventosServicio
    let alGuardar: () -> Void

    @State private var pantalla = AdminPantallaEstado<[AdminEvTipoDeComprador]>()
    @State private var abierto: AdminEvVentaTipoAbierto?

    init(evento: AdminEvEditable, servicio: AdminEventosServicio, alGuardar: @escaping () -> Void) {
        self.evento = evento
        self.servicio = servicio
        self.alGuardar = alGuardar
    }

    var body: some View {
        AdminHojaMarco(titulo: "Tipos de comprador", subtitulo: "Niño, INAPAM, estudiante…") {
            AdminCargaView(
                pantalla: pantalla,
                textoCargando: "Buscando los tipos…",
                detalleSinPermiso: AdminEvVentaReglas.sinPermiso,
                reintentar: { Task { await cargar() } }
            ) { (lista: [AdminEvTipoDeComprador]) in
                contenido(lista)
            }
        }
        .task(id: evento.id) { await cargar() }
        .sheet(item: $abierto) { (a: AdminEvVentaTipoAbierto) in
            AdminEvVentaTipoEditor(evento: evento, servicio: servicio, tipo: a.tipo) {
                abierto = nil
                Task { await cargar() }
                alGuardar()
            }
        }
    }

    @ViewBuilder private func contenido(_ lista: [AdminEvTipoDeComprador]) -> some View {
        if lista.isEmpty {
            EstadoVacioView(
                icono: "ph_identification_card", titulo: "Sin tipos",
                detalle: "Todos pagan el precio de la zona. Un tipo da un descuento a quien lo elige y lo muestra en la puerta.",
                color: piel.bt.text2, modulo: "compradores")
        } else {
            GrupoBT(filas: lista.map { (t: AdminEvTipoDeComprador) -> DatosFila in fila(t) })
        }
        BotonBT(titulo: "Agregar tipo", estilo: .secundario, icono: "ph_plus") {
            abierto = AdminEvVentaTipoAbierto(id: "nuevo", tipo: nil)
        }
    }

    private func fila(_ t: AdminEvTipoDeComprador) -> DatosFila {
        var d = DatosFila(titulo: t.nombre)
        d.icono = "ph_identification_card"
        d.subtitulo = AdminEvVentaReglas.subtituloDeTipo(t)
        d.valor = AdminEvVentaReglas.descuentoDeTipo(t)
        d.accion = { abierto = AdminEvVentaTipoAbierto(id: t.id, tipo: t) }
        return d
    }

    private func cargar() async {
        pantalla.empezar()
        do {
            let lista: [AdminEvTipoDeComprador] = try await servicio.tiposDeComprador(evento.id)
            pantalla.exito(lista)
        } catch {
            if esCancelacion(error) { return }
            pantalla.fallo(error)
        }
    }
}

// MARK: Un tipo

/// Crear (`tipo == nil`) o editar un tipo de comprador. `alGuardado` se llama cuando el servidor aceptó el cambio: quien presenta
/// esta hoja la cierra y vuelve a leer la lista.
@MainActor
struct AdminEvVentaTipoEditor: View {
    let evento: AdminEvEditable
    let servicio: AdminEventosServicio
    let tipo: AdminEvTipoDeComprador?
    let alGuardado: () -> Void

    @State private var t: AdminEvTipoParaGuardar
    /// Lo que había al abrir: con algo escrito y sin guardar, arrastrar la hoja hacia abajo ya no la cierra de golpe.
    @State private var original: AdminEvTipoParaGuardar
    @State private var intento = false
    @State private var trabajando = false
    @State private var problema: String?
    @State private var quitando = false

    init(evento: AdminEvEditable, servicio: AdminEventosServicio, tipo: AdminEvTipoDeComprador?, alGuardado: @escaping () -> Void) {
        self.evento = evento
        self.servicio = servicio
        self.tipo = tipo
        self.alGuardado = alGuardado
        let inicial: AdminEvTipoParaGuardar
        if let tipo {
            inicial = AdminEvEdicion.tipoParaEditar(tipo)
        } else {
            inicial = AdminEvTipoParaGuardar(
                nombre: "", descuentoPct: "10", zonas: [], maximoPorCompra: "", soloConGeneral: false, notaDePuerta: "", activo: true)
        }
        _t = State(initialValue: inicial)
        _original = State(initialValue: inicial)
    }

    private var esNuevo: Bool { tipo == nil }

    private var faltas: [String: String] { AdminEvEdicion.faltasDeTipo(t) }

    /// El error de un campo; solo después de intentar guardar.
    private func falta(_ clave: String) -> String? {
        intento ? faltas[clave] : nil
    }

    private var titulo: String {
        guard let tipo else { return "Tipo nuevo" }
        return tipo.nombre.isEmpty ? "Tipo de comprador" : tipo.nombre
    }

    private var subtitulo: String? {
        guard let tipo else { return nil }
        return AdminEvVentaReglas.vendidosTexto(tipo.vendidos)
    }

    private var nombreParaElMensaje: String {
        guard let tipo else { return "" }
        return tipo.nombre
    }

    var body: some View {
        AdminHojaMarco(titulo: titulo, subtitulo: subtitulo) {
            CampoBT(
                titulo: "Nombre", texto: $t.nombre, marcador: "Niño, INAPAM…",
                error: falta("nombre"))
            CampoBT(
                titulo: "Descuento (%)", texto: $t.descuentoPct, marcador: "Ej. 50",
                teclado: .numberPad, error: falta("descuento"),
                formato: { (x: String) -> String in AdminEvVentaReglas.soloDigitos(x, maximo: 3) })
            zonas
            CampoBT(
                titulo: "Máximo por compra (opcional)", texto: $t.maximoPorCompra, marcador: "Ej. 4",
                teclado: .numberPad, error: falta("maximo"),
                formato: { (x: String) -> String in AdminEvVentaReglas.soloDigitos(x, maximo: 2) })
            CampoBT(
                titulo: "Qué piden en la puerta (opcional)", texto: $t.notaDePuerta, marcador: "Credencial vigente",
                error: falta("nota"), ayuda: "Por ejemplo: credencial vigente.",
                formato: { (x: String) -> String in String(x.prefix(120)) })
            AdminEvFilaConInterruptor(
                titulo: "Solo con un boleto general", subtitulo: "Quien lo elige también compra uno sin descuento",
                valor: $t.soloConGeneral)
            AdminEvFilaConInterruptor(
                titulo: "Activo", subtitulo: t.activo ? "Se ofrece al comprar" : "En pausa: no se ofrece", valor: $t.activo)
            if !esNuevo {
                zonaDeQuitar
            }
        }
        .scrollDismissesKeyboard(.interactively)
        .interactiveDismissDisabled(trabajando || t != original)
        .safeAreaInset(edge: .bottom, spacing: 0) {
            AdminEvVentaPie(textoDelBoton: esNuevo ? "Crear tipo" : "Guardar cambios", problema: problema, trabajando: trabajando) {
                guardar()
            }
        }
        .hojaConfirmacion(
            $quitando,
            titulo: "¿Quitar «\(nombreParaElMensaje)»?",
            mensaje: "Deja de ofrecerse al comprar. Los boletos ya vendidos con este tipo no cambian.",
            textoAccion: "Quitar tipo",
            peligro: true
        ) {
            quitar()
        }
    }

    /// Las zonas donde aplica el tipo: ninguna marcada = todas.
    @ViewBuilder private var zonas: some View {
        if !evento.zonas.isEmpty {
            let etiquetas: [String: String] = AdminEvVentaReglas.etiquetasDeZonas(evento.zonas)
            VStack(alignment: .leading, spacing: Esp.s) {
                AdminV2TituloGrupo(texto: "Zonas donde aplica (ninguna marcada = todas)")
                AdminFlujoChips(espacio: Esp.s) {
                    ForEach(evento.zonas) { (z: AdminEvZonaEditable) in
                        ChipBT(titulo: etiquetas[z.id] ?? z.nombre, elegido: t.zonas.contains(z.id)) {
                            t.zonas = AdminEvVentaReglas.alternarZona(t.zonas, z.id)
                        }
                    }
                }
            }
        }
    }

    @ViewBuilder private var zonaDeQuitar: some View {
        BotonBT(titulo: "Quitar este tipo", estilo: .secundario, icono: "ph_trash", peligro: true) {
            quitando = true
        }
        if let tipo, tipo.tieneOrdenes {
            AdminV2Texto(texto: "Ya tiene compras: si el servidor no deja quitarlo, ponlo «En pausa».")
        }
    }

    private func guardar() {
        intento = true
        guard !trabajando, faltas.isEmpty else { return }
        problema = nil
        trabajando = true
        let editado: AdminEvTipoDeComprador? = tipo
        Task {
            do {
                if let editado {
                    try await servicio.cambiarTipo(eventoId: evento.id, tipoId: editado.id, t)
                } else {
                    try await servicio.crearTipo(eventoId: evento.id, t)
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
        guard let tipo, !trabajando else { return }
        problema = nil
        trabajando = true
        Task {
            do {
                try await servicio.borrarTipo(eventoId: evento.id, tipoId: tipo.id)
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
