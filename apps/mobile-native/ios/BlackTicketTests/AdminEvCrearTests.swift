import XCTest

@testable import BlackTicket

// M-EVENTOS (iOS): las reglas chicas de la pantalla «Crear evento» (a qué paso lleva cada falta, qué se dice, cómo se limpia lo
// que se teclea). Mismos textos y mismas reglas que Android (`CrearEvento.kt`, `SeccionesDeBorrador.kt`).

private func recintoDePrueba(_ id: String, aforo: Int = 1000) -> AdminEvRecinto {
    AdminEvRecinto(
        id: id, nombre: "Auditorio \(id)", ciudad: "MTY", aforo: aforo, zonaHoraria: "America/Mexico_City", secciones: 0,
        estadoDelMapa: nil)
}

private func faltaDePrueba(_ campo: AdminEvCampo, _ mensaje: String, indice: Int? = nil) -> AdminEvFalta {
    AdminEvFalta(campo: campo, mensaje: mensaje, indice: indice)
}

private func camposDeLasFaltas(_ faltas: [AdminEvFalta]) -> [AdminEvCampo] {
    faltas.map { (f: AdminEvFalta) -> AdminEvCampo in f.campo }
}

// MARK: Dictado y textos

final class AdminEvCrearTextosTests: XCTestCase {

    func testLoDictadoSeSumaAlTextoSinPasarElTope() {
        XCTAssertEqual(AdminEvCrearReglas.unirDictado(base: "Concierto", dicho: " el sábado "), "Concierto el sábado")
        XCTAssertEqual(AdminEvCrearReglas.unirDictado(base: "", dicho: "hola"), "hola")
        XCTAssertEqual(AdminEvCrearReglas.unirDictado(base: "hola", dicho: ""), "hola")
        let largo: String = String(repeating: "a", count: 7000)
        XCTAssertEqual(AdminEvCrearReglas.unirDictado(base: largo, dicho: "b").count, 6000)
    }

    func testElTitularDeLasFaltasDiceCuantas() {
        XCTAssertEqual(AdminEvCrearReglas.titularDeFaltas(1), "Falta 1 cosa")
        XCTAssertEqual(AdminEvCrearReglas.titularDeFaltas(3), "Faltan 3 cosas")
        XCTAssertEqual(AdminEvCrearReglas.avisoAlPie(2), "Faltan 2 cosas para crearlo. Están marcadas en rojo.")
        XCTAssertEqual(
            AdminEvCrearReglas.avisoAlPie(1, paraCrear: false), "Falta 1 cosa para seguir. Están marcadas en rojo.")
    }

    func testLaNotaDelArteDependeDelCartel() {
        XCTAssertEqual(
            AdminEvCrearReglas.notaDelArte(conCartel: true),
            "El evento se crea como borrador y tu cartel queda como su arte. Nadie lo ve hasta que lo publiques.")
        XCTAssertEqual(
            AdminEvCrearReglas.notaDelArte(conCartel: false),
            "El evento se crea como borrador: nadie lo ve hasta que lo publiques.")
    }

    func testSiLaIALeyoUnRecintoQueNoEsDeLaOrganizacionSeDice() {
        var b = AdminEvBorrador()
        b.recintoTexto = "Foro Sol"
        b.recintoId = ""
        XCTAssertEqual(
            AdminEvCrearReglas.notaDeRecinto(b), "Leí «Foro Sol», pero no es uno de tus recintos. Elige el que corresponde.")
        b.recintoId = "v1"
        XCTAssertNil(AdminEvCrearReglas.notaDeRecinto(b))
        b.recintoId = ""
        b.recintoTexto = "  "
        XCTAssertNil(AdminEvCrearReglas.notaDeRecinto(b))
    }

    func testElCupoDeTodasLasZonasSeDiceConOSinAforo() {
        XCTAssertEqual(
            AdminEvCrearReglas.textoDelCupo(total: 3000, aforo: 8000),
            "Cupo de todas las zonas: \(Formato.entero(3000)) de \(Formato.entero(8000)) lugares del recinto.")
        XCTAssertEqual(
            AdminEvCrearReglas.textoDelCupo(total: 500, aforo: 0), "Cupo de todas las zonas: \(Formato.entero(500)) lugares.")
        XCTAssertNil(AdminEvCrearReglas.textoDelCupo(total: 0, aforo: 8000))
    }

