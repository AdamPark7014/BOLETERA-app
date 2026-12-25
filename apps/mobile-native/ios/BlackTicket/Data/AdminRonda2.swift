import Foundation

// Ronda 2 del admin: lógica pura que lleva a iOS lo que Android ya trae (commit dbc8057).
// Nada de este archivo toca la red ni la pantalla, así se prueba sola (`AdminPromotorRonda2Tests`).
//
//  - «vs. ayer a esta hora» y el mismo día de la semana pasada (en vez del día completo del servidor).
//  - Días relativos por calendario de México (un evento de hoy a las 20:00 es «hoy», no «mañana»).
//  - Filtros de la lista de órdenes (`GET admin/orders`: search, status, channel, eventId, offerId, from, to).
//  - Permisos de las acciones de una orden (reembolso y reenvío) por rol.
//  - Mejores y peores zonas, grupos de zonas y el texto del semáforo.
//  - Cifras del Perfil.

// MARK: Hoy contra otro día a la misma hora

/// Si una línea de comparación es buena noticia, mala o solo un dato.
enum AdminTonoComparacion: Equatable {
    case sube
    case baja
    case neutro
}

struct AdminLineaComparacion: Equatable {
    let texto: String
    let tono: AdminTonoComparacion
}

/// Lo vendido en otro día, de las 00:00 a la misma hora de hoy, y cómo va hoy contra eso.
struct AdminComparativo: Equatable {
    /// «ayer» o «el sábado pasado»: se escribe después de «vs.».
    let nombre: String
    let ventas: Double
    let boletos: Int
    let ordenes: Int
    /// Cambio en %; `nil` cuando no hay con qué comparar o es muy temprano para que diga algo.
    let variacionVentas: Double?
    let variacionBoletos: Double?
}

enum AdminComparacion {

    /// Hasta qué hora de la mañana un «hoy $0» no se compara en %: -100 % a la 1 a. m. no dice nada.
    static let horaDesdeQueSeCompara = 12

    /// Cambio de hoy contra otro día a la misma hora, en %. `nil` si el otro día va en $0 o si hoy va en $0
    /// de madrugada, cuando todavía nadie tuvo tiempo de vender.
    static func variacionDeHoy(hoy: Double, antes: Double, hora: Int) -> Double? {
        if antes <= 0 { return nil }
        if hoy <= 0 && hora < horaDesdeQueSeCompara { return nil }
        return (hoy - antes) / antes * 100
    }

    /// «el sábado pasado»: el nombre del día de la semana de hace 7 días, en México.
    static func nombreSemanaPasada(ahora: Date) -> String {
        "el \(Formato.nombreDiaMx(Formato.mismaHoraHaceMx(ahora, diasAtras: 7))) pasado"
    }

    /// Arma la comparación a partir de dos lecturas de `metrics/executive`: la de hoy y la del otro día.
    static func armar(nombre: String, otro: AdminResumen, hoy: AdminResumen, hora: Int) -> AdminComparativo {
        AdminComparativo(
            nombre: nombre,
            ventas: otro.ingresosBrutos.valor,
            boletos: otro.boletos.enteroValor,
            ordenes: otro.ordenes.enteroValor,
            variacionVentas: variacionDeHoy(hoy: hoy.ingresosBrutos.valor, antes: otro.ingresosBrutos.valor, hora: hora),
            variacionBoletos: variacionDeHoy(hoy: hoy.boletos.valor, antes: otro.boletos.valor, hora: hora))
    }

