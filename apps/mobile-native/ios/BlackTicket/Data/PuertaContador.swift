import Foundation

// El número «dentro» del encabezado de la puerta (capataz, ronda 3, PU3-01).
//
// Antes el servidor SOBRESCRIBÍA el número cada 15 s con su cuenta, sin mirar lo que este teléfono ya había dejado pasar
// y aún no llegaba (la cola de escaneos sin señal) ni las lecturas que salieron antes de ese pase y llegaron después.
// Resultado: 5 → 4 → 4 → 5 con el mismo estado. Aquí vive la regla pura; el modelo solo le pasa los datos.
//
// Regla única:
//   - lo que se ve = lo que dice el servidor + las entradas pendientes de enviar − las salidas pendientes de enviar;
//   - una lectura del servidor solo se aplica si no cambió nada de este teléfono mientras viajaba (ni un pase nuevo,
//     ni la cola, ni una sincronización en curso); si cambió, se descarta y se conserva lo que ya se veía;
//   - con la cola vacía y sin cambios la cuenta del servidor manda: ahí el número SÍ puede bajar, por salidas reales
//     de otras puertas.

/// Lo que sigue en la cola de escaneos sin enviar, separado por modo.
struct ConteoDeCola: Equatable {
    var entradas: Int
    var salidas: Int

    var total: Int { entradas + salidas }

    static let vacio = ConteoDeCola(entradas: 0, salidas: 0)
}

/// El momento en que se pide (o llega) una lectura del servidor, para saber si este teléfono cambió entre las dos.
struct MomentoDeLectura: Equatable {
    /// Sube con cada pase, cada cambio de la cola y cada vuelta de sincronía.
    var generacion: Int
    var sincronizando: Bool
}

enum ContadorDentro {

    /// Cuenta la cola por modo. Un escaneo sin modo conocido no existe: `EscaneoLocal.modo` siempre lo trae.
    static func contar(_ cola: [EscaneoLocal]) -> ConteoDeCola {
        var entradas = 0
        var salidas = 0
        for escaneo in cola {
            if escaneo.modo == .salida {
                salidas += 1
            } else {
                entradas += 1
            }
        }
        return ConteoDeCola(entradas: entradas, salidas: salidas)
    }

    /// Servidor + entradas pendientes − salidas pendientes (+ el ajuste de la demostración, que en una versión de tienda
    /// siempre es 0). Nunca baja de 0.
    static func combinar(
        servidor: Int,
        pendientesEntrada: Int,
        pendientesSalida: Int,
        ajusteDeDemo: Int = 0
    ) -> Int {
        let entradas = max(0, pendientesEntrada)
        let salidas = max(0, pendientesSalida)
        return max(0, servidor + entradas - salidas + ajusteDeDemo)
    }

    /// ¿La lectura del servidor ya no refleja a este teléfono? Sí cuando: la cola de disco todavía no se ha leído (no se
    /// sabe cuánto falta por enviar), se está enviando la cola (el servidor puede contar un lote que la cola aún cuenta)
    /// o algo cambió entre pedir y recibir la lectura.
    static func esDesfasada(alPedir: MomentoDeLectura, alLlegar: MomentoDeLectura, colaLeida: Bool) -> Bool {
        if !colaLeida { return true }
        if alPedir.sincronizando || alLlegar.sincronizando { return true }
        return alPedir.generacion != alLlegar.generacion
    }

    /// El número que se enseña tras una lectura del servidor.
    /// - `servidor`: la cuenta del servidor (entraron − salieron); `nil` si no hubo dato.
    /// - `previo`: lo que se veía hasta ahora.
    /// - `desfasada`: ver `esDesfasada`. Una lectura desfasada nunca mueve un número que ya se ve; si todavía no había
    ///   nada, se usa igual (mejor un número casi exacto que «—»).
    static func aplicar(
        servidor: Int?,
        previo: Int?,
        pendientesEntrada: Int,
        pendientesSalida: Int,
        desfasada: Bool,
        ajusteDeDemo: Int = 0
    ) -> Int? {
        guard let valor = servidor else { return previo }
        if desfasada, previo != nil { return previo }
        return combinar(
            servidor: valor,
            pendientesEntrada: pendientesEntrada,
            pendientesSalida: pendientesSalida,
            ajusteDeDemo: ajusteDeDemo
        )
    }

    /// Un pase de este teléfono mueve el número al instante: +1 con entrada, −1 con salida. `nil` mientras no haya dato.
    static func tras(pase accion: AccionPuerta, actual: Int?) -> Int? {
        ReglasPuerta.aforoDentro(servidor: actual, recordado: nil, ajusteLocal: accion == .salida ? -1 : 1)
    }
}
