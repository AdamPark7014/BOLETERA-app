import XCTest
@testable import BlackTicket

// Ronda 4 de la PUERTA (capataz R2 iOS, PU-01..PU-25): reglas puras que respaldan los cambios de pantalla. Nada aquí
// toca la interfaz ni el reloj: todo recibe la hora y la zona.

private let zonaMexico = TimeZone(secondsFromGMT: -6 * 3600) ?? .current

private func marcaMs(_ anio: Int, _ mes: Int, _ dia: Int, _ hora: Int, _ minuto: Int) -> Int64 {
    var calendario = Calendar(identifier: .gregorian)
    calendario.timeZone = zonaMexico
    let fecha = calendario.date(from: DateComponents(year: anio, month: mes, day: dia, hour: hora, minute: minuto))
    return Int64((fecha?.timeIntervalSince1970 ?? 0) * 1000)
}

private func enVivoDe(admitidos: Int, salieron: Int, dentroDelServidor: Int) throws -> PuertaEnVivo {
    let json = """
    {"eventId":"evt_1","admitted":\(admitidos),"expected":500,"remaining":\(500 - admitidos),
     "insideNow":\(dentroDelServidor),"exited":\(salieron),"lastTenMinutes":0,"perMinute":[],"byGate":[],
     "at":"2026-12-12T03:00:00.000Z"}
    """
    return try JSONDecoder().decode(PuertaEnVivo.self, from: Data(json.utf8))
}

final class PuertaRonda4Tests: XCTestCase {

    // MARK: PU-07 · «Dentro» sale de una sola cuenta

    func testAdentroAhoraEsEntradasMenosSalidas() {
        XCTAssertEqual(ReglasPuerta.dentroCoherente(entraron: 3, salieron: 0), 3)
        XCTAssertEqual(ReglasPuerta.dentroCoherente(entraron: 120, salieron: 20), 100)
        XCTAssertEqual(ReglasPuerta.dentroCoherente(entraron: 0, salieron: 0), 0)
    }

    func testAdentroAhoraNuncaEsNegativo() {
        // Un teléfono que registra una salida antes de que llegue la entrada no puede enseñar «-1».
        XCTAssertEqual(ReglasPuerta.dentroCoherente(entraron: 2, salieron: 5), 0)
    }

    func testElConteoEnVivoIgnoraElInsideNowQueContradice() throws {
        // El seed de CI daba «han entrado 3, salieron 0, adentro 0»: 3 − 0 ≠ 0. Ahora la pantalla dice 3.
        let vivo = try enVivoDe(admitidos: 3, salieron: 0, dentroDelServidor: 0)
        XCTAssertEqual(vivo.dentro, 0, "El campo crudo del servidor se conserva tal cual llegó")
        XCTAssertEqual(vivo.dentroCoherente, 3, "Lo que se enseña es entraron − salieron")
        let con20 = try enVivoDe(admitidos: 120, salieron: 20, dentroDelServidor: 100)
        XCTAssertEqual(con20.dentroCoherente, con20.dentro)
    }

    func testSinDatoSeEscribeRayaNoCero() {
        XCTAssertEqual(ReglasPuerta.textoDeCifra(nil), "—")
        XCTAssertEqual(ReglasPuerta.textoDeCifra(0), "0", "Un cero real sigue siendo cero")
        XCTAssertEqual(ReglasPuerta.textoDeCifra(1234), Formato.entero(1234))
    }

    // MARK: PU-01/02/10 · el modo en grande

    func testElModoSeEscribeEnGrandeConIconoYTono() {
        XCTAssertEqual(ModoPuerta.entrada.palabraGrande, "ENTRADA")
        XCTAssertEqual(ModoPuerta.salida.palabraGrande, "SALIDA")
        XCTAssertNotEqual(ModoPuerta.entrada.iconoDeModo, ModoPuerta.salida.iconoDeModo, "Segundo canal además del color")
        XCTAssertEqual(ModoPuerta.entrada.tonoDeModo, .verde)
        XCTAssertEqual(ModoPuerta.salida.tonoDeModo, .ambar)
    }

