import SwiftUI
import XCTest
@testable import BlackTicket

// Ronda 7 de la PUERTA (capataz R6): el veredicto sin señal lee «SIN SEÑAL» primero (PU3-06), «este iPad» en vez de «el
// teléfono» (PU4-09), la aclaración del «Adentro ahora» (PU5-02), la línea de estado de la hoja de admisión que no mueve la
// casilla (PU5-03), el verde de Entrada que ya no es el de PASE (PU5-04) y los identificadores estables (PU5-05, PU4-12).
// Lógica pura: no dibuja nada.

private enum PuertaR7Ayuda {
    static func boleto() -> PuertaBoleto {
        PuertaBoleto(codigo: "BT-7K2M9", seccion: "A", fila: "3", asiento: "12", titular: nil, nota: nil)
    }
}

// MARK: PU3-06 · «SIN SEÑAL» se lee primero

final class PuertaR7CabeceraDelPaseTests: XCTestCase {

    func testConSenalLaPalabraEsPaseYNoHaySegundaLinea() {
        let p: PresentacionPase = ReglasPuerta.presentacionDePase(accion: .entrada, sinRed: false, firmaVerificada: false)
        XCTAssertEqual(p.cabecera, CabeceraDePase(palabra: "PASE", segunda: nil))
    }

    /// R8 (PU6-03): el titular grande ya no es «SIN SEÑAL» (era el mismo de «REPITE EL ESCANEO»): dice la acción y que no se
    /// confirmó; «SIN SEÑAL» queda como dato chico debajo.
    func testSinPoderComprobarElCodigoElTitularEsPasaSinConfirmar() {
        let p: PresentacionPase = ReglasPuerta.presentacionDePase(accion: .entrada, sinRed: true, firmaVerificada: false)
        XCTAssertEqual(p.tono, .ambar)
        XCTAssertEqual(p.cabecera.palabra, "PASA SIN CONFIRMAR")
        XCTAssertEqual(p.cabecera.segunda, "SIN SEÑAL")
    }

    func testLaSalidaSinComprobarDiceSaleSinConfirmar() {
        let p: PresentacionPase = ReglasPuerta.presentacionDePase(accion: .salida, sinRed: true, firmaVerificada: false)
        XCTAssertEqual(p.cabecera.palabra, "SALE SIN CONFIRMAR")
        XCTAssertEqual(p.cabecera.segunda, "SIN SEÑAL")
    }

    /// Con el código comprobado el pase SÍ es un pase: sigue «PASE» y «SIN SEÑAL» queda como dato debajo.
    func testConElCodigoComprobadoLaPalabraSigueSiendoPase() {
        let p: PresentacionPase = ReglasPuerta.presentacionDePase(accion: .entrada, sinRed: true, firmaVerificada: true)
        XCTAssertEqual(p.tono, .verde)
        XCTAssertEqual(p.cabecera, CabeceraDePase(palabra: "PASE", segunda: "SIN SEÑAL"))
    }

    /// El historial y la voz siguen diciendo «PASE · SIN SEÑAL»: la cabecera solo cambia lo que se pinta grande.
    func testElTextoCompletoNoCambia() {
        let p: PresentacionPase = ReglasPuerta.presentacionDePase(accion: .entrada, sinRed: true, firmaVerificada: false)
        XCTAssertEqual(p.completa, "PASE · SIN SEÑAL")
        XCTAssertEqual(p.palabra, "PASE")
        XCTAssertEqual(p.subpalabra, "SIN SEÑAL")
    }

