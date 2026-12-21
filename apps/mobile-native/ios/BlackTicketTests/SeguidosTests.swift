import XCTest
@testable import BlackTicket

/// Seguir artistas y recintos (`me/follows`) y los avisos de venta de «Siguiendo»: las rutas, lo que se lee de cada respuesta y los textos.
final class SeguidosTests: XCTestCase {

    private func datos(_ json: String) -> Data { Data(json.utf8) }

    func testLaRutaLlevaElTipoYElIdCodificado() {
        XCTAssertEqual(ReglasDeSeguir.ruta(.artista, id: "a1"), "me/follows/ARTIST/a1")
        XCTAssertEqual(ReglasDeSeguir.ruta(.recinto, id: "v 2"), "me/follows/VENUE/v%202")
        XCTAssertEqual(ReglasDeSeguir.ruta(.artista, id: "a/b"), "me/follows/ARTIST/a%2Fb", "Una diagonal no parte la ruta")
        XCTAssertEqual(ReglasDeSeguir.ruta(.artista, id: "  a1  "), "me/follows/ARTIST/a1", "Los espacios de los lados se quitan")
    }

    func testElEstadoSeLeeDeLaRespuesta() {
        XCTAssertEqual(
            ReglasDeSeguir.estado(datos(#"{"following":true,"followers":2310}"#)),
            EstadoSeguir(siguiendo: true, seguidores: 2310)
        )
        XCTAssertEqual(ReglasDeSeguir.estado(datos(#"{"following":false}"#)), EstadoSeguir(siguiendo: false, seguidores: nil))
        XCTAssertEqual(
            ReglasDeSeguir.estado(datos(#"{"following":true,"followers":null}"#)),
            EstadoSeguir(siguiendo: true, seguidores: nil)
        )
    }

    func testUnaRespuestaRotaQuedaSinSeguir() {
        XCTAssertEqual(ReglasDeSeguir.estado(datos("no es json")), EstadoSeguir(siguiendo: false, seguidores: nil))
        XCTAssertEqual(ReglasDeSeguir.estado(datos("[]")), EstadoSeguir(siguiendo: false, seguidores: nil))
        // Un `1` es un seguidor, no un «true»; y un `true` no es una cifra.
        XCTAssertEqual(ReglasDeSeguir.estado(datos(#"{"following":true,"followers":1}"#)).seguidores, 1)
        XCTAssertEqual(ReglasDeSeguir.estado(datos(#"{"following":false,"followers":0}"#)).seguidores, 0)
        XCTAssertNil(ReglasDeSeguir.estado(datos(#"{"following":true,"followers":true}"#)).seguidores)
    }

    func testElTextoDeSeguidoresNoEnseniaCeros() {
        XCTAssertNil(ReglasDeSeguir.textoDeSeguidores(nil))
        XCTAssertNil(ReglasDeSeguir.textoDeSeguidores(0))
        XCTAssertNil(ReglasDeSeguir.textoDeSeguidores(-3))
        XCTAssertEqual(ReglasDeSeguir.textoDeSeguidores(1), "1 seguidor")
        XCTAssertEqual(ReglasDeSeguir.textoDeSeguidores(25), "25 seguidores")
        XCTAssertTrue(ReglasDeSeguir.textoDeSeguidores(2310)?.hasSuffix("seguidores") == true)
    }

    func testLosTextosDelBoton() {
        XCTAssertEqual(ReglasDeSeguir.titulo(siguiendo: false), "Seguir")
        XCTAssertEqual(ReglasDeSeguir.titulo(siguiendo: true), "Siguiendo")
        XCTAssertEqual(ReglasDeSeguir.etiquetaAccesible(siguiendo: false, nombre: "Natalia Lafourcade"), "Seguir a Natalia Lafourcade")
        XCTAssertEqual(ReglasDeSeguir.etiquetaAccesible(siguiendo: true, nombre: "Auditorio Nacional"), "Dejar de seguir a Auditorio Nacional")
    }

    func testAQuienSigueSeLeeYLoMalFormadoSeOmite() {
        let json = """
        {"items":[
          {"kind":"ARTIST","targetId":"a1","followedAt":"2026-12-01T10:00:00.000Z","target":{"id":"a1","name":"Natalia","slug":"natalia","image":"/u/n.jpg"}},
          {"kind":"VENUE","targetId":"v1","target":{"id":"v1","name":"Auditorio","slug":"auditorio","city":"CDMX"}},
          {"kind":"ORGANIZER","targetId":"o1","target":{"id":"o1","name":"Otro"}},
          {"kind":"ARTIST","targetId":"a2","target":{"id":"a2"}},
          {"kind":"ARTIST","target":{"id":"a3","name":"Sin targetId"}},
          7
        ]}
        """
        let lista = ReglasDeSeguir.seguidos(datos(json))
        XCTAssertEqual(lista.map(\.nombre), ["Natalia", "Auditorio", "Sin targetId"])
        XCTAssertEqual(lista[0].tipo, .artista)
        XCTAssertEqual(lista[0].imagen, "/u/n.jpg")
        XCTAssertEqual(lista[1].tipo, .recinto)
        XCTAssertEqual(lista[1].ciudad, "CDMX")
        XCTAssertEqual(lista[2].id, "a3", "Sin targetId se usa el id del objetivo")
        XCTAssertTrue(ReglasDeSeguir.seguidos(datos("no es json")).isEmpty)
    }

    func testLasFechasDeQuienesSiguesSeLeen() {
        let json = """
        {"items":[
          {"id":"e1","slug":"gira","title":"Gira 2027","startsAt":"2027-02-01T02:00:00.000Z","venue":"Auditorio","city":"CDMX","because":"Natalia"},
          {"id":"e2","title":"Sin slug"},
          {"id":"e3"},
          {"title":"Sin id"}
        ]}
        """
        let fechas = ReglasDeSeguir.fechas(datos(json))
        XCTAssertEqual(fechas.map(\.id), ["e1", "e2"])
        XCTAssertEqual(fechas[0].porque, "Natalia")
        XCTAssertEqual(fechas[0].recinto, "Auditorio")
        XCTAssertEqual(fechas[1].slug, "e2", "Sin slug se usa el id")
    }

    func testLosAvisosDeVentaSeLeen() {
        let json = """
        {"items":[
          {"eventId":"e1","saleOpen":false,"event":{"id":"e1","slug":"gira","title":"Gira","startsAt":"2027-02-01T02:00:00.000Z","salesStartAt":"2026-12-30T17:00:00.000Z"}},
          {"eventId":"e2","saleOpen":true,"event":{"id":"e2","title":"Abierta"}},
          {"eventId":"e3","saleOpen":false},
          {"saleOpen":true,"event":{"title":"Sin eventId"}}
        ]}
        """
        let avisos = ReglasDeSeguir.avisos(datos(json))
        XCTAssertEqual(avisos.map(\.eventId), ["e1", "e2"])
        XCTAssertFalse(avisos[0].ventaAbierta)
        XCTAssertEqual(avisos[0].abreVenta, "2026-12-30T17:00:00.000Z")
        XCTAssertTrue(avisos[1].ventaAbierta)
        XCTAssertEqual(avisos[1].slug, "e2")
    }

    func testElIdDelRecintoSeLeeDeSuPagina() {
        XCTAssertEqual(ReglasDeSeguir.idDeRecinto(datos(#"{"id":"v1","name":"Auditorio","slug":"auditorio"}"#)), "v1")
        XCTAssertNil(ReglasDeSeguir.idDeRecinto(datos(#"{"name":"Sin id"}"#)))
        XCTAssertNil(ReglasDeSeguir.idDeRecinto(datos(#"{"id":"  "}"#)))
        XCTAssertNil(ReglasDeSeguir.idDeRecinto(datos("no es json")))
    }

    func testElArtistaYElRecintoTraenSuIdParaSeguirlos() throws {
        let artista = try JSONDecoder().decode(
            PerfilArtista.self,
            from: datos(#"{"id":"a1","name":"Natalia","slug":"natalia","events":[],"truncated":false}"#)
        )
        XCTAssertEqual(artista.id, "a1")
        let viejo = try JSONDecoder().decode(
            PerfilArtista.self,
            from: datos(#"{"name":"Natalia","slug":"natalia","events":[]}"#)
        )
        XCTAssertNil(viejo.id, "Un servidor sin el id no tira la página: el botón queda apagado")

        let ficha = try JSONDecoder().decode(
            EventoCatalogo.self,
            from: datos(#"{"id":"e1","slug":"gira","title":"Gira","venue":{"id":"v1","slug":"auditorio","name":"Auditorio","city":"CDMX"},"offers":[]}"#)
        )
        XCTAssertEqual(ficha.venueId, "v1")
        XCTAssertEqual(ficha.venueSlug, "auditorio")
        let fichaVieja = try JSONDecoder().decode(
            EventoCatalogo.self,
            from: datos(#"{"id":"e1","slug":"gira","title":"Gira","venue":{"slug":"auditorio","name":"Auditorio"},"offers":[]}"#)
        )
        XCTAssertNil(fichaVieja.venueId)
        XCTAssertEqual(fichaVieja.venueSlug, "auditorio", "Sin id se busca por el slug")
    }

    func testSiguiendoEstaVacioSoloSiNoHayNada() {
        XCTAssertTrue(SiguiendoModelo.Datos(fechas: [], seguidos: [], avisos: []).vacio)
        let aviso = AvisoDeVentaPropio(eventId: "e1", slug: "e1", titulo: "X", inicio: nil, abreVenta: nil, ventaAbierta: false)
        XCTAssertFalse(SiguiendoModelo.Datos(fechas: [], seguidos: [], avisos: [aviso]).vacio)
    }
}
