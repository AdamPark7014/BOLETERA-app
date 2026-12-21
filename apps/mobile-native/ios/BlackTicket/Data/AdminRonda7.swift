import SwiftUI

// Ronda 7 del Admin (18-12-2026, revisión del capataz de la ronda 5 en iOS): la lógica pura que sostiene las
// correcciones. Nada de aquí dibuja: son cuentas, textos y colores que las pantallas leen y las pruebas
// (`AdminRonda7Tests`) revisan.
//
//  - ADM-R5-01  «Ventas por día»: fecha corta que nunca se corta, días en cero visibles y UN solo orden (cronológico)
//               en la gráfica, en las barras horizontales y en la lista; qué disposición cabe según letra y ancho.
//  - ADM-R5-02/03/06  colores con contraste medido: «En vivo», barras de la gráfica y del histograma, etiquetas.
//  - ADM-R4-08  «Agotado» no va en el verde de éxito.
//  - ADM-R4-01  acciones de la orden repartidas sin hueco.
//  - ADM-R5-04/05  indicadores sin renglón vacío y «Ritmo de ventas» con una sola explicación al pie.
//  - ADM-R4-04  tamaño mínimo de letra en tableta.
//  - ADM-R3-07  sangría del título de la barra.

// MARK: Paleta con contraste medido

/// Todos los colores nuevos de la ronda en un solo lugar, como `0xRRGGBB`, para medirlos con `contrasteWcag` en las
/// dos pieles del admin. Las pantallas los leen de aquí; ninguna pone un color suelto.
enum AdminPaletaR7 {

    /// Cuánto de color lleva el fondo de una píldora teñida («En vivo», «Completada»).
    static let opacidadDeTinte: Double = 0.14

    /// Morado de las barras de «Ventas por día». SÓLIDO: antes cuatro de cinco barras eran este color al 55 %
    /// (lila pálido, 2.09:1 contra la tarjeta). Contra la tarjeta da 4.2:1 en la piel clara y 4.1:1 en la oscura.
    static let barraDeDia: UInt32 = 0x8B5CF6

    /// Qué parte del dorado lleva una barra del histograma de la tarjeta negra (antes 55 %: 2.54:1 contra el negro).
    static let fraccionDeBarraDelHistograma: Double = 0.75

    /// Mezcla `base` con `otro` (0 = base, 1 = otro), canal por canal, en `0xRRGGBB`. Es la misma cuenta de
    /// `AdminColores.mezclar`, pero sobre números, para poderla probar sin dibujar.
    static func mezcla(_ base: UInt32, _ otro: UInt32, _ cuanto: Double) -> UInt32 {
        let t: Double = min(max(cuanto, 0), 1)
        let r: UInt32 = canal((base >> 16) & 0xFF, (otro >> 16) & 0xFF, t)
        let g: UInt32 = canal((base >> 8) & 0xFF, (otro >> 8) & 0xFF, t)
        let b: UInt32 = canal(base & 0xFF, otro & 0xFF, t)
        return (r << 16) | (g << 8) | b
    }

    private static func canal(_ a: UInt32, _ b: UInt32, _ t: Double) -> UInt32 {
        let valor: Double = Double(a) + (Double(b) - Double(a)) * t
        return UInt32(min(max(valor.rounded(), 0), 255))
    }

    /// El color del TEXTO de algo teñido con `color`: espejo de `AdminColores.textoSobreTinte` (más oscuro en la piel
    /// clara, más claro en la oscura o sobre una tarjeta negra).
    static func textoSobreTinte(_ color: UInt32, piel: PielHex, sobreOscuro: Bool = false) -> UInt32 {
        if piel.oscura || sobreOscuro { return mezcla(color, piel.sobreDestacado, 0.30) }
        return mezcla(color, piel.tinta, 0.45)
    }

    /// El fondo de una píldora teñida con `color` puesta sobre `fondo`.
    static func fondoDeTinte(_ color: UInt32, sobre fondo: UInt32) -> UInt32 {
        mezcla(fondo, color, opacidadDeTinte)
    }

