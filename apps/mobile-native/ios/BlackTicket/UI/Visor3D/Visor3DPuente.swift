import Foundation
import UIKit

// Visor 3D del recinto: el puente entre la app y la página empaquetada (`apps/mobile-native/visor3d`).
//
// Gemelo de `ui/visor3d/Visor3DPuente.kt` de Android: mismo vocabulario, mismos nombres de eventos y de comandos
// (`window.btVisor`). Aquí no hay UIKit ni SwiftUI para probarlo con XCTest sin pantalla (`Visor3DPuenteTests`):
//  - lo que la app manda a la página (`DatosVisor3D` → JSON de «cargar» y los comandos sueltos como texto de JS);
//  - lo que la página contesta (`EventoVisor3D`, leído de un JSON de una línea).

enum ModoVisor3D: String {
    case orbit
    case seat
}

enum CalidadVisor3D: String {
    case alta
    case media
    case baja
}

enum TemaVisor3D: String {
    case noche
    case marfil
}

/// Capa de color del recinto: la de cada zona, o por precio, calidad de vista u ocupación.
enum CapaVisor3D: String {
    case zonas = "off"
    case precio = "price"
    case vista = "view"
    case ocupacion = "occupancy"
}

enum PaletaVisor3D: String {
    case oro
    case categorias
}

/// A dónde se manda la cámara del visor (`btVisor.camara`, puente 1.2).
enum DestinoCamaraVisor3D: String {
    /// La vista general del recinto.
    case recinto
    /// Una zona (hace falta su `id`).
    case zona
    /// Un asiento visto de fuera (hace falta su `id`).
    case asiento
    /// Desde ese asiento, mirando al escenario (hace falta su `id`).
    case vista
}

/// La escena del visor: la de siempre (oscura) o la clara «papel» (`btVisor.escena`).
enum EscenaVisor3D: String {
    case noche
    case papel
}

/// Qué hace tocar el recinto (`btVisor.alTocar`).
enum ToqueVisor3D: String {
    /// Elige la butaca, como siempre.
    case asiento
    /// Avisa la zona de la butaca más cercana al dedo y no elige nada.
    case zona
}

/// El estilo 3D nuevo (realista) del visor y la calidad con la que arranca. Es el ÚNICO lugar donde se enciende o se apaga en iPhone y iPad.
enum Visor3DEstilo {
    /// Interruptor del estilo realista (gradería, butacas con forma, público, luz y escenario). Encendido desde la Ronda 6 del paquete
    /// (`Resources/Visor3D/visor3d.js`, commit c61ef613). Para apagarlo en toda la app (iPhone y iPad) basta cambiarlo a `false`: el visor
    /// vuelve a dibujar como siempre. Sin WebGL, con poca memoria o si se pierde el contexto, el propio visor cae al dibujo de siempre.
    static let realista: Bool = true

    /// Lo que el teléfono le pide a las apps pesadas.
    struct Estado: Equatable {
        /// Ajustes → Accesibilidad → Movimiento → Reducir movimiento.
        var pideMenosMovimiento = false
        /// El teléfono está caliente (`thermalState` serio o crítico).
        var estaCaliente = false
        /// Modo de bajo consumo (ahorro de energía).
        var ahorraEnergia = false

        /// Lo que pide el teléfono ahora mismo.
        @MainActor
        static func actual() -> Estado {
            let termico: ProcessInfo.ThermalState = ProcessInfo.processInfo.thermalState
            return Estado(
                pideMenosMovimiento: UIAccessibility.isReduceMotionEnabled,
                estaCaliente: termico == .serious || termico == .critical,
                ahorraEnergia: ProcessInfo.processInfo.isLowPowerModeEnabled
            )
        }
    }

    /// La calidad con la que arranca el visor: la más baja que ya trae si el teléfono pide menos movimiento, está caliente o ahorra
    /// energía; si no, `base`. El visor además baja solo si ve pocos cuadros por segundo.
    static func calidad(base: CalidadVisor3D = .media, estado: Estado) -> CalidadVisor3D {
        (estado.pideMenosMovimiento || estado.estaCaliente || estado.ahorraEnergia) ? .baja : base
    }