    func testElVeredictoDiceConQueModoSeEscaneo() {
        let rechazo = ResultadoPuerta.rechazo(RechazoPuerta(titulo: "YA ENTRÓ", detalle: "x"))
        let enSalida = VeredictoPuerta(id: 1, resultado: rechazo, modo: .salida)
        XCTAssertEqual(enSalida.modoMostrado, .salida)
        let sinModo = VeredictoPuerta(id: 2, resultado: rechazo)
        XCTAssertNil(sinModo.modoMostrado, "Sin modo conocido no se inventa uno")
    }

    func testUnPaseDicePorSiMismoSiFueEntradaOSalida() {
        let boleto = PuertaBoleto(codigo: "BT-1")
        // El servidor manda la acción: manda sobre el modo que había en pantalla al escanear.
        let salida = VeredictoPuerta(id: 1, resultado: .pase(.salida, boleto), modo: .entrada)
        XCTAssertEqual(salida.modoMostrado, .salida)
        let reingreso = VeredictoPuerta(id: 2, resultado: .pase(.reingreso, boleto), modo: .salida)
        XCTAssertEqual(reingreso.modoMostrado, .entrada, "Un reingreso es una entrada")
    }

    // MARK: PU-16 · cuánto se queda cada veredicto

    func testElPaseLimpioSeCierraEnUnSegundoYMedio() {
        let pase = ResultadoPuerta.pase(.entrada, PuertaBoleto(codigo: "BT-1"))
        XCTAssertEqual(ReglasPuerta.segundosVisible(de: pase, sinRed: false, firmaVerificada: false), 1.5)
        XCTAssertEqual(ReglasPuerta.segundosPaseLimpio, 1.5)
    }

    func testElPaseConAlgoQueRevisarSeQuedaMas() {
        let conNota = ResultadoPuerta.pase(.entrada, PuertaBoleto(codigo: "BT-1", nota: "Credencial INAPAM vigente"))
        XCTAssertEqual(ReglasPuerta.segundosVisible(de: conNota, sinRed: false, firmaVerificada: false), 4)
        let sinComprobar = ResultadoPuerta.pase(.entrada, PuertaBoleto(codigo: "BT-1"))
        XCTAssertEqual(ReglasPuerta.segundosVisible(de: sinComprobar, sinRed: true, firmaVerificada: false), 4)
        XCTAssertEqual(ReglasPuerta.segundosPaseConAviso, 4)
    }

    func testRechazoYAvisoEsperanElToque() {
        let rechazo = ResultadoPuerta.rechazo(RechazoPuerta(titulo: "X", detalle: "Y"))
        let aviso = ResultadoPuerta.aviso(AvisoPuerta(titulo: "X", detalle: "Y", tipo: .sinSenal))
        XCTAssertNil(ReglasPuerta.segundosVisible(de: rechazo, sinRed: false, firmaVerificada: false))
        XCTAssertNil(ReglasPuerta.segundosVisible(de: aviso, sinRed: false, firmaVerificada: false))
        XCTAssertNil(ReglasPuerta.segundosVisible(de: aviso, sinRed: true, firmaVerificada: true))
    }

    // MARK: PU-17/18/22 · horas en 12 h que no se parten

    func testLaHoraVaEnDoceHorasConEspaciosFijos() {
        XCTAssertEqual(ReglasPuerta.hora12(hora: 0, minuto: 5), "12:05\u{00A0}a.\u{00A0}m.")
        XCTAssertEqual(ReglasPuerta.hora12(hora: 9, minuto: 41), "9:41\u{00A0}a.\u{00A0}m.")
        XCTAssertEqual(ReglasPuerta.hora12(hora: 12, minuto: 0), "12:00\u{00A0}p.\u{00A0}m.")
        XCTAssertEqual(ReglasPuerta.hora12(hora: 21, minuto: 41), "9:41\u{00A0}p.\u{00A0}m.")
        XCTAssertEqual(ReglasPuerta.hora12(hora: 23, minuto: 59), "11:59\u{00A0}p.\u{00A0}m.")
    }

