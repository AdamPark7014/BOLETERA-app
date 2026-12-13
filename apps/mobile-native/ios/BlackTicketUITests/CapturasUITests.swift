import UIKit
import XCTest

/// Recorre la app de Black Ticket en el simulador y guarda las capturas que revisa el capataz.
///
/// Lo lanza `.github/workflows/ios-capturas.yml` (macOS de GitHub, sin Mac propio). La app corre CONTRA EL API REAL,
/// que el flujo levanta en el mismo runner con una base nueva y el seed de CI del repo (`packages/database/scripts/seed-ci.ts`,
/// datos de prueba obviamente falsos): ninguna pantalla se inventa aquí.
///
/// Entradas por variables de entorno (el flujo las pasa como `TEST_RUNNER_<NOMBRE>`):
///   BT_CLAVE         contraseña de las cuentas de prueba (la inventa el flujo al correr; NO está en este archivo)
///   BT_DOMINIO       dominio de los correos de prueba (por omisión `ci.example.com`, el mismo del seed de CI)
///   BT_SHOT_DIR      carpeta donde se escriben los PNG y los volcados de depuración
///   BT_VARIANTE      sufijo del nombre de cada captura, p. ej. `iphone16pro-vertical`
///   BT_ORIENTACION   `horizontal` para el teléfono o la tableta acostados
///   BT_LETRA_GRANDE  `1` para lanzar la app con la letra grande de accesibilidad
///
/// Cada captura se llama `<perfil>-<pantalla>-<variante>.png`. Las cuentas son `<rol>@<BT_DOMINIO>`.
///
/// REGLAS (de Adam): NO compra, NO cobra, NO registra cuentas, NO entrega boletos, NO cierra turno, NO transfiere ni
/// revende, NO admite a nadie en la puerta. Solo navega, abre hojas y las cancela. La única escritura es la que hace
/// la propia app al navegar: iniciar sesión y abrir la caja de la taquilla con fondo $0 (base desechable del runner).
/// `tocar` se niega a pulsar cualquier botón cuya etiqueta suene a una de esas acciones (`Self.prohibidos`).
///
/// Todo es TOLERANTE: si algo no aparece se anota en `resumen-<perfil>-<variante>.txt` (con el árbol de accesibilidad
/// en `debug/`) y el recorrido sigue. Solo falla si la app no arranca o si no se puede entrar con la cuenta.
@MainActor
final class CapturasUITests: XCTestCase {

    // MARK: - Estado

    private var app: XCUIApplication!
    private var perfil = "perfil"
    private var monitorDeAlertas: NSObjectProtocol?
    private var capturadas: [String] = []
    private var omitidas: [String] = []
    private var pasosDeDepuracion = 0

    private static let entorno = ProcessInfo.processInfo.environment

    /// Correo de una cuenta de prueba del seed de CI: `<rol>@<dominio>`.
    private static func correo(_ rol: String) -> String {
        let dominio = (entorno["BT_DOMINIO"] ?? "").isEmpty ? "ci.example.com" : entorno["BT_DOMINIO"]!
        return "\(rol)@\(dominio)"
    }
    private let variante: String = CapturasUITests.entorno["BT_VARIANTE"] ?? "iphone-vertical"
    private let horizontal: Bool = CapturasUITests.entorno["BT_ORIENTACION"] == "horizontal"
    private let letraGrande: Bool = CapturasUITests.entorno["BT_LETRA_GRANDE"] == "1"

    /// Etiquetas que NUNCA se pulsan (guarda de las reglas de arriba). Todo en minúsculas, sin acentos.
    private static let prohibidos = [
        "confirmar", "eliminar", "entregar boletos", "entregar boleto", "cerrar turno", "pagar", "comprar",
        "transferir", "revender", "publicar", "reembols", "admitir", "registrar cobro", "cobro confirmado",
        "crear cuenta", "enviar", "borrar", "cancelar compra"
    ]

    /// Botones que aceptan un permiso del sistema (español de México e inglés).
    private static let botonesPermitir = [
        "Permitir al usar la app", "Permitir mientras se usa la app", "Permitir una vez", "Permitir",
        "Aceptar", "OK", "Allow While Using App", "Allow Once", "Allow"
    ]

    // MARK: - Ciclo de vida

    override func setUpWithError() throws {
        try super.setUpWithError()
        continueAfterFailure = false
        monitorDeAlertas = addUIInterruptionMonitor(withDescription: "Permisos del sistema") { [weak self] alerta in
            self?.pulsarPermitir(en: alerta) ?? false
        }
    }

    override func tearDownWithError() throws {
        let lista = capturadas.joined(separator: "\n  ")
        let faltas = omitidas.map { "  - \($0)" }.joined(separator: "\n")
        escribirTexto(
            "resumen-\(perfil)-\(variante).txt",
            "Perfil: \(perfil)\nVariante: \(variante)\nCapturadas (\(capturadas.count)):\n  \(lista)\n"
                + "Omitidas (\(omitidas.count)):\n\(faltas)\n"
        )
        try super.tearDownWithError()
    }

    // MARK: - Pruebas (una por perfil; el flujo elige cuáles correr con -only-testing)