    /// `calidad(base:estado:)` con lo que pide el teléfono ahora mismo.
    @MainActor
    static func calidadActual(base: CalidadVisor3D = .media) -> CalidadVisor3D {
        calidad(base: base, estado: .actual())
    }
}

/// Una zona a la venta (la oferta del API). `zona` es el `zone` de la oferta: se une con el `slug` de la sección.
struct ZonaPrecio3D: Equatable {
    var id: String
    var zona: String
    var nombre: String? = nil
    var precio: Double
    var disponibles: Int? = nil
    /// #RRGGBB; sin color, el visor reparte la paleta por precio.
    var color: String? = nil
}

/// Lo que el visor necesita para dibujar un evento. `seatMapJson` es el `seatMap.snapshotData` del evento TAL CUAL llegó
/// del API (texto): no se vuelve a armar, así un recinto de 17,600 asientos no se copia dos veces.
/// `estadoAsientosJson` es el `statusBySeat` de `GET 3d/events/{id}/interactive` (`{"idAsiento":"sold",…}`).
struct DatosVisor3D {
    var seatMapJson: String
    var estadoAsientosJson: String? = nil
    var zonasPrecio: [ZonaPrecio3D] = []
    var tema: TemaVisor3D = .noche
    var moneda: String = "MXN"
    var calidad: CalidadVisor3D = .media
    var seleccion: [String] = []
    var modo: ModoVisor3D = .orbit
    /// Con `modo = .seat`: desde qué asiento se mira (si falta, el último de `seleccion`).
    var asientoId: String? = nil
    var capa: CapaVisor3D = .zonas
    var paleta: PaletaVisor3D = .oro
    /// Zona a resaltar al abrir: id de oferta, `zone` o id de sección.
    var zonaResaltada: String? = nil
    /// La respuesta COMPLETA de `GET 3d/events/{id}/interactive` (sirve cualquiera de sus dos formas). Si va, manda sobre
    /// `estadoAsientosJson`.
    var interactiveJson: String? = nil
    /// La categoría del evento tal cual la manda la API (`EventCategory`: `MUSIC`, `COMEDY`, `SPORTS`…). Solo la lee el estilo realista
    /// del visor (quién sale en el escenario); con el estilo apagado no cambia nada de lo que se ve. Sin categoría no se manda el campo.
    var categoria: String? = nil
    /// Dibujo realista del recinto (`Visor3DEstilo.realista`). Se manda solo cuando es `true`: sin el campo el visor dibuja como siempre.
    var realista: Bool = false
    /// El título del evento para la pantalla grande del escenario (solo la lee el estilo realista). Sin título no se manda nada.
    var tituloEnPantalla: String? = nil