    func testLaHoraNoTieneEspaciosQueDejenPartirElRenglon() {
        let ms = marcaMs(2026, 12, 13, 21, 41)
        let hora = ReglasPuerta.horaDelDia(ms, zona: zonaMexico)
        XCTAssertEqual(hora, "9:41\u{00A0}p.\u{00A0}m.")
        XCTAssertFalse(hora.contains(" "), "Ni un espacio normal: «9:41 / p. m.» no se parte en dos renglones")
    }

    func testSinPartirCambiaLosEspaciosPorEspaciosFijos() {
        XCTAssertEqual(ReglasPuerta.sinPartir("9:41 p. m."), "9:41\u{00A0}p.\u{00A0}m.")
        XCTAssertEqual(ReglasPuerta.sinPartir("sin espacios"), "sin\u{00A0}espacios")
    }

    func testElYaSeEscaneoDiceLaHoraSinPartirla() {
        let primera = Date(timeIntervalSince1970: 1_800_000_000)
        let ahora = primera.addingTimeInterval(240)
        let texto = InterpretePuerta.detalleYaEscaneado(primera: primera, ahora: ahora, por: nil, usuarioId: nil)
        XCTAssertTrue(texto.hasPrefix("Este boleto ya se escaneó a las "), texto)
        XCTAssertTrue(texto.contains("(hace 4 min)"), texto)
        // Entre la hora y «(hace 4 min)» hay un espacio normal; dentro de la hora, ninguno.
        let hora = texto
            .replacingOccurrences(of: "Este boleto ya se escaneó a las ", with: "")
            .components(separatedBy: " (hace").first ?? ""
        XCTAssertFalse(hora.contains(" "), "La hora «\(hora)» no debe llevar espacios normales")
    }

    func testElHistorialNoCongelaElHaceCuanto() {
        let rechazo = ResultadoPuerta.rechazo(RechazoPuerta(
            titulo: "YA ENTRÓ", detalle: "Este boleto ya se escaneó a las 9:41 p. m. (hace 4 min), por otro operador.",
            codigoBoleto: "BT-7K2M9", yaEntro: true
        ))
        let renglon = ReglasPuerta.renglonDeHistorial(rechazo, sinRed: false, firmaVerificada: false)
        XCTAssertFalse(renglon.principal.contains("hace"), renglon.principal)
        XCTAssertTrue(renglon.principal.contains("9:41 p. m."), "La hora de la primera lectura sí se queda")
        XCTAssertTrue(renglon.principal.hasSuffix("por otro operador."), renglon.principal)
    }

    func testSinHaceCuantoNoTocaTextosSinEl() {
        XCTAssertEqual(ReglasPuerta.sinHaceCuanto("Sin nada que quitar."), "Sin nada que quitar.")
        // Un solo punto al final (antes quedaba «p. m..», con el de la abreviatura y el de la frase).
        XCTAssertEqual(ReglasPuerta.sinHaceCuanto("Entró a las 9:41 p. m. (hace 2 h)."), "Entró a las 9:41 p. m.")
        XCTAssertEqual(ReglasPuerta.sinHaceCuanto("Entró a las 9:41 p. m. (hace 2 h), por ti."), "Entró a las 9:41 p. m., por ti.")
        XCTAssertEqual(ReglasPuerta.sinHaceCuanto("Esperando..."), "Esperando...")
    }

    // MARK: PU-18 · el lugar no deja letras huérfanas

    func testElLugarSePartePorDatosYCadaValorVaPegadoASuNombre() {
        let partes = ReglasPuerta.partesDeLugar("Sección Cielo 301 · Fila C · Asiento 14")
        XCTAssertEqual(partes.count, 3)
        XCTAssertEqual(partes[0], "Sección Cielo\u{00A0}301")
        XCTAssertEqual(partes[1], "Fila\u{00A0}C")
        XCTAssertEqual(partes[2], "Asiento\u{00A0}14")
    }

