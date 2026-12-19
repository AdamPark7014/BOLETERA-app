import CoreGraphics
import Foundation
import SwiftUI

// Ronda 8 del PROMOTOR (capataz R6 → ronda 7 de arreglos): PR6-01, PR6-06, PR4-03, PR3-02, PR6-02, PR6-05, PR4-02 y PR3-07.
// Todo lo que decide la pantalla vive aquí como funciones puras, para probarlo sin dibujar nada (`PromotorRonda8Tests`).

// MARK: PR6-01 · «Ritmo de venta» no dice que no hay ventas cuando sí las hay

/// Qué le pasa al ritmo de venta del evento: con días anteriores para comparar, solo con ventas de hoy, sin ventas en la
/// última semana (pero con ventas antes) o sin ventas en absoluto.
enum PromotorRitmoEstado: Equatable {
    case conHistorial
    case soloHoy
    case sinRecientes
    case sinVentas
}

enum PromotorRitmoUnico {

    /// El ritmo de `PromotorRitmoLogica`, con un ajuste: las ventas con fecha POSTERIOR a hoy (el reloj del teléfono va atrás
    /// del servidor) cuentan como de hoy. Antes esas ventas no entraban en ninguna cuenta y la tarjeta decía «no hay ventas»
    /// junto a «12 boletos vendidos».
    static func ritmo(dias: [PromotorDia], ahora: Date) -> PromotorRitmo {
        let base: PromotorRitmo = PromotorRitmoLogica.ritmo(dias: dias, ahora: ahora)
        let hoy: String = Formato.fechaIsoDelDiaMx(ahora)
        var posteriores = 0
        for d in dias where String(d.dia.prefix(10)) > hoy {
            posteriores += d.boletos
        }
        return PromotorRitmo(hoy: base.hoy + posteriores, ayer: base.ayer, promedio7: base.promedio7)
    }

    /// `vendidos` son TODOS los boletos vendidos del evento (el número grande de la tarjeta de arriba): la tarjeta de ritmo
    /// nunca puede decir otra cosa que esa cifra.
    static func estado(_ ritmo: PromotorRitmo, vendidos: Int) -> PromotorRitmoEstado {
        if ritmo.ayer > 0 || ritmo.promedio7 > 0 { return .conHistorial }
        if ritmo.hoy > 0 { return .soloHoy }
        return vendidos > 0 ? .sinRecientes : .sinVentas
    }

    /// «Hoy hasta ahora» se enseña siempre que haya ventas; sin ninguna, la tarjeta solo explica.
    static func mostrarHoy(_ estado: PromotorRitmoEstado) -> Bool {
        estado != .sinVentas
    }

    /// «Ayer» y «Promedio 7 días» solo con días anteriores para comparar: dos ceros que nadie midió no dicen nada.
    static func mostrarAyerYPromedio(_ estado: PromotorRitmoEstado) -> Bool {
        estado == .conHistorial
    }

    /// La línea que explica lo que se ve (una sola frase). `nil` con historial: ahí va la frase de «Si sigue este ritmo…».
    static func linea(_ estado: PromotorRitmoEstado) -> String? {
        switch estado {
        case .conHistorial: return nil
        case .soloHoy: return "Aún sin días anteriores para comparar."
        case .sinRecientes: return "Hoy no hay ventas y en los últimos 7 días tampoco: aún no hay ritmo que comparar."
        case .sinVentas: return "Todavía no hay ventas: el ritmo aparece con la primera orden."
        }
    }
}

// MARK: PR6-06 · las barras de «Por zona» llevan el color del mapa

enum PromotorColoresZona {

    /// Una zona sin boletos disponibles. El mapa la pinta en gris oscuro; en la barra de ventas esa es la zona que más vendió.
    static func agotada(_ zona: PromotorZona) -> Bool {
        zona.disponibles <= 0
    }

    /// El color de la barra de cada zona (por id): la MISMA regla del mapa del comprador (`ZonasMapa.tramosDePrecio` y
    /// `ZonasMapa.tramoDe`): hasta seis tramos de precio, del más barato al más caro, calculados con las zonas a la venta.
    /// Una zona agotada toma el color del tramo de su precio (el mapa la apaga en gris, que sobre una tarjeta clara no se
    /// lee como barra). Sin ninguna zona a la venta, los tramos salen de todas.
    /// Necesita API: `PromotorZona` no trae el color del mapa (ver el informe).
    static func colores(_ zonas: [PromotorZona]) -> [String: UInt32] {
        let aLaVenta: [PromotorZona] = zonas.filter { (z: PromotorZona) -> Bool in !agotada(z) }
        let base: [PromotorZona] = aLaVenta.isEmpty ? zonas : aLaVenta
        let tramos: [TramoPrecio] = ZonasMapa.tramosDePrecio(base.map { (z: PromotorZona) -> Double in z.precio })
        var resultado: [String: UInt32] = [:]
        for zona in zonas {
            let indice: Int = ZonasMapa.tramoDe(tramos, precio: zona.precio)
            resultado[zona.id] = tramos.indices.contains(indice) ? tramos[indice].color : PaletaMapa.niveles[3]
        }
        return resultado
    }

