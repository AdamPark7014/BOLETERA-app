import Foundation

// Membresía del comprador: los planes de la organización, la compra y su pago (paridad con /membresias de la web y con `data/Membresia.kt`
// de Android). El precio, el cupo, si se puede renovar y el importe los decide el API; aquí se leen y se dicen en palabras. El pago tiene la
// misma forma que el de un abono (`CompraAbono`). Lo puro se prueba en `MembresiaTests`.

/// Un beneficio del plan; `tipo` es el texto libre que escribió el organizador.
struct BeneficioDePlan: Equatable, Identifiable {
    let id: String
    let nombre: String
    let tipo: String
    let descripcion: String
    let limite: Int?
}

struct PlanDeMembresia: Equatable, Identifiable {
    let id: String
    let nombre: String
    let descripcion: String
    let precio: Double
    /// `MONTHLY`, `ANNUAL` o `SEASON`.
    let periodo: String
    let sinCupo: Bool
    let beneficios: [BeneficioDePlan]
}

/// Una membresía de la cuenta (`memberships/mine`).
struct MembresiaPropia: Equatable, Identifiable {
    let id: String
    /// `ACTIVE`, `EXPIRED` o `CANCELLED`.
    let estado: String
    let planId: String
    let plan: String
    let vence: String
    let puedeRenovar: Bool

    var activa: Bool { estado == "ACTIVE" }
}

/// Un pago que se empezó y no se terminó.
struct MembresiaPendiente: Equatable, Identifiable {
    let publicId: String
    let plan: String
    let vence: String

    var id: String { publicId }
}

struct MisMembresias: Equatable {
    var membresias: [MembresiaPropia] = []
    var pendientes: [MembresiaPendiente] = []
}

/// Qué puede hacer esta cuenta con un plan.
enum SituacionDePlan: Equatable {
    case disponible
    /// Ya la tiene (o ya venció) y el API la deja renovar.
    case porRenovar
    /// La tiene y todavía no toca renovar.
    case vigente
    case sinCupo
    /// El organizador la canceló: el API no la vende de nuevo.
    case cancelada

    var sePuedePagar: Bool { self == .disponible || self == .porRenovar }
}

enum Membresias {

    // MARK: Lectura

    /// `GET memberships/public/:orgSlug/plans`. Un plan sin `id` o sin precio legible no se puede vender: se salta. `nil` = no se entendió.
    static func planes(_ datos: Data) -> [PlanDeMembresia]? {
        guard let raiz = AdminEvJSON.objeto(datos) else { return nil }
        return AdminEvJSON.lista(raiz, "plans").compactMap { (p: [String: Any]) -> PlanDeMembresia? in
            let id: String = AdminEvJSON.texto(p, "id")
            guard !id.isEmpty, let precio = AdminEvJSON.numero(p, "price") else { return nil }
            let nombre: String = AdminEvJSON.texto(p, "name")
            let periodo: String = AdminEvJSON.texto(p, "billingPeriod")
            var beneficios: [BeneficioDePlan] = []
            for b in AdminEvJSON.lista(p, "benefits") {
                let titulo: String = AdminEvJSON.texto(b, "name")
                if titulo.isEmpty { continue }
                let clave: String = AdminEvJSON.texto(b, "id")
                let limite: Int = AdminEvJSON.entero(b, "redemptionLimit") ?? 0
                beneficios.append(BeneficioDePlan(
                    id: clave.isEmpty ? "\(beneficios.count)" : clave, nombre: titulo, tipo: AdminEvJSON.texto(b, "type"),
                    descripcion: AdminEvJSON.texto(b, "description"), limite: limite > 0 ? limite : nil))
            }
            return PlanDeMembresia(
                id: id, nombre: nombre.isEmpty ? "Membresía" : nombre, descripcion: AdminEvJSON.texto(p, "description"), precio: precio,
                periodo: periodo.isEmpty ? "ANNUAL" : periodo, sinCupo: AdminEvJSON.booleano(p, "soldOut", siFalta: false),
                beneficios: beneficios)
        }
    }

