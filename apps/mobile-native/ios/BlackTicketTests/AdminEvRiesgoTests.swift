import XCTest

@testable import BlackTicket

// M-EVENTOS (iOS): las reglas de las hojas de publicar, armar el arte, duplicar y cancelar (`AdminEvRiesgoReglas`). Lo importante:
// publicar solo con la lista en verde, cancelar de verdad solo con la proyección vigente Y el nombre escrito, y un fallo dudoso
// nunca invita a repetir lo que quizá ya se hizo.

private func listaDePrueba(listo: Bool, total: Int = 4, cumplidos: Int = 4, avisos: Int = 0, bloqueos: Int = 0) -> AdminEvListaDePublicacion {
    AdminEvListaDePublicacion(listo: listo, total: total, cumplidos: cumplidos, avisos: avisos, bloqueos: bloqueos, puntos: [])
}

private func puntoDePrueba(_ id: String, estado: String, accion: String? = nil, etiqueta: String = "") -> AdminEvPunto {
    var arreglo: AdminEvAccionDePublicacion? = nil
    if let accion { arreglo = AdminEvAccionDePublicacion(id: accion, etiqueta: etiqueta) }
    return AdminEvPunto(id: id, titulo: "Punto", estado: estado, mensaje: "", detalle: "", accion: arreglo)
}

private func errorApiDePrueba(_ codigo: Int) -> ApiError {
    ApiError(
        codigo: codigo, mensaje: "mensaje \(codigo)", mensajeServidor: nil, razon: nil, codigoError: nil,
        reintentarEnSegundos: nil, cuerpo: nil)
}

// MARK: Publicar

final class AdminEvRiesgoPublicarTests: XCTestCase {

    func testSinLaListaNoSePuedePublicarYSeDiceQueSeEstaRevisando() {
        XCTAssertEqual(AdminEvRiesgoReglas.faltaParaPublicar(nil), "Estoy revisando el evento. Espera un momento.")
        XCTAssertFalse(AdminEvRiesgoReglas.sePuedePublicar(lista: nil, esBorrador: true, ocupado: false))
    }

    func testLoQueFaltaParaPublicarCuentaLosBloqueos() {
        XCTAssertEqual(
            AdminEvRiesgoReglas.faltaParaPublicar(listaDePrueba(listo: false, cumplidos: 3, bloqueos: 1)),
            "Antes de publicar falta resolver 1 cosa de la lista.")
        XCTAssertEqual(
            AdminEvRiesgoReglas.faltaParaPublicar(listaDePrueba(listo: false, cumplidos: 1, bloqueos: 3)),
            "Antes de publicar faltan 3 cosas de la lista.")
        XCTAssertNil(AdminEvRiesgoReglas.faltaParaPublicar(listaDePrueba(listo: true)))
    }

    func testSoloSePublicaConLaListaEnVerdeUnBorradorYNadaEnCurso() {
        let verde: AdminEvListaDePublicacion = listaDePrueba(listo: true)
        let roja: AdminEvListaDePublicacion = listaDePrueba(listo: false, cumplidos: 2, bloqueos: 2)
        XCTAssertTrue(AdminEvRiesgoReglas.sePuedePublicar(lista: verde, esBorrador: true, ocupado: false))
        XCTAssertFalse(AdminEvRiesgoReglas.sePuedePublicar(lista: roja, esBorrador: true, ocupado: false))
        XCTAssertFalse(AdminEvRiesgoReglas.sePuedePublicar(lista: verde, esBorrador: false, ocupado: false))
        XCTAssertFalse(AdminEvRiesgoReglas.sePuedePublicar(lista: verde, esBorrador: true, ocupado: true))
    }

    func testElAvanceDeLaListaVaDeCeroAUno() {
        XCTAssertEqual(AdminEvRiesgoReglas.parteCumplida(listaDePrueba(listo: false, total: 4, cumplidos: 3, bloqueos: 1)), 0.75, accuracy: 0.0001)
        XCTAssertEqual(AdminEvRiesgoReglas.parteCumplida(listaDePrueba(listo: true, total: 0, cumplidos: 0)), 0, accuracy: 0.0001)
        XCTAssertEqual(AdminEvRiesgoReglas.parteCumplida(listaDePrueba(listo: true, total: 2, cumplidos: 5)), 1, accuracy: 0.0001)
        XCTAssertEqual(
            AdminEvRiesgoReglas.textoDelAvance(listaDePrueba(listo: false, total: 9, cumplidos: 7, bloqueos: 2)), "7 de 9 puntos en orden")
    }

