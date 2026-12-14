import XCTest
@testable import BlackTicket

// Reglas de la puerta que no tocan la pantalla: tono y palabras del veredicto (con y sin señal), código y hora, renglón del
// historial, chip de señal, aforo, lo que la puerta recuerda y las medidas del veredicto según la pantalla.
// Gemela de `ReglasPuertaTest.kt` de Android (commit 307a157): mismas reglas y mismos textos.

private enum ReglasPuertaAyuda {
    /// México no tiene horario de verano: UTC-6 todo el año.
    static let zona = TimeZone(secondsFromGMT: -6 * 3600) ?? .current

    static func ms(_ anio: Int, _ mes: Int, _ dia: Int, _ hora: Int, _ minuto: Int) -> Int64 {
        var calendario = Calendar(identifier: .gregorian)
        calendario.timeZone = zona
        let fecha = calendario.date(from: DateComponents(year: anio, month: mes, day: dia, hour: hora, minute: minuto))
        return Int64((fecha?.timeIntervalSince1970 ?? 0) * 1000)
    }

    static func boleto(
        codigo: String = "BT-7K2M9", titular: String? = nil, seccion: String? = "A", fila: String? = "3",
        asiento: String? = "12", nota: String? = nil
    ) -> PuertaBoleto {
        PuertaBoleto(codigo: codigo, seccion: seccion, fila: fila, asiento: asiento, titular: titular, nota: nota)
    }
}

final class ReglasPuertaTests: XCTestCase {

    private let zona = ReglasPuertaAyuda.zona

    // MARK: Pase con y sin señal

    func testUnPaseConSenalEsVerdeYSinPalabrasDeMas() {
        let p = ReglasPuerta.presentacionDePase(accion: .entrada, sinRed: false, firmaVerificada: false, zona: zona)
        XCTAssertEqual(p.palabra, "PASE")
        XCTAssertNil(p.subpalabra)
        XCTAssertEqual(p.completa, "PASE")
        XCTAssertEqual(p.tono, .verde)
        XCTAssertNil(p.explicacion)
    }

    func testUnPaseSinSenalSinComprobarElCodigoNuncaEsVerde() {
        let lista = ReglasPuertaAyuda.ms(2026, 12, 13, 18, 42)
        let p = ReglasPuerta.presentacionDePase(
            accion: .entrada, sinRed: true, firmaVerificada: false, listaMs: lista, zona: zona
        )
        XCTAssertEqual(p.tono, .ambar, "Sin poder comprobar el código no puede verse verde completo")
        XCTAssertEqual(p.palabra, "PASE")
        XCTAssertEqual(p.subpalabra, "SIN SEÑAL")
        XCTAssertEqual(p.completa, "PASE · SIN SEÑAL")
        let texto = p.explicacion ?? ""
        XCTAssertTrue(texto.contains("6:42\u{00A0}p.\u{00A0}m."), "Dice la hora de la lista en 12 h: \(texto)")
        XCTAssertTrue(texto.contains("si dudas, pide su identificación"), texto)
    }

    func testUnPaseSinSenalConElCodigoComprobadoSiEsVerdeYLoDice() {
        let p = ReglasPuerta.presentacionDePase(
            accion: .entrada, sinRed: true, firmaVerificada: true, listaMs: nil, zona: zona
        )
        XCTAssertEqual(p.tono, .verde)
        XCTAssertEqual(p.subpalabra, "SIN SEÑAL")
        XCTAssertFalse((p.explicacion ?? "").contains("identificación"))
    }

    func testSalidaYReingresoSinSenalLlevanSuPalabra() {
        let salida = ReglasPuerta.presentacionDePase(accion: .salida, sinRed: true, firmaVerificada: false, zona: zona)
        XCTAssertEqual(salida.completa, "SALIDA · SIN SEÑAL")
        let reingreso = ReglasPuerta.presentacionDePase(accion: .reingreso, sinRed: false, firmaVerificada: false, zona: zona)
        XCTAssertEqual(reingreso.completa, "REINGRESO")
    }

