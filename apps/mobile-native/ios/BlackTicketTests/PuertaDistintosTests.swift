import XCTest
@testable import BlackTicket

/// Un pase, un pase que no se pudo comprobar (sin señal) y un boleto de otra puerta se distinguen a un metro: por familia de
/// color, palabra e ícono. Lógica pura del veredicto, sin pantalla.
final class PuertaDistintosTests: XCTestCase {

    private func boleto() -> PuertaBoleto {
        PuertaBoleto(codigo: "BT-7K2M9", seccion: "Cielo 301", fila: "C", asiento: "14", titular: "Ana Pérez", tipo: "General", nota: nil)
    }

    private func veredicto(_ resultado: ResultadoPuerta, sinRed: Bool = false) -> VeredictoPuerta {
        VeredictoPuerta(id: 1, resultado: resultado, validadoEnTelefono: sinRed, firmaVerificada: false)
    }

    func testPaseSinComprobarYOtraPuertaNoSeParecenEntreSi() {
        let pase = ConstructorDeAspecto.de(veredicto(.pase(.entrada, boleto())))
        let sinSenal = ConstructorDeAspecto.de(veredicto(.pase(.entrada, boleto()), sinRed: true))
        let otraPuerta = ConstructorDeAspecto.de(veredicto(.rechazo(RechazoPuerta(
            titulo: "PUERTA INCORRECTA", detalle: "Pasa por Puerta Sur", consejo: "No se marcó como usado."))))

        let familias: [FamiliaVeredicto] = [pase.familia, sinSenal.familia, otraPuerta.familia]
        XCTAssertEqual(Set(familias.map { "\($0)" }).count, 3, "tres familias de color distintas")
        let palabras: Set<String> = [pase.palabra, sinSenal.palabra, otraPuerta.palabra]
        XCTAssertEqual(palabras.count, 3)
        let iconos: Set<String> = [pase.icono, sinSenal.icono, otraPuerta.icono]
        XCTAssertEqual(iconos.count, 3, "tres íconos distintos")
    }

    func testElPaseSinComprobarTieneBordeRayadoYElLimpioNo() {
        let limpio = ConstructorDeAspecto.de(veredicto(.pase(.entrada, boleto())))
        let sinSenal = ConstructorDeAspecto.de(veredicto(.pase(.entrada, boleto()), sinRed: true))
        XCTAssertFalse(limpio.bordeRayado)
        XCTAssertTrue(sinSenal.bordeRayado)
        XCTAssertTrue(limpio.cierraSolo)
        XCTAssertFalse(sinSenal.cierraSolo, "lo que no se pudo comprobar espera a quien está en la puerta")
    }

    func testLaPuertaCorrectaSeLeeEnElDetalleDelRechazo() {
        let aspecto = ConstructorDeAspecto.de(veredicto(.rechazo(RechazoPuerta(
            titulo: "PUERTA INCORRECTA", detalle: "Pasa por Puerta Sur"))))
        XCTAssertEqual(aspecto.detalle, "Pasa por Puerta Sur")
    }

    func testCadaRechazoConocidoTieneSuIcono() {
        XCTAssertEqual(ConstructorDeAspecto.iconoDeRechazo(titulo: "PUERTA INCORRECTA", yaEntro: false), "arrow.triangle.turn.up.right.diamond.fill")
        XCTAssertEqual(ConstructorDeAspecto.iconoDeRechazo(titulo: "OTRA FUNCIÓN", yaEntro: false), "calendar.badge.exclamationmark")
        XCTAssertEqual(ConstructorDeAspecto.iconoDeRechazo(titulo: "YA ENTRÓ", yaEntro: true), "person.fill.xmark")
        XCTAssertEqual(ConstructorDeAspecto.iconoDeRechazo(titulo: "NO ES UN BOLETO", yaEntro: false), "xmark.octagon.fill")
    }
}
