import XCTest
@testable import BlackTicket

// Ronda 8 de la PUERTA (capataz R6, informe B, 19-12-2026): un solo estado de envío (PU6-01), cifras de En vivo de una sola
// base (PU6-02, PU6-10), «sin señal» con dos veredictos distintos (PU6-03), códigos de demostración (PU6-04, PU5-05), hoja
// del veredicto de pantalla completa (PU6-08, PU4-11), colores a 7:1 del quiosco (PU6-05, PU6-06), el historial que dice
// Entrada o Salida (PU4-03, PU3-08). Lógica pura: no dibuja nada ni lee el reloj.

private enum PuertaR8Ayuda {
    static func boleto() -> PuertaBoleto {
        PuertaBoleto(codigo: "BT-7K2M9", seccion: "A", fila: "3", asiento: "12", titular: nil, nota: nil)
    }

    /// Una lectura de En vivo: 100 entraron, 20 salieron, 500 esperados y dos puertas que suman 80 adentro.
    static func enVivo(entraron: Int = 100, salieron: Int = 20, esperados: Int = 500) throws -> PuertaEnVivo {
        let json = """
        {"eventId":"evt_1","admitted":\(entraron),"expected":\(esperados),"remaining":\(max(0, esperados - entraron)),
         "insideNow":\(max(0, entraron - salieron)),"exited":\(salieron),"lastTenMinutes":0,"perMinute":[],
         "byGate":[
           {"zoneId":"z1","name":"Puerta A","admitted":60,"exited":10,"inside":50},
           {"zoneId":"z2","name":"Puerta B","admitted":40,"exited":10,"inside":30}
         ],
         "at":"2026-12-12T03:00:00.000Z"}
        """
        return try JSONDecoder().decode(PuertaEnVivo.self, from: Data(json.utf8))
    }
}

// MARK: PU6-01 · «Todo enviado» solo sin pendientes

final class PuertaR8EnvioTests: XCTestCase {

    func testTodoEnviadoSoloSinNadaPendiente() {
        let e: EstadoDeEnvio = EnvioPuerta.estado(hayRed: true, enCola: 0, sinConfirmar: 0, sincronizando: false)
        XCTAssertEqual(e.texto, "Todo enviado")
        XCTAssertTrue(e.todoEnviado)
        XCTAssertFalse(e.hayPendiente)
    }

    /// La captura del capataz: «Todo enviado» junto a pases que el servidor aún no cuenta. Ya no.
    func testConCeroEnColaPeroPasesSinConfirmarNoDiceTodoEnviado() {
        let e: EstadoDeEnvio = EnvioPuerta.estado(hayRed: true, enCola: 0, sinConfirmar: 2, sincronizando: false)
        XCTAssertEqual(e.texto, "Enviado · esperando al servidor (2)")
        XCTAssertFalse(e.todoEnviado)
        XCTAssertTrue(e.hayPendiente)
        XCTAssertEqual(e.clase, .esperandoAlServidor)
    }

    func testConColaDiceCuantosFaltan() {
        let e: EstadoDeEnvio = EnvioPuerta.estado(hayRed: true, enCola: 3, sinConfirmar: 3, sincronizando: false)
        XCTAssertEqual(e.clase, .enCola)
        XCTAssertEqual(e.texto, ReglasPuerta.estadoDeSincronizacion(hayRed: true, pendientes: 3, sincronizando: false))
        XCTAssertTrue(e.hayPendiente)
        XCTAssertFalse(e.todoEnviado)
    }

    func testMientrasSeEnviaDiceEnviando() {
        let e: EstadoDeEnvio = EnvioPuerta.estado(hayRed: true, enCola: 4, sinConfirmar: 4, sincronizando: true)
        XCTAssertEqual(e.clase, .enviando)
        XCTAssertTrue(e.hayPendiente)
    }

    func testSinSenalYSinNadaPendienteLoDice() {
        let e: EstadoDeEnvio = EnvioPuerta.estado(hayRed: false, enCola: 0, sinConfirmar: 0, sincronizando: false)
        XCTAssertEqual(e.texto, "Sin señal · nada pendiente")
        XCTAssertFalse(e.hayPendiente)
        XCTAssertFalse(e.todoEnviado)
    }

