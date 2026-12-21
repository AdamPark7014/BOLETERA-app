import XCTest
@testable import BlackTicket

/// Los mandos nuevos del visor (puente 1.2): lo que la app manda (textos de JS) y lo que la página contesta (eventos).
/// El gemelo de Android usa los mismos textos y los mismos eventos: `apps/mobile-native/visor3d/README.md`.
final class Visor3DMandosTests: XCTestCase {
    // MARK: Lo que la app manda

    func testCamaraARecintoSinIdNiOpciones() {
        XCTAssertEqual(PuenteVisor3D.jsCamara(.recinto), #"btVisor.camara("recinto",null,{})"#)
    }

    func testCamaraAUnaZonaAUnAsientoYALaVistaLlevaSuId() {
        XCTAssertEqual(PuenteVisor3D.jsCamara(.zona, id: "z1"), #"btVisor.camara("zona","z1",{})"#)
        XCTAssertEqual(PuenteVisor3D.jsCamara(.asiento, id: "A-12"), #"btVisor.camara("asiento","A-12",{})"#)
        XCTAssertEqual(PuenteVisor3D.jsCamara(.vista, id: "A-12", ms: 1500), #"btVisor.camara("vista","A-12",{"ms":1500})"#)
    }

    func testCamaraConOpcionesYLoQueNoAplicaSeIgnora() {
        XCTAssertEqual(
            PuenteVisor3D.jsCamara(.zona, id: "z1", ms: 700, cenital: true, subir: 0.12),
            #"btVisor.camara("zona","z1",{"ms":700,"vista":"cenital","subir":0.12})"#
        )
        // `cenital` solo cuenta para una zona; `subir` se recorta a 0–0.4 y `ms` no baja de 0.
        XCTAssertEqual(PuenteVisor3D.jsCamara(.asiento, id: "A", ms: -5, cenital: true, subir: 3), #"btVisor.camara("asiento","A",{"ms":0,"subir":0.4})"#)
    }

    func testUnIdConComillasYSaltosNoRompeElTexto() {
        XCTAssertEqual(PuenteVisor3D.jsCamara(.zona, id: "a\"b\nc"), "btVisor.camara(\"zona\",\"a\\\"b\\nc\",{})")
    }

    func testEnfocarZonaConYSinFuerza() {
        XCTAssertEqual(PuenteVisor3D.jsEnfocarZona("z1"), #"btVisor.enfocarZona("z1")"#)
        XCTAssertEqual(PuenteVisor3D.jsEnfocarZona("z1", atenuar: 0.9), #"btVisor.enfocarZona("z1",0.9)"#)
        XCTAssertEqual(PuenteVisor3D.jsEnfocarZona(nil), "btVisor.enfocarZona(null)")
        XCTAssertEqual(PuenteVisor3D.jsEnfocarZona("z1", atenuar: 7), #"btVisor.enfocarZona("z1",1)"#, "La fuerza se recorta a 0–1")
    }

    func testOcultarEscenaAlTocarYMovimientoReducido() {
        XCTAssertEqual(PuenteVisor3D.jsOcultar(), #"btVisor.ocultar({"mastil":false,"marcador":false,"aroCercano":false})"#)
        XCTAssertEqual(PuenteVisor3D.jsOcultar(mastil: true, aroCercano: true), #"btVisor.ocultar({"mastil":true,"marcador":false,"aroCercano":true})"#)
        XCTAssertEqual(PuenteVisor3D.jsEscena(.papel), #"btVisor.escena("papel")"#)
        XCTAssertEqual(PuenteVisor3D.jsEscena(.noche), #"btVisor.escena("noche")"#)
        XCTAssertEqual(PuenteVisor3D.jsAlTocar(.zona), #"btVisor.alTocar("zona")"#)
        XCTAssertEqual(PuenteVisor3D.jsAlTocar(.asiento), #"btVisor.alTocar("asiento")"#)
        XCTAssertEqual(PuenteVisor3D.jsMovimientoReducido(true), "btVisor.movimientoReducido(true)")
        XCTAssertEqual(PuenteVisor3D.jsMovimientoReducido(false), "btVisor.movimientoReducido(false)")
        XCTAssertEqual(PuenteVisor3D.jsMovimientoReducido(nil), "btVisor.movimientoReducido(null)")
    }

    // MARK: Lo que la página contesta

    func testLeeLaZonaElegidaConPrecioYLibres() {
        XCTAssertEqual(
            PuenteVisor3D.leerEvento(#"{"tipo":"zonaTocada","id":"of1","nombre":"Luneta Central","origen":"zona","precio":1200,"libres":187}"#),
            .zonaElegida(id: "of1", nombre: "Luneta Central", precio: 1200, libres: 187)
        )
        XCTAssertEqual(
            PuenteVisor3D.leerEvento(#"{"tipo":"zonaTocada","id":"s9","nombre":"Cortesía","origen":"zona","precio":null,"libres":0}"#),
            .zonaElegida(id: "s9", nombre: "Cortesía", precio: nil, libres: 0)
        )
    }

    func testLaPistaDePieSigueSiendoLaDeSiempre() {
        XCTAssertEqual(
            PuenteVisor3D.leerEvento(#"{"tipo":"zonaTocada","id":"g1","nombre":"General","origen":"pista"}"#),
            .zonaTocada(id: "g1", nombre: "General")
        )
        // Una página vieja no manda `origen`: es una pista.
        XCTAssertEqual(PuenteVisor3D.leerEvento(#"{"tipo":"zonaTocada","id":"g1","nombre":"General"}"#), .zonaTocada(id: "g1", nombre: "General"))
    }

    func testLeeElInicioYLaLlegadaDeLaCamara() {
        XCTAssertEqual(
            PuenteVisor3D.leerEvento(#"{"tipo":"camara","fase":"inicio","destino":"zona","id":"of1","ms":900}"#),
            .camaraInicio(destino: .zona, id: "of1", ms: 900)
        )
        XCTAssertEqual(
            PuenteVisor3D.leerEvento(#"{"tipo":"camara","fase":"inicio","destino":"recinto","id":null,"ms":0}"#),
            .camaraInicio(destino: .recinto, id: nil, ms: 0)
        )
        XCTAssertEqual(
            PuenteVisor3D.leerEvento(#"{"tipo":"camara","fase":"llego","destino":"vista","id":"A-12","ojo":[1.5,3,-4.25],"mira":[0,1,-30],"fov":42}"#),
            .camaraLlego(destino: .vista, id: "A-12", ojo: [1.5, 3, -4.25], mira: [0, 1, -30], fov: 42)
        )
    }

    func testUnaCamaraConDestinoDesconocidoSeIgnora() {
        XCTAssertNil(PuenteVisor3D.leerEvento(#"{"tipo":"camara","fase":"inicio","destino":"volar","id":null,"ms":1}"#))
        XCTAssertNil(PuenteVisor3D.leerEvento(#"{"tipo":"camara","fase":"llego"}"#))
    }

    // MARK: El control

    @MainActor
    func testElControlSigueLaCamaraConLosEventos() {
        let control = ControlVisor3D()
        XCTAssertEqual(control.camara, .quieta)
        control.moverCamara(.zona, id: "of1")
        XCTAssertEqual(control.camara, .volando(destino: .zona, id: "of1"))
        control.recibir(.camaraLlego(destino: .zona, id: "of1", ojo: [0, 1, 2], mira: [0, 0, 0], fov: 40))
        XCTAssertEqual(control.camara, .llego(destino: .zona, id: "of1"))
        // Cambiar de modo (la página remonta el visor) deja la cámara sin orden.
        control.verDesdeAsiento("A-1")
        XCTAssertEqual(control.camara, .quieta)
    }
}