    /// Antes de entrar: Entrar vacío, con errores de campo, con teclado, «¿Olvidaste…?» y Crear cuenta paso 1.
    /// No escribe credenciales ni crea nada: son validaciones del propio teléfono.
    func testAuth() throws {
        lanzar("auth")
        guard buscar([app.textFields.firstMatch], timeout: 40) != nil else {
            volcar("sin-entrar")
            XCTFail("La app no llegó a la pantalla Entrar")
            return
        }
        capturar("entrar-vacio")

        // «Entrar» con los dos campos vacíos: errores por campo (sin red).
        if tocarTexto("Entrar", exacto: true) {
            capturar("entrar-errores")
        } else {
            omitir("entrar-errores: no se encontró el botón Entrar")
        }

        // Teclado abierto en el correo.
        let correo = app.textFields.firstMatch
        if correo.exists {
            tocar(correo)
            pausa(1.2)
            capturar("entrar-teclado")
            cerrarTeclado()
        }

        // «¿Olvidaste tu contraseña?» con el correo vacío: solo avisa que falta el correo.
        if tocarTexto("Olvidaste") {
            capturar("entrar-olvide-aviso")
        } else {
            omitir("entrar-olvide-aviso: no se encontró «¿Olvidaste tu contraseña?»")
        }

        // Crear cuenta, paso 1 vacío. No se llena ni se envía nada.
        if tocarTexto("Crea tu cuenta") {
            pausa(1.2)
            capturar("crear-cuenta-paso1")
            if tocarTexto("Continuar", exacto: true) {
                capturar("crear-cuenta-paso1-errores")
            }
        } else {
            omitir("crear-cuenta: no se encontró «Crea tu cuenta»")
        }
    }

    func testComprador() throws {
        guard iniciar(rol: "comprador") else { return }
        capturar("inicio")
        desplazar(2)
        capturar("inicio-desplazado")
        let pasos = irAlFinal(maximo: 6)
        capturar("inicio-final", nota: "\(pasos) gestos hasta el final")
        subirAlInicio()

        // Ficha de un evento (el primero de la lista que se encuentre) y sus zonas.
        if abrirEvento(["Concierto de Prueba", "Noche Indie", "Función de hoy", "Stand-up", "Festival de Verano"]) {
            capturar("evento")
            _ = irAlFinal(maximo: 10)
            capturar("evento-zonas")
            volver()
        } else {
            omitir("evento: no se abrió ninguna ficha desde Inicio")
            volcar("sin-evento")
        }

        if irAPestana("Buscar") {
            capturar("buscar")
            let campo = campoDeBusqueda()
            if let campo, campo.exists {
                tocar(campo)
                pausa(1.2)
                capturar("buscar-teclado")
                escribir(campo, "indie\n")
                pausa(3.5)
                capturar("buscar-resultados")
                cerrarTeclado()
            } else {
                omitir("buscar-teclado: no se encontró el campo de búsqueda")
            }
        } else {
            omitir("buscar: no se encontró la pestaña Buscar")
        }

        if irAPestana("Boletos") {
            capturar("boletos")
            if abrirPrimerBoleto() {
                capturar("boleto-qr")
                _ = irAlFinal(maximo: 3)
                capturar("boleto-acciones")
                volver()
            } else {
                omitir("boleto-qr: no se abrió ningún boleto (¿la cuenta no tiene?)")
                volcar("sin-boleto")
            }
        } else {
            omitir("boletos: no se encontró la pestaña Boletos")
        }

        perfilYCierreDeSesion()
    }

    func testAdmin() throws {
        guard iniciar(rol: "admin") else { return }
        capturar("hoy")
        desplazar(2)
        capturar("hoy-desplazado")
        _ = irAlFinal(maximo: 5)
        capturar("hoy-final")
        subirAlInicio()

        if irAPestana("Eventos") {
            capturar("eventos")
            let candidatos = ["Concierto de Prueba", "Noche Indie", "Función de hoy", "Festival de Verano"]
            if abrirFichaDeEvento(candidatos) {
                capturar("evento-detalle")
                _ = irAlFinal(maximo: 8)
                capturar("evento-detalle-zonas")
                cerrarFichaDeEvento()
            } else {
                omitir("evento-detalle: no se abrió la ficha de ningún evento (la lista seguía en movimiento o no hay eventos)")
                volcar("sin-evento")
            }
        } else {
            omitir("eventos: no se encontró la pestaña Eventos")
        }

        if irAPestana("Órdenes") || irAPestana("Ordenes") {
            capturar("ordenes")
            if let campo = campoDeBusqueda(), campo.exists {
                tocar(campo)
                pausa(1.2)
                capturar("ordenes-teclado")
                escribir(campo, "prueba\n")
                pausa(3.5)
                cerrarTeclado()
                capturar("ordenes-resultados")
                if tocarTexto("CI-ORD-0001") || tocarTexto("Comprador de Prueba") {
                    pausa(2.5)
                    capturar("orden-detalle")
                    cerrarHoja()
                } else {
                    omitir("orden-detalle: no apareció la orden CI-ORD-0001 ni su comprador")
                    volcar("sin-orden")
                }
            } else {
                omitir("ordenes-teclado: no se encontró el campo de búsqueda")
            }
        } else {
            omitir("ordenes: no se encontró la pestaña Órdenes")
        }

        perfilYCierreDeSesion()
    }

    func testPromotor() throws {
        guard iniciar(rol: "promotor") else { return }
        capturar("ventas")
        // Sin eventos asignados la barra trae solo Ventas y Perfil (Entradas se esconde).
        if irAPestana("Entradas") {
            capturar("entradas")
        } else {
            omitir("entradas: la barra no trae Entradas")
        }
        perfilYCierreDeSesion()
    }

