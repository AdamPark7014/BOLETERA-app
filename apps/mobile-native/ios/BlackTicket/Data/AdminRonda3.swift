import CoreGraphics
import Foundation

// Ronda 3 del capataz para el Admin en iOS: lo que Android cerró en el commit aa8bafa (`AdminDisenoTest.kt`).
// Todo lo de este archivo es lógica pura (sin SwiftUI) para probarla sin pantalla (`AdminRonda3Tests`):
//  - disposición por ancho real (riel o barra, dos paneles, columnas),
//  - letra grande (tope de la barra, cuándo se apila la tarjeta del evento),
//  - etiqueta del evento (Borrador, Agotado, Adelantado, semáforo),
//  - eventos agrupados por periodo,
//  - secciones del detalle del evento y cuál va activa al desplazarse,
//  - textos de órdenes, de Hoy y del dinero sin repetir ni adivinar,
//  - cortes de línea sin huérfanos.

// MARK: Disposición por ancho real

enum AdminDisposicion {

    /// Desde este ancho, Eventos y Órdenes reparten lista y detalle en dos paneles. Ronda 8 (ADM-R6-03): baja de 840 a 744
    /// (el iPad más angosto en vertical) para que el detalle ya no abra una hoja de alto completo con la mitad vacía; la lista
    /// cede ancho (`AdminTabletaR8.anchoLista`) para que el detalle conserve al menos 360 pt.
    static let anchoMinDosPaneles: CGFloat = 744
    /// Y desde este alto: un teléfono acostado (844 x 390) no alcanza para dos paneles.
    static let altoMinDosPaneles: CGFloat = 480
    /// Ancho de la lista cuando hay dos paneles; el detalle toma el resto, centrado y con tope.
    static let anchoLista: CGFloat = 400
    /// Desde este ancho útil (sin márgenes) las tarjetas de Hoy y de Órdenes van en dos columnas.
    static let anchoMinDosColumnas: CGFloat = 600

    /// Riel a la izquierda (desde 600 pt) o barra abajo. Mide el ancho real de la ventana, no la orientación.
    static func usaRiel(ancho: CGFloat) -> Bool {
        Adaptable.usaRiel(ancho: ancho)
    }

    /// Lista y detalle juntos (Eventos y Órdenes): con ancho y alto de sobra. En las demás pestañas, una sola columna.
    static func usaDosPaneles(ancho: CGFloat, alto: CGFloat, enEventos: Bool) -> Bool {
        enEventos && ancho >= anchoMinDosPaneles && alto >= altoMinDosPaneles
    }

    /// Columnas de tarjetas según el ancho útil del contenido: 1 en teléfono vertical, 2 desde 600 pt.
    static func columnasDeTarjetas(anchoUtil: CGFloat) -> Int {
        anchoUtil >= anchoMinDosColumnas ? 2 : 1
    }

    // MARK: Letra grande

    /// La barra (o riel) de navegación no crece más que esto con la letra del sistema.
    static let topeLetraBarra: CGFloat = 1.3

    /// La escala de letra que usa la barra de navegación: la del sistema, con tope.
    static func escalaDeLetraEnBarra(_ escala: CGFloat) -> CGFloat {
        min(escala, topeLetraBarra)
    }

    /// Desde esta escala la tarjeta del evento baja el porcentaje y la etiqueta debajo del título.
    static let letraGrandeTarjeta: CGFloat = 1.15
    /// Con una tarjeta más angosta que esto (teléfono chico, panel de tableta) también se apila.
    static let anchoMinLadoALado: CGFloat = 340

    /// ¿El porcentaje baja debajo del texto? Con letra grande o tarjeta angosta. Así el título y la sede mandan
    /// sobre el porcentaje y la etiqueta, y nada se corta.
    static func tarjetaApilada(escalaDeLetra: CGFloat, anchoTarjeta: CGFloat) -> Bool {
        escalaDeLetra > letraGrandeTarjeta || anchoTarjeta < anchoMinLadoALado
    }
}

// MARK: Etiqueta del evento

/// La palabra que acompaña a cada evento en la lista.
struct AdminEtiquetaEvento: Equatable {
    let texto: String
    let tono: AdminTono
    /// Viene del semáforo del ritmo de venta (la tarjeta ya lo dice abajo, con su explicación).
    let esDeRiesgo: Bool
}

enum AdminEtiquetaDeEvento {

    /// Cuánto por delante del ritmo esperado (fracción del aforo) hace falta para decir «Adelantado».
    static let adelantoMinimo: Double = 0.05

