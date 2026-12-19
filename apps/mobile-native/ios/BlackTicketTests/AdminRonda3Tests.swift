import XCTest
@testable import BlackTicket

// Ronda 3 del capataz para el Admin (gemela de `AdminDisenoTest.kt` de Android, commit aa8bafa): el acomodo por
// ancho real, los textos y los conteos que se pueden probar sin dibujar la pantalla. Las clases de ancho
// (compacta, media, expandida) ya las prueba `AdaptableTests`: aquí no se repiten.

private func instanteRonda3(_ iso: String) -> Date {
    ISO8601DateFormatter().date(from: iso) ?? Date(timeIntervalSince1970: 0)
}

private func eventoRonda3(_ id: String, _ inicia: String?, estado: String = "SCHEDULED") -> AdminEvento {
    AdminEvento(
        id: id, titulo: "Evento \(id)", estado: estado, inicia: inicia, termina: nil,
        recinto: nil, ciudad: nil, aforo: nil, ordenesRegistradas: nil)
}

private let nbsp = "\u{00A0}"

// MARK: Disposición por ancho real

final class AdminDisposicionTests: XCTestCase {

    func testElRielEmpiezaEn600PuntosAunqueElAparatoSeaUnTelefono() {
        XCTAssertFalse(AdminDisposicion.usaRiel(ancho: 390))
        XCTAssertFalse(AdminDisposicion.usaRiel(ancho: 599))
        XCTAssertTrue(AdminDisposicion.usaRiel(ancho: 600))
        // Teléfono acostado (844 x 390): ya pasa de 600 pt y lleva riel.
        XCTAssertTrue(AdminDisposicion.usaRiel(ancho: 844))
        XCTAssertTrue(AdminDisposicion.usaRiel(ancho: 1180))
    }

    func testListaYDetalleJuntosSoloEnEventosYConAnchoYAltoDeSobra() {
        XCTAssertTrue(AdminDisposicion.usaDosPaneles(ancho: 1180, alto: 800, enEventos: true))
        XCTAssertTrue(AdminDisposicion.usaDosPaneles(ancho: 840, alto: 480, enEventos: true))
        // Otras pestañas: una sola columna centrada.
        XCTAssertFalse(AdminDisposicion.usaDosPaneles(ancho: 1180, alto: 800, enEventos: false))
        // Ronda 8 (ADM-R6-03, cambio a propósito): el iPad vertical (744 a 834 pt) YA reparte lista y detalle, porque la hoja de alto
        // completo quedaba con la mitad vacía. Antes de 744 pt (teléfonos) sigue una sola columna.
        XCTAssertTrue(AdminDisposicion.usaDosPaneles(ancho: 839, alto: 1200, enEventos: true))
        XCTAssertTrue(AdminDisposicion.usaDosPaneles(ancho: 768, alto: 1024, enEventos: true))
        XCTAssertTrue(AdminDisposicion.usaDosPaneles(ancho: 744, alto: 1133, enEventos: true))
        XCTAssertFalse(AdminDisposicion.usaDosPaneles(ancho: 743, alto: 1133, enEventos: true))
        XCTAssertFalse(AdminDisposicion.usaDosPaneles(ancho: 430, alto: 932, enEventos: true))
        // Teléfono acostado (844 x 390): el alto no alcanza para dos paneles.
        XCTAssertFalse(AdminDisposicion.usaDosPaneles(ancho: 844, alto: 390, enEventos: true))
        XCTAssertFalse(AdminDisposicion.usaDosPaneles(ancho: 1180, alto: 479, enEventos: true))
    }

    func testLasTarjetasVanEnDosColumnasDesde600PuntosUtiles() {
        XCTAssertEqual(AdminDisposicion.columnasDeTarjetas(anchoUtil: 358), 1)
        XCTAssertEqual(AdminDisposicion.columnasDeTarjetas(anchoUtil: 599), 1)
        XCTAssertEqual(AdminDisposicion.columnasDeTarjetas(anchoUtil: 600), 2)
        XCTAssertEqual(AdminDisposicion.columnasDeTarjetas(anchoUtil: 688), 2)
    }