    func testCadaArregloTieneSuTextoYElDelServidorSoloEnElCupo() {
        XCTAssertEqual(AdminEvRiesgoReglas.textoDelArreglo(.horarios, etiquetaDelServidor: nil), "Completar los horarios")
        XCTAssertEqual(AdminEvRiesgoReglas.textoDelArreglo(.canales, etiquetaDelServidor: nil), "Repartir los canales")
        XCTAssertEqual(AdminEvRiesgoReglas.textoDelArreglo(.poster, etiquetaDelServidor: nil), "Agregar el arte")
        XCTAssertEqual(AdminEvRiesgoReglas.textoDelArreglo(.zonas, etiquetaDelServidor: nil), "Revisar las zonas")
        XCTAssertEqual(AdminEvRiesgoReglas.textoDelArreglo(.datos, etiquetaDelServidor: nil), "Revisar los datos")
        XCTAssertEqual(AdminEvRiesgoReglas.textoDelArreglo(.mapa, etiquetaDelServidor: nil), "Ver el mapa del recinto")
        XCTAssertEqual(AdminEvRiesgoReglas.textoDelArreglo(.ninguno, etiquetaDelServidor: nil), "")
        XCTAssertEqual(AdminEvRiesgoReglas.textoDelArreglo(.igualarAforo, etiquetaDelServidor: nil), "Igualar el cupo al mapa")
        XCTAssertEqual(AdminEvRiesgoReglas.textoDelArreglo(.igualarAforo, etiquetaDelServidor: "  "), "Igualar el cupo al mapa")
        XCTAssertEqual(AdminEvRiesgoReglas.textoDelArreglo(.igualarAforo, etiquetaDelServidor: "Igualar el aforo"), "Igualar el aforo")
        XCTAssertEqual(AdminEvRiesgoReglas.textoDelArreglo(.horarios, etiquetaDelServidor: "Otro texto"), "Completar los horarios")
    }

    func testSoloLosPuntosEnRojoOAmbarConArregloLlevanBoton() {
        XCTAssertTrue(AdminEvRiesgoReglas.llevaBoton(puntoDePrueba("channels", estado: "blocker")))
        XCTAssertTrue(AdminEvRiesgoReglas.llevaBoton(puntoDePrueba("images", estado: "warning")))
        XCTAssertTrue(AdminEvRiesgoReglas.llevaBoton(puntoDePrueba("capacity", estado: "blocker", accion: "sync_capacity")))
        XCTAssertFalse(AdminEvRiesgoReglas.llevaBoton(puntoDePrueba("channels", estado: "ok")))
        XCTAssertFalse(AdminEvRiesgoReglas.llevaBoton(puntoDePrueba("payments", estado: "blocker")))
    }

    func testLoQueSeDiceAlPublicar() {
        XCTAssertEqual(
            AdminEvRiesgoReglas.textoDePublicado(AdminEvPublicado(butacas: 120, secciones: 8)),
            "120 lugares en 8 secciones ya se pueden vender.")
        XCTAssertEqual(
            AdminEvRiesgoReglas.textoDePublicado(AdminEvPublicado(butacas: 1, secciones: 1)), "1 lugar en 1 sección ya se puede vender.")
        XCTAssertEqual(
            AdminEvRiesgoReglas.textoDePublicado(AdminEvPublicado(butacas: 50, secciones: 0)), "50 lugares ya se pueden vender.")
        XCTAssertEqual(AdminEvRiesgoReglas.textoDePublicado(AdminEvPublicado(butacas: 0, secciones: 0)), "Ya se puede comprar.")
    }

    func testUnEventoQueYaNoEsBorradorLoDiceArriba() {
        XCTAssertNil(AdminEvRiesgoReglas.avisoDelEstado("DRAFT"))
        XCTAssertEqual(AdminEvRiesgoReglas.avisoDelEstado("LIVE"), "Este evento ya está publicado. Esta es la revisión de ahora.")
        XCTAssertEqual(AdminEvRiesgoReglas.avisoDelEstado("CANCELLED"), "Este evento está cancelado: ya no se publica.")
        XCTAssertEqual(AdminEvRiesgoReglas.avisoDelEstado("COMPLETED"), "Este evento ya terminó.")
    }
}