    func testTaquilla() throws {
        guard iniciar(rol: "taquilla") else { return }

        // Primera vez en el teléfono: la hoja «Abrir caja». Se ve, se prueba el atajo de $500 y se abre con $0
        // (base desechable del runner) porque sin turno Vender no muestra funciones ni zonas.
        if buscar([app.staticTexts["ABRIR CAJA"], app.staticTexts["Abrir caja"]], timeout: 20) != nil {
            capturar("abrir-caja")
            if tocarTexto("$500", exacto: false) {
                pausa(0.8)
                capturar("abrir-caja-500")
                _ = tocarTexto("$0", exacto: true)
            }
            if tocarTexto("Abrir caja", exacto: true) {
                pausa(4)
            } else {
                omitir("abrir-caja: no se encontró el botón «Abrir caja»")
                volcar("sin-boton-abrir-caja")
            }
        } else {
            omitir("abrir-caja: la hoja no apareció (¿ya había turno?)")
        }

        // Si la caja ya estaba abierta en el servidor (otra variante del mismo runner la abrió), la app pregunta
        // «Retomaste el turno de las …»: se ve y se sigue con ese turno. «Cerrar ese turno y abrir uno nuevo» NO se toca.
        let retomar = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH %@", "Retomaste el turno")).firstMatch
        if retomar.waitForExistence(timeout: 5) {
            capturar("retomar-turno")
            if !tocarTexto("Seguir con este turno", exacto: true) {
                omitir("retomar-turno: no se encontró «Seguir con este turno»")
                volcar("sin-seguir-turno")
            }
            pausa(1.5)
        }

        capturar("vender-inicio")
        // Cada zona dice «Quedan N»: se elige la primera que se encuentre.
        if tocarTextoConDesplazamiento("Quedan", intentos: 3) {
            pausa(1.5)
            capturar("vender-zona")
            _ = irAlFinal(maximo: 12)
            capturar("vender-cantidad-cobro")

            // Hoja de cobro en efectivo: se mira y se CANCELA. Nunca se confirma. Solo se captura si de verdad
            // apareció la hoja («Total a cobrar»); si el botón queda tapado por la barra, se anota.
            if tocarTexto("Cobrar $"), hojaDeCobroVisible() {
                capturar("cobro-efectivo-hoja")
                if !tocarTexto("Cancelar", exacto: true) { cerrarHoja() }
                pausa(1)
            } else {
                omitir("cobro-efectivo-hoja: no se abrió la hoja de cobro (el botón «Cobrar $…» queda tapado por la barra o no respondió)")
                volcar("sin-cobro-efectivo")
            }
            // Y la de tarjeta.
            if irAPestana("Vender"), tocarTexto("Tarjeta", exacto: true) {
                pausa(0.8)
                if tocarTexto("Cobrar $"), hojaDeCobroVisible() {
                    capturar("cobro-tarjeta-hoja")
                    if !tocarTexto("Cancelar", exacto: true) { cerrarHoja() }
                    pausa(1)
                } else {
                    omitir("cobro-tarjeta-hoja: no se abrió la hoja de cobro con Tarjeta elegida")
                    volcar("sin-cobro-tarjeta")
                }
            } else {
                omitir("cobro-tarjeta-hoja: no se encontró el método Tarjeta en Vender")
                volcar("sin-metodo-tarjeta")
            }
        } else {
            omitir("vender-zona: no se encontró ninguna zona con lugares libres")
            volcar("sin-zona")
        }

        if irAPestana("Entregar") {
            capturar("entregar")
            if let campo = campoDeBusqueda(), campo.exists {
                tocar(campo)
                pausa(1.2)
                escribir(campo, Self.correo("comprador"))
                capturar("entregar-teclado")
                cerrarTeclado()
                // La lupa o «Buscar» solo CONSULTA órdenes; «Entregar boletos» no se toca.
                _ = tocarTexto("Buscar", exacto: true)
                pausa(3.5)
                capturar("entregar-resultados")
            } else {
                omitir("entregar-teclado: no se encontró el campo de búsqueda")
            }
        } else {
            omitir("entregar: no se encontró la pestaña Entregar")
        }

        if irAPestana("Corte") {
            pausa(1.5)
            capturar("corte")
            _ = irAlFinal(maximo: 5)
            capturar("corte-abajo")
        } else {
            omitir("corte: no se encontró la pestaña Corte")
        }

        perfilYCierreDeSesion()
    }

