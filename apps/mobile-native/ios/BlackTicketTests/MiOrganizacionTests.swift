import XCTest

@testable import BlackTicket

/// Marca y tienda, Artistas, Promotores, Abonos y Membresías: las mismas reglas que prueba Android (`AdminMarcaTest.kt`,
/// `AdminCatalogoTest.kt`, `AdminAbonosTest.kt` y `AdminOrganizacionTest.kt`).
final class MiOrganizacionTests: XCTestCase {
    private func datos(_ json: String) -> Data { Data(json.utf8) }

    // MARK: Quién entra

    func testCadaModuloSaleSoloAQuienElApiAcepta() {
        XCTAssertTrue(MiOrganizacion.veMarca("ADMIN", org: "o1"))
        XCTAssertFalse(MiOrganizacion.veMarca("ADMIN", org: nil))
        XCTAssertTrue(MiOrganizacion.veMarca("SUPER_ADMIN", org: nil))
        XCTAssertFalse(MiOrganizacion.veMarca("VENUE_MANAGER", org: "o1"))
        XCTAssertTrue(MiOrganizacion.veArtistas("VENUE_MANAGER", org: "o1"))
        XCTAssertFalse(MiOrganizacion.puedeEditarArtistas("VENUE_MANAGER"))
        XCTAssertFalse(MiOrganizacion.veArtistas("SUPER_ADMIN", org: " "))
        XCTAssertFalse(MiOrganizacion.vePromotores("VENUE_MANAGER", org: "o1"))
        XCTAssertTrue(MiOrganizacion.veAbonos("VENUE_MANAGER", org: "o1"))
        XCTAssertFalse(MiOrganizacion.puedeEditarAbonos("VENUE_MANAGER"))
        for rol in ["TAQUILLA", "FINANCE", "PROMOTER", "CUSTOMER"] {
            XCTAssertFalse(MiOrganizacion.veMarca(rol, org: "o1"), rol)
            XCTAssertFalse(MiOrganizacion.veArtistas(rol, org: "o1"), rol)
            XCTAssertFalse(MiOrganizacion.vePromotores(rol, org: "o1"), rol)
            XCTAssertFalse(MiOrganizacion.veAbonos(rol, org: "o1"), rol)
        }
    }

    func testLaOrganizacionSeMandaSoloSiEsOtra() {
        XCTAssertEqual(MiOrganizacion.consulta(propia: "o1", elegida: "o1"), "")
        XCTAssertEqual(MiOrganizacion.consulta(propia: "o1", elegida: ""), "")
        XCTAssertEqual(MiOrganizacion.consulta(propia: nil, elegida: "o2"), "?organizationId=o2")
    }

    func testLosTextosSeRevisan() {
        XCTAssertEqual(MiOrganizacion.numero("1,500.50"), 1500.5)
        XCTAssertNil(MiOrganizacion.numero("0x10"))
        XCTAssertNil(MiOrganizacion.numero(""))
        XCTAssertEqual(MiOrganizacion.soloPrecio("$1,5a0.5.0"), "150.50")
        XCTAssertEqual(MiOrganizacion.slug("  Temporada Ñandú 2027!  "), "temporada-nandu-2027")
        XCTAssertEqual(MiOrganizacion.slug("¿?"), "")
        XCTAssertTrue(MiOrganizacion.correoValido(" ana@ejemplo.mx "))
        XCTAssertFalse(MiOrganizacion.correoValido("ana@ejemplo"))
        XCTAssertEqual(MiOrganizacion.cuantos(1, "socio", "socios"), "1 socio")
        XCTAssertEqual(MiOrganizacion.cuantos(3, "socio", "socios"), "3 socios")
    }

    // MARK: Artistas