    /// `GET memberships/mine`.
    static func mias(_ datos: Data) -> MisMembresias {
        let raiz: [String: Any]? = AdminEvJSON.objeto(datos)
        let propias: [MembresiaPropia] = AdminEvJSON.lista(raiz, "memberships").compactMap { (m: [String: Any]) -> MembresiaPropia? in
            let id: String = AdminEvJSON.texto(m, "id")
            guard !id.isEmpty, let plan = AdminEvJSON.objeto(m, "plan") else { return nil }
            let estado: String = AdminEvJSON.texto(m, "status")
            return MembresiaPropia(
                id: id, estado: estado.isEmpty ? "EXPIRED" : estado, planId: AdminEvJSON.texto(plan, "id"),
                plan: AdminEvJSON.texto(plan, "name"), vence: AdminEvJSON.texto(m, "expiresAt"),
                puedeRenovar: AdminEvJSON.booleano(m, "canRenew", siFalta: false))
        }
        let pendientes: [MembresiaPendiente] = AdminEvJSON.lista(raiz, "pending").compactMap { (c: [String: Any]) -> MembresiaPendiente? in
            let id: String = AdminEvJSON.texto(c, "publicId")
            guard !id.isEmpty else { return nil }
            let plan: String = AdminEvJSON.texto(c, "planName")
            return MembresiaPendiente(publicId: id, plan: plan.isEmpty ? "Membresía" : plan, vence: AdminEvJSON.texto(c, "expiresAt"))
        }
        return MisMembresias(membresias: propias, pendientes: pendientes)
    }

    /// `POST memberships/checkout` y `GET memberships/checkout/:publicId` (el segundo no trae la dirección del banco).
    static func compra(_ datos: Data) throws -> CompraAbono {
        let c: CompraAbono = try JSONDecoder().decode(CompraAbono.self, from: datos)
        let plan: String = AdminEvJSON.texto(AdminEvJSON.objeto(datos), "planName")
        return CompraAbono(
            publicId: c.publicId, estado: c.estado, nombre: plan.isEmpty ? "Membresía" : plan, cantidad: 1, monto: c.monto, moneda: c.moneda,
            metodo: c.metodo, venceEn: c.venceEn, completadaEn: c.completadaEn, redirectUrl: c.redirectUrl, referencia: c.referencia,
            clabe: c.clabe, concepto: c.concepto, demo: c.demo)
    }

    // MARK: Reglas de pantalla

    /// «Al mes», «Al año», «Por temporada».
    static func cadaCuanto(_ periodo: String) -> String {
        switch periodo {
        case "MONTHLY": return "Al mes"
        case "SEASON": return "Por temporada"
        default: return "Al año"
        }
    }

    static func propia(_ plan: PlanDeMembresia, _ mias: MisMembresias?) -> MembresiaPropia? {
        mias?.membresias.first(where: { (m: MembresiaPropia) -> Bool in m.planId == plan.id })
    }

    /// Lo mismo que hace valer el API al comprar: cancelada, vigente, por renovar o sin cupo (quien ya está dentro no ocupa otro lugar).
    static func situacion(_ plan: PlanDeMembresia, _ mias: MisMembresias?) -> SituacionDePlan {
        let mia: MembresiaPropia? = propia(plan, mias)
        if let mia {
            if mia.estado == "CANCELLED" { return .cancelada }
            if mia.activa { return mia.puedeRenovar ? .porRenovar : .vigente }
        }
        if plan.sinCupo { return .sinCupo }
        return mia == nil ? .disponible : .porRenovar
    }

    /// «Al año», y si ya la tienes, hasta cuándo: «Al año · vence el 12 dic 2027».
    static func linea(_ plan: PlanDeMembresia, _ mias: MisMembresias?) -> String {
        let cada: String = cadaCuanto(plan.periodo)
        guard let mia = propia(plan, mias), mia.estado != "CANCELLED", let fecha = Abonos.fechaDeCompra(mia.vence) else { return cada }
        return "\(cada) · \(mia.activa ? "vence" : "venció") el \(fecha)"
    }

    /// El plan elegido al abrir: el que se tocó si sigue ahí, el primero que se puede pagar o el primero de la lista.
    static func elegido(_ planes: [PlanDeMembresia], id: String?, _ mias: MisMembresias?) -> PlanDeMembresia? {
        if let tocado = planes.first(where: { (p: PlanDeMembresia) -> Bool in p.id == id }) { return tocado }
        return planes.first(where: { (p: PlanDeMembresia) -> Bool in situacion(p, mias).sePuedePagar }) ?? planes.first
    }

