import XCTest
@testable import BlackTicket

// Ronda 5 de la PUERTA (capataz R3 iOS, PU3-01..PU3-16): el número «dentro» con la cola local, formatos de texto, cierre
// del veredicto, franja de claves y aviso al cerrar sesión. Reglas puras: nada aquí toca la interfaz ni el reloj.

private let zonaR5 = TimeZone(secondsFromGMT: -6 * 3600) ?? .current

private func marcaR5(_ anio: Int, _ mes: Int, _ dia: Int, _ hora: Int, _ minuto: Int) -> Int64 {
    var calendario = Calendar(identifier: .gregorian)
    calendario.timeZone = zonaR5
    let fecha = calendario.date(from: DateComponents(year: anio, month: mes, day: dia, hour: hora, minute: minuto))
    return Int64((fecha?.timeIntervalSince1970 ?? 0) * 1000)
}

private func escaneoR5(_ ms: Int64, _ modo: ModoPuerta) -> EscaneoLocal {
    EscaneoLocal(ms: ms, ticketId: "t\(ms)", modo: modo)
}

private func enVivoConMinutos(_ minutos: [Int]) throws -> PuertaEnVivo {
    let lista = minutos.map { (n: Int) -> String in String(n) }.joined(separator: ",")
    let json = """
    {"eventId":"evt_1","admitted":4,"expected":500,"remaining":496,"insideNow":4,"exited":0,
     "lastTenMinutes":0,"perMinute":[\(lista)],"byGate":[],"at":"2026-12-12T03:00:00.000Z"}
    """
    return try JSONDecoder().decode(PuertaEnVivo.self, from: Data(json.utf8))
}

final class PuertaRonda5Tests: XCTestCase {

    // MARK: PU3-01 · «Dentro» = servidor + cola local

    func testContarSeparaEntradasYSalidasDeLaCola() {
        let cola = [
            escaneoR5(1, .entrada), escaneoR5(2, .entrada), escaneoR5(3, .salida), escaneoR5(4, .entrada),
        ]
        let conteo = ContadorDentro.contar(cola)
        XCTAssertEqual(conteo.entradas, 3)
        XCTAssertEqual(conteo.salidas, 1)
        XCTAssertEqual(conteo.total, 4)
    }

    func testContarUnaColaVaciaEsVacio() {
        XCTAssertEqual(ContadorDentro.contar([]), ConteoDeCola.vacio)
        XCTAssertEqual(ConteoDeCola.vacio.total, 0)
    }

    func testCombinarSumaEntradasPendientesYRestaSalidasPendientes() {
        XCTAssertEqual(ContadorDentro.combinar(servidor: 5, pendientesEntrada: 2, pendientesSalida: 0), 7)
        XCTAssertEqual(ContadorDentro.combinar(servidor: 5, pendientesEntrada: 0, pendientesSalida: 2), 3)
        XCTAssertEqual(ContadorDentro.combinar(servidor: 5, pendientesEntrada: 3, pendientesSalida: 1), 7)
    }

    func testCombinarNuncaBajaDeCero() {
        XCTAssertEqual(ContadorDentro.combinar(servidor: 1, pendientesEntrada: 0, pendientesSalida: 4), 0)
        XCTAssertEqual(ContadorDentro.combinar(servidor: 0, pendientesEntrada: 0, pendientesSalida: 1), 0)
        // Una cuenta negativa que llegara de la cola no resta ni suma de más.
        XCTAssertEqual(ContadorDentro.combinar(servidor: 4, pendientesEntrada: -3, pendientesSalida: -2), 4)
    }

    func testElAjusteDeLaDemostracionSeSumaYNoBajaDeCero() {
        XCTAssertEqual(ContadorDentro.combinar(servidor: 4, pendientesEntrada: 0, pendientesSalida: 0, ajusteDeDemo: 2), 6)
        XCTAssertEqual(ContadorDentro.combinar(servidor: 1, pendientesEntrada: 0, pendientesSalida: 0, ajusteDeDemo: -5), 0)
    }

    func testSinColaYSinCambiosElServidorMandaYElNumeroPuedeBajar() {
        // Salidas reales de otras puertas: sin cola local la cuenta del servidor se respeta aunque baje.
        let nuevo = ContadorDentro.aplicar(
            servidor: 3, previo: 5, pendientesEntrada: 0, pendientesSalida: 0, desfasada: false
        )
        XCTAssertEqual(nuevo, 3)
    }