    func testLaLetraDeLaBarraNoPasaDe1Punto3() {
        XCTAssertEqual(AdminDisposicion.escalaDeLetraEnBarra(1.0), 1.0, accuracy: 0.0001)
        XCTAssertEqual(AdminDisposicion.escalaDeLetraEnBarra(1.3), 1.3, accuracy: 0.0001)
        XCTAssertEqual(AdminDisposicion.escalaDeLetraEnBarra(2.0), 1.3, accuracy: 0.0001)
        XCTAssertEqual(AdminDisposicion.escalaDeLetraEnBarra(0.85), 0.85, accuracy: 0.0001)
    }

    func testConLetraNormalYAnchoDeSobraElPorcentajeVaALaDerecha() {
        XCTAssertFalse(AdminDisposicion.tarjetaApilada(escalaDeLetra: 1.0, anchoTarjeta: 360))
        XCTAssertFalse(AdminDisposicion.tarjetaApilada(escalaDeLetra: 1.15, anchoTarjeta: 340))
    }

    func testConLetraGrandeElPorcentajeBajaParaDejarleElSitioAlTitulo() {
        XCTAssertTrue(AdminDisposicion.tarjetaApilada(escalaDeLetra: 1.3, anchoTarjeta: 411))
        XCTAssertTrue(AdminDisposicion.tarjetaApilada(escalaDeLetra: 2.0, anchoTarjeta: 411))
    }

    func testUnaTarjetaAngostaTambienSeApila() {
        // Un panel de tableta o un teléfono chico: aunque la letra sea normal, el título manda.
        XCTAssertTrue(AdminDisposicion.tarjetaApilada(escalaDeLetra: 1.0, anchoTarjeta: 300))
    }
}

// MARK: Etiqueta de cada evento

final class AdminEtiquetaDeEventoTests: XCTestCase {

    private func etiqueta(
        _ estado: String, vendidos: Int, capacidad: Int, riesgo: AdminNivelRiesgo?, esperado: Double?
    ) -> AdminEtiquetaEvento? {
        AdminEtiquetaDeEvento.para(
            estado: estado, vendidos: vendidos, capacidad: capacidad, riesgo: riesgo, esperado: esperado)
    }

    func testUnBorradorDiceBorradorAunqueTengaRitmo() {
        let e = etiqueta("DRAFT", vendidos: 0, capacidad: 100, riesgo: .alCorriente, esperado: 0.2)
        XCTAssertEqual(e?.texto, "Borrador")
        XCTAssertEqual(e?.esDeRiesgo, false)
    }

    func testUnEventoLleno100PorCientoDiceAgotado() {
        let e = etiqueta("SCHEDULED", vendidos: 100, capacidad: 100, riesgo: .alCorriente, esperado: 0.6)
        XCTAssertEqual(e?.texto, "Agotado")
        XCTAssertEqual(e?.tono, AdminTono.exito)
    }

    func testDiezPuntosPorDelanteDelRitmoDiceAdelantado() {
        let e = etiqueta("SCHEDULED", vendidos: 80, capacidad: 100, riesgo: .alCorriente, esperado: 0.5)
        XCTAssertEqual(e?.texto, "Adelantado")
        XCTAssertEqual(e?.tono, AdminTono.exito)
        XCTAssertEqual(e?.esDeRiesgo, false)
    }

    func testAlRitmoJustoSeQuedaConLaPalabraDelSemaforo() {
        let e = etiqueta("SCHEDULED", vendidos: 52, capacidad: 100, riesgo: .alCorriente, esperado: 0.5)
        XCTAssertEqual(e?.texto, AdminNivelRiesgo.alCorriente.etiquetaCorta)
        XCTAssertEqual(e?.esDeRiesgo, true)
    }

    func testUnAtrasadoNoSePintaDeVerdeNiDiceAdelantado() {
        let e = etiqueta("SCHEDULED", vendidos: 30, capacidad: 100, riesgo: .enRiesgo, esperado: 0.6)
        XCTAssertEqual(e?.texto, AdminNivelRiesgo.enRiesgo.etiquetaCorta)
        XCTAssertNotEqual(e?.texto, "Adelantado")
        XCTAssertNotEqual(e?.tono, AdminTono.exito)
        XCTAssertEqual(e?.esDeRiesgo, true)
    }