    func testSinSenalConColaDiceCuantosPorEnviar() {
        let e: EstadoDeEnvio = EnvioPuerta.estado(hayRed: false, enCola: 2, sinConfirmar: 2, sincronizando: false)
        XCTAssertEqual(e.texto, "2 por enviar cuando vuelva la señal")
    }

    /// Una cuenta incoherente (cola mayor que los «sin confirmar») no inventa un «Todo enviado».
    func testLaColaSiempreCuentaComoSinConfirmar() {
        let e: EstadoDeEnvio = EnvioPuerta.estado(hayRed: true, enCola: 2, sinConfirmar: 0, sincronizando: false)
        XCTAssertEqual(e.clase, .enCola)
        XCTAssertFalse(e.todoEnviado)
    }

    func testElCierreDeSesionConColaDiceCuantosSePierden() {
        let aviso: String? = EnvioPuerta.avisoDeCierre(enCola: 3, sinConfirmar: 3, hayLista: false, aparato: "iPad")
        XCTAssertTrue(aviso?.contains("3 escaneos sin enviar") ?? false)
        XCTAssertFalse(aviso?.contains("Todo lo escaneado ya se envió") ?? true)
    }

    /// PU6-01: la hoja decía «Todo lo escaneado ya se envió» con 2 pases sin confirmar.
    func testElCierreDeSesionConPasesSinConfirmarNoDiceQueTodoSeEnvio() {
        let aviso: String? = EnvioPuerta.avisoDeCierre(enCola: 0, sinConfirmar: 2, hayLista: true, aparato: "iPad")
        XCTAssertNotNil(aviso)
        XCTAssertFalse(aviso?.contains("Todo lo escaneado ya se envió") ?? true)
        XCTAssertTrue(aviso?.contains("2 pases de este iPad") ?? false)
        XCTAssertTrue(aviso?.contains("se borra al salir") ?? false)
    }

    func testElCierreDeSesionConUnSoloPaseSinConfirmarLoDiceEnSingular() {
        let aviso: String? = EnvioPuerta.avisoDeCierre(enCola: 0, sinConfirmar: 1, hayLista: false, aparato: "teléfono")
        XCTAssertTrue(aviso?.contains("1 pase de este teléfono") ?? false)
    }

    func testElCierreDeSesionSoloAfirmaQueTodoSeEnvioSinNadaPendiente() {
        let aviso: String? = EnvioPuerta.avisoDeCierre(enCola: 0, sinConfirmar: 0, hayLista: true, aparato: "iPad")
        XCTAssertTrue(aviso?.hasPrefix("Todo lo escaneado ya se envió.") ?? false)
        XCTAssertNil(EnvioPuerta.avisoDeCierre(enCola: 0, sinConfirmar: 0, hayLista: false, aparato: "iPad"))
    }

    func testElConteoDeLaColaSumaYRestaPorModo() {
        let a = ConteoDeCola(entradas: 3, salidas: 1)
        let b = ConteoDeCola(entradas: 1, salidas: 2)
        XCTAssertEqual(a.mas(b), ConteoDeCola(entradas: 4, salidas: 3))
        XCTAssertEqual(a.conPase(.salida), ConteoDeCola(entradas: 3, salidas: 2))
        XCTAssertEqual(a.conPase(.entrada), ConteoDeCola(entradas: 4, salidas: 1))
        XCTAssertEqual(a.conPase(.reingreso), ConteoDeCola(entradas: 4, salidas: 1))
        XCTAssertEqual(
            ConteoDeCola.quePartio(antes: a, despues: ConteoDeCola(entradas: 1, salidas: 1)),
            ConteoDeCola(entradas: 2, salidas: 0)
        )
        // Si la cola creció (llegaron escaneos nuevos) no se resta de más.
        XCTAssertEqual(ConteoDeCola.quePartio(antes: a, despues: ConteoDeCola(entradas: 9, salidas: 9)), ConteoDeCola.vacio)
    }
}

// MARK: PU6-02 / PU6-10 · las cifras de En vivo salen de una sola base

final class PuertaR8EnVivoTests: XCTestCase {