    func testSeDiceCuantasFuncionesSeCrearon() {
        XCTAssertNil(AdminEvCrearReglas.textoDeLasFunciones(1))
        XCTAssertEqual(AdminEvCrearReglas.textoDeLasFunciones(3), "Se crearon 3 funciones.")
    }

    func testSiNoHuboRespuestaAlCrearSeAvisaQueRevisenEventos() {
        let sinSenal: String = AdminEvCrearReglas.mensajeAlCrear(ApiError.sinConexion)
        XCTAssertTrue(sinSenal.hasPrefix(AdminEvErrores.mensaje(ApiError.sinConexion)))
        XCTAssertTrue(sinSenal.hasSuffix("Antes de intentarlo otra vez, revisa en Eventos que no se haya creado."))
        let sinPermiso: ApiError = ApiError.desde(codigo: 403, cuerpo: nil)
        XCTAssertEqual(AdminEvCrearReglas.mensajeAlCrear(sinPermiso), AdminEvErrores.mensaje(sinPermiso))
    }

    func testElResultadoDelArteSiempreDiceAlgoCuandoFallo() {
        XCTAssertEqual(AdminEvCrearReglas.avisosDelArte(AdminEvResultadoPoster(bien: true, avisos: [])), [])
        XCTAssertEqual(AdminEvCrearReglas.avisosDelArte(AdminEvResultadoPoster(bien: true, avisos: ["Sin portada"])), ["Sin portada"])
        XCTAssertEqual(
            AdminEvCrearReglas.avisosDelArte(AdminEvResultadoPoster(bien: false, avisos: [])),
            ["No se pudo armar el arte. Inténtalo otra vez."])
    }
}

// MARK: Faltas y pasos

final class AdminEvCrearFaltasTests: XCTestCase {

    func testLaFaltaSoloSeDiceDespuesDeIntentarSeguir() {
        let faltas: [AdminEvFalta] = [faltaDePrueba(.titulo, "Falta el título"), faltaDePrueba(.zonas, "Zona 2 sin precio", indice: 1)]
        XCTAssertNil(AdminEvCrearReglas.mensajeDe(faltas, campo: .titulo, mostrar: false))
        XCTAssertEqual(AdminEvCrearReglas.mensajeDe(faltas, campo: .titulo, mostrar: true), "Falta el título")
        XCTAssertEqual(AdminEvCrearReglas.mensajeDe(faltas, campo: .zonas, indice: 1, mostrar: true), "Zona 2 sin precio")
        XCTAssertNil(AdminEvCrearReglas.mensajeDe(faltas, campo: .zonas, indice: 0, mostrar: true))
        XCTAssertNil(AdminEvCrearReglas.mensajeDe(faltas, campo: .zonas, mostrar: true))
        XCTAssertNil(AdminEvCrearReglas.mensajeDe(faltas, campo: .inicio, mostrar: true))
    }

    func testCadaFaltaSeVeEnElPasoDondeSeArregla() {
        let faltas: [AdminEvFalta] = [
            faltaDePrueba(.titulo, "a"), faltaDePrueba(.inicio, "b"), faltaDePrueba(.recinto, "c"), faltaDePrueba(.zonas, "d"), faltaDePrueba(.funciones, "e", indice: 0),
        ]
        XCTAssertEqual(camposDeLasFaltas(AdminEvCrearReglas.faltasDelPaso(faltas, paso: 0)), [.titulo])
        XCTAssertEqual(camposDeLasFaltas(AdminEvCrearReglas.faltasDelPaso(faltas, paso: 1)), [.inicio, .recinto])
        XCTAssertEqual(camposDeLasFaltas(AdminEvCrearReglas.faltasDelPaso(faltas, paso: 2)), [.zonas])
        XCTAssertEqual(camposDeLasFaltas(AdminEvCrearReglas.faltasDelPaso(faltas, paso: 3)), [.funciones])
    }

    func testAlCrearSeVaAlPrimerPasoQueTieneFaltas() {
        XCTAssertEqual(AdminEvCrearReglas.destinoAlCrear([]), .crear)
        XCTAssertEqual(AdminEvCrearReglas.destinoAlCrear([faltaDePrueba(.zonas, "a"), faltaDePrueba(.titulo, "b")]), .irAlPaso(0))
        XCTAssertEqual(AdminEvCrearReglas.destinoAlCrear([faltaDePrueba(.recinto, "a"), faltaDePrueba(.zonas, "b")]), .irAlPaso(1))
        XCTAssertEqual(AdminEvCrearReglas.destinoAlCrear([faltaDePrueba(.zonas, "a"), faltaDePrueba(.funciones, "b", indice: 0)]), .irAlPaso(2))
    }

