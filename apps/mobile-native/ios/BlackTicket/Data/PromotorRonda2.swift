import Foundation

// Lógica pura de la ronda 2 del Promotor (sin red ni pantalla, para probarla en `AdminPromotorRonda2Tests`):
// pestañas según haya o no eventos, «1 de N» del selector, orden de las zonas, ritmo de venta, cifras del Perfil y el
// correo que se escribe a Black Ticket cuando no hay eventos.

// MARK: Pestañas

enum PromotorPestanas {

    /// Con la lista cargada y vacía, o con un 403, no hay nada que ver en Entradas: la barra queda con Ventas y
    /// Perfil. Mientras la lista no llega (o falló sin dejar nada) se enseñan las tres.
    static func hayEventos(lista: [PromotorEvento]?, sinPermiso: Bool) -> Bool {
        if sinPermiso { return false }
        guard let lista else { return true }
        return !lista.isEmpty
    }

    static func destinos(hayEventos: Bool) -> [PromotorDestino] {
        hayEventos ? [.ventas, .entradas, .perfil] : [.ventas, .perfil]
    }

    /// Si la pestaña abierta ya no existe (se quedó sin eventos estando en Entradas), se vuelve a Ventas.
    static func valido(_ actual: PromotorDestino, hayEventos: Bool) -> PromotorDestino {
        destinos(hayEventos: hayEventos).contains(actual) ? actual : .ventas
    }
}

// MARK: Selector de evento

enum PromotorSelectorTexto {

    /// Los eventos en el orden de la hoja para cambiar de evento: próximos primero y luego pasados.
    static func ordenados(_ lista: [PromotorEvento], ahora: Date) -> [PromotorEvento] {
        let grupos = PromotorSeleccion.separar(lista, ahora: ahora)
        return grupos.proximos + grupos.pasados
    }

    /// Lugar del evento abierto en esa lista, empezando en 1. `nil` si no está.
    static func posicion(actualId: String, lista: [PromotorEvento], ahora: Date) -> Int? {
        guard let indice = ordenados(lista, ahora: ahora).firstIndex(where: { (e: PromotorEvento) -> Bool in
            e.id == actualId
        }) else { return nil }
        return indice + 1
    }

    /// «1 de 3 eventos». Con un solo evento (o ninguno) no hay nada que contar: `nil`.
    static func texto(actualId: String, lista: [PromotorEvento], ahora: Date) -> String? {
        guard lista.count > 1, let lugar = posicion(actualId: actualId, lista: lista, ahora: ahora) else { return nil }
        return "\(lugar) de \(lista.count) eventos"
    }

    /// «sáb 12 dic, 9:00 p. m. · mañana»: la fecha del evento y, por calendario de México, cuándo es.
    static func cuando(_ evento: PromotorEvento, ahora: Date) -> String {
        // PU3-07 (ronda 7): la hora siempre «9:00 p. m.» (con espacios fijos), igual que la puerta; el sistema a veces la da «p.m.».
        // La hora es la del recinto del evento («· hora de Cancún» si no es la de la Ciudad de México); sin zona del servidor, la de México.
        let fecha = PuertaFormatos.unificarHoras(Formato.fechaHoraDelEvento(evento.empieza, zonaId: evento.zona))
        guard let dias = Formato.diasDeCalendarioHasta(evento.empieza, ahora: ahora, zona: Formato.zonaDelEvento(evento.zona)) else { return fecha }
        return "\(fecha) · \(Formato.cuandoEmpieza(dias))"
    }
}

// MARK: Zonas

enum PromotorZonasOrden {

    /// Zonas que se enseñan antes de tocar «Ver las N zonas».
    static let visiblesAlInicio = 5

    /// De la que más dinero dejó a la que menos; si empatan, la que más boletos vendió y luego el nombre.
    static func porIngreso(_ zonas: [PromotorZona]) -> [PromotorZona] {
        zonas.sorted { (a: PromotorZona, b: PromotorZona) -> Bool in
            if a.ingreso != b.ingreso { return a.ingreso > b.ingreso }
            if a.vendidos != b.vendidos { return a.vendidos > b.vendidos }
            return a.nombre.localizedStandardCompare(b.nombre) == .orderedAscending
        }
    }

    /// Las que se ven: todas si caben o si la persona pidió verlas todas.
    static func visibles(_ zonas: [PromotorZona], verTodas: Bool) -> [PromotorZona] {
        let ordenadas = porIngreso(zonas)
        if verTodas || ordenadas.count <= visiblesAlInicio { return ordenadas }
        return Array(ordenadas.prefix(visiblesAlInicio))
    }

    /// El botón que despliega o pliega la lista; `nil` si caben todas.
    static func textoDelBoton(total: Int, verTodas: Bool) -> String? {
        if total <= visiblesAlInicio { return nil }
        return verTodas ? "Ver menos" : "Ver las \(total) zonas"
    }
}

// MARK: Ritmo de venta

/// Boletos vendidos hoy hasta ahora, ayer y el promedio diario de los 7 días anteriores a hoy.
struct PromotorRitmo: Equatable {
    let hoy: Int
    let ayer: Int
    let promedio7: Double

    var hayVentas: Bool { hoy > 0 || ayer > 0 || promedio7 > 0 }
}

enum PromotorRitmoLogica {