    func testSinNadaSinConfirmarLasCifrasSonLasDelServidor() throws {
        let c: CifrasEnVivo = EnVivoPuerta.cifras(try PuertaR8Ayuda.enVivo(), sinConfirmar: ConteoDeCola.vacio)
        XCTAssertEqual(c.entraron, 100)
        XCTAssertEqual(c.salieron, 20)
        XCTAssertEqual(c.dentro, 80)
        XCTAssertEqual(c.faltan, 400)
        XCTAssertNil(c.rotulo)
        XCTAssertEqual(c.filas.count, 2)
        XCTAssertEqual(c.filas.map { (f: FilaDePuertaEnVivo) -> Int in f.dentro }.reduce(0, +), c.dentro)
    }

    func testTodasLasTarjetasSumanLoSinConfirmarYLoDicen() throws {
        let sin = ConteoDeCola(entradas: 2, salidas: 1)
        let c: CifrasEnVivo = EnVivoPuerta.cifras(try PuertaR8Ayuda.enVivo(), sinConfirmar: sin)
        XCTAssertEqual(c.entraron, 102)
        XCTAssertEqual(c.salieron, 21)
        XCTAssertEqual(c.dentro, 81)
        XCTAssertEqual(c.faltan, 398)
        XCTAssertEqual(c.rotulo, "Incluye 3 sin confirmar")
        XCTAssertEqual(c.avance, 102.0 / 500.0, accuracy: 0.0001)
    }

    /// Entraron − salieron = adentro, entraron + faltan = esperados y Σ dentro por puerta = adentro: nada se contradice.
    func testLasCifrasCuadranEntreSi() throws {
        let sin = ConteoDeCola(entradas: 5, salidas: 2)
        let c: CifrasEnVivo = EnVivoPuerta.cifras(try PuertaR8Ayuda.enVivo(), sinConfirmar: sin)
        XCTAssertEqual(c.entraron - c.salieron, c.dentro)
        XCTAssertEqual(c.entraron + c.faltan, c.esperados)
        let suma: Int = c.filas.map { (f: FilaDePuertaEnVivo) -> Int in f.dentro }.reduce(0, +)
        XCTAssertEqual(suma, c.dentro)
    }

    func testLaFilaDeEsteAparatoLlevaLaDiferenciaConSigno() throws {
        let c: CifrasEnVivo = EnVivoPuerta.cifras(
            try PuertaR8Ayuda.enVivo(), sinConfirmar: ConteoDeCola(entradas: 1, salidas: 3)
        )
        let este = c.filas.last
        XCTAssertEqual(este?.esteAparato, true)
        XCTAssertEqual(este?.entraron, 1)
        XCTAssertEqual(este?.salieron, 3)
        XCTAssertEqual(este?.dentro, -2)
    }

    func testAdentroNuncaEsNegativoYFaltanNuncaBajaDeCero() throws {
        let c: CifrasEnVivo = EnVivoPuerta.cifras(
            entraron: 3, salieron: 10, esperados: 2, porPuerta: [], sinConfirmar: ConteoDeCola.vacio
        )
        XCTAssertEqual(c.dentro, 0)
        XCTAssertEqual(c.faltan, 0)
        XCTAssertEqual(c.avance, 1.0, accuracy: 0.0001)
    }

    func testSinEsperadosElAvanceEsCero() {
        let c: CifrasEnVivo = EnVivoPuerta.cifras(
            entraron: 0, salieron: 0, esperados: 0, porPuerta: [], sinConfirmar: ConteoDeCola.vacio
        )
        XCTAssertEqual(c.avance, 0, accuracy: 0.0001)
        XCTAssertEqual(c.dentro, 0)
    }

    func testElEncabezadoYLasTarjetasUsanLaMismaCuentaDeAdentro() {
        let sin = ConteoDeCola(entradas: 2, salidas: 1)
        XCTAssertEqual(EnVivoPuerta.dentro(entraron: 100, salieron: 20, sinConfirmar: sin), 81)
        XCTAssertEqual(EnVivoPuerta.dentro(entraron: 0, salieron: 5, sinConfirmar: ConteoDeCola.vacio), 0)
    }

    func testElRotuloDeSinConfirmar() {
        XCTAssertNil(EnVivoPuerta.rotulo(0))
        XCTAssertNil(EnVivoPuerta.rotulo(-1))
        XCTAssertEqual(EnVivoPuerta.rotulo(1), "Incluye 1 sin confirmar")
        XCTAssertEqual(EnVivoPuerta.rotulo(4), "Incluye 4 sin confirmar")
    }