    /// Arma los datos del visor con lo que la app ya tiene de la compra: la respuesta de `GET discovery/events/{slug}`
    /// (de ahí salen el mapa `seatMap.snapshotData`, las ofertas y la moneda) y, si hay, la de
    /// `GET 3d/events/{id}/interactive`. `nil` si el evento no trae mapa de asientos (no hay nada que dibujar en 3D).
    static func desdeEvento(
        _ eventoJson: String,
        interactiveJson: String? = nil,
        tema: TemaVisor3D = .noche,
        calidad: CalidadVisor3D = .media,
        seleccion: [String] = [],
        modo: ModoVisor3D = .orbit,
        asientoId: String? = nil,
        capa: CapaVisor3D = .zonas,
        zonaResaltada: String? = nil,
        realista: Bool = Visor3DEstilo.realista
    ) -> DatosVisor3D? {
        guard let datos = eventoJson.data(using: .utf8),
              let evento = (try? JSONSerialization.jsonObject(with: datos)) as? [String: Any],
              let mapa = (evento["seatMap"] as? [String: Any])?["snapshotData"] as? [String: Any],
              let mapaDatos = try? JSONSerialization.data(withJSONObject: mapa),
              let mapaJson = String(data: mapaDatos, encoding: .utf8) else { return nil }
        let zonas: [ZonaPrecio3D] = ((evento["offers"] as? [[String: Any]]) ?? []).compactMap { o in
            guard let id = o["id"] as? String, !id.isEmpty else { return nil }
            // El precio que se enseña es el final (con cargos e impuestos) que manda el API; el base solo si no viene.
            let crudo: Any? = o["allInPrice"] is NSNumber ? o["allInPrice"] : o["basePrice"]
            let precio: Double
            if let n = crudo as? NSNumber { precio = n.doubleValue } else if let t = crudo as? String { precio = Double(t) ?? 0 } else { precio = 0 }
            let nombre = (o["name"] as? String).flatMap { $0.isEmpty ? nil : $0 }
            return ZonaPrecio3D(id: id, zona: (o["zone"] as? String) ?? "", nombre: nombre, precio: precio, disponibles: (o["remainingQuantity"] as? NSNumber)?.intValue)
        }
        let moneda = (evento["currency"] as? String).flatMap { $0.isEmpty ? nil : $0 } ?? "MXN"
        let interactivo = interactiveJson.flatMap { $0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? nil : $0 }
        let categoria: String? = (evento["category"] as? String)
            .map { (texto: String) -> String in texto.trimmingCharacters(in: .whitespacesAndNewlines) }
            .flatMap { (texto: String) -> String? in texto.isEmpty ? nil : texto }
        let titulo: String? = (evento["title"] as? String)
            .map { (texto: String) -> String in texto.trimmingCharacters(in: .whitespacesAndNewlines) }
            .flatMap { (texto: String) -> String? in texto.isEmpty ? nil : texto }
        return DatosVisor3D(
            seatMapJson: mapaJson, zonasPrecio: zonas, tema: tema, moneda: moneda, calidad: calidad, seleccion: seleccion,
            modo: modo, asientoId: asientoId, capa: capa, zonaResaltada: zonaResaltada, interactiveJson: interactivo,
            categoria: categoria, realista: realista, tituloEnPantalla: titulo
        )
    }

    /// Cambia cuando hay que volver a armar la escena. NO cuenta `seleccion`: los asientos elegidos se mandan aparte
    /// (`ControlVisor3D.fijarSeleccion`) para no reiniciar el visor con cada toque. Barato a propósito: no recorre un mapa
    /// de varios MB (usa su largo y sus extremos).
    var claveCarga: Int {
        var h = Hasher()
        h.combine(seatMapJson.utf8.count)
        h.combine(seatMapJson.prefix(64))
        h.combine(seatMapJson.suffix(64))
        h.combine(estadoAsientosJson?.utf8.count ?? 0)
        h.combine(estadoAsientosJson?.suffix(64))
        h.combine(interactiveJson?.utf8.count ?? 0)
        h.combine(interactiveJson?.suffix(64))
        for z in zonasPrecio {
            h.combine(z.id)
            h.combine(z.precio)
            h.combine(z.disponibles)
        }
        h.combine(tema.rawValue)
        h.combine(moneda)
        h.combine(calidad.rawValue)
        h.combine(modo.rawValue)
        h.combine(asientoId)
        h.combine(capa.rawValue)
        h.combine(paleta.rawValue)
        h.combine(zonaResaltada)
        h.combine(categoria)
        h.combine(realista)
        h.combine(tituloEnPantalla)
        return h.finalize()
    }

