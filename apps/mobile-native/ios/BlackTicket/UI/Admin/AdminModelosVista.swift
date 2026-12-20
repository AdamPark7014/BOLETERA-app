import Foundation
import Observation

// Modelos de las pantallas del admin. Siguen el patrón del resto de la app: un estado de carga,
// «conserva los datos viejos si el refresco falla» y un 403 que se explica sin error técnico.

/// Lo que una pantalla necesita para pintarse: el estado de carga, un aviso si el último
/// refresco falló (con datos viejos a la vista) y si el rol no tiene permiso.
struct AdminPantallaEstado<Valor> {
    var estado: EstadoCarga<Valor> = .inicial
    var aviso: String? = nil
    var sinPermiso = false
    /// La última carga terminó en 401. `ApiClient` ya avisó a la sesión (la app vuelve a «Entrar»); mientras esa
    /// pantalla llega se dice «Tu sesión venció» y no un error técnico.
    var sesionVencida = false

    var valor: Valor? { estado.valor }

    /// Antes de pedir datos: el girador solo sale si todavía no hay nada que enseñar.
    mutating func empezar() {
        if estado.valor == nil { estado = .cargando }
    }

    mutating func exito(_ nuevo: Valor) {
        estado = .listo(nuevo)
        aviso = nil
        sinPermiso = false
        sesionVencida = false
    }

    mutating func fallo(_ error: Error) {
        if AdminErrores.esSinPermiso(error) {
            sinPermiso = true
            sesionVencida = false
            aviso = nil
            estado = .fallo(mensaje: mensajeDe(error), sinSenal: false)
            return
        }
        if AdminErrores.esSesionVencida(error) {
            sesionVencida = true
            sinPermiso = false
            aviso = nil
            if estado.valor == nil {
                estado = .fallo(mensaje: AdminErrores.mensaje(error), sinSenal: false)
            }
            return
        }
        sesionVencida = false
        sinPermiso = false
        let mensaje = AdminErrores.mensaje(error)
        if estado.valor != nil {
            // Ya había datos: se quedan en pantalla y se avisa arriba.
            aviso = mensaje
        } else {
            let sinSenal = (error as? ApiError)?.esSinSenal ?? false
            estado = .fallo(mensaje: mensaje, sinSenal: sinSenal)
        }
    }
}

/// Identifica el ciclo de refresco de «Hoy»: se reinicia al cambiar de periodo o al volver a la app.
struct AdminCicloID: Equatable {
    let activa: Bool
    let periodo: AdminPeriodo
}

// MARK: Hoy

@MainActor
@Observable
final class AdminHoyModelo {
    /// Cuánto vale una lectura guardada de «ayer a esta hora» (5 min): no se vuelve a pedir en cada refresco.
    private static let segundosDeCache: TimeInterval = 300

    var periodo: AdminPeriodo = .hoy
    var resumen = AdminPantallaEstado<AdminResumen>()
    var ritmo = AdminPantallaEstado<[AdminRitmoEvento]>()
    private(set) var actualizadoEn: Date?
    private(set) var periodoMostrado: AdminPeriodo?
    /// Hoy contra ayer y contra el mismo día de la semana pasada, los dos A ESTA HORA. Solo con el periodo «Hoy».
    private(set) var ayer: AdminComparativo?
    private(set) var semanaPasada: AdminComparativo?
    /// Las dos cifras del Perfil: lo vendido y las órdenes de HOY (aunque la pantalla enseñe otro periodo).
    private(set) var ventasHoy: Double?
    private(set) var ordenesHoy: Int?
    private var cacheCortes: [Int: AdminCorteGuardado] = [:]

    /// Lo que dice la tarjeta negra debajo de la cifra cuando el periodo es «Hoy».
    var lineasDeComparacion: [AdminLineaComparacion] {
        AdminComparacion.lineas(ayer: ayer, semanaPasada: semanaPasada)
    }

    /// Refresca cada 30 s mientras la pantalla se ve (`.task` lo cancela al salir).
    func mantener(api: ApiClient) async {
        while !Task.isCancelled {
            await cargarTodo(api: api)
            if Task.isCancelled { break }
            try? await Task.sleep(nanoseconds: 30_000_000_000)
        }
    }

