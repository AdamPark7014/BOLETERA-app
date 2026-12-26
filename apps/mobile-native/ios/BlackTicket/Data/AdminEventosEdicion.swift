import Foundation

// M-EVENTOS (iOS) · editar, publicar, duplicar y cancelar un evento. Es la misma lógica que Android (`AdminEventosEdicion.kt`):
//  - GET   events/manage/:id/hub                   el evento con sus zonas (offers) y su inventario
//  - PATCH events/manage/:id                       solo lo que cambió: datos, horarios o políticas
//  - PUT   events/manage/:id/offers/:offerId       nombre, precio y si está a la venta, por zona
//  - GET/POST/PUT/DELETE events/manage/:id/sale-phases[/:phaseId]   fases de venta
//  - GET   events/manage/:id/publish-validation    la lista de comprobación (bloqueos y avisos)
//  - POST  events/manage/:id/sync-capacity         iguala el cupo al mapa
//  - PUT   events/manage/:id/channels              reparto de la venta entre web, taquilla y API (suma 100)
//  - POST  events/:id/publish                      publica (mapa, zonas y boletos); responde 400 con `blockers` si falta algo
//  - POST  events/manage/:id/duplicate             {startDate, title?} → un borrador nuevo con fecha nueva
//  - POST  payments/events/:id/cancel              {reason, attributable, justification?, dryRun} → proyecta o cancela y reembolsa
//  - GET   artists · GET/PUT events/manage/:id/artists · GET/POST/PATCH/DELETE events/manage/:id/buyer-types[/:typeId]
// Las horas del evento viajan en UTC; en pantalla se piensan en la hora del recinto (ver `AdminEvFecha`).

// MARK: Números

enum AdminEvNumero {
    /// 120.0 → «120»; 12.5 → «12.5».
    static func sinCerosDeMas(_ n: Double) -> String {
        if n == n.rounded() { return String(Int64(n)) }
        var texto: String = String(format: "%.2f", n)
        while texto.hasSuffix("0") { texto.removeLast() }
        if texto.hasSuffix(".") { texto.removeLast() }
        return texto
    }

    /// Lee un número que la persona escribió con coma o con punto; `nil` si no es un número.
    static func leer(_ texto: String) -> Double? {
        let limpio: String = texto.trimmingCharacters(in: .whitespacesAndNewlines).replacingOccurrences(of: ",", with: ".")
        guard let d = Double(limpio), d.isFinite else { return nil }
        return d
    }

    static func entero(_ texto: String) -> Int? {
        Int(texto.trimmingCharacters(in: .whitespacesAndNewlines))
    }
}

// MARK: El evento para editarlo

struct AdminEvZonaEditable: Equatable, Identifiable {
    let id: String
    let nombre: String
    /// La clave de la zona (`luneta-vip-der`); sirve de apoyo cuando el nombre se repite.
    let clave: String
    let precio: Double
    let cupo: Int
    let restantes: Int
    let vendidos: Int
    let aLaVenta: Bool
}

struct AdminEvPoliticas: Equatable {
    /// Tope del precio de reventa como múltiplo del original (1.2 = 120 %); `nil` = sin tope propio.
    var reventaMaxima: Double? = nil
    var limiteDeReventa: String = ""
    var limiteDeReembolso: String = ""
    var limiteDeTransferencia: String = ""
    var edadMinima: Int? = nil
    var boletoDesdeEdad: Int? = nil
    /// Condiciones de reembolso tal como las lee el comprador; vacío = la frase general.
    var condicionesDeReembolso: String = ""
}

struct AdminEvEditable: Equatable {
    let id: String
    let titulo: String
    let descripcion: String
    let imagen: String?
    let portada: String?
    let categoria: String
    let clasificacion: String
    let recintoId: String
    let recintoNombre: String
    let zonaHoraria: String
    /// DRAFT, SCHEDULED, LIVE, COMPLETED, CANCELLED o RESCHEDULED.
    let estado: String
    let inicioIso: String
    let finIso: String
    let puertasIso: String
    let abreVentaIso: String
    let cierraVentaIso: String
    let aforo: Int
    let permiteReventa: Bool
    let permiteTransferir: Bool
    let reembolsable: Bool
    let politicas: AdminEvPoliticas
    let explicacionDelAforo: String
    let zonas: [AdminEvZonaEditable]
    /// Boletos publicados, vendidos y apartados (del inventario del evento).
    let boletos: Int
    let vendidos: Int
    let apartados: Int
    let canales: AdminEvCanales?
    let ordenes: Int
    /// La zona del recinto (`venue.timezone`), para avisar si la hora del evento está en otra zona. Vacía si el API no la trae.
    var zonaDelRecinto: String = ""
    /// Las demás fechas del mismo evento cuelgan de esta serie; `nil` = evento de una sola fecha.
    var serieId: String? = nil

    /// «La hora está en zona de México y el recinto es de Cancún. Revísala.»; `nil` si las dos zonas dan la misma hora.
    var avisoDeZona: String? {
        AdminEvFecha.avisoDeZona(zonaDelEvento: zonaHoraria, zonaDelRecinto: zonaDelRecinto, inicio: Formato.fecha(inicioIso))
    }

    /// Un evento cancelado o terminado ya no se edita.
    var sePuedeEditar: Bool { estado != "CANCELLED" && estado != "COMPLETED" }

    /// Con compras no se mueve el día ni el recinto por edición directa: eso es reprogramar.
    var tieneCompras: Bool { ordenes > 0 || vendidos > 0 }

    var esBorrador: Bool { estado == "DRAFT" }

    var inicioLocal: String { AdminEvFecha.deIsoUtc(inicioIso, zonaId: zonaHoraria) ?? "" }
    var finLocal: String { AdminEvFecha.deIsoUtc(finIso, zonaId: zonaHoraria) ?? "" }
    var puertasLocal: String { AdminEvFecha.deIsoUtc(puertasIso, zonaId: zonaHoraria) ?? "" }
    var abreVentaLocal: String { AdminEvFecha.deIsoUtc(abreVentaIso, zonaId: zonaHoraria) ?? "" }
    var cierraVentaLocal: String { AdminEvFecha.deIsoUtc(cierraVentaIso, zonaId: zonaHoraria) ?? "" }

