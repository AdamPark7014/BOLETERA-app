import Foundation

/// Todas las rutas del comprador que la web ya usa. La regla de negocio vive en el API; aquí solo se
/// consume y se traduce a modelos. Port de Android: `data/BuyerApi.kt` y `SessionStore.ensureGuestSession`.
///
/// Se arma con `sesion.comprador` (usa el `ApiClient` y el Llavero de la sesión).
struct ApiComprador {
    let api: ApiClient
    let almacen: AlmacenSeguro

    private var compra: AlmacenCompra { AlmacenCompra(almacen: almacen) }
    private var cartera: AlmacenCartera { AlmacenCartera(almacen: almacen) }

    // MARK: Cartelera y fichas (públicas, sin sesión)

    /// `GET discovery/events?limit=&q=`.
    func eventos(consulta: String? = nil, limite: Int = 40) async throws -> [EventoCatalogo] {
        var parametros: [String: String?] = ["limit": String(limite)]
        let texto = (consulta ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        if !texto.isEmpty { parametros["q"] = texto }
        let datos = try await api.get("discovery/events", consulta: parametros, auth: false)
        // Un evento con varias fechas sale una vez, con «N fechas», como en la web y en Android.
        let lista = try ListaTolerante<EventoCatalogo>.leer(datos, llaves: ["items", "events", "data"])
        return CarteleraFechas.unoPorEvento(lista)
    }

    /// `GET discovery/events/{slug}`.
    func evento(slug: String) async throws -> EventoCatalogo {
        try await api.get("discovery/events/\(Self.segmento(slug))", auth: false, como: EventoCatalogo.self)
    }

    /// La ficha del evento y, en la misma respuesta, el `seatMap.snapshotData` crudo (hasta 6 MB en un recinto
    /// grande): así el mapa no pide otra descarga. La ficha se lee aquí, fuera del hilo principal; el mapa se lee
    /// aparte (`parseMapaDeFicha`) para no frenarla. `datos` va en nil si el evento no trae mapa.
    func eventoConMapa(slug: String) async throws -> (evento: EventoCatalogo, datos: Data?) {
        let crudo = try await api.get("discovery/events/\(Self.segmento(slug))", auth: false)
        let ficha = try api.decodificar(EventoCatalogo.self, de: crudo)
        return (ficha, fichaTraeMapa(datos: crudo) ? crudo : nil)
    }

    /// Una página de estados de asiento (`GET inventory/{eventId}/seats`, hasta 5,000 por página).
    func paginaDeAsientos(eventId: String, cursor: String? = nil, limite: Int = 5000) async throws -> PaginaAsientos {
        var consulta: [String: String?] = ["limit": String(limite)]
        if let cursor, !cursor.isEmpty { consulta["cursor"] = cursor }
        let datos = try await api.get("inventory/\(Self.segmento(eventId))/seats", consulta: consulta, auth: false)
        return try parsePaginaAsientos(datos)
    }

    /// Los estados de asiento que usa el visor 3D, TAL CUAL llegan del API (`GET 3d/events/{id}/interactive`): el visor los
    /// lee en su página, la app no los vuelve a armar. Si falla, el 3D abre igual sin asientos vendidos marcados.
    func estadoInteractivo3D(eventId: String) async throws -> String {
        let datos = try await api.get("3d/events/\(Self.segmento(eventId))/interactive", auth: false)
        return String(decoding: datos, as: UTF8.self)
    }

    /// `GET discovery/artists/{slug}`.
    func artista(slug: String) async throws -> PerfilArtista {
        try await api.get("discovery/artists/\(Self.segmento(slug))", auth: false, como: PerfilArtista.self)
    }

    /// `GET discovery/venues/{slug}`; `nil` si el servidor no conoce el recinto.
    func recinto(slug: String) async throws -> RecintoPublico? {
        RecintoPublico.leer(try await api.get("discovery/venues/\(Self.segmento(slug))", auth: false))
    }

    /// Codifica un trozo de ruta (un slug con caracteres raros no debe romper la URL).
    static func segmento(_ texto: String) -> String {
        let limpio = texto.trimmingCharacters(in: .whitespacesAndNewlines)
        return limpio.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed.subtracting(CharacterSet(charactersIn: "/"))) ?? limpio
    }