    func testLaOrdenDeCadaAvisoEsCortaYClara() {
        XCTAssertEqual(ReglasPuerta.accionDeAviso(.sinSenal), "REPITE EL ESCANEO")
        XCTAssertEqual(ReglasPuerta.accionDeAviso(.otro), "REPITE EL ESCANEO")
        XCTAssertEqual(ReglasPuerta.accionDeAviso(.sesionVencida), "ENTRA DE NUEVO")
        XCTAssertEqual(ReglasPuerta.accionDeAviso(.sinPermiso), "AVISA A SUPERVISIÓN")
    }

    func testElTonoDeCadaVeredicto() {
        let pase = ResultadoPuerta.pase(.entrada, ReglasPuertaAyuda.boleto())
        let rechazo = ResultadoPuerta.rechazo(RechazoPuerta(titulo: "YA ENTRÓ", detalle: "x"))
        let aviso = ResultadoPuerta.aviso(AvisoPuerta(titulo: "SIN SEÑAL", detalle: "x", tipo: .sinSenal))
        XCTAssertEqual(ReglasPuerta.tono(de: pase, sinRed: false, firmaVerificada: false, zona: zona), .verde)
        XCTAssertEqual(ReglasPuerta.tono(de: pase, sinRed: true, firmaVerificada: false, zona: zona), .ambar)
        XCTAssertEqual(ReglasPuerta.tono(de: pase, sinRed: true, firmaVerificada: true, zona: zona), .verde)
        XCTAssertEqual(ReglasPuerta.tono(de: rechazo, sinRed: false, firmaVerificada: false, zona: zona), .rojo)
        XCTAssertEqual(ReglasPuerta.tono(de: aviso, sinRed: false, firmaVerificada: false, zona: zona), .ambar)
    }

    func testCuantoSeQuedaCadaVeredicto() {
        let pase = ResultadoPuerta.pase(.entrada, ReglasPuertaAyuda.boleto())
        let paseConNota = ResultadoPuerta.pase(.entrada, ReglasPuertaAyuda.boleto(nota: "Credencial INAPAM vigente"))
        let rechazo = ResultadoPuerta.rechazo(RechazoPuerta(titulo: "X", detalle: "Y"))
        let aviso = ResultadoPuerta.aviso(AvisoPuerta(titulo: "X", detalle: "Y", tipo: .otro))
        XCTAssertEqual(ReglasPuerta.segundosVisible(de: pase, sinRed: false, firmaVerificada: false), 1.5, "PU-16: el pase limpio se cierra solo en 1.5 s")
        XCTAssertEqual(ReglasPuerta.segundosVisible(de: paseConNota, sinRed: false, firmaVerificada: false), 4)
        XCTAssertEqual(ReglasPuerta.segundosVisible(de: pase, sinRed: true, firmaVerificada: false), 4, "Sin comprobar el código se queda más")
        XCTAssertEqual(ReglasPuerta.segundosVisible(de: pase, sinRed: true, firmaVerificada: true), 1.5)
        XCTAssertNil(ReglasPuerta.segundosVisible(de: aviso, sinRed: false, firmaVerificada: false), "Un aviso espera el toque")
        XCTAssertNil(ReglasPuerta.segundosVisible(de: rechazo, sinRed: false, firmaVerificada: false), "Un rechazo no se cierra solo")
    }

    func testElVeredictoCalculaSuTonoYSuPresentacion() {
        let sinComprobar = VeredictoPuerta(
            id: 1, resultado: .pase(.entrada, ReglasPuertaAyuda.boleto()), validadoEnTelefono: true,
            firmaVerificada: false, listaMs: ReglasPuertaAyuda.ms(2026, 12, 13, 9, 5)
        )
        XCTAssertEqual(sinComprobar.tono, .ambar)
        XCTAssertEqual(sinComprobar.presentacionDePase?.completa, "PASE · SIN SEÑAL")
        XCTAssertEqual(sinComprobar.segundosVisible, 4)

        let normal = VeredictoPuerta(id: 2, resultado: .pase(.entrada, ReglasPuertaAyuda.boleto()))
        XCTAssertEqual(normal.tono, .verde)
        XCTAssertEqual(normal.segundosVisible, 1.5)

        let rechazo = VeredictoPuerta(id: 3, resultado: .rechazo(RechazoPuerta(titulo: "YA ENTRÓ", detalle: "x")))
        XCTAssertNil(rechazo.presentacionDePase)
        XCTAssertEqual(rechazo.tono, .rojo)
    }

    // MARK: Código y hora