    private let artistasJson = """
        [{"id":"a1","name":"Los Faroles","genre":"Rock","bio":null,"image":"https://cdn.ejemplo.mx/a.jpg","eventCount":3,"upcomingCount":1},
         {"id":"a2","name":"Marea","genre":null,"eventCount":0,"upcomingCount":0},{"name":"sin id"}]
        """

    func testLosArtistasSeLeenYSeBuscan() throws {
        let lista = try OrgArtistas.lista(datos(artistasJson))
        XCTAssertEqual(lista.count, 2)
        XCTAssertEqual(lista[0].resumen, "Rock · 1 evento próximo")
        XCTAssertFalse(lista[0].sePuedeBorrar)
        XCTAssertEqual(lista[0].bio, "")
        XCTAssertEqual(lista[1].resumen, "Sin eventos")
        XCTAssertTrue(lista[1].sePuedeBorrar)
        XCTAssertEqual(OrgArtistas.filtrar(lista, "rock").map(\.id), ["a1"])
        XCTAssertEqual(OrgArtistas.filtrar(lista, "").count, 2)
        XCTAssertThrowsError(try OrgArtistas.lista(datos("{\"message\":\"x\"}")))
    }

    func testElArtistaSeRevisaComoEnElApi() {
        var f = OrgArtistaEscrito()
        XCTAssertNotNil(OrgArtistas.faltas(f)["nombre"])
        f.nombre = "Marea"
        XCTAssertTrue(OrgArtistas.faltas(f).isEmpty)
        // La ruta que devuelve el servidor al subir la foto se puede guardar tal cual.
        f.imagen = "/media/art/externa-0123456789ab/web-clean.jpg"
        XCTAssertTrue(OrgArtistas.faltas(f).isEmpty)
        f.imagen = ""
        f.imagen = "marea.jpg"
        f.sitio = "/marea"
        f.instagram = "@marea.mx"
        XCTAssertEqual(Set(OrgArtistas.faltas(f).keys), ["imagen"])
        f.instagram = "marea oficial"
        XCTAssertNotNil(OrgArtistas.faltas(f)["instagram"])
    }

    func testDelArtistaViajaSoloLoQueCambio() throws {
        let a = try XCTUnwrap(try OrgArtistas.lista(datos(artistasJson)).first)
        var f = OrgArtistaEscrito(a)
        XCTAssertNil(OrgArtistas.cuerpoEditado(a, f))
        f.genero = ""
        f.bio = " Banda de Puebla "
        let o = try XCTUnwrap(OrgArtistas.cuerpoEditado(a, f))
        XCTAssertEqual(Set(o.keys), ["genre", "bio"])
        XCTAssertEqual(o["genre"] as? String, "")
        XCTAssertEqual(o["bio"] as? String, "Banda de Puebla")
        var nuevo = OrgArtistaEscrito()
        nuevo.nombre = " Marea "
        XCTAssertEqual(OrgArtistas.cuerpoNuevo(nuevo) as? [String: String], ["name": "Marea"])
    }

    // MARK: Promotores

    func testLosPromotoresConAccesoVanPrimero() throws {
        let lista = try OrgPromotores.lista(datos("""
            [{"id":"p1","email":"ana@ejemplo.mx","firstName":"Ana","lastName":"Paz","revokedAt":"2026-12-01T00:00:00Z"},
             {"id":"p2","email":"luis@ejemplo.mx","firstName":null,"lastName":null,"revokedAt":null}]
            """))
        XCTAssertEqual(lista.map(\.id), ["p2", "p1"])
        XCTAssertEqual(lista[0].nombre, "luis@ejemplo.mx")
        XCTAssertEqual(lista[0].resumen, "Todavía no entra")
        XCTAssertEqual(lista[1].resumen, "Se le quitó este evento")
        let f = OrgPromotorEscrito(lista[1])
        XCTAssertEqual(f.nombre, "Ana")
        XCTAssertEqual(f.apellido, "Paz")
        XCTAssertEqual(OrgPromotorEscrito(lista[0]).nombre, "")
    }