    // MARK: Precio

    /// Total que cobrará el servidor para una zona. Con una combinación que no vale responde 400 con el
    /// motivo en español (llega en `ApiError.mensaje`).
    func cotizar(
        eventId: String, offerId: String, cantidad: Int, seleccion: [String: Int] = [:], promocion: String? = nil,
        metodo: String? = nil, mensualidades: Int? = nil, holdIds: [String] = [], sesion: String? = nil
    ) async throws -> CotizacionCarrito {
        let cuerpo = TiposComprador.cuerpoCotizacion(
            eventId: eventId, offerId: offerId, cantidad: cantidad, seleccion: seleccion, promocion: promocion,
            metodo: metodo, mensualidades: mensualidades, holdIds: holdIds
        )
        // La sesión con la que se apartó (o la cuenta) prueba que `holdIds` son de esta persona. Sin ella se cotiza el precio de hoy.
        let conApartado: Bool = !holdIds.isEmpty
        var cabeceras: [String: String] = [:]
        if conApartado, let sesion { cabeceras["x-session-id"] = sesion }
        let datos = try await api.post(
            "pricing/calculate-cart", json: cuerpo, auth: conApartado && api.tieneSesion, cabeceras: cabeceras
        )
        return try api.decodificar(CotizacionCarrito.self, de: datos)
    }

    /// ¿Aplica este cupón a este evento? (`POST campaigns/validate-code`). El servidor contesta 200 con `valid:false` cuando el
    /// código no existe, venció o no aplica: eso es `.noAplica`, no «aplicado». Sin señal sube el error. Gemela de
    /// `validarCodigo` de Android (`BuyerApi.kt`).
    func validarCodigo(_ codigo: String, eventId: String, correo: String) async throws -> ResultadoCodigo {
        let correoLimpio = correo.trimmingCharacters(in: .whitespacesAndNewlines)
        let cuerpo: [String: Any] = [
            "code": codigo.trimmingCharacters(in: .whitespacesAndNewlines),
            "eventId": eventId,
            "userId": correoLimpio.isEmpty ? "guest" : correoLimpio,
        ]
        do {
            let datos = try await api.post("campaigns/validate-code", json: cuerpo, auth: false)
            return CuponLogica.leerValidacion(codigo: codigo, respuestaOk: true, cuerpo: datos)
        } catch let e as ApiError {
            if (400...499).contains(e.codigo), e.codigo != 401, e.codigo != 429 {
                return CuponLogica.leerValidacion(codigo: codigo, respuestaOk: false, cuerpo: e.cuerpo)
            }
            throw e
        }
    }

    // MARK: Apartar lugares

    /// `sessionId` de invitado vigente para apartar (`POST inventory/session`).
    func asegurarSesionInvitado() async throws -> String {
        if let vigente = compra.sesionInvitadoVigente() { return vigente }
        let datos = try await api.post("inventory/session", auth: false)
        let sesion = try api.decodificar(SesionInvitado.self, de: datos)
        compra.guardarSesionInvitado(id: sesion.sessionId, venceEn: sesion.expiresAt)
        return sesion.sessionId
    }

