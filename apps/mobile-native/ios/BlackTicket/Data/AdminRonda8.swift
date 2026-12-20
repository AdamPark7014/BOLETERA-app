import SwiftUI

// Ronda 8 del Admin (capataz R7, iOS). Lo que decide cada corrección vive aquí como función pura para probarlo sin
// pantalla (`AdminRonda8Tests`); las vistas de `UI/Admin` solo leen estos valores.
//
//  - ADM-R6-01  cabecera de Hoy fija y a salvo del degradado de la barra de estado,
//  - ADM-R6-02  la raya de «lo que debería ir» se ve (con contorno) y su nota solo sale si hay raya,
//  - ADM-R6-03  iPad vertical: lista y detalle juntos (Eventos y Órdenes), letra de tableta más grande,
//  - ADM-R6-04  un solo formato de dinero y de porcentaje en Hoy,
//  - ADM-R6-05 / ADM-R4-07  chips de Órdenes que se envuelven o se desplazan con pista visible,
//  - ADM-R6-08  la tarjeta suelta no se estira; el histograma explica su marca de «ahora»,
//  - ADM-R4-08  barras de zona con el color del mapa,
//  - ADM-R3-05 / ADM-R3-08  lo que la tarjeta o el boleto ya dicen no se repite.
//  - ADM-R7-01  el eje del histograma sigue el orden de las horas (la línea de «ahora» ya no va primero),
//  - ADM-R7-03 / ADM-R7-04  hora de 12 horas en la lista de eventos; «Próximos / Anteriores» en columna con letra grande,
//  - ADM-R4-07  con letra grande en el teléfono los estados de Órdenes van en un solo botón con menú.

// MARK: Dinero y porcentajes de Hoy (ADM-R6-04)

/// La regla de Hoy, escrita una vez: el DINERO siempre lleva centavos («$7,400.00», «$2,466.67») y el PORCENTAJE de nivel
/// (pagos aprobados, canal, avance) va entero («100 %», «20 %»). Antes salía «$7,400» junto a «$2,466.67» y «100.0 %» junto a
/// «20 %»: dos formatos para el mismo tipo de dato en una pantalla. Las variaciones contra el periodo anterior conservan su
/// regla (entero desde 10 %, un decimal debajo) porque dicen cuánto cambió, no cuánto hay.
enum AdminDineroPanel {

    /// «$7,400.00». Siempre con centavos y en pesos.
    static func texto(_ valor: Double) -> String {
        Formato.pesos(valor.isFinite ? valor : 0, decimales: 2)
    }

    /// «100 %» a partir de 100 (escala 0 a 100): entero, con el mismo redondeo de toda la app (`Formato.pct`: el medio
    /// punto sube). No se recorta a 100: un porcentaje de nivel de más de 100 (una razón de 1.5) se dice tal cual.
    static func porcentaje(_ valor: Double) -> String {
        let redondeado: Int = valor.isFinite ? Int(valor.rounded(.toNearestOrAwayFromZero)) : 0
        return Formato.pctTexto(redondeado)
    }
}

extension AdminKpi {
    /// El valor tal como lo enseña el panel de Hoy (`AdminDineroPanel`).
    var valorDePanel: String {
        switch unidad {
        case .mxn: return AdminDineroPanel.texto(valor)
        case .conteo: return Formato.entero(valor.isFinite ? Int(valor.rounded()) : 0)
        case .porcentaje: return AdminDineroPanel.porcentaje(valor)
        case .razon: return AdminDineroPanel.porcentaje(valor * 100)
        }
    }
}

// MARK: Cabecera de Hoy (ADM-R6-01, ADM-R3-05)

enum AdminHoyR8 {

    /// El título («HOLA, ADMIN»), el logo y «Buscar» se quedan fijos arriba, sin desplazarse bajo el degradado de 10 pt de la
    /// barra de estado. Con letra grande o con el teléfono acostado la cabecera comería media pantalla: ahí se desplaza como
    /// siempre.
    static func fijaLaCabecera(letraGrande: Bool, alturaCompacta: Bool) -> Bool {
        !letraGrande && !alturaCompacta
    }

    /// Aire sobre la cabecera: mayor que el degradado del scrim (10 pt), para que ni el título ni el logo queden bajo él.
    static let aireSuperior: CGFloat = 14

    /// Alto del degradado que `scrimBarraEstado()` dibuja debajo de la barra de estado.
    static let degradadoDelScrim: CGFloat = 10