    /// Sin una sola venta no hay verde ni azul: se dice eso, en neutro. A un día o menos de la función, ya va atrasado.
    static let sinVentas = "Sin ventas aún"
    /// Hay ventas, pero la fecha todavía no pide nada con qué comparar.
    static let enVenta = "En venta"

    /// Días de calendario (hora de México) que faltan; 0 = hoy. Sin fecha, `nil`.
    static func diasPara(_ inicia: String?, ahora: Date = Date()) -> Int? {
        guard let fecha = Formato.fecha(inicia) else { return nil }
        var calendario = Calendar(identifier: .gregorian)
        calendario.timeZone = TimeZone(identifier: "America/Mexico_City") ?? .current
        return calendario.dateComponents(
            [.day], from: calendario.startOfDay(for: ahora), to: calendario.startOfDay(for: fecha)).day
    }

    /// Manda el estado cuando el evento no está a la venta («Borrador», «Terminado»: un borrador no va «al
    /// corriente»), luego «Agotado», luego «Adelantado» o el semáforo. `nil` = no hay nada que decir (a la venta y
    /// sin ritmo que comparar).
    static func para(
        estado: String, vendidos: Int, capacidad: Int, riesgo: AdminNivelRiesgo?, esperado: Double?,
        ventasConocidas: Bool = true, inicia: String? = nil, ahora: Date = Date()
    ) -> AdminEtiquetaEvento? {
        let e = estado.uppercased()
        let terminado = e == "COMPLETED" || e == "CANCELLED"
        if e == "DRAFT" || terminado || e == "RESCHEDULED" {
            return delEstado(estado)
        }
        if capacidad > 0 && vendidos >= capacidad {
            return AdminEtiquetaEvento(texto: "Agotado", tono: .exito, esDeRiesgo: false)
        }
        if ventasConocidas, capacidad > 0, vendidos <= 0, riesgo != nil {
            if let dias = diasPara(inicia, ahora: ahora), dias <= 1 {
                return AdminEtiquetaEvento(texto: AdminNivelRiesgo.enRiesgo.etiquetaCorta, tono: .peligro, esDeRiesgo: true)
            }
            return AdminEtiquetaEvento(texto: sinVentas, tono: .neutro, esDeRiesgo: true)
        }
        if riesgo != nil, let esperado, Formato.pct(esperado * 100) <= 0 {
            return AdminEtiquetaEvento(texto: enVenta, tono: .neutro, esDeRiesgo: false)
        }
        if let riesgo, riesgo == .alCorriente, let esperado, capacidad > 0 {
            let avance = min(1, max(0, Double(vendidos) / Double(capacidad)))
            if ((avance - esperado) * 100).rounded() >= adelantoMinimo * 100 {
                return AdminEtiquetaEvento(texto: "Adelantado", tono: .exito, esDeRiesgo: false)
            }
        }
        if let riesgo {
            return AdminEtiquetaEvento(texto: riesgo.etiquetaCorta, tono: riesgo.tono, esDeRiesgo: true)
        }
        if e != "SCHEDULED" {
            return delEstado(estado)
        }
        return nil
    }

    private static func delEstado(_ estado: String) -> AdminEtiquetaEvento {
        AdminEtiquetaEvento(
            texto: AdminEtiquetas.estadoEvento(estado),
            tono: AdminEtiquetas.tonoEvento(estado),
            esDeRiesgo: false)
    }

    /// La etiqueta de la ficha de un evento (con o sin cifras de venta).
    static func para(ficha: AdminEventoFicha) -> AdminEtiquetaEvento? {
        para(
            estado: ficha.estado,
            vendidos: ficha.vendidos ?? 0,
            capacidad: ficha.capacidadEsDeVenta ? (ficha.capacidad ?? 0) : 0,
            riesgo: ficha.riesgo,
            esperado: ficha.ritmoEsperado,
            ventasConocidas: ficha.vendidos != nil,
            inicia: ficha.inicia)
    }

    /// La de una fila de «Ocupación por evento» (Reportes): la misma palabra que la lista de Eventos, no la del semáforo suelto.
    static func para(ritmo: AdminRitmoEvento) -> AdminEtiquetaEvento? {
        para(
            estado: ritmo.estado,
            vendidos: ritmo.vendidos,
            capacidad: ritmo.capacidad,
            riesgo: ritmo.riesgo,
            esperado: ritmo.ritmoEsperado,
            inicia: ritmo.inicia)
    }