    /// Las barras del mapa son colores claros: sobre la tarjeta blanca llevan un contorno más oscuro del mismo color para que
    /// la barra se vea (≥ 3:1 contra la tarjeta).
    static func contorno(de color: UInt32) -> UInt32 {
        ZonasMapa.mezclar(color, fraccion: 0.55, fondo: 0x000000)
    }
}

// MARK: PR4-03 · el selector de evento no se come la pantalla con letra grande

enum PromotorSelectorCompacto {

    /// El selector es barra de la pantalla: su letra deja de crecer en `accesibilidad 1` (1.65×), como las barras del sistema.
    static let topeLetra: DynamicTypeSize = .accessibility1

    /// Con letra grande la etiqueta de estado y la flecha suben al renglón del encabezado («1 de 3 eventos … EN VENTA ⇅»): un
    /// renglón menos.
    static func estadoEnElEncabezado(letraGrande: Bool) -> Bool {
        letraGrande
    }

    /// Estimación del alto del selector con letra grande: encabezado y estado en un renglón, título hasta en 2, fecha en 1 y
    /// la pista apilada. `escala` es la de Dynamic Type; el tope de `topeLetra` ya está aplicado.
    static func alturaEstimada(escala: CGFloat, conPista: Bool) -> CGFloat {
        let e: CGFloat = min(escala, Adaptable.escalaDeLetra(topeLetra))
        let interlineado: CGFloat = 1.25
        let encabezado: CGFloat = 12 * e * interlineado + 8
        let titulo: CGFloat = 2 * 18 * e * interlineado
        let fecha: CGFloat = 13 * e * interlineado
        let pista: CGFloat = conPista ? 14 * e * interlineado : 0
        let huecos: CGFloat = 3 * Esp.mini
        return 2 * 10 + encabezado + titulo + fecha + pista + huecos
    }
}

// MARK: PR3-02 · iPad: la letra de apoyo y el anillo, a su tamaño

enum PromotorTableta {

    /// La letra de apoyo («1 de 3 eventos · toca para cambiar», fechas, notas) no baja de 14 pt en iPad.
    static let apoyoMinimo: CGFloat = 14

    /// iPad en pantalla completa: ancho y alto «regulares». Un iPhone, aunque vaya acostado, y un iPad en vista dividida no lo son.
    static func esTableta(horizontal: UserInterfaceSizeClass?, vertical: UserInterfaceSizeClass?) -> Bool {
        horizontal == .regular && vertical == .regular
    }

    /// El tamaño de una letra de apoyo: en iPad, al menos 14.
    static func apoyo(base: CGFloat, tableta: Bool) -> CGFloat {
        tableta ? max(base, apoyoMinimo) : base
    }

    /// Lado del anillo de Entradas: en iPad crece (280 con gente adentro, 200 sin nadie) para que la columna no quede chica en
    /// una pantalla grande; con letra grande sigue la regla de siempre.
    static func ladoDelAnillo(adentro: Int, letraGrande: Bool, tableta: Bool) -> CGFloat {
        if tableta && !letraGrande { return adentro > 0 ? 280 : 200 }
        return PromotorEntradasTexto.ladoDelAnillo(adentro: adentro, letraGrande: letraGrande)
    }
}

// MARK: PR6-02 · las filas de «Ventas por día»

enum PromotorFilaDiaMedidas {

    /// Alto mínimo de cada fila (con la línea que la separa de la siguiente): 52 pt, y 64 con letra grande.
    static func alturaMinima(letraGrande: Bool) -> CGFloat {
        letraGrande ? 64 : 52
    }

    /// Con letra grande el importe baja a su propio renglón, pegado al día, en vez de quedar lejos a la derecha.
    static func importeJuntoAlDia(letraGrande: Bool) -> Bool {
        letraGrande
    }
}

// MARK: PR4-02 · la barra de un solo día no es un bloque

extension PromotorEtiquetasGrafica {

    /// Ancho de cada barra en pt. Con uno a tres días las barras tienen ancho fijo (44 pt): con el ancho automático una sola
    /// barra ocupaba dos tercios de la gráfica. `nil` = el automático, desde cuatro días.
    static func anchoDeBarra(puntos: Int) -> CGFloat? {
        (puntos >= 1 && puntos <= 3) ? 44 : nil
    }
}

// MARK: PR6-05 · la hoja «Elige un evento»

enum PromotorHojaMedidas {

    /// La lista no se estira por todo el ancho de un iPhone acostado: una columna de lectura, centrada.
    static let anchoMaximo: CGFloat = 640