    /// Lo que dice la tarjeta negra debajo de la cifra, siempre contra otro día A ESTA MISMA HORA y rotulado así.
    /// Sin porcentaje cuando no hay con qué comparar o cuando hoy va en $0 de madrugada.
    static func lineas(ayer: AdminComparativo?, semanaPasada: AdminComparativo?) -> [AdminLineaComparacion] {
        var salida: [AdminLineaComparacion] = []
        if let ayer {
            if let v = ayer.variacionVentas {
                let tono: AdminTonoComparacion = v >= 0 ? .sube : .baja
                salida.append(AdminLineaComparacion(
                    texto: "\(AdminFormato.variacionConFlecha(v) ?? "") vs. ayer a esta hora", tono: tono))
                salida.append(AdminLineaComparacion(
                    texto: "Ayer a esta hora: \(AdminDineroPanel.texto(ayer.ventas))", tono: .neutro))
            } else if ayer.ventas > 0 {
                salida.append(AdminLineaComparacion(
                    texto: "Ayer a esta hora llevaba \(AdminDineroPanel.texto(ayer.ventas))", tono: .neutro))
            } else {
                salida.append(AdminLineaComparacion(texto: "Ayer a esta hora no había ventas", tono: .neutro))
            }
        }
        if let semana = semanaPasada {
            if let v = semana.variacionVentas {
                let tono: AdminTonoComparacion = v >= 0 ? .sube : .baja
                salida.append(AdminLineaComparacion(
                    texto: "\(AdminFormato.variacionConFlecha(v) ?? "") vs. \(semana.nombre) a esta hora", tono: tono))
            } else if semana.ventas > 0 {
                salida.append(AdminLineaComparacion(
                    texto: "\(conMayuscula(semana.nombre)) a esta hora: \(AdminDineroPanel.texto(semana.ventas))",
                    tono: .neutro))
            }
        }
        return salida
    }

    static func conMayuscula(_ texto: String) -> String {
        guard let primera = texto.first else { return texto }
        return String(primera).uppercased() + texto.dropFirst()
    }
}

extension AdminKpi {
    /// El mismo indicador comparado contra el valor de otro día a la misma hora (no contra el día completo
    /// del servidor).
    func comparado(con anteriorValor: Double, hora: Int) -> AdminKpi {
        AdminKpi(
            clave: clave, etiqueta: etiqueta, valor: valor, anterior: anteriorValor,
            delta: valor - anteriorValor,
            deltaPorcentaje: AdminComparacion.variacionDeHoy(hoy: valor, antes: anteriorValor, hora: hora),
            unidad: unidad)
    }

    /// Sin comparación: se quita lo que el servidor comparó contra un día completo, que engaña a media jornada.
    func sinComparacion() -> AdminKpi {
        AdminKpi(
            clave: clave, etiqueta: etiqueta, valor: valor, anterior: nil, delta: nil,
            deltaPorcentaje: nil, unidad: unidad)
    }
}

private func adminCompararKpi(_ mio: AdminKpi?, _ otro: AdminKpi?, hora: Int) -> AdminKpi? {
    guard let mio else { return nil }
    guard let otro else { return mio.sinComparacion() }
    return mio.comparado(con: otro.valor, hora: hora)
}

extension AdminResumen {
    /// Para «Hoy»: cambia la comparación del servidor (contra ayer COMPLETO) por la de otro día a la misma hora.
    /// Sin el otro día (todavía cargando o falló) los indicadores salen sin comparación.
    func comparandoHoy(con otro: AdminResumen?, hora: Int) -> AdminResumen {
        AdminResumen(
            ingresosBrutos: adminCompararKpi(ingresosBrutos, otro?.ingresosBrutos, hora: hora) ?? ingresosBrutos.sinComparacion(),
            ingresosNetos: adminCompararKpi(ingresosNetos, otro?.ingresosNetos, hora: hora),
            boletos: adminCompararKpi(boletos, otro?.boletos, hora: hora) ?? boletos.sinComparacion(),
            ordenes: adminCompararKpi(ordenes, otro?.ordenes, hora: hora) ?? ordenes.sinComparacion(),
            ticketPromedio: adminCompararKpi(ticketPromedio, otro?.ticketPromedio, hora: hora),
            pagosAprobados: adminCompararKpi(pagosAprobados, otro?.pagosAprobados, hora: hora),
            canales: canales,
            proyeccion: proyeccion,
            serie: serie,
            rango: rango,
            generadoEn: generadoEn)
    }

    /// Hora (0 a 23) de México en que el servidor armó la respuesta; si falta, la del reloj.
    func horaActual(ahora: Date = Date()) -> Int {
        AdminSerieLogica.horaDeMexico(generadoEn) ?? Formato.horaDelDiaMx(ahora)
    }
}

extension AdminConsultas {
    /// Lo vendido hace `diasAtras` días, de las 00:00 a esta misma hora (México): el corte contra el que se compara hoy.
    static func corte(ahora: Date = Date(), diasAtras: Int) -> [String: String?] {
        [
            "from": Formato.iso(Formato.inicioDelDiaMx(ahora, diasAtras: diasAtras)),
            "to": Formato.iso(Formato.mismaHoraHaceMx(ahora, diasAtras: diasAtras)),
        ]
    }