    /// La tarjeta de «Vendido hoy» ya no repite «7 boletos · 3 órdenes»: las tarjetas de Órdenes y Boletos que van debajo
    /// dicen lo mismo con su comparación (ADM-R3-05).
    static let repiteConteoEnLaTarjeta = false

    /// Clave de lo que hace crecer la cabecera anclada DESPUÉS del primer dibujo (ADM-R7-02): llega el nombre («HOY» pasa a
    /// «HOLA, ADMIN»), llega la organización (el subtítulo pasa de un renglón a dos en el teléfono) y aparece la pastilla
    /// «En vivo» al terminar la primera carga. Con la cabecera anclada, el ScrollView conservaba la posición visual de lo que
    /// tenía debajo y el selector Hoy / 7 días / 30 días quedaba ≈22 pt bajo ella. La vista usa esta clave como `.id` del
    /// ScrollView: cada vez que cambia, el ScrollView se arma de nuevo, arriba del todo y con la cabecera ya a su alto final.
    static func claveDeLaCabecera(tieneNombre: Bool, tieneOrganizacion: Bool, tieneEstadoEnVivo: Bool) -> String {
        "cabecera-\(tieneNombre ? 1 : 0)\(tieneOrganizacion ? 1 : 0)\(tieneEstadoEnVivo ? 1 : 0)"
    }

    /// Clave de identidad del ScrollView de Hoy: con la cabecera anclada, la de arriba; con la cabecera que se desplaza
    /// (letra grande, teléfono acostado) una constante, para que nada cambie ahí.
    static func identidadDelScroll(cabeceraFija: Bool, clave: String) -> String {
        cabeceraFija ? clave : "cabecera-libre"
    }

    // MARK: Cabecera con el alto medido (ADM-R7-02, tercer intento)

    /// Cómo va la cabecera de Hoy:
    /// - `libre`: se desplaza con el contenido (letra grande, teléfono acostado). Nada cambia ahí.
    /// - `anclada`: encabezado de sección anclado en el ScrollView (`pinnedViews`). Es el de la tableta (ancho regular), que
    ///   ya se veía bien: no se toca.
    /// - `medida`: teléfono en vertical con letra normal. La cabecera va fuera del ScrollView, encima, y el ScrollView
    ///   reserva arriba EL ALTO QUE ESA CABECERA MIDE de verdad (no el que `LazyVStack` le calculaba a la sección): con la
    ///   anclada, el selector Hoy / 7 días / 30 días quedaba ≈20 pt bajo la cabecera ya en el primer dibujo.
    enum EstiloCabecera: Equatable {
        case libre
        case anclada
        case medida
    }

    static func estiloDeLaCabecera(letraGrande: Bool, alturaCompacta: Bool, anchoCompacto: Bool) -> EstiloCabecera {
        guard fijaLaCabecera(letraGrande: letraGrande, alturaCompacta: alturaCompacta) else { return .libre }
        return anchoCompacto ? .medida : .anclada
    }

    /// Alto con el que se reserva el sitio de la cabecera mientras todavía no hay medida: lo mínimo que puede medir (el botón
    /// «Buscar» de 48 pt, el aire de arriba de 14 pt y el de abajo de 8 pt). En cuanto hay medida se usa la medida.
    static let altoMinimoDeLaCabecera: CGFloat = 70

    /// Variación del alto medido que se ignora: el layout no se vuelve a calcular por fracciones de punto.
    static let umbralDeLaMedida: CGFloat = 0.5

    /// Lo que el ScrollView reserva arriba para la cabecera. Solo con `medida`; en cualquier otro estilo, 0 (ahí la cabecera va
    /// dentro del ScrollView). Nunca negativo ni NaN: sin medida válida usa el mínimo.
    static func altoReservado(medido: CGFloat, estilo: EstiloCabecera) -> CGFloat {
        guard estilo == .medida else { return 0 }
        guard medido.isFinite, medido > 0 else { return altoMinimoDeLaCabecera }
        return medido
    }

    /// ¿Hay que guardar la nueva medida? No si es inválida (NaN, infinita, negativa) ni si varía menos que el umbral: así
    /// la reserva no cambia por ruido y no puede haber un ciclo de layout.
    static func debeActualizarLaMedida(actual: CGFloat, nueva: CGFloat) -> Bool {
        guard nueva.isFinite, nueva >= 0 else { return false }
        guard actual.isFinite else { return true }
        return abs(nueva - actual) >= umbralDeLaMedida
    }
}

// MARK: Raya de «lo que debería ir» (ADM-R6-02)