    /// El dorado de la marca sobre la tarjeta «destacada» (la negra de Hoy y las píldoras de «Agotado»): la letra del
    /// acento en la piel clara y el acento mismo en la oscura.
    static func dorado(_ piel: PielHex) -> UInt32 {
        piel.oscura ? piel.acento : piel.sobreAcento
    }

    /// Barra del histograma de la tarjeta negra: dorado a `fraccionDeBarraDelHistograma` sobre el fondo de la tarjeta.
    static func barraDelHistograma(_ piel: PielHex) -> UInt32 {
        mezcla(piel.destacado, dorado(piel), fraccionDeBarraDelHistograma)
    }

    /// La barra de «ahora» del histograma: el dorado entero.
    static func barraActualDelHistograma(_ piel: PielHex) -> UInt32 {
        dorado(piel)
    }

    /// Letra de las fechas y los valores de la gráfica de «Ventas por día», sobre la tarjeta.
    static func etiquetaDeGrafica(_ piel: PielHex) -> UInt32 {
        piel.tintaSuave
    }
}

extension AdminZonaAgotada {
    /// «Agotado» se dice con el dorado de la marca y no con el verde de «va bien» (ADM-R4-08): un evento o una zona
    /// agotada no es lo mismo que uno «Adelantado».
    static func esTextoDeAgotado(_ texto: String) -> Bool {
        texto == etiqueta
    }
}

// MARK: Fecha corta

enum AdminFechaCorta {

    /// «2026-12-12» -> «sáb 12». Corta a propósito: va bajo una barra y no se parte ni se corta con «…» (la fecha de
    /// siempre, «sáb 12 de dic», no cabía bajo siete barras). Si el texto no es una fecha, lo devuelve tal cual.
    static func etiqueta(_ dia: String, calendario: Calendar = .current) -> String {
        guard let fecha = PromotorFechas.fechaDelDia(dia, calendario: calendario) else { return dia }
        let formateador = DateFormatter()
        formateador.locale = Formato.idioma
        formateador.timeZone = calendario.timeZone
        formateador.setLocalizedDateFormatFromTemplate("EEEd")
        return formateador.string(from: fecha).replacingOccurrences(of: ".", with: "")
    }

    /// «2026-12-12» de una fecha (con el año de 4 cifras y mes y día de 2).
    static func clave(_ fecha: Date, calendario: Calendar = .current) -> String {
        let partes = calendario.dateComponents([.year, .month, .day], from: fecha)
        let anio: Int = partes.year ?? 0
        let mes: Int = partes.month ?? 0
        let dia: Int = partes.day ?? 0
        return String(format: "%04d-%02d-%02d", anio, mes, dia)
    }
}

// MARK: Ventas por día

/// Un día de «Ventas por día»: con venta o en cero.
struct AdminDiaVenta: Identifiable, Equatable {
    /// «2026-12-12».
    let id: String
    /// «sáb 12».
    let etiqueta: String
    let ingreso: Double
    let boletos: Int
    /// El día más nuevo de la serie (el último, abajo en la lista y a la derecha en la gráfica).
    let esUltimo: Bool

    var tieneVentas: Bool { boletos > 0 || ingreso > 0 }
}

/// Cómo se dibuja «Ventas por día».
enum AdminDisposicionDias: Equatable {
    /// Columnas con la fecha debajo y el valor encima (letra normal y ancho de sobra).
    case barrasVerticales
    /// Una fila por día: fecha, barra y valor (letra grande o poco ancho).
    case barrasHorizontales
}

enum AdminVentasPorDiaR7 {

    /// Días que lleva la gráfica de columnas: con más, las fechas se pisarían.
    static let diasDeLaGrafica = 7
    /// Días que lleva la lista (y las barras horizontales).
    static let diasDeLaLista = 10
    /// Con menos días con venta que estos no hay línea que ver: solo la lista.
    static let minimoDeDiasConVenta = 2
    /// Separación entre columnas de la gráfica (la misma que usa la vista).
    static let separacionDeColumnas: CGFloat = 6
    /// Tamaño de la letra de los valores y las fechas bajo las barras.
    static let puntosDeEtiqueta: CGFloat = 12

