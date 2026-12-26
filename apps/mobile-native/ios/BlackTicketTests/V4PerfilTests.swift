import XCTest

@testable import BlackTicket

/// Perfil v4: lo que se decide sin pantalla.
final class V4PerfilTests: XCTestCase {

    func testLosAccesosVanEnSuOrdenConSuDatoYSinMisBoletos() {
        let filas: [V4PerfilFila] = ["Abonos de temporada", "Mis boletos", "Mis compras", "Transferencias", "Guardados", "Siguiendo", "Mis ventas en reventa"]
            .map { (t: String) -> V4PerfilFila in V4PerfilFila(titulo: t) }
        let accesos: [V4PerfilAcceso] = V4PerfilLogica.accesos(filas, guardados: 3, enReventa: 1)
        XCTAssertEqual(
            accesos.map { (a: V4PerfilAcceso) -> String in a.titulo },
            ["Mis compras", "Guardados", "Transferencias", "Reventa", "Abonos", "Siguiendo"])
        XCTAssertEqual(accesos.map { (a: V4PerfilAcceso) -> String? in a.dato }, [nil, "3", nil, "1 publicado", nil, nil])
        // VoiceOver lee el nombre completo de siempre.
        XCTAssertEqual(accesos[3].fila.titulo, "Mis ventas en reventa")
    }

    func testSinGuardadosNiAnunciosNoHayDato() {
        XCTAssertNil(V4PerfilLogica.anuncios(activos: 0))
        XCTAssertEqual(V4PerfilLogica.anuncios(activos: 4), "4 publicados")
        XCTAssertEqual(V4PerfilLogica.enReventa([]), 0)
        XCTAssertEqual(V4PerfilLogica.enReventa([CifraPerfil(valor: "2", etiqueta: "En reventa")]), 2)
    }

    func testLaFilaMarcadaYSinAccionNoLlevaFlecha() {
        let fila = V4PerfilFila(titulo: "Comprador", subtitulo: "Cartelera y tus boletos", chevron: false, marcada: true)
        XCTAssertNil(fila.accion)
        XCTAssertTrue(fila.marcada)
        XCTAssertEqual(fila.id, "Comprador")
    }
}
