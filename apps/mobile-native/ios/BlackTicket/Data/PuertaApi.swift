import Foundation

/// Llamadas de la PUERTA al API. Rutas reales en `apps/api/src/modules/access/access.controller.ts`
/// (escanear, en vivo, buscar, admitir a mano) y `taquilla-pos.controller.ts:113` (funciones).
///
/// El API decide si un boleto pasa; aquí solo se traduce su respuesta. Los métodos de escaneo NUNCA
/// lanzan: devuelven un `ResultadoPuerta` (un PASE solo sale de un `success: true` del servidor).
struct PuertaApi {
    let api: ApiClient

    /// Funciones que se pueden escanear: las mismas que vende la taquilla de la organización de la
    /// cuenta (`GET taquilla/events`). El rol SCANNER sí puede leer esa ruta; no existe una lista
    /// propia del escáner bajo `access/`.
    func funciones() async throws -> [PuertaFuncion] {
        let datos = try await api.get(CuerpoPuerta.rutaFunciones)
        let lista = try api.decodificar(ListaFuncionesPuerta.self, de: datos)
        return PuertaFuncion.paraHoy(lista.funciones)
    }

    /// `POST access/scan` con el texto crudo que leyó la cámara. `zonaId` es la puerta elegida (opcional).
    func escanear(
        qr: String, eventId: String, modo: ModoPuerta, usuarioId: String?, zonaId: String? = nil
    ) async -> ResultadoPuerta {
        do {
            let cuerpo = CuerpoPuerta.escaneo(qr: qr, eventId: eventId, modo: modo, zonaId: zonaId)
            let datos = try await api.post(CuerpoPuerta.rutaEscaneo, json: cuerpo)
            return InterpretePuerta.resultado(deRespuesta: datos)
        } catch {
            return InterpretePuerta.resultado(deError: error, ahora: Date(), usuarioId: usuarioId)
        }
    }

    /// `POST access/scan` con un código escrito a mano o leído por un lector externo (`ticketCode`).
    func escanearCodigo(
        codigo: String, eventId: String, modo: ModoPuerta, usuarioId: String?, zonaId: String? = nil,
        confirmarSinComprobar: Bool = false
    ) async -> ResultadoPuerta {
        do {
            let cuerpo = CuerpoPuerta.escaneoPorCodigo(
                codigo: codigo, eventId: eventId, modo: modo, zonaId: zonaId, confirmarSinComprobar: confirmarSinComprobar
            )
            let datos = try await api.post(CuerpoPuerta.rutaEscaneo, json: cuerpo)
            return InterpretePuerta.resultado(deRespuesta: datos)
        } catch {
            return InterpretePuerta.resultado(deError: error, ahora: Date(), usuarioId: usuarioId)
        }
    }

    /// `GET access/events/:id/gates`: las puertas de la función para elegir la propia.
    func puertas(eventId: String) async throws -> PuertasDeFuncion {
        try await api.get(CuerpoPuerta.rutaPuertas(eventId), como: PuertasDeFuncion.self)
    }

    /// `POST access/events/:id/undo-entry`: deshace la última entrada de un boleto (hasta 10 min después).
    func deshacerEntrada(eventId: String, ticketId: String) async throws -> RespuestaDeshacerPuerta {
        let datos = try await api.post(CuerpoPuerta.rutaDeshacer(eventId), json: CuerpoPuerta.deshacerEntrada(ticketId: ticketId))
        return try api.decodificar(RespuestaDeshacerPuerta.self, de: datos)
    }

    /// Una página de la lista de boletos de la función para validar sin señal (hasta 2,000 por página).
    /// Se pide con `keys=1`: el día de la función y a la puerta de la organización dueña, cada entrada trae `k`, la
    /// clave de firma del boleto (un secreto). `keys` de cada página dice si vinieron y hasta cuándo valen.
    func paginaDeLista(eventId: String, cursor: String?) async throws -> PaginaManifiesto {
        var consulta: [String: String?] = ["limit": "2000", "keys": "1"]
        if let c = cursor, !c.isEmpty { consulta["cursor"] = c }
        let datos = try await api.get(CuerpoPuerta.rutaLista(eventId), consulta: consulta)
        // Un JSON roto NO se propaga tal cual: su texto (y con él las claves) no debe acabar en un mensaje de error.
        do {
            return try PuertaSinRed.pagina(deJson: datos)
        } catch {
            throw ApiError(
                codigo: 502,
                mensaje: "La lista de la puerta llegó incompleta. Inténtalo de nuevo.",
                mensajeServidor: nil, razon: "RESPUESTA_INVALIDA", codigoError: nil,
                reintentarEnSegundos: nil, cuerpo: nil
            )
        }
    }

    /// Manda al servidor lo escaneado sin señal. Un lote por llamada (máximo 500).
    func sincronizar(lote: [EscaneoLocal]) async throws -> ResultadoSync {
        let cuerpo = PuertaSinRed.cuerpoDeSincronizacion(lote)
        let datos = try await api.post(CuerpoPuerta.rutaSincronia, json: cuerpo)
        return try PuertaSinRed.resultadoSync(deJson: datos)
    }

    /// `GET access/events/:id/live`.
    func enVivo(eventId: String) async throws -> PuertaEnVivo {
        try await api.get(CuerpoPuerta.rutaEnVivo(eventId), como: PuertaEnVivo.self)
    }

    /// `GET access/events/:id/lookup?q=` (mínimo 2 letras; lo exige el servidor).
    func buscar(eventId: String, consulta: String) async throws -> [PuertaBoletoBuscado] {
        let q = consulta.trimmingCharacters(in: .whitespacesAndNewlines)
        let respuesta = try await api.get(CuerpoPuerta.rutaBusqueda(eventId), consulta: ["q": q], como: PuertaBusqueda.self)
        return respuesta.boletos
    }

    /// `POST access/events/:id/manual-admit`: admite o registra la salida tras confirmar el nombre.
    func admitirManual(
        eventId: String, ticketId: String, nombre: String, modo: ModoPuerta, usuarioId: String?
    ) async -> ResultadoPuerta {
        do {
            let cuerpo = CuerpoPuerta.admisionManual(ticketId: ticketId, nombreConfirmado: nombre, modo: modo)
            let datos = try await api.post(CuerpoPuerta.rutaAdmisionManual(eventId), json: cuerpo)
            return InterpretePuerta.resultado(deRespuesta: datos)
        } catch {
            return InterpretePuerta.resultado(deError: error, ahora: Date(), usuarioId: usuarioId)
        }
    }
}