    private struct Entrada {
        let clave: String
        let fecha: Date
        let dia: PromotorDia
    }

    /// Los últimos `maximo` días DE CALENDARIO que terminan en el último día con venta, del más viejo al más nuevo. Un
    /// día sin venta entre dos con venta se queda en la serie con valor 0 (antes se saltaba y la gráfica parecía continua
    /// cuando no lo era). La serie no arranca antes del primer día con venta. Un día con fecha rota se salta. La gráfica
    /// y la lista salen de esta misma función: mismo orden (cronológico, el más nuevo al final) y los mismos días.
    static func serie(_ dias: [PromotorDia], maximo: Int, calendario: Calendar = .current) -> [AdminDiaVenta] {
        var entradas: [Entrada] = []
        var vistas: Set<String> = []
        for dia in dias {
            guard dia.boletos > 0 || dia.ingreso > 0 else { continue }
            guard let fecha = PromotorFechas.fechaDelDia(dia.dia, calendario: calendario) else { continue }
            let clave: String = AdminFechaCorta.clave(fecha, calendario: calendario)
            if vistas.contains(clave) { continue }
            vistas.insert(clave)
            entradas.append(Entrada(clave: clave, fecha: fecha, dia: dia))
        }
        if entradas.isEmpty { return [] }
        entradas.sort { (a: Entrada, b: Entrada) -> Bool in a.fecha < b.fecha }
        guard let primera = entradas.first, let ultima = entradas.last else { return [] }

        var porClave: [String: PromotorDia] = [:]
        for entrada in entradas { porClave[entrada.clave] = entrada.dia }

        let tope: Int = max(1, maximo)
        var inicio: Date = ultima.fecha
        if tope > 1, let anterior = calendario.date(byAdding: .day, value: -(tope - 1), to: ultima.fecha) {
            inicio = anterior
        }
        // Antes del primer día con venta no hay nada que enseñar: la serie no arranca con barras vacías.
        if inicio < primera.fecha { inicio = primera.fecha }

        var claves: [String] = []
        var cursor: Date = inicio
        while cursor <= ultima.fecha && claves.count < tope {
            claves.append(AdminFechaCorta.clave(cursor, calendario: calendario))
            guard let siguiente = calendario.date(byAdding: .day, value: 1, to: cursor) else { break }
            cursor = siguiente
        }

        var salida: [AdminDiaVenta] = []
        for (indice, clave) in claves.enumerated() {
            let dia: PromotorDia? = porClave[clave]
            salida.append(AdminDiaVenta(
                id: clave,
                etiqueta: AdminFechaCorta.etiqueta(clave, calendario: calendario),
                ingreso: dia?.ingreso ?? 0,
                boletos: dia?.boletos ?? 0,
                esUltimo: indice == claves.count - 1))
        }
        return salida
    }

    /// ¿Hay línea de venta que dibujar? Hacen falta al menos dos días CON venta en la serie.
    static func hayGrafica(_ serie: [AdminDiaVenta]) -> Bool {
        var conVenta: Int = 0
        for dia in serie where dia.tieneVentas { conVenta += 1 }
        return conVenta >= minimoDeDiasConVenta
    }

    /// El valor más alto de la serie (techo de las barras). Nunca menos de 1.
    static func techo(_ serie: [AdminDiaVenta]) -> Double {
        var maximo: Double = 0
        for dia in serie { maximo = max(maximo, dia.ingreso) }
        return max(maximo, 1)
    }

    /// Qué parte (0 a 1) del techo llena una barra.
    static func fraccion(_ valor: Double, techo: Double) -> Double {
        if techo <= 0 { return 0 }
        return min(max(valor / techo, 0), 1)
    }

    /// El valor encima de una barra vertical: corto («$4,000», «$250 mil»).
    static func valorCorto(_ dia: AdminDiaVenta) -> String {
        AdminVentasPorDia.valorCorto(dia.ingreso)
    }

