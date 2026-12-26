import Foundation

// Corte v2 y «Abrir caja» con un toque (jerarquía móvil, 20-12-2026): las reglas que no tocan la pantalla.
// Se prueban sin dibujar nada (`TaquillaCorteV2Tests`).
//
// Qué dice el capataz (04-taquilla-puerta.md, §4.6 y §4.11):
//   · Corte: la cifra «Debe haber» es un dato (blanca, nunca verde); «Cerrar caja» es una acción final y neutra.
//   · Cerrar: la diferencia se ve en vivo mientras se cuenta (verde si cuadra, ámbar si no) y el botón dice la consecuencia.
//   · Abrir turno: un toque con el fondo de siempre («Abrir con $500»); «Otro monto» abre el teclado en la misma hoja.

// MARK: Diferencia en vivo

/// Cómo va lo contado contra lo que debe haber. El color sale de aquí: verde SOLO si cuadra, ámbar en cualquier otro caso.
enum TaquillaTonoDiferencia: Equatable {
    /// Todavía no se escribió nada.
    case sinContar
    case cuadra
    case noCuadra
}

enum TaquillaCorteV2 {

    // MARK: Contado contra esperado

    static func tono(contado: Double?, esperado: Double) -> TaquillaTonoDiferencia {
        guard let contado else { return TaquillaTonoDiferencia.sinContar }
        let diferencia: Double = TaquillaCorteLogica.diferencia(contado: contado, esperado: esperado)
        return abs(diferencia) < 0.005 ? TaquillaTonoDiferencia.cuadra : TaquillaTonoDiferencia.noCuadra
    }

    /// «+$20.00» si sobra, «−$20.00» si falta y «$0.00» si cuadra. El signo es el menos tipográfico (U+2212).
    static func diferenciaConSigno(_ diferencia: Double) -> String {
        if abs(diferencia) < 0.005 { return Formato.moneda(0) }
        return (diferencia > 0 ? "+" : "−") + Formato.moneda(abs(diferencia))
    }

    /// El renglón de la diferencia mientras se cuenta: «$0.00 · cuadra», «−$20.00 · falta», «+$20.00 · sobra». Sin nada
    /// contado todavía, dice qué hacer.
    static func textoDiferencia(contado: Double?, esperado: Double) -> String {
        guard let contado else { return "Cuenta el efectivo para ver la diferencia." }
        let diferencia: Double = TaquillaCorteLogica.diferencia(contado: contado, esperado: esperado)
        if abs(diferencia) < 0.005 { return Formato.moneda(0) + " · cuadra" }
        return diferenciaConSigno(diferencia) + (diferencia > 0 ? " · sobra" : " · falta")
    }

    /// El botón que cierra: «Cerrar caja» si no hay diferencia (o aún no se cuenta) y, si la hay, nombra la consecuencia:
    /// «Cerrar con diferencia de −$20.00».
    static func textoBotonCerrar(contado: Double?, esperado: Double) -> String {
        guard let contado else { return "Cerrar caja" }
        let diferencia: Double = TaquillaCorteLogica.diferencia(contado: contado, esperado: esperado)
        if abs(diferencia) < 0.005 { return "Cerrar caja" }
        return "Cerrar con diferencia de " + diferenciaConSigno(diferencia)
    }

    // MARK: Ventas sin enviar (T5)

    /// ¿Se puede cerrar el turno? No mientras haya ventas hechas sin señal que el servidor todavía no tiene: el corte no
    /// cuadraría con lo que hay en el cajón.
    static func puedeCerrar(pendientes: Int) -> Bool {
        return pendientes <= 0
    }

    /// El porqué de «Cerrar caja» apagado; `nil` si se puede cerrar.
    static func avisoNoCerrar(pendientes: Int) -> String? {
        if pendientes <= 0 { return nil }
        return TaquillaSinSenal.textoNoCerrar(pendientes)
    }

    /// «3 ventas sin enviar · $450.00» / «1 venta sin enviar · $150.00».
    static func titularSinEnviar(cantidad: Int, total: Double) -> String {
        let ventas: String = cantidad == 1 ? "1 venta sin enviar" : "\(cantidad) ventas sin enviar"
        return ventas + " · " + Formato.moneda(total)
    }

    /// Lo que se le explica a quien tiene ventas por enviar.
    static func ayudaSinEnviar(hayRechazadas: Bool) -> String {
        if hayRechazadas {
            return "El servidor no aceptó alguna. Mientras estén aquí no se puede cerrar la caja."
        }
        return "Aún no están en el corte. Se envían solas cuando vuelve la señal."
    }

    /// El aviso para el supervisor que va bajo las rechazadas. Si algún motivo ya lo dice («… Avisa a tu supervisor.») no se
    /// repite; `nil` si no hay rechazadas.
    static func notaParaSupervisor(errores: [String]) -> String? {
        if errores.isEmpty { return nil }
        let yaLoDice: Bool = errores.contains { (texto: String) -> Bool in
            texto.range(of: "supervisor", options: .caseInsensitive) != nil
        }
        return yaLoDice ? nil : "Avisa a tu supervisor."
    }