enum AdminRayaR8 {
    /// Grosor de la raya y del contorno de cada lado.
    static let grosorLinea: CGFloat = 2
    static let grosorContorno: CGFloat = 1
    /// Por debajo de esto la raya no dice nada (al inicio de la venta quedaba pegada al borde).
    static let minimoVisible: Double = 0.01

    /// Ancho total de la raya con su contorno.
    static var grosorTotal: CGFloat { grosorLinea + 2 * grosorContorno }

    static func seDibuja(esperado: Double?) -> Bool {
        guard let esperado, !esperado.isNaN else { return false }
        return esperado > minimoVisible
    }

    /// El centro de la raya en la barra, sin salirse por los bordes: con el 100 % la raya cae dentro de la barra.
    static func centroX(esperado: Double, ancho: CGFloat) -> CGFloat {
        let fraccion: CGFloat = CGFloat(min(max(esperado.isNaN ? 0 : esperado, 0), 1))
        let mitad: CGFloat = grosorTotal / 2
        return min(max(ancho * fraccion, mitad), max(mitad, ancho - mitad))
    }

    /// La raya es negra o blanca (la que mejor se separa del relleno, de la pista y de la tarjeta) y lleva un contorno del
    /// color contrario: así se ve sobre cualquier color, también en la piel oscura donde ningún color único contrasta con
    /// el verde del relleno y con la pista a la vez.
    static func colores(relleno: UInt32, pista: UInt32, superficie: UInt32) -> (linea: UInt32, contorno: UInt32) {
        func peor(_ color: UInt32) -> Double {
            min(contrasteWcag(color, relleno), min(contrasteWcag(color, pista), contrasteWcag(color, superficie)))
        }
        if peor(0xFFFFFF) > peor(0x000000) {
            return (linea: 0xFFFFFF, contorno: 0x000000)
        }
        return (linea: 0x000000, contorno: 0xFFFFFF)
    }

    /// ¿Alguna tarjeta de la lista dibuja la raya? Es la MISMA condición que la barra (`AdminEventoAvanceResumen`): venta con
    /// semáforo y un ritmo esperado mayor que el mínimo. La nota «La raya en la barra…» solo sale si algún evento la lleva.
    static func hayRaya(fichas: [AdminEventoFicha]) -> Bool {
        for ficha in fichas where ficha.tieneVentas && ficha.riesgo != nil {
            if seDibuja(esperado: ficha.ritmoEsperado) { return true }
        }
        return false
    }
}

// MARK: Disposición en tableta (ADM-R6-03)

enum AdminTabletaR8 {

    /// Ancho del riel de la izquierda (`AdminRielNavegacion`).
    static let anchoRiel: CGFloat = 96
    /// El ancho que se le quiere dar al detalle al lado de la lista (cede la lista, hasta su mínimo).
    static let anchoMinDetalle: CGFloat = 360
    /// Lo más angosta que puede quedar la lista. En el iPad más angosto en vertical (744 pt) el detalle queda en 347 pt.
    static let anchoMinLista: CGFloat = 300

    /// Lista y detalle juntos: Eventos y Órdenes, con ancho y alto de sobra (`AdminDisposicion.usaDosPaneles`). Hoy y Perfil
    /// van siempre en una columna centrada.
    static func usaDosPaneles(destino: AdminDestino, ancho: CGFloat, alto: CGFloat) -> Bool {
        let conLista: Bool = destino == AdminDestino.eventos || destino == AdminDestino.ordenes
        return AdminDisposicion.usaDosPaneles(ancho: ancho, alto: alto, enEventos: conLista)
    }

    /// Ancho de la lista cuando hay dos paneles: hasta 400 pt; en un iPad vertical (820 pt de ventana, 724 con el riel) cede
    /// ancho para que el detalle conserve al menos 360 pt.
    static func anchoLista(anchoVentana: CGFloat) -> CGFloat {
        let region: CGFloat = anchoVentana >= Adaptable.corteMedia ? anchoVentana - anchoRiel : anchoVentana
        let disponible: CGFloat = region - anchoMinDetalle - 1
        return min(AdminDisposicion.anchoLista, max(anchoMinLista, disponible))
    }

    /// El detalle que queda a la derecha de la lista.
    static func anchoDetalle(anchoVentana: CGFloat) -> CGFloat {
        let region: CGFloat = anchoVentana >= Adaptable.corteMedia ? anchoVentana - anchoRiel : anchoVentana
        return region - anchoLista(anchoVentana: anchoVentana) - 1
    }

