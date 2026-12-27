import SwiftUI
import XCTest
@testable import BlackTicket

// Ronda 8 de lo COMÚN (capataz R7): marcador de los campos, rojo de «Cerrar sesión» en los quioscos, diálogo con el teléfono
// acostado, perfil sin filas muertas y letra de los quioscos. Lógica pura: no dibuja nada.

final class ComunR8QuioscoTests: XCTestCase {

    private let pieles: [(nombre: String, piel: Piel)] = [
        (nombre: "comprador", piel: Pieles.comprador),
        (nombre: "admin", piel: Pieles.admin),
        (nombre: "adminOscuro", piel: Pieles.adminOscuro),
        (nombre: "promotor", piel: Pieles.promotor),
        (nombre: "taquilla", piel: Pieles.taquilla),
        (nombre: "puerta", piel: Pieles.puerta),
    ]

    func testSoloLaTaquillaYLaPuertaSonQuioscos() {
        XCTAssertTrue(Pieles.taquilla.esQuiosco)
        XCTAssertTrue(Pieles.puerta.esQuiosco)
        XCTAssertFalse(Pieles.comprador.esQuiosco)
        XCTAssertFalse(Pieles.admin.esQuiosco)
        XCTAssertFalse(Pieles.adminOscuro.esQuiosco)
        XCTAssertFalse(Pieles.promotor.esQuiosco)
    }

    /// TQ6-05 y PU6-05: el marcador valía 2.45:1 en la taquilla. Ahora 7:1 en los quioscos y 4.5:1 en las demás.
    func testElMarcadorDelCampoLlegaA7EnLosQuioscosYA45EnLasDemas() {
        for caso in pieles {
            let minimo: Double = caso.piel.esQuiosco ? 7.0 : 4.5
            let contraste: Double = MarcadorDeCampo.contraste(caso.piel)
            XCTAssertGreaterThanOrEqual(contraste, minimo, "piel \(caso.nombre): marcador \(contraste):1")
        }
    }

    func testElMarcadorSeMideContraLaSuperficieRealDelCampo() {
        for caso in pieles {
            let hex: UInt32 = MarcadorDeCampo.colorHex(caso.piel)
            XCTAssertEqual(MarcadorDeCampo.contraste(caso.piel), contrasteWcag(hex, caso.piel.hex.superficie), accuracy: 0.0001)
        }
    }

    func testElMinimoDeContrasteDependeDelQuiosco() {
        XCTAssertEqual(PielContraste.minimo(quiosco: true), 7.0)
        XCTAssertEqual(PielContraste.minimo(quiosco: false), PielContraste.minimo)
    }

    /// TR6-01: letra blanca sobre el rojo de la hoja, 7:1 en los quioscos (con el rojo único daba 4.98:1).
    func testElRelleno7aUnoDelCierreDeSesionEnLosQuioscos() {
        let relleno: UInt32 = ControlesComunes.rellenoCierre(quiosco: true)
        XCTAssertGreaterThanOrEqual(contrasteWcag(0xFFFFFF, relleno), 7.0, "relleno quiosco \(contrasteWcag(0xFFFFFF, relleno)):1")
        XCTAssertLessThan(contrasteWcag(0xFFFFFF, ControlesComunes.rojoCierre), 7.0, "el rojo único no llegaba a 7:1")
        XCTAssertEqual(Pieles.taquilla.rellenoCierre, Color(hex: relleno))
        XCTAssertEqual(Pieles.puerta.rellenoCierre, Color(hex: relleno))
    }

    func testFueraDeLosQuioscosElRellenoSigueSiendoElRojoUnico() {
        XCTAssertEqual(ControlesComunes.rellenoCierre(quiosco: false), ControlesComunes.rojoCierre)
        XCTAssertEqual(Pieles.admin.rellenoCierre, Pieles.admin.rojoCierre)
        XCTAssertEqual(Pieles.promotor.rellenoCierre, Pieles.promotor.rojoCierre)
        XCTAssertEqual(Pieles.comprador.rellenoCierre, Pieles.comprador.rojoCierre)
    }

    /// El contorno de 2 pt (el rojo único) sigue dando la forma del botón contra el fondo y la superficie de los quioscos.
    func testElContornoDelBotonDeLosQuioscosSigueA3a1() {
        for piel in [Pieles.taquilla, Pieles.puerta] {
            XCTAssertGreaterThanOrEqual(contrasteWcag(ControlesComunes.rojoCierre, piel.hex.fondo), 3.0)
            XCTAssertGreaterThanOrEqual(contrasteWcag(ControlesComunes.rojoCierre, piel.hex.superficie), 3.0)
        }
    }

