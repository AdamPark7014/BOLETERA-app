import Foundation

// Lógica pura de la ronda 4 de la taquilla (capataz de diseño, 13-12-2026): los textos de dinero, el copy por aparato,
// las reglas de acomodo y los identificadores de accesibilidad de Entregar. Nada de esto dibuja: se prueba sin pantalla
// (`TaquillaRonda4Tests`). La app NO recalcula dinero: el total, el cargo, el IVA y el cambio los manda el API; aquí solo
// se redactan.

// MARK: Textos

enum TaquillaTextos {

    // MARK: Zonas (TQ-04)

    /// El precio de una zona con el mismo formato que el total y el desglose («$500.00», nunca «$500»).
    static func precioDeZona(_ precio: Double) -> String {
        return Formato.moneda(precio)
    }

    /// Lo que se dice bajo el precio de la zona: ese precio es el de lista; el total lo da el servidor al cotizar.
    static let cargosDeZona = "+ cargos e IVA"

    // MARK: Cobro con tarjeta (TQ-11)

    /// El botón de la hoja de cobro con tarjeta: dice cuánto debe haber aprobado la terminal.
    static func cobroTarjeta(total: Double) -> String {
        return "Registrar cobro de " + Formato.moneda(total) + " aprobado"
    }

    /// El botón del pago mixto: lo que se aprobó con tarjeta es solo la parte que no se pagó en efectivo.
    static func cobroMixto(tarjeta: Double) -> String {
        return "Registrar " + Formato.moneda(tarjeta) + " aprobado en tarjeta"
    }

    /// El primer botón con tarjeta o mixto: se revisa el total y entonces se cobra en la terminal.
    static func cobrarEnTerminal(monto: Double) -> String {
        return "Cobrar " + Formato.moneda(monto) + " en la terminal"
    }

    /// El aviso de la hoja antes de abrir la terminal.
    static func avisoAntesDeLaTerminal(monto: Double) -> String {
        return "Toca «" + cobrarEnTerminal(monto: monto)
            + "»: se revisa el total otra vez y entonces cobras en la terminal del banco. Aquí solo se registra la venta."
    }

    /// El aviso de la hoja de cobro con tarjeta, con la terminal ya abierta.
    static func avisoTarjeta(total: Double) -> String {
        return "Cobra " + Formato.moneda(total) + " en la terminal del banco. Cuando el pago salga bien, toca «"
            + cobroTarjeta(total: total) + "». Aquí solo se registra la venta."
    }

    /// Pregunta de confirmación antes de registrar una venta con tarjeta: repite el monto de la terminal.
    static func preguntaMontoTarjeta(monto: Double) -> String {
        return "¿La terminal aprobó " + Formato.moneda(monto) + "?"
    }

    static let detalleMontoTarjeta = "Cobra este monto en la terminal y contesta que sí cuando diga «Aprobada». Si la terminal muestra otro monto, no registres la venta."

    static func confirmarMontoTarjeta(monto: Double) -> String {
        return "Sí, aprobó " + Formato.moneda(monto)
    }

    static let revisarMonto = "Revisar el monto"

    /// «Se guarda solo en este iPad…»: nunca dice «teléfono» en una tableta.
    static func ayudaReferencia(aparato: String) -> String {
        return "Se guarda solo en este \(aparato) y sale en el Corte."
    }

    // MARK: Turno retomado (TQ-12)

    static let cerrarTurnoRetomado = "Cerrar ese turno y abrir uno nuevo"
    static let seguirConTurno = "Seguir con este turno"
    static let preguntaCerrarTurno = "¿Cerrar ese turno?"
    static let confirmarCerrarTurno = "Sí, cerrar ese turno"
    static let volver = "Volver"

    /// Lo que debe saber quien cierra un turno retomado: cuánto efectivo se espera en la caja. Si todavía no llega el
    /// resumen del servidor, dice con cuánto fondo empezó el turno.
    static func advertenciaCerrarTurno(efectivoEsperado: Double?, fondo: Double) -> String {
        if let esperado = efectivoEsperado {
            return "Debe haber " + Formato.moneda(esperado) + " en efectivo en la caja. Vas a contarlo y cerrar ese turno; después puedes abrir uno nuevo."
        }
        return "Ese turno empezó con " + Formato.moneda(fondo) + " de fondo. En el Corte vas a contar el efectivo y cerrarlo; después puedes abrir uno nuevo."
    }

    /// «Retomaste el turno de las 5:04 p. m.» (de hoy) o «Retomaste el turno de vie 11 dic 5:04 p. m.». La hora va en
    /// 12 horas, como en el resto de la app.
    static func tituloRetomado(inicio: String?, ahora: Date = Date()) -> String {
        guard Formato.fecha(inicio) != nil else { return "Retomaste un turno abierto" }
        return "Retomaste el turno de " + cuandoDelTurno(inicio: inicio, ahora: ahora)
    }

