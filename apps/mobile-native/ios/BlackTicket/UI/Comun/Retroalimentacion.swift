import AVFoundation
import Observation
import SwiftUI
import UIKit

// Sonido y vibración de la taquilla y la puerta (gemela de `ui/taquilla/SonidoHaptica.kt` de Android). Los tonos se
// GENERAN en memoria (ondas senoidales y cuadradas): no hay archivos de audio ni descargas. Cada perfil de equipo
// tiene sus dos interruptores en el Perfil: sonido y vibración (`AjustesEquipoView`).

/// Los avisos que suenan. Cada uno se distingue sin mirar la pantalla.
enum Tono: CaseIterable {
    case pase, rechazo, aviso, cobro, toque
}

/// Un trozo de tono: frecuencia en Hz (0 = silencio), duración en ms y si es cuadrada (más áspera).
struct TrozoDeTono: Equatable {
    var hz: Int
    var ms: Int
    var cuadrada = false
}

let frecuenciaDeMuestreo = 22_050

/// Secuencia de cada tono: pase agudo y ascendente, rechazo grave y áspero, aviso medio doble.
func trozosDe(_ tono: Tono) -> [TrozoDeTono] {
    switch tono {
    case .pase: return [TrozoDeTono(hz: 1175, ms: 90), TrozoDeTono(hz: 1568, ms: 170)]
    case .rechazo:
        return [
            TrozoDeTono(hz: 190, ms: 230, cuadrada: true),
            TrozoDeTono(hz: 0, ms: 80),
            TrozoDeTono(hz: 150, ms: 360, cuadrada: true),
        ]
    case .aviso: return [TrozoDeTono(hz: 660, ms: 120), TrozoDeTono(hz: 0, ms: 90), TrozoDeTono(hz: 660, ms: 120)]
    case .cobro: return [TrozoDeTono(hz: 880, ms: 80), TrozoDeTono(hz: 1320, ms: 200)]
    case .toque: return [TrozoDeTono(hz: 1000, ms: 30)]
    }
}

/// Muestras PCM de 16 bits para una secuencia de tonos. Cada trozo entra y sale con una rampa corta (6 ms) para que
/// no truene al empezar ni al terminar.
func generarMuestras(_ trozos: [TrozoDeTono], hzMuestreo: Int = frecuenciaDeMuestreo) -> [Int16] {
    var salida: [Int16] = []
    for t in trozos {
        let n = hzMuestreo * t.ms / 1000
        let rampa = max(1, hzMuestreo * 6 / 1000)
        for i in 0..<max(0, n) {
            if t.hz <= 0 {
                salida.append(0)
                continue
            }
            let fase = 2.0 * Double.pi * Double(t.hz) * Double(i) / Double(hzMuestreo)
            var v = sin(fase)
            if t.cuadrada { v = v >= 0 ? 0.7 : -0.7 }
            let sube = min(Double(i) / Double(rampa), 1.0)
            let baja = min(Double(n - 1 - i) / Double(rampa), 1.0)
            salida.append(Int16(v * 0.55 * sube * baja * Double(Int16.max)))
        }
    }
    return salida
}

/// Un WAV de 16 bits mono con esas muestras, listo para `AVAudioPlayer(data:)`.
func datosWav(_ muestras: [Int16], hzMuestreo: Int = frecuenciaDeMuestreo) -> Data {
    var d = Data()
    func u32(_ v: UInt32) { var x = v.littleEndian; withUnsafeBytes(of: &x) { d.append(contentsOf: $0) } }
    func u16(_ v: UInt16) { var x = v.littleEndian; withUnsafeBytes(of: &x) { d.append(contentsOf: $0) } }
    let bytesDeDatos = UInt32(muestras.count * 2)
    d.append(contentsOf: Array("RIFF".utf8)); u32(36 + bytesDeDatos)
    d.append(contentsOf: Array("WAVE".utf8))
    d.append(contentsOf: Array("fmt ".utf8)); u32(16); u16(1); u16(1)
    u32(UInt32(hzMuestreo)); u32(UInt32(hzMuestreo * 2)); u16(2); u16(16)
    d.append(contentsOf: Array("data".utf8)); u32(bytesDeDatos)
    for m in muestras { u16(UInt16(bitPattern: m)) }
    return d
}

/// Interruptores de sonido y vibración. Se guardan en el teléfono y valen para taquilla y puerta.
@Observable
final class AjustesEquipo {
    static let compartidos = AjustesEquipo()

    static let claveSonido = "equipo.sonido"
    static let claveVibracion = "equipo.vibracion"

    private(set) var sonido: Bool
    private(set) var vibracion: Bool

    @ObservationIgnored private let defaults: UserDefaults

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
        // Sin valor guardado, los dos van encendidos.
        self.sonido = defaults.object(forKey: AjustesEquipo.claveSonido) as? Bool ?? true
        self.vibracion = defaults.object(forKey: AjustesEquipo.claveVibracion) as? Bool ?? true
    }

    func cambiarSonido(_ activo: Bool) {
        sonido = activo
        defaults.set(activo, forKey: AjustesEquipo.claveSonido)
    }

    func cambiarVibracion(_ activo: Bool) {
        vibracion = activo
        defaults.set(activo, forKey: AjustesEquipo.claveVibracion)
    }
}

