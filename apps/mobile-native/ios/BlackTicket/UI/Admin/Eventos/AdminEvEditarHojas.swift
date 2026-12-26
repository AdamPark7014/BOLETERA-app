import SwiftUI

// M-EVENTOS (iOS) · las hojas con las que se edita un evento ya creado: Datos, Horarios y Políticas. Gemelo de `HojasDeEdicion.kt`.
// Cada una abre con lo que hay, valida con las mismas reglas del servidor (`AdminEvEdicion`), manda SOLO lo que cambió y, si el
// servidor dice que no, lo dice con sus palabras junto al botón. Un evento con compras no deja mover el día de inicio ni el recinto.
// Al guardar bien llaman a `alGuardar()`; quien las presenta las cierra y vuelve a leer el evento.

// MARK: Datos

@MainActor
struct AdminEvDatosHoja: View {
    let evento: AdminEvEditable
    let servicio: AdminEventosServicio
    let alGuardar: () -> Void

    @Environment(\.dismiss) private var cerrar
    @State private var d: AdminEvDatosParaGuardar
    @State private var intento: Bool = false
    @State private var accion: AdminEvEditarAccion = AdminEvEditarAccion()
    @State private var recintos: [AdminEvRecinto] = []
    @State private var cargandoRecintos: Bool = true
    @State private var errorDeRecintos: String? = nil

    init(evento: AdminEvEditable, servicio: AdminEventosServicio, alGuardar: @escaping () -> Void) {
        self.evento = evento
        self.servicio = servicio
        self.alGuardar = alGuardar
        self._d = State(initialValue: AdminEvEdicion.datosParaEditar(evento))
    }

    private var faltas: [String: String] { AdminEvEdicion.faltasDeDatos(d) }

    private func faltaDe(_ llave: String) -> String? {
        intento ? faltas[llave] : nil
    }

    var body: some View {
        AdminEvEditarHojaMarco(titulo: "Datos del evento", subtitulo: evento.titulo, accion: accion, alGuardar: { guardar() }) {
            if !evento.esBorrador {
                AdminV2Aviso(
                    texto: "Este evento ya está publicado: el título y el recinto que cambies los ve la gente al momento.",
                    tipo: .info)
            }
            CampoBT(titulo: "Título", texto: $d.titulo, error: faltaDe("titulo"))
            AdminEvChipsDeCategoria(elegida: d.categoria) { (clave: String) in
                d.categoria = clave
            }
            CampoBT(
                titulo: "Clasificación (opcional)", texto: $d.clasificacion, mayusculas: .characters,
                ayuda: "Por ejemplo A, B, B15 o C.")
            AdminEvTextoLargo(titulo: "Descripción", texto: $d.descripcion, maximoDeLetras: 4000)
            campoDeRecinto
            CampoBT(
                titulo: "Aforo (lugares)", texto: $d.aforo, teclado: .numberPad, error: faltaDe("aforo"),
                formato: { (t: String) -> String in AdminEvEditarTexto.soloDigitos(t, maximo: 6) })
            AdminEvTextoLargo(
                titulo: "Por qué el aforo es ese (opcional)", texto: $d.explicacionDelAforo, error: faltaDe("explicacion"),
                ayuda: "Si la escribes, mínimo 20 letras. Se le enseña a quien compra.", lineasMinimas: 3,
                maximoDeLetras: 500)
        }
        .task { await cargarRecintos() }
    }