    /// Alto de la hoja que justo cabe la lista (barra, encabezados de sección y filas), entre 280 y 720 pt. Con más eventos
    /// de los que caben, la hoja también se puede subir a pantalla completa.
    static func altoAjustado(secciones: Int, filas: Int, escala: CGFloat) -> CGFloat {
        let barra: CGFloat = 56
        let encabezados: CGFloat = CGFloat(max(0, secciones)) * 40
        let listado: CGFloat = CGFloat(max(0, filas)) * 65 * max(1, escala)
        let alto: CGFloat = barra + encabezados + listado + 32
        return min(max(alto, 280), 720)
    }
}

// MARK: PR3-07 · estados de la lista de eventos

/// En qué está la lista de eventos del promotor: cada estado tiene su texto, su botón y su identificador de accesibilidad.
enum PromotorEstadoLista: Equatable {
    case cargando
    case errorServidor
    case sinSenal
    case sinPermiso
    case sinEventos
    case unEvento
    case variosEventos
}

enum PromotorEstadosLista {

    static func estado(cargando: Bool, fallo: Bool, sinSenal: Bool, sinPermiso: Bool, eventos: Int) -> PromotorEstadoLista {
        if cargando { return .cargando }
        if fallo {
            if sinPermiso { return .sinPermiso }
            return sinSenal ? .sinSenal : .errorServidor
        }
        if eventos <= 0 { return .sinEventos }
        return eventos == 1 ? .unEvento : .variosEventos
    }

    /// El título del estado; `nil` en los que enseñan el contenido (uno o varios eventos) o solo el indicador (cargando).
    static func titulo(_ estado: PromotorEstadoLista) -> String? {
        switch estado {
        case .errorServidor: return "No pudimos cargar tus eventos"
        case .sinSenal: return "Sin señal"
        case .sinPermiso: return "Tu cuenta no tiene acceso a esta sección"
        case .sinEventos: return "Aún no tienes eventos"
        case .cargando, .unEvento, .variosEventos: return nil
        }
    }

    /// El botón principal: «Reintentar» en los dos errores de carga, «Actualizar» en los demás.
    static func boton(_ estado: PromotorEstadoLista) -> String {
        switch estado {
        case .errorServidor, .sinSenal: return "Reintentar"
        case .sinPermiso, .sinEventos, .cargando, .unEvento, .variosEventos: return "Actualizar"
        }
    }

    /// Lo que dice el detalle cuando no hay señal (en el error del servidor va el mensaje del servidor).
    static let detalleSinSenal = "Conéctate a internet y vuelve a intentarlo."

    /// Identificador de accesibilidad de cada estado (para las capturas y las pruebas de interfaz).
    static func identificador(_ estado: PromotorEstadoLista) -> String {
        switch estado {
        case .cargando: return "promotor-estado-cargando"
        case .errorServidor: return "promotor-estado-error"
        case .sinSenal: return "promotor-estado-sin-senal"
        case .sinPermiso: return "promotor-estado-sin-permiso"
        case .sinEventos: return "promotor-estado-sin-eventos"
        case .unEvento: return "promotor-selector-evento-unico"
        case .variosEventos: return "promotor-selector-evento"
        }
    }
}

// MARK: PR7-01 · PR7-02 · PR7-03 · con letra de accesibilidad nada parte palabras ni cifras

/// Reglas de acomodo del PROMOTOR con letra grande (escala 1.3 o más: todos los tamaños de accesibilidad). Son puras: la
/// vista las consulta y las pruebas las fijan.
enum PromotorLetraGrande {

    /// «Actualizado justo ahora» y «Actualizar»: con letra grande el texto y el botón van uno sobre otro (antes compartían el
    /// renglón y «Actualizado» se partía a media palabra). Sin botón no hay nada que apilar. Con letra normal se ponen en fila
    /// solo si caben (la vista mide con `ViewThatFits`).
    static func actualizadoApilado(letraGrande: Bool, conBoton: Bool) -> Bool {
        letraGrande && conBoton
    }

    /// Tarjeta verde de Ventas: con letra grande el porcentaje va DEBAJO de «12 de 60» (una sola línea con las dos cifras); antes
    /// compartían el renglón y «20 %» se partía en «20 / %» y «de 60» se cortaba.
    static func porcentajeDebajoDeVendidos(letraGrande: Bool) -> Bool {
        letraGrande
    }

    /// Texto que no se parte en renglones: los espacios pasan a ser espacios de no separación (U+00A0). «20 %» queda siempre junto.
    static func sinCorteDeLinea(_ texto: String) -> String {
        texto.replacingOccurrences(of: " ", with: "\u{00A0}")
    }

    /// Cuántos renglones admite el texto de «Compartir resumen» y «Descargar ventas» antes de encogerse.
    static let lineasBotonLargo = 2

    /// Aire de arriba y de abajo del texto en esos dos botones: con dos renglones el texto no toca el borde.
    static let rellenoVerticalBotonLargo: CGFloat = 12

    /// Alto mínimo táctil de esos botones: el del botón de la app (56 pt).
    static var altoMinimoBotonLargo: CGFloat { Alto.boton }
}