    func testLaPalabraQueDecideElTamanoSigueLaCabeceraNueva() {
        let sinComprobar = VeredictoPuerta(
            id: 1, resultado: .pase(.entrada, PuertaR7Ayuda.boleto()), validadoEnTelefono: true, firmaVerificada: false
        )
        XCTAssertEqual(PalabraDeVeredicto.masLarga(veredicto: sinComprobar), "CONFIRMAR")
        XCTAssertEqual(PalabraDeVeredicto.titular(veredicto: sinComprobar), "PASA SIN CONFIRMAR")
        let conSenal = VeredictoPuerta(id: 2, resultado: .pase(.entrada, PuertaR7Ayuda.boleto()))
        XCTAssertEqual(PalabraDeVeredicto.masLarga(veredicto: conSenal), "PASE")
        XCTAssertEqual(PalabraDeVeredicto.titular(veredicto: conSenal), "PASE")
    }

    func testUnRechazoConservaSuTitularYElAvisoSinSenalDiceRepiteElEscaneo() {
        let rechazo = VeredictoPuerta(id: 3, resultado: .rechazo(RechazoPuerta(titulo: "YA ENTRÓ", detalle: "x")))
        XCTAssertEqual(PalabraDeVeredicto.titular(veredicto: rechazo), "YA ENTRÓ")
        XCTAssertEqual(PalabraDeVeredicto.masLarga(veredicto: rechazo), "ENTRÓ")
        // R8 (PU6-03): el aviso de sin señal ya no pinta «SIN SEÑAL» gigante: la orden es el titular.
        let aviso = VeredictoPuerta(id: 4, resultado: .aviso(AvisoPuerta(titulo: "SIN SEÑAL", detalle: "x", tipo: .sinSenal)))
        XCTAssertEqual(PalabraDeVeredicto.titular(veredicto: aviso), "REPITE EL ESCANEO")
        XCTAssertEqual(PalabraDeVeredicto.masLarga(veredicto: aviso), "ESCANEO")
        // Los otros avisos conservan su titular.
        let vencida = VeredictoPuerta(id: 5, resultado: .aviso(AvisoPuerta(titulo: "SESIÓN VENCIDA", detalle: "x", tipo: .sesionVencida)))
        XCTAssertEqual(PalabraDeVeredicto.titular(veredicto: vencida), "SESIÓN VENCIDA")
    }
}

// MARK: PU4-09 · «este iPad»

final class PuertaR7TextosDelAparatoTests: XCTestCase {

    func testEnUnIPadLaListaEsDeEsteIPad() {
        let texto: String = "Pasa según la lista del teléfono de las 4:45 p. m. No se pudo comprobar el código."
        let ipad: String = PuertaFormatos.delAparato(texto, aparato: "iPad")
        XCTAssertTrue(ipad.contains("la lista de este iPad de las 4:45 p. m."), ipad)
        XCTAssertFalse(ipad.contains("teléfono"), ipad)
    }

    func testEnUnTelefonoElTextoNoCambia() {
        let texto: String = "Pasa según la lista del teléfono de las 4:45 p. m."
        XCTAssertEqual(PuertaFormatos.delAparato(texto, aparato: "teléfono"), texto)
        XCTAssertEqual(PuertaFormatos.delAparato(texto, aparato: ""), texto)
    }

    func testLaBandaYElChipTambienDicenEsteIPad() {
        XCTAssertEqual(
            PuertaFormatos.delAparato("Sin señal · validando en el teléfono", aparato: "iPad"),
            "Sin señal · validando en este iPad"
        )
        XCTAssertEqual(
            PuertaFormatos.delAparato("Incluye 2 escaneos de este teléfono por enviar.", aparato: "iPad"),
            "Incluye 2 escaneos de este iPad por enviar."
        )
        XCTAssertEqual(
            PuertaFormatos.delAparato("Este boleto ya entró, en este teléfono.", aparato: "iPad"),
            "Este boleto ya entró, en este iPad."
        )
    }
}

// MARK: PU5-02 · de dónde sale el número

final class PuertaR7NotaDeAlcanceTests: XCTestCase {

    func testSiCoincidenConElServidorNoHayNadaQueAclarar() {
        XCTAssertNil(PuertaFormatos.notaDeAlcance(mostrado: 3, servidor: 3, porEnviar: 0))
    }

