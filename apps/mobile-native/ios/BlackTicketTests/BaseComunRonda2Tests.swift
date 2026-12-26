import XCTest
import UIKit
@testable import BlackTicket

/// Base común de la ronda 2 (gemela de `ComunTest.kt` y `FormatoEquipo` de Android): precios, porcentaje,
/// celular, iniciales, calendario de México, apariencia, escala de letra y fuentes.
final class BaseComunRonda2Tests: XCTestCase {

    // MARK: Precios: un solo formateador

    /// MAPA-R4-03: un precio de boleto siempre lleva centavos, redondo o no (una sola regla en toda la interfaz).
    func testPrecioSiempreConCentavos() {
        XCTAssertEqual(Formato.precio(983), "$983.00")
        XCTAssertEqual(Formato.precio(1600), "$1,600.00")
        XCTAssertEqual(Formato.precio(0), "$0.00")
    }

    func testPrecioConCentavosCuandoLosTiene() {
        XCTAssertEqual(Formato.precio(982.8), "$982.80")
        XCTAssertEqual(Formato.precio(1965.6), "$1,965.60")
    }

    func testPrecioRedondeaElRuidoDeFlotantes() {
        // 982.9999999 son 983 pesos: no debe salir «$982.99» ni «$983.0000001».
        XCTAssertEqual(Formato.precio(982.9999999), "$983.00")
        XCTAssertEqual(Formato.precio(0.1 + 0.2), "$0.30")
    }

    func testPesosPuedeForzarDecimales() {
        XCTAssertEqual(Formato.pesos(5, decimales: 2), "$5.00")
        XCTAssertEqual(Formato.pesos(1234.5), "$1,234.50")
    }

    // MARK: Porcentaje: una sola función

    func testPorcentajeRedondeaNoTrunca() {
        XCTAssertEqual(Formato.pct(parte: 1, total: 3), 33)
        XCTAssertEqual(Formato.pct(parte: 2, total: 3), 67)
        XCTAssertEqual(Formato.pct(parte: 43, total: 100), 43)
        XCTAssertEqual(Formato.pct(parte: 8, total: 18), 44)
    }

    func testPorcentajeSinTotalEsCero() {
        XCTAssertEqual(Formato.pct(parte: 5, total: 0), 0)
        XCTAssertEqual(Formato.pct(parte: 5, total: -3), 0)
    }

    func testPorcentajeYaCalculadoSeAcotaEntre0y100() {
        XCTAssertEqual(Formato.pct(42.5), 43)
        XCTAssertEqual(Formato.pct(42.4), 42)
        XCTAssertEqual(Formato.pct(150), 100)
        XCTAssertEqual(Formato.pct(-5), 0)
        XCTAssertEqual(Formato.pct(Double.nan), 0)
    }

    func testTextoDePorcentajeYVariacion() {
        XCTAssertEqual(Formato.pctTexto(42), "42 %")
        XCTAssertEqual(Formato.variacion(12.4), "▲ 12 %")
        XCTAssertEqual(Formato.variacion(-7.6), "▼ 8 %")
        XCTAssertEqual(Formato.variacion(0), "▲ 0 %")
        XCTAssertNil(Formato.variacion(nil))
    }

    func testBoletosEnSingularYPlural() {
        XCTAssertEqual(Formato.boletos(1), "1 boleto")
        XCTAssertEqual(Formato.boletos(0), "0 boletos")
        XCTAssertEqual(Formato.boletos(1234), "1,234 boletos")
    }

    // MARK: Celular

    func testCelularSeEscribeEnBloques3_3_4() {
        XCTAssertEqual(ValidadorRegistro.celularConFormato("2221234567"), "222 123 4567")
        XCTAssertEqual(ValidadorRegistro.celularConFormato("22212"), "222 12")
        XCTAssertEqual(ValidadorRegistro.celularConFormato("222 123 4567 89"), "222 123 4567")
        XCTAssertEqual(ValidadorRegistro.celularConFormato("+52 222 123 4567"), "222 123 4567")
    }