    func cargarTodo(api: ApiClient) async {
        let pedido = periodo
        if periodoMostrado != pedido {
            // Las cifras de otro periodo no se dejan a la vista: engañan.
            resumen = AdminPantallaEstado<AdminResumen>()
            ayer = nil
            semanaPasada = nil
        }
        resumen.empezar()
        ritmo.empezar()
        async let primero: Void = cargarResumen(api: api, pedido: pedido)
        async let segundo: Void = cargarRitmo(api: api)
        await primero
        await segundo
    }

    private func cargarResumen(api: ApiClient, pedido: AdminPeriodo) async {
        do {
            let ahora = Date()
            let datos = try await api.get(
                AdminConsultas.rutaResumen,
                consulta: AdminConsultas.resumen(periodo: pedido, ahora: ahora),
                como: AdminResumen.self)
            if pedido != periodo { return }
            if pedido == .hoy {
                ventasHoy = datos.ingresosBrutos.valor
                ordenesHoy = datos.ordenes.enteroValor
                let hora = datos.horaActual(ahora: ahora)
                // Lo de hoy sale ya, sin la comparación del servidor (que es contra el día completo de ayer).
                let guardadoAyer = lecturaGuardada(diasAtras: 1, ahora: ahora)
                resumen.exito(datos.comparandoHoy(con: guardadoAyer, hora: hora))
                periodoMostrado = pedido
                actualizadoEn = Date()
                await cargarComparativos(api: api, ahora: ahora, hoy: datos, hora: hora)
            } else {
                resumen.exito(datos)
                periodoMostrado = pedido
                actualizadoEn = Date()
                ayer = nil
                semanaPasada = nil
            }
        } catch {
            if esCancelacion(error) { return }
            if pedido != periodo { return }
            resumen.fallo(error)
        }
    }

    /// Lee ayer y el mismo día de la semana pasada, de las 00:00 a ESTA hora, y las junta con lo de hoy.
    /// Si una lectura falla no se guarda y la tarjeta se queda sin esa línea.
    private func cargarComparativos(api: ApiClient, ahora: Date, hoy: AdminResumen, hora: Int) async {
        async let deAyer: AdminResumen? = leerCorte(api: api, ahora: ahora, diasAtras: 1)
        async let deSemana: AdminResumen? = leerCorte(api: api, ahora: ahora, diasAtras: 7)
        let lecturaAyer = await deAyer
        let lecturaSemana = await deSemana
        if periodo != .hoy { return }
        if let lecturaAyer {
            ayer = AdminComparacion.armar(nombre: "ayer", otro: lecturaAyer, hoy: hoy, hora: hora)
        } else {
            ayer = nil
        }
        if let lecturaSemana {
            semanaPasada = AdminComparacion.armar(
                nombre: AdminComparacion.nombreSemanaPasada(ahora: ahora), otro: lecturaSemana, hoy: hoy, hora: hora)
        } else {
            semanaPasada = nil
        }
        // Los indicadores de abajo también se comparan contra ayer a esta hora.
        resumen.exito(hoy.comparandoHoy(con: lecturaAyer, hora: hora))
    }

    private func lecturaGuardada(diasAtras: Int, ahora: Date) -> AdminResumen? {
        guard let guardado = cacheCortes[diasAtras] else { return nil }
        let vigente = ahora.timeIntervalSince(guardado.leidoEn) < Self.segundosDeCache
        let mismoDia = guardado.dia == Formato.diaDelCalendarioMx(ahora)
        return (vigente && mismoDia) ? guardado.resumen : nil
    }

    private func leerCorte(api: ApiClient, ahora: Date, diasAtras: Int) async -> AdminResumen? {
        if let guardado = lecturaGuardada(diasAtras: diasAtras, ahora: ahora) { return guardado }
        do {
            let datos = try await api.get(
                AdminConsultas.rutaResumen,
                consulta: AdminConsultas.corte(ahora: ahora, diasAtras: diasAtras),
                como: AdminResumen.self)
            cacheCortes[diasAtras] = AdminCorteGuardado(
                resumen: datos, leidoEn: ahora, dia: Formato.diaDelCalendarioMx(ahora))
            return datos
        } catch {
            return nil
        }
    }

    private func cargarRitmo(api: ApiClient) async {
        do {
            let datos = try await api.get(
                AdminConsultas.rutaRitmo,
                consulta: AdminConsultas.ritmoProximos(),
                como: AdminRitmo.self)
            ritmo.exito(datos.eventos)
        } catch {
            if esCancelacion(error) { return }
            ritmo.fallo(error)
        }
    }
}