    func testConEscaneosPorEnviarDiceLoDeSiempre() {
        XCTAssertEqual(
            PuertaFormatos.notaDeAlcance(mostrado: 5, servidor: 3, porEnviar: 2),
            "Incluye 2 escaneos de este teléfono por enviar."
        )
    }

    func testSiElAparatoSumaAlgoQueElServidorAunNoCuentaLoDiceConLasDosCifras() {
        XCTAssertEqual(
            PuertaFormatos.notaDeAlcance(mostrado: 5, servidor: 3, porEnviar: 0),
            "El servidor cuenta 3. Este teléfono suma 2 que aún se confirman."
        )
    }

    func testSiElAparatoRestaPorSalidasLoDice() {
        XCTAssertEqual(
            PuertaFormatos.notaDeAlcance(mostrado: 2, servidor: 4, porEnviar: 0, aparato: "iPad"),
            "El servidor cuenta 4. Este iPad resta 2 que aún se confirman."
        )
    }
}

// MARK: PU5-03 · la línea de estado del pie no mueve la casilla

final class PuertaR7LineaDeEstadoTests: XCTestCase {

    func testElTextoReservadoEsElMasLargoQuePuedeSalir() {
        let conNombre: String = PuertaAdmisionReglas.textoMasLargo(nombreEnPie: true)
        for texto in [
            PuertaAdmisionReglas.nombreEIdentificacion, PuertaAdmisionReglas.escribeNombre,
            PuertaAdmisionReglas.marcaIdentificacion, PuertaAdmisionReglas.listoParaPasar,
        ] {
            XCTAssertGreaterThanOrEqual(conNombre.count, texto.count, texto)
        }
        let sinNombre: String = PuertaAdmisionReglas.textoMasLargo(nombreEnPie: false)
        XCTAssertGreaterThanOrEqual(sinNombre.count, PuertaAdmisionReglas.marcaIdentificacion.count)
        XCTAssertGreaterThanOrEqual(sinNombre.count, PuertaAdmisionReglas.listoParaPasar.count)
    }

    /// Mientras falte algo hay motivo; cuando no falta nada el pie dice «Listo» en vez de quedarse sin la línea.
    func testCuandoNoFaltaNadaNoHayMotivoYElPieDiceListo() {
        let motivo: String? = PuertaAdmisionReglas.motivoApagado(
            puedePasar: true, puedeConfirmar: true, identificacionVista: true, nombre: "Ana", enviando: false
        )
        XCTAssertNil(motivo)
        XCTAssertFalse(PuertaAdmisionReglas.listoParaPasar.isEmpty)
    }
}

// MARK: PU5-01 · el pie de «Ya entró» baja de alto

final class PuertaR7PieDeLaHojaTests: XCTestCase {

    func testConElTelefonoAcostadoVanLadoALadoSiempreQueSePuedaConfirmar() {
        XCTAssertTrue(PuertaAdmisionReglas.botonesLadoALado(telefonoAcostado: true, puedeConfirmar: true, puedePasar: true, letraGrande: false))
        XCTAssertTrue(PuertaAdmisionReglas.botonesLadoALado(telefonoAcostado: true, puedeConfirmar: true, puedePasar: false, letraGrande: true))
    }

    /// «Ya entró» con el teléfono derecho: «Cambiar a Salida» y «Cancelar» juntos, el pie queda más bajo.
    func testUnBoletoQueNoPuedePasarVaLadoALadoConLetraNormal() {
        XCTAssertTrue(PuertaAdmisionReglas.botonesLadoALado(telefonoAcostado: false, puedeConfirmar: true, puedePasar: false, letraGrande: false))
    }

    func testUnBoletoQuePuedePasarSigueConLosBotonesUnoSobreOtro() {
        XCTAssertFalse(PuertaAdmisionReglas.botonesLadoALado(telefonoAcostado: false, puedeConfirmar: true, puedePasar: true, letraGrande: false))
    }