    func testMensajesDeCelularYCorreoPorCampo() {
        XCTAssertEqual(ValidadorRegistro.errorCelular(""), "Escribe tu celular.")
        XCTAssertEqual(ValidadorRegistro.errorCelular("222 123"), "El celular lleva 10 dígitos.")
        XCTAssertNil(ValidadorRegistro.errorCelular("222 123 4567"))
        XCTAssertEqual(ValidadorRegistro.errorCorreo("  "), "Escribe tu correo.")
        XCTAssertEqual(ValidadorRegistro.errorCorreo("ana@"), "Revisa el correo: falta el @ o el dominio.")
        XCTAssertNil(ValidadorRegistro.errorCorreo("ana@ejemplo.com"))
        XCTAssertEqual(ValidadorRegistro.errorTexto("  ", falta: "Escribe tu nombre."), "Escribe tu nombre.")
        XCTAssertNil(ValidadorRegistro.errorTexto("Ana", falta: "Escribe tu nombre."))
        XCTAssertEqual(ValidadorRegistro.errorClaveNueva(""), "Escribe una contraseña.")
        XCTAssertEqual(ValidadorRegistro.errorClaveNueva("corta"), "Necesita 8 caracteres o más.")
        XCTAssertNil(ValidadorRegistro.errorClaveNueva("contraseña1"))
    }

    func testCelularDelPerfilSeEscribeConLadaYEspacios() {
        XCTAssertEqual(formatoCelularMx("+525512345678"), "+52 551 234 5678")
        XCTAssertEqual(formatoCelularMx("5512345678"), "+52 551 234 5678")
        XCTAssertEqual(formatoCelularMx("123"), "123")
    }

    // MARK: Iniciales del avatar

    func testInicialesSalenDelNombreNoDelCorreo() {
        XCTAssertEqual(inicialesDe(nombre: "Ana Pérez López", correo: "comprador@demo.com"), "AP")
        XCTAssertEqual(inicialesDe(nombre: "ana", correo: nil), "A")
        XCTAssertEqual(inicialesDe(nombre: "Comprador de Prueba", correo: nil), "CP")
        XCTAssertEqual(inicialesDe(nombre: "Ana de la Cruz", correo: nil), "AC")
        XCTAssertEqual(inicialesDe(nombre: "Álvaro Núñez", correo: nil), "ÁN")
        XCTAssertEqual(inicialesDe(nombre: "  Luis   Soto ", correo: nil), "LS")
    }

    func testInicialesSinNombreUsanUnaLetraDelCorreo() {
        XCTAssertEqual(inicialesDe(nombre: nil, correo: "comprador@demo.com"), "C")
        XCTAssertEqual(inicialesDe(nombre: "   ", correo: "zoe@demo.com"), "Z")
        XCTAssertEqual(inicialesDe(nombre: nil, correo: nil), "?")
    }

    // MARK: Calendario de México

    private func instante(_ iso: String) -> Date { Formato.fecha(iso)! }

    func testElDiaDeMexicoNoEsElDeUTC() {
        // 05:59:59 UTC del 13 son las 23:59:59 del 12 en México (UTC-6, sin horario de verano).
        XCTAssertEqual(Formato.fechaIsoDelDiaMx(instante("2026-12-13T05:59:59.000Z")), "2026-12-12")
        XCTAssertEqual(Formato.fechaIsoDelDiaMx(instante("2026-12-13T06:00:00.000Z")), "2026-12-13")
    }

    func testDosInstantesDelMismoDiaDanElMismoNumeroDeDia() {
        let a = Formato.diaDelCalendarioMx(instante("2026-12-13T06:00:00.000Z"))
        let b = Formato.diaDelCalendarioMx(instante("2026-12-14T05:59:00.000Z"))
        let c = Formato.diaDelCalendarioMx(instante("2026-12-14T06:00:00.000Z"))
        XCTAssertEqual(a, b)
        XCTAssertEqual(c, a + 1)
    }

    func testInicioDelDiaYMismaHoraDeAyer() {
        let ahora = instante("2026-12-13T15:00:00.000Z") // 09:00 en México
        XCTAssertEqual(Formato.inicioDelDiaMx(ahora), instante("2026-12-13T06:00:00.000Z"))
        XCTAssertEqual(Formato.inicioDelDiaMx(ahora, diasAtras: 1), instante("2026-12-12T06:00:00.000Z"))
        XCTAssertEqual(Formato.mismaHoraHaceMx(ahora, diasAtras: 1), instante("2026-12-12T15:00:00.000Z"))
        XCTAssertEqual(Formato.mismaHoraHaceMx(ahora, diasAtras: 7), instante("2026-12-06T15:00:00.000Z"))
    }