    static func desde(_ datos: Data) -> AdminEvEditable {
        let h: [String: Any]? = AdminEvJSON.objeto(datos)
        let e: [String: Any]? = AdminEvJSON.objeto(h, "event")
        let meta: [String: Any]? = AdminEvJSON.objeto(e, "metadata")
        let pol: [String: Any]? = AdminEvJSON.objeto(meta, "eventPolicies")
        let inv: [String: Any]? = AdminEvJSON.objeto(h, "inventory")
        let recinto: [String: Any]? = AdminEvJSON.objeto(e, "venue")
        let conteo: [String: Any]? = AdminEvJSON.objeto(e, "_count")
        let imagen: String = AdminEvJSON.texto(e, "image")
        let portada: String = AdminEvJSON.texto(e, "bannerImage")
        let categoria: String = AdminEvJSON.texto(e, "category")
        let idRecinto: String = AdminEvJSON.texto(e, "venueId")
        let zona: String = AdminEvJSON.texto(e, "timezone")
        var descripcion: String = ""
        if let d = e?["description"] as? String { descripcion = d }
        let zonas: [AdminEvZonaEditable] = AdminEvJSON.lista(e, "offers").map { (z: [String: Any]) -> AdminEvZonaEditable in
            AdminEvZonaEditable(
                id: AdminEvJSON.texto(z, "id"), nombre: AdminEvJSON.texto(z, "name"), clave: AdminEvJSON.texto(z, "zone"),
                precio: AdminEvJSON.numero(z, "basePrice") ?? 0, cupo: AdminEvJSON.entero(z, "totalQuantity") ?? 0,
                restantes: AdminEvJSON.entero(z, "remainingQuantity") ?? 0, vendidos: AdminEvJSON.entero(z, "soldQuantity") ?? 0,
                aLaVenta: AdminEvJSON.booleano(z, "isAvailable", siFalta: true))
        }
        return AdminEvEditable(
            id: AdminEvJSON.texto(e, "id"),
            titulo: AdminEvJSON.texto(e, "title"),
            descripcion: descripcion,
            imagen: imagen.isEmpty ? nil : imagen,
            portada: portada.isEmpty ? nil : portada,
            categoria: categoria.isEmpty ? "OTHER" : categoria,
            clasificacion: AdminEvJSON.texto(e, "rating"),
            recintoId: idRecinto.isEmpty ? AdminEvJSON.texto(recinto, "id") : idRecinto,
            recintoNombre: AdminEvJSON.texto(recinto, "name"),
            zonaHoraria: zona.isEmpty ? AdminEvFecha.zonaPorOmision : zona,
            estado: AdminEvJSON.texto(e, "status"),
            inicioIso: AdminEvJSON.texto(e, "startsAt"),
            finIso: AdminEvJSON.texto(e, "endsAt"),
            puertasIso: AdminEvJSON.texto(e, "doorsAt"),
            abreVentaIso: AdminEvJSON.texto(e, "salesStartAt"),
            cierraVentaIso: AdminEvJSON.texto(e, "salesEndAt"),
            aforo: AdminEvJSON.entero(e, "totalCapacity") ?? 0,
            permiteReventa: AdminEvJSON.booleano(e, "allowResale", siFalta: true),
            permiteTransferir: AdminEvJSON.booleano(e, "transferAllowed", siFalta: true),
            reembolsable: AdminEvJSON.booleano(e, "refundable", siFalta: true),
            politicas: AdminEvPoliticas(
                reventaMaxima: AdminEvJSON.numero(pol, "resaleMaxPercent"),
                limiteDeReventa: AdminEvJSON.texto(pol, "resaleDeadline"),
                limiteDeReembolso: AdminEvJSON.texto(pol, "refundDeadline"),
                limiteDeTransferencia: AdminEvJSON.texto(pol, "transferDeadline"),
                edadMinima: AdminEvJSON.entero(pol, "minAge"),
                boletoDesdeEdad: AdminEvJSON.entero(pol, "ticketFromAge"),
                condicionesDeReembolso: AdminEvJSON.texto(meta, "cancellationPolicy")),
            explicacionDelAforo: AdminEvJSON.texto(meta, "capacityExplanation"),
            zonas: zonas,
            boletos: AdminEvJSON.entero(inv, "total") ?? 0,
            vendidos: AdminEvJSON.entero(inv, "sold") ?? 0,
            apartados: AdminEvJSON.entero(inv, "held") ?? 0,
            canales: AdminEvCanales.desdeMetadata(meta),
            ordenes: AdminEvJSON.entero(conteo, "orders") ?? 0,
            zonaDelRecinto: AdminEvJSON.texto(recinto, "timezone"),
            serieId: AdminEvJSON.texto(e, "seriesId").isEmpty ? nil : AdminEvJSON.texto(e, "seriesId"))
    }
}

enum AdminEvEstados {
    static func etiqueta(_ estado: String?) -> String {
        switch estado ?? "" {
        case "DRAFT": return "Borrador"
        case "SCHEDULED": return "En venta"
        case "LIVE": return "En vivo"
        case "COMPLETED": return "Terminado"
        case "CANCELLED": return "Cancelado"
        case "RESCHEDULED": return "Reprogramado"
        case "": return "Sin estado"
        default: return estado ?? "Sin estado"
        }
    }
}

// MARK: Guardar por secciones

/// Los datos del evento tal como están en las cajas de la pantalla.
struct AdminEvDatosParaGuardar: Equatable {
    var titulo: String
    var descripcion: String
    var categoria: String
    var clasificacion: String
    var recintoId: String
    var aforo: String
    var explicacionDelAforo: String
}

enum AdminEvEdicion {
    /// Qué le falta a la sección «Datos»; vacío = se puede guardar. Las llaves son `titulo`, `recinto`, `aforo`, `explicacion`.
    static func faltasDeDatos(_ d: AdminEvDatosParaGuardar) -> [String: String] {
        var faltas: [String: String] = [:]
        if d.titulo.trimmingCharacters(in: .whitespacesAndNewlines).count < 3 { faltas["titulo"] = "El título necesita al menos 3 letras." }
        if d.recintoId.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { faltas["recinto"] = "Elige un recinto." }
        let aforo: Int? = AdminEvNumero.entero(d.aforo)
        if aforo == nil || (aforo ?? 0) <= 0 { faltas["aforo"] = "Escribe un cupo mayor que cero." }
        let explicacion: String = d.explicacionDelAforo.trimmingCharacters(in: .whitespacesAndNewlines)
        if !explicacion.isEmpty && explicacion.count < 20 { faltas["explicacion"] = "La explicación necesita al menos 20 letras." }
        return faltas
    }

    /// El PATCH de «Datos»: solo lo que cambió respecto del evento abierto (el recinto solo si se cambió).
    static func cuerpoDeDatos(actual: AdminEvEditable, _ d: AdminEvDatosParaGuardar) -> [String: Any] {
        var o: [String: Any] = [:]
        let titulo: String = d.titulo.trimmingCharacters(in: .whitespacesAndNewlines)
        if titulo != actual.titulo { o["title"] = titulo }
        if d.descripcion != actual.descripcion { o["description"] = d.descripcion.trimmingCharacters(in: .whitespacesAndNewlines) }
        if d.categoria != actual.categoria { o["category"] = d.categoria }
        if d.clasificacion.trimmingCharacters(in: .whitespacesAndNewlines) != actual.clasificacion {
            o["rating"] = AdminEvJSON.valorONulo(d.clasificacion)
        }
        if d.recintoId != actual.recintoId && !d.recintoId.isEmpty { o["venueId"] = d.recintoId }
        if let aforo = AdminEvNumero.entero(d.aforo), aforo != actual.aforo { o["totalCapacity"] = aforo }
        let nueva: String = d.explicacionDelAforo.trimmingCharacters(in: .whitespacesAndNewlines)
        let vieja: String = actual.explicacionDelAforo.trimmingCharacters(in: .whitespacesAndNewlines)
        if nueva != vieja { o["capacityExplanation"] = AdminEvJSON.valorONulo(d.explicacionDelAforo) }
        return o
    }

    static func datosParaEditar(_ e: AdminEvEditable) -> AdminEvDatosParaGuardar {
        AdminEvDatosParaGuardar(
            titulo: e.titulo, descripcion: e.descripcion, categoria: e.categoria, clasificacion: e.clasificacion,
            recintoId: e.recintoId, aforo: e.aforo > 0 ? String(e.aforo) : "", explicacionDelAforo: e.explicacionDelAforo)
    }
}