    /// El recinto: se elige de la lista de la organización; con compras solo se ve (mover el evento de recinto es reprogramarlo).
    @ViewBuilder private var campoDeRecinto: some View {
        if evento.tieneCompras {
            AdminEvEditarCampoFijo(
                titulo: "Recinto", valor: evento.recintoNombre.isEmpty ? "Sin recinto" : evento.recintoNombre,
                nota: "Ya hay compras: el recinto no se puede cambiar.")
        } else if cargandoRecintos {
            AdminEvEditarCampoFijo(
                titulo: "Recinto", valor: evento.recintoNombre.isEmpty ? "Cargando recintos…" : evento.recintoNombre,
                nota: "Cargando la lista de recintos…")
        } else if let mensaje = errorDeRecintos {
            VStack(alignment: .leading, spacing: Esp.s) {
                AdminEvEditarCampoFijo(
                    titulo: "Recinto", valor: evento.recintoNombre.isEmpty ? "Sin recinto" : evento.recintoNombre, nota: mensaje)
                BotonBT(titulo: "Reintentar", estilo: .texto, icono: "ph_arrow_clockwise") {
                    Task { await cargarRecintos() }
                }
            }
        } else {
            AdminEvCampoRecinto(titulo: "Recinto", recintos: recintos, seleccion: $d.recintoId, error: faltaDe("recinto"))
        }
    }

    private func cargarRecintos() async {
        if evento.tieneCompras {
            cargandoRecintos = false
            return
        }
        cargandoRecintos = true
        errorDeRecintos = nil
        defer { cargandoRecintos = false }
        do {
            let lista: [AdminEvRecinto] = try await servicio.recintos()
            recintos = lista
        } catch {
            if esCancelacion(error) { return }
            errorDeRecintos = AdminEvErrores.mensaje(error)
        }
    }

    private func guardar() {
        intento = true
        if !faltas.isEmpty {
            accion.error = "Revisa lo que está marcado en rojo."
            return
        }
        accion.limpiar()
        let cuerpo: [String: Any] = AdminEvEdicion.cuerpoDeDatos(actual: evento, d)
        if cuerpo.isEmpty {
            cerrar()
            return
        }
        Task {
            let bien: Bool = await accion.correr { try await servicio.guardar(evento.id, cuerpo) }
            if bien {
                alGuardar()
                cerrar()
            }
        }
    }
}

// MARK: Horarios

@MainActor
struct AdminEvHorariosHoja: View {
    let evento: AdminEvEditable
    let servicio: AdminEventosServicio
    let alGuardar: () -> Void

    @Environment(\.dismiss) private var cerrar
    @Environment(\.piel) private var piel
    @State private var h: AdminEvHorariosParaGuardar
    @State private var intento: Bool = false
    @State private var accion: AdminEvEditarAccion = AdminEvEditarAccion()
    @State private var confirmandoZona: Bool = false

    init(evento: AdminEvEditable, servicio: AdminEventosServicio, alGuardar: @escaping () -> Void) {
        self.evento = evento
        self.servicio = servicio
        self.alGuardar = alGuardar
        self._h = State(initialValue: AdminEvEdicion.horariosParaEditar(evento))
    }

    private var faltas: [String: String] { AdminEvEdicion.faltasDeHorarios(h) }

    private func faltaDe(_ llave: String) -> String? {
        intento ? faltas[llave] : nil
    }

