import XCTest
@testable import BlackTicket

// Ajustes de la caja desde el Perfil de la taquilla: quién puede, lo que se lee y se manda, y lo que se valida antes de enviar.
// Lógica pura: no dibuja nada ni toca la red.

final class TaquillaAjustesCajaTests: XCTestCase {

    func testSoloQuienGerenciaCambiaLosAjustesYSoloAlgunosElPin() {
        XCTAssertTrue(TaquillaAjustesReglas.puedeCambiarAjustes(rol: "taquilla_supervisor"))
        XCTAssertTrue(TaquillaAjustesReglas.puedeCambiarAjustes(rol: "ADMIN"))
        XCTAssertFalse(TaquillaAjustesReglas.puedeCambiarAjustes(rol: "TAQUILLA_CASHIER"))
        XCTAssertFalse(TaquillaAjustesReglas.puedeCambiarAjustes(rol: nil))
        XCTAssertTrue(TaquillaAjustesReglas.puedeCambiarPin(rol: "VENUE_MANAGER"))
        XCTAssertFalse(TaquillaAjustesReglas.puedeCambiarPin(rol: "TAQUILLA_SUPERVISOR"), "la supervisión de caja no cambia el PIN")
    }

    func testLeeLosAjustesYUsaLosValoresPorOmisionSiFaltan() throws {
        let completo = Data("{\"cashVariancePinThreshold\":75.5,\"eventsLookbackHours\":24}".utf8)
        let a = try TaquillaAjustesReglas.leer(completo)
        XCTAssertEqual(a.umbral, 75.5, accuracy: 0.001)
        XCTAssertEqual(a.horas, 24)
        let vacio = try TaquillaAjustesReglas.leer(Data("{}".utf8))
        XCTAssertEqual(vacio.umbral, 50, accuracy: 0.001)
        XCTAssertEqual(vacio.horas, 12)
        let fuera = try TaquillaAjustesReglas.leer(Data("{\"cashVariancePinThreshold\":-5,\"eventsLookbackHours\":900}".utf8))
        XCTAssertEqual(fuera.umbral, 0, accuracy: 0.001, "un umbral negativo no existe")
        XCTAssertEqual(fuera.horas, 168, "las horas se acotan a 168")
    }

    func testElMontoYLasHorasSeValidanComoElApi() {
        XCTAssertEqual(TaquillaAjustesReglas.umbral("50") ?? -1, 50, accuracy: 0.001)
        XCTAssertEqual(TaquillaAjustesReglas.umbral(" $1,250.50 ") ?? -1, 1250.5, accuracy: 0.001)
        XCTAssertEqual(TaquillaAjustesReglas.umbral("0") ?? -1, 0, accuracy: 0.001)
        XCTAssertNil(TaquillaAjustesReglas.umbral(""))
        XCTAssertNil(TaquillaAjustesReglas.umbral("-1"))
        XCTAssertNil(TaquillaAjustesReglas.umbral("mucho"))
        XCTAssertEqual(TaquillaAjustesReglas.horas("12"), 12)
        XCTAssertEqual(TaquillaAjustesReglas.horas("168"), 168)
        XCTAssertNil(TaquillaAjustesReglas.horas("0"))
        XCTAssertNil(TaquillaAjustesReglas.horas("169"))
        XCTAssertNil(TaquillaAjustesReglas.horas("1.5"))
    }

    func testElPinLlevaDe4A8Numeros() {
        XCTAssertTrue(TaquillaAjustesReglas.pinValido("1234"))
        XCTAssertTrue(TaquillaAjustesReglas.pinValido("12345678"))
        XCTAssertFalse(TaquillaAjustesReglas.pinValido("123"))
        XCTAssertFalse(TaquillaAjustesReglas.pinValido("123456789"))
        XCTAssertFalse(TaquillaAjustesReglas.pinValido("12a4"))
        XCTAssertFalse(TaquillaAjustesReglas.pinValido(""))
    }

    func testLosCuerposLlevanLasLlavesDelApi() {
        let ajustes = TaquillaAjustesReglas.cuerpo(umbral: 80, horas: 6)
        XCTAssertEqual(ajustes["posCashVariancePinThreshold"] as? Double, 80)
        XCTAssertEqual(ajustes["posEventsLookbackHours"] as? Int, 6)
        let conActual = TaquillaAjustesReglas.cuerpoPin(organizacionId: "org-1", pin: "4321", pinActual: "1234")
        XCTAssertEqual(conActual["organizationId"] as? String, "org-1")
        XCTAssertEqual(conActual["pin"] as? String, "4321")
        XCTAssertEqual(conActual["currentPin"] as? String, "1234")
        let primero = TaquillaAjustesReglas.cuerpoPin(organizacionId: "org-1", pin: "4321", pinActual: "")
        XCTAssertNil(primero["currentPin"], "sin PIN anterior no viaja `currentPin`")
    }

    func testElAvisoDistingueElPinMalPuestoDelBloqueoPorIntentos() {
        func fallo(_ codigo: Int, _ servidor: String?) -> ApiError {
            return ApiError(
                codigo: codigo, mensaje: "mensaje", mensajeServidor: servidor, razon: nil, codigoError: nil,
                reintentarEnSegundos: nil, cuerpo: nil
            )
        }
        XCTAssertEqual(TaquillaAjustesReglas.aviso(ApiError.sinConexion), "Sin señal. No se guardó nada: revisa la conexión e inténtalo otra vez.")
        XCTAssertEqual(TaquillaAjustesReglas.aviso(fallo(403, "PIN de gerente inválido")), "El PIN actual no es correcto.")
        let bloqueo = "Demasiados intentos con el PIN de gerente. Espera 15 minutos o pide al administrador que lo cambie."
        XCTAssertEqual(TaquillaAjustesReglas.aviso(fallo(403, bloqueo)), bloqueo, "un bloqueo no se presenta como PIN mal escrito")
        XCTAssertEqual(
            TaquillaAjustesReglas.aviso(fallo(403, "Forbidden resource")),
            "Tu cuenta no puede cambiar esto. Pídeselo a un administrador."
        )
        XCTAssertEqual(TaquillaAjustesReglas.aviso(fallo(401, nil)), "Tu sesión venció. Entra otra vez.")
    }

    func testElUmbralSeEscribeSinCeroDeMas() {
        XCTAssertEqual(TaquillaAjustesReglas.textoDeUmbral(50), "50")
        XCTAssertEqual(TaquillaAjustesReglas.textoDeUmbral(50.5), "50.5")
    }
}
