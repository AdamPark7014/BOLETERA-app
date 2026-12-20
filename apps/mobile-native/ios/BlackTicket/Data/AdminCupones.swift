import Foundation
import Observation

// Cupones del evento (M2): las «campañas» del API (`campaign-execution.controller.ts`).
//  - GET  campaigns/list/:eventId                 -> lista (arreglo) tal como queda en el evento.
//  - POST campaigns/create/:organizationId/:eventId -> crea en BORRADOR; las de preventa traen sus códigos.
//  - POST campaigns/:id/publish | pause | resume | end
//  - GET  campaigns/:id/analytics                 -> `{ stats: { allocation, redeemed, remaining, redemptionRate } }`
//  - GET  campaigns/:id/codes/export              -> CSV con los códigos (solo preventa).
// Estados: DRAFT, ACTIVE, PAUSED, ENDED. El descuento es porcentaje o importe fijo en pesos.

// MARK: Modelos

enum AdminCuponTipo: Equatable {
    case preventa
    case anticipado
    case lealtad
    case otro(String)

    init(servidor: String?) {
        switch (servidor ?? "").lowercased() {
        case "presale": self = .preventa
        case "early_bird": self = .anticipado
        case "loyalty": self = .lealtad
        case let otro: self = .otro(otro)
        }
    }

    var clave: String {
        switch self {
        case .preventa: return "presale"
        case .anticipado: return "early_bird"
        case .lealtad: return "loyalty"
        case .otro(let valor): return valor
        }
    }

    var titulo: String {
        switch self {
        case .preventa: return "Preventa con códigos"
        case .anticipado: return "Precio anticipado"
        case .lealtad: return "Lealtad"
        case .otro: return "Campaña"
        }
    }

    /// Las dos que se crean desde la app.
    static let creables: [AdminCuponTipo] = [.preventa, .anticipado]
}

enum AdminCuponEstado: Equatable {
    case borrador
    case activo
    case enPausa
    case terminado
    case otro

    init(servidor: String?) {
        switch (servidor ?? "").uppercased() {
        case "DRAFT": self = .borrador
        case "ACTIVE": self = .activo
        case "PAUSED": self = .enPausa
        case "ENDED": self = .terminado
        default: self = .otro
        }
    }

    var titulo: String {
        switch self {
        case .borrador: return "Borrador"
        case .activo: return "Activo"
        case .enPausa: return "En pausa"
        case .terminado: return "Terminado"
        case .otro: return "—"
        }
    }

    var tono: AdminTono {
        switch self {
        case .activo: return .exito
        case .enPausa: return .aviso
        case .borrador, .terminado, .otro: return .neutro
        }
    }
}

/// Lo que se le puede hacer a un cupón según su estado.
enum AdminCuponAccion: String, Equatable {
    case publicar = "publish"
    case pausar = "pause"
    case reanudar = "resume"
    case terminar = "end"

    var titulo: String {
        switch self {
        case .publicar: return "Publicar"
        case .pausar: return "Pausar"
        case .reanudar: return "Reanudar"
        case .terminar: return "Terminar"
        }
    }

    var icono: String {
        switch self {
        case .publicar: return "ph_paper_plane_tilt"
        case .pausar: return "ph_hourglass"
        case .reanudar: return "ph_arrow_clockwise"
        case .terminar: return "ph_prohibit"
        }
    }

    /// Terminar no se deshace: pide confirmación.
    var pideConfirmacion: Bool { self == .terminar }
}

struct AdminCupon: Identifiable, Equatable {
    let id: String
    let nombre: String
    let tipo: AdminCuponTipo
    let estado: AdminCuponEstado
    let empieza: String?
    let termina: String?
    /// Cupos de la campaña (0 a 100).
    let cupo: Int
    let porPersona: Int
    let esPorcentaje: Bool
    let descuento: Double
    let canjeados: Int
    /// Cuántos códigos trae (solo preventa).
    let codigos: Int
}