    func testUnEventoTerminadoDiceTerminado() {
        let e = etiqueta("COMPLETED", vendidos: 50, capacidad: 100, riesgo: nil, esperado: nil)
        XCTAssertEqual(e?.texto, "Terminado")
        let cancelado = etiqueta("CANCELLED", vendidos: 50, capacidad: 100, riesgo: .critico, esperado: 0.9)
        XCTAssertEqual(cancelado?.texto, "Cancelado")
    }

    func testUnEventoALaVentaSinRitmoNoLlevaEtiqueta() {
        XCTAssertNil(etiqueta("SCHEDULED", vendidos: 10, capacidad: 100, riesgo: nil, esperado: nil))
    }

    func testUnEventoEnCursoSinRitmoDiceEnCurso() {
        XCTAssertEqual(etiqueta("LIVE", vendidos: 10, capacidad: 100, riesgo: nil, esperado: nil)?.texto, "En curso")
    }

    func testLaTarjetaDeLaListaSinFichaSoloSabeElEstado() {
        let borrador = eventoRonda3("a", "2026-12-20T02:00:00.000Z", estado: "DRAFT")
        XCTAssertEqual(AdminEtiquetaDeEvento.para(evento: borrador, ficha: nil)?.texto, "Borrador")
        let aLaVenta = eventoRonda3("b", "2026-12-20T02:00:00.000Z")
        XCTAssertNil(AdminEtiquetaDeEvento.para(evento: aLaVenta, ficha: nil))
    }
}

// MARK: Eventos agrupados

final class AdminAgrupacionTests: XCTestCase {

    private let ahora = instanteRonda3("2026-12-13T18:00:00Z")  // 12:00 en México

    func testConPocosEventosNoSeAgrupa() {
        let lista = [eventoRonda3("a", "2026-12-20T02:00:00.000Z"), eventoRonda3("b", "2027-02-01T02:00:00.000Z")]
        let grupos = AdminAgrupacion.agruparProximos(lista, ahora: ahora)
        XCTAssertEqual(grupos.count, 1)
        XCTAssertEqual(grupos.first?.titulo, "Próximos")
        XCTAssertEqual(grupos.first?.eventos.count, 2)
    }

    func testConMuchosEventosVanLosSieteDiasYUnGrupoPorMes() {
        let lista = [
            eventoRonda3("hoy", "2026-12-14T02:00:00.000Z"),  // hoy 20:00
            eventoRonda3("en3", "2026-12-17T02:00:00.000Z"),  // en 3 días
            eventoRonda3("en10", "2026-12-24T02:00:00.000Z"),  // 23 de diciembre
            eventoRonda3("en12", "2026-12-26T02:00:00.000Z"),
            eventoRonda3("ene1", "2027-01-10T02:00:00.000Z"),
            eventoRonda3("ene2", "2027-01-20T02:00:00.000Z"),
            eventoRonda3("feb", "2027-02-10T02:00:00.000Z"),
        ]
        let grupos = AdminAgrupacion.agruparProximos(lista, ahora: ahora)
        let titulos = grupos.map { (g: AdminGrupoEventos) -> String in g.titulo }
        XCTAssertEqual(titulos, ["Próximos 7 días", "Diciembre 2026", "Enero 2027", "Febrero 2027"])
        XCTAssertEqual(grupos[0].eventos.map { (e: AdminEvento) -> String in e.id }, ["hoy", "en3"])
        XCTAssertEqual(grupos[1].eventos.map { (e: AdminEvento) -> String in e.id }, ["en10", "en12"])
        var total = 0
        for grupo in grupos { total += grupo.eventos.count }
        XCTAssertEqual(total, 7)
    }