/// Los horarios en la hora local del recinto («2027-03-14T20:00»); vacío = sin ese horario.
struct AdminEvHorariosParaGuardar: Equatable {
    var inicio: String
    var fin: String
    var puertas: String
    var abreVenta: String
    var cierraVenta: String
}

extension AdminEvEdicion {
    static func horariosParaEditar(_ e: AdminEvEditable) -> AdminEvHorariosParaGuardar {
        AdminEvHorariosParaGuardar(
            inicio: e.inicioLocal, fin: e.finLocal, puertas: e.puertasLocal, abreVenta: e.abreVentaLocal, cierraVenta: e.cierraVentaLocal)
    }

    /// Qué le falta a «Horarios». Las llaves son `inicio`, `fin`, `puertas`, `abreVenta`, `cierraVenta`.
    static func faltasDeHorarios(_ h: AdminEvHorariosParaGuardar) -> [String: String] {
        var faltas: [String: String] = [:]
        if !AdminEvFecha.esValida(h.inicio) {
            faltas["inicio"] = "Indica el día y la hora de inicio."
            return faltas
        }
        func mal(_ campo: String, _ texto: String) -> Bool {
            if texto.isEmpty { return false }
            if !AdminEvFecha.esValida(texto) {
                faltas[campo] = "No es una fecha válida."
                return true
            }
            return false
        }
        if !mal("fin", h.fin) && !h.fin.isEmpty && h.fin <= h.inicio { faltas["fin"] = "El fin tiene que ser después del inicio." }
        if !mal("puertas", h.puertas) && !h.puertas.isEmpty && h.puertas > h.inicio {
            faltas["puertas"] = "Las puertas abren antes de que empiece."
        }
        let malAbre: Bool = mal("abreVenta", h.abreVenta)
        let malCierra: Bool = mal("cierraVenta", h.cierraVenta)
        if !malAbre && !malCierra && !h.abreVenta.isEmpty && !h.cierraVenta.isEmpty && h.cierraVenta <= h.abreVenta {
            faltas["cierraVenta"] = "La venta no puede cerrar antes de abrir."
        }
        if !malCierra && !h.cierraVenta.isEmpty && h.cierraVenta > h.inicio {
            faltas["cierraVenta"] =
                "La venta no puede cerrar después de que empiece el evento (para vender en puerta usa una fase «Puerta»)."
        }
        return faltas
    }

    /// La zona a la que «Pasar a la zona del recinto» mueve el evento: la de su recinto, solo si hay desajuste que revisar
    /// (`avisoDeZona`). `nil` si no hay nada que pasar o el API no trajo la zona del recinto.
    static func zonaParaPasar(_ actual: AdminEvEditable) -> String? {
        guard actual.avisoDeZona != nil else { return nil }
        let destino: String = actual.zonaDelRecinto.trimmingCharacters(in: .whitespacesAndNewlines)
        return destino.isEmpty ? nil : destino
    }

    /// «Pasar a la zona de Cancún»: el texto del botón.
    static func tituloDePasarDeZona(_ actual: AdminEvEditable) -> String? {
        guard let destino = zonaParaPasar(actual) else { return nil }
        return "Pasar a la zona de \(AdminEvFecha.ciudadDeLaZona(destino))"
    }

    /// El PATCH de «Pasar a la zona del recinto» (igual que el panel web): el evento queda en la zona de su recinto y cada fecha conserva
    /// la hora de reloj que se leía («20:00» sigue diciendo 20:00); lo que cambia es el instante. Si ya hay compras el API contesta 409
    /// (la hora está impresa en los boletos) y la pantalla enseña su mensaje tal cual. `nil` si no hay zona a la cual pasar.
    static func cuerpoDePasarDeZona(actual: AdminEvEditable) -> [String: Any]? {
        guard let destino = zonaParaPasar(actual) else { return nil }
        func mover(_ iso: String) -> String? {
            let limpio: String = iso.trimmingCharacters(in: .whitespacesAndNewlines)
            if limpio.isEmpty { return nil }
            guard let local = AdminEvFecha.deIsoUtc(limpio, zonaId: actual.zonaHoraria) else { return nil }
            return AdminEvFecha.aIsoUtc(local, zonaId: destino)
        }
        var o: [String: Any] = ["timezone": destino]
        if let v = mover(actual.inicioIso) { o["startDate"] = v }
        if let v = mover(actual.finIso) { o["endDate"] = v }
        if let v = mover(actual.puertasIso) { o["doorsAt"] = v }
        if let v = mover(actual.abreVentaIso) { o["salesStartAt"] = v }
        if let v = mover(actual.cierraVentaIso) { o["salesEndAt"] = v }
        var plazos: [String: Any] = [:]
        if let v = mover(actual.politicas.limiteDeReventa) { plazos["resaleDeadline"] = v }
        if let v = mover(actual.politicas.limiteDeReembolso) { plazos["refundDeadline"] = v }
        if let v = mover(actual.politicas.limiteDeTransferencia) { plazos["transferDeadline"] = v }
        if !plazos.isEmpty { o["policies"] = plazos }
        return o
    }

    /// El PATCH de «Horarios»: solo lo que cambió, convertido a UTC con la zona del recinto.
    static func cuerpoDeHorarios(actual: AdminEvEditable, _ h: AdminEvHorariosParaGuardar) -> [String: Any] {
        let z: String = actual.zonaHoraria
        var o: [String: Any] = [:]
        func cambia(_ nuevo: String, _ anterior: String) -> Bool {
            nuevo.trimmingCharacters(in: .whitespacesAndNewlines) != anterior.trimmingCharacters(in: .whitespacesAndNewlines)
        }
        if cambia(h.inicio, actual.inicioLocal) {
            guard let iso = AdminEvFecha.aIsoUtc(h.inicio, zonaId: z) else { return o }
            o["startDate"] = iso
        }
        if cambia(h.fin, actual.finLocal) { o["endDate"] = AdminEvJSON.valor(AdminEvFecha.aIsoUtc(h.fin, zonaId: z)) }
        if cambia(h.puertas, actual.puertasLocal) { o["doorsAt"] = AdminEvJSON.valor(AdminEvFecha.aIsoUtc(h.puertas, zonaId: z)) }
        if cambia(h.abreVenta, actual.abreVentaLocal) {
            o["salesStartAt"] = AdminEvJSON.valor(AdminEvFecha.aIsoUtc(h.abreVenta, zonaId: z))
        }
        if cambia(h.cierraVenta, actual.cierraVentaLocal) {
            o["salesEndAt"] = AdminEvJSON.valor(AdminEvFecha.aIsoUtc(h.cierraVenta, zonaId: z))
        }
        return o
    }
}

/// Las políticas en las cajas de la pantalla (los límites en hora local del recinto).
struct AdminEvPoliticasParaGuardar: Equatable {
    var permiteReventa: Bool
    var permiteTransferir: Bool
    var reembolsable: Bool
    /// Tope de reventa en porcentaje del precio original (120 = hasta 120 %); vacío = sin tope propio.
    var reventaMaximaPct: String
    var limiteDeReventa: String
    var limiteDeReembolso: String
    var limiteDeTransferencia: String
    var edadMinima: String
    var boletoDesdeEdad: String
    var condicionesDeReembolso: String = ""
}