    func testPuerta() throws {
        guard iniciar(rol: "scanner") else { return }
        capturar("elegir-funcion")

        guard tocarTexto("Función de hoy") else {
            omitir("escanear: no se encontró «Función de hoy» para elegir la función")
            volcar("sin-funcion")
            perfilYCierreDeSesion()
            return
        }
        // Espera al escáner (en el simulador no hay cámara: la app lo explica en pantalla).
        _ = buscar([app.staticTexts["Apunta al QR del boleto"], app.staticTexts.matching(NSPredicate(format: "label CONTAINS[c] %@", "Apunta al QR")).firstMatch], timeout: 25)
        pausa(1.5)
        capturar("escanear-entrada")

        // Árbol de accesibilidad de Escanear: dice si los controles de abajo (Entrada/Salida, linterna, campo demo)
        // existen y dónde quedan respecto a la barra de pestañas.
        volcar("escanear-arbol")

        // Con letra grande un toque abre la hoja «¿Cambiar de función?»: se descarta («Seguir en esta función»).
        let seguir = app.buttons["Seguir en esta función"]
        if seguir.waitForExistence(timeout: 1.5) {
            tocar(seguir)
            pausa(1)
        }
        // Los veredictos se piden desde Escanear: se vuelve a esa pestaña por si algo cambió de pantalla.
        _ = irAPestana("Escanear")
        pausa(1)
        // Modo de pruebas sin cámara (`#if DEBUG`): pulsación larga sobre «Apunta al QR…» muestra el campo demo.
        veredictoDeDemostracion("demo:pase", captura: "veredicto-pase")
        veredictoDeDemostracion("demo:rechazo", captura: "veredicto-rechazo")
        veredictoDeDemostracion("demo:aviso", captura: "veredicto-aviso")
        veredictoDeDemostracion("demo:sinred", captura: "veredicto-sinred")

        if tocarTexto("Ver los últimos escaneos") {
            pausa(1.5)
            capturar("historial-hoja")
            cerrarHoja()
        }

        if irAPestana("En vivo") {
            pausa(2)
            capturar("en-vivo")
        } else {
            omitir("en-vivo: no se encontró la pestaña En vivo")
        }

        if irAPestana("Buscar") {
            capturar("buscar")
            if let campo = campoDeBusqueda(), campo.exists {
                tocar(campo)
                pausa(1.2)
                escribir(campo, "comprador")
                pausa(1)
                capturar("buscar-teclado")
                cerrarTeclado()
                // La búsqueda de la puerta es en vivo (escribir ya consulta). Resultados o «Sin resultados»:
                // JAMÁS se toca «Admitir».
                pausa(3.5)
                capturar("buscar-resultados")
            }
        } else {
            omitir("buscar: no se encontró la pestaña Buscar")
        }

        perfilYCierreDeSesion()
    }

    // MARK: - Recorridos comunes

    /// Lanza la app sin sesión, entra con la cuenta demo y espera a que salga la interfaz del perfil.
    private func iniciar(rol: String) -> Bool {
        lanzar(rol)
        guard entrar(rol: rol) else { return false }
        pausa(2.5)
        despejarAlertas()
        return true
    }

    /// Perfil: arriba, abajo, y la hoja de «Cerrar sesión» (se mira y se CANCELA).
    private func perfilYCierreDeSesion() {
        guard irAPestana("Perfil") else {
            omitir("perfil: no se encontró la pestaña Perfil")
            volcar("sin-perfil")
            return
        }
        pausa(1)
        capturar("perfil")
        _ = irAlFinal(maximo: 6)
        capturar("perfil-abajo")
        if tocarTexto("Cerrar sesión") {
            pausa(1.2)
            capturar("perfil-cerrar-sesion-hoja")
            if !tocarTexto("Cancelar", exacto: true) { cerrarHoja() }
        }
    }

