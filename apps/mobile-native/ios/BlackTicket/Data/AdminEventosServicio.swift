import Foundation

// Las llamadas de M-EVENTOS: crear, editar, publicar, duplicar y cancelar eventos. El API decide qué roles pasan (el Promotor no
// entra por aquí: su cuenta solo usa las rutas de `promoter/*`); un 403 se explica en pantalla.
// Va por `RecintosRed` y no por `ApiClient` por lo mismo que Recintos: las rutas de IA (leer un cartel, redactar, armar el arte)
// tardan más que los 15 s de `ApiClient`, y editar un evento usa `PUT` (que `ApiClient` no tiene). Es el mismo token y el mismo
// aviso de «sesión vencida».

struct AdminEventosServicio {
    let red: RecintosRed

    init(red: RecintosRed) {
        self.red = red
    }

    /// El servicio de la sesión abierta.
    static func de(_ api: ApiClient) -> AdminEventosServicio {
        AdminEventosServicio(red: RecintosRed.de(api))
    }

    private static let permitidos: CharacterSet = {
        var c = CharacterSet.alphanumerics
        c.insert(charactersIn: "-_.~")
        return c
    }()

    /// Un id dentro de una ruta.
    static func enc(_ id: String) -> String {
        id.addingPercentEncoding(withAllowedCharacters: permitidos) ?? id
    }

    private func cuerpo(_ json: [String: Any]) throws -> Data {
        try JSONSerialization.data(withJSONObject: json)
    }

    private func pedir(_ metodo: String, _ ruta: String, _ json: [String: Any]? = nil) async throws -> Data {
        if let json {
            return try await red.pedir(metodo, ruta, cuerpo: try cuerpo(json))
        }
        return try await red.pedir(metodo, ruta)
    }

    // MARK: Recintos

    func recintos() async throws -> [AdminEvRecinto] {
        AdminEvRecinto.lista(try await pedir("GET", "admin/venues"))
    }

    /// Las zonas del plano con sus lugares, sin las butacas (la vista corta).
    func planoParaPrecios(recintoId: String) async throws -> AdminEvPlano {
        AdminEvPlano.desde(try await pedir("GET", "venues/\(Self.enc(recintoId))/layout?view=summary"), recintoId: recintoId)
    }

    // MARK: Crear

    /// La IA lee el texto (y el cartel) y arma el borrador. No guarda nada.
    func borradorConIA(texto: String, cartel: AdminEvImagen?) async throws -> AdminEvBorrador {
        #if DEBUG
        // Capturas del simulador (`-BT_DEMO_IA 1`): un borrador de prueba, sin llamar a la IA real.
        if AdminEvDemoParaCapturas.activo {
            try await Task.sleep(nanoseconds: 3_000_000_000)
            let lista: [AdminEvRecinto] = (try? await recintos()) ?? []
            return AdminEvDemoParaCapturas.borrador(
                recinto: lista.first(where: { (r: AdminEvRecinto) -> Bool in r.tieneMapa }) ?? lista.first)
        }
        #endif
        let datos: Data = try await pedir("POST", "events/ai/draft", AdminEvCuerpos.borradorIA(texto: texto, cartel: cartel))
        guard let borrador = AdminEvBorrador.desde(datos) else { throw ApiError.sinConexion }
        return borrador
    }

    /// Crea el evento en BORRADOR con todas sus zonas (nunca a la venta). Con `cartel`, ese cartel es el arte.
    func crear(_ borrador: AdminEvBorrador, cartel: AdminEvImagen? = nil) async throws -> AdminEvCreado {
        AdminEvCreado.desde(try await pedir("POST", "events/ai/create", AdminEvCuerpos.crear(borrador, cartel: cartel)))
    }

    /// Arma el arte (póster 3:4 y portada). Sin imagen lo dibuja con la tipografía de la marca.
    func armarArte(eventoId: String, cartel: AdminEvImagen? = nil, foto: AdminEvImagen? = nil) async throws -> AdminEvResultadoPoster {
        let datos: Data = try await pedir(
            "POST", "events/ai/\(Self.enc(eventoId))/poster", AdminEvCuerpos.poster(cartel: cartel, foto: foto))
        return AdminEvResultadoPoster.desde(datos)
    }

    // MARK: Editar

    func evento(_ id: String) async throws -> AdminEvEditable {
        AdminEvEditable.desde(try await pedir("GET", "events/manage/\(Self.enc(id))/hub"))
    }