extension AdminEvEdicion {
    /// El tope de reventa se guarda como múltiplo (1.2) y se le enseña a la persona como porcentaje (120 %).
    static func reventaComoPorcentaje(_ multiplo: Double?) -> String {
        guard let multiplo else { return "" }
        return AdminEvNumero.sinCerosDeMas(multiplo * 100)
    }

    /// Los mismos límites del API (`policies.refundTerms`).
    static let letrasDeCondiciones: ClosedRange<Int> = 20...1500

    /// Las políticas con las que se abre la sección, con sus fechas ya en la hora local del recinto.
    static func politicasParaEditar(_ e: AdminEvEditable) -> AdminEvPoliticasParaGuardar {
        let z: String = e.zonaHoraria
        return AdminEvPoliticasParaGuardar(
            permiteReventa: e.permiteReventa, permiteTransferir: e.permiteTransferir, reembolsable: e.reembolsable,
            reventaMaximaPct: reventaComoPorcentaje(e.politicas.reventaMaxima),
            limiteDeReventa: AdminEvFecha.deIsoUtc(e.politicas.limiteDeReventa, zonaId: z) ?? "",
            limiteDeReembolso: AdminEvFecha.deIsoUtc(e.politicas.limiteDeReembolso, zonaId: z) ?? "",
            limiteDeTransferencia: AdminEvFecha.deIsoUtc(e.politicas.limiteDeTransferencia, zonaId: z) ?? "",
            edadMinima: e.politicas.edadMinima.map { (n: Int) -> String in String(n) } ?? "",
            boletoDesdeEdad: e.politicas.boletoDesdeEdad.map { (n: Int) -> String in String(n) } ?? "",
            condicionesDeReembolso: e.politicas.condicionesDeReembolso)
    }

    /// Qué le falta a «Políticas». Las llaves son `reventa`, `edadMinima`, `boletoDesdeEdad`, `limiteDeReventa`, `limiteDeReembolso`,
    /// `limiteDeTransferencia` y `condicionesDeReembolso`. Unas condiciones que no se tocaron (`condicionesGuardadas`) no se revisan.
    static func faltasDePoliticas(_ p: AdminEvPoliticasParaGuardar, condicionesGuardadas: String = "") -> [String: String] {
        var faltas: [String: String] = [:]
        let condiciones: String = MiOrganizacion.limpio(p.condicionesDeReembolso)
        let tocadas: Bool = condiciones != MiOrganizacion.limpio(condicionesGuardadas)
        // El servidor cuenta en UTF-16, como aquí.
        if !condiciones.isEmpty && tocadas && !letrasDeCondiciones.contains(condiciones.utf16.count) {
            faltas["condicionesDeReembolso"] = "Van de 20 a 1,500 letras. Vacío = se quitan."
        }
        if !p.reventaMaximaPct.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            let pct: Double? = AdminEvNumero.leer(p.reventaMaximaPct)
            // El servidor acepta un múltiplo de 0.01 a 5: de 1 % a 500 %.
            if pct == nil || (pct ?? 0) < 1 || (pct ?? 0) > 500 {
                faltas["reventa"] = "El tope de reventa va de 1 % a 500 % del precio original."
            }
        }
        let edades: [(String, String, String)] = [
            ("edadMinima", p.edadMinima, "La edad mínima"),
            ("boletoDesdeEdad", p.boletoDesdeEdad, "La edad desde la que se paga boleto"),
        ]
        for (campo, valor, nombre) in edades {
            if valor.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { continue }
            let n: Int? = AdminEvNumero.entero(valor)
            if n == nil || (n ?? -1) < 0 || (n ?? 100) > 99 { faltas[campo] = "\(nombre) va de 0 a 99 años." }
        }
        let limites: [(String, String)] = [
            ("limiteDeReventa", p.limiteDeReventa), ("limiteDeReembolso", p.limiteDeReembolso),
            ("limiteDeTransferencia", p.limiteDeTransferencia),
        ]
        for (campo, valor) in limites where !valor.isEmpty && !AdminEvFecha.esValida(valor) {
            faltas[campo] = "No es una fecha válida."
        }
        return faltas
    }

    /// El PATCH de «Políticas»: los tres interruptores y el bloque `policies` completo (vacío = se borra ese dato).
    static func cuerpoDePoliticas(actual: AdminEvEditable, _ p: AdminEvPoliticasParaGuardar) -> [String: Any] {
        let z: String = actual.zonaHoraria
        func fecha(_ local: String) -> Any { AdminEvJSON.valor(AdminEvFecha.aIsoUtc(local, zonaId: z)) }
        func edad(_ texto: String) -> Any { AdminEvJSON.valor(AdminEvNumero.entero(texto)) }
        var reventa: Any = NSNull()
        if let pct = AdminEvNumero.leer(p.reventaMaximaPct) { reventa = pct / 100.0 }
        var politicas: [String: Any] = [
            "resaleMaxPercent": reventa,
            "resaleDeadline": fecha(p.limiteDeReventa),
            "refundDeadline": fecha(p.limiteDeReembolso),
            "transferDeadline": fecha(p.limiteDeTransferencia),
            "minAge": edad(p.edadMinima),
            "ticketFromAge": edad(p.boletoDesdeEdad),
        ]
        let condiciones: String = MiOrganizacion.limpio(p.condicionesDeReembolso)
        if condiciones != MiOrganizacion.limpio(actual.politicas.condicionesDeReembolso) {
            politicas["refundTerms"] = AdminEvJSON.valorONulo(condiciones)
        }
        return [
            "allowResale": p.permiteReventa,
            "transferAllowed": p.permiteTransferir,
            "refundable": p.reembolsable,
            "policies": politicas,
        ]
    }
}

// MARK: Zonas y precios

struct AdminEvZonaParaGuardar: Equatable {
    var nombre: String
    var precio: String
    var aLaVenta: Bool
}

extension AdminEvEdicion {
    static func zonaParaEditar(_ z: AdminEvZonaEditable) -> AdminEvZonaParaGuardar {
        AdminEvZonaParaGuardar(nombre: z.nombre, precio: AdminEvNumero.sinCerosDeMas(z.precio), aLaVenta: z.aLaVenta)
    }