    /// Con el campo demo a la vista: escribe el código, lo manda y captura el veredicto, que luego se cierra.
    private func veredictoDeDemostracion(_ codigo: String, captura: String) {
        // El campo demo (`#if DEBUG`) sale con una pulsación larga sobre el texto de ayuda del escáner.
        var visible = campoDemo()
        if visible == nil {
            let ayuda = app.staticTexts.matching(NSPredicate(format: "label CONTAINS[c] %@", "Apunta al QR")).firstMatch
            if ayuda.exists {
                ayuda.press(forDuration: 1.4)
                pausa(1)
            }
            visible = campoDemo()
        }
        guard let campo = visible else {
            omitir("\(captura): no apareció el campo de demostración (¿la app no es DEBUG?)")
            volcar("sin-campo-demo")
            return
        }
        // Si el campo existe pero no se puede tocar (tapado por la barra de pestañas), tocarlo por coordenadas
        // pulsaría la pestaña de debajo: se anota y se sigue.
        guard campo.isHittable else {
            omitir("\(captura): el campo de demostración existe pero no se puede tocar (frame \(campo.frame.debugDescription))")
            volcar("campo-demo-no-tocable")
            return
        }
        tocar(campo)
        pausa(0.6)
        // Borra lo anterior y escribe el código nuevo.
        if let actual = campo.value as? String, !actual.isEmpty, !actual.hasPrefix("DEBUG") {
            campo.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: actual.count))
        }
        escribir(campo, codigo)
        cerrarTeclado()
        if !tocarTexto("Probar", exacto: false) {
            omitir("\(captura): no se encontró el botón «Probar»")
            return
        }
        pausa(1.2)
        capturar(captura)
        // El veredicto es un botón a pantalla ancha: tocarlo lo cierra. Los de rechazo y aviso no se cierran solos.
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
        pausa(1.2)
    }

    private func campoDemo() -> XCUIElement? {
        let candidatos = [
            app.textFields.matching(NSPredicate(format: "placeholderValue CONTAINS[c] %@", "demo:pase")).firstMatch,
            app.textFields.matching(NSPredicate(format: "label CONTAINS[c] %@", "demo:pase")).firstMatch
        ]
        return candidatos.first { $0.exists }
    }

    // MARK: - Arranque y entrada

    private func lanzar(_ nombrePerfil: String) {
        // La cuenta es `scanner`, pero el perfil de la app (y el nombre de las capturas) es «puerta».
        perfil = nombrePerfil == "scanner" ? "puerta" : nombrePerfil
        XCUIDevice.shared.orientation = horizontal ? .landscapeLeft : .portrait
        app = XCUIApplication()
        var argumentos = ["-BT_REINICIAR_SESION", "1", "-AppleLanguages", "(es-MX)", "-AppleLocale", "es_MX"]
        if letraGrande {
            argumentos += ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityL"]
        }
        if perfil == "puerta" {
            // El campo de demostración de Puerta (`#if DEBUG`) arranca visible: la barra de pestañas tapa el texto
            // de ayuda donde se da la pulsación larga.
            argumentos += ["-BT_DEMO_PUERTA_CAMPO", "1"]
        }
        app.launchArguments = argumentos
        app.launchEnvironment["TZ"] = "America/Mexico_City"
        app.launch()
        XCTAssertTrue(app.wait(for: .runningForeground, timeout: 40), "La app no llegó a primer plano")
        XCUIDevice.shared.orientation = horizontal ? .landscapeLeft : .portrait
        pausa(1.5)
        despejarAlertas()
    }

    /// Escribe la cuenta de prueba y la contraseña (Return en la contraseña manda el formulario) y espera a que se vaya
    /// la pantalla Entrar. La contraseña llega por `BT_CLAVE`; nunca vive en este archivo.
    private func entrar(rol: String) -> Bool {
        let clave = Self.entorno["BT_CLAVE"] ?? ""
        guard !clave.isEmpty else {
            XCTFail("Falta BT_CLAVE (la contraseña de las cuentas de prueba la pasa el flujo)")
            return false
        }
        let correo = app.textFields.firstMatch
        guard correo.waitForExistence(timeout: 40) else {
            volcar("sin-pantalla-entrar")
            XCTFail("No apareció la pantalla Entrar para \(rol)")
            return false
        }
        tocar(correo)
        pausa(0.6)
        correo.typeText(Self.correo(rol))
        let campoClave = app.secureTextFields.firstMatch
        guard campoClave.waitForExistence(timeout: 8) else {
            volcar("sin-campo-contrasena")
            XCTFail("No apareció el campo de contraseña")
            return false
        }
        // Con el teléfono acostado (o con el teclado en pantalla en algunos simuladores) el teclado del correo tapa la
        // contraseña: se cierra antes de tocarla.
        if horizontal || !campoClave.isHittable {
            cerrarTeclado()
            pausa(0.8)
        }
        // En un simulador recién creado el primer toque a veces no da foco: se repite (centro y borde izquierdo) hasta 5 veces.
        var conFoco = false
        for _ in 0..<5 {
            tocar(campoClave)
            pausa(1.0)
            if tieneFoco(campoClave) { conFoco = true; break }
            campoClave.coordinate(withNormalizedOffset: CGVector(dx: 0.15, dy: 0.5)).tap()
            pausa(1.0)
            if tieneFoco(campoClave) { conFoco = true; break }
        }
        guard conFoco else {
            volcar("sin-foco-contrasena")
            XCTFail("El campo de contraseña no recibió el foco para escribir")
            return false
        }
        campoClave.typeText(clave + "\n")

        // La pantalla Entrar se va cuando el API contesta; si se queda, la entrada falló.
        let limite = Date().addingTimeInterval(60)
        while Date() < limite {
            despejarAlertas()
            if !app.secureTextFields.firstMatch.exists { return true }
            Thread.sleep(forTimeInterval: 0.5)
        }
        capturar("error-al-entrar")
        volcar("error-al-entrar")
        XCTFail("No se pudo entrar como \(rol) (el API no contestó o rechazó la cuenta)")
        return false
    }

    // MARK: - Captura

    /// Guarda `<perfil>-<nombre>-<variante>.png` en BT_SHOT_DIR y lo adjunta al resultado.
    private func capturar(_ nombre: String, nota: String? = nil) {
        despejarAlertas()
        esperarSinCarga()
        pausa(1.2)
        let pantalla = XCUIScreen.main.screenshot()
        let etiqueta = "\(perfil)-\(nombre)-\(variante)"
        let adjunto = XCTAttachment(screenshot: pantalla)
        adjunto.name = etiqueta
        adjunto.lifetime = .keepAlways
        add(adjunto)
        if let carpeta = carpetaDeSalida() {
            try? pngEnderezado(pantalla).write(to: carpeta.appendingPathComponent("\(etiqueta).png"))
        }
        capturadas.append(nota.map { "\(etiqueta) (\($0))" } ?? etiqueta)
    }

    /// PNG sin canal alfa y con la orientación bien puesta: con el teléfono acostado, `XCUIScreen` entrega los
    /// píxeles de la pantalla vertical con la orientación solo como dato; al dibujarla en un lienzo nuevo queda de pie.
    private func pngEnderezado(_ pantalla: XCUIScreenshot) -> Data {
        let imagen = pantalla.image
        let formato = UIGraphicsImageRendererFormat.default()
        formato.scale = imagen.scale
        formato.opaque = true
        let lienzo = UIGraphicsImageRenderer(size: imagen.size, format: formato)
        let derecha = lienzo.image { _ in
            imagen.draw(in: CGRect(origin: .zero, size: imagen.size))
        }
        return derecha.pngData() ?? pantalla.pngRepresentation
    }

    private func omitir(_ motivo: String) {
        omitidas.append(motivo)
    }

    /// Árbol de accesibilidad de la pantalla actual: dice qué hay de verdad cuando algo no se encuentra.
    private func volcar(_ nombre: String) {
        pasosDeDepuracion += 1
        let archivo = String(format: "debug/%@-%02d-%@-%@.txt", perfil, pasosDeDepuracion, nombre, variante)
        escribirTexto(archivo, app.debugDescription)
    }

    private func carpetaDeSalida() -> URL? {
        guard let ruta = Self.entorno["BT_SHOT_DIR"], !ruta.isEmpty else { return nil }
        let carpeta = URL(fileURLWithPath: ruta, isDirectory: true)
        try? FileManager.default.createDirectory(at: carpeta, withIntermediateDirectories: true)
        return carpeta
    }

    private func escribirTexto(_ ruta: String, _ texto: String) {
        guard let carpeta = carpetaDeSalida() else { return }
        let destino = carpeta.appendingPathComponent(ruta)
        try? FileManager.default.createDirectory(at: destino.deletingLastPathComponent(), withIntermediateDirectories: true)
        try? texto.write(to: destino, atomically: true, encoding: .utf8)
    }

    // MARK: - Navegación

    /// Toca una pestaña por su título. La barra del comprador es la nativa (`tabBars`); las demás son botones con la
    /// etiqueta del título abajo de la pantalla (si hay varios con ese nombre, el más bajo).
    private func irAPestana(_ titulo: String) -> Bool {
        despejarAlertas()
        var encontrada = false
        for intento in 0..<3 {
            guard let boton = pestana(titulo) else {
                // En iPad, con la búsqueda activa la barra de pestañas se esconde: se sale de la búsqueda y se reintenta.
                if intento == 0 { salirDeLaBusqueda() }
                continue
            }
            encontrada = true
            tocar(boton)
            pausa(1.2)
            // La pestaña queda «Selected»; si el primer toque se perdió (lista en movimiento, teclado) se repite.
            if let ahora = pestana(titulo), ahora.isSelected { return true }
        }
        return encontrada
    }

    private func pestana(_ titulo: String) -> XCUIElement? {
        let nativa = app.tabBars.buttons[titulo]
        if nativa.exists { return nativa }
        // Con insignia (p. ej. Boletos con 3) el nombre puede traer texto de más.
        let conInsignia = app.tabBars.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", titulo)).firstMatch
        if conInsignia.exists { return conInsignia }
        return elementoMasBajo(app.buttons.matching(NSPredicate(format: "label == %@", titulo)))
    }

    private func salirDeLaBusqueda() {
        for nombre in ["Borrar texto", "Cancelar", "Cancel"] {
            let boton = app.buttons[nombre]
            if boton.exists && boton.isHittable {
                boton.tap()
                pausa(0.8)
            }
        }
        cerrarTeclado()
    }

    private func elementoMasBajo(_ consulta: XCUIElementQuery) -> XCUIElement? {
        var mejor: XCUIElement?
        var mejorY: CGFloat = -1
        for elemento in consulta.allElementsBoundByIndex where elemento.exists {
            let y = elemento.frame.midY
            if y > mejorY {
                mejorY = y
                mejor = elemento
            }
        }
        return mejor
    }

    /// Toca el primer elemento que muestre `texto` (botón, fila o texto). `exacto` exige igualdad.
    @discardableResult
    private func tocarTexto(_ texto: String, exacto: Bool = false, espera: TimeInterval = 6) -> Bool {
        let predicado = exacto
            ? NSPredicate(format: "label == %@", texto)
            : NSPredicate(format: "label CONTAINS[c] %@", texto)
        let candidatos: [XCUIElement] = [
            app.buttons.matching(predicado).firstMatch,
            app.cells.matching(predicado).firstMatch,
            app.staticTexts.matching(predicado).firstMatch,
            app.otherElements.matching(predicado).firstMatch
        ]
        guard let elemento = buscar(candidatos, timeout: espera) else { return false }
        guard tocar(elemento) else { return false }
        pausa(0.9)
        return true
    }

    /// Igual, pero desliza hasta `intentos` veces buscando el texto más abajo.
    private func tocarTextoConDesplazamiento(_ texto: String, intentos: Int = 5) -> Bool {
        for intento in 0...intentos {
            if tocarTexto(texto, espera: intento == 0 ? 4 : 1.5) { return true }
            app.swipeUp()
            pausa(0.7)
        }
        return false
    }

    /// Abre la ficha de un evento por su título (prueba varios nombres del seed).
    private func abrirEvento(_ titulos: [String]) -> Bool {
        for titulo in titulos where tocarTextoConDesplazamiento(titulo, intentos: 4) {
            pausa(2.5)
            return true
        }
        return false
    }

    /// Primer boleto de la lista «Boletos»: una fila o una tarjeta con botón.
    private func abrirPrimerBoleto() -> Bool {
        pausa(1)
        let candidatos: [XCUIElement] = [
            app.cells.firstMatch,
            app.scrollViews.buttons.matching(NSPredicate(format: "label CONTAINS[c] %@", "boleto")).firstMatch,
            app.scrollViews.buttons.matching(NSPredicate(format: "label CONTAINS[c] %@", "evento")).firstMatch,
            app.scrollViews.buttons.firstMatch
        ]
        guard let boleto = buscar(candidatos, timeout: 8) else { return false }
        guard tocar(boleto) else { return false }
        pausa(3)
        return true
    }

    /// Vuelve de un detalle: botón de atrás o cerrar y, si no hay, el gesto del borde izquierdo.
    private func volver() {
        despejarAlertas()
        for nombre in ["Atrás", "Volver", "Regresar", "Back"] {
            let boton = app.buttons.matching(NSPredicate(format: "label == %@", nombre)).firstMatch
            if boton.exists, tocar(boton) {
                pausa(1.2)
                return
            }
        }
        // «Cerrar» / «Listo»: si hay varios (hoja delante de un buscador), el de la hoja es el más bajo.
        for nombre in ["Cerrar", "Listo"] {
            let candidatos = app.buttons.matching(NSPredicate(format: "label == %@", nombre))
            if let boton = elementoMasBajo(candidatos), tocar(boton) {
                pausa(1.2)
                return
            }
        }
        let barra = app.navigationBars.buttons.firstMatch
        if barra.exists, tocar(barra) {
            pausa(1.2)
            return
        }
        deslizarAtras()
        pausa(1.2)
    }

    /// Cierra una hoja inferior: «Cancelar»/«Cerrar» o arrastrándola hacia abajo.
    /// La hoja de cobro trae «Total a cobrar» (y no existe en ninguna otra pantalla).
    private func hojaDeCobroVisible() -> Bool {
        return app.staticTexts["Total a cobrar"].waitForExistence(timeout: 4)
    }

    /// La ficha de un evento de Admin es una hoja con chips «Resumen / Zonas / Días / Dinero» que la lista de atrás no tiene.
    private var chipResumen: XCUIElement {
        return app.descendants(matching: .any).matching(NSPredicate(format: "label == %@", "Resumen")).firstMatch
    }

    private func fichaDeEventoVisible(espera: TimeInterval) -> Bool {
        if chipResumen.waitForExistence(timeout: espera) { return true }
        return app.buttons["Cerrar"].exists
    }

    /// Toca un evento y comprueba que la ficha de verdad se abrió (si el toque cae con la lista aún en movimiento, solo la
    /// detiene): hasta 2 toques por evento candidato.
    private func abrirFichaDeEvento(_ candidatos: [String]) -> Bool {
        for nombre in candidatos {
            for _ in 0..<2 {
                guard tocarTextoConDesplazamiento(nombre, intentos: 3) else { break }
                if fichaDeEventoVisible(espera: 4) {
                    pausa(1)
                    return true
                }
                pausa(1.5)
            }
        }
        return false
    }

    /// Cierra la ficha: «Cerrar» (el más bajo) y, si sigue, arrastra su encabezado hacia abajo (hasta 3 veces: grande → medio → fuera).
    private func cerrarFichaDeEvento() {
        volver()
        for _ in 0..<3 {
            let chip = chipResumen
            guard chip.exists else { return }
            let desde = app.coordinate(withNormalizedOffset: .zero)
                .withOffset(CGVector(dx: app.frame.width / 2, dy: max(chip.frame.minY - 70, 60)))
            let hasta = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.97))
            desde.press(forDuration: 0.1, thenDragTo: hasta)
            pausa(1.3)
        }
    }

    private func cerrarHoja() {
        for nombre in ["Cancelar", "Cerrar", "Listo", "Hecho"] {
            let boton = app.buttons.matching(NSPredicate(format: "label == %@", nombre)).firstMatch
            if boton.exists, tocar(boton) {
                pausa(1)
                return
            }
        }
        let inicio = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.25))
        let fin = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.95))
        inicio.press(forDuration: 0.05, thenDragTo: fin)
        pausa(1)
    }

    private func deslizarAtras() {
        let inicio = app.coordinate(withNormalizedOffset: CGVector(dx: 0.01, dy: 0.5))
        let fin = app.coordinate(withNormalizedOffset: CGVector(dx: 0.9, dy: 0.5))
        inicio.press(forDuration: 0.05, thenDragTo: fin)
    }

    private func campoDeBusqueda() -> XCUIElement? {
        let candidatos = [app.searchFields.firstMatch, app.textFields.firstMatch]
        return candidatos.first { $0.exists }
    }

    /// Escribe en un campo asegurando antes que tenga el foco (a veces el primer toque no lo toma). Si no lo logra,
    /// lo anota y sigue, para que una falla de foco no tumbe el recorrido entero.
    private func escribir(_ campo: XCUIElement, _ texto: String) {
        for _ in 0..<3 where !tieneFoco(campo) {
            tocar(campo)
            pausa(0.9)
        }
        if tieneFoco(campo) {
            campo.typeText(texto)
        } else {
            omitir("no se pudo dar foco al campo para escribir «\(texto.trimmingCharacters(in: .whitespacesAndNewlines))»")
            volcar("sin-foco")
        }
    }

    /// ¿El campo tiene el teclado? (propiedad de accesibilidad de XCUITest que la API pública no expone).
    private func tieneFoco(_ elemento: XCUIElement) -> Bool {
        (elemento.value(forKey: "hasKeyboardFocus") as? Bool) ?? false
    }

    private func cerrarTeclado() {
        guard app.keyboards.count > 0 else { return }
        for nombre in ["Return", "return", "Intro", "Listo", "Done", "Buscar", "Search", "Ir", "Go", "Siguiente"] {
            let tecla = app.keyboards.buttons[nombre]
            if tecla.exists {
                tecla.tap()
                pausa(0.8)
                return
            }
        }
        app.swipeDown()
        pausa(0.8)
    }

    // MARK: - Desplazamiento

    private func desplazar(_ veces: Int) {
        for _ in 0..<veces {
            app.swipeUp()
            pausa(0.6)
        }
    }

    private func subirAlInicio(_ veces: Int = 6) {
        for _ in 0..<veces {
            app.swipeDown()
            pausa(0.4)
        }
    }

    /// Desliza hasta que la pantalla ya no cambia (o hasta `maximo` gestos). Devuelve cuántos gestos movieron algo.
    @discardableResult
    private func irAlFinal(maximo: Int) -> Int {
        var previa = XCUIScreen.main.screenshot().pngRepresentation
        var movidos = 0
        for _ in 0..<maximo {
            app.swipeUp()
            pausa(0.7)
            let actual = XCUIScreen.main.screenshot().pngRepresentation
            if actual == previa { break }
            previa = actual
            movidos += 1
        }
        return movidos
    }

    // MARK: - Búsqueda y toques tolerantes

    private func pausa(_ segundos: TimeInterval) {
        Thread.sleep(forTimeInterval: segundos)
    }

    /// Primer candidato que exista; consulta cada 0,25 s hasta agotar el tiempo.
    private func buscar(_ candidatos: [XCUIElement], timeout: TimeInterval) -> XCUIElement? {
        let limite = Date().addingTimeInterval(timeout)
        repeat {
            for candidato in candidatos where candidato.exists {
                return candidato
            }
            Thread.sleep(forTimeInterval: 0.25)
        } while Date() < limite
        return nil
    }

    /// Toca un elemento, por su centro si no es «hittable». Se niega a tocar lo que suene a compra, cobro,
    /// entrega, transferencia, cierre de turno o alta de cuenta (ver `prohibidos`).
    @discardableResult
    private func tocar(_ elemento: XCUIElement) -> Bool {
        let etiqueta = elemento.label.lowercased()
            .folding(options: .diacriticInsensitive, locale: Locale(identifier: "es_MX"))
        if let motivo = Self.prohibidos.first(where: { etiqueta.contains($0) }) {
            omitir("TOQUE NEGADO a «\(elemento.label)» (regla: \(motivo))")
            return false
        }
        if elemento.isHittable {
            elemento.tap()
        } else {
            if tapadoPorLaBarra(elemento) {
                // Si solo una parte queda bajo la barra, se toca la parte que sí se ve (nunca el centro: caería en la barra).
                guard let punto = puntoVisibleSobreLaBarra(elemento) else {
                    omitir("NO SE PUDO TOCAR «\(elemento.label)»: queda tapado por la barra de pestañas (defecto de la app)")
                    return false
                }
                elemento.coordinate(withNormalizedOffset: punto).tap()
                return true
            }
            elemento.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
        }
        return true
    }

    /// Un elemento que no es «hittable» y cuyo centro cae en la franja de la barra de pestañas (la de «Perfil», que
    /// todos los perfiles traen) está debajo de ella: tocarlo por coordenadas pulsaría la pestaña de encima.
    /// Punto (relativo al elemento) de su parte que se ve por encima de la barra de pestañas, o nil si se ve menos de 16 pt.
    private func puntoVisibleSobreLaBarra(_ elemento: XCUIElement) -> CGVector? {
        let barra = app.buttons.matching(NSPredicate(format: "label == %@", "Perfil"))
        guard let perfil = elementoMasBajo(barra), perfil.exists else { return nil }
        let marco = elemento.frame
        guard marco.height > 0 else { return nil }
        let arribaDeLaBarra = perfil.frame.minY - 12
        let desde = max(marco.minY, 120)
        let hasta = min(marco.maxY, arribaDeLaBarra)
        guard hasta - desde >= 16 else { return nil }
        let y = (desde + hasta) / 2
        return CGVector(dx: 0.5, dy: (y - marco.minY) / marco.height)
    }

    private func tapadoPorLaBarra(_ elemento: XCUIElement) -> Bool {
        let barra = app.buttons.matching(NSPredicate(format: "label == %@", "Perfil"))
        guard let perfil = elementoMasBajo(barra), perfil.exists else { return false }
        let titulosDeBarra = ["Perfil", "Hoy", "Eventos", "Órdenes", "Ordenes", "Ventas", "Entradas", "Vender", "Entregar",
                              "Corte", "Escanear", "En vivo", "Buscar", "Inicio", "Boletos"]
        if titulosDeBarra.contains(elemento.label) { return false }
        let marco = elemento.frame
        // Tapado si se mete en la franja de la barra (con un margen: el fondo de la barra empieza antes que sus botones).
        return marco.maxY > perfil.frame.minY + 8 && marco.midY > perfil.frame.minY - 60
    }

    /// Espera (poco) a que se apaguen los indicadores de carga.
    private func esperarSinCarga(_ segundos: TimeInterval = 8) {
        let limite = Date().addingTimeInterval(segundos)
        while Date() < limite {
            if app.activityIndicators.count == 0 && app.progressIndicators.count == 0 { return }
            Thread.sleep(forTimeInterval: 0.3)
        }
    }

    // MARK: - Alertas del sistema

    private func despejarAlertas() {
        let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        for _ in 0..<3 {
            let alerta = springboard.alerts.firstMatch
            guard alerta.exists, pulsarPermitir(en: alerta) else { return }
            Thread.sleep(forTimeInterval: 0.6)
        }
    }

    private func pulsarPermitir(en alerta: XCUIElement) -> Bool {
        for nombre in Self.botonesPermitir {
            let boton = alerta.buttons[nombre]
            if boton.exists {
                boton.tap()
                return true
            }
        }
        let cualquiera = alerta.buttons.firstMatch
        if cualquiera.exists {
            cualquiera.tap()
            return true
        }
        return false
    }
}