/// Un patrón de vibración por resultado: se distinguen sin mirar la pantalla.
enum PatronHaptico {
    case pase, rechazo, aviso, cobro, toque
}

/// Reproduce los tonos (nunca en el hilo de la pantalla) y vibra si la persona lo deja activo.
@MainActor
enum Retroalimentacion {
    private static var reproductores: [AVAudioPlayer] = []
    private static var sesionLista = false

    static func sonar(_ tono: Tono, ajustes: AjustesEquipo = .compartidos) {
        guard ajustes.sonido else { return }
        let datos = datosWav(generarMuestras(trozosDe(tono)))
        prepararSesion()
        guard let reproductor = try? AVAudioPlayer(data: datos) else { return }
        reproductores.removeAll { !$0.isPlaying }
        reproductores.append(reproductor)
        reproductor.volume = 1.0
        reproductor.play()
    }

    static func vibrar(_ patron: PatronHaptico, ajustes: AjustesEquipo = .compartidos) {
        guard ajustes.vibracion else { return }
        switch patron {
        case .pase: Haptica.exito()
        case .rechazo:
            Haptica.error()
            Haptica.golpes(2, estilo: .heavy, cada: 140)
        case .aviso: Haptica.aviso()
        case .cobro:
            Haptica.exito()
        case .toque: Haptica.toque(.light)
        }
    }

    /// Venta cobrada: tono de «ping» y un toque largo.
    static func cobroListo(ajustes: AjustesEquipo = .compartidos) {
        sonar(.cobro, ajustes: ajustes)
        vibrar(.cobro, ajustes: ajustes)
    }

    /// Algo no salió (sin señal, sin permiso, PIN mal): dos toques cortos.
    static func fallo(ajustes: AjustesEquipo = .compartidos) {
        sonar(.aviso, ajustes: ajustes)
        vibrar(.aviso, ajustes: ajustes)
    }

    /// Veredicto de la puerta: tono y vibración propios de «pase» y «rechazo».
    static func veredicto(pasa: Bool, ajustes: AjustesEquipo = .compartidos) {
        sonar(pasa ? .pase : .rechazo, ajustes: ajustes)
        vibrar(pasa ? .pase : .rechazo, ajustes: ajustes)
    }

    private static func prepararSesion() {
        guard !sesionLista else { return }
        sesionLista = true
        let sesion = AVAudioSession.sharedInstance()
        try? sesion.setCategory(.playback, options: [.mixWithOthers])
        try? sesion.setActive(true)
    }
}

/// Un renglón con interruptor, de 56 pt como las demás filas.
struct InterruptorBT: View {
    @Environment(\.piel) private var piel
    let titulo: String
    let detalle: String
    @Binding var activo: Bool
    var divisor = true

    var body: some View {
        Toggle(isOn: $activo) {
            VStack(alignment: .leading, spacing: 0) {
                Text(titulo).font(Tipo.cuerpo).foregroundStyle(piel.tinta)
                Text(detalle).font(piel.tipoSecundario).foregroundStyle(piel.tintaSuave)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .tint(piel.v4.ok)
        .padding(.horizontal, Esp.m)
        .padding(.vertical, Esp.s)
        .frame(minHeight: 72)
        .overlay(alignment: .bottom) {
            if divisor { Rectangle().fill(piel.borde).frame(height: 1).padding(.leading, Esp.m) }
        }
        .accessibilityElement(children: .combine)
    }
}

/// Los interruptores de sonido y vibración de la taquilla y la puerta, para el espacio `extra` del perfil:
/// `PerfilEquipoView(escala: 1, extra: { AjustesEquipoView() })`.
struct AjustesEquipoView: View {
    @Environment(\.piel) private var piel
    @State private var ajustes = AjustesEquipo.compartidos
    /// Lo que dice debajo de «Sonido»: la taquilla cobra y escanea; la puerta solo escanea.
    var detalleDeSonido = "Tonos al cobrar y al escanear"

    var body: some View {
        VStack(alignment: .leading, spacing: Esp.s) {
            Text("Sonido y vibración")
                .font(Tipo.secundarioNegrita)
                .foregroundStyle(piel.tintaSuave)
                .padding(.horizontal, Esp.mini)
            VStack(spacing: 0) {
                InterruptorBT(
                    titulo: "Sonido", detalle: detalleDeSonido,
                    activo: Binding(
                        get: { ajustes.sonido },
                        set: { nuevo in
                            ajustes.cambiarSonido(nuevo)
                            if nuevo { Retroalimentacion.sonar(.toque) }
                        }
                    )
                )
                InterruptorBT(
                    titulo: "Vibración", detalle: "Un toque distinto por resultado",
                    activo: Binding(
                        get: { ajustes.vibracion },
                        set: { nuevo in
                            ajustes.cambiarVibracion(nuevo)
                            if nuevo { Retroalimentacion.vibrar(.toque) }
                        }
                    ),
                    divisor: false
                )
            }
            .background(piel.superficie, in: RoundedRectangle(cornerRadius: Radio.tarjeta, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: Radio.tarjeta, style: .continuous).stroke(piel.borde, lineWidth: 1))
        }
        .padding(.top, Esp.l)
    }
}
