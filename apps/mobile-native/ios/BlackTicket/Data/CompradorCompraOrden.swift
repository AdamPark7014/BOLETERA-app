import Foundation

// Estado de una orden y liga de la lista de espera. Modelos propios y tolerantes: el contrato real del
// API (`GET orders/{id}/status` y `GET waitlist/claim/{token}`) trae menos campos que los modelos
// generales de `CompraModelos.swift`.

// MARK: Estado de la orden

/// Cómo va una orden según `GET orders/{publicId}/status` (ruta pública, sin sesión).
enum CompraEstadoOrden: Equatable {
    case pagada
    case pendiente
    case fallida
    case desconocida

    /// COMPLETED = pagada; PENDING = esperando el pago; el resto de cierres = no se cobró.
    static func desde(_ texto: String?) -> CompraEstadoOrden {
        switch (texto ?? "").trimmingCharacters(in: .whitespacesAndNewlines).uppercased() {
        case "COMPLETED": return .pagada
        case "PENDING", "PENDING_PAYMENT", "PROCESSING": return .pendiente
        case "FAILED", "CANCELLED", "CANCELED", "EXPIRED": return .fallida
        default: return .desconocida
        }
    }
}

/// Cuerpo de `GET orders/{publicId}/status`: `{publicId, status, completedAt}`.
struct RespuestaEstadoOrden: Decodable, Equatable {
    let publicId: String?
    let status: String?

    enum CodingKeys: String, CodingKey { case publicId, status }

    init(publicId: String?, status: String?) {
        self.publicId = publicId
        self.status = status
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.init(publicId: c.texto(.publicId), status: c.texto(.status))
    }

    var estado: CompraEstadoOrden { CompraEstadoOrden.desde(status) }
}

/// Qué hacer con la orden recién creada.
enum CompraSiguientePaso: Equatable {
    /// Abrir el banco en una hoja.
    case abrirBanco(URL)
    /// Enseñar la referencia o la CLABE para pagar fuera de la app.
    case mostrarReferencia
    /// Sin acción de pago: el cobro ya se hizo, hay que confirmarlo con el servidor.
    case confirmar

    static func desde(_ orden: OrdenCreada) -> CompraSiguientePaso {
        guard let accion = orden.paymentAction else { return .confirmar }
        if let url = enlaceSeguro(accion.redirectUrl) { return .abrirBanco(url) }
        let hayReferencia = !(accion.reference ?? "").isEmpty
            || !(accion.clabe ?? "").isEmpty
            || !(accion.concept ?? "").isEmpty
        return hayReferencia ? .mostrarReferencia : .confirmar
    }
}

// MARK: Liga de la lista de espera

/// Lo que dice `GET waitlist/claim/{token}`: un tiempo para comprar el lugar que se liberó.
/// No trae lugares apartados: se compra por la ficha del evento con el flujo normal.
struct CompraReclamo: Decodable, Equatable {
    let tituloEvento: String
    let slugEvento: String?
    let imagenEvento: String?
    let cantidad: Int
    /// Precio por boleto al que quedó el lugar, si el API lo manda.
    let precio: Double?
    let correoOculto: String?
    let venceEn: String?
    let ofertaId: String?
    let estado: String?
    /// Id del evento: la ficha se abre con él si el API no mandó el slug.
    let eventoId: String?
    /// Cuándo empieza el evento (`event.startsAt`), para decir el día y la hora en el aviso.
    let inicioEvento: String?
    /// Zona horaria IANA del evento (`event.timezone`): `inicioEvento` se lee en ella. `nil`: la de México.
    let zonaHorariaId: String?
    /// Cuánto dura el turno de compra en segundos (`claimWindowSeconds`), para dibujar el reloj contra la ventana real. `nil` si el
    /// API no lo manda (versiones viejas): el reloj usa lo que quedaba al abrir la pantalla.
    let ventanaSegundos: Int?