    /// `POST admin/orders/:id/refund` (admin.controller.ts L109).
    static func rutaReembolso(id: String) -> String { rutaOrden(id: id) + "/refund" }

    /// `POST admin/orders/:id/resend-email` (admin.controller.ts L123).
    static func rutaReenviar(id: String) -> String { rutaOrden(id: id) + "/resend-email" }

    /// Lo que se manda al pedir un reembolso completo: el dinero se devuelve después en el portal de pagos;
    /// aquí solo queda la solicitud (igual que el panel web).
    static func cuerpoReembolso() -> [String: Any] {
        [
            "reason": "CUSTOMER_REQUEST",
            "notes": "Solicitado desde la app del equipo",
        ]
    }
}

// MARK: Días relativos de calendario

extension AdminFormato {
    /// «hoy», «mañana» o «en 3 días» según el calendario de México (se restan fechas, no bloques de 24 h).
    /// Vacío si no hay fecha.
    static func cuando(_ iso: String?, ahora: Date = Date()) -> String {
        guard let dias = Formato.diasDeCalendarioHasta(iso, ahora: ahora) else { return "" }
        return Formato.cuandoEmpieza(dias)
    }

    /// Lo mismo, contado por día de calendario del recinto del evento (Tijuana o Cancún no son México).
    static func cuando(_ iso: String?, ahora: Date = Date(), zonaId: String) -> String {
        AdminEvFecha.cuandoEs(iso, ahora: ahora, zonaId: zonaId)
    }

    /// «sáb 14 dic · 8:00 p. m. · hoy»: fecha del evento (hora de 12 horas, como el resto del Admin: ADM-R7-03) y cuándo es,
    /// sin partes vacías.
    static func fechaYCuando(_ iso: String?, ahora: Date = Date()) -> String {
        [AdminHoraR8.fechaEvento(iso), cuando(iso, ahora: ahora)]
            .filter { !$0.isEmpty }
            .joined(separator: " · ")
    }
}

// MARK: Filtros de la lista de órdenes

/// Rango de fechas del filtro: cuándo se creó la orden, contando desde las 00:00 de México.
enum AdminRangoFecha: String, CaseIterable, Identifiable, Equatable {
    case cualquiera
    case hoy
    case sieteDias
    case treintaDias
    /// Todo lo que haya: sirve para «Buscar en todo el historial» cuando una búsqueda por nombre solo mira 90 días.
    case todoElHistorial

    var id: String { rawValue }

    /// Fecha fija de arranque del historial completo: anterior a la primera orden que pudo existir.
    static let inicioDelHistorial: Date = Date(timeIntervalSince1970: 946_684_800)

    var titulo: String {
        switch self {
        case .cualquiera: return "Cualquier fecha"
        case .hoy: return "Hoy"
        case .sieteDias: return "Últimos 7 días"
        case .treintaDias: return "Últimos 30 días"
        case .todoElHistorial: return "Todo el historial"
        }
    }

    /// Primer instante del rango (las 00:00 de México del primer día); `nil` = sin límite.
    func desde(ahora: Date) -> Date? {
        switch self {
        case .cualquiera: return nil
        case .hoy: return Formato.inicioDelDiaMx(ahora, diasAtras: 0)
        case .sieteDias: return Formato.inicioDelDiaMx(ahora, diasAtras: 6)
        case .treintaDias: return Formato.inicioDelDiaMx(ahora, diasAtras: 29)
        case .todoElHistorial: return AdminRangoFecha.inicioDelHistorial
        }
    }
}

extension AdminPeriodo {
    /// El periodo de Hoy como rango de la lista de órdenes (para que cada cifra lleve a su lista).
    var rangoOrdenes: AdminRangoFecha {
        switch self {
        case .hoy: return .hoy
        case .sieteDias: return .sieteDias
        case .treintaDias: return .treintaDias
        }
    }
}

/// Un evento elegido como filtro de la lista de órdenes.
struct AdminEventoFiltro: Equatable {
    let id: String
    let titulo: String
}

/// Una zona (oferta) elegida como filtro: solo órdenes con al menos una partida de ella.
struct AdminZonaFiltro: Equatable {
    let id: String
    let nombre: String
}

extension AdminEtiquetas {
    /// Los canales que sirven de filtro, en el orden en que se enseñan.
    static let canalesFiltro: [String] = [
        "WEB", "MOBILE", "TAQUILLA", "PROMOTER", "COURTESY", "ADMIN", "PHONE",
        "CORPORATE", "INVITATION", "AFFILIATE", "VIP", "RESALE", "API",
    ]
}