// MARK: Arte

final class AdminEvRiesgoArteTests: XCTestCase {

    func testSoloElCartelYLaFotoPidenImagen() {
        XCTAssertFalse(AdminEvRiesgoUsoDelArte.marca.pideImagen)
        XCTAssertTrue(AdminEvRiesgoUsoDelArte.cartel.pideImagen)
        XCTAssertTrue(AdminEvRiesgoUsoDelArte.foto.pideImagen)
        XCTAssertEqual(AdminEvRiesgoUsoDelArte.allCases.count, 3)
    }

    func testElBotonDiceLoQueVaAHacer() {
        XCTAssertEqual(AdminEvRiesgoUsoDelArte.marca.textoDelBoton(tieneArte: false), "Armar el arte")
        XCTAssertEqual(AdminEvRiesgoUsoDelArte.marca.textoDelBoton(tieneArte: true), "Rehacer el arte")
        XCTAssertEqual(AdminEvRiesgoUsoDelArte.cartel.textoDelBoton(tieneArte: true), "Usar como cartel")
        XCTAssertEqual(AdminEvRiesgoUsoDelArte.foto.textoDelBoton(tieneArte: false), "Armar el arte con esta foto")
    }

    func testLaAyudaAvisaQueReemplazaElArteDeHoy() {
        XCTAssertEqual(
            AdminEvRiesgoUsoDelArte.marca.ayuda(tieneArte: false), "Se arma con el título, la fecha y el recinto del evento.")
        XCTAssertTrue(AdminEvRiesgoUsoDelArte.marca.ayuda(tieneArte: true).hasSuffix("Reemplaza el arte que tiene hoy."))
    }
}

// MARK: Duplicar

final class AdminEvRiesgoDuplicarTests: XCTestCase {

    func testLaCopiaEmpiezaUnaSemanaDespuesDelEvento() {
        XCTAssertEqual(
            AdminEvRiesgoReglas.fechaPropuestaParaLaCopia(inicioLocal: "2027-03-14T20:00", ahoraLocal: "2026-12-20T10:00"),
            "2027-03-21T20:00")
    }

    func testSiEsaFechaYaPasoLaCopiaEmpiezaUnaSemanaDesdeAhora() {
        XCTAssertEqual(
            AdminEvRiesgoReglas.fechaPropuestaParaLaCopia(inicioLocal: "2026-01-10T20:00", ahoraLocal: "2026-12-20T10:00"),
            "2026-12-27T10:00")
    }

    func testSinFechaValidaLaPersonaLaElige() {
        XCTAssertEqual(AdminEvRiesgoReglas.fechaPropuestaParaLaCopia(inicioLocal: "", ahoraLocal: "2026-12-20T10:00"), "")
    }

    func testCadaErrorVaDebajoDeSuCampo() {
        let pasada: String? = AdminEvEdicion.faltaDeDuplicado(inicio: "2026-01-10T20:00", titulo: "Gala", ahoraLocal: "2026-12-20T10:00")
        XCTAssertEqual(AdminEvRiesgoReglas.errorDeLaFechaDeCopia(falta: pasada, inicio: "2026-01-10T20:00"), pasada)
        XCTAssertNil(AdminEvRiesgoReglas.errorDelTituloDeCopia(falta: pasada))

        let corto: String? = AdminEvEdicion.faltaDeDuplicado(inicio: "2027-03-14T20:00", titulo: "ab", ahoraLocal: "2026-12-20T10:00")
        XCTAssertNotNil(corto)
        XCTAssertNil(AdminEvRiesgoReglas.errorDeLaFechaDeCopia(falta: corto, inicio: "2027-03-14T20:00"))
        XCTAssertEqual(AdminEvRiesgoReglas.errorDelTituloDeCopia(falta: corto), corto)

        let sinFecha: String? = AdminEvEdicion.faltaDeDuplicado(inicio: "", titulo: "Gala", ahoraLocal: "2026-12-20T10:00")
        XCTAssertEqual(AdminEvRiesgoReglas.errorDeLaFechaDeCopia(falta: sinFecha, inicio: ""), sinFecha)

        XCTAssertNil(AdminEvRiesgoReglas.errorDeLaFechaDeCopia(falta: nil, inicio: "2027-03-14T20:00"))
        XCTAssertNil(AdminEvRiesgoReglas.errorDelTituloDeCopia(falta: nil))
    }
}

