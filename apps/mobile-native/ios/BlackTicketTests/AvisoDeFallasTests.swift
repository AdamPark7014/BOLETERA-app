import XCTest
@testable import BlackTicket

final class AvisoDeFallasTests: XCTestCase {
    func testElAvisoSoloLlevaLosCamposDelContrato() {
        let o = AvisoDeFallas.cuerpo(
            .gpu, nombre: AvisoDeFallas.nombre(de: "sin-primer-cuadro"), archivo: "Visor3DView.swift", ruta: "/comprador/inicio", version: "1.1.0+16"
        )
        XCTAssertEqual(o, [
            "origen": "app-ios", "tipo": "gpu", "nombre": "sin_primer_cuadro", "archivo": "Visor3DView.swift",
            "ruta": "/comprador/inicio", "version": "1.1.0+16",
        ])
    }

    func testElLugarDelCierreEsElPrimerTramoDeLaApp() {
        let arbol = """
        {"callStacks":[
          {"threadAttributed":false,"callStackRootFrames":[{"binaryName":"BlackTicket","offsetIntoBinaryTextSegment":1}]},
          {"threadAttributed":true,"callStackRootFrames":[{"binaryName":"libswiftCore.dylib","offsetIntoBinaryTextSegment":9,
            "subFrames":[{"binaryName":"BlackTicket","offsetIntoBinaryTextSegment":1715004,"subFrames":[{"binaryName":"BlackTicket","offsetIntoBinaryTextSegment":7}]}]}]}
        ]}
        """
        XCTAssertEqual(AvisoDeFallas.lugar(enArbol: Data(arbol.utf8), binario: "BlackTicket"), "BlackTicket+1a2b3c")
        XCTAssertEqual(AvisoDeFallas.lugar(enArbol: Data("x".utf8), binario: "BlackTicket"), "BlackTicket")
    }

    func testLasSenalesConocidasLlevanSuNombre() {
        XCTAssertEqual(AvisoDeFallas.nombreDeSenal(5), "SIGTRAP")
        XCTAssertEqual(AvisoDeFallas.nombreDeSenal(99), "Senal_99")
        XCTAssertEqual(AvisoDeFallas.nombreDeSenal(nil), "Cierre")
    }
}