extension AdminCupon: Decodable {
    init(from decoder: Decoder) throws {
        let c = try decoder.contenedorDinamico()
        let nombre: String = c.texto("name") ?? "Cupón"
        self.id = c.texto("id") ?? nombre
        self.nombre = nombre
        self.tipo = AdminCuponTipo(servidor: c.texto("type"))
        self.estado = AdminCuponEstado(servidor: c.texto("status"))
        self.empieza = c.texto("startsAt")
        self.termina = c.texto("endsAt")
        self.cupo = c.entero("allocation") ?? 0
        self.porPersona = max(1, c.entero("quantityPerUser") ?? 1)
        self.esPorcentaje = (c.texto("discountType") ?? "percentage").lowercased() != "fixed"
        self.descuento = c.numero("discountValue") ?? 0
        self.canjeados = c.entero("redeemed") ?? 0
        let codigos: [String] = c.lista("codes", de: String.self)
        self.codigos = codigos.count
    }
}

/// La lista llega como arreglo; si algún día llega dentro de `{ campaigns: [...] }` también se lee.
struct AdminCuponesLista: Decodable, Equatable {
    let cupones: [AdminCupon]

    init(from decoder: Decoder) throws {
        if var arreglo = try? decoder.unkeyedContainer() {
            var salida: [AdminCupon] = []
            while !arreglo.isAtEnd {
                if let cupon = try? arreglo.decode(AdminCupon.self) {
                    salida.append(cupon)
                } else {
                    _ = try? arreglo.decode(AdminCuponIgnorado.self)
                }
            }
            self.cupones = salida
            return
        }
        let c = try decoder.contenedorDinamico()
        self.cupones = c.lista("campaigns", de: AdminCupon.self)
    }
}

private struct AdminCuponIgnorado: Decodable {
    init(from decoder: Decoder) throws {}
}

/// `GET campaigns/:id/analytics`.
struct AdminCuponAnalitica: Equatable {
    let cupo: Int
    let canjeados: Int
    let quedan: Int
    /// 0 a 100.
    let porcentajeCanjeado: Double
}

extension AdminCuponAnalitica: Decodable {
    init(from decoder: Decoder) throws {
        let c = try decoder.contenedorDinamico()
        let s = try? c.nestedContainer(keyedBy: ClaveDinamica.self, forKey: ClaveDinamica("stats"))
        self.cupo = s?.entero("allocation") ?? 0
        self.canjeados = s?.entero("redeemed") ?? 0
        self.quedan = s?.entero("remaining") ?? 0
        let tasa: Double = s?.numero("redemptionRate") ?? 0
        // El API puede mandar 0 a 1 o 0 a 100: hasta 1 se toma como fracción.
        self.porcentajeCanjeado = tasa <= 1 ? tasa * 100 : tasa
    }
}

// MARK: Borrador y reglas

/// Lo que se escribe al crear un cupón.
struct AdminCuponBorrador: Equatable {
    var nombre: String = ""
    var tipo: AdminCuponTipo = .preventa
    var empieza: Date = Date()
    var termina: Date = Date().addingTimeInterval(7 * 24 * 3600)
    var cupo: Int = 50
    var porPersona: Int = 2
    var esPorcentaje: Bool = true
    var valor: Double = 10
}

enum AdminCuponesCalculo {
    static func rutaLista(_ eventoId: String) -> String { "campaigns/list/\(PromotorRutas.segmento(eventoId))" }

    static func rutaCrear(organizacionId: String, eventoId: String) -> String {
        "campaigns/create/\(PromotorRutas.segmento(organizacionId))/\(PromotorRutas.segmento(eventoId))"
    }

    static func rutaAccion(_ cuponId: String, _ accion: AdminCuponAccion) -> String {
        "campaigns/\(PromotorRutas.segmento(cuponId))/\(accion.rawValue)"
    }

    static func rutaAnalitica(_ cuponId: String) -> String { "campaigns/\(PromotorRutas.segmento(cuponId))/analytics" }
    static func rutaCodigos(_ cuponId: String) -> String { "campaigns/\(PromotorRutas.segmento(cuponId))/codes/export" }

    static let cupoMaximo = 100

    /// Quién crea y cambia cupones; el API lo vuelve a revisar. El promotor no: `campaigns/*` no es de su portal (solo
    /// entra a `promoter/*`) y le daría 403.
    static func puedeAdministrar(rol: String?) -> Bool {
        let r: String = (rol ?? "").uppercased()
        return r == "ADMIN" || r == "SUPER_ADMIN"
    }