    /// El JSON que lee `btVisor.cargarJson`. Devuelve `nil` si el mapa viene vacío.
    func aJson() -> String? {
        let mapa = seatMapJson.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !mapa.isEmpty else { return nil }
        var s = "{\"seatMap\":" + mapa
        if let completo = interactiveJson?.trimmingCharacters(in: .whitespacesAndNewlines), !completo.isEmpty {
            s += ",\"interactive\":" + completo
        } else if let estado = estadoAsientosJson?.trimmingCharacters(in: .whitespacesAndNewlines), !estado.isEmpty {
            s += ",\"interactive\":{\"statusBySeat\":" + estado + "}"
        }
        s += ",\"tema\":" + PuenteVisor3D.literal(tema.rawValue)
        s += ",\"moneda\":" + PuenteVisor3D.literal(moneda)
        s += ",\"calidad\":" + PuenteVisor3D.literal(calidad.rawValue)
        s += ",\"modo\":" + PuenteVisor3D.literal(modo.rawValue)
        s += ",\"capa\":" + PuenteVisor3D.literal(capa.rawValue)
        s += ",\"paleta\":" + PuenteVisor3D.literal(paleta.rawValue)
        if let asientoId { s += ",\"asientoId\":" + PuenteVisor3D.literal(asientoId) }
        if let zonaResaltada { s += ",\"zonaResaltada\":" + PuenteVisor3D.literal(zonaResaltada) }
        if let categoria { s += ",\"categoria\":" + PuenteVisor3D.literal(categoria) }
        if realista {
            s += ",\"realista\":true"
            if let tituloEnPantalla { s += ",\"arte\":{\"titulo\":" + PuenteVisor3D.literal(tituloEnPantalla) + "}" }
        }
        s += ",\"seleccion\":" + PuenteVisor3D.lista(seleccion)
        let zonas: [String] = zonasPrecio.map { z in
            var o = "{\"id\":" + PuenteVisor3D.literal(z.id) + ",\"zona\":" + PuenteVisor3D.literal(z.zona)
            if let nombre = z.nombre { o += ",\"nombre\":" + PuenteVisor3D.literal(nombre) }
            o += ",\"precio\":" + PuenteVisor3D.numero(z.precio)
            if let disponibles = z.disponibles { o += ",\"disponibles\":\(disponibles)" }
            if let color = z.color { o += ",\"color\":" + PuenteVisor3D.literal(color) }
            return o + "}"
        }
        s += ",\"zonasPrecio\":[" + zonas.joined(separator: ",") + "]"
        return s + "}"
    }
}

/// Lo que la página le avisa a la app.
enum EventoVisor3D: Equatable {
    /// La página ya cargó y entiende comandos.
    case puente(version: String)
    /// La escena ya pintó sus primeros cuadros.
    case listo(asientos: Int, zonas: Int, calidad: CalidadVisor3D, ms: Int)
    /// Tocaron el piso de una pista general (de pie).
    case zonaTocada(id: String, nombre: String)
    /// Con `ControlVisor3D.alTocar(.zona)`: la zona de la butaca más cercana al dedo. `id` es el de la oferta de la zona (o de la sección si no
    /// hay oferta) y sirve tal cual para `enfocarZona` y `moverCamara(.zona, id:)`; `precio` es el final con cargos e impuestos (`nil` si no hay); `libres` los lugares que quedan.
    case zonaElegida(id: String, nombre: String, precio: Double?, libres: Int)
    /// Empezó un vuelo de la cámara (`ms` = 0 si salta por movimiento reducido).
    case camaraInicio(destino: DestinoCamaraVisor3D, id: String?, ms: Int)
    /// La cámara llegó (también cuando salta): dónde quedó el ojo, hacia dónde mira y con qué campo de visión (grados).
    case camaraLlego(destino: DestinoCamaraVisor3D, id: String?, ojo: [Double], mira: [Double], fov: Double)
    /// `zonaId` es el id de la oferta de su zona (o de la sección si no hay oferta); `seleccionado` es cómo queda el asiento.
    case asientoTocado(id: String, etiqueta: String, fila: String, zonaId: String, zona: String, precio: Double?, seleccionado: Bool)
    case modo(ModoVisor3D, asientoId: String?)
    /// En «Desde tu asiento»: los asientos LIBRES de al lado en la misma fila (`nil` = ya no hay de ese lado). Sale con cada cambio de
    /// asiento: la barra enciende o apaga «Asiento anterior / siguiente» con esto, sin recalcular nada en la app.
    case vecinos(asientoId: String, anterior: String?, siguiente: String?)
    /// Cambió la calidad: la pidió la app o el visor la bajó solo porque el teléfono no daba los cuadros.
    case calidad(CalidadVisor3D, automatica: Bool)
    case error(codigo: String, mensaje: String)
    /// Este teléfono no ofrece WebGL: la app debe caer al plano 2D.
    case sinWebGL(motivo: String)
    /// Un renglón de lo que midió el diagnóstico de la página (contexto, tamaño del lienzo, dibujos, píxeles…).
    case diagnostico(texto: String)
    /// El lienzo ya tiene píxeles con luz: se ve algo de verdad (`listo` solo dice que el lienzo existe).
    case primerCuadro(ms: Int, detalle: String)
}