    func testDiasRelativosSeContanPorCalendarioNoPorBloquesDe24Horas() {
        let evento = "2026-12-14T02:00:00.000Z" // sábado 13 a las 20:00 en México
        // A la 01:00 del día 13 (07:00 UTC) el evento ya es «hoy», aunque falten 19 horas.
        XCTAssertEqual(Formato.diasDeCalendarioHasta(evento, ahora: instante("2026-12-13T07:00:00.000Z")), 0)
        // A las 23:00 del 12 (05:00 UTC del 13) es «mañana», aunque falten 21 horas.
        XCTAssertEqual(Formato.diasDeCalendarioHasta(evento, ahora: instante("2026-12-13T05:00:00.000Z")), 1)
        XCTAssertNil(Formato.diasDeCalendarioHasta(nil, ahora: Date()))
    }

    func testCuandoEmpieza() {
        XCTAssertEqual(Formato.cuandoEmpieza(0), "hoy")
        XCTAssertEqual(Formato.cuandoEmpieza(1), "mañana")
        XCTAssertEqual(Formato.cuandoEmpieza(3), "en 3 días")
        XCTAssertEqual(Formato.cuandoEmpieza(-1), "ayer")
        XCTAssertEqual(Formato.cuandoEmpieza(-4), "hace 4 días")
    }

    func testHoraDelDiaEnMexico() {
        XCTAssertEqual(Formato.horaDelDiaMx(instante("2026-12-13T15:30:00.000Z")), 9)
        XCTAssertEqual(Formato.horaDelDiaMx(instante("2026-12-13T05:59:00.000Z")), 23)
    }

    func testDiaCortoYEventoEnHoraDeMexico() {
        XCTAssertEqual(Formato.diaCorto("2026-12-12"), "sáb 12 dic")
        XCTAssertEqual(Formato.diaYMes("2026-12-14T02:00:00.000Z")?.dia, "13")
        XCTAssertEqual(Formato.diaYMes("2026-12-14T02:00:00.000Z")?.mes, "DIC")
    }

    // MARK: Escala de letra

    func testHaySieteTamanosDeLetra() {
        XCTAssertEqual(TamanoTipo.allCases.map { Int($0.rawValue) }.sorted(by: >), [48, 28, 24, 20, 16, 14, 12])
    }

    func testUnTamanoSueltoCaeEnLaEscala() {
        XCTAssertEqual(TamanoTipo.masCercano(a: 11), .etiqueta)
        XCTAssertEqual(TamanoTipo.masCercano(a: 12), .etiqueta)
        XCTAssertEqual(TamanoTipo.masCercano(a: 13), .secundario)
        XCTAssertEqual(TamanoTipo.masCercano(a: 15), .secundario)
        XCTAssertEqual(TamanoTipo.masCercano(a: 17), .cuerpo)
        XCTAssertEqual(TamanoTipo.masCercano(a: 19), .subtitulo)
        XCTAssertEqual(TamanoTipo.masCercano(a: 22), .subtitulo)
        XCTAssertEqual(TamanoTipo.masCercano(a: 26), .grande)
        XCTAssertEqual(TamanoTipo.masCercano(a: 34), .titulo)
        XCTAssertEqual(TamanoTipo.masCercano(a: 50), .display)
    }

    func testEspaciadoEsMultiploDe8ConUnaExcepcion() {
        for valor in [Esp.s, Esp.m, Esp.l, Esp.xl, Esp.xxl] {
            XCTAssertEqual(valor.truncatingRemainder(dividingBy: 8), 0)
        }
        XCTAssertEqual(Esp.mini, 4)
        XCTAssertEqual(Esp.margen, 16)
        XCTAssertEqual(Alto.campo, 56)
        XCTAssertEqual(Alto.boton, 56)
        XCTAssertGreaterThanOrEqual(Alto.toque, 44)
    }

    // MARK: La letra Archivo está empaquetada y registrada

    func testLasSieteFuentesDeArchivoSeRegistran() {
        let nombres = [
            Tipografia.Familia.regular, Tipografia.Familia.medium, Tipografia.Familia.semibold,
            Tipografia.Familia.bold, Tipografia.Familia.condSemibold, Tipografia.Familia.condBold,
            Tipografia.Familia.condExtrabold,
        ]
        for nombre in nombres {
            XCTAssertNotNil(UIFont(name: nombre, size: 16), "No se encontró la fuente \(nombre): revisa Info.plist (UIAppFonts) y Resources/Fonts")
        }
    }