    /// Los pasos que caben en cada estado.
    static func acciones(_ estado: AdminCuponEstado) -> [AdminCuponAccion] {
        switch estado {
        case .borrador: return [.publicar]
        case .activo: return [.pausar, .terminar]
        case .enPausa: return [.reanudar, .terminar]
        case .terminado, .otro: return []
        }
    }

    /// Lo primero que falla, en palabras de la persona; `nil` si se puede crear.
    static func problema(_ b: AdminCuponBorrador) -> String? {
        if b.nombre.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return "Ponle un nombre al cupón." }
        if b.termina <= b.empieza { return "La fecha final tiene que ser después de la inicial." }
        if b.cupo < 1 || b.cupo > cupoMaximo { return "Los cupos van de 1 a \(cupoMaximo)." }
        if b.porPersona < 1 { return "Cada persona puede usar al menos 1." }
        if !b.valor.isFinite || b.valor <= 0 { return "El descuento tiene que ser mayor a cero." }
        if b.esPorcentaje && b.valor > 100 { return "Un porcentaje no puede pasar de 100." }
        return nil
    }

    static func cuerpo(_ b: AdminCuponBorrador) -> [String: Any] {
        [
            "name": b.nombre.trimmingCharacters(in: .whitespacesAndNewlines),
            "type": b.tipo.clave,
            "startsAt": Formato.iso(b.empieza),
            "endsAt": Formato.iso(b.termina),
            "allocation": b.cupo,
            "quantityPerUser": b.porPersona,
            "discountType": b.esPorcentaje ? "percentage" : "fixed",
            "discountValue": b.valor,
        ]
    }

    /// «20 % de descuento» o «$100 de descuento».
    static func descuentoTexto(_ c: AdminCupon) -> String {
        if c.esPorcentaje {
            let n: Double = c.descuento
            let texto: String = n.rounded() == n ? String(Int(n)) : String(format: "%.1f", locale: Formato.idioma, n)
            return "\(texto) % de descuento"
        }
        return "\(Formato.pesos(c.descuento)) de descuento"
    }

    /// «Del 20 dic al 27 dic».
    static func vigenciaTexto(_ c: AdminCupon) -> String {
        let desde: String = PromotorEstadoCuentaCalculo.fechaCorta(c.empieza)
        let hasta: String = PromotorEstadoCuentaCalculo.fechaCorta(c.termina)
        if desde.isEmpty && hasta.isEmpty { return "" }
        if hasta.isEmpty { return "Desde el \(desde)" }
        if desde.isEmpty { return "Hasta el \(hasta)" }
        return "Del \(desde) al \(hasta)"
    }

    /// «12 canjeados de 50».
    static func canjesTexto(_ c: AdminCupon) -> String {
        "\(Formato.entero(c.canjeados)) canjeados de \(Formato.entero(c.cupo))"
    }

    /// Las que siguen vivas primero (activas, en pausa, borrador) y las terminadas al final.
    static func ordenar(_ lista: [AdminCupon]) -> [AdminCupon] {
        func peso(_ c: AdminCupon) -> Int {
            switch c.estado {
            case .activo: return 0
            case .enPausa: return 1
            case .borrador: return 2
            case .otro: return 3
            case .terminado: return 4
            }
        }
        let numeradas: [(Int, AdminCupon)] = Array(lista.enumerated()).map { (par: (offset: Int, element: AdminCupon)) -> (Int, AdminCupon) in
            (par.offset, par.element)
        }
        let ordenadas: [(Int, AdminCupon)] = numeradas.sorted { (a: (Int, AdminCupon), b: (Int, AdminCupon)) -> Bool in
            let pa: Int = peso(a.1)
            let pb: Int = peso(b.1)
            if pa != pb { return pa < pb }
            return a.0 < b.0
        }
        return ordenadas.map { (par: (Int, AdminCupon)) -> AdminCupon in par.1 }
    }
}

// MARK: Modelo