    func testEntradaGeneralYUnSoloDatoNoSePierden() {
        XCTAssertEqual(ReglasPuerta.partesDeLugar("Entrada general"), ["Entrada\u{00A0}general"])
        XCTAssertEqual(ReglasPuerta.partesDeLugar("General"), ["General"])
        XCTAssertEqual(ReglasPuerta.partesDeLugar(""), [""], "Un lugar vacío no deja la lista vacía")
    }

    // MARK: PU-17 · lo que dice un pase sin señal

    func testElPaseSinSenalNoRepiteSinSenalEnLaExplicacion() {
        let lista = marcaMs(2026, 12, 13, 18, 42)
        let sinComprobar = ReglasPuerta.presentacionDePase(
            accion: .entrada, sinRed: true, firmaVerificada: false, listaMs: lista, zona: zonaMexico
        )
        let texto = sinComprobar.explicacion ?? ""
        XCTAssertFalse(texto.lowercased().contains("sin señal"), "«SIN SEÑAL» ya sale como palabra del veredicto: \(texto)")
        XCTAssertTrue(texto.contains("6:42\u{00A0}p.\u{00A0}m."), texto)
        XCTAssertTrue(texto.contains("si dudas, pide su identificación"), texto)

        let comprobado = ReglasPuerta.presentacionDePase(
            accion: .entrada, sinRed: true, firmaVerificada: true, listaMs: lista, zona: zonaMexico
        )
        XCTAssertFalse((comprobado.explicacion ?? "").lowercased().contains("sin señal"))
        XCTAssertEqual(comprobado.tono, .verde)
        XCTAssertEqual(sinComprobar.tono, .ambar, "Sin comprobar el código sigue sin ser verde")
    }

    func testLaExplicacionSinSenalNoLlevaDoblePunto() {
        let lista = marcaMs(2026, 12, 13, 21, 18)
        for verificada in [false, true] {
            let p = ReglasPuerta.presentacionDePase(
                accion: .entrada, sinRed: true, firmaVerificada: verificada, listaMs: lista, zona: zonaMexico
            )
            let texto = p.explicacion ?? ""
            XCTAssertFalse(texto.contains(".."), "Un solo punto tras «p. m.»: \(texto)")
            XCTAssertTrue(texto.contains("9:18\u{00A0}p.\u{00A0}m."), texto)
            XCTAssertTrue(texto.hasSuffix("."), texto)
        }
        // Sin hora de lista la frase sí lleva su punto.
        let sinHora = ReglasPuerta.presentacionDePase(
            accion: .entrada, sinRed: true, firmaVerificada: false, listaMs: nil, zona: zonaMexico
        )
        XCTAssertTrue((sinHora.explicacion ?? "").hasPrefix("Pasa según la lista del teléfono. No se pudo"), sinHora.explicacion ?? "")
    }

    // MARK: PU-20 · aviso al cerrar sesión

    func testCerrarSesionAvisaDeLosEscaneosSinEnviar() {
        XCTAssertNil(ReglasPuerta.avisoDeCierre(pendientes: 0, hayLista: false, aparato: "teléfono"))
        let uno = ReglasPuerta.avisoDeCierre(pendientes: 1, hayLista: false, aparato: "teléfono") ?? ""
        XCTAssertTrue(uno.contains("1 escaneo sin enviar"), uno)
        XCTAssertTrue(uno.contains("se perderá"), uno)
        let varios = ReglasPuerta.avisoDeCierre(pendientes: 3, hayLista: false, aparato: "teléfono") ?? ""
        XCTAssertTrue(varios.contains("3 escaneos sin enviar"), varios)
        XCTAssertTrue(varios.contains("se perderán"), varios)
    }