    static func faltaDeZona(_ z: AdminEvZonaParaGuardar) -> String? {
        if z.nombre.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return "Ponle nombre a la zona." }
        guard let precio = AdminEvNumero.leer(z.precio), precio > 0 else { return "Escribe un precio mayor que cero." }
        return nil
    }

    /// El PUT de una zona: solo lo que cambió; vacío = no hay nada que guardar.
    static func cuerpoDeZona(actual: AdminEvZonaEditable, _ z: AdminEvZonaParaGuardar) -> [String: Any] {
        var o: [String: Any] = [:]
        let nombre: String = z.nombre.trimmingCharacters(in: .whitespacesAndNewlines)
        if nombre != actual.nombre { o["name"] = nombre }
        if let precio = AdminEvNumero.leer(z.precio), precio != actual.precio { o["basePrice"] = precio }
        if z.aLaVenta != actual.aLaVenta { o["isAvailable"] = z.aLaVenta }
        return o
    }

    /// Cada cambio en palabras, para confirmarlo antes y enseñarlo después: «VIP: $1,800 → $2,000».
    static func cambiosDeZona(actual: AdminEvZonaEditable, _ z: AdminEvZonaParaGuardar) -> [String] {
        var cambios: [String] = []
        let nombre: String = z.nombre.trimmingCharacters(in: .whitespacesAndNewlines)
        if nombre != actual.nombre { cambios.append("Nombre: \(actual.nombre) → \(nombre)") }
        if let precio = AdminEvNumero.leer(z.precio), precio != actual.precio {
            cambios.append("Precio de \(nombre): \(Formato.pesos(actual.precio)) → \(Formato.pesos(precio))")
        }
        if z.aLaVenta != actual.aLaVenta {
            cambios.append("\(nombre): \(z.aLaVenta ? "vuelve a la venta" : "se pausa la venta")")
        }
        return cambios
    }
}

// MARK: Fases de venta

enum AdminEvFases {
    /// Los tipos de fase que entiende el servidor, con su nombre para la persona.
    static let tipos: [(clave: String, nombre: String)] = [
        ("PRESALE", "Preventa"),
        ("MEMBERS", "Socios"),
        ("PUBLIC", "Público"),
        ("LAST_MINUTE", "Último momento"),
        ("DOOR", "Puerta"),
    ]

    static func etiquetaDeTipo(_ tipo: String?) -> String {
        if let t = tipos.first(where: { (t: (clave: String, nombre: String)) -> Bool in t.clave == tipo }) { return t.nombre }
        return tipo ?? "Fase"
    }

    static func etiquetaDeEstado(_ estado: String?) -> String {
        switch estado ?? "" {
        case "SCHEDULED": return "Programada"
        case "ACTIVE": return "Activa"
        case "ENDED": return "Terminada"
        case "CANCELLED": return "Cancelada"
        default: return estado ?? ""
        }
    }
}

struct AdminEvFase: Equatable, Identifiable {
    let id: String
    let nombre: String
    let tipo: String
    let codigo: String
    let abreIso: String
    let cierraIso: String
    let estado: String
    let descuento: Double?
    let maximoPorOrden: Int?
    let notas: String
}

struct AdminEvVentana: Equatable {
    let permitida: Bool
    let mensaje: String
}

struct AdminEvFasesDeVenta: Equatable {
    let fases: [AdminEvFase]
    let ventana: AdminEvVentana?

    static func desde(_ datos: Data) -> AdminEvFasesDeVenta {
        let o: [String: Any]? = AdminEvJSON.objeto(datos)
        let fases: [AdminEvFase] = AdminEvJSON.lista(o, "phases").map { (f: [String: Any]) -> AdminEvFase in
            let tipo: String = AdminEvJSON.texto(f, "kind")
            return AdminEvFase(
                id: AdminEvJSON.texto(f, "id"), nombre: AdminEvJSON.texto(f, "name"), tipo: tipo.isEmpty ? "PUBLIC" : tipo,
                codigo: AdminEvJSON.texto(f, "code"), abreIso: AdminEvJSON.texto(f, "startsAt"),
                cierraIso: AdminEvJSON.texto(f, "endsAt"), estado: AdminEvJSON.texto(f, "status"),
                descuento: AdminEvJSON.numero(f, "discountPercent"), maximoPorOrden: AdminEvJSON.entero(f, "maxPerOrder"),
                notas: AdminEvJSON.texto(f, "notes"))
        }
        var ventana: AdminEvVentana? = nil
        if let v = AdminEvJSON.objeto(o, "window") {
            ventana = AdminEvVentana(permitida: AdminEvJSON.booleano(v, "allowed", siFalta: true), mensaje: AdminEvJSON.texto(v, "message"))
        }
        return AdminEvFasesDeVenta(fases: fases, ventana: ventana)
    }
}

struct AdminEvFaseParaGuardar: Equatable {
    var nombre: String
    var tipo: String
    var codigo: String
    /// Hora local del recinto.
    var abre: String
    var cierra: String
    var descuentoPct: String
    var maximoPorOrden: String
    var notas: String
}

extension AdminEvEdicion {
    /// Qué le falta a una fase; vacío = se puede guardar. `inicioDelEvento` es la hora local del evento (las fases no cierran después,
    /// salvo «Puerta»). Las llaves son `nombre`, `abre`, `cierra`, `descuento`, `maximo`.
    static func faltasDeFase(_ f: AdminEvFaseParaGuardar, inicioDelEvento: String) -> [String: String] {
        var faltas: [String: String] = [:]
        if f.nombre.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { faltas["nombre"] = "Ponle nombre a la fase." }
        let abreBien: Bool = AdminEvFecha.esValida(f.abre)
        let cierraBien: Bool = AdminEvFecha.esValida(f.cierra)
        if !abreBien { faltas["abre"] = "Indica cuándo abre." }
        if !cierraBien { faltas["cierra"] = "Indica cuándo cierra." }
        if abreBien && cierraBien {
            if f.cierra <= f.abre {
                faltas["cierra"] = "La fase tiene que cerrar después de abrir."
            } else if f.tipo != "DOOR" && AdminEvFecha.esValida(inicioDelEvento) && f.cierra > inicioDelEvento {
                faltas["cierra"] = "La venta no puede cerrar después de que empiece el evento; solo la fase «Puerta»."
            }
        }
        if !f.descuentoPct.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            let d: Double? = AdminEvNumero.leer(f.descuentoPct)
            if d == nil || (d ?? 0) < 0 || (d ?? 0) > 100 { faltas["descuento"] = "El descuento va de 0 a 100 %." }
        }
        if !f.maximoPorOrden.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            let m: Int? = AdminEvNumero.entero(f.maximoPorOrden)
            if m == nil || (m ?? 0) < 1 || (m ?? 51) > 50 { faltas["maximo"] = "El máximo por compra va de 1 a 50." }
        }
        return faltas
    }

    /// El cuerpo para crear o cambiar una fase; las horas locales del recinto pasan a UTC.
    static func cuerpoDeFase(_ f: AdminEvFaseParaGuardar, zonaId: String) -> [String: Any] {
        var o: [String: Any] = [
            "name": f.nombre.trimmingCharacters(in: .whitespacesAndNewlines),
            "kind": f.tipo,
            "code": AdminEvJSON.valorONulo(f.codigo),
            "startsAt": AdminEvFecha.aIsoUtc(f.abre, zonaId: zonaId) ?? "",
            "endsAt": AdminEvFecha.aIsoUtc(f.cierra, zonaId: zonaId) ?? "",
            "notes": AdminEvJSON.valorONulo(f.notas),
        ]
        if let d = AdminEvNumero.leer(f.descuentoPct) { o["discountPercent"] = d }
        if let m = AdminEvNumero.entero(f.maximoPorOrden) { o["maxPerOrder"] = m }
        return o
    }

    static func faseParaEditar(_ f: AdminEvFase, zonaId: String) -> AdminEvFaseParaGuardar {
        AdminEvFaseParaGuardar(
            nombre: f.nombre, tipo: f.tipo, codigo: f.codigo,
            abre: AdminEvFecha.deIsoUtc(f.abreIso, zonaId: zonaId) ?? "", cierra: AdminEvFecha.deIsoUtc(f.cierraIso, zonaId: zonaId) ?? "",
            descuentoPct: f.descuento.map { (d: Double) -> String in AdminEvNumero.sinCerosDeMas(d) } ?? "",
            maximoPorOrden: f.maximoPorOrden.map { (n: Int) -> String in String(n) } ?? "", notas: f.notas)
    }
}