    func testCadaPesoEligeSuPropiaFuente() {
        XCTAssertEqual(Tipografia.nombreTexto(.regular), Tipografia.Familia.regular)
        XCTAssertEqual(Tipografia.nombreTexto(.medium), Tipografia.Familia.medium)
        XCTAssertEqual(Tipografia.nombreTexto(.semibold), Tipografia.Familia.semibold)
        XCTAssertEqual(Tipografia.nombreTexto(.bold), Tipografia.Familia.bold)
        XCTAssertEqual(Tipografia.nombreTitulo(.heavy), Tipografia.Familia.condExtrabold)
        XCTAssertEqual(Tipografia.nombreTitulo(.bold), Tipografia.Familia.condBold)
    }

    // MARK: Apariencia y pieles

    /// La apariencia (Automática, Clara, Oscura) cambia algo solo en el admin y en el comprador (Noche y Marfil); las demás
    /// pieles son una sola.
    func testApariciaSoloAfectaAlAdminYAlComprador() {
        XCTAssertTrue(Pieles.tieneVariantes(.admin))
        XCTAssertTrue(Pieles.tieneVariantes(.comprador))
        XCTAssertNotEqual(Pieles.de(.comprador, oscuro: true), Pieles.de(.comprador, oscuro: false))
        for p in [Perfil.promotor, .taquilla, .puerta] {
            XCTAssertFalse(Pieles.tieneVariantes(p))
            XCTAssertEqual(Pieles.de(p, oscuro: true), Pieles.de(p, oscuro: false))
        }
    }

    /// Sin elegir nada, el comprador se ve en Noche (la marca) y no sigue al teléfono; al elegir, manda su elección.
    func testElCompradorSinElegirEsNocheYElAdminSigueAutomatico() {
        let defaults = UserDefaults(suiteName: "bt.test.apariencia.\(UUID().uuidString)")!
        let apariencia = Apariencia(defaults: defaults)
        XCTAssertEqual(apariencia.modoEfectivo(para: .comprador), .oscuro)
        XCTAssertEqual(apariencia.modoEfectivo(para: .admin), .automatico)
        apariencia.elegir(.claro)
        XCTAssertEqual(apariencia.modoEfectivo(para: .comprador), .claro)
        XCTAssertEqual(apariencia.modoEfectivo(para: .admin), .claro)
    }

    func testAdminOscuroTraeLosColoresDeAndroid() {
        let oscura = Pieles.de(.admin, oscuro: true)
        XCTAssertTrue(oscura.oscura)
        XCTAssertEqual(oscura.hex.fondo, 0x121210)
        XCTAssertEqual(oscura.hex.tinta, 0xF2EEE6)
        XCTAssertEqual(oscura.hex.acento, 0xC4A882)
        XCTAssertFalse(Pieles.de(.admin, oscuro: false).oscura)
        XCTAssertEqual(Pieles.de(.admin).hex.fondo, 0xF6F3EE)
    }

    func testModoDeApariencia() {
        XCTAssertEqual(ModoApariencia.deClave("oscuro"), .oscuro)
        XCTAssertEqual(ModoApariencia.deClave("claro"), .claro)
        XCTAssertEqual(ModoApariencia.deClave(nil), .automatico)
        XCTAssertEqual(ModoApariencia.deClave("otra"), .automatico)
        XCTAssertTrue(ModoApariencia.automatico.resolverOscuro(sistemaOscuro: true))
        XCTAssertFalse(ModoApariencia.automatico.resolverOscuro(sistemaOscuro: false))
        XCTAssertFalse(ModoApariencia.claro.resolverOscuro(sistemaOscuro: true))
        XCTAssertTrue(ModoApariencia.oscuro.resolverOscuro(sistemaOscuro: false))
        XCTAssertNil(ModoApariencia.automatico.esquemaForzado)
    }

    @MainActor
    func testLaApariciaSeGuardaYSeLee() {
        let defaults = UserDefaults(suiteName: "BaseComunRonda2Tests.apariencia")!
        defaults.removePersistentDomain(forName: "BaseComunRonda2Tests.apariencia")
        let a = Apariencia(defaults: defaults)
        XCTAssertEqual(a.modo, .automatico)
        a.elegir(.oscuro)
        XCTAssertEqual(a.modo, .oscuro)
        XCTAssertEqual(Apariencia(defaults: defaults).modo, .oscuro)
        defaults.removePersistentDomain(forName: "BaseComunRonda2Tests.apariencia")
    }

    // MARK: Perfil: eliminar cuenta y enlaces