    func testConColaPendienteElServidorNoSobrescribeLoDeEsteTelefono() {
        // El servidor aún dice 5; este teléfono dejó pasar a 2 sin señal: se ve 7, no 5.
        let nuevo = ContadorDentro.aplicar(
            servidor: 5, previo: 7, pendientesEntrada: 2, pendientesSalida: 0, desfasada: false
        )
        XCTAssertEqual(nuevo, 7)
    }

    func testEscanearSinRedYReconectarNoHaceBajarElNumero() {
        // 1. El servidor dice 5.
        var visto = ContadorDentro.aplicar(
            servidor: 5, previo: nil, pendientesEntrada: 0, pendientesSalida: 0, desfasada: false
        )
        XCTAssertEqual(visto, 5)
        // 2. Sin señal entra una persona: el número sube al instante y la cola guarda la entrada.
        visto = ContadorDentro.tras(pase: .entrada, actual: visto)
        var cola = ContadorDentro.contar([escaneoR5(10, .entrada)])
        XCTAssertEqual(visto, 6)
        // 3. Vuelve la red y llega una lectura vieja (5): salió antes del pase, así que se descarta.
        let alPedir = MomentoDeLectura(generacion: 0, sincronizando: false)
        let alLlegar = MomentoDeLectura(generacion: 1, sincronizando: false)
        XCTAssertTrue(ContadorDentro.esDesfasada(alPedir: alPedir, alLlegar: alLlegar, colaLeida: true))
        visto = ContadorDentro.aplicar(
            servidor: 5, previo: visto, pendientesEntrada: cola.entradas, pendientesSalida: cola.salidas, desfasada: true
        )
        XCTAssertEqual(visto, 6)
        // 4. Una lectura NUEVA (sin pases en medio) pero con la cola aún sin enviar: 5 + 1 pendiente = 6, no 5.
        let nueva = MomentoDeLectura(generacion: 1, sincronizando: false)
        XCTAssertFalse(ContadorDentro.esDesfasada(alPedir: nueva, alLlegar: nueva, colaLeida: true))
        visto = ContadorDentro.aplicar(
            servidor: 5, previo: visto, pendientesEntrada: cola.entradas, pendientesSalida: cola.salidas, desfasada: false
        )
        XCTAssertEqual(visto, 6)
        // 5. Se envía la cola y el servidor ya cuenta 6: la cola queda vacía y el número sigue en 6.
        cola = .vacio
        visto = ContadorDentro.aplicar(
            servidor: 6, previo: visto, pendientesEntrada: cola.entradas, pendientesSalida: cola.salidas, desfasada: false
        )
        XCTAssertEqual(visto, 6)
    }

    func testUnaSalidaPendienteBajaElNumeroUnaSolaVez() {
        var visto = ContadorDentro.tras(pase: .salida, actual: 5)
        XCTAssertEqual(visto, 4)
        let cola = ContadorDentro.contar([escaneoR5(11, .salida)])
        visto = ContadorDentro.aplicar(
            servidor: 5, previo: visto, pendientesEntrada: cola.entradas, pendientesSalida: cola.salidas, desfasada: false
        )
        XCTAssertEqual(visto, 4)
    }

    func testUnaLecturaDesfasadaConservaElNumeroQueYaSeVe() {
        let nuevo = ContadorDentro.aplicar(
            servidor: 2, previo: 9, pendientesEntrada: 0, pendientesSalida: 0, desfasada: true
        )
        XCTAssertEqual(nuevo, 9)
    }

    func testUnaLecturaDesfasadaSinNumeroPrevioSeUsaIgual() {
        let nuevo = ContadorDentro.aplicar(
            servidor: 4, previo: nil, pendientesEntrada: 1, pendientesSalida: 0, desfasada: true
        )
        XCTAssertEqual(nuevo, 5)
    }

    func testSinDatoDelServidorSeConservaLoPrevio() {
        XCTAssertEqual(
            ContadorDentro.aplicar(servidor: nil, previo: 8, pendientesEntrada: 1, pendientesSalida: 0, desfasada: false), 8
        )
        XCTAssertNil(
            ContadorDentro.aplicar(servidor: nil, previo: nil, pendientesEntrada: 0, pendientesSalida: 0, desfasada: false)
        )
    }