    /// Las líneas de la lista llevan identificadores propios y distintos (antes la posición se repetía en cada grupo y
    /// `LazyVStack` dejaba los meses vacíos o con tarjetas de otro grupo), y no se pierde ni se repite ningún evento.
    func testLasLineasDeLaListaTienenIdentificadoresUnicosYTodosLosEventos() {
        let lista = [
            eventoRonda3("hoy", "2026-12-14T02:00:00.000Z"),
            eventoRonda3("en3", "2026-12-17T02:00:00.000Z"),
            eventoRonda3("en10", "2026-12-24T02:00:00.000Z"),
            eventoRonda3("en12", "2026-12-26T02:00:00.000Z"),
            eventoRonda3("ene1", "2027-01-10T02:00:00.000Z"),
            eventoRonda3("ene2", "2027-01-20T02:00:00.000Z"),
            eventoRonda3("feb", "2027-02-10T02:00:00.000Z"),
        ]
        let grupos = AdminAgrupacion.agruparProximos(lista, ahora: ahora)
        for columnas in 1...3 {
            let lineas = AdminLineaEventos.armar(grupos: grupos, columnas: columnas)
            let ids = lineas.map { (l: AdminLineaEventos) -> String in l.id }
            XCTAssertEqual(Set(ids).count, ids.count, "Identificadores repetidos con \(columnas) columnas: \(ids)")
            var vistos: [String] = []
            var encabezados: [String] = []
            for linea in lineas {
                switch linea {
                case .encabezado(let titulo): encabezados.append(titulo)
                case .fila(_, let eventos): vistos += eventos.map { (e: AdminEvento) -> String in e.id }
                }
            }
            XCTAssertEqual(vistos, lista.map { (e: AdminEvento) -> String in e.id }, "Con \(columnas) columnas")
            XCTAssertEqual(encabezados, ["Próximos 7 días", "Diciembre 2026", "Enero 2027", "Febrero 2027"])
        }
        // Con dos columnas: 4 encabezados y una fila por grupo (la semana, diciembre y enero traen dos; febrero uno).
        let dos = AdminLineaEventos.armar(grupos: grupos, columnas: 2)
        XCTAssertEqual(dos.count, 4 + 4)
    }

    func testUnaListaCortaNoLlevaEncabezado() {
        let lista = [eventoRonda3("a", "2026-12-20T02:00:00.000Z"), eventoRonda3("b", "2027-02-01T02:00:00.000Z")]
        let lineas = AdminLineaEventos.armar(grupos: AdminAgrupacion.agruparProximos(lista, ahora: ahora), columnas: 1)
        XCTAssertEqual(lineas.count, 2)
        for linea in lineas {
            if case .encabezado = linea { XCTFail("No debe haber encabezado") }
        }
    }

    func testLosEventosSinFechaVanAlFinalYNoSePierden() {
        var lista: [AdminEvento] = []
        for i in 1...6 {
            lista.append(eventoRonda3("e\(i)", "2027-03-0\(i)T02:00:00.000Z"))
        }
        lista.append(eventoRonda3("sin", nil))
        let grupos = AdminAgrupacion.agruparProximos(lista, ahora: ahora)
        XCTAssertEqual(grupos.last?.titulo, "Sin fecha")
        XCTAssertEqual(grupos.last?.eventos.map { (e: AdminEvento) -> String in e.id }, ["sin"])
        var total = 0
        for grupo in grupos { total += grupo.eventos.count }
        XCTAssertEqual(total, 7)
    }

    func testSinEventosNoHayGrupos() {
        XCTAssertTrue(AdminAgrupacion.agruparProximos([], ahora: ahora).isEmpty)
    }

    func testElMesSeEscribeConMayuscula() {
        XCTAssertEqual(AdminAgrupacion.mesYAnio("2026-12-15T18:00:00.000Z"), "Diciembre 2026")
        XCTAssertEqual(AdminAgrupacion.mesYAnio(nil), "")
    }
}

// MARK: Secciones del detalle del evento

final class AdminSeccionesEventoTests: XCTestCase {

    private let secciones = [1, 2, 3, 4]

    private func visibles(_ pares: [(Int, Int)]) -> [AdminSeccionVisible] {
        pares.map { (par: (Int, Int)) -> AdminSeccionVisible in
            AdminSeccionVisible(indice: par.0, desfase: par.1)
        }
    }