extension AdminOrdenesConsulta {
    /// Cuántos filtros hay puestos, sin contar lo que se escribe en el buscador.
    var cantidadDeFiltros: Int {
        var n = 0
        if filtro != .todas { n += 1 }
        if canal != nil { n += 1 }
        if evento != nil { n += 1 }
        if zona != nil { n += 1 }
        if rango != .cualquiera { n += 1 }
        return n
    }

    /// Filtros que viven en la hoja de «Filtros» (todo menos el estado, que tiene sus propios chips).
    var cantidadEnHoja: Int {
        var n = 0
        if canal != nil { n += 1 }
        if evento != nil { n += 1 }
        if zona != nil { n += 1 }
        if rango != .cualquiera { n += 1 }
        return n
    }
}

extension AdminSerieLogica {
    /// Las 24 horas del día, con las que faltan en cero: a la 1 a. m. dos barras no deben ocupar toda la gráfica
    /// ni parecer una barra de progreso partida.
    static func veinticuatroHoras(_ puntos: [AdminPuntoGrafica]) -> [AdminPuntoGrafica] {
        guard !puntos.isEmpty, puntos.count < 24 else { return puntos }
        var salida: [AdminPuntoGrafica] = puntos
        for hora in puntos.count..<24 {
            salida.append(AdminPuntoGrafica(id: hora, etiqueta: etiquetaHora(hora), valor: 0, esUltimo: false))
        }
        return salida
    }
}

// MARK: Permisos de las acciones de una orden

enum AdminPermisos {
    /// Quién puede registrar un reembolso desde la app; el API vuelve a revisarlo con su permiso `orders.refund`.
    static let rolesQueReembolsan: Set<String> = ["ADMIN", "SUPER_ADMIN", "FINANCE"]

    /// Quién puede reenviar los boletos (los mismos roles que el API).
    static let rolesQueReenvian: Set<String> = ["ADMIN", "SUPER_ADMIN", "VENUE_MANAGER", "PROMOTER"]

    /// El reembolso se pide sobre una orden pagada (completada o con reembolso parcial).
    static func puedeReembolsar(rol: String?, estado: String?) -> Bool {
        guard let r = rol?.uppercased(), rolesQueReembolsan.contains(r) else { return false }
        let e = (estado ?? "").uppercased()
        return e == "COMPLETED" || e == "PARTIALLY_REFUNDED"
    }

    /// Reenviar los boletos: rol permitido, orden completada y un correo al que mandarlos.
    static func puedeReenviar(rol: String?, estado: String?, correo: String?) -> Bool {
        guard let r = rol?.uppercased(), rolesQueReenvian.contains(r) else { return false }
        guard (estado ?? "").uppercased() == "COMPLETED" else { return false }
        return !(correo ?? "").trimmingCharacters(in: .whitespaces).isEmpty
    }
}

// MARK: Zonas del evento

/// Un grupo de zonas que comparten nombre («Cielo 302» y «Cielo 313» son del grupo «Cielo»).
struct AdminGrupoZonas: Identifiable, Equatable {
    let nombre: String
    let zonas: [PromotorZona]

    var id: String { nombre }

    var vendidos: Int { zonas.reduce(0) { (suma: Int, z: PromotorZona) -> Int in suma + z.vendidos } }
    var capacidad: Int { zonas.reduce(0) { (suma: Int, z: PromotorZona) -> Int in suma + z.capacidad } }
    var ingreso: Double { zonas.reduce(0) { (suma: Double, z: PromotorZona) -> Double in suma + z.ingreso } }
    var porcentaje: Int { Formato.pct(parte: vendidos, total: capacidad) }
}

enum AdminZonas {

    /// Con más de esto zonas con aforo, el detalle abre con las más y las menos vendidas.
    static let zonasParaResumen = 6

    /// El nombre de la zona sin su número de sección («Platino 108» -> «Platino»); sin número se queda igual.
    static func grupo(de nombre: String) -> String {
        let limpio = nombre.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let rango = limpio.range(of: #"\s+[A-Za-z]?\d+[A-Za-z]?$"#, options: .regularExpression) else {
            return limpio
        }
        let sinClave = String(limpio[limpio.startIndex..<rango.lowerBound])
            .trimmingCharacters(in: .whitespacesAndNewlines)
        return sinClave.isEmpty ? limpio : sinClave
    }