    /// El tamaño de letra más chico en tableta: `xxLarge` (≈1.24 veces). El texto de 12 pt sale de ≈14.9 pt y el de 13 pt de
    /// ≈16 pt (con `xLarge` quedaba en 13.4 y 14.5). No llega a la «letra grande» (`xxxLarge`, 1.3), así que las tarjetas no
    /// se apilan de más. El tamaño que el usuario eligió, si es mayor, se respeta. En teléfono, sin mínimo.
    static func tamanoMinimo(ancho: CGFloat, claseRegular: Bool) -> DynamicTypeSize {
        (claseRegular && ancho >= Adaptable.corteMedia) ? DynamicTypeSize.xxLarge : DynamicTypeSize.xSmall
    }
}

// MARK: Chips de Órdenes (ADM-R6-05, ADM-R4-07)

enum AdminChipsR8 {
    enum Modo: Equatable {
        /// Saltan de renglón: nada queda cortado.
        case envolver
        /// Una sola fila que se desplaza, con degradado en los bordes y el chip activo a la vista.
        case desplazar
        /// Un solo botón «Estado: …» que abre un menú con los ocho estados (ADM-R4-07, letra grande en el teléfono).
        case menu
    }

    /// En tableta (600 pt o más) los chips se envuelven y todos se ven completos; en un teléfono de pie con letra normal van
    /// en una fila que se desliza. Con letra grande en el teléfono (ADM-R4-07) los ocho chips envueltos ocupaban más de la
    /// mitad de la pantalla y no dejaban ver ni dos órdenes, y una fila que se desliza dejaba «Completadas» partido a la
    /// mitad: ahí todos los estados van en un solo botón con menú.
    static func modo(ancho: CGFloat, letraGrande: Bool) -> Modo {
        if ancho >= Adaptable.corteMedia { return .envolver }
        return letraGrande ? .menu : .desplazar
    }

    /// El texto del botón del menú: «Estado: Completadas». Es lo que dice cuál filtro está puesto.
    static func tituloDelMenu(filtro: AdminFiltroEstado) -> String {
        "Estado: \(filtro.titulo)"
    }

    /// Ancho del desvanecido de cada borde de la fila que se desliza: cabe dentro del margen de 16 pt de la pantalla.
    static let anchoDelDegradado: CGFloat = Esp.m - 2
    /// Aire arriba y abajo de la fila para que el filo de 2 pt del chip activo no se recorte.
    static let aireVertical: CGFloat = 2
}

// MARK: Búsqueda de Órdenes (ADM-R3-09)

enum AdminBusquedaR8 {
    /// UNA sola «x»: la de borrar el texto, y solo cuando hay texto. La búsqueda del sistema dibuja además su propia «x» de
    /// cancelar (dos «x» juntas) y en un teléfono acostado el teclado la cortaba.
    static func muestraBorrar(texto: String) -> Bool {
        !texto.isEmpty
    }
}

// MARK: Tarjeta suelta y gráfica (ADM-R6-08, ADM-R5-06)

enum AdminTarjetaR8 {
    /// Las tarjetas de una fila miden lo mismo (la más alta manda); la que va sola en su fila mide lo suyo. Estirarla
    /// dejaba «Ingresos netos» vacía de un 40 a un 55 %.
    static func estiraAlto(cuantasEnLaFila: Int) -> Bool {
        cuantasEnLaFila > 1
    }
}

enum AdminHistogramaR8 {

    /// Lo que dice debajo de la gráfica: dónde cae la marca de «ahora» y cuál fue la hora (o el día) más fuerte, con su cifra.
    struct Leyenda: Equatable {
        /// «Ahora · 3 p. m.»; `nil` si la gráfica no lleva marca.
        var ahora: String?
        /// «Lo más fuerte: 1 p. m. · $2,400.00»; `nil` si no hubo ventas.
        var pico: String?
    }

    static func leyenda(puntos: [AdminPuntoGrafica], idAhora: Int?) -> Leyenda {
        var ahora: String? = nil
        if let idAhora {
            for punto in puntos where punto.id == idAhora {
                ahora = "Ahora · \(punto.etiqueta)"
            }
        }
        var pico: String? = nil
        var mejor: AdminPuntoGrafica? = nil
        for punto in puntos where punto.valor > 0 {
            if let actual = mejor {
                if punto.valor > actual.valor { mejor = punto }
            } else {
                mejor = punto
            }
        }
        if let mejor {
            pico = "Lo más fuerte: \(mejor.etiqueta) · \(AdminDineroPanel.texto(mejor.valor))"
        }
        return Leyenda(ahora: ahora, pico: pico)
    }