    private func activa(_ pares: [(Int, Int)]) -> Int {
        AdminSeccionesEvento.activa(indices: secciones, visibles: visibles(pares), umbral: 60)
    }

    func testArribaDelTodoSePrendeLaPrimeraSeccion() {
        XCTAssertEqual(activa([(0, 0), (1, 300), (2, 900)]), 0)
        XCTAssertEqual(activa([]), 0)
    }

    func testSePrendeLaUltimaSeccionQueYaLlegoArriba() {
        // Resumen salió por arriba; Zonas está a 50 puntos del borde: ya es la activa.
        XCTAssertEqual(activa([(1, -400), (2, 50), (3, 700)]), 1)
        // Dentro de una sección larga (su inicio ya pasó) sigue activa.
        XCTAssertEqual(activa([(2, -300), (3, 500)]), 1)
        // La siguiente todavía no llega arriba: no se adelanta.
        XCTAssertEqual(activa([(2, 0), (3, 400)]), 1)
    }

    func testLasSeccionesCortasDelFinalSePuedenPrender() {
        XCTAssertEqual(activa([(4, 0)]), 3)
        XCTAssertEqual(activa([(3, -10), (4, 300)]), 2)
    }

    func testSiUnaSeccionYaPasoPorArribaSinVerseCuentaComoPasada() {
        // Solo se ve Dinero (lugar 4) con desfase grande: lo que quedó arriba es Días.
        XCTAssertEqual(activa([(4, 800)]), 2)
    }

    func testElHuecoDelFinalDejaSubirLaUltimaSeccionHastaElBordeDeArriba() {
        XCTAssertEqual(
            AdminSeccionesEvento.huecoFinal(alturaVista: 1000, alturaUltima: 300, relleno: 48), 652, accuracy: 0.001)
        XCTAssertEqual(
            AdminSeccionesEvento.huecoFinal(alturaVista: 400, alturaUltima: 600, relleno: 48), 0, accuracy: 0.001)
    }

    func testLosChipsSonLasSeccionesQueSeDibujan() {
        let todas = AdminSeccionesEvento.visibles(hayZonas: true, hayDias: true, sinOrdenes: false, conDinero: true)
        XCTAssertEqual(todas, [.resumen, .zonas, .dias, .dinero])
        // Sin órdenes no hay «Días»: no hay nada que contar por día.
        let sinOrdenes = AdminSeccionesEvento.visibles(hayZonas: true, hayDias: true, sinOrdenes: true, conDinero: true)
        XCTAssertEqual(sinOrdenes, [.resumen, .zonas, .dinero])
        let sinZonas = AdminSeccionesEvento.visibles(hayZonas: false, hayDias: false, sinOrdenes: false, conDinero: false)
        XCTAssertEqual(sinZonas, [.resumen])
    }

    func testLosTitulosDeLosChips() {
        let titulos = AdminSeccionEvento.allCases.map { (s: AdminSeccionEvento) -> String in s.titulo }
        XCTAssertEqual(titulos, ["Resumen", "Zonas", "Días", "Dinero"])
    }
}

// MARK: Órdenes

final class AdminOrdenesTextoTests: XCTestCase {

    func testUnaOrdenSinPartidasNoDiceCeroBoletos() {
        XCTAssertNil(AdminOrdenesTexto.boletos(0))
        XCTAssertEqual(AdminOrdenesTexto.boletos(1), "1 boleto")
        XCTAssertEqual(AdminOrdenesTexto.boletos(3), "3 boletos")
    }

    func testUnaBusquedaSinResultadosDiceQueNoSeEncontroEseTexto() {
        let mensaje = AdminOrdenesTexto.mensajeVacias(AdminOrdenesConsulta(texto: "demo"))
        XCTAssertEqual(mensaje.titulo, "Nada con «demo»")
        XCTAssertFalse(mensaje.detalle.contains("filtros"))
        XCTAssertTrue(mensaje.detalle.contains("folio"))
    }