    /// Solo las zonas con aforo: sin aforo no hay avance que medir.
    static func conAforo(_ zonas: [PromotorZona]) -> [PromotorZona] {
        zonas.filter { $0.capacidad > 0 }
    }

    /// De la más vendida a la menos vendida (por %, luego por boletos, luego por nombre).
    static func ordenadasPorAvance(_ zonas: [PromotorZona]) -> [PromotorZona] {
        conAforo(zonas).sorted { (a: PromotorZona, b: PromotorZona) -> Bool in
            if a.porcentajeVendido != b.porcentajeVendido { return a.porcentajeVendido > b.porcentajeVendido }
            if a.vendidos != b.vendidos { return a.vendidos > b.vendidos }
            return a.nombre < b.nombre
        }
    }

    /// ¿Vale la pena enseñar «las más y las menos vendidas»? Con pocas zonas se ven todas de un vistazo.
    static func hayResumen(_ zonas: [PromotorZona]) -> Bool {
        conAforo(zonas).count > zonasParaResumen
    }

    /// Las que más han vendido, la mejor primero.
    static func mejores(_ zonas: [PromotorZona], cantidad: Int = 3) -> [PromotorZona] {
        Array(ordenadasPorAvance(zonas).prefix(max(0, cantidad)))
    }

    /// Las que menos han vendido, la peor primero.
    static func peores(_ zonas: [PromotorZona], cantidad: Int = 3) -> [PromotorZona] {
        Array(ordenadasPorAvance(zonas).suffix(max(0, cantidad)).reversed())
    }

    /// Las zonas agrupadas por nombre; el grupo que más dinero dejó primero y, dentro de cada grupo, igual.
    static func agrupar(_ zonas: [PromotorZona]) -> [AdminGrupoZonas] {
        var porNombre: [String: [PromotorZona]] = [:]
        var orden: [String] = []
        for zona in zonas {
            let nombre = grupo(de: zona.nombre)
            if porNombre[nombre] == nil { orden.append(nombre) }
            porNombre[nombre, default: []].append(zona)
        }
        var grupos: [AdminGrupoZonas] = []
        for nombre in orden {
            let ordenadas = (porNombre[nombre] ?? []).sorted { (a: PromotorZona, b: PromotorZona) -> Bool in
                if a.ingreso != b.ingreso { return a.ingreso > b.ingreso }
                if a.vendidos != b.vendidos { return a.vendidos > b.vendidos }
                return a.nombre < b.nombre
            }
            grupos.append(AdminGrupoZonas(nombre: nombre, zonas: ordenadas))
        }
        grupos.sort { (a: AdminGrupoZonas, b: AdminGrupoZonas) -> Bool in
            if a.ingreso != b.ingreso { return a.ingreso > b.ingreso }
            if a.vendidos != b.vendidos { return a.vendidos > b.vendidos }
            return a.nombre < b.nombre
        }
        return grupos
    }

    /// Lo que dejó una zona o grupo, o `nil` si el evento no tiene órdenes (ahí no se pone cifra en cada fila: la
    /// sección de dinero lo dice una sola vez y sin adivinar el motivo). Con órdenes, «–» si la zona no vendió y
    /// pesos si vendió; nunca «Sin órdenes».
    static func textoIngreso(vendidos: Int, ingreso: Double, mostrarIngreso: Bool) -> String? {
        if !mostrarIngreso { return nil }
        if vendidos == 0 { return "–" }
        return Formato.pesos(ingreso)
    }
}

// MARK: Semáforo del ritmo de venta

enum AdminSemaforo {

    /// La explicación de la barra: la raya es hasta dónde debería ir por la fecha.
    static let leyenda = "La raya en la barra es hasta dónde debería ir por la fecha."

    /// Puntos de aforo que lleva de atraso contra el ritmo esperado (0 si va al corriente o adelantado).
    /// Se restan los porcentajes YA redondeados que se ven en pantalla, para que la cuenta cuadre
    /// («lleva 42 %, debería ir en 55 %, va 13 puntos abajo»).
    static func puntosDeAtraso(real: Double, esperado: Double) -> Int {
        max(0, Formato.pct(esperado * 100) - Formato.pct(real * 100))
    }

