import UIKit
import XCTest
@testable import BlackTicket

/// El 3D que se ve en negro (iPhone, 21-12-2026): «listo» solo dice que el lienzo existe. Estas pruebas cubren lo que la app hace con lo que
/// mide la página: leer sus renglones, tirar el visor cuando no hay imagen, caer al plano con un aviso claro y medir una captura.
@MainActor
final class Visor3DDiagnosticoTests: XCTestCase {

    // MARK: Lo que manda la página

    func testLeeLosRenglonesDelDiagnosticoYElPrimerCuadro() {
        XCTAssertEqual(
            PuenteVisor3D.leerEvento(#"{"tipo":"diagnostico","texto":"contexto webgl2 creado (388x598 css)"}"#),
            .diagnostico(texto: "contexto webgl2 creado (388x598 css)")
        )
        XCTAssertNil(PuenteVisor3D.leerEvento(#"{"tipo":"diagnostico","texto":""}"#), "Un renglón vacío no es un renglón")
        XCTAssertEqual(
            PuenteVisor3D.leerEvento(#"{"tipo":"primerCuadro","ms":2450,"detalle":"cuadro 2, 802/2304 px con luz"}"#),
            .primerCuadro(ms: 2450, detalle: "cuadro 2, 802/2304 px con luz")
        )
    }

    func testLosVeredictosDeLaPaginaTiranElVisor() {
        for codigo in ["contexto-no-creado", "lienzo-cero", "sin-dibujo", "lienzo-vacio", "sin-primer-cuadro"] {
            XCTAssertTrue(PuenteVisor3D.tiraElVisor(codigo: codigo), codigo)
        }
        // Un asiento que no existe o un error de JS suelto no tumban un 3D que sí se ve.
        XCTAssertFalse(PuenteVisor3D.tiraElVisor(codigo: "asiento"))
        XCTAssertFalse(PuenteVisor3D.tiraElVisor(codigo: "js"))
    }

    // MARK: El control del visor

    func testUnLienzoVacioTiraElVisorAunqueYaHayaAvisadoListo() {
        let control = ControlVisor3D()
        control.recibir(.listo(asientos: 579, zonas: 6, calidad: .media, ms: 40))
        XCTAssertEqual(control.fase, .listo, "«listo» solo dice que hay lienzo")
        XCTAssertFalse(control.hayPrimerCuadro)
        control.recibir(.error(codigo: "lienzo-vacio", mensaje: "La escena 3D se dibuja en negro en este teléfono."))
        XCTAssertEqual(control.fase, .fallo(codigo: "lienzo-vacio", mensaje: "La escena 3D se dibuja en negro en este teléfono."))
    }

    func testElPrimerCuadroSeAnotaYUnReintentoLoLimpia() {
        let control = ControlVisor3D()
        control.recibir(.listo(asientos: 1, zonas: 1, calidad: .media, ms: 5))
        control.recibir(.primerCuadro(ms: 2000, detalle: "cuadro 2"))
        XCTAssertTrue(control.hayPrimerCuadro)
        control.reintentar()
        XCTAssertFalse(control.hayPrimerCuadro, "Una página nueva tiene que volver a mostrar algo")
        XCTAssertEqual(control.fase, .cargando)
    }

    func testCaerDejaElFalloConSuCodigo() {
        let control = ControlVisor3D()
        control.recibir(.listo(asientos: 1, zonas: 1, calidad: .media, ms: 5))
        control.caer("sin-primer-cuadro", "No mostró nada en 20 s.")
        XCTAssertEqual(control.fase, .fallo(codigo: "sin-primer-cuadro", mensaje: "No mostró nada en 20 s."))
    }

    func testLosRenglonesDelDiagnosticoSeGuardanConTope() {
        let d = DiagnosticoVisor3D()
        d.anotar("  uno  ")
        d.anotar("")
        d.anotar("dos")
        XCTAssertEqual(d.renglones, ["uno", "dos"])
        XCTAssertEqual(d.texto, "uno\ndos")
        for i in 0..<(DiagnosticoVisor3D.maximoDeRenglones + 50) { d.anotar("renglón \(i)") }
        XCTAssertEqual(d.renglones.count, DiagnosticoVisor3D.maximoDeRenglones)
        d.reiniciar()
        XCTAssertTrue(d.renglones.isEmpty)
        XCTAssertEqual(d.texto, "")
    }

    // MARK: El camino de fallo en la ficha

    private func fichaConMapa() -> Vista3DDeFicha {
        let vista = Vista3DDeFicha()
        vista.recordar(evento: Data("{}".utf8), eventId: "e1")
        return vista
    }

    func testSiElVisorSeVeNegroLaFichaPasaSolaAlPlanoYLoDice() {
        let vista = fichaConMapa()
        XCTAssertTrue(vista.ofrece)
        vista.caerAlPlano(codigo: "lienzo-vacio")
        XCTAssertFalse(vista.activa, "Ya no queda un visor encima del plano")
        XCTAssertNil(vista.datos)
        XCTAssertNotNil(vista.avisoDeFallo, "La persona sabe por qué ve el plano")
        XCTAssertTrue(vista.prefierePlano, "No se vuelve a abrir solo (sería un ciclo de negro)")
        XCTAssertTrue(vista.ofrece, "Con otro fallo se puede reintentar tocando 3D")
    }

    func testSinWebGLYaNoSeOfreceElTresD() {
        let vista = fichaConMapa()
        vista.caerAlPlano(codigo: "sin-webgl")
        XCTAssertFalse(vista.ofrece)
        XCTAssertTrue(vista.avisoDeFallo?.contains("no puede dibujar") == true)
    }

    func testElAvisoDeFalloEsDePersonaYDistingueLaCausa() {
        let sinWebGL = PuenteVisor3D.avisoAlCaer(codigo: "sin-webgl")
        let memoria = PuenteVisor3D.avisoAlCaer(codigo: "proceso-perdido")
        let negro = PuenteVisor3D.avisoAlCaer(codigo: "lienzo-vacio")
        XCTAssertEqual(Set([sinWebGL, memoria, negro]).count, 3, "Tres causas, tres frases")
        XCTAssertEqual(PuenteVisor3D.avisoAlCaer(codigo: "contexto-perdido"), memoria)
        for texto in [sinWebGL, memoria, negro] {
            XCTAssertTrue(texto.contains("plano"), "Dice qué le queda a la persona: \(texto)")
            XCTAssertFalse(texto.contains("WebGL") || texto.contains("lienzo"), "Sin tecnicismos: \(texto)")
        }
    }

    func testElAvisoDeFalloDiceIPadEnUnaTableta() {
        for codigo in ["sin-webgl", "proceso-perdido", "lienzo-vacio"] {
            let tableta = PuenteVisor3D.avisoAlCaer(codigo: codigo, aparato: "iPad")
            XCTAssertFalse(tableta.contains("teléfono"), "En un iPad no dice teléfono: \(tableta)")
            XCTAssertTrue(tableta.contains("iPad"), tableta)
            // En el teléfono el texto no cambia.
            XCTAssertEqual(PuenteVisor3D.avisoAlCaer(codigo: codigo, aparato: "teléfono"), PuenteVisor3D.avisoAlCaer(codigo: codigo))
        }
        // La captura de CI busca este arranque: no cambia con el aparato.
        XCTAssertTrue(PuenteVisor3D.avisoAlCaer(codigo: "lienzo-vacio", aparato: "iPad").hasPrefix("El 3D no se dibujó bien"))
    }

    func testAbrirDeNuevoQuitaElAvisoDeFallo() {
        let vista = fichaConMapa()
        vista.caerAlPlano(codigo: "lienzo-vacio")
        XCTAssertNotNil(vista.avisoDeFallo)
        // Otro evento: el aviso de la ficha anterior no se arrastra.
        vista.recordar(evento: Data("{}".utf8), eventId: "e2")
        XCTAssertNil(vista.avisoDeFallo)
        XCTAssertFalse(vista.prefierePlano)
    }

    // MARK: Medir lo que se ve

    /// 100 píxeles RGBA opacos del mismo tono (`canal` en rojo, verde y azul).
    private func liso(_ canal: UInt8, pixeles: Int = 100) -> [UInt8] {
        var bytes: [UInt8] = []
        for _ in 0..<pixeles {
            bytes.append(canal)
            bytes.append(canal)
            bytes.append(canal)
            bytes.append(255)
        }
        return bytes
    }

    func testUnRectanguloNegroOLisoSeDetecta() {
        let negro = MedidaDeImagen.de(rgba: liso(0))
        XCTAssertTrue(negro.esNegroOLiso)
        XCTAssertEqual(negro.conLuz, 0)
        let casiNegro = MedidaDeImagen.de(rgba: liso(4))
        XCTAssertTrue(casiNegro.esNegroOLiso, "El fondo casi negro de la escena sigue siendo un negro")
        let gris = MedidaDeImagen.de(rgba: liso(120))
        XCTAssertFalse(gris.esNegroOLiso, "Un gris liso tiene luz: no es el negro del lienzo muerto")
        XCTAssertFalse(gris.tieneEscena, "Pero un fondo liso tampoco es una escena")
        XCTAssertFalse(negro.tieneEscena)
    }

    func testUnRecintoDibujadoNoEsNegro() {
        var datos: [UInt8] = liso(3, pixeles: 400)
        // El escenario y unas filas: 60 píxeles dorados.
        for i in 0..<60 {
            datos[i * 4] = 214
            datos[i * 4 + 1] = 178
            datos[i * 4 + 2] = 122
        }
        let m = MedidaDeImagen.de(rgba: datos)
        XCTAssertFalse(m.esNegroOLiso)
        XCTAssertTrue(m.tieneEscena, "Formas con luz y contraste: la persona ve el recinto")
        XCTAssertEqual(m.conLuz, 60)
        XCTAssertEqual(m.total, 400)
        XCTAssertGreaterThan(m.variacion, 0.05)
    }

    func testUnaImagenVaciaNoTruena() {
        let m = MedidaDeImagen.de(rgba: [])
        XCTAssertEqual(m.total, 0)
        XCTAssertTrue(m.esNegroOLiso)
    }

    func testUnaCapturaRealSeMide() throws {
        let tamano = CGSize(width: 80, height: 60)
        let negra = UIGraphicsImageRenderer(size: tamano).image { c in
            UIColor.black.setFill()
            c.fill(CGRect(origin: .zero, size: tamano))
        }
        let conEscenario = UIGraphicsImageRenderer(size: tamano).image { c in
            UIColor.black.setFill()
            c.fill(CGRect(origin: .zero, size: tamano))
            UIColor(red: 0.84, green: 0.70, blue: 0.48, alpha: 1).setFill()
            c.fill(CGRect(x: 10, y: 10, width: 60, height: 20))
        }
        let a = try XCTUnwrap(MedidaDeImagen.de(imagen: negra))
        let b = try XCTUnwrap(MedidaDeImagen.de(imagen: conEscenario))
        XCTAssertTrue(a.esNegroOLiso, a.texto)
        XCTAssertFalse(b.esNegroOLiso, b.texto)
    }

    func testSoloLosVeredictosDeLaPaginaLosDesmienteUnaCapturaConEscena() {
        for codigo in ["contexto-no-creado", "lienzo-cero", "sin-dibujo", "lienzo-vacio", "sin-primer-cuadro"] {
            XCTAssertTrue(PuenteVisor3D.esVeredictoDeLaPagina(codigo: codigo), codigo)
        }
        // Un contexto perdido o un recinto sin datos siguen tirando el visor aunque la captura anterior se viera bien.
        for codigo in ["contexto-perdido", "proceso-perdido", "datos", "json", "tiempo", "render"] {
            XCTAssertFalse(PuenteVisor3D.esVeredictoDeLaPagina(codigo: codigo), codigo)
        }
    }
}