    func testCuandoUnaLecturaEstaDesfasada() {
        let quieto = MomentoDeLectura(generacion: 3, sincronizando: false)
        XCTAssertFalse(ContadorDentro.esDesfasada(alPedir: quieto, alLlegar: quieto, colaLeida: true))
        // Pasó algo de este teléfono mientras viajaba.
        XCTAssertTrue(ContadorDentro.esDesfasada(
            alPedir: quieto, alLlegar: MomentoDeLectura(generacion: 4, sincronizando: false), colaLeida: true))
        // Se estaba enviando la cola al pedir o al llegar.
        let enviando = MomentoDeLectura(generacion: 3, sincronizando: true)
        XCTAssertTrue(ContadorDentro.esDesfasada(alPedir: enviando, alLlegar: quieto, colaLeida: true))
        XCTAssertTrue(ContadorDentro.esDesfasada(alPedir: quieto, alLlegar: enviando, colaLeida: true))
        // Aún no se sabe qué hay en la cola del disco.
        XCTAssertTrue(ContadorDentro.esDesfasada(alPedir: quieto, alLlegar: quieto, colaLeida: false))
    }

    func testUnPaseMueveElNumeroAlInstante() {
        XCTAssertEqual(ContadorDentro.tras(pase: .entrada, actual: 5), 6)
        XCTAssertEqual(ContadorDentro.tras(pase: .reingreso, actual: 5), 6)
        XCTAssertEqual(ContadorDentro.tras(pase: .salida, actual: 5), 4)
        XCTAssertEqual(ContadorDentro.tras(pase: .salida, actual: 0), 0)
        XCTAssertNil(ContadorDentro.tras(pase: .entrada, actual: nil))
    }

    func testElNumeroSoloBajaConSalidasRealesDeOtraPuerta() {
        // Una secuencia de lecturas sin cola ni pases: sube y baja con el servidor.
        var visto: Int? = nil
        for servidor in [5, 6, 6, 4] {
            visto = ContadorDentro.aplicar(
                servidor: servidor, previo: visto, pendientesEntrada: 0, pendientesSalida: 0, desfasada: false
            )
        }
        XCTAssertEqual(visto, 4)
    }

    // MARK: PU3-07 · textos con «·» y horas

    func testPartesQuitaElPuntoColgadoYLosVacios() {
        XCTAssertEqual(PuertaFormatos.partes("4:08 p. m. ·"), ["4:08 p. m."])
        XCTAssertEqual(PuertaFormatos.partes("· Arena Ciudad"), ["Arena Ciudad"])
        XCTAssertEqual(PuertaFormatos.partes("a · b ·  · c"), ["a", "b", "c"])
        XCTAssertEqual(PuertaFormatos.partes(""), [])
        XCTAssertEqual(PuertaFormatos.partes("sin separador"), ["sin separador"])
    }

    func testRenglonUneConPuntoSinColgarlo() {
        XCTAssertEqual(PuertaFormatos.renglon(["4:08 p. m.", "Arena"]), "4:08 p. m. · Arena")
        XCTAssertEqual(PuertaFormatos.renglon(["solo"]), "solo")
        XCTAssertEqual(PuertaFormatos.renglon([]), "")
    }

    func testLasDisposicionesDeUnDatoSonUnaSola() {
        XCTAssertEqual(PuertaFormatos.disposiciones(["a"]), [[["a"]]])
    }

    func testLasDisposicionesVanDeLaMasCompactaALaMasAbierta() {
        XCTAssertEqual(PuertaFormatos.disposiciones(["a", "b"]), [[["a", "b"]], [["a"], ["b"]]])
        XCTAssertEqual(
            PuertaFormatos.disposiciones(["a", "b", "c"]),
            [[["a", "b", "c"]], [["a"], ["b", "c"]], [["a"], ["b"], ["c"]]]
        )
        XCTAssertEqual(
            PuertaFormatos.disposiciones(["a", "b", "c", "d"]),
            [[["a", "b", "c", "d"]], [["a", "b"], ["c", "d"]], [["a"], ["b", "c", "d"]], [["a"], ["b"], ["c"], ["d"]]]
        )
    }

