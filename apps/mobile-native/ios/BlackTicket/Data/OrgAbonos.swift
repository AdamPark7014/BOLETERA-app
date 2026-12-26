import Foundation

// Abonos (pases de temporada) y membresías, del lado de quien organiza. Gemelo de `AdminAbonos.kt` de Android. El servidor casi no revisa al
// crear, así que la app lo revisa antes. `eventIds` REEMPLAZA todas las funciones del abono.

struct OrgFuncion: Equatable, Identifiable {
    let id: String
    let titulo: String
    let empieza: String?
}

struct OrgAbono: Equatable, Identifiable {
    let id: String
    let nombre: String
    let slug: String
    let descripcion: String
    let temporada: String
    let empieza: String?
    let termina: String?
    let precio: Double
    let cupo: Int
    let vendidos: Int
    let activo: Bool
    let funciones: [OrgFuncion]

    var avance: Double { cupo <= 0 ? 0 : min(max(Double(vendidos) / Double(cupo), 0), 1) }
    var agotado: Bool { cupo > 0 && vendidos >= cupo }
    var estado: String { activo ? (agotado ? "Agotado" : "A la venta") : "Pausado" }
    var enVenta: Bool { activo && !agotado }
}

struct OrgAbonoEscrito: Equatable {
    var nombre = ""
    var temporada = ""
    var descripcion = ""
    var precio = ""
    var cupo = "100"
    /// «AAAA-MM-DDTHH:mm» en la hora de Ciudad de México.
    var empieza = ""
    var termina = ""
    var eventos: Set<String> = []

    init() {}

    init(_ a: OrgAbono?) {
        guard let a else { return }
        nombre = a.nombre
        temporada = a.temporada
        descripcion = a.descripcion
        precio = OrgAbonos.precioEscrito(a.precio)
        cupo = String(a.cupo)
        empieza = AdminEvFecha.deIsoUtc(a.empieza, zonaId: nil) ?? ""
        termina = AdminEvFecha.deIsoUtc(a.termina, zonaId: nil) ?? ""
        eventos = Set(a.funciones.map { (f: OrgFuncion) -> String in f.id })
    }
}

enum OrgAbonos {
    static let precioMaximo: Double = 10_000_000

    /// 1500.0 → «1500»; 99.5 → «99.5».
    static func precioEscrito(_ v: Double) -> String { v == v.rounded() ? String(Int(v)) : String(v) }

    static func lista(_ datos: Data) throws -> [OrgAbono] {
        try OrgLectura.filas(datos).compactMap { (p: [String: Any]) -> OrgAbono? in
            let id: String = AdminEvJSON.texto(p, "id")
            if id.isEmpty { return nil }
            let funciones: [OrgFuncion] = AdminEvJSON.lista(p, "events").compactMap { (e: [String: Any]) -> OrgFuncion? in
                guard let ev = AdminEvJSON.objeto(e, "event") else { return nil }
                let suyo: String = AdminEvJSON.texto(ev, "id")
                return OrgFuncion(
                    id: suyo.isEmpty ? AdminEvJSON.texto(e, "eventId") : suyo, titulo: AdminEvJSON.texto(ev, "title"),
                    empieza: OrgLectura.siHay(AdminEvJSON.texto(ev, "startsAt")))
            }
            return OrgAbono(
                id: id, nombre: AdminEvJSON.texto(p, "name"), slug: AdminEvJSON.texto(p, "slug"), descripcion: AdminEvJSON.texto(p, "description"),
                temporada: AdminEvJSON.texto(p, "seasonLabel"), empieza: OrgLectura.siHay(AdminEvJSON.texto(p, "startsAt")),
                termina: OrgLectura.siHay(AdminEvJSON.texto(p, "endsAt")), precio: AdminEvJSON.dinero(p, "price"),
                cupo: AdminEvJSON.entero(p, "maxQuantity") ?? 0, vendidos: AdminEvJSON.entero(p, "soldQuantity") ?? 0,
                activo: AdminEvJSON.booleano(p, "active", siFalta: true), funciones: funciones)
        }
    }