// MARK: Publicar

struct AdminEvAccionDePublicacion: Equatable {
    let id: String
    let etiqueta: String
}

struct AdminEvPunto: Equatable, Identifiable {
    let id: String
    let titulo: String
    /// `ok`, `warning` o `blocker`.
    let estado: String
    let mensaje: String
    let detalle: String
    let accion: AdminEvAccionDePublicacion?

    var bloquea: Bool { estado == "blocker" }
    var avisa: Bool { estado == "warning" }
}

struct AdminEvListaDePublicacion: Equatable {
    let listo: Bool
    let total: Int
    let cumplidos: Int
    let avisos: Int
    let bloqueos: Int
    let puntos: [AdminEvPunto]

    /// Primero lo que bloquea, luego los avisos y al final lo que ya está listo.
    var ordenados: [AdminEvPunto] {
        let bloqueos: [AdminEvPunto] = puntos.filter { (p: AdminEvPunto) -> Bool in p.bloquea }
        let avisos: [AdminEvPunto] = puntos.filter { (p: AdminEvPunto) -> Bool in p.avisa && !p.bloquea }
        let listos: [AdminEvPunto] = puntos.filter { (p: AdminEvPunto) -> Bool in !p.bloquea && !p.avisa }
        return bloqueos + avisos + listos
    }

    var resumen: String {
        if !listo { return bloqueos == 1 ? "Falta 1 cosa para publicar" : "Faltan \(bloqueos) cosas para publicar" }
        if avisos > 0 { return avisos == 1 ? "Listo para publicar · 1 aviso" : "Listo para publicar · \(avisos) avisos" }
        return "Todo listo para publicar"
    }

    static func desde(_ datos: Data) -> AdminEvListaDePublicacion {
        let o: [String: Any]? = AdminEvJSON.objeto(datos)
        let p: [String: Any]? = AdminEvJSON.objeto(o, "progress")
        let puntos: [AdminEvPunto] = AdminEvJSON.lista(o, "checks").map { (c: [String: Any]) -> AdminEvPunto in
            var accion: AdminEvAccionDePublicacion? = nil
            if let a = AdminEvJSON.objeto(c, "action") {
                accion = AdminEvAccionDePublicacion(id: AdminEvJSON.texto(a, "id"), etiqueta: AdminEvJSON.texto(a, "label"))
            }
            let estado: String = AdminEvJSON.texto(c, "status")
            return AdminEvPunto(
                id: AdminEvJSON.texto(c, "id"), titulo: AdminEvJSON.texto(c, "label"), estado: estado.isEmpty ? "ok" : estado,
                mensaje: AdminEvJSON.texto(c, "message"), detalle: AdminEvJSON.texto(c, "detail"), accion: accion)
        }
        let sinBloqueos: Bool = !puntos.contains(where: { (p: AdminEvPunto) -> Bool in p.bloquea })
        return AdminEvListaDePublicacion(
            listo: AdminEvJSON.booleano(o, "ready", siFalta: sinBloqueos),
            total: AdminEvJSON.entero(p, "total") ?? puntos.count,
            cumplidos: AdminEvJSON.entero(p, "passed") ?? puntos.filter { (x: AdminEvPunto) -> Bool in x.estado == "ok" }.count,
            avisos: AdminEvJSON.entero(p, "warnings") ?? puntos.filter { (x: AdminEvPunto) -> Bool in x.avisa }.count,
            bloqueos: AdminEvJSON.entero(p, "blockers") ?? puntos.filter { (x: AdminEvPunto) -> Bool in x.bloquea }.count,
            puntos: puntos)
    }
}

/// Qué pantalla de la edición arregla cada punto de la lista.
enum AdminEvArreglo: Equatable {
    case horarios, canales, poster, zonas, datos, igualarAforo, mapa, ninguno
}

extension AdminEvEdicion {
    static func arregloDelPunto(_ p: AdminEvPunto) -> AdminEvArreglo {
        if p.accion?.id == "sync_capacity" { return .igualarAforo }
        if p.accion?.id == "edit_sales" || p.id == "sales_window" { return .horarios }
        if p.accion?.id == "edit_image" || p.id == "images" { return .poster }
        if p.id == "channels" { return .canales }
        if p.id == "offers" { return .zonas }
        if p.id == "venue" { return .datos }
        if p.id == "map" || p.id == "inventory" { return .mapa }
        return .ninguno
    }

    /// Lo que un 400 de «publicar» dice que falta: los mensajes de `blockers`; vacío si el cuerpo no trae esa lista.
    static func bloqueosDeUnRechazo(_ cuerpo: Data?) -> [String] {
        guard let cuerpo, !cuerpo.isEmpty else { return [] }
        let o: [String: Any]? = AdminEvJSON.objeto(cuerpo)
        return AdminEvJSON.lista(o, "blockers")
            .map { (b: [String: Any]) -> String in AdminEvJSON.texto(b, "message") }
            .filter { (m: String) -> Bool in !m.isEmpty }
    }
}

struct AdminEvPublicado: Equatable {
    let butacas: Int
    let secciones: Int

    static func desde(_ datos: Data) -> AdminEvPublicado {
        let o: [String: Any]? = AdminEvJSON.objeto(datos)
        return AdminEvPublicado(butacas: AdminEvJSON.entero(o, "totalSeats") ?? 0, secciones: AdminEvJSON.entero(o, "sections") ?? 0)
    }
}

// MARK: Canales de venta

/// El reparto de la venta, en porcentaje, entre web (con la app), taquilla y API de socios. Tiene que sumar 100.
struct AdminEvCanales: Equatable {
    var web: Int
    var taquilla: Int
    var api: Int

    var total: Int { web + taquilla + api }
    var suma100: Bool { total == 100 }

    /// «Web y app 70 % · Taquilla 30 %».
    var texto: String {
        let partes: [(String, Int)] = [("Web y app", web), ("Taquilla", taquilla), ("API", api)]
        return partes.filter { (p: (String, Int)) -> Bool in p.1 > 0 }
            .map { (p: (String, Int)) -> String in "\(p.0) \(p.1) %" }
            .joined(separator: " · ")
    }

    /// Los repartos más usados, para elegir de un toque.
    static let repartos: [(nombre: String, canales: AdminEvCanales)] = [
        ("Solo web y app", AdminEvCanales(web: 100, taquilla: 0, api: 0)),
        ("Web y taquilla", AdminEvCanales(web: 70, taquilla: 30, api: 0)),
        ("Web, taquilla y socios", AdminEvCanales(web: 60, taquilla: 30, api: 10)),
    ]