    func testNingunRenglonDeNingunaDisposicionEmpiezaNiTerminaConPunto() {
        let datos = ["4:08 p. m.", "Arena Ciudad", "Puerta 2", "BT-9K2P7Q"]
        for cuantos in 1...datos.count {
            let subconjunto = Array(datos.prefix(cuantos))
            for disposicion in PuertaFormatos.disposiciones(subconjunto) {
                for linea in disposicion {
                    let texto = PuertaFormatos.renglon(linea)
                    XCTAssertFalse(texto.hasPrefix("·"), "«\(texto)» empieza con punto")
                    XCTAssertFalse(texto.hasSuffix("·"), "«\(texto)» termina con punto")
                }
            }
        }
    }

    func testUnificarHorasEscribeSiempreP_M_Igual() {
        let esperado = "9:41\u{00A0}p.\u{00A0}m."
        XCTAssertEqual(PuertaFormatos.unificarHoras("9:41 p.m."), esperado)
        XCTAssertEqual(PuertaFormatos.unificarHoras("9:41 p. m."), esperado)
        XCTAssertEqual(PuertaFormatos.unificarHoras("9:41 pm"), esperado)
        XCTAssertEqual(PuertaFormatos.unificarHoras("9:41 PM"), esperado)
        XCTAssertEqual(PuertaFormatos.unificarHoras("9:41PM"), esperado)
        XCTAssertEqual(PuertaFormatos.unificarHoras("10:05 a.m."), "10:05\u{00A0}a.\u{00A0}m.")
    }

    func testUnificarHorasDejaElRestoDelTextoIgual() {
        XCTAssertEqual(
            PuertaFormatos.unificarHoras("Entró a las 11:20 p.m. por la Puerta 2"),
            "Entró a las 11:20\u{00A0}p.\u{00A0}m. por la Puerta 2"
        )
        XCTAssertEqual(PuertaFormatos.unificarHoras("Sin hora aquí"), "Sin hora aquí")
        XCTAssertEqual(PuertaFormatos.unificarHoras(""), "")
        // Una palabra que solo empieza como «pm» no es una hora.
        XCTAssertEqual(PuertaFormatos.unificarHoras("9:41 pmx"), "9:41 pmx")
    }

    func testUnificarHorasEscribeVariasHorasYEsIdempotente() {
        let una = PuertaFormatos.unificarHoras("De 8:00 a.m. a 11:30 p.m.")
        XCTAssertEqual(una, "De 8:00\u{00A0}a.\u{00A0}m. a 11:30\u{00A0}p.\u{00A0}m.")
        XCTAssertEqual(PuertaFormatos.unificarHoras(una), una)
    }

    // MARK: PU3-10 · correo que no se parte a media palabra

    func testPartirCorreoSeParteEnLaArroba() {
        let partes = PuertaFormatos.partirCorreo("ana.lopez@correo.com")
        XCTAssertEqual(partes?.local, "ana.lopez")
        XCTAssertEqual(partes?.dominio, "@correo.com")
    }

    func testPartirCorreoQuitaEspaciosDeLosLados() {
        XCTAssertEqual(PuertaFormatos.partirCorreo("  ana@correo.com \n")?.local, "ana")
    }

    func testPartirCorreoQueNoParecenCorreoDaNil() {
        XCTAssertNil(PuertaFormatos.partirCorreo("sin-arroba"))
        XCTAssertNil(PuertaFormatos.partirCorreo("@correo.com"))
        XCTAssertNil(PuertaFormatos.partirCorreo("ana@"))
        XCTAssertNil(PuertaFormatos.partirCorreo(""))
    }

    // MARK: PU3-05 · el veredicto

    func testUnPaseLimpioSeCierraSoloEnSuTiempo() {
        XCTAssertEqual(CierreDeVeredicto.segundos(base: 1.5, voiceOverActivo: false, reducirMovimiento: false), 1.5)
        XCTAssertEqual(CierreDeVeredicto.segundos(base: 4, voiceOverActivo: false, reducirMovimiento: false), 4)
    }