    /// Guarda solo lo que viene en `cuerpo` (una sección).
    func guardar(_ id: String, _ cuerpo: [String: Any]) async throws {
        _ = try await pedir("PATCH", "events/manage/\(Self.enc(id))", cuerpo)
    }

    func guardarZona(eventoId: String, zonaId: String, _ cuerpo: [String: Any]) async throws {
        _ = try await pedir("PUT", "events/manage/\(Self.enc(eventoId))/offers/\(Self.enc(zonaId))", cuerpo)
    }

    // MARK: Fases de venta

    func fases(_ eventoId: String) async throws -> AdminEvFasesDeVenta {
        AdminEvFasesDeVenta.desde(try await pedir("GET", "events/manage/\(Self.enc(eventoId))/sale-phases"))
    }

    func crearFase(eventoId: String, _ cuerpo: [String: Any]) async throws {
        _ = try await pedir("POST", "events/manage/\(Self.enc(eventoId))/sale-phases", cuerpo)
    }

    func cambiarFase(eventoId: String, faseId: String, _ cuerpo: [String: Any]) async throws {
        _ = try await pedir("PUT", "events/manage/\(Self.enc(eventoId))/sale-phases/\(Self.enc(faseId))", cuerpo)
    }

    func quitarFase(eventoId: String, faseId: String) async throws {
        _ = try await pedir("DELETE", "events/manage/\(Self.enc(eventoId))/sale-phases/\(Self.enc(faseId))")
    }

    // MARK: Publicar

    func listaDePublicacion(_ eventoId: String) async throws -> AdminEvListaDePublicacion {
        AdminEvListaDePublicacion.desde(try await pedir("GET", "events/manage/\(Self.enc(eventoId))/publish-validation"))
    }

    /// Iguala el cupo del evento a las butacas del mapa.
    func igualarAforo(_ eventoId: String) async throws {
        _ = try await pedir("POST", "events/manage/\(Self.enc(eventoId))/sync-capacity", [:])
    }

    func guardarCanales(_ eventoId: String, _ canales: AdminEvCanales) async throws {
        _ = try await pedir("PUT", "events/manage/\(Self.enc(eventoId))/channels", canales.cuerpo)
    }

    /// Publica el evento. Si falta algo el servidor responde 400 y su cuerpo trae `blockers`
    /// (ver `AdminEvEdicion.bloqueosDeUnRechazo(error.cuerpo)`).
    func publicar(_ eventoId: String) async throws -> AdminEvPublicado {
        AdminEvPublicado.desde(try await pedir("POST", "events/\(Self.enc(eventoId))/publish"))
    }

    // MARK: Duplicar y cancelar

    /// Copia el evento a un borrador con fecha nueva; devuelve el id de la copia.
    func duplicar(eventoId: String, _ cuerpo: [String: Any]) async throws -> String {
        AdminEvEdicion.idDeRespuesta(try await pedir("POST", "events/manage/\(Self.enc(eventoId))/duplicate", cuerpo))
    }

    // MARK: Varias fechas (ver `FechasDeEvento.swift`)

    private static func rutaDeSerie(_ serieId: String) -> String { "events/schedule/series/\(enc(serieId))" }

    func serie(_ serieId: String) async throws -> SerieDeFechas {
        SerieDeFechas.desde(try await pedir("GET", Self.rutaDeSerie(serieId)))
    }

    /// Convierte un evento suelto en uno con varias fechas; si ya lo era, devuelve la misma serie.
    func serieDesdeEvento(_ eventoId: String) async throws -> String {
        FechasDeEvento.idDeSerie(try await pedir("POST", "events/schedule/series/from-event", ["eventId": eventoId]))
    }

    func agregarFechas(serieId: String, _ cuerpo: [String: Any]) async throws -> SerieDeFechas {
        SerieDeFechas.deAgregadas(try await pedir("POST", "\(Self.rutaDeSerie(serieId))/dates", cuerpo))
    }

    func guardarFecha(serieId: String, eventoId: String, _ cuerpo: [String: Any]) async throws {
        _ = try await pedir("PATCH", "\(Self.rutaDeSerie(serieId))/dates/\(Self.enc(eventoId))", cuerpo)
    }

    func separarFecha(serieId: String, eventoId: String) async throws {
        _ = try await pedir("POST", "\(Self.rutaDeSerie(serieId))/dates/\(Self.enc(eventoId))/detach", [:])
    }