    func testElCodigoTieneUnSoloFormato() {
        XCTAssertEqual(ReglasPuerta.codigoLegible("BT-7K2M9"), "BT-7K2M9")
        XCTAssertEqual(ReglasPuerta.codigoLegible("bt-7k2m9"), "BT-7K2M9")
        XCTAssertEqual(ReglasPuerta.codigoLegible("cm4x9k2p7q"), "BT-9K2P7Q", "Un id largo pasa a BT- y sus últimas 6")
        XCTAssertEqual(ReglasPuerta.codigoLegible("tkt_sin_usar_01"), "BT-USAR01")
        XCTAssertEqual(ReglasPuerta.codigoLegible("  "), "")
        XCTAssertEqual(ReglasPuerta.codigoLegible(nil), "")
        XCTAssertEqual(ReglasPuerta.codigoLegible("---"), "")
    }

    func testLaHoraEsLaDelDispositivo() {
        let ms = ReglasPuertaAyuda.ms(2026, 12, 13, 18, 42)
        // Ronda 2 (PU-17/18/22): 12 horas con «a. m.» / «p. m.» unidos por espacios fijos, como el resto de la app.
        XCTAssertEqual(ReglasPuerta.horaDelDia(ms, zona: zona), "6:42\u{00A0}p.\u{00A0}m.")
        let tarde = ReglasPuertaAyuda.ms(2026, 12, 13, 7, 5)
        XCTAssertEqual(ReglasPuerta.horaDelDia(tarde, zona: zona), "7:05\u{00A0}a.\u{00A0}m.", "Minutos con dos dígitos")
        // La misma marca vista desde UTC es otra hora: la regla usa la zona que se le pasa.
        XCTAssertEqual(ReglasPuerta.horaDelDia(ms, zona: TimeZone(secondsFromGMT: 0) ?? .current), "12:42\u{00A0}a.\u{00A0}m.")
    }

    func testLaHoraDelHistorialLlevaLaFechaSiFueOtroDia() {
        let ahora = ReglasPuertaAyuda.ms(2026, 12, 13, 20, 0)
        let hoy = ReglasPuertaAyuda.ms(2026, 12, 13, 18, 42)
        let ayer = ReglasPuertaAyuda.ms(2026, 12, 12, 23, 59)
        XCTAssertEqual(ReglasPuerta.horaDeHistorial(hoy, ahoraMs: ahora, zona: zona), "6:42\u{00A0}p.\u{00A0}m.")
        XCTAssertEqual(ReglasPuerta.horaDeHistorial(ayer, ahoraMs: ahora, zona: zona), "12 dic · 11:59\u{00A0}p.\u{00A0}m.")
        let enero = ReglasPuertaAyuda.ms(2027, 1, 5, 8, 0)
        XCTAssertEqual(ReglasPuerta.horaDeHistorial(enero, ahoraMs: ahora, zona: zona), "5 ene · 8:00\u{00A0}a.\u{00A0}m.")
    }

    // MARK: Renglón del historial

    func testElRenglonConNombreDiceCodigoYLugar() {
        let r = ReglasPuerta.renglonDeHistorial(
            .pase(.entrada, ReglasPuertaAyuda.boleto(titular: "Ana López")),
            sinRed: false, firmaVerificada: false, zona: zona
        )
        XCTAssertEqual(r.titulo, "PASE")
        XCTAssertEqual(r.principal, "Ana López")
        XCTAssertEqual(r.apoyo, "BT-7K2M9 · Sección A · Fila 3 · Asiento 12")
        XCTAssertEqual(r.tono, .verde)
    }

    func testElRenglonSinNombreDiceElLugar() {
        let r = ReglasPuerta.renglonDeHistorial(
            .pase(.entrada, ReglasPuertaAyuda.boleto()), sinRed: false, firmaVerificada: false, zona: zona
        )
        XCTAssertEqual(r.principal, "Sección A · Fila 3 · Asiento 12")
        XCTAssertNil(r.apoyo)
    }

    func testElRenglonSinSenalDiceElBoletoYSeVeAmbar() {
        let r = ReglasPuerta.renglonDeHistorial(
            .pase(.entrada, ReglasPuertaAyuda.boleto(seccion: nil, fila: nil, asiento: nil)),
            sinRed: true, firmaVerificada: false, zona: zona
        )
        XCTAssertEqual(r.titulo, "PASE · SIN SEÑAL")
        XCTAssertEqual(r.principal, "Boleto BT-7K2M9")
        XCTAssertEqual(r.tono, .ambar)
    }

