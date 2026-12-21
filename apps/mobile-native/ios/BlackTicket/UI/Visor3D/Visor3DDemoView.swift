#if DEBUG
import SwiftUI

// Pantalla de demostración del visor 3D (SOLO debug; no existe en Release). Gemela de `Visor3DDemoActivity` de Android.
//
// Abre el Teatro Degollado de demostración (`Visor3DDemoDatos.json`, 579 asientos) para probar en simulador o iPhone: giro,
// pellizco, toque de asiento, «Desde tu asiento», capas, respaldo al plano y los gestos. Se ve en el lienzo de Xcode
// (`#Preview`) o presentándola desde cualquier pantalla de depuración: `Visor3DDemoView()`.
//
// No toca la ficha ni la compra: esas pantallas pegan el fragmento de `INTEGRAR.md`.

struct Visor3DDemoView: View {
    @Environment(\.piel) private var piel
    @StateObject private var control = ControlVisor3D()
    @State private var ultimo = "Toca un asiento…"
    @State private var viendoPlano = false

    private static let demo: DatosVisor3D = leerDemo()

    var body: some View {
        let colores = piel.bt
        VStack(spacing: 0) {
            Text("Visor 3D · demostración")
                .font(BtFuente.calloutSemibold)
                .foregroundStyle(colores.text1)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, Esp.m)
                .padding(.vertical, Esp.s)
            if viendoPlano {
                VStack(spacing: Esp.m) {
                    Text("Aquí iría el plano 2D de la pantalla dueña.")
                        .font(BtFuente.calloutMedium)
                        .foregroundStyle(colores.text2)
                    BotonBT(titulo: "Volver al 3D", estilo: .secundario) { viendoPlano = false }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .padding(Esp.m)
            } else {
                Visor3D(datos: Self.demo, control: control, alEvento: { ultimo = Self.describir($0) }, alVerPlano: { viendoPlano = true })
            }
            Text(ultimo)
                .font(BtFuente.calloutMedium)
                .foregroundStyle(colores.text2)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(Esp.m)
        }
        .background(colores.canvas.ignoresSafeArea())
    }

    private static func describir(_ evento: EventoVisor3D) -> String {
        switch evento {
        case let .asientoTocado(_, etiqueta, fila, _, zona, precio, seleccionado):
            let dinero = precio.map { "$\(Int($0))" } ?? "sin precio"
            return "Asiento \(etiqueta) (fila \(fila)) · \(zona) · \(dinero) · \(seleccionado ? "elegido" : "quitado")"
        case let .zonaTocada(_, nombre): return "Pista \(nombre)"
        case let .zonaElegida(_, nombre, precio, libres): return "Zona \(nombre) · \(precio.map { "$\(Int($0))" } ?? "sin precio") · \(libres) libres"
        case let .camaraInicio(destino, _, ms): return "Cámara a \(destino.rawValue) (\(ms) ms)"
        case let .camaraLlego(destino, _, _, _, _): return "Cámara llegó a \(destino.rawValue)"
        case let .listo(asientos, zonas, calidad, ms): return "Listo: \(asientos) asientos, \(zonas) zonas, calidad \(calidad.rawValue), \(ms) ms"
        case let .calidad(calidad, automatica): return "Calidad: \(calidad.rawValue)\(automatica ? " (bajó sola)" : "")"
        case let .modo(modo, _): return "Modo: \(modo.rawValue)"
        case let .vecinos(_, anterior, siguiente): return "Vecinos libres: \(anterior == nil ? "no" : "sí") / \(siguiente == nil ? "no" : "sí")"
        case let .error(codigo, mensaje): return "Error \(codigo): \(mensaje)"
        case let .sinWebGL(motivo): return "Sin WebGL: \(motivo)"
        case let .puente(version): return "Puente \(version)"
        case let .diagnostico(texto): return "Diagnóstico: \(texto)"
        case let .primerCuadro(ms, _): return "Primer cuadro con imagen a los \(ms) ms"
        }
    }

    /// Lee el recinto de demostración. Solo para esta pantalla: la app real pasa el `snapshotData` tal cual llegó del API.
    private static func leerDemo() -> DatosVisor3D {
        guard let datos = Visor3DDemoDatos.json.data(using: .utf8),
              let o = (try? JSONSerialization.jsonObject(with: datos)) as? [String: Any],
              let mapa = o["seatMap"],
              let mapaJson = try? JSONSerialization.data(withJSONObject: mapa),
              let seatMapJson = String(data: mapaJson, encoding: .utf8) else {
            return DatosVisor3D(seatMapJson: "")
        }
        var estado: String?
        if let i = (o["interactive"] as? [String: Any])?["statusBySeat"], let d = try? JSONSerialization.data(withJSONObject: i) {
            estado = String(data: d, encoding: .utf8)
        }
        let zonas: [ZonaPrecio3D] = ((o["zonasPrecio"] as? [[String: Any]]) ?? []).compactMap { z in
            guard let id = z["id"] as? String, let zona = z["zona"] as? String, let precio = (z["precio"] as? NSNumber)?.doubleValue else { return nil }
            return ZonaPrecio3D(id: id, zona: zona, nombre: z["nombre"] as? String, precio: precio, disponibles: (z["disponibles"] as? NSNumber)?.intValue)
        }
        return DatosVisor3D(seatMapJson: seatMapJson, estadoAsientosJson: estado, zonasPrecio: zonas, moneda: (o["moneda"] as? String) ?? "MXN")
    }
}

#Preview("Visor 3D · demostración") {
    Visor3DDemoView()
}
#endif