    enum CodingKeys: String, CodingKey {
        case event, eventTitle, eventId, quantity, facePrice, email, claimExpiresAt, expiresAt, offerId, status, claimWindowSeconds
    }

    private struct EventoMin: Decodable {
        let id: String?
        let title: String?
        let slug: String?
        let image: String?
        let startsAt: String?
        let timezone: String?

        enum CodingKeys: String, CodingKey { case id, title, slug, image, startsAt, timezone }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            id = c.texto(.id)
            title = c.texto(.title)
            slug = c.texto(.slug)
            image = c.texto(.image)
            startsAt = c.texto(.startsAt)
            timezone = c.texto(.timezone)
        }
    }

    init(
        tituloEvento: String, slugEvento: String?, imagenEvento: String?, cantidad: Int,
        precio: Double?, correoOculto: String?, venceEn: String?, ofertaId: String?, estado: String?,
        eventoId: String? = nil, inicioEvento: String? = nil, ventanaSegundos: Int? = nil, zonaHorariaId: String? = nil
    ) {
        self.tituloEvento = tituloEvento
        self.slugEvento = slugEvento
        self.imagenEvento = imagenEvento
        self.cantidad = cantidad
        self.precio = precio
        self.correoOculto = correoOculto
        self.venceEn = venceEn
        self.ofertaId = ofertaId
        self.estado = estado
        self.eventoId = eventoId
        self.inicioEvento = inicioEvento
        self.zonaHorariaId = zonaHorariaId
        self.ventanaSegundos = ventanaSegundos
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        let evento = c.objeto(.event, de: EventoMin.self)
        let titulo = evento?.title ?? c.texto(.eventTitle) ?? "Tu evento"
        let cantidadLeida = c.entero(.quantity) ?? 1
        self.init(
            tituloEvento: titulo,
            slugEvento: evento?.slug,
            imagenEvento: evento?.image,
            cantidad: cantidadLeida > 0 ? cantidadLeida : 1,
            precio: c.numero(.facePrice),
            correoOculto: c.texto(.email),
            venceEn: c.texto(.claimExpiresAt) ?? c.texto(.expiresAt),
            ofertaId: c.texto(.offerId),
            estado: c.texto(.status),
            eventoId: c.texto(.eventId) ?? evento?.id,
            inicioEvento: evento?.startsAt,
            ventanaSegundos: c.entero(.claimWindowSeconds).flatMap { (n: Int) -> Int? in n > 0 ? n : nil },
            zonaHorariaId: evento?.timezone
        )
    }
}

enum CompraReclamoLogica {

    /// La liga sirve salvo que el API diga expresamente que ya se usó o se cerró. El servidor responde 400
    /// cuando no está activa, así que esto solo cubre una respuesta 200 con un estado final.
    static func estaActivo(_ reclamo: CompraReclamo) -> Bool {
        switch (reclamo.estado ?? "").uppercased() {
        case "CONVERTED", "EXPIRED", "CANCELLED", "CANCELED", "REMOVED": return false
        default: return true
        }
    }

    /// Segundos que quedan para comprar; `nil` si el API no mandó vencimiento.
    static func segundosRestantes(_ reclamo: CompraReclamo, ahora: Date = Date()) -> Int? {
        CompraReloj.segundosRestantes(expiraEn: reclamo.venceEn, ahora: ahora)
    }

    /// Texto de un error al abrir la liga: 404 = no existe; 400 = ya no está activa o venció.
    static func textoDeError(_ error: Error) -> String {
        guard let api = error as? ApiError else { return mensajeDe(error) }
        switch api.codigo {
        case 404: return "No encontramos esa liga de la lista de espera."
        case 400: return "Se acabó el tiempo para comprar este lugar, o la liga ya no está activa."
        default: return api.mensaje
        }
    }

    /// El error indica que la liga ya no sirve (no tiene caso reintentar).
    static func esLigaMuerta(_ error: Error) -> Bool {
        guard let api = error as? ApiError else { return false }
        return api.codigo == 404 || api.codigo == 400
    }
}