// MARK: Cancelar

final class AdminEvRiesgoCancelarTests: XCTestCase {

    func testLaFirmaCambiaConElMotivoLaCausaYLaJustificacion() {
        let base: String = AdminEvRiesgoReglas.firmaDeCancelacion(motivo: "Se cayó el escenario", imputable: true, justificacion: "")
        XCTAssertEqual(
            base, AdminEvRiesgoReglas.firmaDeCancelacion(motivo: "  Se cayó el escenario ", imputable: true, justificacion: "ignorada"))
        XCTAssertNotEqual(
            base, AdminEvRiesgoReglas.firmaDeCancelacion(motivo: "Se cayó el escenario y la luz", imputable: true, justificacion: ""))
        XCTAssertNotEqual(
            base, AdminEvRiesgoReglas.firmaDeCancelacion(motivo: "Se cayó el escenario", imputable: false, justificacion: "Tormenta fuerte"))
        let ajena: String = AdminEvRiesgoReglas.firmaDeCancelacion(motivo: "Se cayó el escenario", imputable: false, justificacion: "Tormenta fuerte")
        XCTAssertNotEqual(
            ajena, AdminEvRiesgoReglas.firmaDeCancelacion(motivo: "Se cayó el escenario", imputable: false, justificacion: "Permiso negado"))
        XCTAssertNotEqual(
            base, AdminEvRiesgoReglas.firmaDeCancelacion(motivo: "Se cayó el escenario", imputable: nil, justificacion: ""))
    }

    func testConCausaDelOrganizadorNoSeMandaJustificacion() {
        XCTAssertEqual(AdminEvRiesgoReglas.justificacionQueSeManda(imputable: true, justificacion: "Lluvia"), "")
        XCTAssertEqual(AdminEvRiesgoReglas.justificacionQueSeManda(imputable: false, justificacion: "Lluvia"), "Lluvia")
    }

    func testCancelarDeVerdadExigeLaProyeccionVigenteYElNombre() {
        let titulo: String = "Gala de Invierno"
        XCTAssertTrue(AdminEvRiesgoReglas.puedeCancelarDeVerdad(proyeccionVigente: true, escrito: "gala de invierno", titulo: titulo))
        XCTAssertFalse(AdminEvRiesgoReglas.puedeCancelarDeVerdad(proyeccionVigente: false, escrito: "gala de invierno", titulo: titulo))
        XCTAssertFalse(AdminEvRiesgoReglas.puedeCancelarDeVerdad(proyeccionVigente: true, escrito: "Gala", titulo: titulo))
        XCTAssertFalse(AdminEvRiesgoReglas.puedeCancelarDeVerdad(proyeccionVigente: true, escrito: "", titulo: titulo))
        XCTAssertFalse(AdminEvRiesgoReglas.puedeCancelarDeVerdad(proyeccionVigente: true, escrito: "", titulo: ""))
    }

    func testLaConfirmacionFuerteDiceCuantoSeDevuelve() {
        let sin = AdminEvProyeccion(titulo: "Gala", ordenes: 0, aDevolver: 0, bonificacion: 0, total: 0, tasaDeBonificacion: 0)
        XCTAssertEqual(
            AdminEvRiesgoReglas.mensajeDeConfirmacionDeCancelar(sin), "No hay órdenes pagadas: solo se cancela el evento. No se puede deshacer.")

        let con = AdminEvProyeccion(titulo: "Gala", ordenes: 2, aDevolver: 1000, bonificacion: 200, total: 1200, tasaDeBonificacion: 0.2)
        let texto: String = AdminEvRiesgoReglas.mensajeDeConfirmacionDeCancelar(con)
        XCTAssertTrue(texto.contains("2 órdenes"))
        XCTAssertTrue(texto.contains("bonificación"))
        XCTAssertTrue(texto.hasSuffix("No se puede deshacer."))

        let una = AdminEvProyeccion(titulo: "Gala", ordenes: 1, aDevolver: 500, bonificacion: 0, total: 500, tasaDeBonificacion: 0)
        let textoUna: String = AdminEvRiesgoReglas.mensajeDeConfirmacionDeCancelar(una)
        XCTAssertTrue(textoUna.contains("se devuelve 1 orden"))
        XCTAssertFalse(textoUna.contains("bonificación"))
    }