    func testSiSoloFaltanFuncionesSeQuedaEnElUltimoPaso() {
        XCTAssertEqual(AdminEvCrearReglas.destinoAlCrear([faltaDePrueba(.funciones, "a", indice: 0)]), .mostrarAqui)
    }

    func testLosPasosSonLosCuatroDeAndroid() {
        XCTAssertEqual(AdminEvCrearReglas.pasos, ["Datos", "Fecha y recinto", "Zonas y precios", "Revisar y crear"])
    }
}

// MARK: Lo que se teclea

final class AdminEvCrearTecladoTests: XCTestCase {

    func testSoloSeQuedanLosDigitosYElTope() {
        XCTAssertEqual(AdminEvCrearReglas.soloDigitos("a1b2c3", maximo: 6), "123")
        XCTAssertEqual(AdminEvCrearReglas.soloDigitos("1234567", maximo: 6), "123456")
        XCTAssertEqual(AdminEvCrearReglas.soloDigitos("9 9", maximo: 2), "99")
        XCTAssertEqual(AdminEvCrearReglas.soloDigitos("", maximo: 2), "")
    }

    func testElPrecioAceptaUnSoloSeparadorYDosDecimales() {
        XCTAssertEqual(AdminEvCrearReglas.limpiarPrecio("650"), "650")
        XCTAssertEqual(AdminEvCrearReglas.limpiarPrecio("650."), "650.")
        XCTAssertEqual(AdminEvCrearReglas.limpiarPrecio("650.567"), "650.56")
        XCTAssertEqual(AdminEvCrearReglas.limpiarPrecio("1,5"), "1,5")
        XCTAssertEqual(AdminEvCrearReglas.limpiarPrecio("abc"), "")
        XCTAssertEqual(AdminEvCrearReglas.limpiarPrecio("12345678"), "1234567")
    }

    func testElPrecioEscritoSeLeeComoNumero() {
        XCTAssertEqual(AdminEvNumero.leer(AdminEvCrearReglas.limpiarPrecio("1,800")) ?? -1, 1.8, accuracy: 0.0001)
        XCTAssertEqual(AdminEvNumero.leer(AdminEvCrearReglas.limpiarPrecio("650.50")) ?? -1, 650.5, accuracy: 0.0001)
    }
}

// MARK: El borrador

final class AdminEvCrearBorradorTests: XCTestCase {

    func testLosArtistasNoSeRepitenSinImportarMayusculas() {
        var lista: [String] = []
        lista = AdminEvCrearReglas.agregarArtista("  Soda Stereo ", a: lista)
        XCTAssertEqual(lista, ["Soda Stereo"])
        lista = AdminEvCrearReglas.agregarArtista("soda stereo", a: lista)
        XCTAssertEqual(lista, ["Soda Stereo"])
        lista = AdminEvCrearReglas.agregarArtista("   ", a: lista)
        XCTAssertEqual(lista, ["Soda Stereo"])
        lista = AdminEvCrearReglas.agregarArtista("Caifanes", a: lista)
        XCTAssertEqual(lista, ["Soda Stereo", "Caifanes"])
    }

    func testElBorradorDeLaIASiempreTraeUnaZonaParaLlenar() {
        var b = AdminEvBorrador()
        b.zonas = []
        b.artistas = ["Caifanes", "caifanes", "Soda Stereo"]
        let listo: AdminEvBorrador = AdminEvCrearReglas.borradorDeLaIA(b, ahora: Date())
        XCTAssertEqual(listo.zonas.count, 1)
        XCTAssertEqual(listo.zonas.first?.nombre, "General")
        XCTAssertEqual(listo.artistas, ["Caifanes", "Soda Stereo"])
    }

    func testSiLaIALeyoZonasSeRespetan() {
        var b = AdminEvBorrador()
        b.zonas = [
            AdminEvZonaBorrador(nombre: "VIP", precio: 1800, cupo: 200),
            AdminEvZonaBorrador(nombre: "General", precio: 650, cupo: nil),
        ]
        let listo: AdminEvBorrador = AdminEvCrearReglas.borradorDeLaIA(b, ahora: Date())
        XCTAssertEqual(listo.zonas.count, 2)
        XCTAssertEqual(listo.zonas.first?.nombre, "VIP")
    }