/// Una lectura de otro día a la misma hora, guardada 5 min para no repetirla.
struct AdminCorteGuardado {
    let resumen: AdminResumen
    let leidoEn: Date
    /// Día del calendario de México en que se leyó: pasada la medianoche ya no sirve.
    let dia: Int
}

// MARK: Eventos

@MainActor
@Observable
final class AdminEventosModelo {
    var lista = AdminPantallaEstado<[AdminEvento]>()
    var busqueda = ""
    var verProximos = true
    /// El evento abierto en el panel de la derecha (iPad y teléfono acostado ancho). Vive aquí para que, al cambiar
    /// de pestaña y volver, siga el mismo evento a la vista.
    var eventoElegido: String? = nil
    private(set) var ritmoPorEvento: [String: AdminRitmoEvento] = [:]
    /// `false` cuando el ritmo de ventas no se pudo leer: la lista sigue, sin cifras de venta.
    private(set) var ritmoDisponible = true

    var consultaTexto: String { busqueda.trimmingCharacters(in: .whitespacesAndNewlines) }

    /// La ficha del evento elegido; `nil` si no hay ninguno o ya no está en la lista.
    var fichaElegida: AdminEventoFicha? {
        guard let id = eventoElegido else { return nil }
        let lista: [AdminEvento] = self.lista.valor ?? []
        guard let evento = lista.first(where: { (e: AdminEvento) -> Bool in e.id == id }) else { return nil }
        return ficha(de: evento)
    }

    var visibles: [AdminEvento] {
        AdminEventosLogica.visibles(lista.valor ?? [], proximos: verProximos, texto: consultaTexto)
    }

    func ficha(de evento: AdminEvento) -> AdminEventoFicha? {
        AdminEventoFicha.combinar(evento: evento, ritmo: ritmoPorEvento[evento.id])
    }

    func cargar(api: ApiClient) async {
        lista.empezar()
        async let eventos = pedirEventos(api: api)
        async let ritmo = pedirRitmo(api: api)
        let resultadoEventos = await eventos
        let resultadoRitmo = await ritmo

        switch resultadoEventos {
        case .success(let datos):
            lista.exito(datos)
        case .failure(let error):
            if !esCancelacion(error) { lista.fallo(error) }
        }

        switch resultadoRitmo {
        case .success(let filas):
            var mapa: [String: AdminRitmoEvento] = [:]
            for fila in filas where mapa[fila.id] == nil { mapa[fila.id] = fila }
            ritmoPorEvento = mapa
            ritmoDisponible = true
        case .failure(let error):
            if !esCancelacion(error) { ritmoDisponible = false }
        }
    }

    private func pedirEventos(api: ApiClient) async -> Result<[AdminEvento], Error> {
        do {
            let datos = try await api.get(AdminConsultas.rutaEventos, como: AdminListaEventos.self)
            return .success(datos.eventos)
        } catch {
            return .failure(error)
        }
    }

    private func pedirRitmo(api: ApiClient) async -> Result<[AdminRitmoEvento], Error> {
        do {
            let datos = try await api.get(
                AdminConsultas.rutaRitmo,
                consulta: AdminConsultas.ritmoReciente(),
                como: AdminRitmo.self)
            return .success(datos.eventos)
        } catch {
            return .failure(error)
        }
    }
}

// MARK: Órdenes

@MainActor
@Observable
final class AdminOrdenesModelo {
    var busqueda = ""
    var filtro: AdminFiltroEstado = .todas
    var canal: String? = nil
    var evento: AdminEventoFiltro? = nil
    var zona: AdminZonaFiltro? = nil
    var rango: AdminRangoFecha = .cualquiera
    var lista = AdminPantallaEstado<[AdminOrdenFila]>()
    private(set) var siguienteCursor: String?
    private(set) var hayMas = false
    private(set) var cargandoMas = false
    private(set) var cargandoConsulta = false
    private(set) var errorMas: String?
    /// `false` si el servidor ignoró la búsqueda o el filtro de la última carga.
    private(set) var servidorFiltra = true
    /// Avisos del servidor («la búsqueda por nombre se limitó a 90 días»).
    private(set) var avisos: [String] = []
    private(set) var consultaCargada: AdminOrdenesConsulta?
    private var generacion = 0

    var consulta: AdminOrdenesConsulta {
        AdminOrdenesConsulta(
            texto: busqueda.trimmingCharacters(in: .whitespacesAndNewlines),
            filtro: filtro, canal: canal, evento: evento, zona: zona, rango: rango)
    }