    /// Con las ventas por día (`dias`, día de México «yyyy-MM-dd»; un día sin ventas no viene). El promedio es de los
    /// 7 días anteriores a hoy entre 7: un día sin ventas cuenta como cero.
    static func ritmo(dias: [PromotorDia], ahora: Date) -> PromotorRitmo {
        let calendario = Formato.calendarioMx
        func dia(hace n: Int) -> String {
            let fecha = calendario.date(byAdding: .day, value: -n, to: ahora) ?? ahora
            return Formato.fechaIsoDelDiaMx(fecha)
        }
        var porDia: [String: Int] = [:]
        for d in dias { porDia[String(d.dia.prefix(10)), default: 0] += d.boletos }
        let hoy = porDia[dia(hace: 0)] ?? 0
        let ayer = porDia[dia(hace: 1)] ?? 0
        var suma = 0
        for n in 1...7 { suma += porDia[dia(hace: n)] ?? 0 }
        return PromotorRitmo(hoy: hoy, ayer: ayer, promedio7: Double(suma) / 7.0)
    }

    /// En cuántos días se vende lo que falta al ritmo del promedio. `nil` si no falta nada o no hay ritmo.
    static func diasParaVender(faltan: Int, promedio: Double) -> Int? {
        guard faltan > 0, promedio > 0 else { return nil }
        return max(1, Int((Double(faltan) / promedio).rounded(.up)))
    }

    /// La misma regla que `fraseDeRitmo` de Android: la proyección no pasa de la fecha del evento. Hoy: cuánto falta. Si no alcanza
    /// antes del evento: cuántos quedarían sin vender. Si alcanza: en cuántos días se vende lo que falta.
    static func frase(faltan: Int, promedio: Double, empieza: String?, ahora: Date) -> String? {
        let dias = Formato.diasDeCalendarioHasta(empieza, ahora: ahora)
        if let dias, dias < 0 { return nil }
        guard let necesarios = diasParaVender(faltan: faltan, promedio: promedio) else { return nil }
        if let dias, dias == 0 { return "El evento es hoy y todavía faltan \(Formato.boletos(faltan)) por vender." }
        if let dias, necesarios > dias {
            let sinVender = max(1, Int((Double(faltan) - promedio * Double(dias)).rounded()))
            return "Si sigue este ritmo, para el evento (\(Formato.cuandoEmpieza(dias))) quedarán sin vender unos \(Formato.boletos(sinVender))."
        }
        let tiempo = necesarios == 1 ? "1 día" : "\(Formato.entero(necesarios)) días"
        var texto = "Si sigue este ritmo, lo que falta se vende en \(tiempo)"
        if let dias { texto += " (el evento es \(Formato.cuandoEmpieza(dias)))" }
        return texto + "."
    }

    /// «12» o «3.5»: sin decimales cuando es entero o grande.
    static func textoPromedio(_ valor: Double) -> String {
        if valor >= 10 { return Formato.entero(Int(valor.rounded())) }
        let redondeado = (valor * 10).rounded() / 10
        if redondeado == redondeado.rounded() { return Formato.entero(Int(redondeado)) }
        return String(format: "%.1f", redondeado)
    }
}

// MARK: Nota del dinero

enum PromotorNotaDinero {

    /// Cuando hay boletos vendidos pero no hay dinero que explicarlos (cortesías, importados, taquilla fuera de línea).
    static func texto(totales: PromotorTotales) -> String? {
        AdminNotaDinero.texto(
            vendidos: totales.vendidos, ordenes: totales.ordenes,
            valorVendido: totales.valorVendido, ingresoBoletos: totales.ingresoBoletos)
    }
}

// MARK: Perfil

enum PromotorCifrasPerfil {

    /// «Eventos», «Boletos vendidos» y «Del aforo vendido» (la suma de todos sus eventos). «–» mientras no hay lista.
    static func cifras(_ lista: [PromotorEvento]?) -> [CifraPerfil] {
        guard let lista else {
            return [
                CifraPerfil(valor: "–", etiqueta: "Eventos"),
                CifraPerfil(valor: "–", etiqueta: "Boletos vendidos"),
                CifraPerfil(valor: "–", etiqueta: "Del aforo vendido"),
            ]
        }
        var vendidos = 0
        var capacidad = 0
        for evento in lista {
            vendidos += evento.vendidos
            capacidad += evento.capacidad
        }
        return [
            CifraPerfil(valor: Formato.entero(lista.count), etiqueta: "Eventos"),
            CifraPerfil(valor: Formato.entero(vendidos), etiqueta: "Boletos vendidos"),
            CifraPerfil(valor: Formato.pctTexto(Formato.pct(parte: vendidos, total: capacidad)), etiqueta: "Del aforo vendido"),
        ]
    }
}

// MARK: Escribir a Black Ticket

enum PromotorSoporteTexto {
    static let asunto = "Acceso de promotor a mis eventos"

    /// El correo ya escrito para pedir acceso, con la cuenta de quien lo manda.
    static func cuerpo(cuenta: String?) -> String {
        let quien = (cuenta ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        return "Hola, entré a la app de promotor y todavía no veo ningún evento.\n"
            + "Mi cuenta: \(quien.isEmpty ? "(sin dato)" : quien)\n"
            + "¿Me pueden dar acceso?"
    }

    /// «Nombre · correo», sin partes vacías.
    static func cuenta(nombre: String?, correo: String?) -> String {
        [nombre, correo]
            .compactMap { $0 }
            .map { (t: String) -> String in t.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty }
            .joined(separator: " · ")
    }
}