    /// El valor de una fila horizontal o de la lista: entero («$10,400»).
    static func valorCompleto(_ dia: AdminDiaVenta) -> String {
        Formato.pesos(dia.ingreso)
    }

    /// El renglón de la lista: «2 boletos · $3,600», o «Sin ventas» en un día en cero.
    static func textoDelDia(_ dia: AdminDiaVenta) -> String {
        if !dia.tieneVentas { return sinVentas }
        var partes: [String] = []
        if let boletos = AdminOrdenesTexto.boletos(dia.boletos) { partes.append(boletos) }
        partes.append(valorCompleto(dia))
        return partes.joined(separator: " · ")
    }

    static let sinVentas = "Sin ventas"

    /// Solo los boletos de un día («2 boletos»), o «Sin ventas»: el renglón de las barras horizontales, donde el valor ya
    /// va a la derecha de la barra. Vacío si el día trae dinero pero ninguna partida.
    static func textoDeBoletos(_ dia: AdminDiaVenta) -> String {
        if !dia.tieneVentas { return sinVentas }
        return AdminOrdenesTexto.boletos(dia.boletos) ?? ""
    }

    /// La frase que lee VoiceOver de toda la gráfica: un día tras otro, en el orden de la pantalla.
    static func resumenAccesible(_ serie: [AdminDiaVenta]) -> String {
        var frases: [String] = []
        for dia in serie {
            frases.append("\(dia.etiqueta): \(dia.tieneVentas ? valorCompleto(dia) : sinVentas)")
        }
        return frases.joined(separator: ". ")
    }

    // MARK: Qué disposición cabe

    /// Ancho aproximado de un texto en `puntos` de letra y a una escala de Dynamic Type. Cifras y «$» miden 0.6 em; los
    /// signos, 0.3; lo demás, 0.55. Es una cota un poco alta a propósito (mide de más, nunca de menos).
    static func anchoEstimado(_ texto: String, puntos: CGFloat, escala: CGFloat) -> CGFloat {
        var em: CGFloat = 0
        for caracter in texto {
            if caracter == "," || caracter == "." || caracter == ":" || caracter == " " || caracter == "·" {
                em += 0.3
            } else if caracter.isNumber || caracter == "$" {
                em += 0.6
            } else {
                em += 0.55
            }
        }
        return em * puntos * escala
    }

    /// Lo más ancho que sale bajo o sobre una barra: la fecha corta o el valor corto.
    static func anchoNecesarioPorBarra(_ serie: [AdminDiaVenta], escala: CGFloat) -> CGFloat {
        var mayor: CGFloat = 0
        for dia in serie {
            mayor = max(mayor, anchoEstimado(dia.etiqueta, puntos: puntosDeEtiqueta, escala: escala))
            mayor = max(mayor, anchoEstimado(valorCorto(dia), puntos: puntosDeEtiqueta, escala: escala))
        }
        return mayor
    }

    /// Columnas si todo cabe; filas horizontales si la letra es grande (desde 1.3, como el resto de la app) o si el valor
    /// o la fecha de una barra no caben en su columna. Con letra grande las columnas de la gráfica se encimaban
    /// («$10,40$10,40$10,400») y la fecha se cortaba con «…».
    static func disposicion(escalaDeLetra: CGFloat, ancho: CGFloat, serie: [AdminDiaVenta]) -> AdminDisposicionDias {
        if escalaDeLetra >= Adaptable.letraGrande { return .barrasHorizontales }
        if serie.isEmpty { return .barrasVerticales }
        let cuantas: CGFloat = CGFloat(serie.count)
        let columna: CGFloat = (ancho - separacionDeColumnas * (cuantas - 1)) / cuantas
        let necesario: CGFloat = anchoNecesarioPorBarra(serie, escala: escalaDeLetra)
        return necesario <= columna ? .barrasVerticales : .barrasHorizontales
    }
}

// MARK: Acciones de la orden

enum AdminAccionesOrdenR7 {