    func testConLetraGrandeSiempreUnoSobreOtroConElTelefonoDerecho() {
        XCTAssertFalse(PuertaAdmisionReglas.botonesLadoALado(telefonoAcostado: false, puedeConfirmar: true, puedePasar: false, letraGrande: true))
    }

    func testSinNombreRegistradoSoloHayCancelar() {
        XCTAssertFalse(PuertaAdmisionReglas.botonesLadoALado(telefonoAcostado: true, puedeConfirmar: false, puedePasar: false, letraGrande: false))
        XCTAssertFalse(PuertaAdmisionReglas.botonesLadoALado(telefonoAcostado: false, puedeConfirmar: false, puedePasar: false, letraGrande: false))
    }
}

// MARK: PU5-04 · Entrada no es el verde de PASE

final class PuertaR7ColoresTests: XCTestCase {

    func testEntradaYSalidaNoSeConfundenConNingunVeredicto() {
        let veredictos: [Color] = [ColoresPuerta.fondoPase, ColoresPuerta.fondoRechazo, ColoresPuerta.fondoAviso]
        for modo in ModoPuerta.allCases {
            for veredicto in veredictos {
                XCTAssertNotEqual(ColoresPuerta.fondo(de: modo), veredicto, "modo \(modo)")
            }
        }
        XCTAssertNotEqual(ColoresPuerta.fondo(de: .entrada), ColoresPuerta.fondo(de: .salida))
    }

    /// 21-12-2026: Entrada es el verde de PASE del sistema (un solo verde), con letra negra; Salida sigue azul con letra blanca.
    func testLaLetraSobreCadaModoLlegaA7a1() {
        XCTAssertGreaterThanOrEqual(contrasteWcag(0x000000, 0x22C55E), 7.0)
        XCTAssertGreaterThanOrEqual(contrasteWcag(0xFFFFFF, 0x1D4F8C), 7.0)
    }

    func testEntradaUsaElVerdeDelPaseConLetraNegra() {
        XCTAssertEqual(ColoresPuerta.fondo(de: .entrada), BtVeredicto.pase.fondo)
        XCTAssertEqual(ColoresPuerta.letra(de: .entrada), BtVeredicto.pase.letra)
        XCTAssertEqual(ColoresPuerta.letra(de: .salida), Color.white)
    }

    /// «Toca para cerrar» va en blanco pleno: sobre los tres fondos del veredicto llega a 7:1 (PU3-05).
    func testLaPistaDeCerrarLlegaA7a1SobreLosTresFondos() {
        for fondo in [0x0B5A29, 0x9B1111, 0x8A3D06] as [UInt32] {
            XCTAssertGreaterThanOrEqual(contrasteWcag(0xFFFFFF, fondo), 7.0, String(fondo, radix: 16))
        }
    }
}

// MARK: PU5-05 y PU4-12 · identificadores

final class PuertaR7IdentificadoresTests: XCTestCase {

    func testElSelectorDeModoTieneUnIdPorModoYDistintos() {
        XCTAssertEqual(PuertaIdentificadores.selectorDeModo(.entrada), "puerta.modo.entrada")
        XCTAssertEqual(PuertaIdentificadores.selectorDeModo(.salida), "puerta.modo.salida")
        XCTAssertNotEqual(PuertaIdentificadores.selectorDeModo(.entrada), PuertaIdentificadores.selectorDeModo(.salida))
    }

    func testLosIdsDelCampoDeDemostracionSonEstables() {
        XCTAssertEqual(PuertaIdentificadores.demoCampo, "puerta.demo.campo")
        XCTAssertEqual(PuertaIdentificadores.demoProbar, "puerta.demo.probar")
        XCTAssertEqual(PuertaIdentificadores.demoOcultar, "puerta.demo.ocultar")
    }
}