    func testElRenglonDeUnRechazoLlevaSuCodigoYLaSenal() {
        let local = ReglasPuerta.renglonDeHistorial(
            .rechazo(RechazoPuerta(
                titulo: "YA ENTRÓ", detalle: "Este boleto ya entró, en este teléfono.", codigoBoleto: "cm4x9k2p7q",
                yaEntro: true, sinRed: true
            )),
            sinRed: true, firmaVerificada: false, zona: zona
        )
        XCTAssertEqual(local.titulo, "YA ENTRÓ")
        XCTAssertEqual(local.principal, "Este boleto ya entró, en este teléfono.")
        XCTAssertEqual(local.apoyo, "BT-9K2P7Q · Sin señal")
        XCTAssertEqual(local.tono, .rojo)

        let conSenal = ReglasPuerta.renglonDeHistorial(
            .rechazo(RechazoPuerta(titulo: "NO VÁLIDO", detalle: "x")),
            sinRed: false, firmaVerificada: false, zona: zona
        )
        XCTAssertNil(conSenal.apoyo)
    }

    func testElRenglonDeUnAvisoEsAmbar() {
        let r = ReglasPuerta.renglonDeHistorial(
            .aviso(AvisoPuerta(titulo: "SIN SEÑAL", detalle: "Repite el escaneo", tipo: .sinSenal)),
            sinRed: false, firmaVerificada: false, zona: zona
        )
        XCTAssertEqual(r.tono, .ambar)
        XCTAssertEqual(r.principal, "Repite el escaneo")
    }

    func testElRegistroDelHistorialUsaLasMismasReglas() {
        let registro = RegistroEscaneoPuerta(
            id: 1, ms: 1_000, resultado: .pase(.entrada, ReglasPuertaAyuda.boleto()), sinRed: true,
            firmaVerificada: true, listaMs: nil
        )
        XCTAssertEqual(registro.renglon.titulo, "PASE · SIN SEÑAL")
        XCTAssertEqual(registro.renglon.tono, .verde)
    }

    // MARK: Señal y envío

    func testElChipDeSenal() {
        XCTAssertEqual(
            ReglasPuerta.chipDeSenal(hayRed: false, pendientes: 3, sincronizando: false, hayLista: true),
            ChipSenal(texto: "Sin señal · 3 por enviar", tono: .ambar)
        )
        XCTAssertEqual(
            ReglasPuerta.chipDeSenal(hayRed: false, pendientes: 0, sincronizando: false, hayLista: true),
            ChipSenal(texto: "Sin señal · validando en el teléfono", tono: .ambar)
        )
        XCTAssertEqual(
            ReglasPuerta.chipDeSenal(hayRed: false, pendientes: 0, sincronizando: false, hayLista: false),
            ChipSenal(texto: "Sin señal · sin lista descargada", tono: .rojo)
        )
        XCTAssertEqual(
            ReglasPuerta.chipDeSenal(hayRed: true, pendientes: 5, sincronizando: true, hayLista: true)?.tono, .ambar
        )
        XCTAssertEqual(
            ReglasPuerta.chipDeSenal(hayRed: true, pendientes: 2, sincronizando: false, hayLista: true)?.texto,
            "2 por enviar"
        )
        XCTAssertNil(ReglasPuerta.chipDeSenal(hayRed: true, pendientes: 0, sincronizando: false, hayLista: true))
    }

    func testLaLineaDeEstadoDeEnvioEsUnaSola() {
        XCTAssertEqual(ReglasPuerta.estadoDeSincronizacion(hayRed: true, pendientes: 0, sincronizando: false), "Todo enviado")
        XCTAssertEqual(ReglasPuerta.estadoDeSincronizacion(hayRed: false, pendientes: 0, sincronizando: false), "Sin señal · nada pendiente")
        XCTAssertEqual(
            ReglasPuerta.estadoDeSincronizacion(hayRed: false, pendientes: 4, sincronizando: false),
            "4 por enviar cuando vuelva la señal"
        )
        XCTAssertEqual(ReglasPuerta.estadoDeSincronizacion(hayRed: true, pendientes: 4, sincronizando: false), "4 por enviar")
        XCTAssertEqual(ReglasPuerta.estadoDeSincronizacion(hayRed: true, pendientes: 4, sincronizando: true), "Enviando 4 escaneos…")
    }