    /// Aparta lugares. Con `mejorLugar` el servidor elige los mejores contiguos; si no, admisión general.
    func apartar(
        eventId: String,
        offerId: String,
        cantidad: Int,
        codigoAcceso: String?,
        mejorLugar: Bool,
        despeje: String? = nil,
        asientos: [String] = [],
        /// Una llave por intento: si la respuesta se pierde y se reintenta lo mismo, el servidor no aparta dos veces.
        llaveIdempotencia: String? = nil
    ) async throws -> ApartadoResultado {
        let invitado = try await asegurarSesionInvitado()
        var cuerpo: [String: Any] = [
            "eventId": eventId,
            "offerId": offerId,
            "sessionId": invitado,
        ]
        if asientos.isEmpty {
            cuerpo["quantity"] = cantidad
            if mejorLugar { cuerpo["contiguous"] = true }
        } else {
            // Asientos elegidos en el mapa: el servidor aparta exactamente esos y calcula el precio.
            cuerpo["seatIds"] = asientos
        }
        if let codigo = codigoAcceso?.trimmingCharacters(in: .whitespacesAndNewlines), !codigo.isEmpty {
            cuerpo["accessCode"] = codigo
        }
        if let pase = compra.pase(eventId: eventId) { cuerpo["queuePass"] = pase }
        if let despeje, !despeje.isEmpty { cuerpo["clearanceToken"] = despeje }
        let ruta = (mejorLugar && asientos.isEmpty) ? "inventory/holds/best-available" : "inventory/holds"
        let datos = try await api.post(
            ruta, json: cuerpo, auth: api.tieneSesion, idempotencia: llaveIdempotencia ?? UUID().uuidString,
            cabeceras: ["x-session-id": invitado]
        )
        var resultado = try api.decodificar(ApartadoResultado.self, de: datos)
        resultado.sesionInvitado = invitado
        return resultado
    }

    /// Aparta y, si el servidor pide el reto antibots (428), lo resuelve solo y reintenta una vez.
    func apartarConReto(
        eventId: String,
        offerId: String,
        cantidad: Int,
        codigoAcceso: String?,
        mejorLugar: Bool,
        asientos: [String] = [],
        llaveIdempotencia: String? = nil
    ) async throws -> ApartadoResultado {
        do {
            return try await apartar(
                eventId: eventId, offerId: offerId, cantidad: cantidad,
                codigoAcceso: codigoAcceso, mejorLugar: mejorLugar, asientos: asientos,
                llaveIdempotencia: llaveIdempotencia
            )
        } catch let error as ApiError where RetoHumano.esRetoRequerido(error) {
            guard let reto = RetoHumano.retoDelCuerpo(error.cuerpo) else { throw error }
            let invitado = try await asegurarSesionInvitado()
            let despeje = try await RetoHumano.resolver(api: api, sessionId: invitado, reto: reto)
            return try await apartar(
                eventId: eventId, offerId: offerId, cantidad: cantidad,
                codigoAcceso: codigoAcceso, mejorLugar: mejorLugar, despeje: despeje, asientos: asientos
            )
        }
    }

    /// Alarga el MISMO apartado propio y devuelve los segundos que le quedan. 404 = API anterior sin la ruta.
    func renovarApartado(_ holdIds: [String], sesion: String?) async throws -> Int {
        var cabeceras: [String: String] = [:]
        if let sesion { cabeceras["x-session-id"] = sesion }
        let datos = try await api.post(
            "inventory/holds/renew", json: ["holdIds": holdIds], auth: api.tieneSesion, cabeceras: cabeceras
        )
        struct Estado: Decodable { let ttlSeconds: Int }
        return try api.decodificar(Estado.self, de: datos).ttlSeconds
    }

    /// Segundos que le quedan al apartado propio según el servidor, sin alargarlo. 404 = API anterior sin la ruta.
    func segundosDelApartado(_ holdIds: [String], sesion: String?) async throws -> Int {
        var cabeceras: [String: String] = [:]
        if let sesion { cabeceras["x-session-id"] = sesion }
        let datos = try await api.get(
            "inventory/holds/status", consulta: ["ids": holdIds.joined(separator: ",")], auth: api.tieneSesion,
            cabeceras: cabeceras
        )
        struct Estado: Decodable { let ttlSeconds: Int }
        return try api.decodificar(Estado.self, de: datos).ttlSeconds
    }