    /// Lee el reparto guardado en la `metadata` del evento (`channelAllocation` o `channels`); `nil` si no hay.
    static func desdeMetadata(_ meta: [String: Any]?) -> AdminEvCanales? {
        guard let c = AdminEvJSON.objeto(meta, "channelAllocation") ?? AdminEvJSON.objeto(meta, "channels") else { return nil }
        func parte(_ llave: String) -> Int {
            guard let p = AdminEvJSON.objeto(c, llave) else { return 0 }
            if !AdminEvJSON.booleano(p, "enabled", siFalta: true) { return 0 }
            return AdminEvJSON.entero(p, "allocation") ?? 0
        }
        return AdminEvCanales(web: parte("web"), taquilla: parte("taquilla"), api: parte("api"))
    }

    var cuerpo: [String: Any] {
        func parte(_ n: Int) -> [String: Any] { ["enabled": n > 0, "allocation": n] }
        return ["web": parte(web), "taquilla": parte(taquilla), "api": parte(api)]
    }
}

// MARK: Duplicar

extension AdminEvEdicion {
    /// Qué le falta a «Duplicar»: la fecha nueva (que no haya pasado) y un título de 3 letras si se cambia.
    static func faltaDeDuplicado(inicio: String, titulo: String, ahoraLocal: String) -> String? {
        if !AdminEvFecha.esValida(inicio) { return "Elige el día y la hora de la copia." }
        if inicio < ahoraLocal { return "La copia no puede ser en una fecha que ya pasó." }
        let t: String = titulo.trimmingCharacters(in: .whitespacesAndNewlines)
        if !t.isEmpty && t.count < 3 { return "El título necesita al menos 3 letras." }
        return nil
    }

    static func cuerpoDeDuplicado(inicio: String, titulo: String, zonaId: String) -> [String: Any] {
        var o: [String: Any] = ["startDate": AdminEvFecha.aIsoUtc(inicio, zonaId: zonaId) ?? ""]
        let t: String = titulo.trimmingCharacters(in: .whitespacesAndNewlines)
        if !t.isEmpty { o["title"] = t }
        return o
    }

    /// El título que se propone para la copia.
    static func tituloDeCopia(_ titulo: String) -> String {
        titulo.hasSuffix("(copia)") ? titulo : "\(titulo) (copia)"
    }

    static func idDeRespuesta(_ datos: Data) -> String {
        AdminEvJSON.texto(AdminEvJSON.objeto(datos), "id")
    }
}

// MARK: Cancelar

/// Lo que pasaría si se cancela: cuántas órdenes, cuánto se devuelve y cuánta bonificación (LFPC art. 92 Bis).
struct AdminEvProyeccion: Equatable {
    let titulo: String
    let ordenes: Int
    let aDevolver: Double
    let bonificacion: Double
    let total: Double
    /// 0.20 = 20 %; 0 cuando la cancelación no es imputable al organizador.
    let tasaDeBonificacion: Double

    static func desde(_ datos: Data) -> AdminEvProyeccion {
        let o: [String: Any]? = AdminEvJSON.objeto(datos)
        return AdminEvProyeccion(
            titulo: AdminEvJSON.texto(o, "eventTitle"), ordenes: AdminEvJSON.entero(o, "ordersAffected") ?? 0,
            aDevolver: AdminEvJSON.dinero(o, "refundableTotal"), bonificacion: AdminEvJSON.dinero(o, "compensationTotal"),
            total: AdminEvJSON.dinero(o, "grandTotal"), tasaDeBonificacion: AdminEvJSON.numero(o, "compensationRate") ?? 0)
    }
}

struct AdminEvResultadoDeCancelacion: Equatable {
    let titulo: String
    let ordenes: Int
    let reembolsadas: Int
    let devuelto: Double
    let bonificacion: Double
    /// Órdenes que no se pudieron reembolsar, con el motivo.
    let fallidas: [String]

    static func desde(_ datos: Data) -> AdminEvResultadoDeCancelacion {
        let o: [String: Any]? = AdminEvJSON.objeto(datos)
        let fallidas: [String] = AdminEvJSON.lista(o, "failed").map { (f: [String: Any]) -> String in
            "\(AdminEvJSON.texto(f, "publicId")): \(AdminEvJSON.texto(f, "error"))"
        }
        return AdminEvResultadoDeCancelacion(
            titulo: AdminEvJSON.texto(o, "eventTitle"), ordenes: AdminEvJSON.entero(o, "ordersAffected") ?? 0,
            reembolsadas: AdminEvJSON.entero(o, "ordersRefunded") ?? 0, devuelto: AdminEvJSON.dinero(o, "refundedTotal"),
            bonificacion: AdminEvJSON.dinero(o, "compensationTotal"), fallidas: fallidas)
    }
}

extension AdminEvEdicion {
    /// El cuerpo de la cancelación. `dryRun = true` solo calcula el impacto y no mueve un peso: es lo primero que se pide y el
    /// servidor lo toma por omisión; cancelar de verdad exige `dryRun = false` a propósito.
    static func cuerpoDeCancelacion(motivo: String, imputable: Bool, justificacion: String, dryRun: Bool) -> [String: Any] {
        var o: [String: Any] = [
            "reason": motivo.trimmingCharacters(in: .whitespacesAndNewlines), "attributable": imputable, "dryRun": dryRun,
        ]
        let j: String = justificacion.trimmingCharacters(in: .whitespacesAndNewlines)
        if !j.isEmpty { o["justification"] = j }
        return o
    }

    /// Qué le falta para calcular el impacto; `nil` = se puede pedir.
    static func faltaParaProyectarCancelacion(motivo: String, imputable: Bool?, justificacion: String) -> String? {
        if motivo.trimmingCharacters(in: .whitespacesAndNewlines).count < 10 {
            return "Cuenta por qué se cancela (al menos 10 letras). Se le dice a los compradores."
        }
        guard let imputable else { return "Elige si la cancelación es por causa del organizador o por causa ajena." }
        if !imputable && justificacion.trimmingCharacters(in: .whitespacesAndNewlines).count < 10 {
            return "Explica la causa ajena (al menos 10 letras): un aviso, un permiso, el clima."
        }
        return nil
    }

    /// ¿Escribió el nombre del evento? Sin importar mayúsculas, acentos ni espacios de más.
    static func confirmaElNombre(escrito: String, titulo: String) -> Bool {
        func limpio(_ s: String) -> String {
            let sinAcentos: String = s.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: Locale(identifier: "es_MX"))
            let partes: [String] = sinAcentos.split(whereSeparator: { (c: Character) -> Bool in c.isWhitespace }).map { (p: Substring) -> String in String(p) }
            return partes.joined(separator: " ")
        }
        return !titulo.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && limpio(escrito) == limpio(titulo)
    }
}

// MARK: Artistas

struct AdminEvArtistaDeCatalogo: Equatable, Identifiable {
    let id: String
    let nombre: String
    let imagen: String?
    let genero: String

    static func lista(_ datos: Data) -> [AdminEvArtistaDeCatalogo] {
        AdminEvJSON.arreglo(datos).compactMap { (a: [String: Any]) -> AdminEvArtistaDeCatalogo? in
            let id: String = AdminEvJSON.texto(a, "id")
            if id.isEmpty { return nil }
            let imagen: String = AdminEvJSON.texto(a, "image")
            return AdminEvArtistaDeCatalogo(
                id: id, nombre: AdminEvJSON.texto(a, "name"), imagen: imagen.isEmpty ? nil : imagen, genero: AdminEvJSON.texto(a, "genre"))
        }
    }
}