    /// «2 × Pista General · 4:05 p. m.»: para reconocer una venta guardada en la lista de pendientes. `estimado` si el total
    /// salió de una cuenta del teléfono.
    static func lineaDeVentaEnCola(_ venta: TaquillaVentaEnCola) -> String {
        var partes: [String] = []
        let resumen: String = venta.resumen.trimmingCharacters(in: .whitespacesAndNewlines)
        if !resumen.isEmpty {
            partes.append(resumen)
        } else if venta.boletos > 0 {
            partes.append(venta.boletos == 1 ? "1 boleto" : "\(venta.boletos) boletos")
        }
        if venta.creada > 0 {
            partes.append(V4TaqFormato.hora(Date(timeIntervalSince1970: venta.creada)))
        }
        partes.append(Formato.moneda(venta.total) + (venta.estimado ? " (estimado)" : ""))
        return partes.joined(separator: " · ")
    }

    // MARK: Acciones de una venta del corte (T3, T4)

    /// Lo que pide la hoja «Anular venta» para una venta del turno.
    static func paraAnular(_ venta: TaquillaVentaReciente) -> TaquillaVentaParaAnular {
        return TaquillaVentaParaAnular(
            orderId: venta.id,
            folio: venta.folio,
            boletos: venta.boletos,
            total: venta.total,
            metodo: venta.etiquetaMetodo
        )
    }

    /// Lo que pide la hoja «Dar el boleto» (reenviar) para una venta del turno. El corte no trae el correo: la hoja lo
    /// resuelve con el recibo.
    static func paraDar(_ venta: TaquillaVentaReciente) -> TaquillaBoletoParaDar {
        return TaquillaBoletoParaDar(
            orderId: venta.id,
            folio: venta.folio,
            boletos: venta.boletos,
            total: venta.total,
            correo: venta.correo,
            correoSabido: venta.correoSabido
        )
    }

    static let textoReenviar = "Reenviar boleto"
    static let textoAnular = "Anular venta"

    /// El título de la hoja de acciones de una venta: «Venta de 8:24 p. m.», o «Esta venta» si no se sabe la hora.
    static func tituloDeAcciones(_ venta: TaquillaVentaReciente?, hora: String?) -> String {
        guard venta != nil, let hora, !hora.isEmpty else { return "Esta venta" }
        return "Venta de " + hora
    }

    // MARK: Estados de la pantalla

    /// 403: la cuenta no puede ver el corte. No es un fallo de señal ni sirve «Reintentar».
    static func esSinPermiso(_ error: Error) -> Bool {
        return (error as? ApiError)?.esSinPermiso ?? false
    }

    static let tituloSinPermiso = "Sin permiso"
    static let detalleSinPermiso = "Tu cuenta no puede ver el corte de esta caja. Pídele acceso a tu supervisor."
    static let tituloSinVentas = "Aún no hay ventas"
    static let detalleSinVentas = "Cuando cobres, cada venta aparece aquí con su folio."

    // MARK: Abrir caja con un toque

    /// «Abrir con $500»: lo que dice el botón principal de la hoja.
    static func textoAbrirConHabitual(_ monto: Double) -> String {
        return "Abrir con " + TaquillaDinero.billete(monto)
    }

    /// Lo que lee VoiceOver (y la prueba de interfaz) en ese botón: sin «$», así no se confunde con la tecla «$500».
    static func etiquetaAbrirConHabitual(_ monto: Double) -> String {
        return "Abrir caja con " + TaquillaDinero.textoDeMonto(monto) + " pesos"
    }

    static func ayudaDelFondoHabitual(hayGuardado: Bool) -> String {
        if hayGuardado {
            return "El mismo fondo de tu último turno. Si hoy es distinto, toca «Otro monto»."
        }
        return "Fondo sugerido. Si hoy es distinto, toca «Otro monto»."
    }

    static let textoOtroMonto = "Otro monto"
}

// MARK: Fondo habitual

/// El fondo con el que cada cajero abrió su último turno: el botón «Abrir con $500» lo usa como atajo. Se guarda por cuenta
/// (dos cajeros en el mismo teléfono no comparten fondo). Sin nada guardado se sugiere $500.
struct TaquillaFondoHabitual {
    /// Lo que se sugiere la primera vez.
    static let porOmision: Double = 500
    /// Por arriba de esto algo está mal escrito (el teclado de la caja deja 7 enteros).
    static let maximo: Double = 9_999_999

    private let defaults: UserDefaults

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
    }

    private func clave(_ usuarioId: String?) -> String {
        let id: String = (usuarioId ?? "").isEmpty ? "-" : (usuarioId ?? "-")
        return "bt.taquilla.fondoHabitual." + id
    }

    func hayGuardado(usuarioId: String?) -> Bool {
        return defaults.object(forKey: clave(usuarioId)) != nil
    }

    /// El fondo guardado o, si no hay (o no sirve), $500.
    func leer(usuarioId: String?) -> Double {
        guard defaults.object(forKey: clave(usuarioId)) != nil else { return TaquillaFondoHabitual.porOmision }
        let valor: Double = defaults.double(forKey: clave(usuarioId))
        if !valor.isFinite || valor < 0 || valor > TaquillaFondoHabitual.maximo { return TaquillaFondoHabitual.porOmision }
        return TaquillaDinero.redondear2(valor)
    }

    /// Guarda el fondo con el que se abrió. Un valor que no sirve (negativo, enorme o no numérico) no se guarda.
    func guardar(_ monto: Double, usuarioId: String?) {
        if !monto.isFinite || monto < 0 || monto > TaquillaFondoHabitual.maximo { return }
        defaults.set(TaquillaDinero.redondear2(monto), forKey: clave(usuarioId))
    }
}