    var body: some View {
        AdminEvEditarHojaMarco(
            titulo: "Horarios", subtitulo: "Hora de \(AdminEvFecha.ciudadDeLaZona(evento.zonaHoraria))", accion: accion,
            alGuardar: { guardar() }
        ) {
            if let aviso = evento.avisoDeZona {
                AdminV2Aviso(texto: aviso, tipo: .aviso)
                if let titulo = AdminEvEdicion.tituloDePasarDeZona(evento) {
                    BotonBT(titulo: titulo, estilo: .secundario, cargando: accion.trabajando) {
                        confirmandoZona = true
                    }
                    Text("Las horas se leen y se guardan en la zona del evento. Cámbiala solo si la zona está mal; cada fecha conserva su hora de reloj.")
                        .font(Tipografia.texto(13))
                        .foregroundStyle(piel.tintaSuave)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            avisoDelEvento
            AdminEvCampoFecha(
                titulo: "Empieza", texto: $h.inicio, zonaId: evento.zonaHoraria, error: faltaDe("inicio"))
            AdminEvCampoFecha(
                titulo: "Abren puertas", texto: $h.puertas, zonaId: evento.zonaHoraria, opcional: true,
                error: faltaDe("puertas"))
            AdminEvCampoFecha(
                titulo: "Termina", texto: $h.fin, zonaId: evento.zonaHoraria, opcional: true, error: faltaDe("fin"))
            AdminEvCampoFecha(
                titulo: "Abre la venta", texto: $h.abreVenta, zonaId: evento.zonaHoraria, opcional: true,
                error: faltaDe("abreVenta"), ayuda: "Vacío = se vende en cuanto se publica.")
            AdminEvCampoFecha(
                titulo: "Cierra la venta", texto: $h.cierraVenta, zonaId: evento.zonaHoraria, opcional: true,
                error: faltaDe("cierraVenta"), ayuda: "Vacío = se vende hasta que empieza.")
        }
        .confirmationDialog(
            AdminEvEdicion.tituloDePasarDeZona(evento) ?? "Pasar a la zona del recinto", isPresented: $confirmandoZona,
            titleVisibility: .visible
        ) {
            Button(AdminEvEdicion.tituloDePasarDeZona(evento) ?? "Pasar de zona") { pasarDeZona() }
            Button("Cancelar", role: .cancel) {}
        } message: {
            Text("Cada fecha conserva su hora de reloj: lo que decía 20:00 sigue diciendo 20:00, pero ahora en la zona del recinto. Si el evento ya tiene compras, el servidor no lo permite.")
        }
    }

    /// Con compras se puede mover la hora pero no el día; ya publicado, lo que cambies lo ve la gente.
    @ViewBuilder private var avisoDelEvento: some View {
        if evento.tieneCompras {
            AdminV2Aviso(
                texto: "Ya hay compras: puedes mover la hora, pero no el día. Para cambiar el día y avisar a los compradores, usa Fechas.",
                tipo: .aviso)
        } else if !evento.esBorrador {
            AdminV2Aviso(texto: "Este evento ya está publicado: los horarios que cambies los ve la gente al momento.", tipo: .info)
        }
    }

    /// «Pasar a la zona del recinto»: un solo PATCH con la zona y todas las fechas movidas. Si el API lo rechaza (hay compras), su mensaje
    /// sale tal cual en el pie de la hoja.
    private func pasarDeZona() {
        guard let cuerpo = AdminEvEdicion.cuerpoDePasarDeZona(actual: evento) else { return }
        accion.limpiar()
        Task {
            let bien: Bool = await accion.correr { try await servicio.guardar(evento.id, cuerpo) }
            if bien {
                alGuardar()
                cerrar()
            }
        }
    }

    private func guardar() {
        intento = true
        if !faltas.isEmpty {
            accion.error = "Revisa lo que está marcado en rojo."
            return
        }
        accion.limpiar()
        let cuerpo: [String: Any] = AdminEvEdicion.cuerpoDeHorarios(actual: evento, h)
        if cuerpo.isEmpty {
            cerrar()
            return
        }
        Task {
            let bien: Bool = await accion.correr { try await servicio.guardar(evento.id, cuerpo) }
            if bien {
                alGuardar()
                cerrar()
            }
        }
    }
}

// MARK: Políticas

@MainActor
struct AdminEvPoliticasHoja: View {
    let evento: AdminEvEditable
    let servicio: AdminEventosServicio
    let alGuardar: () -> Void

    @Environment(\.dismiss) private var cerrar
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    @State private var p: AdminEvPoliticasParaGuardar
    @State private var intento: Bool = false
    @State private var accion: AdminEvEditarAccion = AdminEvEditarAccion()

    init(evento: AdminEvEditable, servicio: AdminEventosServicio, alGuardar: @escaping () -> Void) {
        self.evento = evento
        self.servicio = servicio
        self.alGuardar = alGuardar
        self._p = State(initialValue: AdminEvEdicion.politicasParaEditar(evento))
    }

    private var faltas: [String: String] {
        AdminEvEdicion.faltasDePoliticas(p, condicionesGuardadas: evento.politicas.condicionesDeReembolso)
    }

    private func faltaDe(_ llave: String) -> String? {
        intento ? faltas[llave] : nil
    }

    var body: some View {
        AdminEvEditarHojaMarco(
            titulo: "Políticas", subtitulo: "Reventa, transferencia, reembolso y edades", accion: accion, alGuardar: { guardar() }
        ) {
            AdminEvFilaConInterruptor(
                titulo: "Se puede revender", subtitulo: "Reventa oficial entre compradores", valor: $p.permiteReventa)
            if p.permiteReventa {
                CampoBT(
                    titulo: "Tope de reventa (% del precio)", texto: $p.reventaMaximaPct, teclado: .decimalPad,
                    error: faltaDe("reventa"),
                    ayuda: "120 = se puede revender hasta a 120 % del precio. Vacío = sin tope propio.")
                AdminEvCampoFecha(
                    titulo: "Reventa hasta", texto: $p.limiteDeReventa, zonaId: evento.zonaHoraria, opcional: true,
                    error: faltaDe("limiteDeReventa"))
            }
            AdminEvFilaConInterruptor(
                titulo: "Se puede transferir", subtitulo: "Pasar el boleto a otra persona", valor: $p.permiteTransferir)
            if p.permiteTransferir {
                AdminEvCampoFecha(
                    titulo: "Transferir hasta", texto: $p.limiteDeTransferencia, zonaId: evento.zonaHoraria, opcional: true,
                    error: faltaDe("limiteDeTransferencia"))
            }
            AdminEvFilaConInterruptor(
                titulo: "Es reembolsable", subtitulo: "Quien compró puede pedir su dinero", valor: $p.reembolsable)
            if p.reembolsable {
                AdminEvCampoFecha(
                    titulo: "Reembolso hasta", texto: $p.limiteDeReembolso, zonaId: evento.zonaHoraria, opcional: true,
                    error: faltaDe("limiteDeReembolso"))
            }
            AdminEvTextoLargo(
                titulo: "Condiciones de reembolso", texto: $p.condicionesDeReembolso, error: faltaDe("condicionesDeReembolso"),
                lineasMinimas: 3, maximoDeLetras: AdminEvEdicion.letrasDeCondiciones.upperBound)
            edades
        }
    }

    private var campoEdadMinima: some View {
        CampoBT(
            titulo: "Edad mínima", texto: $p.edadMinima, teclado: .numberPad, error: faltaDe("edadMinima"),
            formato: { (t: String) -> String in AdminEvEditarTexto.soloDigitos(t, maximo: 2) })
    }

    private var campoBoletoDesdeEdad: some View {
        CampoBT(
            titulo: "Paga desde (años)", texto: $p.boletoDesdeEdad, teclado: .numberPad, error: faltaDe("boletoDesdeEdad"),
            formato: { (t: String) -> String in AdminEvEditarTexto.soloDigitos(t, maximo: 2) })
    }

    /// Lado a lado; con letra grande, uno sobre otro (nada se corta).
    @ViewBuilder private var edades: some View {
        if Adaptable.esLetraGrande(tamanoLetra) {
            VStack(alignment: .leading, spacing: Esp.m) {
                campoEdadMinima
                campoBoletoDesdeEdad
            }
        } else {
            HStack(alignment: .top, spacing: Esp.s) {
                campoEdadMinima.frame(maxWidth: .infinity)
                campoBoletoDesdeEdad.frame(maxWidth: .infinity)
            }
        }
    }

    private func guardar() {
        intento = true
        if !faltas.isEmpty {
            accion.error = "Revisa lo que está marcado en rojo."
            return
        }
        accion.limpiar()
        if p == AdminEvEdicion.politicasParaEditar(evento) {
            cerrar()
            return
        }
        let cuerpo: [String: Any] = AdminEvEdicion.cuerpoDePoliticas(actual: evento, p)
        Task {
            let bien: Bool = await accion.correr { try await servicio.guardar(evento.id, cuerpo) }
            if bien {
                alGuardar()
                cerrar()
            }
        }
    }
}