/// Quién se presenta, en el orden del cartel: `HEADLINER` (estelar) o `SUPPORT` (abridor).
struct AdminEvArtista: Equatable, Identifiable {
    let artistaId: String
    let nombre: String
    let imagen: String?
    var papel: String

    var id: String { artistaId }

    static func etiquetaDePapel(_ papel: String?) -> String { papel == "HEADLINER" ? "Estelar" : "Abridor" }

    static func lista(_ datos: Data) -> [AdminEvArtista] {
        let filas: [[String: Any]] = AdminEvJSON.arreglo(datos).sorted { (a: [String: Any], b: [String: Any]) -> Bool in
            (AdminEvJSON.entero(a, "sortOrder") ?? 0) < (AdminEvJSON.entero(b, "sortOrder") ?? 0)
        }
        return filas.map { (f: [String: Any]) -> AdminEvArtista in
            let a: [String: Any]? = AdminEvJSON.objeto(f, "artist")
            let propio: String = AdminEvJSON.texto(f, "artistId")
            let imagen: String = AdminEvJSON.texto(a, "image")
            let papel: String = AdminEvJSON.texto(f, "role")
            return AdminEvArtista(
                artistaId: propio.isEmpty ? AdminEvJSON.texto(a, "id") : propio, nombre: AdminEvJSON.texto(a, "name"),
                imagen: imagen.isEmpty ? nil : imagen, papel: papel.isEmpty ? "SUPPORT" : papel)
        }
    }
}

extension AdminEvEdicion {
    static let maximoDeArtistas = 30

    /// El PUT lleva la lista completa y en orden: el orden del arreglo es el orden en cartel.
    static func cuerpoDeArtistas(_ lista: [AdminEvArtista]) -> [String: Any] {
        ["artists": lista.map { (a: AdminEvArtista) -> [String: Any] in ["artistId": a.artistaId, "role": a.papel] }]
    }

    /// Agrega un artista al final; el primero es estelar y los demás abridores. Sin repetir ni pasar de 30.
    static func conArtista(_ lista: [AdminEvArtista], _ a: AdminEvArtistaDeCatalogo) -> [AdminEvArtista] {
        if lista.count >= maximoDeArtistas || lista.contains(where: { (x: AdminEvArtista) -> Bool in x.artistaId == a.id }) { return lista }
        return lista + [AdminEvArtista(artistaId: a.id, nombre: a.nombre, imagen: a.imagen, papel: lista.isEmpty ? "HEADLINER" : "SUPPORT")]
    }

    /// Sube (`paso = -1`) o baja (`paso = 1`) a un artista en el cartel.
    static func moverArtista(_ lista: [AdminEvArtista], indice: Int, paso: Int) -> [AdminEvArtista] {
        let destino: Int = indice + paso
        if indice < 0 || indice >= lista.count || destino < 0 || destino >= lista.count { return lista }
        var m: [AdminEvArtista] = lista
        let sacado: AdminEvArtista = m.remove(at: indice)
        m.insert(sacado, at: destino)
        return m
    }
}

// MARK: Tipos de comprador

/// Niño, INAPAM, estudiante…: un descuento por zona, con su nota para la puerta.
struct AdminEvTipoDeComprador: Equatable, Identifiable {
    let id: String
    let nombre: String
    let descuento: Int
    /// Las zonas a las que aplica; vacío = todas.
    let zonas: [String]
    let maximoPorCompra: Int?
    let soloConGeneral: Bool
    let notaDePuerta: String
    let activo: Bool
    let vendidos: Int
    let tieneOrdenes: Bool

    static func lista(_ datos: Data) -> [AdminEvTipoDeComprador] {
        AdminEvJSON.arreglo(datos).map { (t: [String: Any]) -> AdminEvTipoDeComprador in
            AdminEvTipoDeComprador(
                id: AdminEvJSON.texto(t, "id"), nombre: AdminEvJSON.texto(t, "name"),
                descuento: AdminEvJSON.entero(t, "discountPercent") ?? 0, zonas: AdminEvJSON.textos(t, "offerIds"),
                maximoPorCompra: AdminEvJSON.entero(t, "maxPerOrder"),
                soloConGeneral: AdminEvJSON.booleano(t, "requiresGeneral", siFalta: false),
                notaDePuerta: AdminEvJSON.texto(t, "doorNote"), activo: AdminEvJSON.booleano(t, "isActive", siFalta: true),
                vendidos: AdminEvJSON.entero(t, "soldTickets") ?? 0, tieneOrdenes: AdminEvJSON.booleano(t, "hasOrders", siFalta: false))
        }
    }
}

struct AdminEvTipoParaGuardar: Equatable {
    var nombre: String
    var descuentoPct: String
    var zonas: [String]
    var maximoPorCompra: String
    var soloConGeneral: Bool
    var notaDePuerta: String
    var activo: Bool
}

extension AdminEvEdicion {
    /// Qué le falta a un tipo de comprador. Las llaves son `nombre`, `descuento`, `maximo`, `nota`.
    static func faltasDeTipo(_ t: AdminEvTipoParaGuardar) -> [String: String] {
        var faltas: [String: String] = [:]
        let nombre: String = t.nombre.trimmingCharacters(in: .whitespacesAndNewlines)
        if nombre.count < 2 || nombre.count > 40 { faltas["nombre"] = "El nombre va de 2 a 40 letras (por ejemplo «Niño» o «INAPAM»)." }
        let d: Int? = AdminEvNumero.entero(t.descuentoPct)
        if d == nil || (d ?? 0) < 1 || (d ?? 101) > 100 { faltas["descuento"] = "El descuento es un porcentaje entero de 1 a 100." }
        if !t.maximoPorCompra.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            let m: Int? = AdminEvNumero.entero(t.maximoPorCompra)
            if m == nil || (m ?? 0) < 1 || (m ?? 51) > 50 { faltas["maximo"] = "El máximo por compra va de 1 a 50, o déjalo vacío." }
        }
        if t.notaDePuerta.trimmingCharacters(in: .whitespacesAndNewlines).count > 120 {
            faltas["nota"] = "La nota para la puerta cabe en 120 letras."
        }
        return faltas
    }

    static func cuerpoDeTipo(_ t: AdminEvTipoParaGuardar) -> [String: Any] {
        let maximo: Any = AdminEvJSON.valor(AdminEvNumero.entero(t.maximoPorCompra))
        return [
            "name": t.nombre.trimmingCharacters(in: .whitespacesAndNewlines),
            "discountPercent": AdminEvNumero.entero(t.descuentoPct) ?? 0,
            "offerIds": t.zonas,
            "maxPerOrder": maximo,
            "requiresGeneral": t.soloConGeneral,
            "doorNote": AdminEvJSON.valorONulo(t.notaDePuerta),
            "isActive": t.activo,
        ]
    }

    static func tipoParaEditar(_ t: AdminEvTipoDeComprador) -> AdminEvTipoParaGuardar {
        AdminEvTipoParaGuardar(
            nombre: t.nombre, descuentoPct: String(t.descuento), zonas: t.zonas,
            maximoPorCompra: t.maximoPorCompra.map { (n: Int) -> String in String(n) } ?? "",
            soloConGeneral: t.soloConGeneral, notaDePuerta: t.notaDePuerta, activo: t.activo)
    }
}