enum PuenteVisor3D {
    /// Nombre con el que la página le habla a la app: `window.webkit.messageHandlers.btNativo`.
    static let nombreNativo = "btNativo"

    /// Errores tras los cuales el visor ya no sirve en este teléfono y conviene caer al plano.
    /// Los últimos cinco son del diagnóstico de la página: el lienzo existe pero no hay con qué verlo (no se creó el contexto, mide 0 px,
    /// no dibuja nada o dibuja en negro). Antes de ellos la persona veía un rectángulo negro.
    private static let erroresQueTiranElVisor: Set<String> = [
        "contexto-perdido", "tiempo", "render", "datos", "json", "proceso-perdido",
        "contexto-no-creado", "lienzo-cero", "sin-dibujo", "lienzo-vacio", "sin-primer-cuadro",
    ]

    static func tiraElVisor(codigo: String) -> Bool { erroresQueTiranElVisor.contains(codigo) }

    /// Los veredictos del diagnóstico de la página («no se ve nada»): los únicos que una captura con escena visible desmiente.
    static func esVeredictoDeLaPagina(codigo: String) -> Bool {
        ["contexto-no-creado", "lienzo-cero", "sin-dibujo", "lienzo-vacio", "sin-primer-cuadro"].contains(codigo)
    }

    /// Lo que se le dice a la persona cuando el 3D no abre y la ficha le deja el plano. Sin tecnicismos y sin culparla.
    /// `aparato` es «teléfono» o «iPad» (`TextosSalida.aparatoActual()`): en una tableta el aviso nunca dice «teléfono».
    static func avisoAlCaer(codigo: String, aparato: String = "teléfono") -> String {
        let texto: String
        switch codigo {
        case "sin-webgl":
            texto = "Este teléfono no puede dibujar el recinto en 3D. Usa el plano."
        case "proceso-perdido", "contexto-perdido":
            texto = "El teléfono cerró el 3D para liberar memoria. Usa el plano o toca 3D para intentarlo otra vez."
        default:
            texto = "El 3D no se dibujó bien en este teléfono. Usa el plano o toca 3D para intentarlo otra vez."
        }
        return aparato.isEmpty || aparato == "teléfono" ? texto : texto.replacingOccurrences(of: "teléfono", with: aparato)
    }

    // MARK: Textos de JS

    /// Texto JSON (con comillas) para meterlo en un script: a salvo de comillas, saltos de línea y separadores raros.
    static func literal(_ texto: String) -> String {
        let codificador = JSONEncoder()
        codificador.outputFormatting = [.withoutEscapingSlashes]
        guard let datos = try? codificador.encode(texto), let s = String(data: datos, encoding: .utf8) else { return "\"\"" }
        return s.replacingOccurrences(of: "\u{2028}", with: "\\u2028").replacingOccurrences(of: "\u{2029}", with: "\\u2029")
    }

    static func lista(_ textos: [String]) -> String { "[" + textos.map(literal).joined(separator: ",") + "]" }

    /// 950 → «950», 1800.5 → «1800.5» (igual que `org.json` en Android).
    static func numero(_ valor: Double) -> String {
        guard valor.isFinite else { return "0" }
        if valor == valor.rounded(), abs(valor) < 1e15 { return String(Int64(valor)) }
        return String(valor)
    }

    private static func opcional(_ texto: String?) -> String { texto.map(literal) ?? "null" }

    /// El único comando que lleva datos grandes: la app los pasa como argumento (`callAsyncJavaScript`), no van en el script.
    static let jsCargar = "btVisor.cargarJson(json)"