    /// El color no basta: cada nivel dice con palabras qué pasa. `nil` si no hay nada que explicar.
    static func explicacion(riesgo: AdminNivelRiesgo, real: Double, esperado: Double, terminado: Bool) -> String? {
        if terminado { return nil }
        let puntos = puntosDeAtraso(real: real, esperado: esperado)
        let texto = puntos == 1 ? "1 punto" : "\(puntos) puntos"
        switch riesgo {
        case .alCorriente:
            return "Va al ritmo que pide la fecha."
        case .vigilar:
            return puntos > 0 ? "Va \(texto) abajo del ritmo esperado por la fecha. Conviene vigilarlo." : nil
        case .enRiesgo, .critico:
            return puntos > 0 ? "Va \(texto) abajo del ritmo esperado por la fecha." : nil
        }
    }
}

extension AdminRitmoEvento {
    /// Fracción (0 a 1) del aforo vendida, calculada con los boletos vendidos y el aforo: la misma cuenta que
    /// hace el promotor, así un evento no sale 43 % en una pestaña y 44 % en otra.
    var fraccionReal: Double {
        capacidad > 0 ? min(1, max(0, Double(vendidos) / Double(capacidad))) : min(1, max(0, ritmoReal))
    }

    /// El porcentaje vendido que se enseña en todas las pantallas del admin (una sola función: `Formato.pct`).
    var porcentajeVendido: Int {
        capacidad > 0 ? Formato.pct(parte: vendidos, total: capacidad) : Formato.pct(ocupacion)
    }

    /// Lo que debería llevar vendido por la fecha, en porcentaje entero.
    var porcentajeEsperado: Int { Formato.pct(ritmoEsperado * 100) }

    /// Puntos de aforo que lleva de atraso contra lo esperado por la fecha.
    var puntosDeAtraso: Int { AdminSemaforo.puntosDeAtraso(real: fraccionReal, esperado: ritmoEsperado) }

    /// El semáforo en palabras para la fila y el detalle; `nil` si ya terminó o no hay boletos a la venta.
    var explicacionDelSemaforo: String? {
        guard capacidad > 0 else { return nil }
        return AdminSemaforo.explicacion(
            riesgo: riesgo, real: fraccionReal, esperado: ritmoEsperado, terminado: terminado)
    }
}

extension AdminPeriodo {
    /// Lo que dice un indicador cuando no hay con qué compararlo.
    var sinReferencia: String {
        switch self {
        case .hoy: return "Sin dato de ayer a esta hora"
        case .sieteDias, .treintaDias: return "Sin periodo anterior con qué comparar"
        }
    }
}

extension AdminEventoFicha {
    /// Ya pasó o se canceló: no se mide su ritmo.
    var terminado: Bool {
        let e = estado.uppercased()
        return e == "COMPLETED" || e == "CANCELLED"
    }

    /// Fracción (0 a 1) del aforo vendida, con vendidos y aforo: la misma cuenta del promotor.
    var fraccionReal: Double? {
        guard let vendidos else { return nil }
        if let capacidad, capacidad > 0 { return min(1, max(0, Double(vendidos) / Double(capacidad))) }
        guard let ocupacion else { return nil }
        return min(1, max(0, ocupacion / 100))
    }

    /// El porcentaje vendido de todas las pantallas del admin (`Formato.pct`).
    var porcentajeVendido: Int? {
        guard let vendidos else { return nil }
        if let capacidad, capacidad > 0 { return Formato.pct(parte: vendidos, total: capacidad) }
        guard let ocupacion else { return nil }
        return Formato.pct(ocupacion)
    }

    var porcentajeEsperado: Int? {
        guard let ritmoEsperado else { return nil }
        return Formato.pct(ritmoEsperado * 100)
    }

    /// El semáforo en palabras; `nil` si no hay ritmo que medir.
    var explicacionDelSemaforo: String? {
        guard let riesgo, let real = fraccionReal, let esperado = ritmoEsperado else { return nil }
        return AdminSemaforo.explicacion(riesgo: riesgo, real: real, esperado: esperado, terminado: terminado)
    }

    /// «sáb 14 dic · 20:00 · hoy», por calendario de México.
    func fechaYCuando(ahora: Date = Date()) -> String {
        AdminFormato.fechaYCuando(inicia, ahora: ahora)
    }
}