    func testUnaBusquedaConOtrosFiltrosSugiereQuitarlos() {
        let mensaje = AdminOrdenesTexto.mensajeVacias(AdminOrdenesConsulta(texto: "ana", filtro: .pendientes))
        XCTAssertEqual(mensaje.titulo, "Nada con «ana»")
        XCTAssertTrue(mensaje.detalle.contains("quita alguno"))
    }

    func testUnaBusquedaConFechaSugiereCambiarla() {
        let mensaje = AdminOrdenesTexto.mensajeVacias(AdminOrdenesConsulta(texto: "ana", rango: .hoy))
        XCTAssertTrue(mensaje.detalle.contains("fecha"))
        XCTAssertFalse(mensaje.detalle.contains("quita alguno"))
    }

    func testSinFiltrosNiTextoDiceQueTodaviaNoHayOrdenes() {
        XCTAssertEqual(AdminOrdenesTexto.mensajeVacias(AdminOrdenesConsulta()).titulo, "Todavía no hay órdenes")
        XCTAssertEqual(
            AdminOrdenesTexto.mensajeVacias(AdminOrdenesConsulta(filtro: .pendientes)).titulo, "No hay órdenes así")
    }
}

// MARK: Hoy y dinero

final class AdminHoyYDineroTextoTests: XCTestCase {

    func testSinVentasNiOrdenesNiBarrasLaTarjetaEsCompacta() {
        XCTAssertTrue(AdminHoyTexto.sinVentasHoy(ventas: 0, ordenes: 0, hayVentasEnLaGrafica: false))
        XCTAssertFalse(AdminHoyTexto.sinVentasHoy(ventas: 150, ordenes: 1, hayVentasEnLaGrafica: true))
        XCTAssertFalse(AdminHoyTexto.sinVentasHoy(ventas: 0, ordenes: 2, hayVentasEnLaGrafica: false))
        XCTAssertFalse(AdminHoyTexto.sinVentasHoy(ventas: 0, ordenes: 0, hayVentasEnLaGrafica: true))
    }

    func testLaFraseDeSinVentasNoRepiteCeros() {
        XCTAssertFalse(AdminHoyTexto.lineaSinVentas.contains("0 "))
        XCTAssertTrue(AdminHoyTexto.lineaSinVentas.hasPrefix("Todavía no hay ventas hoy"))
    }

    func testLaAlertaPegaLosNumerosASuSimboloYNoDejaPorcientoSolo() {
        let t = AdminHoyTexto.textoDeAlerta(real: 67, esperado: 80, otras: 2)
        XCTAssertEqual(
            t.replacingOccurrences(of: nbsp, with: " "),
            "Lleva 67 % vendido y por la fecha debería ir en 80 %. Y 2 más van igual.")
        XCTAssertTrue(t.contains("67\(nbsp)%"))
        XCTAssertTrue(t.contains("80\(nbsp)%"))
        XCTAssertFalse(AdminHoyTexto.textoDeAlerta(real: 67, esperado: 80, otras: 0).contains("Y 0"))
    }

    func testElDineroSinOrdenesSeDiceUnaSolaVezYSinAdivinarElMotivo() {
        XCTAssertFalse(AdminDineroTexto.sinOrdenes.contains("cortesías"))
        XCTAssertTrue(AdminDineroTexto.sinOrdenes.contains("No hay órdenes ligadas"))
        XCTAssertTrue(AdminDineroTexto.sinCobros.contains("Todavía no se cobra"))
    }
}

// MARK: Texto sin cortes feos

final class AdminTextoSinCortesTests: XCTestCase {

    func testLaFechaSoloSePuedePartirEntreTrozosYNuncaDejaDiasHuerfano() {
        let t = AdminTextoSinCortes.unirSinPartir(["dom 13 dic", "20:00", "en 5 días"])
        // Los únicos espacios que dejan partir el renglón son los de después de cada «·»: cada trozo viaja entero.
        XCTAssertEqual(
            t.components(separatedBy: " "),
            ["dom\(nbsp)13\(nbsp)dic\(nbsp)·", "20:00\(nbsp)·", "en\(nbsp)5\(nbsp)días"])
    }