    func testUnRechazoOUnAvisoEsperanElToque() {
        XCTAssertNil(CierreDeVeredicto.segundos(base: nil, voiceOverActivo: false, reducirMovimiento: false))
        let rechazo = ResultadoPuerta.rechazo(RechazoPuerta(titulo: "YA ENTRÓ", detalle: "x"))
        let aviso = ResultadoPuerta.aviso(AvisoPuerta(titulo: "X", detalle: "Y", tipo: .sinSenal))
        let baseDelRechazo = ReglasPuerta.segundosVisible(de: rechazo, sinRed: false, firmaVerificada: true)
        let baseDelAviso = ReglasPuerta.segundosVisible(de: aviso, sinRed: false, firmaVerificada: true)
        XCTAssertNil(CierreDeVeredicto.segundos(base: baseDelRechazo, voiceOverActivo: false, reducirMovimiento: false))
        XCTAssertNil(CierreDeVeredicto.segundos(base: baseDelAviso, voiceOverActivo: false, reducirMovimiento: false))
    }

    func testUnPaseLimpioTomaSuTiempoDeLaRegla() {
        let pase = ResultadoPuerta.pase(.entrada, PuertaBoleto(codigo: "BT-1"))
        let base = ReglasPuerta.segundosVisible(de: pase, sinRed: false, firmaVerificada: true)
        XCTAssertEqual(base, ReglasPuerta.segundosPaseLimpio)
        XCTAssertEqual(
            CierreDeVeredicto.segundos(base: base, voiceOverActivo: false, reducirMovimiento: false),
            ReglasPuerta.segundosPaseLimpio
        )
    }

    func testConVoiceOverNuncaSeCierraSolo() {
        XCTAssertNil(CierreDeVeredicto.segundos(base: 1.5, voiceOverActivo: true, reducirMovimiento: false))
    }

    func testConReducirMovimientoNuncaSeCierraSolo() {
        XCTAssertNil(CierreDeVeredicto.segundos(base: 1.5, voiceOverActivo: false, reducirMovimiento: true))
    }

    func testLaPistaDelVeredictoDiceSiSeCierraSolo() {
        XCTAssertEqual(CierreDeVeredicto.pista(cierraSolo: true), "Se cierra solo · toca para seguir")
        XCTAssertEqual(CierreDeVeredicto.pista(cierraSolo: false), "Toca para cerrar")
    }

    // MARK: PU3-09 · franja de claves

    func testElDiaDeLaFuncionNoSaleElAvisoDeClaves() {
        let ahora = marcaR5(2026, 12, 12, 10, 0)
        let aLasNueve = marcaR5(2026, 12, 12, 21, 0)
        XCTAssertNil(FranjaDeClaves.texto(motivo: "NOT_EVENT_DAY", inicioMs: aLasNueve, ahoraMs: ahora, zona: zonaR5))
    }

    func testUnaFuncionQueYaEmpezoNoMuestraElAviso() {
        let ahora = marcaR5(2026, 12, 12, 22, 0)
        let empezo = marcaR5(2026, 12, 12, 21, 0)
        XCTAssertNil(FranjaDeClaves.texto(motivo: "NOT_EVENT_DAY", inicioMs: empezo, ahoraMs: ahora, zona: zonaR5))
    }

    func testOtroDiaElAvisoDiceQueSeDescargaElDiaDelEvento() {
        let ahora = marcaR5(2026, 12, 12, 10, 0)
        let pasado = marcaR5(2026, 12, 14, 21, 0)
        XCTAssertEqual(
            FranjaDeClaves.texto(motivo: "NOT_EVENT_DAY", inicioMs: pasado, ahoraMs: ahora, zona: zonaR5),
            "Aún no está lista la lista sin señal: se descarga el día del evento."
        )
        XCTAssertEqual(
            FranjaDeClaves.texto(motivo: "not_event_day", inicioMs: nil, ahoraMs: ahora, zona: zonaR5),
            "Aún no está lista la lista sin señal: se descarga el día del evento."
        )
    }