    /// Devuelve los lugares apartados a la venta (`DELETE inventory/holds/{id}`). Es lo mejor que se puede hacer: si falla, el apartado
    /// vence solo. La sesión con la que se apartaron (`sesion`) va en el cuerpo y en `x-session-id`: es la prueba de que el
    /// apartado es de esta persona. No lanza.
    func soltarApartados(_ holdIds: [String], sesion: String? = nil) async {
        if holdIds.isEmpty { return }
        var invitado: String? = sesion
        if invitado == nil { invitado = try? await asegurarSesionInvitado() }
        for id in holdIds {
            var cuerpo: [String: Any] = [:]
            var cabeceras: [String: String] = [:]
            if let invitado {
                cuerpo["sessionId"] = invitado
                cabeceras["x-session-id"] = invitado
            }
            _ = try? await api.delete(
                "inventory/holds/\(Self.segmento(id))", json: cuerpo, auth: api.tieneSesion, reintentar503: false,
                cabeceras: cabeceras
            )
        }
    }

    /// Texto de un error al apartar: los códigos de preventa tienen su propio aviso.
    static func mensajeAlApartar(_ error: Error) -> String {
        guard let api = error as? ApiError else { return mensajeDe(error) }
        switch api.razon {
        case "CODE_REQUIRED": return "Este evento pide un código de preventa."
        case "CODE_INVALID": return "Ese código de preventa no es válido."
        default: return api.mensaje
        }
    }

    // MARK: Pago

    /// Métodos de pago y meses sin intereses. Si el servidor no contesta, se usa un respaldo razonable.
    func configPago(eventId: String?) async -> ConfigPago {
        var consulta: [String: String?] = [:]
        if let eventId, !eventId.isEmpty { consulta["eventId"] = eventId }
        let msi: RespuestaMsi? = try? await api.get("payments/msi", consulta: consulta, auth: false, como: RespuestaMsi.self)
        let config: RespuestaConfigPago? = try? await api.get("payments/config", consulta: consulta, auth: false, como: RespuestaConfigPago.self)
        return ConfigPago(
            methods: config?.methods ?? ConfigPago.metodosPorOmision,
            demo: config?.demo ?? (config == nil),
            msiMinTotal: msi?.minTotal ?? ConfigPago.minimoMsiPorOmision,
            plans: msi?.plans ?? ConfigPago.planesPorOmision
        )
    }

    /// `POST orders`. La llave de idempotencia evita cobrar dos veces si el toque se repite.
    func crearOrden(
        eventId: String,
        holdIds: [String],
        offerId: String?,
        nombre: String,
        correo: String,
        celular: String?,
        metodo: String,
        mensualidades: Int?,
        tipos: [LineaTipoComprador],
        /// Cupón ya validado con `validarCodigo`; el servidor lo vuelve a revisar al crear la orden.
        promocion: String? = nil,
        llaveIdempotencia: String,
        /// El total que la persona vio: si el real es MAYOR el servidor contesta 409 `ORDER_TOTAL_CHANGED` y no cobra nada.
        totalEsperado: Double? = nil,
        /// La sesión de invitado con la que se apartaron estos lugares (`ApartadoResultado.sesionInvitado`).
        sesionDelApartado: String? = nil
    ) async throws -> OrdenCreada {
        var cuerpo: [String: Any] = [
            "eventId": eventId,
            "buyerName": nombre.trimmingCharacters(in: .whitespacesAndNewlines),
            "buyerEmail": correo.trimmingCharacters(in: .whitespacesAndNewlines),
            "paymentMethod": metodo,
            "holdIds": holdIds,
        ]
        if let offerId, !offerId.isEmpty { cuerpo["offerId"] = offerId }
        // Lo que no se indica es boleto general; el servidor valida zona, máximo y «con un general».
        if !tipos.isEmpty { cuerpo["buyerTypes"] = TiposComprador.json(tipos) }
        if let celular = celular?.trimmingCharacters(in: .whitespacesAndNewlines), !celular.isEmpty {
            cuerpo["buyerPhone"] = celular
        }
        if let codigo = CuponLogica.limpio(promocion) { cuerpo["promotionCode"] = codigo }
        if metodo == "CARD", let n = mensualidades, n > 1 { cuerpo["installments"] = n }
        if let totalEsperado, totalEsperado >= 0 { cuerpo["expectedTotal"] = totalEsperado }
        // Con cuenta primero se toca la cuenta: un token de acceso vencido se renueva ante el 401. `POST orders` no contesta 401
        // (con un token vencido crearía la orden como invitado). Si la sesión ya no se puede renovar, aquí falla y no se crea nada.
        if api.tieneSesion { _ = try await api.get("auth/me") }
        // La prueba de que los lugares son de quien compra (la sesión con la que se apartaron): sin ella el servidor no los cobra, y
        // con ella repetir la llave o chocar con una orden propia en curso devuelve esa orden con sus datos de pago.
        var cabeceras: [String: String] = [:]
        if let sesionDeApartado = sesionDelApartado ?? compra.sesionInvitadoVigente() {
            cabeceras["x-session-id"] = sesionDeApartado
        }
        let datos = try await api.post(
            "orders", json: cuerpo, auth: api.tieneSesion, idempotencia: llaveIdempotencia, cabeceras: cabeceras
        )
        return try api.decodificar(OrdenCreada.self, de: datos)
    }