    /// La de una tarjeta de la lista: con ficha si la hay; si no, solo se sabe el estado del evento.
    static func para(evento: AdminEvento, ficha: AdminEventoFicha?) -> AdminEtiquetaEvento? {
        if let ficha { return para(ficha: ficha) }
        return para(estado: evento.estado, vendidos: 0, capacidad: 0, riesgo: nil, esperado: nil)
    }
}

// MARK: Eventos agrupados

struct AdminGrupoEventos: Equatable, Identifiable {
    let titulo: String
    let eventos: [AdminEvento]
    var id: String { titulo }
}

/// Una línea de la lista de eventos: el encabezado de un periodo o una fila de tarjetas. La lista es UNA sola colección
/// plana con identificador propio de cada línea: con `ForEach` dentro de `ForEach` y la posición como identificador,
/// `LazyVStack` repetía los mismos números en cada grupo y dejaba los meses vacíos o con tarjetas de otro grupo
/// (capturas del iPad y del iPhone, ronda 3).
enum AdminLineaEventos: Equatable, Identifiable {
    case encabezado(String)
    case fila(grupo: String, eventos: [AdminEvento])

    var id: String {
        switch self {
        case .encabezado(let titulo):
            return "encabezado|\(titulo)"
        case .fila(let grupo, let eventos):
            return "fila|\(grupo)|" + eventos.map { (e: AdminEvento) -> String in e.id }.joined(separator: ",")
        }
    }

    /// Las líneas de los grupos, con `columnas` tarjetas por fila. El grupo sin título (o el «Próximos» de una lista
    /// corta) no lleva encabezado.
    static func armar(grupos: [AdminGrupoEventos], columnas: Int) -> [AdminLineaEventos] {
        var lineas: [AdminLineaEventos] = []
        for grupo in grupos {
            if !grupo.titulo.isEmpty && grupo.titulo != AdminAgrupacion.tituloSinGrupos {
                lineas.append(.encabezado(grupo.titulo))
            }
            for fila in Adaptable.partirEnFilas(grupo.eventos, columnas: columnas) {
                lineas.append(.fila(grupo: grupo.titulo, eventos: fila))
            }
        }
        return lineas
    }
}

enum AdminAgrupacion {

    /// Hasta cuántos eventos caben en una sola lista sin encabezados por periodo.
    static let eventosSinGrupos = 6
    /// Los primeros días que se agrupan juntos.
    static let diasDeLaSemana = 7
    static let tituloSinGrupos = "Próximos"
    static let tituloSemana = "Próximos 7 días"
    static let tituloSinFecha = "Sin fecha"

    /// Agrupa los eventos que vienen (ya en orden de fecha) en «Próximos 7 días» y un grupo por mes; los que no
    /// traen fecha van al final. Con pocos eventos no se agrupa: un solo grupo «Próximos».
    static func agruparProximos(_ lista: [AdminEvento], ahora: Date = Date()) -> [AdminGrupoEventos] {
        if lista.isEmpty { return [] }
        if lista.count <= eventosSinGrupos {
            return [AdminGrupoEventos(titulo: tituloSinGrupos, eventos: lista)]
        }
        var porTitulo: [String: [AdminEvento]] = [:]
        var orden: [String] = []
        var sinFecha: [AdminEvento] = []
        for evento in lista {
            guard let dias = Formato.diasDeCalendarioHasta(evento.inicia, ahora: ahora) else {
                sinFecha.append(evento)
                continue
            }
            let clave = dias < diasDeLaSemana ? tituloSemana : mesYAnio(evento.inicia)
            if porTitulo[clave] == nil { orden.append(clave) }
            porTitulo[clave, default: []].append(evento)
        }
        var grupos: [AdminGrupoEventos] = []
        for titulo in orden {
            grupos.append(AdminGrupoEventos(titulo: titulo, eventos: porTitulo[titulo] ?? []))
        }
        if !sinFecha.isEmpty {
            grupos.append(AdminGrupoEventos(titulo: tituloSinFecha, eventos: sinFecha))
        }
        return grupos
    }

    private static let formatoMes: DateFormatter = {
        let f = DateFormatter()
        f.locale = Formato.idioma
        f.timeZone = Formato.zona
        f.dateFormat = "LLLL yyyy"
        return f
    }()

    /// «Diciembre 2026»: el mes de un instante en hora de México, con mayúscula; vacío si no hay fecha.
    static func mesYAnio(_ iso: String?) -> String {
        guard let fecha = Formato.fecha(iso) else { return "" }
        let texto = formatoMes.string(from: fecha)
        guard let primera = texto.first else { return "" }
        return String(primera).uppercased() + String(texto.dropFirst())
    }
}

