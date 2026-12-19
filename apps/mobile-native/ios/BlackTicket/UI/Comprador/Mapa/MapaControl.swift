import Observation
import SwiftUI
import UIKit

// La cámara del mapa y sus movimientos. Port de Android: `ControlMapa` en `ui/mapa/MapaRecintoView.kt`.
//
// El dibujo lee la cámara solo en el lienzo y en la pastilla (dos vistas chicas): arrastrar o pellizcar no vuelve a
// armar la ficha entera. Lo que sí cambia pocas veces (`enEncuadre`, `cercaDeAsientos`, `asientosTocables`) es lo
// único que el resto de la pantalla observa.
// Mejoras sobre Android: el arrastre sigue con inercia al soltar, y el resorte corre con el reloj de la pantalla
// (60 u 120 cuadros por segundo según el aparato).

/// Llama a un cierre en cada cuadro de la pantalla hasta que el cierre diga que ya terminó.
@MainActor
final class RelojDeCuadros {
    private var enlace: CADisplayLink?
    private var alCuadro: ((Double) -> Bool)?
    private var ultimo: CFTimeInterval = 0
    private let puente = Puente()

    @MainActor
    private final class Puente: NSObject {
        weak var dueno: RelojDeCuadros?
        @objc func tic(_ enlace: CADisplayLink) {
            // Si el dueño ya no existe, el enlace no debe seguir latiendo para nadie.
            guard let dueno else {
                enlace.invalidate()
                return
            }
            dueno.avanzar(enlace)
        }
    }

    var activo: Bool { enlace != nil }

    func arrancar(_ cuadro: @escaping (Double) -> Bool) {
        detener()
        alCuadro = cuadro
        puente.dueno = self
        let nuevo = CADisplayLink(target: puente, selector: #selector(Puente.tic(_:)))
        ultimo = 0
        nuevo.add(to: .main, forMode: .common)
        enlace = nuevo
    }

    func detener() {
        enlace?.invalidate()
        enlace = nil
        alCuadro = nil
    }

    private func avanzar(_ enlace: CADisplayLink) {
        let ahora = enlace.timestamp
        let dt: Double = ultimo == 0 ? 1.0 / 60.0 : min(ahora - ultimo, 0.05)
        ultimo = ahora
        guard let alCuadro else { return }
        if !alCuadro(dt) { detener() }
    }
}

@MainActor
@Observable
final class ControlMapa {
    @ObservationIgnored let mapa: MapaRecinto

    /// La cámara actual. Solo la leen el lienzo y la pastilla.
    private(set) var camara: Camara?
    /// El recinto se ve completo («Ver todo»): con un dedo el mapa deja pasar el arrastre a la página.
    private(set) var enEncuadre = true
    /// La separación de asientos en pantalla ya llega a `asientoVisible`.
    private(set) var cercaDeAsientos = false
    /// … y ya llega a `asientoTocable`: desde aquí un toque elige un asiento.
    private(set) var asientosTocables = false

    @ObservationIgnored private(set) var ancho: Double = 0
    @ObservationIgnored private(set) var alto: Double = 0
    @ObservationIgnored var reducido = false
    @ObservationIgnored private var encuadreCam: Camara?
    @ObservationIgnored private var escMin: Double = 1
    @ObservationIgnored private var escMax: Double = 1
    @ObservationIgnored private let reloj = RelojDeCuadros()
    /// Escala de pantalla = 1 punto: en iOS las medidas ya van en puntos.
    @ObservationIgnored let densidad: Double = 1

    init(mapa: MapaRecinto) {
        self.mapa = mapa
    }

    var pasoPx: Double { (camara?.escala ?? 0) * mapa.pasoAsiento }

    /// Cuánto se acercó el mapa respecto al recinto completo (1 = completo). Con él se decide si ya se ven los asientos.
    var zoomRelativo: Double {
        VistaAsientos.zoomRelativo(escala: camara?.escala ?? 0, escalaEncuadre: encuadreCam?.escala ?? 0)
    }

    // MARK: Medir y limitar

    func medir(_ tamano: CGSize) {
        let w = Double(tamano.width)
        let h = Double(tamano.height)
        if w <= 0 || h <= 0 { return }
        if w == ancho && h == alto && camara != nil { return }
        ancho = w
        alto = h
        let enc = CamaraMapa.encuadre(mapa.limites, ancho: w, alto: h)
        let reajustar = camara == nil || enEncuadre
        encuadreCam = enc
        escMin = CamaraMapa.escalaMinima(enc)
        escMax = CamaraMapa.escalaMaxima(enc, pasoAsiento: mapa.pasoAsiento, densidad: densidad, conAsientos: mapa.tieneAsientos)
        let nueva: Camara
        if reajustar { nueva = enc } else if let actual = camara { nueva = limitarCam(actual) } else { nueva = enc }
        asignar(nueva)
    }

    private func limitarCam(_ c: Camara) -> Camara {
        CamaraMapa.limitar(
            c, limites: mapa.limites, ancho: ancho, alto: alto,
            escalaMin: escMin, escalaMax: escMax, margen: ReglasCamara.margen * densidad
        )
    }

    private func poner(_ c: Camara) {
        asignar(limitarCam(c))
    }