    /// Llave nueva para una compra: se reutiliza si se reintenta el mismo cobro.
    static func nuevaLlaveDeOrden() -> String { "ord-\(UUID().uuidString)" }

    // MARK: Fila virtual

    func salaEspera(eventId: String) async throws -> SalaEsperaConfig {
        try await api.get("waiting-room/\(Self.segmento(eventId))", auth: false, como: SalaEsperaConfig.self)
    }

    func unirseAFila(eventId: String, sessionId: String) async throws -> EstadoFila {
        let cuerpo: [String: Any] = ["sessionId": sessionId, "memberId": sessionId]
        let datos = try await api.post("waiting-room/\(Self.segmento(eventId))/join", json: cuerpo, auth: false)
        return try estadoFila(datos, eventId: eventId)
    }

    func estadoDeFila(eventId: String, sessionId: String) async throws -> EstadoFila {
        let datos = try await api.get(
            "waiting-room/\(Self.segmento(eventId))/status",
            consulta: ["sessionId": sessionId, "memberId": sessionId],
            auth: false
        )
        return try estadoFila(datos, eventId: eventId)
    }

    private func estadoFila(_ datos: Data, eventId: String) throws -> EstadoFila {
        let fila = try api.decodificar(EstadoFila.self, de: datos)
        if let pase = fila.pass { compra.guardarPase(eventId: eventId, pase: pase) }
        // El API no siempre repite el evento: se completa con el que se pidió.
        return fila.eventId.isEmpty
            ? EstadoFila(
                eventId: eventId, position: fila.position, ahead: fila.ahead, total: fila.total,
                admitted: fila.admitted, estimatedWaitSeconds: fila.estimatedWaitSeconds,
                opensAt: fila.opensAt, pass: fila.pass)
            : fila
    }

    func tienePaseDeFila(eventId: String) -> Bool { compra.pase(eventId: eventId) != nil }

    // MARK: Reventa oficial

    func anunciosReventa(limite: Int = 40, eventId: String? = nil) async throws -> [AnuncioReventa] {
        var consulta: [String: String?] = ["limit": String(limite)]
        if let eventId, !eventId.isEmpty { consulta["eventId"] = eventId }
        let datos = try await api.get("resale/listings", consulta: consulta, auth: false)
        return ReventaParser.anuncios(datos)
    }

    func comprarReventa(id: String) async throws -> ReventaCheckout {
        try await api.post("resale/listings/\(Self.segmento(id))/buy", json: [:], como: ReventaCheckout.self)
    }