    /// Pone todos los filtros de golpe: así cada cifra de «Hoy» o del detalle de un evento lleva a su lista.
    func aplicar(_ nueva: AdminOrdenesConsulta) {
        busqueda = nueva.texto
        filtro = nueva.filtro
        canal = nueva.canal
        evento = nueva.evento
        zona = nueva.zona
        rango = nueva.rango
    }

    /// Quita todo menos lo escrito en el buscador.
    func quitarFiltros() {
        filtro = .todas
        canal = nil
        evento = nil
        zona = nil
        rango = .cualquiera
    }

    var cargadas: Int { lista.valor?.count ?? 0 }

    /// Lo que se enseña: lo cargado, filtrado también aquí. Así lo que escribes se refleja al
    /// instante y, si el servidor no filtra, la búsqueda sigue funcionando sobre lo cargado.
    var visibles: [AdminOrdenFila] {
        AdminOrdenesLogica.filtrar(lista.valor ?? [], consulta: consulta)
    }

    /// Aviso honesto cuando la búsqueda o el filtro solo alcanzan lo ya cargado.
    var avisoFiltroLocal: String? {
        guard !servidorFiltra, let cargada = consultaCargada, cargada == consulta, !cargada.esVacia else {
            return nil
        }
        return "La búsqueda y los filtros solo revisan las \(Formato.entero(cargadas)) órdenes más recientes."
    }

    /// Se llama cada vez que cambia lo escrito o el chip. Espera a que termines de escribir.
    func alCambiarConsulta(api: ApiClient) async {
        let pedida = consulta
        if let cargada = consultaCargada, cargada.texto != pedida.texto {
            try? await Task.sleep(nanoseconds: 450_000_000)
            if Task.isCancelled { return }
        }
        await recargar(api: api, pedida: pedida)
    }

    func recargar(api: ApiClient, pedida: AdminOrdenesConsulta? = nil) async {
        let consultaPedida = pedida ?? consulta
        generacion += 1
        let miGeneracion = generacion
        lista.empezar()
        cargandoConsulta = true
        do {
            let pagina = try await api.get(
                AdminConsultas.rutaOrdenes,
                consulta: AdminConsultas.ordenes(consulta: consultaPedida, cursor: nil),
                como: AdminOrdenesPagina.self)
            if Task.isCancelled || miGeneracion != generacion {
                terminarCarga(miGeneracion)
                return
            }
            lista.exito(pagina.filas)
            siguienteCursor = pagina.siguienteCursor
            hayMas = pagina.hayMas && pagina.siguienteCursor != nil
            servidorFiltra = pagina.atiende(consultaPedida)
            avisos = pagina.avisos
            consultaCargada = consultaPedida
            errorMas = nil
        } catch {
            if esCancelacion(error) || miGeneracion != generacion {
                terminarCarga(miGeneracion)
                return
            }
            lista.fallo(error)
        }
        terminarCarga(miGeneracion)
    }

    /// Solo la carga más reciente apaga el girador: una cancelada no debe apagar la que sigue en curso.
    private func terminarCarga(_ numero: Int) {
        if numero == generacion { cargandoConsulta = false }
    }

    /// Pide la página que sigue. Si el servidor ignora el cursor y regresa lo mismo, no trae nada
    /// nuevo y se deja de pedir.
    func cargarMas(api: ApiClient) async {
        guard hayMas, !cargandoMas, let cursor = siguienteCursor, let base = consultaCargada else { return }
        cargandoMas = true
        errorMas = nil
        do {
            let pagina = try await api.get(
                AdminConsultas.rutaOrdenes,
                consulta: AdminConsultas.ordenes(consulta: base, cursor: cursor),
                como: AdminOrdenesPagina.self)
            if Task.isCancelled || consultaCargada != base {
                cargandoMas = false
                return
            }
            let fusion = AdminOrdenesLogica.fusionar(existentes: lista.valor ?? [], nuevas: pagina.filas)
            lista.exito(fusion.filas)
            if fusion.agregadas == 0 {
                hayMas = false
                siguienteCursor = nil
            } else {
                siguienteCursor = pagina.siguienteCursor
                hayMas = pagina.hayMas && pagina.siguienteCursor != nil
            }
        } catch {
            if !esCancelacion(error) { errorMas = AdminErrores.mensaje(error) }
        }
        cargandoMas = false
    }
}

/// Lo que se puede hacer con una orden desde su detalle.
enum AdminAccionOrden: Equatable {
    case reenviar
    case reembolsar
    case cancelar
}