    static func jsModo(_ modo: ModoVisor3D, asientoId: String?) -> String { "btVisor.modo(\(literal(modo.rawValue)),\(opcional(asientoId)))" }
    static func jsResaltarZona(_ id: String?) -> String { "btVisor.resaltarZona(\(opcional(id)))" }
    static func jsCalidad(_ c: CalidadVisor3D) -> String { "btVisor.calidad(\(literal(c.rawValue)))" }
    static func jsTema(_ t: TemaVisor3D) -> String { "btVisor.tema(\(literal(t.rawValue)))" }
    static func jsCapa(_ c: CapaVisor3D) -> String { "btVisor.capa(\(literal(c.rawValue)))" }
    static func jsPaleta(_ p: PaletaVisor3D) -> String { "btVisor.paleta(\(literal(p.rawValue)))" }
    static func jsSeleccion(_ ids: [String]) -> String { "btVisor.seleccion(\(lista(ids)))" }
    static let jsRecentrar = "btVisor.recentrar()"
    static let jsMirarAtras = "btVisor.mirarAtras()"
    /// Pasa «Desde tu asiento» al asiento LIBRE de al lado (`paso` −1 anterior, +1 siguiente): lo salta lo vendido o apartado.
    static func jsIrAlVecino(_ paso: Int) -> String { "btVisor.irAlVecino(\(paso < 0 ? -1 : 1))" }

    // Puente 1.2: todo aditivo (sin usarlo, el visor se ve y se porta igual).

    /// Vuela la cámara. `ms` (por omisión 900; 1200 a `.vista`), `cenital` solo para `.zona`, `subir` 0–0.4 del alto del cuadro (deja sitio a la hoja de abajo).
    static func jsCamara(_ destino: DestinoCamaraVisor3D, id: String? = nil, ms: Int? = nil, cenital: Bool = false, subir: Double? = nil) -> String {
        var o: [String] = []
        if let ms { o.append("\"ms\":\(max(0, ms))") }
        if cenital && destino == .zona { o.append("\"vista\":\"cenital\"") }
        if let subir { o.append("\"subir\":" + numero(min(0.4, max(0, subir)))) }
        return "btVisor.camara(\(literal(destino.rawValue)),\(opcional(id)),{\(o.joined(separator: ","))})"
    }
    /// Enciende una zona y apaga las demás (`nil` quita el enfoque). `atenuar` 0–1 (0.78).
    static func jsEnfocarZona(_ id: String?, atenuar: Double? = nil) -> String {
        guard let atenuar else { return "btVisor.enfocarZona(\(opcional(id)))" }
        return "btVisor.enfocarZona(\(opcional(id)),\(numero(min(1, max(0, atenuar)))))"
    }
    /// Quita de la cancha lo que cruza la vista. Reemplaza lo anterior: `ocultar()` sin nada lo muestra todo.
    static func jsOcultar(mastil: Bool = false, marcador: Bool = false, aroCercano: Bool = false) -> String {
        "btVisor.ocultar({\"mastil\":\(mastil),\"marcador\":\(marcador),\"aroCercano\":\(aroCercano)})"
    }
    static func jsEscena(_ e: EscenaVisor3D) -> String { "btVisor.escena(\(literal(e.rawValue)))" }
    static func jsAlTocar(_ t: ToqueVisor3D) -> String { "btVisor.alTocar(\(literal(t.rawValue)))" }
    /// `true` salta en vez de volar; `false` vuela aunque el sistema pida menos; `nil` lo que diga el sistema.
    static func jsMovimientoReducido(_ valor: Bool?) -> String { "btVisor.movimientoReducido(\(valor.map { $0 ? "true" : "false" } ?? "null"))" }

    // MARK: Eventos

    private static func cadena(_ o: [String: Any], _ k: String) -> String { (o[k] as? String) ?? "" }

    private static func entero(_ o: [String: Any], _ k: String) -> Int { (o[k] as? NSNumber)?.intValue ?? 0 }