    func estadoCompraReventa(publicId: String) async throws -> ReventaCheckout {
        try await api.get("resale/checkouts/\(Self.segmento(publicId))", como: ReventaCheckout.self)
    }

    func misVentasReventa() async throws -> [VentaReventa] {
        VentasReventaParser.ventas(try await api.get("resale/mine"))
    }

    func clabeReventa() async throws -> ClabeVendedor {
        try await api.get("resale/mine/clabe", como: ClabeVendedor.self)
    }

    func guardarClabeReventa(_ clabe: String) async throws -> ClabeVendedor {
        try await api.post(
            "resale/mine/clabe",
            json: ["clabe": clabe.trimmingCharacters(in: .whitespacesAndNewlines)],
            como: ClabeVendedor.self
        )
    }

    /// Pone a la venta un boleto propio. El servidor valida el tope de precio.
    func publicarEnReventa(ticketId: String, precio: Double) async throws {
        _ = try await api.post("resale/listings", json: ["ticketId": ticketId, "askingPrice": precio])
    }

    // MARK: Lista de espera

    func unirseAListaDeEspera(eventId: String, correo: String, offerId: String?, cantidad: Int) async throws {
        var cuerpo: [String: Any] = [
            "eventId": eventId,
            "email": correo.trimmingCharacters(in: .whitespacesAndNewlines),
            "quantity": cantidad,
        ]
        if let offerId, !offerId.isEmpty { cuerpo["offerId"] = offerId }
        _ = try await api.post("waitlist/join", json: cuerpo, auth: false)
    }

    // MARK: Boletos

    /// Pasa un boleto a otra persona (necesita sesión).
    func transferir(ticketId: String, correo: String, mensaje: String?) async throws {
        var cuerpo: [String: Any] = [
            "ticketId": ticketId,
            "toEmail": correo.trimmingCharacters(in: .whitespacesAndNewlines),
        ]
        if let mensaje = mensaje?.trimmingCharacters(in: .whitespacesAndNewlines), !mensaje.isEmpty {
            cuerpo["message"] = mensaje
        }
        _ = try await api.post("tickets/transfer", json: cuerpo)
    }

    /// Reenvía por correo los boletos de una orden.
    func reenviarBoletos(publicId: String) async throws {
        _ = try await api.post("orders/\(Self.segmento(publicId))/resend", json: [:])
    }

    /// PDF de los boletos de la orden (mismo endpoint que la web).
    func pdfDeBoletos(publicId: String, accessToken: String? = nil) async throws -> Data {
        try await api.get("orders/\(Self.segmento(publicId))/tickets.pdf", auth: true, bearer: accessToken)
    }

    // MARK: Cartera con copia sin conexión

    /// Boletos de la cuenta: `GET orders/mine/wallet`. Si no hay señal, sirve la copia guardada.
    func cargarCartera() async throws -> ResultadoCartera {
        let local = cartera.leerMias().flatMap { try? WalletParser.mias($0) } ?? []
        guard api.tieneSesion else {
            return ResultadoCartera(
                carteras: local, sincronizada: false,
                aviso: local.isEmpty ? nil : "Sin sesión · se muestran tus copias guardadas"
            )
        }
        do {
            let datos = try await api.get("orders/mine/wallet")
            let frescas = try WalletParser.mias(datos)
            cartera.guardarMias(datos)
            return ResultadoCartera(
                carteras: frescas, sincronizada: true, aviso: nil, faltaCorreo: WalletParser.faltaCorreo(datos)
            )
        } catch {
            if esCancelacion(error) { throw error }
            // Un 401 ya cerró la sesión: no se sirven copias a quien ya no está dentro.
            if (error as? ApiError)?.esNoAutorizado == true { throw error }
            if !local.isEmpty {
                return ResultadoCartera(
                    carteras: local, sincronizada: false,
                    aviso: EstadosRonda8.avisoDeCopia(error: error),
                    faltaCorreo: cartera.leerMias().map(WalletParser.faltaCorreo) ?? false
                )
            }
            if error is ApiError { throw error }
            throw ApiError(
                codigo: 502,
                mensaje: "No se pudieron obtener tus boletos y no hay copia guardada.",
                mensajeServidor: nil, razon: nil, codigoError: nil, reintentarEnSegundos: nil, cuerpo: nil
            )
        }
    }