    func testLosOtrosMotivosConservanSuTextoDeSiempre() {
        let ahora = marcaR5(2026, 12, 12, 10, 0)
        XCTAssertEqual(
            FranjaDeClaves.texto(motivo: "EVENT_CANCELLED", inicioMs: nil, ahoraMs: ahora, zona: zonaR5),
            PuertaSinRed.avisoDeClaves("EVENT_CANCELLED")
        )
        XCTAssertNil(FranjaDeClaves.texto(motivo: nil, inicioMs: nil, ahoraMs: ahora, zona: zonaR5))
        XCTAssertNil(FranjaDeClaves.texto(motivo: "MOTIVO_QUE_NO_EXISTE", inicioMs: nil, ahoraMs: ahora, zona: zonaR5))
    }

    func testEsHoyOYaEmpezo() {
        let ahora = marcaR5(2026, 12, 12, 10, 0)
        XCTAssertTrue(FranjaDeClaves.esHoyOYaEmpezo(inicioMs: marcaR5(2026, 12, 12, 23, 59), ahoraMs: ahora, zona: zonaR5))
        XCTAssertTrue(FranjaDeClaves.esHoyOYaEmpezo(inicioMs: marcaR5(2026, 12, 11, 20, 0), ahoraMs: ahora, zona: zonaR5))
        XCTAssertFalse(FranjaDeClaves.esHoyOYaEmpezo(inicioMs: marcaR5(2026, 12, 13, 0, 5), ahoraMs: ahora, zona: zonaR5))
    }

    // MARK: PU3-16 · cerrar sesión

    func testCerrarSesionDiceCuantosEscaneosSigueSinEnviar() {
        let aviso = ReglasPuerta.avisoDeCierreConCola(pendientes: 3, hayLista: false, aparato: "iPad")
        XCTAssertNotNil(aviso)
        XCTAssertTrue(aviso?.contains("3 escaneos sin enviar") ?? false)
        XCTAssertFalse(aviso?.contains("Todo lo escaneado ya se envió") ?? true)
    }

    func testCerrarSesionSinColaDiceQueTodoSeEnvio() {
        let aviso = ReglasPuerta.avisoDeCierreConCola(pendientes: 0, hayLista: true, aparato: "iPad")
        XCTAssertTrue(aviso?.hasPrefix("Todo lo escaneado ya se envió.") ?? false)
        XCTAssertTrue(aviso?.contains("iPad") ?? false)
    }

    func testCerrarSesionSinColaNiListaNoAvisaNada() {
        XCTAssertNil(ReglasPuerta.avisoDeCierreConCola(pendientes: 0, hayLista: false, aparato: "iPad"))
    }

    func testElAvisoDeCierreDeSiempreNoCambia() {
        XCTAssertNil(ReglasPuerta.avisoDeCierre(pendientes: 0, hayLista: false, aparato: "iPad"))
        XCTAssertFalse(
            ReglasPuerta.avisoDeCierre(pendientes: 0, hayLista: true, aparato: "iPad")?.contains("Todo lo escaneado") ?? true)
    }

    // MARK: PU3-13 / PU3-14 · En vivo y Perfil

    func testLaNotaDeAdentroSoloSaleConEscaneosPorEnviar() {
        XCTAssertNil(PuertaFormatos.notaDeAdentro(porEnviar: 0))
        XCTAssertNil(PuertaFormatos.notaDeAdentro(porEnviar: -2))
        XCTAssertEqual(PuertaFormatos.notaDeAdentro(porEnviar: 1), "Incluye 1 escaneo de este teléfono por enviar.")
        XCTAssertEqual(PuertaFormatos.notaDeAdentro(porEnviar: 3), "Incluye 3 escaneos de este teléfono por enviar.")
    }

    func testElTituloDeLaSesionDiceQueEsDeEsteAparato() {
        XCTAssertEqual(PuertaFormatos.tituloDeSesion(aparato: "iPad"), "Esta sesión · este iPad")
        XCTAssertEqual(PuertaFormatos.tituloDeSesion(aparato: "teléfono"), "Esta sesión · este teléfono")
    }

    func testLaGraficaSoloSePintaConEntradasEnLosUltimosDiezMinutos() throws {
        XCTAssertFalse(try enVivoConMinutos([]).hayMovimientoReciente)
        XCTAssertFalse(try enVivoConMinutos([0, 0, 0, 0]).hayMovimientoReciente)
        XCTAssertTrue(try enVivoConMinutos([0, 0, 2, 0]).hayMovimientoReciente)
    }
}