    func testNingunaLetraDeUnQuioscoBajaDe16() {
        XCTAssertEqual(TamanosQuiosco.minimo, 16)
        XCTAssertEqual(TamanosQuiosco.tamano(14, quiosco: true), 16)
        XCTAssertEqual(TamanosQuiosco.tamano(12, quiosco: true), 16)
        XCTAssertEqual(TamanosQuiosco.tamano(13, quiosco: true), 16)
        XCTAssertEqual(TamanosQuiosco.tamano(20, quiosco: true), 20, "lo que ya es grande no se toca")
    }

    func testFueraDeLosQuioscosLaLetraNoCambia() {
        XCTAssertEqual(TamanosQuiosco.tamano(14, quiosco: false), 14)
        XCTAssertEqual(TamanosQuiosco.tamano(12, quiosco: false), 12)
        XCTAssertEqual(TamanosQuiosco.tamano(13, quiosco: false), 13)
    }
}

final class ComunR8DialogoYPerfilTests: XCTestCase {

    /// ADM-R6-07 y PR6-04: con el teléfono acostado «¿Cerrar sesión?» es un diálogo, no una hoja a pantalla completa.
    func testConElTelefonoAcostadoSalePorDialogo() {
        XCTAssertTrue(DialogoCierre.usaDialogo(alturaCompacta: true))
        XCTAssertFalse(DialogoCierre.usaDialogo(alturaCompacta: false), "de pie y en iPad sigue la hoja")
    }

    func testElDialogoTieneAnchoAcotadoYDejaAireArribaYAbajo() {
        XCTAssertEqual(DialogoCierre.anchoMaximo, 520)
        let alto: CGFloat = DialogoCierre.altoMaximo(disponible: 393)
        XCTAssertLessThan(alto, 393)
        XCTAssertGreaterThan(alto, 300, "un iPhone acostado deja ~350 pt: el aviso de la puerta cabe o se desplaza dentro")
        XCTAssertEqual(DialogoCierre.altoMaximo(disponible: 100), 160, "nunca menos de 160 pt")
    }

    func testLosBotonesVanLadoALadoSoloConAnchoYLetraNormal() {
        XCTAssertTrue(DialogoCierre.botonesEnFila(ancho: 520, letraGrande: false))
        XCTAssertFalse(DialogoCierre.botonesEnFila(ancho: 360, letraGrande: false))
        XCTAssertFalse(DialogoCierre.botonesEnFila(ancho: 520, letraGrande: true))
    }

    /// COMP-R6-02: «Apariencia · Siempre oscura» no tenía flecha ni hacía nada. La ven donde se puede cambiar: el admin y, desde el
    /// sistema v2 (Fase 1, Noche y Marfil), el comprador.
    func testLaFilaDeAparienciaSoloExisteDondeSePuedeCambiar() {
        XCTAssertTrue(PerfilFilasR8.muestraApariencia(perfil: .admin))
        XCTAssertTrue(PerfilFilasR8.muestraApariencia(perfil: .comprador))
        XCTAssertFalse(PerfilFilasR8.muestraApariencia(perfil: .promotor))
        XCTAssertFalse(PerfilFilasR8.muestraApariencia(perfil: .taquilla))
        XCTAssertFalse(PerfilFilasR8.muestraApariencia(perfil: .puerta))
    }

    func testMiCuentaSinCelularNiAparienciaNoSeDibuja() {
        XCTAssertFalse(PerfilFilasR8.hayMiCuenta(perfil: .puerta, tieneCelular: false))
        XCTAssertTrue(PerfilFilasR8.hayMiCuenta(perfil: .puerta, tieneCelular: true))
        XCTAssertTrue(PerfilFilasR8.hayMiCuenta(perfil: .admin, tieneCelular: false))
    }

    /// COMP-R6-02: cada grupo lleva su color de módulo y la letra blanca del glifo llega a 3:1.
    func testLosIconosDeMiCuentaAyudaYLegalTienenSuColorYSeLeen() {
        XCTAssertEqual(ColoresDelPerfil.miCuenta, Color(hex: 0x3B82F6))
        XCTAssertEqual(ColoresDelPerfil.ayuda, Color(hex: 0x22A06B))
        XCTAssertEqual(ColoresDelPerfil.legal, Color(hex: 0x8B5CF6))
        for hex in [UInt32(0x3B82F6), 0x22A06B, 0x8B5CF6, 0xEF5B5B] {
            XCTAssertGreaterThanOrEqual(contrasteWcag(0xFFFFFF, hex), 3.0, String(hex, radix: 16))
        }
    }