    func testLaBonificacionDiceSuTasa() {
        XCTAssertEqual(AdminEvRiesgoReglas.etiquetaDeLaBonificacion(tasa: 0.2), "Bonificación a compradores (20\u{00A0}%)")
        XCTAssertEqual(AdminEvRiesgoReglas.etiquetaDeLaBonificacion(tasa: 0), "Bonificación a compradores")
    }

    func testLasFallidasSeDicenEnSingularYPlural() {
        XCTAssertEqual(
            AdminEvRiesgoReglas.textoDeLasFallidas(1), "1 orden no se pudo devolver. Revísala en Órdenes y vuelve a intentarlo:")
        XCTAssertEqual(
            AdminEvRiesgoReglas.textoDeLasFallidas(3), "3 órdenes no se pudieron devolver. Revísalas en Órdenes y vuelve a intentarlo:")
    }
}

// MARK: Fallos

final class AdminEvRiesgoFalloTests: XCTestCase {

    func testSoloLoQueNoContestoOFalloDelLadoDelServidorEsDudoso() {
        XCTAssertTrue(AdminEvRiesgoReglas.esIncierto(codigo: 0))
        XCTAssertTrue(AdminEvRiesgoReglas.esIncierto(codigo: 500))
        XCTAssertTrue(AdminEvRiesgoReglas.esIncierto(codigo: 502))
        XCTAssertTrue(AdminEvRiesgoReglas.esIncierto(codigo: 504))
        XCTAssertFalse(AdminEvRiesgoReglas.esIncierto(codigo: 400))
        XCTAssertFalse(AdminEvRiesgoReglas.esIncierto(codigo: 403))
        XCTAssertFalse(AdminEvRiesgoReglas.esIncierto(codigo: 409))
        XCTAssertFalse(AdminEvRiesgoReglas.esIncierto(codigo: 503))
    }

    func testUnFallo403SeExplicaYNoEsDudoso() {
        let fallo: AdminEvRiesgoFallo = AdminEvRiesgoFallo.de(errorApiDePrueba(403), dudaSi: "Revisa antes de repetir.")
        XCTAssertEqual(fallo.clase, AdminEvRiesgoFallo.Clase.sinPermiso)
        XCTAssertFalse(fallo.incierto)
        XCTAssertEqual(fallo.mensaje, "Tu cuenta no puede hacer esto. Solo administración crea y cambia eventos.")
    }

    func testUnFallo401EsLaSesionVencida() {
        let fallo: AdminEvRiesgoFallo = AdminEvRiesgoFallo.de(errorApiDePrueba(401))
        XCTAssertEqual(fallo.clase, AdminEvRiesgoFallo.Clase.sesionVencida)
        XCTAssertEqual(fallo.titulo, "Tu sesión venció")
        XCTAssertFalse(fallo.incierto)
    }

    func testSinSenalEnUnaAccionAvisaQueQuizaYaSeHizo() {
        let fallo: AdminEvRiesgoFallo = AdminEvRiesgoFallo.de(ApiError.sinConexion, dudaSi: "Revisa si ya quedó antes de repetir.")
        XCTAssertEqual(fallo.clase, AdminEvRiesgoFallo.Clase.sinSenal)
        XCTAssertTrue(fallo.incierto)
        XCTAssertTrue(fallo.mensaje.hasSuffix("Revisa si ya quedó antes de repetir."))
    }

    func testUnRechazoClaroNoAgregaLaDuda() {
        let fallo: AdminEvRiesgoFallo = AdminEvRiesgoFallo.de(errorApiDePrueba(400), dudaSi: "Revisa si ya quedó antes de repetir.")
        XCTAssertFalse(fallo.incierto)
        XCTAssertFalse(fallo.mensaje.contains("Revisa si ya quedó"))
    }

    func testSinDudaQueDecirElMensajeEsElDelServidor() {
        let fallo: AdminEvRiesgoFallo = AdminEvRiesgoFallo.de(errorApiDePrueba(504))
        XCTAssertTrue(fallo.incierto)
        XCTAssertEqual(fallo.mensaje, "El servidor tardó demasiado. Revisa tu señal e inténtalo de nuevo.")
    }
}