    func testElegirRecintoGuardaSuNombreYSuCiudad() {
        var b = AdminEvBorrador()
        b.recintoTexto = "Leído por la IA"
        let recintos: [AdminEvRecinto] = [recintoDePrueba("v1"), recintoDePrueba("v2")]
        let con: AdminEvBorrador = AdminEvCrearReglas.conRecinto(b, id: "v2", recintos: recintos)
        XCTAssertEqual(con.recintoId, "v2")
        XCTAssertEqual(con.recintoTexto, "Auditorio v2")
        XCTAssertEqual(con.ciudad, "MTY")
        let igual: AdminEvBorrador = AdminEvCrearReglas.conRecinto(b, id: "no-existe", recintos: recintos)
        XCTAssertEqual(igual, b)
    }

    func testOtraFuncionEmpiezaUnDiaDespuesYEnElMismoRecinto() {
        var b = AdminEvBorrador()
        b.inicio = "2027-03-14T20:00"
        b.recintoId = "v1"
        let recintos: [AdminEvRecinto] = [recintoDePrueba("v1")]
        let primera: AdminEvFuncionBorrador = AdminEvCrearReglas.nuevaFuncion(b, recintos: recintos)
        XCTAssertEqual(primera.inicio, "2027-03-15T20:00")
        XCTAssertEqual(primera.recintoId, "v1")
        XCTAssertEqual(primera.recintoTexto, "Auditorio v1")
        XCTAssertEqual(primera.ciudad, "MTY")
        XCTAssertEqual(primera.puertas, "")
        b.funciones = [
            AdminEvFuncionBorrador(
                inicio: "2027-03-20T21:00", puertas: "", recintoTexto: "Auditorio v1", ciudad: "MTY", recintoId: "v1")
        ]
        let segunda: AdminEvFuncionBorrador = AdminEvCrearReglas.nuevaFuncion(b, recintos: recintos)
        XCTAssertEqual(segunda.inicio, "2027-03-21T21:00")
    }

    func testElResumenDeUnaZonaDicePrecioYCupo() {
        let sinNada = AdminEvZonaBorrador(nombre: "General", precio: 0, cupo: nil)
        XCTAssertEqual(AdminEvCrearReglas.resumenDeZona(sinNada), "Sin precio · sin cupo")
        let completa = AdminEvZonaBorrador(nombre: "VIP", precio: 1800, cupo: 200)
        XCTAssertEqual(AdminEvCrearReglas.resumenDeZona(completa), Formato.pesos(1800) + " · " + Formato.entero(200))
    }
}

// MARK: De dónde salió cada dato

final class AdminEvCrearOrigenTests: XCTestCase {

    private func borradorDeLaIA() -> AdminEvBorrador {
        var b = AdminEvBorrador()
        b.origen = "ia"
        b.evidencia = [
            "title": AdminEvDatoConOrigen(origen: "cartel", cita: "LOS ÁNGELES AZULES"),
            "date": AdminEvDatoConOrigen(origen: "deducido", cita: ""),
            "venue": AdminEvDatoConOrigen(origen: "falta", cita: ""),
            "doors": AdminEvDatoConOrigen(origen: "raro", cita: ""),
        ]
        return b
    }

    func testCadaPastillaDiceNombreYOrigen() {
        let claves: [(clave: String, nombre: String)] = [("title", "Título"), ("date", "Fecha"), ("venue", "Recinto")]
        let origenes: [AdminEvCrearOrigen] = AdminEvCrearReglas.origenes(borradorDeLaIA(), claves: claves)
        XCTAssertEqual(
            origenes.map { (o: AdminEvCrearOrigen) -> String in o.texto },
            ["Título · Del cartel", "Fecha · Deducido", "Recinto · No se encontró"])
        XCTAssertEqual(origenes.first?.cita, "LOS ÁNGELES AZULES")
    }

    func testUnOrigenQueNoSeConoceNoSePinta() {
        let claves: [(clave: String, nombre: String)] = [("doors", "Puertas"), ("zones", "Zonas")]
        XCTAssertTrue(AdminEvCrearReglas.origenes(borradorDeLaIA(), claves: claves).isEmpty)
    }

    func testUnBorradorAManoNoTienePastillas() {
        var b: AdminEvBorrador = borradorDeLaIA()
        b.origen = "reglas"
        let claves: [(clave: String, nombre: String)] = [("title", "Título")]
        XCTAssertTrue(AdminEvCrearReglas.origenes(b, claves: claves).isEmpty)
    }
}