    /// «las 5:04 p. m.» si el turno es de hoy; «vie 11 dic 5:04 p. m.» si no.
    static func cuandoDelTurno(inicio: String?, ahora: Date = Date()) -> String {
        if TaquillaTurno.esDeHoy(inicio, ahora: ahora) {
            return "las " + Formato.hora(iso: inicio)
        }
        return Formato.fechaHora(inicio).replacingOccurrences(of: " · ", with: " ")
    }

    // MARK: Corte (TQ-17)

    /// «Desde las 5:04 p. m.» si es de hoy; «Desde vie 11 dic 5:04 p. m.» si no; «Turno abierto» sin fecha.
    static func desdeCuando(inicio: String?, ahora: Date = Date()) -> String {
        guard Formato.fecha(inicio) != nil else { return "Turno abierto" }
        return "Desde " + cuandoDelTurno(inicio: inicio, ahora: ahora)
    }

    /// «4 ventas» / «1 venta»: un conteo no se escribe como una cifra de dinero.
    static func conteoVentas(_ n: Int) -> String {
        return Formato.entero(n) + (n == 1 ? " venta" : " ventas")
    }

    /// «0 cortesías» / «1 cortesía».
    static func conteoCortesias(_ n: Int) -> String {
        return Formato.entero(n) + (n == 1 ? " cortesía" : " cortesías")
    }

    // MARK: Perfil (TQ-19)

    /// El aviso de «¿Cerrar sesión?» cuando hay una caja abierta: dice cuánto efectivo debe haber.
    static func avisoCajaAbierta(hayTurno: Bool, efectivoEsperado: Double?) -> String? {
        if !hayTurno { return nil }
        if let esperado = efectivoEsperado {
            return "Hay una caja abierta con " + Formato.moneda(esperado) + " en efectivo."
        }
        return "Hay una caja abierta. Ciérrala en Corte antes de salir."
    }
}

// MARK: Acomodo

extension TaquillaDisposicion {

    /// TQ-09: en iPad (o cualquier panel de venta alto) el botón de cobrar va pegado al total, dentro del panel; en un
    /// teléfono acostado, que mide menos de 600 pt de alto, va anclado abajo para no esconderse al desplazar.
    static func cobroEnLinea(ancho: Double, alto: Double) -> Bool {
        return dosPaneles(ancho: ancho, alto: alto) && alto >= 600
    }

    /// TQ-06: con la letra grande del sistema (y con el teléfono acostado, que mide poco de alto) la barra de abajo es
    /// de una sola línea (el botón con el total); la forma de pago pasa al desplazamiento.
    static func controlesEnBarra(letraGrande: Bool, telefonoApaisado: Bool = false) -> Bool {
        return !letraGrande && !telefonoApaisado
    }

    /// TQ-09: las zonas de una función con pocas zonas van en rejilla; el mínimo de cada tarjeta.
    static let anchoMinimoDeZona: Double = 260

    /// TQ-08: la hoja de cobro y la de abrir caja se parten en dos columnas con el teléfono acostado.
    static func dosColumnasEnHoja(ancho: Double, alto: Double) -> Bool {
        return alto < altoDeTelefonoApaisado && ancho >= 560
    }
}

// MARK: Cobro en efectivo (TQ-08)

enum TaquillaEfectivo {

    /// El botón «Confirmar cobro» solo se enciende cuando el efectivo cubre el total. Con «Otro monto» y nada tecleado
    /// todavía no hay un monto que revisar: sigue apagado.
    static func puedeConfirmar(total: Double, recibidoTexto: String, otroMonto: Bool) -> Bool {
        if otroMonto && recibidoTexto.trimmingCharacters(in: .whitespaces).isEmpty { return false }
        return TaquillaDinero.calcularCambio(total: total, recibidoTexto: recibidoTexto).suficiente
    }
}

// MARK: Entregar: identificadores de accesibilidad (TQ-10)

/// Identificadores estables de la pantalla Entregar: el capturador y las pruebas de interfaz los buscan por aquí.
/// Los de una orden llevan el id de la orden al final (`taquilla.entregar.orden.<id>`).
enum TaquillaIds {
    static let entregarBuscador = "taquilla.entregar.buscador"
    static let entregarBuscar = "taquilla.entregar.buscar"
    static let entregarResultados = "taquilla.entregar.resultados"
    static let entregarVacio = "taquilla.entregar.vacio"
    static let entregarError = "taquilla.entregar.error"
    static let entregarFiltro = "taquilla.entregar.filtro"
    static let entregarConfirmacion = "taquilla.entregar.confirmacion"
    static let entregarConfirmar = "taquilla.entregar.confirmar"
    static let entregarCancelar = "taquilla.entregar.cancelar"
    static let entregarHecho = "taquilla.entregar.hecho"

    static let prefijoOrden = "taquilla.entregar.orden."
    static let prefijoEntregar = "taquilla.entregar.entregar."

    /// La fila (tarjeta) de una orden.
    static func orden(_ id: String) -> String { return prefijoOrden + id }
    /// El botón «Entregar boletos» de esa orden.
    static func botonEntregar(_ id: String) -> String { return prefijoEntregar + id }
}