    static func faltaDelPrecio(_ texto: String) -> String? {
        guard let p = MiOrganizacion.numero(texto), p > 0 else { return "Escribe el precio, mayor a 0." }
        if p > precioMaximo { return "Es demasiado alto." }
        if (p * 100).rounded() / 100 != p { return "Solo dos decimales." }
        return nil
    }

    /// El enlace sale del nombre y no se puede repetir: con uno repetido el servidor falla.
    static func faltaDelNombre(_ nombre: String, slugs: [String], repetido: String) -> String? {
        let slug: String = MiOrganizacion.slug(nombre)
        if slug.isEmpty { return "Usa letras o números en el nombre." }
        return slugs.contains(slug) ? repetido : nil
    }

    static func faltas(_ f: OrgAbonoEscrito, existentes: [OrgAbono], editando: OrgAbono?) -> [String: String] {
        var e: [String: String] = [:]
        let nombre: String = MiOrganizacion.limpio(f.nombre)
        if nombre.count < 3 {
            e["nombre"] = "Pon un nombre de al menos 3 letras."
        } else if nombre.count > 120 {
            e["nombre"] = "Cabe en 120 letras."
        } else if editando == nil {
            e["nombre"] = faltaDelNombre(
                nombre, slugs: existentes.map { (a: OrgAbono) -> String in a.slug }, repetido: "Ya hay un abono con un nombre muy parecido.")
        }
        let temporada: String = MiOrganizacion.limpio(f.temporada)
        if temporada.isEmpty { e["temporada"] = "Escribe la temporada, por ejemplo «2027»." }
        if temporada.count > 60 { e["temporada"] = "Cabe en 60 letras." }
        if MiOrganizacion.limpio(f.descripcion).count > 1000 { e["descripcion"] = "Cabe en 1,000 letras." }
        e["precio"] = faltaDelPrecio(f.precio)
        let vendidos: Int = editando?.vendidos ?? 0
        if let cupo = Int(MiOrganizacion.limpio(f.cupo)), (1...1_000_000).contains(cupo) {
            if cupo < vendidos { e["cupo"] = "Ya se vendieron \(vendidos): el cupo no puede quedar abajo." }
        } else {
            e["cupo"] = "Escribe cuántos abonos se venden."
        }
        let ini: Bool = AdminEvFecha.esValida(f.empieza)
        let fin: Bool = AdminEvFecha.esValida(f.termina)
        if !ini { e["empieza"] = "Elige cuándo empieza." }
        if !fin { e["termina"] = "Elige cuándo termina." }
        if ini && fin && f.termina <= f.empieza { e["termina"] = "Tiene que terminar después de empezar." }
        return e
    }

    private static func instante(_ texto: String) -> String? { AdminEvFecha.aIsoUtc(texto, zonaId: nil) }

    static func cuerpoNuevo(_ f: OrgAbonoEscrito) -> [String: Any] {
        var o: [String: Any] = [
            "name": MiOrganizacion.limpio(f.nombre), "slug": MiOrganizacion.slug(f.nombre), "seasonLabel": MiOrganizacion.limpio(f.temporada),
            "startsAt": AdminEvJSON.valor(instante(f.empieza)), "endsAt": AdminEvJSON.valor(instante(f.termina)),
            "price": MiOrganizacion.numero(f.precio) ?? 0, "maxQuantity": Int(MiOrganizacion.limpio(f.cupo)) ?? 0,
        ]
        let descripcion: String = MiOrganizacion.limpio(f.descripcion)
        if !descripcion.isEmpty { o["description"] = descripcion }
        if !f.eventos.isEmpty { o["eventIds"] = f.eventos.sorted() }
        return o
    }