    /// Lee un evento de la página. Un texto que no es un evento conocido da `nil` (se ignora, no se cae).
    static func leerEvento(_ texto: String?) -> EventoVisor3D? {
        guard let texto, !texto.isEmpty, let datos = texto.data(using: .utf8),
              let o = (try? JSONSerialization.jsonObject(with: datos)) as? [String: Any] else { return nil }
        switch cadena(o, "tipo") {
        case "puente":
            return .puente(version: cadena(o, "version"))
        case "listo":
            return .listo(
                asientos: entero(o, "asientos"),
                zonas: entero(o, "zonas"),
                calidad: CalidadVisor3D(rawValue: cadena(o, "calidad")) ?? .media,
                ms: entero(o, "ms")
            )
        case "zonaTocada":
            let id = cadena(o, "id")
            guard !id.isEmpty else { return nil }
            if cadena(o, "origen") == "zona" {
                return .zonaElegida(id: id, nombre: cadena(o, "nombre"), precio: (o["precio"] as? NSNumber)?.doubleValue, libres: entero(o, "libres"))
            }
            return .zonaTocada(id: id, nombre: cadena(o, "nombre"))
        case "camara":
            guard let destino = DestinoCamaraVisor3D(rawValue: cadena(o, "destino")) else { return nil }
            let id = o["id"] as? String
            if cadena(o, "fase") == "llego" {
                let numeros: (String) -> [Double] = { k in ((o[k] as? [Any]) ?? []).compactMap { ($0 as? NSNumber)?.doubleValue } }
                return .camaraLlego(destino: destino, id: id, ojo: numeros("ojo"), mira: numeros("mira"), fov: (o["fov"] as? NSNumber)?.doubleValue ?? 0)
            }
            return .camaraInicio(destino: destino, id: id, ms: entero(o, "ms"))
        case "asientoTocado":
            let id = cadena(o, "id")
            guard !id.isEmpty else { return nil }
            let precio = (o["precio"] as? NSNumber)?.doubleValue
            return .asientoTocado(
                id: id,
                etiqueta: cadena(o, "etiqueta"),
                fila: cadena(o, "fila"),
                zonaId: cadena(o, "zonaId"),
                zona: cadena(o, "zona"),
                precio: precio,
                seleccionado: (o["seleccionado"] as? Bool) ?? false
            )
        case "modo":
            guard let modo = ModoVisor3D(rawValue: cadena(o, "modo")) else { return nil }
            return .modo(modo, asientoId: o["asientoId"] as? String)
        case "vecinos":
            let id = cadena(o, "asientoId")
            guard !id.isEmpty else { return nil }
            return .vecinos(asientoId: id, anterior: o["anterior"] as? String, siguiente: o["siguiente"] as? String)
        case "calidad":
            guard let c = CalidadVisor3D(rawValue: cadena(o, "calidad")) else { return nil }
            return .calidad(c, automatica: cadena(o, "motivo") == "automatica")
        case "error":
            let codigo = cadena(o, "codigo")
            return .error(codigo: codigo.isEmpty ? "desconocido" : codigo, mensaje: cadena(o, "mensaje"))
        case "sinWebGL":
            return .sinWebGL(motivo: cadena(o, "motivo"))
        case "diagnostico":
            let texto = cadena(o, "texto")
            return texto.isEmpty ? nil : .diagnostico(texto: texto)
        case "primerCuadro":
            return .primerCuadro(ms: entero(o, "ms"), detalle: cadena(o, "detalle"))
        default:
            return nil
        }
    }
}

/// Qué archivos puede abrir la página. Solo los tres del visor, dentro de su carpeta del bundle (gemelo de
/// `ServidorAssetsVisor3D` de Android).
enum ArchivosVisor3D {
    static let permitidos: Set<String> = ["index.html", "visor3d.js", "visor3d.css"]
    static let carpeta = "Visor3D"

    /// ¿Esta ruta absoluta es uno de los archivos permitidos dentro de la carpeta `Visor3D`?
    static func permite(ruta: String) -> Bool {
        let partes = ruta.split(separator: "/", omittingEmptySubsequences: true).map(String.init)
        guard partes.count >= 2, !partes.contains(".."), !partes.contains(".") else { return false }
        return partes[partes.count - 2] == carpeta && permitidos.contains(partes[partes.count - 1])
    }
}