    func testElAforoSumaLoLocalALoUltimoQueDijoElServidor() {
        XCTAssertEqual(ReglasPuerta.aforoDentro(servidor: 120, recordado: 100, ajusteLocal: 3), 123)
        XCTAssertEqual(ReglasPuerta.aforoDentro(servidor: nil, recordado: 100, ajusteLocal: -2), 98)
        XCTAssertNil(ReglasPuerta.aforoDentro(servidor: nil, recordado: nil, ajusteLocal: 5))
        XCTAssertEqual(ReglasPuerta.aforoDentro(servidor: 1, recordado: nil, ajusteLocal: -5), 0, "Nunca negativo")
    }

    // MARK: Lo que la puerta recuerda

    func testLaFuncionRecordadaSobreviveAlRoundTrip() {
        let f = FuncionRecordada(id: "evt_1", titulo: "Concierto | Noche", inicio: "2026-12-13T20:00:00Z", recinto: "Foro")
        XCTAssertEqual(FuncionRecordada.deLinea(f.enLinea()), f)
        let sinDetalle = FuncionRecordada(id: "evt_2", titulo: "Obra", inicio: nil, recinto: nil)
        XCTAssertEqual(FuncionRecordada.deLinea(sinDetalle.enLinea()), sinDetalle)
        XCTAssertEqual(sinDetalle.comoFuncion.id, "evt_2")
        XCTAssertEqual(sinDetalle.comoFuncion.titulo, "Obra")
    }

    func testUnaLineaRotaDeFuncionNoSeInventa() {
        XCTAssertNil(FuncionRecordada.deLinea(nil))
        XCTAssertNil(FuncionRecordada.deLinea(""))
        XCTAssertNil(FuncionRecordada.deLinea("solo-id"))
        XCTAssertNil(FuncionRecordada.deLinea("\u{1F}titulo"))
    }

    func testLosContadoresSobrevivenAlRoundTrip() {
        let c = ContadoresPuerta(escaneos: 10, entradas: 7, salidas: 2, rechazos: 1, dentro: 5)
        XCTAssertEqual(ContadoresPuerta.deLinea(c.enLinea()), c)
        let sinDentro = ContadoresPuerta(escaneos: 1, entradas: 1, salidas: 0, rechazos: 0, dentro: nil)
        XCTAssertEqual(ContadoresPuerta.deLinea(sinDentro.enLinea()), sinDentro)
        XCTAssertEqual(ContadoresPuerta.deLinea("1|2|3|4"), ContadoresPuerta(escaneos: 1, entradas: 2, salidas: 3, rechazos: 4, dentro: nil))
        XCTAssertEqual(ContadoresPuerta.deLinea(nil), .cero)
        XCTAssertEqual(ContadoresPuerta.deLinea("a|b|c|d"), .cero)
        XCTAssertEqual(ContadoresPuerta.deLinea("1|2"), .cero)
    }

    func testElResumenArrancaConLasCifrasGuardadas() {
        var resumen = ResumenSesionPuerta(ContadoresPuerta(escaneos: 10, entradas: 7, salidas: 2, rechazos: 1, dentro: 5))
        XCTAssertEqual(resumen.escaneos, 10)
        resumen.contar(.pase(.entrada, ReglasPuertaAyuda.boleto()))
        XCTAssertEqual(resumen.escaneos, 11)
        XCTAssertEqual(resumen.entradas, 8)
    }