    /// Solo lo que cambió; el enlace no se cambia desde aquí. `nil` = nada que mandar.
    static func cuerpoEditado(_ a: OrgAbono, _ f: OrgAbonoEscrito) -> [String: Any]? {
        let antes = OrgAbonoEscrito(a)
        var o: [String: Any] = [:]
        if MiOrganizacion.limpio(f.nombre) != a.nombre { o["name"] = MiOrganizacion.limpio(f.nombre) }
        if MiOrganizacion.limpio(f.temporada) != a.temporada { o["seasonLabel"] = MiOrganizacion.limpio(f.temporada) }
        if MiOrganizacion.limpio(f.descripcion) != a.descripcion { o["description"] = MiOrganizacion.limpio(f.descripcion) }
        if let precio = MiOrganizacion.numero(f.precio), precio != a.precio { o["price"] = precio }
        if let cupo = Int(MiOrganizacion.limpio(f.cupo)), cupo != a.cupo { o["maxQuantity"] = cupo }
        if f.empieza != antes.empieza, let i = instante(f.empieza) { o["startsAt"] = i }
        if f.termina != antes.termina, let t = instante(f.termina) { o["endsAt"] = t }
        if f.eventos != antes.eventos { o["eventIds"] = f.eventos.sorted() }
        return o.isEmpty ? nil : o
    }

    /// Un abono con ventas no se cambia a ciegas.
    static func aviso(_ a: OrgAbono, _ cuerpo: [String: Any]) -> String? {
        if a.vendidos == 0 { return nil }
        if cuerpo["eventIds"] != nil || cuerpo["startsAt"] != nil || cuerpo["endsAt"] != nil {
            return "Ya se vendieron \(a.vendidos): cambiar las funciones o las fechas cambia lo que compraron."
        }
        return cuerpo["price"] == nil ? nil : "Ya se vendieron \(a.vendidos): el precio nuevo vale solo para lo que se venda desde ahora."
    }

    /// Lo que se puede marcar: los eventos que siguen y, además, los que el abono ya traía (para poder quitarlos aunque ya pasaron).
    static func opciones(_ eventos: [AdminEvento], _ a: OrgAbono?, ahora: Date) -> [OrgFuncion] {
        let siguen: [OrgFuncion] = AdminEventosLogica.visibles(eventos, proximos: true, texto: "", ahora: ahora)
            .map { (e: AdminEvento) -> OrgFuncion in OrgFuncion(id: e.id, titulo: e.titulo, empieza: e.inicia) }
        let ids: Set<String> = Set(siguen.map { (f: OrgFuncion) -> String in f.id })
        return siguen + (a?.funciones ?? []).filter { (f: OrgFuncion) -> Bool in !ids.contains(f.id) }
    }
}

// MARK: Membresías

enum OrgPeriodo: String, CaseIterable, Identifiable {
    case mensual = "MONTHLY"
    case anual = "ANNUAL"
    case temporada = "SEASON"

    var id: String { rawValue }

    var etiqueta: String {
        switch self {
        case .mensual: return "Mensual"
        case .anual: return "Anual"
        case .temporada: return "Temporada"
        }
    }
}

struct OrgPlan: Equatable, Identifiable {
    let id: String
    let nombre: String
    let slug: String
    let nivel: String
    let precio: Double
    let periodo: String
    let activo: Bool
    let socios: Int
    let cupo: Int?
    let beneficios: Int

    var lleno: Bool { cupo.map { (c: Int) -> Bool in socios >= c } ?? false }
    var estado: String { activo ? (lleno ? "Lleno" : "Abierto") : "Inactivo" }
    var disponible: Bool { activo && !lleno }
    var cadaCuanto: String { OrgPeriodo(rawValue: periodo.uppercased())?.etiqueta ?? periodo }

    var gente: String {
        let deCuantos: String = cupo.map { (c: Int) -> String in " de \(Formato.entero(c))" } ?? ""
        let conBeneficios: String = beneficios > 0 ? " · " + MiOrganizacion.cuantos(beneficios, "beneficio", "beneficios") : ""
        return MiOrganizacion.cuantos(socios, "socio", "socios") + deCuantos + conBeneficios
    }
}

struct OrgCifrasDeSocios: Equatable {
    let activos: Int
    let renovacion: Double?
    let ingresos: Double
    let alMes: Double
}

struct OrgPlanEscrito: Equatable {
    var nombre = ""
    var nivel = ""
    var precio = ""
    var periodo: OrgPeriodo = .anual
    var descripcion = ""
    var cupo = ""
}