/// Lo que se sabe del dinero de un evento, sin adivinar por qué. Si hay boletos vendidos y ninguna orden ligada, se
/// dice eso: la app no sabe si son cortesías, importados o un dato que falta, así que no lo afirma. Con órdenes, si lo
/// vendido a precio de lista pasa de lo cobrado, se ponen las dos cifras y quien lee decide.
enum AdminNotaDinero {
    static func texto(vendidos: Int, ordenes: Int, valorVendido: Double, ingresoBoletos: Double) -> String? {
        if vendidos > 0 && ordenes == 0 {
            if vendidos == 1 {
                return "El boleto vendido no tiene una orden ligada, así que aquí no hay cobro que mostrar."
            }
            return "Los \(Formato.boletos(vendidos)) vendidos no tienen una orden ligada, así que aquí no hay cobro que mostrar."
        }
        if ordenes > 0 && valorVendido - ingresoBoletos > 0.5 && valorVendido > 0 {
            return "A precio de lista lo vendido vale \(Formato.pesos(valorVendido)); por órdenes se cobró \(Formato.pesos(ingresoBoletos))."
        }
        return nil
    }
}

// MARK: Detalle de un evento para el admin (`promoter/events/:id/summary` con el bloque `internal`)

/// Lo que solo ve el equipo de la boletera: el API no lo manda al promotor.
struct AdminInterno: Equatable {
    let cobrado: Double
    let cargosPorServicio: Double
    let comision: Double
    let impuestos: Double
    let descuentos: Double
    let ingresoBoletos: Double
    let margenNuestro: Double
    let netoPromotor: Double

    /// Ocho renglones en $0 no ayudan a decidir nada: se avisa en una sola línea.
    var sinCobros: Bool {
        cobrado == 0 && ingresoBoletos == 0 && cargosPorServicio == 0 && comision == 0
            && margenNuestro == 0 && netoPromotor == 0
    }
}

extension AdminInterno: Decodable {
    init(from decoder: Decoder) throws {
        let c = try decoder.contenedorDinamico()
        self.cobrado = c.numero("collected") ?? 0
        self.cargosPorServicio = c.numero("serviceFees") ?? 0
        self.comision = c.numero("commission") ?? 0
        self.impuestos = c.numero("tax") ?? 0
        self.descuentos = c.numero("discounts") ?? 0
        self.ingresoBoletos = c.numero("ticketRevenue") ?? 0
        self.margenNuestro = c.numero("ourMargin") ?? 0
        self.netoPromotor = c.numero("promoterNet") ?? 0
    }
}

/// `GET promoter/events/:id/summary` visto por el admin: lo mismo que ve el promotor más `internal`.
struct AdminResumenEvento: Decodable {
    let base: PromotorResumen
    let interno: AdminInterno?

    init(base: PromotorResumen, interno: AdminInterno?) {
        self.base = base
        self.interno = interno
    }

    init(from decoder: Decoder) throws {
        self.base = try PromotorResumen(from: decoder)
        let c = try decoder.contenedorDinamico()
        self.interno = c.objeto("internal", de: AdminInterno.self)
    }
}

// MARK: Perfil

enum AdminCifrasPerfil {
    /// Las cifras del encabezado del Perfil del admin; «–» mientras no hay dato. Quien no ve Eventos (Finanzas) no lleva la de eventos.
    static func cifras(ventasHoy: Double?, ordenesHoy: Int?, eventosProximos: Int?, veEventos: Bool = true) -> [CifraPerfil] {
        let ventas: String = ventasHoy.map { (v: Double) -> String in Formato.pesos(v) } ?? "–"
        let ordenes: String = ordenesHoy.map { (n: Int) -> String in Formato.entero(n) } ?? "–"
        let proximos: String = eventosProximos.map { (n: Int) -> String in Formato.entero(n) } ?? "–"
        var lista: [CifraPerfil] = [
            CifraPerfil(valor: ventas, etiqueta: "Vendido hoy"),
            CifraPerfil(valor: ordenes, etiqueta: "Órdenes hoy"),
        ]
        if veEventos { lista.append(CifraPerfil(valor: proximos, etiqueta: "Eventos próximos")) }
        return lista
    }

    /// Cuántos eventos de la lista todavía no terminan.
    static func proximos(_ eventos: [AdminEvento], ahora: Date = Date()) -> Int {
        var n = 0
        for evento in eventos where AdminEventosLogica.esProximo(evento, ahora: ahora) { n += 1 }
        return n
    }
}