    private func asignar(_ c: Camara) {
        camara = c
        if let enc = encuadreCam {
            let nuevo = CamaraMapa.estaEnEncuadre(c, enc)
            if nuevo != enEncuadre { enEncuadre = nuevo }
        }
        let paso = c.escala * mapa.pasoAsiento
        let cerca = paso >= ReglasCamara.asientoVisible * densidad
        if cerca != cercaDeAsientos { cercaDeAsientos = cerca }
        let zoom: Double = VistaAsientos.zoomRelativo(escala: c.escala, escalaEncuadre: encuadreCam?.escala ?? 0)
        let tocables = VistaAsientos.asientosTocables(pasoPx: paso / densidad, zoomRelativo: zoom)
        if tocables != asientosTocables { asientosTocables = tocables }
    }

    // MARK: Movimientos

    func detener() { reloj.detener() }

    /// Vuela a una cámara con un resorte (amortiguación 0.86, rigidez media-baja, como en Android).
    func volarA(_ destino: Camara) {
        guard let desde = camara else { return }
        let meta = limitarCam(destino)
        reloj.detener()
        if reducido {
            poner(meta)
            return
        }
        var x = 0.0
        var v = 0.0
        let rigidez = 400.0
        let freno = 2 * 0.86 * rigidez.squareRoot()
        reloj.arrancar { [weak self] (dt: Double) -> Bool in
            guard let self else { return false }
            let pasos = max(1, Int((dt / 0.004).rounded(.up)))
            let h = dt / Double(pasos)
            for _ in 0..<pasos {
                let aceleracion = -rigidez * (x - 1) - freno * v
                v += aceleracion * h
                x += v * h
            }
            self.poner(CamaraMapa.interpolar(desde, meta, x))
            if abs(x - 1) < 0.0005 && abs(v) < 0.005 {
                self.poner(meta)
                return false
            }
            return true
        }
    }

    func verTodo() {
        if let enc = encuadreCam { volarA(enc) }
    }

    func acercar(_ factor: Double, fx: Double? = nil, fy: Double? = nil) {
        guard let c = camara else { return }
        volarA(CamaraMapa.zoomAlrededor(
            c, factor: factor, fx: fx ?? ancho / 2, fy: fy ?? alto / 2,
            ancho: ancho, alto: alto, escalaMin: escMin, escalaMax: escMax
        ))
    }

    /// Pellizco y arrastre: sigue al dedo sin resorte.
    func transformar(centro: CGPoint, pan: CGPoint, zoom: Double) {
        guard var c = camara else { return }
        if zoom != 1 {
            c = CamaraMapa.zoomAlrededor(
                c, factor: zoom, fx: Double(centro.x), fy: Double(centro.y),
                ancho: ancho, alto: alto, escalaMin: escMin, escalaMax: escMax
            )
        }
        if pan != .zero { c = CamaraMapa.moverPantalla(c, dx: Double(pan.x), dy: Double(pan.y)) }
        poner(c)
    }

    /// Al soltar el dedo el mapa sigue un poco más y frena solo (velocidad en puntos por segundo).
    func inercia(velocidad: CGPoint) {
        if reducido || camara == nil { return }
        var vx = Double(velocidad.x)
        var vy = Double(velocidad.y)
        if (vx * vx + vy * vy).squareRoot() < 120 { return }
        reloj.arrancar { [weak self] (dt: Double) -> Bool in
            guard let self, let actual = self.camara else { return false }
            let freno = exp(-3.4 * dt)
            vx *= freno
            vy *= freno
            self.poner(CamaraMapa.moverPantalla(actual, dx: vx * dt, dy: vy * dt))
            return (vx * vx + vy * vy).squareRoot() > 18
        }
    }

    func dobleToque(_ p: CGPoint) {
        guard let c = camara, let enc = encuadreCam else { return }
        if c.escala < enc.escala * 1.8 {
            acercar(2.6, fx: Double(p.x), fy: Double(p.y))
        } else {
            verTodo()
        }
    }

    /// Centra una zona y la deja ocupando algo más de la mitad del marco.
    func volarAZona(_ z: ZonaMapa) {
        volarA(CamaraMapa.camaraParaRect(z.seccion.limites, ancho: ancho, alto: alto, fraccion: 0.62, escalaMin: escMin, escalaMax: escMax))
    }

    /// Centra el escenario (o la cancha) en el marco sin cambiar el zoom: el chip «Escenario» de la barra de controles.
    func volarAlEscenario() {
        guard let e = mapa.escenario, let actual = camara else { return }
        volarA(Camara(escala: actual.escala, cx: e.cx, cy: e.cy))
    }

    /// Acerca hasta que los asientos de la zona queden cómodos para el dedo, centrado en ella.
    func volarAAsientos(_ z: ZonaMapa) {
        let bruta = CamaraMapa.escalaParaElegirAsientos(
            pasoAsiento: mapa.pasoAsiento, densidad: densidad, escalaEncuadre: encuadreCam?.escala ?? escMin
        )
        let escala = min(max(bruta, escMin), max(escMin, escMax))
        volarA(Camara(escala: escala, cx: z.seccion.cx, cy: z.seccion.cy))
    }
}