    /// Cuántas acciones lleva cada renglón cuando caben `maximoPorFila` por renglón: parejo y sin hueco (3 acciones con
    /// 2 por renglón: 2 y 1, y la sola ocupa todo el ancho; 4 con 3: 2 y 2). `[]` si no hay acciones.
    static func repartir(cantidad: Int, maximoPorFila: Int) -> [Int] {
        if cantidad <= 0 { return [] }
        let maximo: Int = max(1, maximoPorFila)
        let renglones: Int = (cantidad + maximo - 1) / maximo
        let base: Int = cantidad / renglones
        let sobran: Int = cantidad % renglones
        var salida: [Int] = []
        for indice in 0..<renglones {
            salida.append(indice < sobran ? base + 1 : base)
        }
        return salida
    }

    /// Las acciones partidas en renglones según `repartir`.
    static func renglones<T>(_ elementos: [T], maximoPorFila: Int) -> [[T]] {
        let tamanos: [Int] = repartir(cantidad: elementos.count, maximoPorFila: maximoPorFila)
        var salida: [[T]] = []
        var inicio: Int = 0
        for tamano in tamanos {
            salida.append(Array(elementos[inicio..<(inicio + tamano)]))
            inicio += tamano
        }
        return salida
    }
}

// MARK: Indicadores de Hoy

enum AdminKpiR7 {

    /// ¿La tarjeta de indicador lleva el renglón de «vs. ayer»? Solo si hay dato, o si la pantalla pide decir «sin dato»
    /// en la tarjeta. Sin renglón la tarjeta se compacta (antes reservaba 108 pt aunque no hubiera nada que decir).
    static func muestraVariacion(tendencia: AdminTendencia, mostrarSinReferencia: Bool) -> Bool {
        mostrarSinReferencia || tendencia != .sinReferencia
    }
}

// MARK: Ritmo de ventas

enum AdminRitmoPieR7 {

    /// Lo que quiere decir cada estado, dicho una sola vez al pie de la sección (antes se repetía en cada fila).
    private static let significados: [(String, String)] = [
        ("Adelantado", "vende más rápido de lo normal para los días que faltan."),
        ("Agotado", "se vendieron todos los boletos a la venta."),
        ("Vigilar", "va un poco abajo del ritmo esperado; conviene vigilarlo."),
        ("Atrasado", "va abajo del ritmo esperado por la fecha."),
        ("Muy atrasado", "va muy abajo del ritmo esperado por la fecha."),
    ]

    /// Las líneas del pie: la de la raya (si alguna barra la lleva) y el significado de cada estado que SÍ salió en las
    /// filas, en un orden fijo y sin repetir.
    static func lineas(estados: [String], hayRaya: Bool) -> [String] {
        var salida: [String] = []
        if hayRaya { salida.append(AdminSemaforo.leyenda) }
        for (estado, frase) in significados where estados.contains(estado) {
            salida.append("\(estado): \(frase)")
        }
        return salida
    }

    /// Dos columnas de tarjetas de ritmo desde que el ancho útil da para dos (iPad, teléfono acostado): la lista ya no
    /// llega a 1,000 pt de ancho con texto chico.
    static func columnas(columnasDeLaPantalla: Int) -> Int {
        columnasDeLaPantalla >= 2 ? 2 : 1
    }
}

// MARK: Tableta

enum AdminEscalaTabletR7 {

    /// El tamaño de letra más chico que se permite: en tableta (clase regular y 600 pt o más) nada de lo que se lee baja de
    /// ~13 pt; el tamaño que el usuario eligió, si es mayor, se respeta. En teléfono, sin mínimo.
    static func tamanoMinimo(ancho: CGFloat, claseRegular: Bool) -> DynamicTypeSize {
        (claseRegular && ancho >= Adaptable.corteMedia) ? DynamicTypeSize.xLarge : DynamicTypeSize.xSmall
    }
}

// MARK: Título de la barra

enum AdminTituloR7 {

    /// En iOS 26 el título de la barra (a la izquierda, sin burbuja) queda a unos 9 pt del margen de la búsqueda y de las
    /// tarjetas (16 pt). Esta sangría lo alinea con ellos.
    static let sangriaEnIOS26: CGFloat = 9
}