    /// Folios de las órdenes con copia guardada en este teléfono (compras sin cuenta o agregadas con su código).
    func foliosGuardados() -> [String] {
        cartera.ordenesGuardadas()
    }

    /// Una orden concreta: `GET orders/{publicId}/wallet`, con copia local.
    func cargarOrden(publicId: String, accessToken: String? = nil) async throws -> ResultadoOrden {
        let local = cartera.leerOrden(publicId).flatMap { try? WalletParser.orden($0) }
        do {
            let datos = try await api.get("orders/\(Self.segmento(publicId))/wallet", bearer: accessToken)
            let fresca = try WalletParser.orden(datos)
            cartera.guardarOrden(publicId, datos: datos)
            return ResultadoOrden(wallet: fresca, sincronizada: true, aviso: nil)
        } catch {
            if esCancelacion(error) { throw error }
            if (error as? ApiError)?.esNoAutorizado == true && accessToken == nil { throw error }
            if let local {
                return ResultadoOrden(wallet: local, sincronizada: false, aviso: EstadosRonda8.avisoDeCopiaDeOrden(error: error))
            }
            if error is ApiError { throw error }
            throw ApiError(
                codigo: 502,
                mensaje: "No se pudo obtener el boleto y no hay copia guardada en este teléfono.",
                mensajeServidor: nil, razon: nil, codigoError: nil, reintentarEnSegundos: nil, cuerpo: nil
            )
        }
    }
}

/// Boletos de la cuenta y de dónde salieron.
struct ResultadoCartera {
    let carteras: [Wallet]
    let sincronizada: Bool
    let aviso: String?
    /// Falta confirmar el correo para ver lo comprado antes con él y lo que le llegó.
    var faltaCorreo = false
}

struct ResultadoOrden {
    let wallet: Wallet
    let sincronizada: Bool
    let aviso: String?
}

/// Lee un arreglo del API saltando los elementos dañados; acepta también `{items: [...]}`.
struct ListaTolerante<Elemento: Decodable>: Decodable {
    let elementos: [Elemento]

    private struct Vacio: Decodable {
        init(from decoder: Decoder) throws {}
    }

    init(from decoder: Decoder) throws {
        var contenedor = try decoder.unkeyedContainer()
        var salida: [Elemento] = []
        while !contenedor.isAtEnd {
            if let e = try? contenedor.decode(Elemento.self) {
                salida.append(e)
            } else {
                _ = try? contenedor.decode(Vacio.self)
            }
        }
        elementos = salida
    }

    /// Arreglo suelto o dentro de alguna de las `llaves`.
    static func leer(_ datos: Data, llaves: [String]) throws -> [Elemento] {
        if let directa = try? JSONDecoder().decode(ListaTolerante<Elemento>.self, from: datos) {
            return directa.elementos
        }
        if let objeto = try? JSONSerialization.jsonObject(with: datos) as? [String: Any] {
            for llave in llaves {
                if let hijo = objeto[llave], JSONSerialization.isValidJSONObject(hijo),
                   let bytes = try? JSONSerialization.data(withJSONObject: hijo),
                   let lista = try? JSONDecoder().decode(ListaTolerante<Elemento>.self, from: bytes) {
                    return lista.elementos
                }
            }
        }
        throw ApiError(
            codigo: 502,
            mensaje: "El servidor respondió algo que la app no entiende. Actualiza la app e inténtalo de nuevo.",
            mensajeServidor: nil, razon: "RESPUESTA_INVALIDA", codigoError: nil,
            reintentarEnSegundos: nil, cuerpo: datos
        )
    }
}