    func testDarAccesoRevisaYNoInventaClave() {
        var f = OrgPromotorEscrito()
        XCTAssertEqual(Set(OrgPromotores.faltas(f).keys), ["correo", "nombre"])
        f.correo = " ANA@ejemplo.mx "
        f.nombre = "Ana"
        XCTAssertTrue(OrgPromotores.faltas(f).isEmpty)
        XCTAssertEqual(OrgPromotores.cuerpo(f) as? [String: String], ["email": "ana@ejemplo.mx", "firstName": "Ana"])
        f.clave = "corta"
        XCTAssertNotNil(OrgPromotores.faltas(f)["clave"])
    }

    func testLaContrasenaNoSeRecortaNiSeImprime() throws {
        let a = try OrgPromotores.acceso(datos(#"{"email":"ana@ejemplo.mx","password":" de-prueba "}"#))
        XCTAssertEqual(a.clave, " de-prueba ")
        XCTAssertFalse("\(a)".contains("de-prueba"))
        XCTAssertFalse(String(reflecting: a).contains("de-prueba"))
        XCTAssertTrue(OrgPromotores.mensaje(a, evento: "Noche").contains("Cámbiala al entrar"))
        let ya = try OrgPromotores.acceso(datos(#"{"email":"ana@ejemplo.mx","password":null}"#))
        XCTAssertNil(ya.clave)
        XCTAssertTrue(OrgPromotores.mensaje(ya, evento: "Noche").contains("contraseña de siempre"))
    }

    // MARK: Marca y tienda

    private func marca() throws -> OrgMarcaLeida {
        OrgMarcaLeida(
            tema: try OrgMarca.tema(datos(##"{"primaryColor":"#b3261e","logoUrl":null,"subdomain":"arena-norte"}"##)),
            contenido: try OrgMarca.contenido(datos(
                #"{"heroHeadline":"Noches de arena","supportWhatsapp":"522221234567","heroSlides":[{"url":"/img/1.jpg"}],"cityImages":{"Puebla":"/p.jpg"}}"#)),
            ficha: try OrgMarca.ficha(datos(#"{"name":"Arena Norte","website":null,"email":"hola@arena.mx","bankAccount":"NO-SE-LEE"}"#)))
    }

    func testLaMarcaSeLee() throws {
        let m = try marca()
        XCTAssertEqual(m.tema.color, "#B3261E")
        XCTAssertEqual(m.tema.logo, "")
        XCTAssertEqual(m.contenido.foto, "/img/1.jpg")
        XCTAssertEqual(m.ficha.sitio, "")
        XCTAssertFalse("\(m.ficha)".contains("NO-SE-LEE"))
        XCTAssertEqual(try OrgMarca.tema(datos(#"{"primaryColor":"rojo"}"#)).color, OrgMarca.colorPorOmision)
        XCTAssertTrue(OrgMarca.faltas(OrgMarcaEscrita(m)).isEmpty)
        XCTAssertFalse(OrgMarca.cambios(m, OrgMarcaEscrita(m)).hay)
    }

    func testColorYWhatsappSeNormalizan() {
        XCTAssertEqual(OrgMarca.color("abc"), "#AABBCC")
        XCTAssertEqual(OrgMarca.color("  B3261E "), "#B3261E")
        XCTAssertNil(OrgMarca.color("#12345"))
        XCTAssertEqual(OrgMarca.whatsapp("222 123 4567"), "522221234567")
        XCTAssertEqual(OrgMarca.whatsapp("+52 1 222 123 4567"), "522221234567")
        XCTAssertNil(OrgMarca.whatsapp("123"))
        XCTAssertEqual(OrgMarca.whatsappLegible("522221234567"), "+52 222 123 4567")
    }

    func testCadaCampoMaloDiceCual() throws {
        var f = OrgMarcaEscrita(try marca())
        f.color = "rojo"
        f.logo = "http://inseguro.mx/logo.png"
        f.subdominio = "admin"
        f.titular = String(repeating: "x", count: OrgMarca.maximoTitular + 1)
        f.whatsapp = "123"
        f.nombre = " "
        f.sitio = "arena.mx"
        f.correo = "sin-arroba"
        XCTAssertEqual(
            Set(OrgMarca.faltas(f).keys), ["color", "logo", "subdominio", "titular", "whatsapp", "nombre", "sitio", "correo"])
        f.logo = "javascript:alert(1)"
        XCTAssertNotNil(OrgMarca.faltas(f)["logo"])
        f.logo = "/img/logo.png"
        XCTAssertNil(OrgMarca.faltas(f)["logo"])
    }

    func testAlGuardarLaPortadaNoSePierdeElRestoDelContenido() throws {
        let m = try marca()
        var f = OrgMarcaEscrita(m)
        f.titular = "Otra noche"
        f.whatsapp = ""
        let c = OrgMarca.cambios(m, f)
        XCTAssertTrue(c.contenido)
        XCTAssertFalse(c.tema)
        XCTAssertFalse(c.ficha)
        let o = try XCTUnwrap(try OrgMarca.cuerpoDeContenido(m.contenido, f)["siteContent"] as? [String: Any])
        XCTAssertEqual(o["heroHeadline"] as? String, "Otra noche")
        XCTAssertNil(o["supportWhatsapp"])
        XCTAssertNotNil(o["cityImages"])
        XCTAssertNotNil(o["heroSlides"])
    }

    func testVaciarUnDatoLoQuitaYCambiarLaDireccionAvisa() throws {
        let m = try marca()
        var f = OrgMarcaEscrita(m)
        f.correo = ""
        f.subdominio = "arena-sur"
        let ficha = try XCTUnwrap(OrgMarca.cuerpoDeFicha(m.ficha, f))
        XCTAssertEqual(Set(ficha.keys), ["email"])
        XCTAssertTrue(ficha["email"] is NSNull)
        XCTAssertEqual(OrgMarca.cuerpoDeTema(m.tema, f) as? [String: String], ["subdomain": "arena-sur"])
        XCTAssertTrue(OrgMarca.rompeEnlaces(m.tema, f))
        XCTAssertFalse(OrgMarca.rompeEnlaces(OrgTema(color: "#171717", logo: "", subdominio: ""), f))
    }

    // MARK: Abonos

    private let abonosJson = """
        [{"id":"b1","name":"Temporada 2027","slug":"temporada-2027","seasonLabel":"2027","startsAt":"2027-01-02T02:00:00.000Z",
          "endsAt":"2027-06-02T02:00:00.000Z","price":"1500","maxQuantity":100,"soldQuantity":10,"active":true,
          "events":[{"eventId":"e1","event":{"id":"e1","title":"Noche","startsAt":"2027-02-01T02:00:00.000Z"}}]}]
        """

    func testElAbonoSeLeeYSinCambiosNoMandaNada() throws {
        let a = try XCTUnwrap(try OrgAbonos.lista(datos(abonosJson)).first)
        XCTAssertEqual(a.precio, 1500)
        XCTAssertEqual(a.avance, 0.1, accuracy: 0.0001)
        XCTAssertEqual(a.estado, "A la venta")
        XCTAssertEqual(a.funciones.map(\.id), ["e1"])
        let f = OrgAbonoEscrito(a)
        XCTAssertEqual(f.precio, "1500")
        XCTAssertEqual(f.empieza, "2027-01-01T20:00")
        XCTAssertNil(OrgAbonos.cuerpoEditado(a, f))
        XCTAssertTrue(OrgAbonos.faltas(f, existentes: [a], editando: a).isEmpty)
    }

    func testCambiarUnAbonoVendidoAvisa() throws {
        let a = try XCTUnwrap(try OrgAbonos.lista(datos(abonosJson)).first)
        var f = OrgAbonoEscrito(a)
        f.precio = "1,800"
        let precio = try XCTUnwrap(OrgAbonos.cuerpoEditado(a, f))
        XCTAssertEqual(Set(precio.keys), ["price"])
        XCTAssertTrue(OrgAbonos.aviso(a, precio)?.contains("precio nuevo") ?? false)
        f.eventos = []
        let funciones = try XCTUnwrap(OrgAbonos.cuerpoEditado(a, f))
        XCTAssertEqual(funciones["eventIds"] as? [String], [])
        XCTAssertTrue(OrgAbonos.aviso(a, funciones)?.contains("funciones") ?? false)
        f.cupo = "5"
        XCTAssertNotNil(OrgAbonos.faltas(f, existentes: [a], editando: a)["cupo"])
    }

    func testElAbonoNuevoSeRevisaAntes() throws {
        let hay = try OrgAbonos.lista(datos(abonosJson))
        var f = OrgAbonoEscrito()
        XCTAssertEqual(
            Set(OrgAbonos.faltas(f, existentes: hay, editando: nil).keys), ["nombre", "temporada", "precio", "empieza", "termina"])
        f.nombre = "Temporada  2027"
        f.temporada = "2027"
        f.precio = "10.999"
        f.empieza = "2027-01-02T20:00"
        f.termina = "2027-01-02T20:00"
        XCTAssertEqual(Set(OrgAbonos.faltas(f, existentes: hay, editando: nil).keys), ["nombre", "precio", "termina"])
        f.nombre = "Temporada 2028"
        f.precio = "99.5"
        f.termina = "2027-06-02T20:00"
        XCTAssertTrue(OrgAbonos.faltas(f, existentes: hay, editando: nil).isEmpty)
        let o = OrgAbonos.cuerpoNuevo(f)
        XCTAssertEqual(o["slug"] as? String, "temporada-2028")
        XCTAssertEqual(o["startsAt"] as? String, "2027-01-03T02:00:00.000Z")
        XCTAssertNil(o["eventIds"])
    }

    // MARK: Membresías

    func testLosPlanesYSusCifras() throws {
        let planes = try OrgPlanes.lista(datos("""
            [{"id":"m1","name":"Oro","slug":"oro","price":"900","billingPeriod":"ANNUAL","active":true,"memberCount":5,"maxMembers":5,"benefitCount":1},
             {"id":"m2","name":"Plata","slug":"plata","price":500,"billingPeriod":"MONTHLY","active":true,"memberCount":1,"maxMembers":null}]
            """))
        XCTAssertEqual(planes[0].estado, "Lleno")
        XCTAssertFalse(planes[0].disponible)
        XCTAssertEqual(planes[0].gente, "5 socios de 5 · 1 beneficio")
        XCTAssertEqual(planes[1].cadaCuanto, "Mensual")
        XCTAssertEqual(planes[1].gente, "1 socio")
        XCTAssertTrue(OrgPlanes.avisoDeAlta(planes[1]).hasPrefix("No se cobra nada"))
        XCTAssertEqual(OrgPlanes.porcentaje(0.8125), "81 %")
        XCTAssertEqual(OrgPlanes.porcentaje(nil), "—")
        var f = OrgPlanEscrito()
        f.nombre = "Oro"
        f.precio = "100"
        f.cupo = "0"
        XCTAssertEqual(Set(OrgPlanes.faltas(f, existentes: planes).keys), ["nombre", "cupo"])
        f.nombre = "Platino"
        f.cupo = ""
        XCTAssertTrue(OrgPlanes.faltas(f, existentes: planes).isEmpty)
        XCTAssertNil(OrgPlanes.cuerpo(f)["maxMembers"])
        XCTAssertEqual(OrgPlanes.cuerpo(f)["billingPeriod"] as? String, "ANNUAL")
    }
}