enum OrgPlanes {
    static func lista(_ datos: Data) throws -> [OrgPlan] {
        try OrgLectura.filas(datos).compactMap { (p: [String: Any]) -> OrgPlan? in
            let id: String = AdminEvJSON.texto(p, "id")
            if id.isEmpty { return nil }
            return OrgPlan(
                id: id, nombre: AdminEvJSON.texto(p, "name"), slug: AdminEvJSON.texto(p, "slug"), nivel: AdminEvJSON.texto(p, "tier"),
                precio: AdminEvJSON.dinero(p, "price"), periodo: AdminEvJSON.texto(p, "billingPeriod"),
                activo: AdminEvJSON.booleano(p, "active", siFalta: true), socios: AdminEvJSON.entero(p, "memberCount") ?? 0,
                cupo: AdminEvJSON.entero(p, "maxMembers"), beneficios: AdminEvJSON.entero(p, "benefitCount") ?? 0)
        }
    }

    static func cifras(_ datos: Data) throws -> OrgCifrasDeSocios {
        let o: [String: Any] = try OrgLectura.objeto(datos)
        return OrgCifrasDeSocios(
            activos: AdminEvJSON.entero(o, "activeMembers") ?? 0, renovacion: AdminEvJSON.numero(o, "renewalRate"),
            ingresos: AdminEvJSON.dinero(o, "revenue"), alMes: AdminEvJSON.dinero(o, "mrr"))
    }

    /// 0.8125 → «81 %»; sin dato → «—».
    static func porcentaje(_ fraccion: Double?) -> String {
        guard let fraccion else { return "—" }
        return "\(Int((fraccion * 100).rounded())) %"
    }

    static func faltas(_ f: OrgPlanEscrito, existentes: [OrgPlan]) -> [String: String] {
        var e: [String: String] = [:]
        let nombre: String = MiOrganizacion.limpio(f.nombre)
        if nombre.isEmpty {
            e["nombre"] = "Pon el nombre del plan."
        } else if nombre.count > 120 {
            e["nombre"] = "Cabe en 120 letras."
        } else {
            e["nombre"] = OrgAbonos.faltaDelNombre(
                nombre, slugs: existentes.map { (p: OrgPlan) -> String in p.slug }, repetido: "Ya hay un plan con un nombre muy parecido.")
        }
        if MiOrganizacion.limpio(f.nivel).count > 60 { e["nivel"] = "Cabe en 60 letras." }
        e["precio"] = OrgAbonos.faltaDelPrecio(f.precio)
        if MiOrganizacion.limpio(f.descripcion).count > 1000 { e["descripcion"] = "Cabe en 1,000 letras." }
        let cupo: String = MiOrganizacion.limpio(f.cupo)
        if !cupo.isEmpty && (Int(cupo) ?? 0) < 1 { e["cupo"] = "De 1 en adelante, o vacío si no hay tope." }
        return e
    }

    static func cuerpo(_ f: OrgPlanEscrito) -> [String: Any] {
        var o: [String: Any] = [
            "name": MiOrganizacion.limpio(f.nombre), "slug": MiOrganizacion.slug(f.nombre), "price": MiOrganizacion.numero(f.precio) ?? 0,
            "billingPeriod": f.periodo.rawValue,
        ]
        let nivel: String = MiOrganizacion.limpio(f.nivel)
        if !nivel.isEmpty { o["tier"] = nivel }
        let descripcion: String = MiOrganizacion.limpio(f.descripcion)
        if !descripcion.isEmpty { o["description"] = descripcion }
        if let cupo = Int(MiOrganizacion.limpio(f.cupo)) { o["maxMembers"] = cupo }
        return o
    }

    /// Se dice antes de confirmar: aquí no se cobra nada.
    static func avisoDeAlta(_ p: OrgPlan) -> String {
        "No se cobra nada: queda registrado que ya pagó \(Formato.precio(p.precio)) por fuera y ese ingreso entra a las cifras."
    }
}