    func testCerrarSesionAvisaDeLaListaSinSenalConElNombreDelAparato() {
        let enTelefono = ReglasPuerta.avisoDeCierre(pendientes: 0, hayLista: true, aparato: "teléfono") ?? ""
        XCTAssertTrue(enTelefono.contains("este teléfono"), enTelefono)
        let enIpad = ReglasPuerta.avisoDeCierre(pendientes: 0, hayLista: true, aparato: "iPad") ?? ""
        XCTAssertTrue(enIpad.contains("este iPad"), enIpad)
        XCTAssertFalse(enIpad.contains("teléfono"), "En un iPad el texto nunca dice «teléfono»")
        let ambos = ReglasPuerta.avisoDeCierre(pendientes: 2, hayLista: true, aparato: "iPad") ?? ""
        XCTAssertTrue(ambos.contains("2 escaneos sin enviar") && ambos.contains("lista de boletos"), ambos)
    }

    // MARK: PU-05/15 · medidas del veredicto

    func testUnaTabletaEsUnaPantallaConElLadoCortoDeAlMenos600() {
        XCTAssertTrue(ReglasVeredicto.esTableta(ancho: 820, alto: 1180))
        XCTAssertTrue(ReglasVeredicto.esTableta(ancho: 1180, alto: 820))
        XCTAssertFalse(ReglasVeredicto.esTableta(ancho: 430, alto: 932))
        XCTAssertFalse(ReglasVeredicto.esTableta(ancho: 932, alto: 430), "Un teléfono acostado no es tableta")
    }

    func testLaHojaEnTabletaEsMasBajaYNoTapaLosContadores() {
        XCTAssertEqual(ReglasVeredicto.fraccionDeAlto(apaisado: false, escalaDeLetra: 1, tableta: true), 0.5)
        XCTAssertEqual(ReglasVeredicto.fraccionDeAlto(apaisado: true, escalaDeLetra: 1, tableta: true), 0.66)
        XCTAssertEqual(ReglasVeredicto.fraccionDeAlto(apaisado: true, escalaDeLetra: 1.35, tableta: true), 0.86, "Letra grande: casi toda")
    }

    func testLasFraccionesDelTelefonoNoCambian() {
        XCTAssertEqual(ReglasVeredicto.fraccionDeAlto(apaisado: true, escalaDeLetra: 1), 0.92)
        XCTAssertEqual(ReglasVeredicto.fraccionDeAlto(apaisado: false, escalaDeLetra: 1.35), 0.86)
        XCTAssertEqual(ReglasVeredicto.fraccionDeAlto(apaisado: false, escalaDeLetra: 1), 0.66)
    }

    func testConElTelefonoAcostadoLaHojaDejaLibreLaColumnaDeControles() {
        XCTAssertEqual(ReglasVeredicto.anchoHojaApaisada(total: 844, columnaLateral: 300), 544)
        XCTAssertEqual(ReglasVeredicto.anchoHojaApaisada(total: 932, columnaLateral: 300), 632)
        // En un teléfono chico nunca baja de 360 para que la palabra se lea.
        XCTAssertEqual(ReglasVeredicto.anchoHojaApaisada(total: 568, columnaLateral: 300), 360)
        XCTAssertEqual(ReglasVeredicto.anchoHojaApaisada(total: 300, columnaLateral: 300), 300, "Nunca más ancha que la pantalla")
    }

    func testEnTabletaLaPalabraCabeEnUnaLinea() {
        // «SIN SEÑAL» medido con el titular completo (9 letras) sale más chico que medido por su palabra más larga
        // (5 letras), pero cabe en un solo renglón dentro del ancho de texto.
        let porPalabra = ReglasVeredicto.medidas(ancho: 1180, alto: 540, palabra: "SEÑAL")
        let completa = ReglasVeredicto.medidas(ancho: 1180, alto: 540, palabra: "SIN SEÑAL")
        XCTAssertLessThan(completa.palabra, porPalabra.palabra)
        let anchoDeLaLinea = completa.palabra * 0.68 * 9
        XCTAssertLessThanOrEqual(anchoDeLaLinea, completa.anchoTexto + 0.5)
    }