    /// PU6-10: antes un «4» verde sin rótulo a la derecha de cada puerta. Ahora todo lleva su palabra.
    func testCadaPuertaLeeEntraronSalieronDentroConRotulo() {
        let fila = FilaDePuertaEnVivo(
            id: "z1", nombre: "Puerta A", entraron: 5, salieron: 1, dentro: 4, esteAparato: false
        )
        XCTAssertEqual(EnVivoPuerta.renglonDePuerta(fila), "Entraron 5 · Salieron 1 · Dentro 4")
    }

    func testLaFilaDeEsteAparatoMuestraElSignoDeDentro() {
        let resta = FilaDePuertaEnVivo(
            id: "este-aparato", nombre: "Este aparato · sin confirmar", entraron: 0, salieron: 1, dentro: -1, esteAparato: true
        )
        XCTAssertEqual(EnVivoPuerta.renglonDePuerta(resta), "Entraron 0 · Salieron 1 · Dentro −1")
        XCTAssertEqual(EnVivoPuerta.conSigno(2), "+2")
        XCTAssertEqual(EnVivoPuerta.conSigno(-1), "−1")
        XCTAssertEqual(EnVivoPuerta.conSigno(0), "0")
    }
}

// MARK: PU6-03 · «REPITE EL ESCANEO» y «PASA SIN CONFIRMAR» no se parecen

final class PuertaR8SinSenalTests: XCTestCase {

    func testElAvisoSinSenalDiceRepiteElEscaneoConElChipSinSenal() {
        let aviso = AvisoPuerta(titulo: "SIN SEÑAL", detalle: "x", tipo: .sinSenal)
        let c: CabeceraDeAviso = SinSenalPuerta.cabecera(de: aviso)
        XCTAssertEqual(c.palabra, "REPITE EL ESCANEO")
        XCTAssertEqual(c.chip, "SIN SEÑAL")
        XCTAssertNil(c.accion, "La palabra grande ya es la orden: no hay caja que la repita")
    }

    func testLosOtrosAvisosConservanSuTitularYLlevanLaOrdenEnCaja() {
        let aviso = AvisoPuerta(titulo: "SESIÓN VENCIDA", detalle: "x", tipo: .sesionVencida)
        let c: CabeceraDeAviso = SinSenalPuerta.cabecera(de: aviso)
        XCTAssertEqual(c.palabra, "SESIÓN VENCIDA")
        XCTAssertNil(c.chip)
        XCTAssertEqual(c.accion, ReglasPuerta.accionDeAviso(.sesionVencida))
    }

    func testElTitularDelPaseSinConfirmarDependeDeLaAccion() {
        XCTAssertEqual(SinSenalPuerta.titularSinConfirmar(.entrada), "PASA SIN CONFIRMAR")
        XCTAssertEqual(SinSenalPuerta.titularSinConfirmar(.salida), "SALE SIN CONFIRMAR")
        XCTAssertEqual(SinSenalPuerta.titularSinConfirmar(.reingreso), "REINGRESA SIN CONFIRMAR")
    }

    func testLosDosVeredictosNoSePareceniEnTitularNiEnFondoNiEnIcono() {
        XCTAssertNotEqual(SinSenalPuerta.repite, SinSenalPuerta.titularSinConfirmar(.entrada))
        XCTAssertNotEqual(SinSenalPuerta.fondoRepite, SinSenalPuerta.fondoSinConfirmar)
        XCTAssertNotEqual(SinSenalPuerta.fondoSinConfirmar, SinSenalPuerta.fondoPase)
        XCTAssertNotEqual(SinSenalPuerta.iconoRepite, SinSenalPuerta.iconoSinConfirmar)
    }

    func testLaCabeceraDelPaseSinConfirmarUsaElTitularNuevoYElChip() {
        let p: PresentacionPase = ReglasPuerta.presentacionDePase(accion: .reingreso, sinRed: true, firmaVerificada: false)
        XCTAssertEqual(p.cabecera.palabra, "REINGRESA SIN CONFIRMAR")
        XCTAssertEqual(p.cabecera.segunda, "SIN SEÑAL")
    }

