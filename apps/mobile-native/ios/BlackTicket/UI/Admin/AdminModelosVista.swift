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

    var valor: Valor? { estado.valor }

    /// Antes de pedir datos: el girador solo sale si todavía no hay nada que enseñar.
    mutating func empezar() {
        if estado.valor == nil { estado = .cargando }
    }

    mutating func exito(_ nuevo: Valor) {
        estado = .listo(nuevo)
        aviso = nil
        sinPermiso = false
    }

    mutating func fallo(_ error: Error) {
        if AdminErrores.esSinPermiso(error) {
            sinPermiso = true
            aviso = nil
            estado = .fallo(mensaje: mensajeDe(error), sinSenal: false)
            return
        }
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
    var periodo: AdminPeriodo = .hoy
    var resumen = AdminPantallaEstado<AdminResumen>()
    var ritmo = AdminPantallaEstado<[AdminRitmoEvento]>()
    private(set) var actualizadoEn: Date?
    private(set) var periodoMostrado: AdminPeriodo?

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
            let datos = try await api.get(
                AdminConsultas.rutaResumen,
                consulta: AdminConsultas.resumen(periodo: pedido),
                como: AdminResumen.self)
            if pedido != periodo { return }
            resumen.exito(datos)
            periodoMostrado = pedido
            actualizadoEn = Date()
        } catch {
            if esCancelacion(error) { return }
            if pedido != periodo { return }
            resumen.fallo(error)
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

// MARK: Eventos

@MainActor
@Observable
final class AdminEventosModelo {
    var lista = AdminPantallaEstado<[AdminEvento]>()
    var busqueda = ""
    var verProximos = true
    private(set) var ritmoPorEvento: [String: AdminRitmoEvento] = [:]
    /// `false` cuando el ritmo de ventas no se pudo leer: la lista sigue, sin cifras de venta.
    private(set) var ritmoDisponible = true

    var consultaTexto: String { busqueda.trimmingCharacters(in: .whitespacesAndNewlines) }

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
            filtro: filtro)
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
        return "La búsqueda solo revisa las \(Formato.entero(cargadas)) órdenes más recientes."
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

/// Detalle de una orden dentro de su hoja.
@MainActor
@Observable
final class AdminOrdenDetalleModelo {
    var pantalla = AdminPantallaEstado<AdminOrdenDetalle>()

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
}