// MARK: Secciones del detalle del evento

/// Las secciones del detalle: cada chip fijo lleva a la suya y se marca la que se está viendo.
enum AdminSeccionEvento: String, CaseIterable, Identifiable {
    case resumen
    case zonas
    case dias
    case dinero

    var id: String { rawValue }

    var titulo: String {
        switch self {
        case .resumen: return "Resumen"
        case .zonas: return "Zonas"
        case .dias: return "Días"
        case .dinero: return "Dinero"
        }
    }
}

/// Un renglón que se ve: su lugar en la lista de secciones y a cuántos puntos está del borde de arriba.
struct AdminSeccionVisible: Equatable {
    let indice: Int
    let desfase: Int
}

enum AdminSeccionesEvento {

    /// Hasta dónde sube una sección para contar como «la que estás viendo»: casi pegada al borde de arriba.
    static let umbral: CGFloat = 24

    /// Las secciones que se dibujan. Sin órdenes no hay «Días» (no hay nada que contar) y «Dinero» es una sola frase.
    static func visibles(hayZonas: Bool, hayDias: Bool, sinOrdenes: Bool, conDinero: Bool) -> [AdminSeccionEvento] {
        var lista: [AdminSeccionEvento] = [.resumen]
        if hayZonas { lista.append(.zonas) }
        if hayDias && !sinOrdenes { lista.append(.dias) }
        if conDinero { lista.append(.dinero) }
        return lista
    }

    /// Qué chip se prende: la última sección cuyo inicio ya llegó arriba (o ya pasó). `indices` son los lugares de las
    /// secciones en orden; `visibles`, lo que se ve con su desfase; `umbral`, la tolerancia. Arriba del todo (solo
    /// la cabecera, nada medido) se prende la primera.
    static func activa(indices: [Int], visibles: [AdminSeccionVisible], umbral: Int) -> Int {
        guard let primero = visibles.map({ (v: AdminSeccionVisible) -> Int in v.indice }).min() else { return 0 }
        var i = indices.count - 1
        while i >= 0 {
            let lugar = indices[i]
            if let visible = visibles.first(where: { (v: AdminSeccionVisible) -> Bool in v.indice == lugar }),
               visible.desfase <= umbral {
                return i
            }
            if lugar < primero { return i }
            i -= 1
        }
        return 0
    }

    /// Cuánto hueco se deja al final para que hasta la última sección pueda subir al borde de arriba: sin él, las
    /// secciones cortas del final nunca llegaban arriba y los saltos de «Días» y «Dinero» no se notaban.
    static func huecoFinal(alturaVista: CGFloat, alturaUltima: CGFloat, relleno: CGFloat) -> CGFloat {
        max(0, alturaVista - alturaUltima - relleno)
    }
}

// MARK: Dinero sin repetir ni adivinar

enum AdminDineroTexto {

    /// El evento no tiene órdenes: una sola frase en lugar de ocho renglones en $0.
    static let sinOrdenes = "No hay órdenes ligadas a este evento, así que no hay cobros ni ventas por día que mostrar."
    /// Hay órdenes pero ninguna cobrada.
    static let sinCobros = "Todavía no se cobra nada por órdenes de este evento."
}

// MARK: Órdenes

enum AdminOrdenesTexto {

    /// Lo que dice la lista cuando no hay órdenes: nunca culpa a «los filtros» cuando lo que no apareció fue un texto.
    static func mensajeVacias(_ consulta: AdminOrdenesConsulta) -> (titulo: String, detalle: String) {
        let texto = consulta.texto.trimmingCharacters(in: .whitespacesAndNewlines)
        let hayFiltros = consulta.cantidadDeFiltros > 0
        if texto.isEmpty && !hayFiltros {
            return ("Todavía no hay órdenes", "Cuando alguien compre, su orden aparecerá aquí.")
        }
        if !texto.isEmpty {
            let otros = consulta.filtro != .todas || consulta.canal != nil || consulta.evento != nil
                || consulta.zona != nil
            let conFecha = consulta.rango != .cualquiera
            let frase: String
            if otros {
                frase = "Buscamos ese texto en folio, correo y nombre. Prueba con otra palabra o quita alguno de los filtros."
            } else if conFecha {
                frase = "Buscamos ese texto en folio, correo y nombre. Revisa cómo está escrito o cambia la fecha."
            } else {
                frase = "Buscamos ese texto en folio y correo, y en el nombre de los últimos 90 días. Revisa cómo está escrito."
            }
            return ("Nada con «\(texto)»", frase)
        }
        return ("No hay órdenes así", "Con esos filtros no apareció nada. Prueba quitando alguno.")
    }