    /// Texto blanco sobre cada fondo del veredicto: 7:1 o más (se lee de lejos y con sol).
    func testElTextoBlancoPasaSieteAUnoSobreCadaFondo() {
        let fondos: [UInt32] = [
            SinSenalPuerta.fondoRepite, SinSenalPuerta.fondoSinConfirmar, SinSenalPuerta.fondoPase, SinSenalPuerta.fondoRechazo,
        ]
        for fondo in fondos {
            XCTAssertGreaterThanOrEqual(contrasteWcag(0xFFFFFF, fondo), QuioscoPuerta.contrasteMinimo, "fondo \(String(fondo, radix: 16))")
        }
    }
}

// MARK: PU6-04 / PU5-05 · códigos de demostración

final class PuertaR8CodigosDemoTests: XCTestCase {

    func testCadaCodigoSeInterpretaConSuNombre() {
        XCTAssertEqual(CodigoDemoPuerta.interpretar("demo:pase"), .pase)
        XCTAssertEqual(CodigoDemoPuerta.interpretar("demo:entrada"), .entrada)
        XCTAssertEqual(CodigoDemoPuerta.interpretar("demo:salida"), .salida)
        XCTAssertEqual(CodigoDemoPuerta.interpretar("demo:yaentro"), .yaEntro)
        XCTAssertEqual(CodigoDemoPuerta.interpretar("demo:rechazo"), .rechazo)
        XCTAssertEqual(CodigoDemoPuerta.interpretar("demo:noboleto"), .noEsBoleto)
        XCTAssertEqual(CodigoDemoPuerta.interpretar("demo:repite"), .repite)
        XCTAssertEqual(CodigoDemoPuerta.interpretar("demo:vencida"), .vencida)
        XCTAssertEqual(CodigoDemoPuerta.interpretar("demo:sinpermiso"), .sinPermiso)
        XCTAssertEqual(CodigoDemoPuerta.interpretar("demo:sinconfirmar"), .sinConfirmar)
        XCTAssertEqual(CodigoDemoPuerta.interpretar("demo:sinred"), .sinRed)
    }

    func testLosNombresAntiguosSiguenFuncionando() {
        XCTAssertEqual(CodigoDemoPuerta.interpretar("demo:aviso"), .repite)
        XCTAssertEqual(CodigoDemoPuerta.interpretar("demo:sinred"), .sinRed)
    }

    /// La causa de PU6-04: el campo no se vaciaba y el capturador pegaba un código tras otro. Se queda con el último.
    func testUnCodigoPegadoAlAnteriorSeQuedaConElUltimo() {
        XCTAssertEqual(CodigoDemoPuerta.interpretar("demo:pasedemo:rechazo"), .rechazo)
        XCTAssertEqual(CodigoDemoPuerta.interpretar("demo:rechazodemo:avisodemo:sinred"), .sinRed)
        XCTAssertEqual(CodigoDemoPuerta.interpretar("  DEMO:Pase  "), .pase)
    }

    func testUnTextoConDemoNuncaVaAlServidorAunqueNoSeaUnCodigoConocido() {
        XCTAssertTrue(CodigoDemoPuerta.esDeDemostracion("demo:xyz"))
        XCTAssertNil(CodigoDemoPuerta.interpretar("demo:xyz"))
        XCTAssertTrue(CodigoDemoPuerta.esDeDemostracion("demo:pasedemo:rechazo"))
        XCTAssertFalse(CodigoDemoPuerta.esDeDemostracion("BT-7K2M9"))
        XCTAssertNil(CodigoDemoPuerta.interpretar("BT-7K2M9"))
        XCTAssertNil(CodigoDemoPuerta.interpretar(""))
    }

    /// El capturador reconoce el campo por el marcador y no borra nada si el valor empieza con «DEBUG».
    func testElMarcadorDelCampoEsElQueEsperaElCapturador() {
        XCTAssertTrue(CodigoDemoPuerta.marcador.hasPrefix("DEBUG"))
        XCTAssertTrue(CodigoDemoPuerta.marcador.contains("demo:pase"))
    }

    func testLaTablaTraeCadaCodigoUnaVez() {
        var codigos: [String] = []
        for fila in CodigoDemoPuerta.tabla { codigos.append(fila.codigo) }
        XCTAssertEqual(Set(codigos).count, codigos.count)
        for caso in CodigoDemoPuerta.allCases {
            XCTAssertTrue(codigos.contains("demo:" + caso.rawValue), "falta demo:\(caso.rawValue) en la tabla")
        }
        for codigo in codigos {
            XCTAssertNotNil(CodigoDemoPuerta.interpretar(codigo), codigo)
        }
    }
}

