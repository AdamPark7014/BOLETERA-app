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
    /// La escala de la cámara a la que «Elegir asientos» dejó el mapa (`nil`: no se pidió). Mientras la cámara siga cerca de
    /// ella (`ModoDeAsientos.vigente`) los asientos se dibujan y se tocan solo por su paso en pantalla: con un mapa grande (iPad)
    /// «Elegir asientos» deja el zoom casi igual al del recinto completo y la regla de zoom relativo los ocultaba (MAPA-R6-03).
    private(set) var escalaDeModo: Double?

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

    /// ¿Sigue vigente el modo «asientos» con la cámara de ahora?
    var modoDeAsientos: Bool {
        ModoDeAsientos.vigente(escala: camara?.escala ?? 0, escalaDeEntrada: escalaDeModo)
    }

    /// El escenario salió del marco: arriba del plano hay una franja con la píldora «ESCENARIO» y el mapa se recorta debajo de ella
    /// (`FranjaDelEscenario`). Con el escenario a la vista, o en un recinto sin escenario, no hay franja.
    var franjaDelEscenario: Bool {
        guard let cam = camara else { return false }
        return FranjaDelEscenario.activa(
            escenario: mapa.escenario?.limitesMundo, camara: cam, marcoAncho: ancho, marcoAlto: alto
        )
    }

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
        // Otro tamaño de marco (giro, letra, panel): la cámara de «Elegir asientos» ya no es la que se pidió.
        if camara != nil && escalaDeModo != nil { escalaDeModo = nil }
        ancho = w
        alto = h
        let enc = CamaraMapa.encuadreDelMarco(mapa.limites, ancho: w, alto: h)
        let reajustar = camara == nil || enEncuadre
        encuadreCam = enc
        escMin = CamaraMapa.escalaMinima(enc)
        escMax = CamaraMapa.escalaMaxima(enc, pasoAsiento: mapa.pasoAsiento, densidad: densidad, conAsientos: mapa.tieneAsientos)
        let nueva: Camara
        if reajustar { nueva = enc } else if let actual = camara { nueva = limitarCam(actual) } else { nueva = enc }
        asignar(nueva)
    }

    /// Cuánto puede entrar el borde del recinto al marco. En el modo de asientos, más: una zona pegada al borde del recinto tiene
    /// que poder quedar con sus asientos de la punta ENTRE los carriles de las letras de fila, no debajo de ellos (MAPA-R6-03).
    private var margenDeCamara: Double {
        let base: Double = ReglasCamara.margen * densidad
        return escalaDeModo == nil ? base : max(base, CarrilesDeFila.ancho + EncuadreAsientos.aireVertical * 2)
    }

    private func limitarCam(_ c: Camara) -> Camara {
        CamaraMapa.limitar(
            c, limites: mapa.limites, ancho: ancho, alto: alto,
            escalaMin: escMin, escalaMax: escMax, margen: margenDeCamara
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
        let modo: Bool = ModoDeAsientos.vigente(escala: c.escala, escalaDeEntrada: escalaDeModo)
        let tocables = ModoDeAsientos.asientosTocables(pasoPx: paso / densidad, zoomRelativo: zoom, modo: modo)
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
        escalaDeModo = nil
        if let enc = encuadreCam { volarA(enc) }
    }

    /// Si la cámara destino ya está bastante más lejos que la de «Elegir asientos», se sale de ese modo.
    private func soltarModoSiSeAlejo(_ escala: Double) {
        guard let entrada = escalaDeModo else { return }
        if !ModoDeAsientos.vigente(escala: escala, escalaDeEntrada: entrada) { escalaDeModo = nil }
    }

    func acercar(_ factor: Double, fx: Double? = nil, fy: Double? = nil) {
        guard let c = camara else { return }
        let destino: Camara = CamaraMapa.zoomAlrededor(
            c, factor: factor, fx: fx ?? ancho / 2, fy: fy ?? alto / 2,
            ancho: ancho, alto: alto, escalaMin: escMin, escalaMax: escMax
        )
        soltarModoSiSeAlejo(destino.escala)
        volarA(destino)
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
        soltarModoSiSeAlejo(c.escala)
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
        escalaDeModo = nil
        volarA(CamaraMapa.camaraParaRect(z.seccion.limites, ancho: ancho, alto: alto, fraccion: 0.62, escalaMin: escMin, escalaMax: escMax))
    }

    /// Centra el escenario (o la cancha) en el marco sin cambiar el zoom: el chip «Escenario» de la barra de controles.
    func volarAlEscenario() {
        guard let e = mapa.escenario, let actual = camara else { return }
        volarA(Camara(escala: actual.escala, cx: e.cx, cy: e.cy))
    }

    /// Acerca hasta que TODOS los asientos de la zona queden a lo ancho, entre los carriles de las letras de fila, con el paso
    /// más cómodo que permita el marco (de 14 a 36 pt; zona entera si cabe con 16 pt o más). El encuadre sale de los asientos,
    /// no del contorno de la zona, y del tamaño del marco, no de un acercamiento fijo (MAPA-R6-03: en iPad la Platea quedaba
    /// cortada y faltaban los asientos 1, 2 y 14).
    func volarAAsientos(_ z: ZonaMapa) {
        var limites: LimitesMapa = z.seccion.limites
        if let a = z.seccion.asientos, let l = EncuadreAsientos.limites(xs: a.xs, ys: a.ys, paso: mapa.pasoAsiento) {
            limites = l
        }
        var encuadre: EncuadreDeAsientos = EncuadreAsientos.camara(
            asientos: limites, pasoAsiento: mapa.pasoAsiento, ancho: ancho, alto: alto, carril: CarrilesDeFila.ancho,
            escalaMin: escMin, escalaMax: escMax
        )
        // Con el escenario fuera del marco, arriba va la franja de su píldora: los asientos se encuadran debajo de ella.
        if FranjaDelEscenario.activa(
            escenario: mapa.escenario?.limitesMundo, camara: encuadre.camara, marcoAncho: ancho, marcoAlto: alto
        ) {
            encuadre = EncuadreAsientos.camara(
                asientos: limites, pasoAsiento: mapa.pasoAsiento, ancho: ancho, alto: alto, carril: CarrilesDeFila.ancho,
                escalaMin: escMin, escalaMax: escMax, margenSuperior: FranjaDelEscenario.altoDeLaFranja
            )
        }
        escalaDeModo = encuadre.camara.escala
        volarA(encuadre.camara)
    }
}