    func testElVeredictoConCajaDeTextoPideMasAltoDePie() {
        XCTAssertEqual(ReglasVeredicto.fraccionDeAlto(apaisado: false, escalaDeLetra: 1, conAviso: true), 0.76)
        XCTAssertEqual(ReglasVeredicto.fraccionDeAlto(apaisado: false, escalaDeLetra: 1, conAviso: false), 0.66)
        // Acostado, en tableta y con letra grande nada cambia.
        XCTAssertEqual(ReglasVeredicto.fraccionDeAlto(apaisado: true, escalaDeLetra: 1, conAviso: true), 0.92)
        XCTAssertEqual(ReglasVeredicto.fraccionDeAlto(apaisado: false, escalaDeLetra: 1.35, conAviso: true), 0.86)
        XCTAssertEqual(ReglasVeredicto.fraccionDeAlto(apaisado: false, escalaDeLetra: 1, tableta: true, conAviso: true), 0.5)
    }

    func testEnUnTelefonoAcostadoElVeredictoVaCompactoYCabe() {
        // Un iPhone acostado: la hoja mide 0.92 de 402 pt y es ~512 pt de ancho (menos la columna de controles).
        let acostado = ReglasVeredicto.medidas(ancho: 512, alto: 370, palabra: "PASE")
        XCTAssertTrue(acostado.compacta, "Hoja baja: veredicto compacto")
        XCTAssertLessThanOrEqual(acostado.palabra, 64, "La palabra no se come el alto de la hoja")
        XCTAssertGreaterThanOrEqual(acostado.palabra, 40)
        XCTAssertLessThan(acostado.titular, 30, "La letra baja un poco para que entre todo hasta «Toca para cerrar»")
        // De pie o en tableta nada cambia.
        let vertical = ReglasVeredicto.medidas(ancho: 390, alto: 556, palabra: "PASE")
        XCTAssertFalse(vertical.compacta)
        XCTAssertGreaterThan(vertical.palabra, acostado.palabra)
        XCTAssertGreaterThanOrEqual(vertical.titular, 30)
        let tableta = ReglasVeredicto.medidas(ancho: 1180, alto: 550, palabra: "PASE")
        XCTAssertFalse(tableta.compacta)
    }

    // MARK: PU-14/15 · medidas compartidas

    func testTodasLasPestanasUsanLaMismaColumna() {
        XCTAssertEqual(MedidasPuerta.columna, MedidasEquipo.perfilMax, "Perfil, En vivo, Buscar y Escanear en la misma columna")
        XCTAssertGreaterThan(MedidasPuerta.visorIpad, MedidasEquipo.escanerMax, "El visor del iPad es más grande que el del teléfono")
    }

    func testElVisorDelIpadCreceYElDelTelefonoNo() {
        let zona = CGRect(x: 0, y: 0, width: 780, height: 900)
        let telefono = MarcoLecturaPuerta.cuadro(en: zona)
        XCTAssertEqual(telefono.width, MedidasEquipo.escanerMax, "En teléfono no pasa de 480")
        let ipad = MarcoLecturaPuerta.cuadro(en: zona, maximo: MedidasPuerta.visorIpad)
        XCTAssertGreaterThan(ipad.width, telefono.width)
        XCTAssertLessThanOrEqual(ipad.width, zona.width)
        XCTAssertEqual(ipad.midX, zona.midX, accuracy: 0.5, "Centrado")
    }

    func testElVisorNuncaSaleDeLaZonaLibre() {
        let chica = CGRect(x: 0, y: 0, width: 300, height: 260)
        let cuadro = MarcoLecturaPuerta.cuadro(en: chica)
        XCTAssertLessThanOrEqual(cuadro.maxX, chica.maxX)
        XCTAssertLessThanOrEqual(cuadro.maxY, chica.maxY - MarcoLecturaPuerta.reservadoAbajo + 8)
        XCTAssertGreaterThanOrEqual(cuadro.minX, chica.minX)
    }
}