    func quitarFecha(serieId: String, eventoId: String) async throws {
        _ = try await pedir("DELETE", "\(Self.rutaDeSerie(serieId))/dates/\(Self.enc(eventoId))")
    }

    /// Mueve una fecha con compras y avisa por correo a cada comprador; devuelve a cuántos.
    func reprogramar(eventoId: String, _ cuerpo: [String: Any]) async throws -> Int {
        FechasDeEvento.avisados(try await pedir("POST", "payments/events/\(Self.enc(eventoId))/reschedule", cuerpo))
    }

    /// Calcula el impacto de cancelar (`dryRun`): no mueve dinero.
    func proyectarCancelacion(eventoId: String, motivo: String, imputable: Bool, justificacion: String) async throws -> AdminEvProyeccion {
        let json: [String: Any] = AdminEvEdicion.cuerpoDeCancelacion(
            motivo: motivo, imputable: imputable, justificacion: justificacion, dryRun: true)
        return AdminEvProyeccion.desde(try await pedir("POST", "payments/events/\(Self.enc(eventoId))/cancel", json))
    }

    /// Cancela de verdad y reembolsa cada orden pagada. Irreversible: solo después de la confirmación fuerte.
    func cancelar(eventoId: String, motivo: String, imputable: Bool, justificacion: String) async throws -> AdminEvResultadoDeCancelacion {
        let json: [String: Any] = AdminEvEdicion.cuerpoDeCancelacion(
            motivo: motivo, imputable: imputable, justificacion: justificacion, dryRun: false)
        return AdminEvResultadoDeCancelacion.desde(try await pedir("POST", "payments/events/\(Self.enc(eventoId))/cancel", json))
    }

    // MARK: Artistas

    func catalogoDeArtistas() async throws -> [AdminEvArtistaDeCatalogo] {
        AdminEvArtistaDeCatalogo.lista(try await pedir("GET", "artists"))
    }

    func artistasDelEvento(_ eventoId: String) async throws -> [AdminEvArtista] {
        AdminEvArtista.lista(try await pedir("GET", "events/manage/\(Self.enc(eventoId))/artists"))
    }

    func fijarArtistas(eventoId: String, _ lista: [AdminEvArtista]) async throws -> [AdminEvArtista] {
        AdminEvArtista.lista(try await pedir("PUT", "events/manage/\(Self.enc(eventoId))/artists", AdminEvEdicion.cuerpoDeArtistas(lista)))
    }

    // MARK: Tipos de comprador

    func tiposDeComprador(_ eventoId: String) async throws -> [AdminEvTipoDeComprador] {
        AdminEvTipoDeComprador.lista(try await pedir("GET", "events/manage/\(Self.enc(eventoId))/buyer-types"))
    }

    func crearTipo(eventoId: String, _ t: AdminEvTipoParaGuardar) async throws {
        _ = try await pedir("POST", "events/manage/\(Self.enc(eventoId))/buyer-types", AdminEvEdicion.cuerpoDeTipo(t))
    }

    func cambiarTipo(eventoId: String, tipoId: String, _ t: AdminEvTipoParaGuardar) async throws {
        _ = try await pedir(
            "PATCH", "events/manage/\(Self.enc(eventoId))/buyer-types/\(Self.enc(tipoId))", AdminEvEdicion.cuerpoDeTipo(t))
    }

    func borrarTipo(eventoId: String, tipoId: String) async throws {
        _ = try await pedir("DELETE", "events/manage/\(Self.enc(eventoId))/buyer-types/\(Self.enc(tipoId))")
    }
}

// MARK: Mensajes de error con palabras de persona

enum AdminEvErrores {
    /// El mensaje para la persona. Un 403 se dice claro (solo administración puede), un 400 con `blockers` enumera lo que falta.
    static func mensaje(_ error: Error) -> String {
        if let api = error as? ApiError {
            if api.codigo == 403 { return "Tu cuenta no puede hacer esto. Solo administración crea y cambia eventos." }
            if api.codigo == 504 { return "El servidor tardó demasiado. Revisa tu señal e inténtalo de nuevo." }
            if api.codigo == 503 { return "La función de IA no está disponible ahora. Inténtalo en unos minutos o crea el evento paso a paso." }
        }
        return AdminErrores.mensaje(error)
    }
}
