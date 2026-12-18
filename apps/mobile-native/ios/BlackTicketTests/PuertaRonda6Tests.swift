import XCTest
@testable import BlackTicket

// Pruebas de la ronda 5 del capataz (18-12-2026) para la puerta. Lógica pura: no dibujan nada.

// MARK: PU4-01 · «Dejar pasar» dice por qué está apagado y la hoja no esconde la casilla

final class PuertaAdmisionMotivoTests: XCTestCase {

    private func motivo(
        puedePasar: Bool = true,
        puedeConfirmar: Bool = true,
        identificacion: Bool = false,
        nombre: String = "Valentina Pruebas",
        enviando: Bool = false
    ) -> String? {
        PuertaAdmisionReglas.motivoApagado(
            puedePasar: puedePasar,
            puedeConfirmar: puedeConfirmar,
            identificacionVista: identificacion,
            nombre: nombre,
            enviando: enviando
        )
    }

    func testSinMarcarLaIdentificacionLoDice() {
        XCTAssertEqual(motivo(), PuertaAdmisionReglas.marcaIdentificacion)
        XCTAssertTrue(PuertaAdmisionReglas.marcaIdentificacion.contains("Vi su identificación"))
    }

    func testConLaIdentificacionMarcadaYElNombrePuestoYaNoDiceNada() {
        XCTAssertNil(motivo(identificacion: true))
    }

    func testSinNombreDiceQueFaltaElNombre() {
        XCTAssertEqual(motivo(identificacion: true, nombre: "   "), PuertaAdmisionReglas.escribeNombre)
    }

    func testSinNombreNiIdentificacionDiceLasDosCosas() {
        XCTAssertEqual(motivo(identificacion: false, nombre: ""), PuertaAdmisionReglas.nombreEIdentificacion)
    }

    /// Un boleto que no puede pasar (ya entró, revendido) lleva su propio aviso rojo: no se le pide una casilla.
    func testUnBoletoQueNoPuedePasarNoPideCasilla() {
        XCTAssertNil(motivo(puedePasar: false))
    }

    func testUnBoletoSinNombreRegistradoNoPideCasilla() {
        XCTAssertNil(motivo(puedeConfirmar: false))
    }

    func testMientrasSeEnviaNoSeMuestraNingunMotivo() {
        XCTAssertNil(motivo(enviando: true))
    }

    func testElNombreVaEnElPieSoloSiElBoletoNoLoTrae() {
        XCTAssertTrue(PuertaAdmisionReglas.nombreVaEnElPie(nombreInicial: ""))
        XCTAssertTrue(PuertaAdmisionReglas.nombreVaEnElPie(nombreInicial: "  "))
        XCTAssertFalse(PuertaAdmisionReglas.nombreVaEnElPie(nombreInicial: "Valentina Pruebas"))
    }

    /// Con letra grande el contenido mide más que el tope: la hoja se abre a pantalla casi completa y no esconde nada.
    func testConContenidoLargoLaHojaVaAPantallaCompleta() {
        XCTAssertFalse(PuertaAdmisionReglas.hojaAPantallaCompleta(altoMedido: 520))
        XCTAssertTrue(PuertaAdmisionReglas.hojaAPantallaCompleta(altoMedido: 900))
        XCTAssertEqual(PuertaAdmisionReglas.altoDeHoja(altoMedido: 520), 548, accuracy: 0.001)
        XCTAssertEqual(PuertaAdmisionReglas.altoDeHoja(altoMedido: 100), 300, accuracy: 0.001)
        XCTAssertEqual(PuertaAdmisionReglas.altoDeHoja(altoMedido: 612), PuertaAdmisionReglas.topeDeHoja, accuracy: 0.001)
    }
}