// MARK: PU6-08 / PU4-11 · la hoja del veredicto

final class PuertaR8HojaDelVeredictoTests: XCTestCase {

    func testEnTabletaAcostadoOConLetraGrandeLaHojaCubreTodo() {
        XCTAssertTrue(HojaVeredicto.cubreTodo(apaisado: false, escalaDeLetra: 1.0, tableta: true))
        XCTAssertTrue(HojaVeredicto.cubreTodo(apaisado: true, escalaDeLetra: 1.0, tableta: false))
        XCTAssertTrue(HojaVeredicto.cubreTodo(apaisado: false, escalaDeLetra: 1.35, tableta: false))
        XCTAssertTrue(HojaVeredicto.cubreTodo(apaisado: false, escalaDeLetra: 3.12, tableta: false))
    }

    func testDePieYConLetraNormalLaHojaSigueSiendoParcial() {
        XCTAssertFalse(HojaVeredicto.cubreTodo(apaisado: false, escalaDeLetra: 1.0, tableta: false))
        XCTAssertFalse(HojaVeredicto.cubreTodo(apaisado: false, escalaDeLetra: 1.24, tableta: false))
        let sinAviso = HojaVeredicto.fraccion(apaisado: false, escalaDeLetra: 1.0, tableta: false, conAviso: false)
        let conAviso = HojaVeredicto.fraccion(apaisado: false, escalaDeLetra: 1.0, tableta: false, conAviso: true)
        XCTAssertEqual(sinAviso, ReglasVeredicto.fraccionDeAlto(apaisado: false, escalaDeLetra: 1.0, tableta: false, conAviso: false))
        XCTAssertEqual(conAviso, ReglasVeredicto.fraccionDeAlto(apaisado: false, escalaDeLetra: 1.0, tableta: false, conAviso: true))
        XCTAssertLessThan(sinAviso, 1)
    }

    func testCuandoCubreTodoLaFraccionEsUno() {
        XCTAssertEqual(HojaVeredicto.fraccion(apaisado: true, escalaDeLetra: 1.0, tableta: false, conAviso: true), 1)
        XCTAssertEqual(HojaVeredicto.fraccion(apaisado: false, escalaDeLetra: 1.0, tableta: true, conAviso: false), 1)
        XCTAssertEqual(HojaVeredicto.fraccion(apaisado: false, escalaDeLetra: 2.0, tableta: false, conAviso: false), 1)
    }

    func testElAltoUtilDescuentaLaIslaYLaBarraDeInicio() {
        XCTAssertEqual(HojaVeredicto.altoUtil(altoHoja: 852, margenArriba: 59, margenAbajo: 34), 759)
        XCTAssertEqual(HojaVeredicto.altoUtil(altoHoja: 560, margenArriba: 0, margenAbajo: 34), 526)
        XCTAssertEqual(HojaVeredicto.altoUtil(altoHoja: 20, margenArriba: 59, margenAbajo: 34), 0)
    }

    func testElIconoVaArribaSoloConLaHojaAlta() {
        XCTAssertFalse(HojaVeredicto.iconoArriba(altoUtil: 399))
        XCTAssertTrue(HojaVeredicto.iconoArriba(altoUtil: 400))
    }
}

// MARK: PU6-05 / PU6-06 · colores del quiosco a 7:1

final class PuertaR8QuioscoTests: XCTestCase {

    private let superficieDeLaPuerta: UInt32 = 0x151C24

    func testElMarcadorDelCampoDeBusquedaPasaSieteAUno() {
        let marcador: UInt32 = QuioscoPuerta.marcadorLegible(sobre: superficieDeLaPuerta)
        XCTAssertGreaterThanOrEqual(contrasteWcag(marcador, superficieDeLaPuerta), 7.0)
        // El gris de antes, (85,90,98), daba 2.47:1.
        XCTAssertLessThan(contrasteWcag(0x555A62, superficieDeLaPuerta), 3.0)
    }

    func testElMarcadorDeBusquedaDiceLoMismoEnTodaLetra() {
        XCTAssertEqual(QuioscoPuerta.marcadorDeBusqueda, "Nombre, correo o código")
    }