    /// El orden del eje de la gráfica (ADM-R7-01): los puntos tal como vienen (las horas de 0 a 23, los días de más viejo a
    /// más nuevo), sin repetir. Swift Charts arma un eje de texto en el orden en que ve cada valor; la línea de «ahora» se
    /// declaraba ANTES de las barras y por eso «8» quedaba primero, a la izquierda de las «0», y las demás horas se corrían un
    /// lugar. Con este dominio fijo la línea cae sobre su propia barra.
    static func dominioDelEje(puntos: [AdminPuntoGrafica]) -> [String] {
        var vistos: Set<Int> = []
        var dominio: [String] = []
        for punto in puntos where !vistos.contains(punto.id) {
            vistos.insert(punto.id)
            dominio.append(String(punto.id))
        }
        return dominio
    }

    /// El `id` donde va la línea de «ahora», o `nil` si esa barra no está en la gráfica (una línea sin barra caería fuera del
    /// dominio fijo del eje).
    static func marcaEnElEje(puntos: [AdminPuntoGrafica], idAhora: Int?) -> Int? {
        guard let idAhora else { return nil }
        for punto in puntos where punto.id == idAhora { return idAhora }
        return nil
    }
}

// MARK: Hora en 12 horas (ADM-R7-03)

enum AdminHoraR8 {

    /// «sáb 19 dic · 8:00 p. m.»: la fecha del evento con la hora de 12 horas, como la dicen el detalle y «En vivo». La lista
    /// de Eventos y el ritmo de Hoy decían «13:44» y «14:00» (24 horas) junto a «1:44 p. m.». Vacío si no hay fecha.
    /// (`Formato.fechaEvento` sigue en 24 horas porque la usa también el comprador.)
    static func fechaEvento(_ iso: String?) -> String {
        guard let fecha: Date = Formato.fecha(iso) else { return "" }
        let dia: String = Formato.fechaEvento(iso).components(separatedBy: " · ").first ?? ""
        let hora: String = Formato.hora(fecha)
        return dia.isEmpty ? hora : dia + " · " + hora
    }
}

// MARK: Selector «Próximos / Anteriores» (ADM-R7-04)

enum AdminSelectorR8 {

    /// Con letra grande los dos chips de «Próximos / Anteriores» van uno sobre otro: lado a lado cada uno mide la mitad del
    /// ancho y la palabra se parte a media sílaba («Próxim/os», «Anterio/res»).
    static func enColumna(letraGrande: Bool) -> Bool {
        letraGrande
    }
}

// MARK: Color de las zonas (ADM-R4-08)

/// El color de la barra de cada zona es el que le pone el mapa del comprador: el tramo de precio (`ZonasMapa.tramosDePrecio`,
/// hasta seis, del más barato en azul al más caro en rosa). La paleta del mapa es de fondo negro: sobre la tarjeta clara del
/// admin se oscurece lo justo para que la barra llegue a 3:1 contra la tarjeta (`colorLegible`).
enum AdminColorZonaR8 {

    /// El mínimo contraste de una barra contra la tarjeta (gráficos: WCAG 1.4.11).
    static let minimoDeBarra: Double = 3.0

    /// `id` de la zona → color (`0xRRGGBB`) de su barra.
    static func colores(zonas: [PromotorZona], superficie: UInt32) -> [String: UInt32] {
        let precios: [Double] = zonas.map { (z: PromotorZona) -> Double in z.precio }
        let tramos: [TramoPrecio] = ZonasMapa.tramosDePrecio(precios)
        var salida: [String: UInt32] = [:]
        for zona in zonas {
            let indice: Int = ZonasMapa.tramoDe(tramos, precio: zona.precio)
            guard indice >= 0, indice < tramos.count else { continue }
            salida[zona.id] = colorLegible(base: tramos[indice].color, sobre: superficie, minimo: minimoDeBarra)
        }
        return salida
    }
}

// MARK: Boletos de una orden (ADM-R3-08)

enum AdminPartidaR8 {

    /// El título de una partida. Con el tipo de comprador genérico («General» o ninguno) «1 × General» repetía a «Admisión
    /// general» del renglón de abajo: se dice «1 boleto» y el renglón dice dónde. Con un tipo de verdad («Adulto»), «2 × Adulto».
    static func titulo(cantidad: Int, tipoComprador: String?) -> String {
        let tipo: String = (tipoComprador ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        if tipo.isEmpty || tipo.caseInsensitiveCompare("general") == .orderedSame {
            return AdminFormato.boletos(cantidad)
        }
        return "\(cantidad) × \(tipo)"
    }
}