    func testLaPuertaRecuerdaLaFuncionYLasCifrasPorCuentaYPorFuncion() throws {
        let nombre = "puerta-recuerdo-" + UUID().uuidString
        let defaults = try XCTUnwrap(UserDefaults(suiteName: nombre))
        addTeardownBlock { defaults.removePersistentDomain(forName: nombre) }

        let ana = PuertaLocal(usuarioId: "usr_ana", defaults: defaults)
        let luis = PuertaLocal(usuarioId: "usr_luis", defaults: defaults)
        XCTAssertNil(ana.funcionRecordada)
        XCTAssertEqual(ana.contadores(evento: "evt_1"), .cero)

        let funcion = FuncionRecordada(id: "evt_1", titulo: "Concierto", inicio: nil, recinto: "Foro")
        ana.guardarFuncionRecordada(funcion)
        ana.guardarContadores(ContadoresPuerta(escaneos: 4, entradas: 3, salidas: 1, rechazos: 0, dentro: 2), evento: "evt_1")
        ana.guardarContadores(ContadoresPuerta(escaneos: 9, entradas: 9, salidas: 0, rechazos: 0, dentro: 9), evento: "evt_2")

        XCTAssertEqual(PuertaLocal(usuarioId: "usr_ana", defaults: defaults).funcionRecordada, funcion)
        XCTAssertEqual(ana.contadores(evento: "evt_1").escaneos, 4)
        XCTAssertEqual(ana.contadores(evento: "evt_2").escaneos, 9, "Cada función lleva sus cifras")
        XCTAssertNil(luis.funcionRecordada, "Otra cuenta no hereda nada")
        XCTAssertEqual(luis.contadores(evento: "evt_1"), .cero)

        // Todas sus llaves se van al eliminar la cuenta (terminan en su id).
        for llave in defaults.dictionaryRepresentation().keys where llave.hasPrefix("puerta.") {
            XCTAssertTrue(LimpiezaLocal.esDeLaPersona(llave, usuarioId: "usr_ana"), llave)
        }

        luis.guardarFuncionRecordada(funcion)
        ana.olvidar()
        XCTAssertNil(ana.funcionRecordada)
        XCTAssertEqual(ana.contadores(evento: "evt_1"), .cero)
        XCTAssertEqual(ana.contadores(evento: "evt_2"), .cero)
        XCTAssertEqual(luis.funcionRecordada, funcion, "Olvidar a una cuenta no toca a otra")
    }

    // MARK: Medidas del veredicto

    func testLaPalabraDelVeredictoCabeEnUnaLineaYCreceConLaPantalla() {
        let telefono = ReglasVeredicto.medidas(ancho: 390, alto: 556, palabra: "PASE")
        XCTAssertGreaterThanOrEqual(telefono.palabra, 40)
        XCTAssertLessThanOrEqual(telefono.palabra, 280)
        XCTAssertLessThanOrEqual(telefono.anchoTexto, ReglasVeredicto.anchoTextoMax)

        let larga = ReglasVeredicto.medidas(ancho: 390, alto: 556, palabra: "REINGRESO")
        XCTAssertLessThan(larga.palabra, telefono.palabra, "Una palabra más larga se achica para caber")

        let tableta = ReglasVeredicto.medidas(ancho: 1024, alto: 900, palabra: "PASE")
        XCTAssertGreaterThan(tableta.palabra, telefono.palabra)
        XCTAssertEqual(tableta.anchoTexto, ReglasVeredicto.anchoTextoMax, "En tableta el texto no se estira a todo lo ancho")
        XCTAssertGreaterThan(tableta.titular, telefono.titular)
    }

    func testLaHojaDelVeredictoCubreMasConLetraGrandeOApaisado() {
        XCTAssertEqual(ReglasVeredicto.fraccionDeAlto(apaisado: false, escalaDeLetra: 1), 0.66)
        XCTAssertEqual(ReglasVeredicto.fraccionDeAlto(apaisado: false, escalaDeLetra: 1.3), 0.86)
        XCTAssertEqual(ReglasVeredicto.fraccionDeAlto(apaisado: false, escalaDeLetra: 1.6), 0.86)
        XCTAssertEqual(ReglasVeredicto.fraccionDeAlto(apaisado: true, escalaDeLetra: 1), 0.92)
        XCTAssertEqual(ReglasVeredicto.letraTope, 1.3)
    }

    func testConLetraGrandeElNombreDeLaFuncionVaEnDosLineasSinFechaNiSede() {
        XCTAssertEqual(ReglasFuncion.lineasDeNombre(escalaDeLetra: 1), 1)
        XCTAssertEqual(ReglasFuncion.lineasDeNombre(escalaDeLetra: 1.3), 2)
        XCTAssertTrue(ReglasFuncion.conDetalle(escalaDeLetra: 1.2))
        XCTAssertFalse(ReglasFuncion.conDetalle(escalaDeLetra: 1.3))
    }
}