    /// Las que ya no salen entre los planes a la venta: se enseñan aparte para que su dueño no las pierda de vista.
    static func fueraDeVenta(_ planes: [PlanDeMembresia], _ mias: MisMembresias?) -> [MembresiaPropia] {
        let ids: Set<String> = Set(planes.map { (p: PlanDeMembresia) -> String in p.id })
        return (mias?.membresias ?? []).filter { (m: MembresiaPropia) -> Bool in !ids.contains(m.planId) }
    }

    /// El ícono 3D de un beneficio según lo que dicen su tipo y su nombre; sin pista, el pase.
    static func icono(tipo: String, nombre: String) -> String {
        let t: String = "\(tipo) \(nombre)".folding(options: [.diacriticInsensitive, .caseInsensitive], locale: Locale(identifier: "es_MX"))
            .lowercased()
        func dice(_ palabras: [String]) -> Bool { palabras.contains(where: { (p: String) -> Bool in t.contains(p) }) }
        if dice(["preventa", "presale", "early", "anticip"]) { return "recordatorios" }
        if dice(["descuent", "discount", "%"]) { return "cupones" }
        if dice(["fila", "acceso", "access", "entrada", "puerta"]) { return "puerta" }
        if dice(["regalo", "cortesia", "gift", "mercan", "merch"]) { return "cortesia" }
        if dice(["reembols", "cambio", "refund"]) { return "reembolsos" }
        return "abonos"
    }

    /// Lo que va debajo del beneficio: su descripción y cuántas veces se usa, si hay límite.
    static func detalle(_ b: BeneficioDePlan) -> String {
        var partes: [String] = b.descripcion.isEmpty ? [] : [b.descripcion]
        if let n = b.limite { partes.append(n == 1 ? "1 uso" : "\(n) usos") }
        return partes.joined(separator: " · ")
    }

    /// La frase que explica cómo va el pago, según estado y método.
    static func mensajeDePago(_ compra: CompraAbono) -> String {
        switch compra.estado {
        case .pagada: return "Listo, tu membresía ya está activa."
        case .rechazada: return "El banco rechazó el pago. No se hizo ningún cargo."
        case .enDevolucion:
            return "El cobro entró pero no pudimos activar la membresía (el plan se llenó o cambió). "
                + "Te devolvemos el dinero; te escribimos por correo."
        case .cerrada: return "Este pago ya no está activo. Si todavía quieres la membresía, compra de nuevo."
        case .pendiente:
            switch compra.metodo.uppercased() {
            case "SPEI":
                return "Transfiere el importe exacto desde la app de tu banco con esta CLABE y concepto. "
                    + "La membresía se activa sola cuando el banco acredita el pago."
            case "OXXO":
                return "Paga el importe exacto en cualquier OXXO con esta referencia. "
                    + "La membresía se activa sola cuando se acredita el pago."
            default:
                return "Esperando la confirmación del banco. No vuelvas a pagar: en cuanto llegue te avisamos aquí."
            }
        }
    }
}

// MARK: Llamadas

extension ApiComprador {
    func planesDeMembresia(slug: String) async throws -> [PlanDeMembresia] {
        let datos: Data = try await api.get("memberships/public/\(Self.segmento(slug))/plans", auth: false)
        guard let planes = Membresias.planes(datos) else { throw CocoaError(.coderInvalidValue) }
        return planes
    }

    func misMembresias() async throws -> MisMembresias {
        Membresias.mias(try await api.get("memberships/mine"))
    }

    func comprarMembresia(planId: String, metodo: String) async throws -> CompraAbono {
        let cuerpo: [String: Any] = ["planId": planId, "paymentMethod": metodo]
        return try Membresias.compra(try await api.post("memberships/checkout", json: cuerpo))
    }

    func compraDeMembresia(publicId: String) async throws -> CompraAbono {
        try Membresias.compra(try await api.get("memberships/checkout/\(Self.segmento(publicId))"))
    }

    /// Solo existe en modo demo; fuera de demo el API responde 404.
    func simularPagoDeMembresia(publicId: String) async throws {
        _ = try await api.post("memberships/checkout/\(Self.segmento(publicId))/demo-confirm", json: [:])
    }
}