    func testLaFechaYCuandoDeUnEventoNoSePartePorDentroDeUnTrozo() {
        let ahora = instanteRonda3("2026-12-13T18:00:00Z")
        let t = AdminTextoSinCortes.fechaYCuando("2026-12-20T02:00:00.000Z", ahora: ahora)
        let partes = t.components(separatedBy: " ")
        for parte in partes.dropLast() {
            XCTAssertTrue(parte.hasSuffix("·"), "Un renglón se partiría dentro de un trozo: \(t)")
        }
    }

    func testLaUltimaPalabraSePegaALaAnteriorParaQueUnNumeroNoQuedeSolo() {
        let t = AdminTextoSinCortes.sinHuerfano("Residencia Drama — Función 2")
        XCTAssertTrue(t.hasSuffix("\(nbsp)2"), t)
        XCTAssertEqual(AdminTextoSinCortes.sinHuerfano(" Uno "), "Uno")
    }

    func testLasSedesLargasSiPuedenPartirsePorSusEspacios() {
        let t = AdminTextoSinCortes.unirLugares(["Arena Monterrey", "Monterrey"])
        XCTAssertTrue(t.contains("Arena Monterrey"), t)
        XCTAssertEqual(AdminTextoSinCortes.lugar(recinto: nil, ciudad: "CDMX"), "CDMX")
        XCTAssertEqual(AdminTextoSinCortes.lugar(recinto: nil, ciudad: nil), "")
    }
}

// MARK: Sesión vencida

final class AdminSesionVencidaTests: XCTestCase {

    func testSoloUn401EsSesionVencida() {
        XCTAssertTrue(AdminErrores.esSesionVencida(ApiError.desde(codigo: 401, cuerpo: nil)))
        XCTAssertFalse(AdminErrores.esSesionVencida(ApiError.desde(codigo: 403, cuerpo: nil)))
        XCTAssertFalse(AdminErrores.esSesionVencida(ApiError.sinConexion))
        XCTAssertFalse(AdminErrores.esSesionVencida(NSError(domain: "prueba", code: 401)))
    }

    func testLaPantallaDiceSesionVencidaYNoUnErrorTecnico() {
        var p = AdminPantallaEstado<Int>()
        p.empezar()
        p.fallo(ApiError.desde(codigo: 401, cuerpo: nil))
        XCTAssertTrue(p.sesionVencida)
        XCTAssertFalse(p.sinPermiso)
        XCTAssertNil(p.aviso)
        XCTAssertNil(p.valor)
    }

    func testConDatosALaVistaUn401NoLosBorraNiPoneAviso() {
        var p = AdminPantallaEstado<Int>()
        p.exito(5)
        p.fallo(ApiError.desde(codigo: 401, cuerpo: nil))
        XCTAssertTrue(p.sesionVencida)
        XCTAssertEqual(p.valor, 5)
        XCTAssertNil(p.aviso)
        // Si la sesión se renueva y la pantalla vuelve a cargar, el letrero se quita.
        p.exito(6)
        XCTAssertFalse(p.sesionVencida)
        XCTAssertEqual(p.valor, 6)
    }

    func testOtroFalloQuitaElLetreroDeSesionVencida() {
        var p = AdminPantallaEstado<Int>()
        p.fallo(ApiError.desde(codigo: 401, cuerpo: nil))
        XCTAssertTrue(p.sesionVencida)
        p.fallo(ApiError.sinConexion)
        XCTAssertFalse(p.sesionVencida)
        var q = AdminPantallaEstado<Int>()
        q.fallo(ApiError.desde(codigo: 401, cuerpo: nil))
        q.fallo(ApiError.desde(codigo: 403, cuerpo: nil))
        XCTAssertFalse(q.sesionVencida)
        XCTAssertTrue(q.sinPermiso)
    }

    func testLasFrasesDeLaSesionVencidaNoSonTecnicas() {
        XCTAssertEqual(AdminErrores.tituloSesionVencida, "Tu sesión venció")
        XCTAssertTrue(AdminErrores.detalleSesionVencida.contains("volver a entrar"))
    }
}