    /// ADM-R6-06: UN avatar del admin (cobre) con la piel clara y con la oscura.
    func testElAdminTieneUnSoloAvatarEnLasDosPieles() {
        XCTAssertEqual(Perfil.admin.colorAvatarHex, 0xA68A6B)
        XCTAssertEqual(Perfil.admin.colorAvatar, Color(hex: 0xA68A6B))
        XCTAssertEqual(Perfil.admin.color(oscuro: true), Perfil.admin.colorAvatar)
    }

    func testLasInicialesDelAvatarSeLeenEnCadaPerfil() {
        let perfiles: [Perfil] = [.comprador, .admin, .promotor, .taquilla, .puerta]
        for perfil in perfiles {
            let fondo: UInt32 = perfil.colorAvatarHex
            let mejor: Double = max(contrasteWcag(0xFFFFFF, fondo), contrasteWcag(TintaAvatar.oscura, fondo))
            XCTAssertGreaterThanOrEqual(mejor, 3.0, "perfil \(perfil)")
        }
    }

    /// PR6-03: la baja del equipo se escribe completa, con letra grande, y con el color del grupo de la cuenta.
    func testLaBajaDelEquipoEscribeSuTextoCompleto() {
        let fila: DatosFila = BajaDeCuenta.fila(perfil: .puerta, alEliminar: {})
        XCTAssertTrue(fila.subtituloCompleto)
        XCTAssertNotNil(fila.colorIcono)
        XCTAssertEqual(fila.subtitulo, BajaDeCuenta.textoEquipo)
    }

    func testLasFilasNormalesSiguenCortandoEnTresRenglones() {
        XCTAssertFalse(DatosFila(titulo: "x", subtitulo: "y").subtituloCompleto)
    }
}

/// ADM-R7-07: con letra de accesibilidad la hoja de cierre va a pantalla alta y sus botones quedan fijos.
final class ComunR8HojaAccesibilidadTests: XCTestCase {

    func testConLetraDeAccesibilidadLaHojaVaSoloAPantallaAlta() {
        XCTAssertTrue(DetentesHojaR8.soloGrande(letraAccesibilidad: true))
        XCTAssertFalse(DetentesHojaR8.soloGrande(letraAccesibilidad: false))
    }

    func testConLetraDeAccesibilidadLosBotonesDelCierreVanFijos() {
        XCTAssertTrue(DetentesHojaR8.botonesFijos(letraAccesibilidad: true))
        XCTAssertFalse(DetentesHojaR8.botonesFijos(letraAccesibilidad: false))
    }

    func testCadaEscalaDeAccesibilidadActivaLaHojaAlta() {
        let accesibilidad: [DynamicTypeSize] = [
            .accessibility1, .accessibility2, .accessibility3, .accessibility4, .accessibility5,
        ]
        for tamano in accesibilidad {
            XCTAssertTrue(DetentesHojaR8.soloGrande(letraAccesibilidad: tamano.isAccessibilitySize), "\(tamano)")
        }
        XCTAssertFalse(DetentesHojaR8.soloGrande(letraAccesibilidad: DynamicTypeSize.xxxLarge.isAccessibilitySize))
        XCTAssertFalse(DetentesHojaR8.soloGrande(letraAccesibilidad: DynamicTypeSize.large.isAccessibilitySize))
    }

    func testSinLetraDeAccesibilidadLaHojaSigueAjustadaEntre200Y640() {
        XCTAssertEqual(DetentesHojaR8.altoDeAjuste(contenido: 50), 200)
        XCTAssertEqual(DetentesHojaR8.altoDeAjuste(contenido: 380), 380)
        XCTAssertEqual(DetentesHojaR8.altoDeAjuste(contenido: 2000), 640)
    }

    // ADM-R8-01 / COMP-R7-04 / PU7-04 / TQ7-03: el aviso de «¿Cerrar sesión?» a AX5 no puede quedar cortado a media frase.