    func testElTextoDeCadaChipDeEstadoPasaSieteAUnoContraSuFondo() {
        let colores: [UInt32] = [0x4ADE80, 0xF2B54A, 0x7FC4FF, 0xFF6B6B]
        for color in colores {
            let fondo: UInt32 = QuioscoPuerta.fondoDeChip(color: color, superficie: superficieDeLaPuerta)
            let texto: UInt32 = QuioscoPuerta.textoDeChip(color: color, superficie: superficieDeLaPuerta)
            XCTAssertGreaterThanOrEqual(contrasteWcag(texto, fondo), 7.0, "chip \(String(color, radix: 16))")
        }
    }

    func testElFondoDelChipEsElColorAl16PorCientoSobreLaSuperficie() {
        XCTAssertEqual(QuioscoPuerta.fondoDeChip(color: 0x4ADE80, superficie: 0x151C24), QuioscoPuerta.mezclar(0x151C24, 0x4ADE80, 0.16))
        XCTAssertEqual(QuioscoPuerta.mezclar(0x000000, 0xFFFFFF, 0), 0x000000)
        XCTAssertEqual(QuioscoPuerta.mezclar(0x000000, 0xFFFFFF, 1), 0xFFFFFF)
    }

    func testLasMedidasMinimasDelQuiosco() {
        XCTAssertEqual(QuioscoPuerta.letraMinima, 16)
        XCTAssertEqual(QuioscoPuerta.toqueMinimo, 48)
        XCTAssertEqual(QuioscoPuerta.contrasteMinimo, 7.0)
    }
}

// MARK: PU6-07 · el copy del banner

final class PuertaR8BannerTests: XCTestCase {

    func testElAvisoDeLaListaSinSenalDiceCuandoSeDescarga() {
        XCTAssertEqual(
            TextosPuertaR8.listaSinSenalDelDiaDelEvento,
            "La lista para trabajar sin señal se descarga el día del evento."
        )
        XCTAssertFalse(TextosPuertaR8.listaSinSenalDelDiaDelEvento.contains("claves"))
    }
}

// MARK: PU4-03 / PU3-08 · el historial dice Entrada o Salida en cada fila

final class PuertaR8HistorialTests: XCTestCase {

    func testUnPaseDiceLaAccionQueRegistroElServidor() {
        let boleto = PuertaR8Ayuda.boleto()
        XCTAssertEqual(HistorialPuertaR8.etiquetaDeModo(resultado: .pase(.salida, boleto), modo: .entrada), "Salida")
        XCTAssertEqual(HistorialPuertaR8.etiquetaDeModo(resultado: .pase(.entrada, boleto), modo: .salida), "Entrada")
        XCTAssertEqual(HistorialPuertaR8.etiquetaDeModo(resultado: .pase(.reingreso, boleto), modo: nil), "Entrada")
    }

    func testUnRechazoYUnAvisoDicenElModoConQueSeEscaneo() {
        let rechazo: ResultadoPuerta = .rechazo(RechazoPuerta(titulo: "YA ENTRÓ", detalle: "x"))
        let aviso: ResultadoPuerta = .aviso(AvisoPuerta(titulo: "SIN SEÑAL", detalle: "x", tipo: .sinSenal))
        XCTAssertEqual(HistorialPuertaR8.etiquetaDeModo(resultado: rechazo, modo: .salida), "Salida")
        XCTAssertEqual(HistorialPuertaR8.etiquetaDeModo(resultado: aviso, modo: .entrada), "Entrada")
    }

    func testUnRegistroViejoSinModoNoInventaNada() {
        let rechazo: ResultadoPuerta = .rechazo(RechazoPuerta(titulo: "YA ENTRÓ", detalle: "x"))
        XCTAssertNil(HistorialPuertaR8.etiquetaDeModo(resultado: rechazo, modo: nil))
        let registro = RegistroEscaneoPuerta(id: 1, ms: 1_000, resultado: rechazo, sinRed: false)
        XCTAssertNil(registro.etiquetaDeModo)
    }

    func testElRegistroLeeSuEtiquetaDeLaMismaRegla() {
        let registro = RegistroEscaneoPuerta(
            id: 2, ms: 2_000, resultado: .pase(.salida, PuertaR8Ayuda.boleto()), sinRed: false, modo: .salida
        )
        XCTAssertEqual(registro.etiquetaDeModo, "Salida")
    }
}