    /// «2 boletos»; `nil` cuando la orden no trae partidas (órdenes sembradas o importadas): no se dice «0 boletos»
    /// de una orden cobrada.
    static func boletos(_ cantidad: Int) -> String? {
        cantidad > 0 ? AdminFormato.boletos(cantidad) : nil
    }
}

// MARK: Hoy

enum AdminHoyTexto {

    /// Lo que dice la tarjeta de «Vendido hoy» mientras no entra la primera orden.
    static let lineaSinVentas = "Todavía no hay ventas hoy. En cuanto entre la primera orden la verás aquí."

    /// ¿Todavía no se vende nada hoy? Entonces la tarjeta no repite ceros ni dibuja 24 barras vacías.
    static func sinVentasHoy(ventas: Double, ordenes: Int, hayVentasEnLaGrafica: Bool) -> Bool {
        ventas <= 0 && ordenes == 0 && !hayVentasEnLaGrafica
    }

    /// Lo que dice la alerta de ritmo: los números se quedan pegados a su palabra (sin «80 %» partido ni «%» solo).
    static func textoDeAlerta(real: Int, esperado: Int, otras: Int) -> String {
        var texto = "Lleva \(real)\u{00A0}% vendido y por la fecha debería ir en\u{00A0}\(esperado)\u{00A0}%."
        if otras > 0 {
            texto += " Y \(otras)\u{00A0}más van igual."
        }
        return texto
    }
}

// MARK: Texto sin cortes feos

enum AdminTextoSinCortes {

    private static let espacioFijo = "\u{00A0}"

    /// Une trozos con « · » de modo que un renglón solo se parta ENTRE trozos: «en 5 días» nunca deja «días» solo y
    /// el punto no abre un renglón. Es para fechas y horas, que son cortas.
    static func unirSinPartir(_ partes: [String]) -> String {
        var limpias: [String] = []
        for parte in partes {
            let t = parte.trimmingCharacters(in: .whitespaces)
            if !t.isEmpty { limpias.append(t.replacingOccurrences(of: " ", with: espacioFijo)) }
        }
        return limpias.joined(separator: espacioFijo + "· ")
    }

    /// Igual, pero cada trozo sí puede partirse por sus espacios («Arena Monterrey · Monterrey»): los nombres pueden
    /// ser largos.
    static func unirLugares(_ partes: [String]) -> String {
        var limpias: [String] = []
        for parte in partes {
            let t = parte.trimmingCharacters(in: .whitespaces)
            if !t.isEmpty { limpias.append(t) }
        }
        return limpias.joined(separator: espacioFijo + "· ")
    }

    /// Pega la última palabra a la anterior: «Función 2» no deja el «2» solo en el renglón de abajo.
    static func sinHuerfano(_ texto: String) -> String {
        let t = texto.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let indice = t.lastIndex(of: " "), indice > t.startIndex else { return t }
        let antes = String(t[t.startIndex..<indice])
        let despues = String(t[t.index(after: indice)...])
        return antes + espacioFijo + despues
    }

    /// «dom 13 dic · 20:00 · en 5 días» con cortes solo entre trozos.
    static func fechaYCuando(_ iso: String?, ahora: Date = Date()) -> String {
        unirSinPartir(AdminFormato.fechaYCuando(iso, ahora: ahora).components(separatedBy: " · "))
    }

    /// «Arena Monterrey · Monterrey»: la sede y la ciudad, partibles solo entre una y otra o por sus espacios.
    static func lugar(recinto: String?, ciudad: String?) -> String {
        unirLugares([recinto ?? "", ciudad ?? ""])
    }
}

// MARK: Sesión vencida

extension AdminErrores {

    /// Un 401: la sesión venció. `ApiClient` ya avisó a la sesión (la app vuelve a «Entrar» con su aviso); aquí solo se
    /// evita enseñar un error técnico mientras esa pantalla llega.
    static func esSesionVencida(_ error: Error) -> Bool {
        (error as? ApiError)?.esNoAutorizado ?? false
    }

    static let tituloSesionVencida = "Tu sesión venció"
    static let detalleSesionVencida = "Por seguridad hay que volver a entrar con tu correo y tu contraseña."
}
