import SwiftUI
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

// MARK: PU4-04 · «Ya entró» ofrece cambiar de modo · PU4-02 · Salida no es el café del aviso

final class PuertaCambioDeModoTests: XCTestCase {

    private func boleto(_ estado: String) throws -> PuertaBoletoBuscado {
        let json = "{\"id\":\"t1\",\"code\":\"BT-1\",\"buyerName\":\"Ana López\",\"status\":\"\(estado)\"}"
        return try JSONDecoder().decode(PuertaBoletoBuscado.self, from: Data(json.utf8))
    }

    func testUnBoletoQueYaEntroConLaPuertaEnEntradaSugiereSalida() throws {
        XCTAssertEqual(PuertaCambioDeModo.modoSugerido(boleto: try boleto("USED"), modoActual: .entrada), .salida)
        XCTAssertEqual(PuertaCambioDeModo.textoDelBoton(.salida), "Cambiar a Salida")
    }

    func testUnBoletoSinUsarConLaPuertaEnSalidaSugiereEntrada() throws {
        XCTAssertEqual(PuertaCambioDeModo.modoSugerido(boleto: try boleto("SOLD"), modoActual: .salida), .entrada)
        XCTAssertEqual(PuertaCambioDeModo.textoDelBoton(.entrada), "Cambiar a Entrada")
    }

    func testSiYaPuedePasarNoSugiereNada() throws {
        XCTAssertNil(PuertaCambioDeModo.modoSugerido(boleto: try boleto("SOLD"), modoActual: .entrada))
        XCTAssertNil(PuertaCambioDeModo.modoSugerido(boleto: try boleto("USED"), modoActual: .salida))
    }

    func testUnBoletoRevendidoONoValidoNoPasaEnNingunModoYNoSugiereNada() throws {
        for estado in ["RESOLD", "CANCELLED"] {
            let b = try boleto(estado)
            XCTAssertNil(PuertaCambioDeModo.modoSugerido(boleto: b, modoActual: .entrada), estado)
            XCTAssertNil(PuertaCambioDeModo.modoSugerido(boleto: b, modoActual: .salida), estado)
        }
    }

    func testElCambioDeModoHaceQueElBoletoPase() throws {
        let b = try boleto("USED")
        let nuevo = try XCTUnwrap(PuertaCambioDeModo.modoSugerido(boleto: b, modoActual: .entrada))
        XCTAssertTrue(b.puedePasar(modo: nuevo))
    }
}

final class PuertaColoresDeModoTests: XCTestCase {

    /// PU4-02: el modo Salida era el mismo café del veredicto de aviso y de «Sin señal».
    func testSalidaNoUsaElFondoDeAvisoNiElDeRechazo() {
        XCTAssertNotEqual(ColoresPuerta.fondo(de: .salida), ColoresPuerta.fondoAviso)
        XCTAssertNotEqual(ColoresPuerta.fondo(de: .salida), ColoresPuerta.fondoRechazo)
        XCTAssertNotEqual(ColoresPuerta.fondo(de: .salida), ColoresPuerta.fondo(de: .entrada))
        // Ronda 7 (PU5-04): Entrada ya NO es el verde del veredicto PASE (la banda y el veredicto se confundían).
        XCTAssertEqual(ColoresPuerta.fondo(de: .entrada), ColoresPuerta.fondoEntrada)
        XCTAssertNotEqual(ColoresPuerta.fondo(de: .entrada), ColoresPuerta.fondoPase)
        XCTAssertNotEqual(ColoresPuerta.fondo(de: .entrada), ColoresPuerta.fondoRechazo)
        XCTAssertNotEqual(ColoresPuerta.fondo(de: .entrada), ColoresPuerta.fondoAviso)
    }
}

// MARK: PU4-03 · la lista de escaneos dice por qué no suma lo mismo que las cifras

final class PuertaHistorialTextosTests: XCTestCase {

    func testSinNingunEscaneoSeDiceComoSiempre() {
        XCTAssertEqual(PuertaHistorialTextos.vacio(escaneosDelEquipo: 0), PuertaHistorialTextos.sinEscaneos)
    }

    func testConCifrasGuardadasYListaVaciaSeExplicaElOrigen() {
        let texto = PuertaHistorialTextos.vacio(escaneosDelEquipo: 6)
        XCTAssertEqual(texto, PuertaHistorialTextos.empiezaAlAbrir)
        XCTAssertFalse(texto.contains("Todavía no has escaneado nada"), "no se contradice con «6 escaneos»")
    }

    func testListaCortaConCifrasMayoresExplica() {
        XCTAssertEqual(
            PuertaHistorialTextos.notaDeCifras(escaneosDelEquipo: 6, filasEnLista: 4), PuertaHistorialTextos.empiezaAlAbrir
        )
    }

    func testListaLlenaDiceQueMuestraLosUltimos() throws {
        let nota = try XCTUnwrap(PuertaHistorialTextos.notaDeCifras(escaneosDelEquipo: 35, filasEnLista: 20))
        XCTAssertTrue(nota.contains("últimos 20"))
    }

    func testSiLaListaYaEsTodoNoHayNota() {
        XCTAssertNil(PuertaHistorialTextos.notaDeCifras(escaneosDelEquipo: 4, filasEnLista: 4))
        XCTAssertNil(PuertaHistorialTextos.notaDeCifras(escaneosDelEquipo: 0, filasEnLista: 0))
    }
}