@MainActor
@Observable
final class AdminCuponesModelo {
    var pantalla = AdminPantallaEstado<[AdminCupon]>()
    /// El cupón al que se le está haciendo algo (no hay doble toque).
    private(set) var enCurso: String?
    private(set) var creando = false
    var mensaje: MensajeHoja?
    /// Los códigos de una preventa, ya en un archivo temporal para compartir.
    var archivo: PromotorArchivoListo?

    func cargar(api: ApiClient, eventoId: String) async {
        pantalla.empezar()
        do {
            let datos = try await api.get(AdminCuponesCalculo.rutaLista(eventoId), como: AdminCuponesLista.self)
            pantalla.exito(AdminCuponesCalculo.ordenar(datos.cupones))
        } catch {
            if esCancelacion(error) { return }
            pantalla.fallo(error)
        }
    }

    func cambiar(api: ApiClient, eventoId: String, cupon: AdminCupon, accion: AdminCuponAccion) async {
        guard enCurso == nil else { return }
        enCurso = cupon.id
        defer { enCurso = nil }
        do {
            _ = try await api.post(AdminCuponesCalculo.rutaAccion(cupon.id, accion))
            Haptica.exito()
            await cargar(api: api, eventoId: eventoId)
        } catch {
            if esCancelacion(error) { return }
            Haptica.error()
            mensaje = MensajeHoja.error(AdminErrores.mensaje(error), titulo: "No se pudo \(accion.titulo.lowercased())")
        }
    }

    /// Crea el cupón en borrador. `true` si quedó creado (la hoja se cierra).
    func crear(api: ApiClient, organizacionId: String, eventoId: String, borrador: AdminCuponBorrador) async -> Bool {
        guard !creando else { return false }
        if let problema = AdminCuponesCalculo.problema(borrador) {
            mensaje = MensajeHoja.error(problema, titulo: "Revisa el cupón")
            return false
        }
        creando = true
        defer { creando = false }
        do {
            let ruta: String = AdminCuponesCalculo.rutaCrear(organizacionId: organizacionId, eventoId: eventoId)
            _ = try await api.post(ruta, json: AdminCuponesCalculo.cuerpo(borrador))
            Haptica.exito()
            await cargar(api: api, eventoId: eventoId)
            return true
        } catch {
            if esCancelacion(error) { return false }
            Haptica.error()
            mensaje = MensajeHoja.error(AdminErrores.mensaje(error), titulo: "No se pudo crear el cupón")
            return false
        }
    }

    /// Baja los códigos de una preventa a un archivo temporal para compartirlo.
    func prepararCodigos(api: ApiClient, cupon: AdminCupon, eventoSlug: String?) async {
        guard enCurso == nil else { return }
        enCurso = cupon.id
        defer { enCurso = nil }
        do {
            let datos = try await api.get(AdminCuponesCalculo.rutaCodigos(cupon.id))
            let nombre: String = "codigos-\(PromotorArchivos.limpiarSlug(cupon.nombre))-\(PromotorArchivos.diaMexico(Date())).csv"
            let url = try PromotorArchivos.escribirTemporal(datos, nombre: nombre)
            Haptica.exito()
            PromotorArchivos.borrarDespues(url, segundos: 600)
            archivo = PromotorArchivoListo(url: url, nombre: url.lastPathComponent)
        } catch {
            if esCancelacion(error) { return }
            Haptica.error()
            let texto: String = (error as? PromotorArchivoError)?.mensaje ?? AdminErrores.mensaje(error)
            mensaje = MensajeHoja.error(texto, titulo: "No se pudo preparar los códigos")
        }
    }
}

/// El avance de un cupón: se pide solo al abrirlo.
@MainActor
@Observable
final class AdminCuponAnaliticaModelo {
    var pantalla = AdminPantallaEstado<AdminCuponAnalitica>()

    func cargar(api: ApiClient, cuponId: String) async {
        pantalla.empezar()
        do {
            let datos = try await api.get(AdminCuponesCalculo.rutaAnalitica(cuponId), como: AdminCuponAnalitica.self)
            pantalla.exito(datos)
        } catch {
            if esCancelacion(error) { return }
            pantalla.fallo(error)
        }
    }
}