    // «Eliminar mi cuenta» ya no pide escribir ELIMINAR ni abre un correo: llama a `DELETE /auth/me` y reconfirma con la
    // contraseña o con Apple/Google. Sus pruebas están en `EliminarCuentaTests`.

    func testEnlacesLegalesYDeSoporte() {
        XCTAssertTrue(Legal.terminos.absoluteString.hasSuffix("/terminos"))
        XCTAssertTrue(Legal.privacidad.absoluteString.hasSuffix("/privacidad"))
        XCTAssertEqual(PaginaLegal.de(Legal.terminos), .terminos)
        XCTAssertEqual(PaginaLegal.de(Legal.privacidad), .privacidad)
        XCTAssertNil(PaginaLegal.de(URL(string: "https://ejemplo.mx/otra")!))

        let correo = Soporte.urlCorreo(para: "soporte@dominio.mx", asunto: "Ayuda con Black Ticket", cuerpo: "Hola\nGracias")
        XCTAssertEqual(correo?.scheme, "mailto")
        XCTAssertTrue(correo?.absoluteString.hasPrefix("mailto:soporte@dominio.mx?") ?? false)
        XCTAssertTrue(correo?.absoluteString.contains("subject=Ayuda%20con%20Black%20Ticket") ?? false)

        let wa = Soporte.urlWhatsApp(digitos: "+52 55 1234 5678", mensaje: "Hola")
        XCTAssertEqual(wa?.absoluteString, "https://wa.me/525512345678?text=Hola")

        let baja = Soporte.urlBajaDeCuenta(nombre: "Ana Pérez", correo: "ana@ejemplo.com")?.absoluteString ?? ""
        XCTAssertTrue(baja.contains("ana@ejemplo.com"))
        XCTAssertTrue(baja.contains("Baja"))
    }

    func testPerfilYColorDelAvatarEnClaroYOscuro() {
        XCTAssertNotEqual(Perfil.admin.color(oscuro: false), Perfil.admin.color(oscuro: true))
        XCTAssertEqual(Perfil.puerta.color(oscuro: false), Perfil.puerta.color(oscuro: true))
    }

    // MARK: Sonido y vibración del equipo

    func testCadaTonoGeneraLasMuestrasDeSuDuracion() {
        let pase = generarMuestras(trozosDe(.pase))
        XCTAssertEqual(pase.count, frecuenciaDeMuestreo * 90 / 1000 + frecuenciaDeMuestreo * 170 / 1000)
        XCTAssertTrue(pase.contains { $0 != 0 })
        XCTAssertEqual(pase.first, 0, "La rampa de entrada empieza en silencio")
        for tono in Tono.allCases {
            XCTAssertFalse(generarMuestras(trozosDe(tono)).isEmpty)
        }
    }

    func testElSilencioSonCeros() {
        let m = generarMuestras([TrozoDeTono(hz: 0, ms: 50)])
        XCTAssertEqual(m.count, frecuenciaDeMuestreo * 50 / 1000)
        XCTAssertTrue(m.allSatisfy { $0 == 0 })
    }

    func testElRechazoSuenaMasGraveQueElPase() {
        XCTAssertLessThan(trozosDe(.rechazo).filter { $0.hz > 0 }.map(\.hz).max() ?? 0,
                          trozosDe(.pase).map(\.hz).min() ?? 0)
    }

    func testElWavTrae44BytesDeEncabezadoYLasMuestras() {
        let d = datosWav([1, -2, 3])
        XCTAssertEqual(d.count, 44 + 6)
        XCTAssertEqual(String(data: d.prefix(4), encoding: .ascii), "RIFF")
        XCTAssertEqual(String(data: d.subdata(in: 8..<12), encoding: .ascii), "WAVE")
        XCTAssertEqual(String(data: d.subdata(in: 36..<40), encoding: .ascii), "data")
    }

    func testLosAjustesDeEquipoSeGuardanYArrancanEncendidos() {
        let suite = "BaseComunRonda2Tests.equipo"
        let defaults = UserDefaults(suiteName: suite)!
        defaults.removePersistentDomain(forName: suite)
        let a = AjustesEquipo(defaults: defaults)
        XCTAssertTrue(a.sonido)
        XCTAssertTrue(a.vibracion)
        a.cambiarSonido(false)
        let b = AjustesEquipo(defaults: defaults)
        XCTAssertFalse(b.sonido)
        XCTAssertTrue(b.vibracion)
        defaults.removePersistentDomain(forName: suite)
    }
}