    func testElAvisoCreceConElSistemaHastaAX2YNoMas() {
        let tope: DynamicTypeSize = DetentesHojaR8.topeLetraDelAviso
        XCTAssertEqual(tope, .accessibility2)
        XCTAssertTrue(DynamicTypeSize.large <= tope)
        XCTAssertTrue(DynamicTypeSize.xxxLarge <= tope)
        XCTAssertTrue(DynamicTypeSize.accessibility1 <= tope)
        XCTAssertFalse(DynamicTypeSize.accessibility3 <= tope, "AX3 a AX5 ya no hacen crecer el aviso")
        XCTAssertFalse(DynamicTypeSize.accessibility5 <= tope)
    }

    func testElDesvanecidoApareceSoloSiQuedaTextoDebajo() {
        // Contenido más alto que lo visible y sin desplazar: hay más abajo.
        XCTAssertTrue(DetentesHojaR8.hayMasAbajo(altoContenido: 1200, altoVisible: 600, desplazamiento: 0))
        XCTAssertTrue(DetentesHojaR8.hayMasAbajo(altoContenido: 1200, altoVisible: 600, desplazamiento: 400))
        // Ya al final (se desplazó todo lo que sobraba): el desvanecido no tapa el último renglón.
        XCTAssertFalse(DetentesHojaR8.hayMasAbajo(altoContenido: 1200, altoVisible: 600, desplazamiento: 600))
        XCTAssertFalse(DetentesHojaR8.hayMasAbajo(altoContenido: 1200, altoVisible: 600, desplazamiento: 599.5))
    }

    func testSiTodoElTextoCabeNoHayDesvanecido() {
        XCTAssertFalse(DetentesHojaR8.hayMasAbajo(altoContenido: 500, altoVisible: 640, desplazamiento: 0))
        XCTAssertFalse(DetentesHojaR8.hayMasAbajo(altoContenido: 640, altoVisible: 640, desplazamiento: 0))
        XCTAssertFalse(DetentesHojaR8.hayMasAbajo(altoContenido: 640.6, altoVisible: 640, desplazamiento: 0), "un punto de margen")
    }

    func testSinMedidasTodaviaNoHayDesvanecidoNiElRebotePasaPorDesplazamiento() {
        XCTAssertFalse(DetentesHojaR8.hayMasAbajo(altoContenido: 0, altoVisible: 0, desplazamiento: 0))
        XCTAssertFalse(DetentesHojaR8.hayMasAbajo(altoContenido: 900, altoVisible: 0, desplazamiento: 0))
        // Al estirar la hoja hacia abajo el desplazamiento sale negativo: cuenta como 0, no como «más abajo».
        XCTAssertTrue(DetentesHojaR8.hayMasAbajo(altoContenido: 900, altoVisible: 600, desplazamiento: -30))
        XCTAssertFalse(DetentesHojaR8.hayMasAbajo(altoContenido: 600, altoVisible: 600, desplazamiento: -30))
    }

    func testElDesvanecidoMide24Puntos() {
        XCTAssertEqual(DetentesHojaR8.altoDelDesvanecido, 24)
    }
}

/// PU7-08, TQ7-04, COMP-R7-03: el correo del perfil con letra grande.
final class ComunR8CorreoPerfilTests: XCTestCase {

    func testElCorreoPuedeCortarseEnLaArrobaYEnLosPuntosDelDominioYNoCambiaDeOtraForma() {
        let original = "ana.scanner@ci.example.com"
        let mostrado = CorreoPerfilR8.paraMostrar(original)
        let corte = CorreoPerfilR8.cortePosible
        XCTAssertEqual(mostrado, "ana.scanner@" + corte + "ci" + corte + ".example" + corte + ".com")
        XCTAssertEqual(mostrado.replacingOccurrences(of: CorreoPerfilR8.cortePosible, with: ""), original)
    }

    func testUnTextoSinArrobaQuedaIgual() {
        XCTAssertEqual(CorreoPerfilR8.paraMostrar("sin-correo"), "sin-correo")
        XCTAssertEqual(CorreoPerfilR8.paraMostrar(""), "")
    }

    func testElCorreoOcupaUnRenglonConLetraNormalYHastaCuatroConLetraGrande() {
        XCTAssertEqual(CorreoPerfilR8.renglones(letraGrande: false), 1)
        XCTAssertEqual(CorreoPerfilR8.renglones(letraGrande: true), 4)
    }

    func testLaPalabraMasLargaDecideSiUnTextoCabe() {
        XCTAssertEqual("Pide su identificación".palabraMasLarga, "identificación")
        XCTAssertEqual("Hoy".palabraMasLarga, "Hoy")
        XCTAssertEqual("".palabraMasLarga, "")
    }
}