/// Detalle de una orden dentro de su hoja.
@MainActor
@Observable
final class AdminOrdenDetalleModelo {
    var pantalla = AdminPantallaEstado<AdminOrdenDetalle>()
    /// La acción que está en curso: mientras dura, los botones se bloquean (no hay doble toque).
    private(set) var accionEnCurso: AdminAccionOrden?
    var mensaje: MensajeHoja?
    /// Cada vez que cambia, la lista de órdenes se vuelve a pedir (el estado de la orden pudo cambiar).
    private(set) var cambios = 0

    func cargar(api: ApiClient, id: String) async {
        pantalla.empezar()
        do {
            let datos = try await api.get(AdminConsultas.rutaOrden(id: id), como: AdminOrdenDetalle.self)
            pantalla.exito(datos)
        } catch {
            if esCancelacion(error) { return }
            pantalla.fallo(error)
        }
    }

    /// Manda otra vez los boletos al correo de la orden.
    func reenviar(api: ApiClient, orden: AdminOrdenDetalle) async {
        guard accionEnCurso == nil, let correo = orden.correo else { return }
        accionEnCurso = .reenviar
        defer { accionEnCurso = nil }
        do {
            _ = try await api.post(AdminConsultas.rutaReenviar(id: orden.id))
            Haptica.exito()
            mensaje = MensajeHoja.exito("Boletos reenviados", detalle: "Mandamos otra vez los boletos a \(correo).")
        } catch {
            if esCancelacion(error) { return }
            Haptica.error()
            mensaje = MensajeHoja.error(AdminErrores.mensaje(error), titulo: "No se pudo reenviar")
        }
    }

    /// Registra la solicitud de reembolso completo. El dinero se devuelve después desde el portal de pagos.
    func reembolsar(api: ApiClient, orden: AdminOrdenDetalle) async {
        guard accionEnCurso == nil else { return }
        accionEnCurso = .reembolsar
        defer { accionEnCurso = nil }
        do {
            _ = try await api.post(
                AdminConsultas.rutaReembolso(id: orden.id),
                json: AdminConsultas.cuerpoReembolso(),
                idempotencia: UUID().uuidString)
            Haptica.exito()
            cambios += 1
            mensaje = MensajeHoja.exito("Solicitud de reembolso registrada.")
            await cargar(api: api, id: orden.id)
        } catch {
            if esCancelacion(error) { return }
            Haptica.error()
            mensaje = MensajeHoja.error(AdminErrores.mensaje(error), titulo: "No se pudo pedir el reembolso")
        }
    }

    /// M7 · Cancela una orden que no se cobró (pendiente). Libera sus boletos; no devuelve dinero.
    func cancelar(api: ApiClient, orden: AdminOrdenDetalle, motivo: String) async {
        guard accionEnCurso == nil else { return }
        accionEnCurso = .cancelar
        defer { accionEnCurso = nil }
        do {
            let resultado: AdminCancelacionCalculo.Resultado = try await api.post(
                AdminCancelacionCalculo.ruta(orden.id),
                json: AdminCancelacionCalculo.cuerpo(motivo: motivo),
                como: AdminCancelacionCalculo.Resultado.self)
            Haptica.exito()
            cambios += 1
            mensaje = MensajeHoja.exito(
                "Orden cancelada", detalle: AdminCancelacionCalculo.mensajeDeExito(liberados: resultado.liberados))
            await cargar(api: api, id: orden.id)
        } catch {
            if esCancelacion(error) { return }
            Haptica.error()
            mensaje = MensajeHoja.error(AdminCancelacionCalculo.mensajeDeError(error), titulo: "No se pudo cancelar la orden")
            // Si el API dice que la orden ya no es cancelable, se vuelve a leer: así aparece «Solicitar reembolso».
            if let api400 = error as? ApiError, api400.codigo == 400 {
                cambios += 1
                await cargar(api: api, id: orden.id)
            }
        }
    }
}

/// Resumen de un evento para el admin (`promoter/events/:id/summary`, con el bloque `internal`).
@MainActor
@Observable
final class AdminEventoDetalleModelo {
    var pantalla = AdminPantallaEstado<AdminResumenEvento>()

    func cargar(api: ApiClient, id: String) async {
        pantalla.empezar()
        do {
            let datos = try await api.get(PromotorRutas.resumen(id), como: AdminResumenEvento.self)
            pantalla.exito(datos)
        } catch {
            if esCancelacion(error) { return }
            pantalla.fallo(error)
        }
    }
}
