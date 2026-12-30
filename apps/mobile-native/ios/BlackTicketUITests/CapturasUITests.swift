import UIKit
import XCTest

/// Dónde escribir lo que `tocable` va a consultar justo antes de preguntar `isHittable`: si XCTest detiene la prueba ahí, el último
/// renglón de `debug/ultimo-tocable.txt` dice qué elemento fue y cómo estaba la pantalla (la prueba la fija en `iniciar`).
enum DiagnosticoTocable {
    static var carpeta: URL?

    static func anotar(_ texto: String) {
        guard let carpeta = carpeta else { return }
        let destino = carpeta.appendingPathComponent("debug/ultimo-tocable.txt")
        try? FileManager.default.createDirectory(at: destino.deletingLastPathComponent(), withIntermediateDirectories: true)
        try? texto.write(to: destino, atomically: true, encoding: .utf8)
    }
}

extension XCUIElement {
    /// El predicado que ubica a un elemento dentro de sus contenedores por etiqueta y/o identificador (nil si no tiene ninguno).
    private func predicadoDeIdentidad(nombre: String, ident: String) -> NSPredicate? {
        if !nombre.isEmpty && !ident.isEmpty {
            return NSPredicate(format: "label == %@ AND identifier == %@", nombre, ident)
        }
        if !nombre.isEmpty { return NSPredicate(format: "label == %@", nombre) }
        if !ident.isEmpty { return NSPredicate(format: "identifier == %@", ident) }
        return nil
    }

    /// `isHittable` sin su trampa: cuando el elemento EXISTE pero queda recortado fuera de lo visible (una tarjeta de la lista de
    /// Inicio por debajo del borde de su ScrollView, ahora que todas se dibujan), XCTest no responde «no» sino que REGISTRA un fallo
    /// («Failed to determine hittability… Activation point invalid») y detiene la prueba entera aunque se declare esperado
    /// (`XCTExpectFailure`) y aunque `continueAfterFailure` sea true: en la corrida r5 de iPhone horizontal el comprador se quedó en 5
    /// capturas. El marco del elemento sí cae DENTRO de la ventana, pero recortado por el ScrollView que lo contiene (en horizontal,
    /// la columna izquierda mide 331×402 y la lista derecha 393×310 sobre una ventana de 874×402). Por eso, antes de preguntar, se
    /// comprueba que el centro del elemento quede dentro del marco de CADA ScrollView que lo contiene, en horizontal y en vertical.
    /// Un elemento recortado simplemente no es tocable.
    var tocable: Bool {
        guard exists else { return false }
        let marco = frame
        guard !marco.isNull, !marco.isInfinite, !marco.isEmpty else { return false }
        let app = XCUIApplication()
        let ventana = app.windows.firstMatch.frame
        guard ventana.intersects(marco) else { return false }
        let centro = CGPoint(x: marco.midX, y: marco.midY)
        // El centro tiene que caer en la ventana: es el punto de activación que XCTest evalúa en `isHittable`.
        guard ventana.insetBy(dx: -1, dy: -1).contains(centro) else { return false }
        // Quién lo recorta: los ScrollView que lo contienen, buscados por etiqueta o, si no tiene, por identificador. Un
        // elemento sin ninguna de las dos (un contenedor mudo) no se puede ubicar dentro de un scroll: solo se acepta si cabe
        // ENTERO en la ventana (MAPA-R5-05: ahí es donde `isHittable` registraba el fallo que detenía la prueba).
        let nombre = label
        let ident = identifier
        var duenos: [XCUIElement] = []
        var identidadExacta = false
        if !nombre.isEmpty && !ident.isEmpty {
            // Etiqueta E identificador juntos: dos botones con la misma etiqueta en paneles distintos («Elegir asientos» de la
            // tarjeta del mapa y el de la lista de zonas en iPad) se distinguen por su identificador.
            duenos = app.scrollViews.containing(
                NSPredicate(format: "label == %@ AND identifier == %@", nombre, ident)).allElementsBoundByIndex
            identidadExacta = true
        } else if !nombre.isEmpty {
            duenos = app.scrollViews.containing(NSPredicate(format: "label == %@", nombre)).allElementsBoundByIndex
        } else if !ident.isEmpty {
            duenos = app.scrollViews.containing(NSPredicate(format: "identifier == %@", ident)).allElementsBoundByIndex
        } else if !ventana.insetBy(dx: -1, dy: -1).contains(marco) {
            return false
        }
        // Dos elementos con la MISMA etiqueta en dos paneles (iPad vertical: «Elegir asientos» en la tarjeta del mapa, a la izquierda,
        // y en la lista de zonas, a la derecha) hacen que cada uno parezca contenido en el ScrollView del otro, y ninguno se podía
        // tocar (el mapa nunca se acercaba y no había asientos que elegir). Solo cuentan los ScrollView que tocan el marco del
        // elemento; si ninguno lo toca (todo recortado), se conservan todos y el centro decide.
        let cruzan = duenos.filter { $0.exists && $0.frame.intersects(marco) }
        let responsables = (identidadExacta || cruzan.isEmpty) ? duenos : cruzan
        for dueno in responsables where dueno.exists {
            let marcoDueno = dueno.frame
            if marcoDueno.isEmpty || marcoDueno.isNull || marcoDueno.isInfinite { continue }
            if !marcoDueno.insetBy(dx: -1, dy: -1).contains(centro) { return false }
        }
        // El resto depende de si el marco cabe ENTERO en la ventana:
        //  · Entero adentro: se pregunta `isHittable`, que es lo que descubre lo tapado por una hoja o un velo (con la barra de
        //    pestañas bajo una hoja, «Perfil» parecía tocable y el recorrido nunca cerraba la hoja de la orden: r6).
        //  · Asoma por un borde (la tarjeta «Concierto de Prueba…» de Inicio en horizontal, con el marco {{567, -3.5}, {320, 303.5}}):
        //    ahí XCTest no contesta «no» a `isHittable`, registra «Activation point invalid» y detiene la prueba entera (MAPA-R5-05),
        //    y tampoco sirve el predicado `hittable == true` de las consultas («Invalid key path hittable»). Se pide que se vea
        //    al menos la mitad y `tocar` lo pulsa por coordenada (`tocarVisible`).
        if ventana.insetBy(dx: -1, dy: -1).contains(marco) {
            // R7 (run 50512495312, iPhone horizontal, «Festivales, Festival de Verano…»): con el marco DENTRO de la ventana pero recortado
            // por el carrusel (o la lista) que lo contiene, el centro puede caer dentro del contenedor y aun así `isHittable` registra
            // «Activation point invalid» y detiene la prueba entera. Ante la duda NO se pregunta: si CUALQUIER contenedor desplazable
            // (ScrollView, colección —las List y los carruseles paginados lo son— o tabla) que toca el marco no lo contiene entero,
            // el elemento no es tocable por ahora (`desplazarHasta` lo trae a la vista; `tocar` lo pulsa por coordenada).
            for dueno in responsables where dueno.exists {
                let marcoDueno = dueno.frame
                if marcoDueno.isEmpty || marcoDueno.isNull || marcoDueno.isInfinite { continue }
                if !marcoDueno.insetBy(dx: -2, dy: -2).contains(marco) {
                    DiagnosticoTocable.anotar("RECORTADO por su ScrollView «\(nombre)» [\(ident)] marco \(NSCoder.string(for: marco)) contenedor \(NSCoder.string(for: marcoDueno))")
                    return false
                }
            }
            if let predicadoDeContenedor = predicadoDeIdentidad(nombre: nombre, ident: ident) {
                let otrosContenedores: [XCUIElementQuery] = [app.collectionViews, app.tables]
                for consulta in otrosContenedores {
                    for dueno in consulta.containing(predicadoDeContenedor).allElementsBoundByIndex where dueno.exists {
                        let marcoDueno = dueno.frame
                        if marcoDueno.isEmpty || marcoDueno.isNull || marcoDueno.isInfinite { continue }
                        if !marcoDueno.intersects(marco) { continue }
                        if !marcoDueno.insetBy(dx: -2, dy: -2).contains(marco) {
                            DiagnosticoTocable.anotar("RECORTADO por su colección/tabla «\(nombre)» [\(ident)] marco \(NSCoder.string(for: marco)) contenedor \(NSCoder.string(for: marcoDueno))")
                            return false
                        }
                    }
                }
            }
            DiagnosticoTocable.anotar("PREGUNTA isHittable «\(nombre)» [\(ident)] marco \(NSCoder.string(for: marco)) ventana \(NSCoder.string(for: ventana))")
            return isHittable
        }
        let visible = ventana.intersection(marco)
        guard !visible.isNull, visible.width * visible.height >= marco.width * marco.height * 0.5 else {
            DiagnosticoTocable.anotar("POCO VISIBLE «\(nombre)» [\(ident)] marco \(NSCoder.string(for: marco)) ventana \(NSCoder.string(for: ventana))")
            return false
        }
        return true
    }
}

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
///   BT_LETRA_GRANDE  `1` para lanzar la app con la letra grande de accesibilidad (AX L); `2` con la MÁXIMA (AX XXXL, ronda 7)
///   BT_MOVIMIENTO_REDUCIDO  `1` si el simulador ya tiene «Reducir movimiento» encendido (lo hace el script; la prueba lo comprueba)
///   BT_VENTAS        lista, separada por comas, de las ventas que hace la taquilla en la base DESECHABLE del runner, en este
///                    orden: `exacto` (efectivo justo), `cambio` (efectivo con cambio), `tarjeta`, `mixto` (tarjeta y mixto, en
///                    modo de PRUEBAS del cobro). Vacío o ausente: la taquilla no vende nada. Sustituye a BT_VENTA_UNICA (ronda 7).
///   BT_VENTA_UNICA   `1` = lo mismo que BT_VENTAS=exacto (se conserva por compatibilidad con corridas viejas)
///   BT_COMPRA        `1` SOLO en la prueba de compra (`testCompra`): autoriza pulsar «Comprar», «Pagar» y «Simular pago» en la
///                    base y el API DESECHABLES del runner, que corre en modo de demostración (sin cargo real)
///   BT_COMPRA_METODO `tarjeta`, `spei` u `oxxo`: el método con que `testCompra` paga (el script lo reparte entre variantes)
///
/// Cada captura se llama `<perfil>-<pantalla>-<variante>.png`. Las cuentas son `<rol>@<BT_DOMINIO>`.
///
/// Enlaces de la app (aviso de la lista de espera): la prueba no puede abrir un `boletera://…` por sí sola. Escribe la
/// dirección en `BT_SHOT_DIR/.abrir-url` y espera a que el archivo desaparezca: el vigía de `ios/scripts/capturas-ios.sh`
/// la toma, renueva el plazo de la liga de prueba y la abre con `simctl openurl` (solo enlaces de su lista blanca).
/// Sin ese script (corrida a mano) la captura se omite con su motivo.
///
/// REGLAS (de Adam): NO compra, NO cobra con tarjeta, NO registra cuentas, NO entrega boletos, NO cierra turno ni caja,
/// NO transfiere ni revende, NO admite a nadie en la puerta. Solo navega, abre hojas y las cancela. Las únicas
/// escrituras son las que hace la propia app al navegar (iniciar sesión, abrir la caja de la taquilla con fondo $0) y,
/// con `BT_VENTA_UNICA=1`, UNA venta completa en efectivo en la base desechable del runner para ver la pantalla de éxito.
/// Tampoco se paga un abono («Pagar $…»), no se aparta ni se compra un lugar de la lista de espera («Comprar ahora») ni se
/// apunta a nadie en ella («Avisarme»): esas pantallas solo se miran y se cierran.
/// `tocar` se niega a pulsar cualquier botón cuya etiqueta suene a una de esas acciones (`Self.prohibidos`); las pocas
/// hojas que se abren con botones así de peligrosos («Entregar boletos», «Cerrar caja», «Retirar efectivo…») pasan por
/// `abrirHojaProtegida`, que solo pulsa el botón de la pantalla y NUNCA el que confirma dentro de la hoja.
///
/// CADA CAPTURA SALE DE LA PANTALLA QUE DICE SU NOMBRE: antes de capturar se espera un elemento propio de esa pantalla
/// (`capturarPantalla`). Si no aparece, no se guarda nada con ese nombre (así no se repiten ni se cruzan capturas) y se
/// anota en `resumen-<perfil>-<variante>.txt` con el árbol de accesibilidad en `debug/`. Las hojas se cierran (y se
/// comprueba que se cerraron) antes de cambiar de pestaña.
///
/// Todo es TOLERANTE: si algo no aparece se anota y el recorrido sigue. Solo falla si la app no arranca o si no se puede
/// entrar con la cuenta.
@MainActor
final class CapturasUITests: XCTestCase {

    // MARK: - Estado

    var app: XCUIApplication!
    var perfil = "perfil"
    /// Argumentos de arranque que una prueba suma a los de siempre (`lanzar`): se limpian al terminar de usarlos.
    var argumentosExtra: [String] = []
    /// El recorrido del comprador deja salir «¿Qué te gusta ver?» para capturarla.
    var conPrimeraVez = false
    /// Con qué perfil entra quien administra y además vende («Elige tu perfil»).
    var modoAlEntrar = "Administración"
    var monitorDeAlertas: NSObjectProtocol?
    var capturadas: [String] = []
    var omitidas: [String] = []
    var pasosDeDepuracion = 0
    /// Lo que tenía la pantalla en la última captura: sirve para no guardar dos veces lo mismo («abajo» = «arriba»).
    var ultimaPantalla: Data?
    var ventasHechas = 0
    /// Va después del perfil en `resumen-<perfil><sufijo>-<variante>.txt`: las pruebas extra del mismo perfil (estados, compra,
    /// letra máxima) no pisan el resumen de la prueba principal.
    var sufijoResumen = ""
    /// R7: ya se volcó el árbol de la ventana flotante de iPadOS (una vez por prueba basta).
    var avisoVentanaFlotante = false

    static let entorno = ProcessInfo.processInfo.environment

    /// Correo de una cuenta de prueba del seed de CI: `<rol>@<dominio>`.
    static func correo(_ rol: String) -> String {
        let dominio = (entorno["BT_DOMINIO"] ?? "").isEmpty ? "ci.example.com" : entorno["BT_DOMINIO"]!
        return "\(rol)@\(dominio)"
    }
    let variante: String = CapturasUITests.entorno["BT_VARIANTE"] ?? "iphone-vertical"
    let horizontal: Bool = CapturasUITests.entorno["BT_ORIENTACION"] == "horizontal"
    /// Letra grande de cualquier tamaño (AX L o la máxima): los guiones que ajustan su recorrido a la letra grande miran este.
    let letraGrande: Bool = ["1", "2"].contains(CapturasUITests.entorno["BT_LETRA_GRANDE"] ?? "")
    /// La letra MÁXIMA de accesibilidad (AX XXXL, ronda 7).
    let letraMaxima: Bool = CapturasUITests.entorno["BT_LETRA_GRANDE"] == "2"
    let movimientoReducido: Bool = CapturasUITests.entorno["BT_MOVIMIENTO_REDUCIDO"] == "1"
    /// Las ventas de la taquilla de esta variante, en orden (ver BT_VENTAS arriba).
    let ventasPedidas: [String] = {
        let lista: String = CapturasUITests.entorno["BT_VENTAS"] ?? ""
        var ventas: [String] = lista.split(separator: ",").map { (parte: Substring) -> String in
            String(parte).trimmingCharacters(in: .whitespaces).lowercased()
        }
        if ventas.isEmpty && CapturasUITests.entorno["BT_VENTA_UNICA"] == "1" { ventas = ["exacto"] }
        return ventas.filter { (venta: String) -> Bool in !venta.isEmpty }
    }()
    var ventaUnica: Bool { ventasPedidas.contains("exacto") }
    /// Solo la prueba de compra puede pulsar «Comprar», «Pagar» y «Simular pago».
    let compraAutorizada: Bool = CapturasUITests.entorno["BT_COMPRA"] == "1"
    let metodoDeCompra: String = (CapturasUITests.entorno["BT_COMPRA_METODO"] ?? "tarjeta").lowercased()

    /// Etiquetas que NUNCA se pulsan con `tocar` (guarda de las reglas de arriba). Todo en minúsculas, sin acentos.
    static let prohibidos = [
        "confirmar", "eliminar", "entregar boletos", "entregar boleto", "cerrar turno", "cerrar caja", "pagar", "comprar",
        "transferir", "revender", "publicar", "reembols", "admitir", "registrar cobro", "cobro confirmado",
        "registrar retiro", "dejar pasar", "registrar salida", "crear cuenta", "enviar", "borrar", "cancelar compra",
        // M-EVENTOS: cancelar un evento devuelve el dinero; duplicar crea otro evento; «Armar el arte» llama a la IA.
        "cancelar el evento", "cancelar y devolver", "crear la copia", "armar el arte", "rehacer el arte"
    ]

    /// Botones que por sí solos nunca se tocan (coincidencia exacta de la etiqueta): «Avisarme» es el que APUNTA a una
    /// persona en la lista de espera; «Avisarme si se libera» (el que abre la hoja) sí se toca.
    static let prohibidosExactos = ["avisarme", "comprar ahora", "dejar pasar", "confirmar cobro"]

    /// Botones que aceptan un permiso del sistema o el aviso «¿Abrir en BlackTicket?» de un enlace (español de México e inglés).
    static let botonesPermitir = [
        "Permitir al usar la app", "Permitir mientras se usa la app", "Permitir una vez", "Permitir",
        "Aceptar", "OK", "Abrir", "Open", "Allow While Using App", "Allow Once", "Allow"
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
            "resumen-\(perfil)\(sufijoResumen)-\(variante).txt",
            "Perfil: \(perfil)\(sufijoResumen)\nVariante: \(variante)\nCapturadas (\(capturadas.count)):\n  \(lista)\n"
                + "Omitidas (\(omitidas.count)):\n\(faltas)\n"
        )
        try super.tearDownWithError()
    }

    // MARK: - Pruebas (una por perfil; el flujo elige cuáles correr con -only-testing)

    /// Antes de entrar: Entrar vacío, con errores de campo, con teclado, «¿Olvidaste…?» y Crear cuenta paso 1 y 2.
    /// No crea nada: los pasos del registro se validan en el propio teléfono y «Crear cuenta» NUNCA se pulsa.
    func testAuth() throws {
        lanzar("auth")
        guard buscar([app.textFields.firstMatch], timeout: 40) != nil else {
            volcar("sin-entrar")
            XCTFail("La app no llegó a la pantalla Entrar")
            return
        }
        capturar("entrar-vacio")

        // «Entrar» con los dos campos vacíos: errores por campo (sin red). Con letra grande el botón queda abajo: se
        // busca con scroll y, después de tocarlo, se vuelve arriba para que los errores salgan en la captura.
        if tocarIdOTexto("auth-entrar-boton", "Entrar", exacto: true) {
            if esperarErroresDeCampo() {
                // R7b (AUTH-R7-03): con letra grande/máxima la app lleva sola el primer error a la vista; subir al inicio lo
                // desharía. Se captura tal cual queda (tras una pausa para que termine el desplazamiento) y solo con letra normal
                // se sube al inicio.
                if letraMaxima || letraGrande {
                    pausa(1.2)
                } else {
                    subirAlInicio(3)
                }
                capturar("entrar-errores")
            } else {
                omitir("entrar-errores: tras tocar «Entrar» no apareció ningún error de campo")
                volcar("sin-errores-entrar")
            }
        } else {
            omitir("entrar-errores: no se encontró el botón Entrar")
            volcar("sin-boton-entrar")
        }

        // Teclado abierto en el correo.
        subirAlInicio(3)
        let correo = app.textFields.firstMatch
        if correo.exists {
            tocar(correo)
            pausa(1.2)
            if app.keyboards.count > 0 {
                capturar("entrar-teclado")
            } else {
                omitir("entrar-teclado: el teclado no se abrió")
            }
            cerrarTeclado()
        }

        // La alternativa: «Entrar con contraseña» (el código por correo es lo principal desde el 20-12-2026).
        if tocarIdOTexto("auth-entrar-modo-contrasena", "Entrar con contraseña", exacto: true) {
            if buscar([app.secureTextFields.firstMatch], timeout: 8) != nil {
                subirAlInicio(3)
                capturar("entrar-contrasena-vacio")
            } else {
                omitir("entrar-contrasena-vacio: no apareció el campo de contraseña tras «Entrar con contraseña»")
            }
        } else {
            omitir("entrar-contrasena-vacio: no se encontró «Entrar con contraseña»")
        }

        // «¿Olvidaste tu contraseña?» con el correo vacío: solo avisa que falta el correo.
        if tocarIdOTexto("auth-entrar-olvide", "Olvidaste") {
            let aviso = porEtiqueta("Escribe tu correo")
            // Con letra grande el aviso queda fuera de la parte dibujada de la pantalla (ni siquiera existe todavía en el
            // árbol): se desplaza primero hasta verlo entero y solo entonces se espera.
            _ = desplazarHasta(aviso, maximo: 4)
            if buscar([aviso], timeout: 4) != nil {
                capturar("entrar-olvide-aviso")
            } else {
                omitir("entrar-olvide-aviso: no apareció el texto de apoyo «Escribe tu correo…»")
            }
        } else {
            omitir("entrar-olvide-aviso: no se encontró «¿Olvidaste tu contraseña?»")
        }

        // La contraseña escrita (de mentira): sus puntos y el ojo quedan centrados en la caja, ocultos y a la vista.
        let claveFalsa = app.secureTextFields.firstMatch
        if claveFalsa.exists, llenar(claveFalsa, "ClaveDePrueba1") {
            subirAlInicio(3)
            capturar("entrar-contrasena-escrita", nota: "contraseña de mentira escrita y oculta")
            let mostrar = botonPorEtiqueta("Mostrar contraseña")
            if mostrar.exists {
                tocarVisible(mostrar)
                pausa(0.8)
                capturar("entrar-contrasena-visible", nota: "con el ojo abierto")
            }
        } else {
            omitir("entrar-contrasena-escrita: no se pudo escribir en el campo de contraseña")
        }

        // AUTH-R3-02 y AUTH-R4-01: el enlace «¿Primera vez? Crea tu cuenta» se aparta A PROPÓSITO mientras el teclado está
        // abierto (la app no lo deja bajo las teclas), y «¿Olvidaste tu contraseña?» con el correo vacío deja el foco en el
        // campo Correo. En iPhone acostado y con letra grande el guion buscaba el enlace con el teclado arriba y no lo
        // encontraba: no era un defecto de la app, era el guion. Se vuelve a abrir la app (Entrar en reposo, sin teclado)
        // antes de abrir el registro: es el estado en el que lo ve una persona que llega por primera vez.
        lanzar("auth")
        guard buscar([app.textFields.firstMatch], timeout: 40) != nil else {
            volcar("sin-entrar-para-registro")
            omitir("crear-cuenta: no volvió la pantalla Entrar para abrir el registro")
            return
        }
        pausa(1)
        crearCuentaPasos()
        codigoDeCaptura()
    }

    /// La pantalla del código (lámina 26). El guion no manda códigos (no pide ninguno al servidor), así que la app la abre sola con
    /// `-BT_VISTA_CODIGO 1` (solo en esta compilación): un correo de muestra y nada más; no se escribe un código completo, así que
    /// no se verifica nada.
    func codigoDeCaptura() {
        argumentosExtra = ["-BT_VISTA_CODIGO", "1"]
        lanzar("auth")
        argumentosExtra = []
        let campo = porId("auth-codigo-campo")
        guard buscar([campo], timeout: 30) != nil else {
            omitir("codigo: la pantalla del código no se abrió con -BT_VISTA_CODIGO")
            volcar("sin-codigo")
            return
        }
        // El teclado sube solo (la pantalla enfoca el campo a los 0.45 s): primero se ve tal cual la abre la app.
        pausa(2)
        capturar("codigo", nota: "recién abierta, con el teclado y el primer cuadro activo")
        // Tres dígitos de mentira (un código completo se verificaría): los cuadros se llenan de uno en uno.
        if llenar(campo, "123") {
            pausa(0.6)
            capturar("codigo-tres-digitos", nota: "tres dígitos de mentira; no se verifica con menos de seis")
        }
        cerrarTeclado()
        pausa(1)
        capturar("codigo-sin-teclado", nota: "con el teclado cerrado: el botón Confirmar y los enlaces")
    }

    /// Crear cuenta (un solo paso y sin contraseña desde el 20-12-2026): vacío, con errores, lleno de datos FALSOS y con la casilla
    /// de términos sin marcar. «Crear cuenta» solo se toca con la casilla sin marcar (o con todo vacío): la app lo rechaza en el
    /// teléfono y NO llama al servidor, así que no se crea nada ni se manda ningún código.
    func crearCuentaPasos() {
        subirAlInicio(3)
        guard tocarIdOTexto("auth-entrar-crear-cuenta", "Crea tu cuenta") else {
            omitir("crear-cuenta: no se encontró el enlace «Crea tu cuenta» ni con scroll")
            volcar("sin-enlace-crear-cuenta")
            return
        }
        // Solo se guarda si de verdad es el registro (si fuera Entrar, saldría con el nombre de otra pantalla).
        let crear = porId("auth-registro-crear")
        guard buscar([crear], timeout: 12) != nil else {
            omitir("crear-cuenta: tocar «Crea tu cuenta» no abrió el registro (sigue Entrar)")
            volcar("sin-registro")
            return
        }
        pausa(1)
        capturar("crear-cuenta")

        // «Crear cuenta» vacío: un error por campo (la app lo rechaza en el teléfono; `tocar` se niega a este botón a propósito,
        // por eso va por coordenada, y solo mientras NO haya nada que enviar).
        _ = desplazarHasta(crear, maximo: 4)
        crear.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
        pausa(1)
        if esperarErroresDeCampo() {
            subirAlInicio(3)
            capturar("crear-cuenta-errores")
        } else {
            omitir("crear-cuenta-errores: no aparecieron errores tras «Crear cuenta» vacío")
            volcar("sin-errores-registro")
        }

        // Datos falsos de prueba (nada se envía: sin la casilla de términos la app no manda nada).
        subirAlInicio(3)
        let nombre = campoConMarcador("Tu nombre y apellido", respaldo: 0)
        let correo = campoConMarcador("tucorreo@ejemplo.com", respaldo: 1)
        let lleno = llenarEncadenado([
            (nombre, "Prueba Muestra"),
            (correo, "registro-prueba@ci.example.com")
        ], cerrarAlFinal: true)
        if !lleno {
            omitir("crear-cuenta-lleno: no se pudieron llenar el nombre y el correo")
            volcar("sin-llenar-registro")
            return
        }
        subirAlInicio(3)
        capturar("crear-cuenta-lleno")

        // Con los datos puestos y la casilla de términos SIN marcar, «Crear cuenta» solo muestra el error de la casilla.
        _ = desplazarHasta(crear, maximo: 4)
        crear.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
        pausa(1)
        let terminos = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS[c] %@", "Acepta los términos")).firstMatch
        if buscar([terminos], timeout: 4) != nil {
            capturar("crear-cuenta-terminos", nota: "datos puestos y casilla sin marcar: el error de la casilla, sin llamar al servidor")
        } else {
            omitir("crear-cuenta-terminos: no apareció el error de la casilla de términos")
            volcar("sin-error-terminos")
        }
    }

    func testComprador() throws {
        conPrimeraVez = true
        guard iniciar(rol: "comprador") else { return }
        primeraVezYParaTi()
        // Tras entrar, el Inicio carga la cartelera: sin esta pausa la captura a veces sale con los esqueletos (Noche, AX 402).
        pausa(2.5)
        capturar("inicio")
        desplazar(1)
        capturarSiCambio("inicio-desplazado", motivo: "Inicio cabe entero en esta pantalla: bajar no cambió nada")
        capturarAlFinal("inicio-final", maximo: 8)
        subirAlInicio()

        // Aviso «Se liberó un lugar para ti» (liga de la lista de espera) y la ficha de un evento agotado con su hoja.
        avisoDeListaDeEspera()
        avisoVencidoDeListaDeEspera()
        eventoAgotadoYListaDeEspera()

        // Evento SIN mapa (Concierto de Prueba): su ficha y su lista de zonas con el aviso de «sin mapa». Se prueba cada
        // evento de Inicio hasta dar con el que trae el aviso (en horizontal la lista abre en otro orden).
        var vistoSinMapa = false
        var primeraFicha: String?
        // R7 (run 50512495312): en horizontal Inicio es un carrusel con las tarjetas recortadas y tocarlas tumbó la prueba entera:
        // no se recorre, se va directo a Buscar («concierto» → «Concierto de Prueba»), abajo.
        let titulosDeInicio: [String] = horizontal ? [] : ["Concierto de Prueba", "Noche Indie", "Función de hoy", "Stand-up", "Festival de Verano"]
        for titulo in titulosDeInicio {
            guard abrirEvento([titulo]) else { continue }
            if primeraFicha == nil { primeraFicha = titulo }
            let aviso = porEtiqueta("no tiene mapa")
            if desplazarHasta(aviso, maximo: 8) {
                vistoSinMapa = true
                subirAlInicio(3)
                capturar("evento")
                _ = desplazarHasta(aviso, maximo: 8)
                capturarSiCambio("evento-sin-mapa", motivo: "el aviso «Este recinto no tiene mapa» ya se veía en «evento»")
                capturarAlFinal("evento-zonas", maximo: 10)
                volver()
                break
            }
            volver()
        }
        // En horizontal Inicio es un carrusel con pocos eventos y el «Concierto de Prueba» no sale: se busca por nombre.
        if !vistoSinMapa, irAPestana("Buscar") {
            if buscarEnComprador("concierto"), abrirEvento(["Concierto de Prueba"]) {
                let aviso = porEtiqueta("no tiene mapa")
                if desplazarHasta(aviso, maximo: 8) {
                    vistoSinMapa = true
                    subirAlInicio(3)
                    capturar("evento")
                    _ = desplazarHasta(aviso, maximo: 8)
                    capturarSiCambio("evento-sin-mapa", motivo: "el aviso «Este recinto no tiene mapa» ya se veía en «evento»")
                    capturarAlFinal("evento-zonas", maximo: 10)
                }
                volver()
            }
            // El buscador queda limpio para su propia captura y se regresa a Inicio.
            _ = buscarEnComprador("")
            cerrarTeclado()
            _ = irAPestana("Inicio")
        }
        if !vistoSinMapa {
            omitir("evento-sin-mapa: ningún evento de Inicio trajo el aviso «Este recinto no tiene mapa»")
            volcar("sin-aviso-sin-mapa")
            if let titulo = primeraFicha, abrirEvento([titulo]) {
                capturar("evento")
                capturarAlFinal("evento-zonas", maximo: 10)
                volver()
            } else {
                omitir("evento: no se abrió ninguna ficha desde Inicio")
                volcar("sin-evento")
            }
        }

        if irAPestana("Buscar") {
            // La lista de eventos se buscó antes desde aquí y dejó la pantalla a medio deslizar.
            subirAlInicio()
            capturar("buscar")
            if let campo = campoDeBusqueda(), campo.exists {
                tocar(campo)
                pausa(1.2)
                capturar("buscar-teclado")
                // Búsqueda inteligente, mientras se escribe (sin enviar): el panel de sugerencias con su renglón
                // «Entiende fecha, ciudad, precio y género» y los grupos de resultados.
                escribir(campo, "indie")
                if buscar([porEtiqueta("Entiende fecha, ciudad")], timeout: 10) != nil {
                    pausa(1)
                    capturar("buscar-sugerencias")
                } else {
                    omitir("buscar-sugerencias: al escribir «indie» no apareció el panel de sugerencias («Entiende fecha, ciudad…»)")
                    volcar("sin-sugerencias")
                }
                escribir(campo, "\n")
                pausa(3.5)
                capturar("buscar-resultados")
                cerrarTeclado()
                // Una frase con lo que la búsqueda entiende (precio): sale la franja «Lo que entendí» con sus chips.
                if buscarEnComprador("concierto barato menos de 1000") {
                    if buscar([porEtiqueta("Lo que entendí")], timeout: 12) != nil {
                        pausa(1)
                        capturar("buscar-chips")
                    } else {
                        omitir("buscar-chips: la frase «concierto barato menos de 1000» no mostró «Lo que entendí»")
                        volcar("sin-chips")
                    }
                    cerrarTeclado()
                } else {
                    omitir("buscar-chips: no se pudo escribir la frase en el buscador")
                }
                // Evento CON mapa: se busca por nombre y se abre su ficha.
                if buscarEnComprador("gala") {
                    if tocarTexto("Gala en el Foro", espera: 8) {
                        pausa(2.5)
                        flujoDelMapa()
                        volver()
                        // «No hay lugares juntos» y «Necesito un lugar accesible» (zona «Mezanine» del seed): ficha recién abierta.
                        if tocarTexto("Gala en el Foro", espera: 8) {
                            pausa(2.5)
                            flujoDeLugaresJuntosYAccesible()
                            volver()
                        } else {
                            omitir("lugares-juntos: no se pudo volver a abrir «Gala en el Foro»")
                        }
                        // La página del recinto, desde el renglón del lugar en la ficha.
                        if tocarTexto("Gala en el Foro", espera: 8) {
                            pausa(2.5)
                            paginaDelRecinto()
                            volver()
                        } else {
                            omitir("recinto-pagina: no se pudo volver a abrir «Gala en el Foro»")
                        }
                    } else {
                        omitir("mapa: la búsqueda «gala» no mostró «Gala en el Foro»")
                        volcar("sin-gala")
                    }
                } else {
                    omitir("mapa: no se pudo escribir «gala» en el buscador")
                }
                // Recinto SIN butacas numeradas: pista de tierra y un cuadrito por lugar.
                cerrarTeclado()
                if buscarEnComprador("rodeo"), tocarTexto("Rodeo de Prueba", espera: 8) {
                    pausa(2.5)
                    planoPorZonas()
                    volver()
                } else {
                    omitir("rodeo: la búsqueda «rodeo» no mostró «Rodeo de Prueba»")
                    volcar("sin-rodeo")
                }
            } else {
                omitir("buscar-teclado: no se encontró el campo de búsqueda")
            }
        } else {
            omitir("buscar: no se encontró la pestaña Buscar")
        }

        cerrarHojasAbiertas()
        if irAPestana("Boletos") {
            capturar("boletos")
            if abrirBoleto(["Concierto de Prueba", "Noche Indie"]) {
                capturar("boleto-qr")
                capturarAlFinal("boleto-acciones", maximo: 4)
                volver()
            } else {
                omitir("boleto-qr: no se abrió el detalle de ningún boleto (se quedó en la lista)")
                volcar("sin-boleto")
            }
        } else {
            omitir("boletos: no se encontró la pestaña Boletos")
        }

        // Ronda 1: Reventa desde Boletos.
        cerrarHojasAbiertas()
        reventaDesdeBoletos()

        // Abonos de temporada (se llega por Perfil → Compras) y, al volver, el propio Perfil.
        cerrarHojasAbiertas()
        flujoDeAbonos()
        // Ronda 1: Mis compras, Transferencias, Guardados, Datos y seguridad, Recordatorios y Mis ventas en reventa.
        cerrarHojasAbiertas()
        flujoDeCuentaDelComprador()

        perfilYCierreDeSesion()
    }

    /// Con la ficha de un evento abierta: toca el nombre del recinto, captura su página y vuelve a la ficha.
    func paginaDelRecinto() {
        let renglon = app.descendants(matching: .any).matching(identifier: "evento.recinto").firstMatch
        guard desplazarHasta(renglon, maximo: 6) else {
            omitir("recinto-pagina: la ficha no trae el renglón del recinto")
            volcar("sin-renglon-recinto")
            return
        }
        tocar(renglon)
        guard buscar([porEtiqueta("Próximos eventos")], timeout: 15) != nil else {
            omitir("recinto-pagina: no abrió la página del recinto")
            volcar("sin-recinto")
            return
        }
        pausa(1.5)
        capturar("recinto-pagina")
        capturarAlFinal("recinto-pagina-final", maximo: 5)
        volver()
    }

    func testAdmin() throws {
        guard iniciar(rol: "admin") else { return }
        capturar("hoy")
        desplazar(1)
        capturarSiCambio("hoy-desplazado", motivo: "Hoy cabe entero en esta pantalla: bajar no cambió nada")
        capturarAlFinal("hoy-final", maximo: 8)
        subirAlInicio()

        if irAPestana("Eventos") {
            capturar("eventos")
            let candidatos = ["Gala en el Foro", "Concierto de Prueba", "Noche Indie", "Función de hoy", "Festival de Verano"]
            if abrirFichaDeEvento(candidatos) {
                capturar("evento-detalle")
                capturarMapa3DDelEvento()
                // Cada chip lleva a su sección: se captura SOLO si el chip quedó marcado y su sección a la vista.
                seccionDeFicha("zonas", chip: "Zonas", titulos: ["Todas las zonas", "Zonas"], captura: "evento-detalle-zonas")
                seccionDeFicha("dias", chip: "Días", titulos: ["Ventas por día"], captura: "evento-detalle-dias")
                seccionDeFicha("dinero", chip: "Dinero", titulos: ["Dinero del evento"], captura: "evento-detalle-dinero")
                capturarAlFinal("evento-detalle-abajo", maximo: 8)
                cerrarFichaDeEvento()
            } else {
                omitir("evento-detalle: no se abrió la ficha de ningún evento")
                volcar("sin-evento")
            }
        } else {
            omitir("eventos: no se encontró la pestaña Eventos")
        }

        cerrarHojasAbiertas()
        if irAPestana("Ventas") {
            capturar("ordenes")
            if let campo = campoDeBusqueda(), campo.exists {
                tocar(campo)
                pausa(1.2)
                capturar("ordenes-teclado")
                escribir(campo, "prueba\n")
                pausa(3.5)
                cerrarTeclado()
                capturar("ordenes-resultados")
                // Con letra grande las filas son altas y la orden queda más abajo (o aún sin dibujar): se baja buscándola.
                if abrirPrimeraOrdenDeLaLista() || tocarTexto("CI-ORD-0001", espera: 4) || tocarTexto("Comprador de Prueba", espera: 3)
                    || tocarTextoConDesplazamiento("CI-ORD-0001", intentos: 6)
                    || tocarTextoConDesplazamiento("Comprador de Prueba", intentos: 4) {
                    let acciones = NSPredicate(format: "identifier BEGINSWITH %@", "admin-orden-accion-")
                    let hojaDeOrden = app.descendants(matching: .any).matching(acciones).firstMatch
                    if buscar([hojaDeOrden, botonPorEtiqueta("Cerrar")], timeout: 10) != nil {
                        pausa(1.5)
                        capturar("orden-detalle")
                        // ADM-R4-01: con letra grande las acciones (Escribir, Reenviar, Copiar folio) van al final de la hoja: se baja
                        // hasta ahí y se captura (si el contenido ya cabía entero, se anota).
                        capturarAlFinal("orden-detalle-abajo", maximo: 6)
                    } else {
                        omitir("orden-detalle: al tocar la orden no se abrió su detalle")
                        volcar("sin-orden")
                    }
                    // La hoja se cierra y se COMPRUEBA antes de cambiar de pestaña (si no, tapaba el resto del recorrido).
                    cerrarHojasAbiertas()
                } else {
                    omitir("orden-detalle: no apareció la orden CI-ORD-0001 ni su comprador")
                    volcar("sin-orden")
                }
            } else {
                omitir("ordenes-teclado: no se encontró el campo de búsqueda")
            }
        } else {
            omitir("ordenes: no se encontró la pestaña Ventas")
        }

        // Ronda 1: Reembolsos y Compradores (secciones de Órdenes) y la pestaña Reportes.
        capturarSeccionesDeOrdenesDelAdmin()
        capturarReportesDelAdmin()

        // Perfil y Recintos van ANTES de editar eventos: en las corridas 50711493741 y 50713718009 (a00e04c7 y a66e413a) tocar
        // «Editar evento» dejó a la app en «Tu sesión venció» (la sesión se pierde) y el resto del recorrido (Perfil, Recintos y su 3D,
        // Crear evento) quedó sin capturar. Así lo que no depende de esa llamada se captura primero.
        perfilYCierreDeSesion()
        // «Recintos» (Más): la lista y el detalle de un recinto.
        _ = irAMas()
        capturarCobros()
        capturarFacturacion()
        capturarMensajes()
        capturarPagos()
        capturarCajas()
        capturarMiOrganizacion()
        capturarRecintosDelPerfil()
        // «Equipo» (Más): solo se mira; ninguna fila ni «Agregar a alguien» se toca.
        capturarEquipoDelPerfil()

        // M-EVENTOS: crear (IA de prueba y paso a paso), editar por secciones, publicar, duplicar y cancelar (solo se miran).
        capturarEventosDelAdmin()
    }

    /// R7 (run 50491299821, iPhone horizontal: «orden-detalle: al tocar la orden no se abrió su detalle»): con el teclado abierto en
    /// horizontal la lista queda corta (entre el campo de búsqueda y el teclado, ~95 pt) y desplazada: «Comprador de Prueba» estaba a
    /// y≈34, DETRÁS de la barra de búsqueda (el contenido se recorta en y≈98), y el toque caía en el campo (volvía a abrir el teclado).
    /// Aquí se sube la lista al inicio y se toca la primera fila de orden («Nombre, $total, Evento, Estado, N boletos, fecha») por un
    /// punto de su parte que de verdad se ve: debajo de la barra de búsqueda y encima del teclado (si sigue abierto).
    func abrirPrimeraOrdenDeLaLista() -> Bool {
        subirAlInicio(4)
        pausa(0.8)
        let ventana: CGRect = app.windows.firstMatch.frame
        let teclado: XCUIElement = app.keyboards.firstMatch
        let abajo: CGFloat = (teclado.exists && teclado.frame.minY > 0) ? teclado.frame.minY : ventana.maxY
        var arriba: CGFloat = 100
        if let campo = campoDeBusqueda(), campo.exists { arriba = max(arriba, campo.frame.maxY + 20) }
        // Primero las filas de «Comprador de Prueba» (la orden CI-ORD-0001 de siempre); si ninguna se ve, cualquier fila de orden.
        let predicados: [NSPredicate] = [
            NSPredicate(format: "label BEGINSWITH %@ AND label CONTAINS %@", "Comprador de Prueba", ", $"),
            NSPredicate(format: "label CONTAINS %@ AND label CONTAINS[c] %@", ", $", " boleto")
        ]
        for predicado in predicados {
            let filas = app.buttons.matching(predicado)
            for fila in filas.allElementsBoundByIndex where fila.exists {
                let marco: CGRect = fila.frame
                if marco.isNull || marco.isInfinite || marco.isEmpty { continue }
                let desde: CGFloat = max(marco.minY, arriba)
                let hasta: CGFloat = min(marco.maxY, abajo)
                if hasta - desde < 24 { continue }
                let punto: CGVector = CGVector(dx: marco.midX, dy: (desde + hasta) / 2)
                app.coordinate(withNormalizedOffset: CGVector(dx: 0, dy: 0)).withOffset(punto).tap()
                pausa(1.2)
                return true
            }
        }
        return false
    }

    func testPromotor() throws {
        guard iniciar(rol: "promotor") else { return }
        capturar("ventas")
        promotorPorZonaYPorVender()
        promotorVentasPorTipo()
        capturarAlFinal("ventas-final", maximo: 10)
        subirAlInicio(6)
        // Sin eventos asignados la barra trae solo Ventas y Perfil (Entradas se esconde).
        if irAPestana("Entradas") {
            pausa(1.5)
            capturar("entradas")
            promotorPuertaPorDia()
            capturarAlFinal("entradas-final", maximo: 8)
            subirAlInicio(6)
        } else {
            omitir("entradas: la barra no trae Entradas")
        }
        perfilYCierreDeSesion()
        // «Con Black Ticket» del Perfil: la Sala del evento y los Accesos de la organización (solo se miran).
        capturarSalaDelPromotor()
        capturarAccesosDelPromotor()
        // El Promotor no ve «Recintos y mapas», «Equipo» ni lo de crear y editar eventos.
        comprobarQueElPromotorNoAdministra()
    }

    /// «Por zona» (cada zona por canal, tipo o día) y «Lo que queda por vender». Solo se mira.
    func promotorPorZonaYPorVender() {
        pausa(2)
        for (titulo, nombre) in [("Por zona", "ventas-por-zona"), ("Lo que queda por vender", "ventas-por-vender")] {
            let encabezado = porEtiqueta(titulo, exacto: true)
            guard desplazarHasta(encabezado, maximo: 10) else {
                omitir("\(nombre): no apareció la sección «\(titulo)»")
                continue
            }
            pausa(1)
            capturar(nombre)
        }
    }

    /// «Por tipo de comprador» (Ventas del promotor): la sección y, con un renglón abierto, su detalle por zona.
    /// Solo existe con al menos dos tipos vendidos (el seed de CI deja Adulto, Adulto mayor y Niño). Un renglón abierto
    /// es un botón con valor «Cerrado»/«Abierto»: solo se despliega, nunca cambia nada.
    func promotorVentasPorTipo() {
        // Los tipos se piden aparte de las ventas: se les da un momento antes de buscar la sección.
        pausa(2)
        let titulo = porEtiqueta("Por tipo de comprador", exacto: true)
        guard desplazarHasta(titulo, maximo: 10) else {
            omitir("ventas-por-tipo: no apareció la sección «Por tipo de comprador» (el evento elegido no trae dos o más tipos vendidos)")
            volcar("sin-por-tipo")
            return
        }
        pausa(1)
        capturar("ventas-por-tipo")
        // El primer renglón cerrado que queda debajo del título.
        let cerrados = app.buttons.matching(NSPredicate(format: "value == %@", "Cerrado"))
        var fila: XCUIElement?
        for candidato in cerrados.allElementsBoundByIndex where candidato.exists && candidato.frame.minY >= titulo.frame.maxY - 4 {
            fila = candidato
            break
        }
        guard let renglon = fila, renglon.tocable, tocar(renglon) else {
            omitir("ventas-por-tipo-abierto: ningún tipo trae detalle por zona para desplegar")
            return
        }
        pausa(1)
        capturarSiCambio("ventas-por-tipo-abierto", motivo: "al tocar el renglón no cambió la pantalla")
    }

    /// «Puerta por día» (Entradas del promotor): por cada fecha, entraron, salieron y adentro.
    func promotorPuertaPorDia() {
        let titulo = porEtiqueta("Puerta por día", exacto: true)
        guard desplazarHasta(titulo, maximo: 10) else {
            omitir("entradas-puerta-por-dia: no apareció «Puerta por día» (aún no hay lecturas en la puerta de ese evento)")
            volcar("sin-puerta-por-dia")
            return
        }
        pausa(1)
        capturarSiCambio("entradas-puerta-por-dia", motivo: "«Puerta por día» ya se veía en la captura «entradas» (la pantalla no bajó)")
    }

    func testTaquilla() throws {
        guard iniciar(rol: "taquilla") else { return }

        // Primera vez en el teléfono: la hoja «Abrir caja». Desde la ola 2 abre en UN toque con el fondo de siempre
        // («Abrir con $500», id `taquilla.abrir-caja.abrir`) y «Otro monto» (id `taquilla.abrir-caja.otro-monto`) muestra el
        // teclado y los atajos $0 · $500 · $1,000. Se ve la hoja, se prueba «Otro monto» con el atajo de $500 y se abre con $0
        // (base desechable del runner) porque sin turno Vender no muestra funciones ni zonas.
        if buscar([porId("taquilla.abrir-caja.titulo"), app.staticTexts["Abrir caja"], app.staticTexts["ABRIR CAJA"]], timeout: 20) != nil {
            capturar("abrir-caja")
            if tocarIdOTexto("taquilla.abrir-caja.otro-monto", "Otro monto", exacto: true) {
                pausa(0.8)
                capturar("abrir-caja-otro-monto", nota: "«Otro monto»: el teclado y los atajos del fondo")
                if tocarTexto("$500", exacto: true, espera: 3) {
                    pausa(0.8)
                    capturar("abrir-caja-500")
                }
                _ = tocarTexto("$0", exacto: true, espera: 3)
            } else {
                omitir("abrir-caja-otro-monto: la hoja no trae «Otro monto» (se abre con el fondo de siempre)")
            }
            if tocarIdOTexto("taquilla.abrir-caja.abrir", "Abrir caja", exacto: false) {
                pausa(4)
            } else {
                omitir("abrir-caja: no se encontró el botón de abrir la caja (`taquilla.abrir-caja.abrir`)")
                volcar("sin-boton-abrir-caja")
            }
        } else {
            omitir("abrir-caja: la hoja no apareció (¿ya había turno?)")
        }

        // Si la caja ya estaba abierta en el servidor (otra variante del mismo runner la abrió), la app pregunta
        // «Retomaste el turno de las …»: se ve y se sigue con ese turno. «Cerrar ese turno y abrir uno nuevo» NO se toca.
        let retomar = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH %@", "Retomaste el turno")).firstMatch
        if retomar.waitForExistence(timeout: 5) {
            capturarRetomarTurno()
        } else if !capturadas.contains(where: { (c: String) -> Bool in c.contains("retomar-turno") }) {
            // R7 (TQ6-R6: `retomar-turno` faltaba en iPhone vertical, horizontal e iPad vertical): la primera variante de cada
            // corrida abre la caja ella misma y no ve «Retomaste el turno…». Antes el reingreso se hacía al FINAL, ya con la venta
            // hecha, y la app no lo mostraba; ahora se hace AQUÍ, con la caja recién abierta y antes de vender nada.
            retomarTurnoPorReingreso()
        }

        // R7: sin caja abierta Vender no muestra funciones ni zonas (todas las ventas fallaban): se comprueba antes de fotografiar.
        cajaAbiertaOAbrir(esperar: 2)
        capturar("vender-inicio")
        // Cada zona dice «Quedan N»: se elige la primera que se encuentre.
        if tocarTextoConDesplazamiento("Quedan", intentos: 3) {
            pausa(1.5)
            capturar("vender-zona")
            if !capturarAlFinal("vender-cantidad-cobro", maximo: 12, avisar: false) {
                // En iPad la venta cabe entera y la captura de la zona ya la mostraba. Se sube la cantidad (solo la venta en
                // pantalla; nada se cobra) para que el contador y el total se vean distintos.
                let mas = botonPorEtiqueta("Agregar uno")
                if mas.exists && mas.tocable, tocar(mas) {
                    pausa(1)
                    capturarSiCambio("vender-cantidad-cobro", motivo: "subir la cantidad no cambió la pantalla", nota: "cantidad subida a 2")
                } else {
                    omitir("vender-cantidad-cobro: la venta cabe entera en la pantalla y no se encontró «Agregar uno» para cambiarla")
                }
            }

            // Ola 2 (T7): asiento exacto en el plano del recinto (solo se abre, se prueba un toque y se quita).
            capturarAsientosDeVender()

            // Efectivo: se mira, se prueba «Otro monto» (teclado) y se CANCELA. Nunca se confirma aquí.
            if abrirHojaDeCobro(metodo: "Efectivo") {
                capturar("cobro-efectivo-hoja")
                if tocarIdOTexto("taquilla.cobro.efectivo.otro-monto", "Otro monto", exacto: true) {
                    pausa(0.8)
                    capturar("cobro-otro-monto")
                    _ = tocarTexto("Exacto", exacto: true, espera: 3)
                }
                cancelarHojaDeCobro()
            } else {
                omitir("cobro-efectivo-hoja: no se abrió la hoja de cobro (el botón «Cobrar $…» no se pudo pulsar)")
                volcar("sin-cobro-efectivo")
            }
            // Tarjeta.
            if abrirHojaDeCobro(metodo: "Tarjeta") {
                capturar("cobro-tarjeta-hoja")
                cancelarHojaDeCobro()
            } else {
                omitir("cobro-tarjeta-hoja: no se abrió la hoja de cobro con Tarjeta elegida")
                volcar("sin-cobro-tarjeta")
            }
            // Mixto (efectivo + tarjeta).
            if abrirHojaDeCobro(metodo: "Mixto") {
                capturar("cobro-mixto-hoja")
                cancelarHojaDeCobro()
            } else {
                omitir("cobro-mixto-hoja: no se abrió la hoja de cobro con Mixto elegido")
            }
            // R7: las ventas de BT_VENTAS (efectivo exacto, efectivo con cambio, tarjeta y mixto) en la base DESECHABLE del runner,
            // con el cobro de PRUEBAS; cada una deja su pantalla de éxito y las hojas de tarjeta y mixto ya llenas.
            ventasDeTaquilla()
        } else {
            omitir("vender-zona: no se encontró ninguna zona con lugares libres")
            volcar("sin-zona")
        }

        cerrarHojasAbiertas()
        if irAPestana("Entregar") {
            capturar("entregar")
            capturarEscanerDeEntregar()
            if let campo = campoDeBusqueda(), campo.exists {
                tocar(campo)
                pausa(1.2)
                escribir(campo, "pruebas")
                capturar("entregar-teclado")
                cerrarTeclado()
                // La lupa o «Buscar» solo CONSULTA órdenes.
                _ = tocarTexto("Buscar", exacto: true)
                entregarMostrarResultados()
            } else {
                omitir("entregar-teclado: no se encontró el campo de búsqueda")
            }
        } else {
            omitir("entregar: no se encontró la pestaña Entregar")
        }

        cerrarHojasAbiertas()
        if irAPestana("Corte") {
            pausa(1.5)
            // R7: con la caja cerrada el Corte no trae nada que ver (ni «Retirar efectivo» ni «Cerrar caja»): no se guarda como «corte».
            if buscar([porEtiqueta("Efectivo que debe haber")], timeout: 10) != nil {
                capturar("corte")
            } else {
                omitir("corte: no apareció «Efectivo que debe haber en caja» (¿la caja quedó cerrada o el corte no cargó?)")
                volcar("sin-corte")
            }
            if !capturarAlFinal("corte-abajo", maximo: 6, avisar: false) {
                if esIpad {
                    // R7 (TQ6-R6: `corte-abajo` faltaba en iPad): el Corte cabe entero; se guarda la misma vista, con su nota.
                    capturar("corte-abajo", nota: "iPad: el Corte cabe entero en la pantalla; es la misma vista que «corte»")
                } else {
                    omitir("corte-abajo: el contenido ya terminaba en la captura anterior (no hay nada más abajo)")
                }
            }
            subirAlInicio()
            capturarMenuDeVentaDelCorte()
            // Retirar efectivo y Cerrar caja: SOLO se abre la hoja y se cancela.
            if abrirHojaProtegida(boton: "Retirar efectivo de la caja", tituloId: "taquilla.retirar.titulo") {
                capturar("corte-retirar-hoja")
                cancelarHoja("Cancelar")
            } else {
                omitir("corte-retirar-hoja: no se abrió la hoja «Retirar efectivo»")
            }
            if abrirHojaProtegida(boton: "Cerrar turno", tituloId: "taquilla.cerrar-caja.titulo") {
                capturar("corte-cerrar-caja-hoja")
                // La hoja abre contando billetes: el teclado de números sale con «Teclear el total».
                let conteo = porId("taquilla.corte.cerrar.conteo")
                if conteo.exists, conteo.label.contains("Teclear") { tocarVisible(conteo); pausa(0.8) }
                // Un dígito: salen la diferencia y el PIN del gerente. Se mira que el teclado no se mueva; no se cierra nada.
                if teclearEnLaHoja("1") {
                    pausa(0.8)
                    capturar("corte-cerrar-caja-pin", nota: "un dígito tecleado: la diferencia y el PIN del gerente")
                } else {
                    omitir("corte-cerrar-caja-pin: no salió el teclado de «Teclear el total»")
                    volcar("sin-teclado-de-cierre")
                }
                cancelarHoja("Cancelar")
            } else {
                omitir("corte-cerrar-caja-hoja: no se abrió la hoja «Cerrar turno»")
            }
        } else {
            omitir("corte: no se encontró la pestaña Corte")
        }

        perfilYCierreDeSesion()

        // Último recurso: si el reingreso de arriba no consiguió «Retomaste el turno…», se intenta una vez más al final.
        if !capturadas.contains(where: { $0.contains("retomar-turno") }) {
            retomarTurnoPorReingreso()
        }
    }

    /// «Retomaste el turno de las …» solo sale al entrar con un turno ya abierto en el servidor. Se reinicia la app (sin
    /// cerrar el turno ni la caja) y se vuelve a entrar para verlo. «Cerrar ese turno y abrir uno nuevo» NO se toca.
    func retomarTurnoPorReingreso() {
        app.terminate()
        lanzar("taquilla")
        guard entrar(rol: "taquilla") else { return }
        pausa(2.5)
        despejarAlertas()
        // R7: tras reingresar la app muestra «ABRIR CAJA» (no recuerda el turno); `cajaAbiertaOAbrir` la abre con $0, espera «Retomaste
        // el turno…», lo fotografía y sigue con ese turno.
        if !cajaAbiertaOAbrir() {
            volcar("sin-retomar-reingreso")
        } else if !capturadas.contains(where: { (c: String) -> Bool in c.hasPrefix("\(perfil)-retomar-turno-") }) {
            omitir("retomar-turno: la caja quedó abierta tras reingresar pero la app no mostró «Retomaste el turno…»")
            volcar("sin-retomar-reingreso")
        }
    }

    func testPuerta() throws {
        guard iniciar(rol: "scanner") else { return }

        // La app recuerda la función elegida: si ya hay una, se pide cambiarla para ver la lista de funciones.
        guard prepararListaDeFunciones() else {
            omitir("elegir-funcion: no apareció la lista de funciones ni el escáner")
            volcar("sin-lista-funciones")
            perfilYCierreDeSesion()
            return
        }
        capturar("elegir-funcion")

        guard tocarTexto("Función de hoy") else {
            omitir("escanear: no se encontró «Función de hoy» para elegir la función")
            volcar("sin-funcion")
            perfilYCierreDeSesion()
            return
        }
        // Espera al escáner (en el simulador no hay cámara: la app lo explica en pantalla).
        guard esperarEscaner(timeout: 25) else {
            omitir("escanear-entrada: tras elegir la función no apareció el escáner")
            volcar("sin-escaner")
            perfilYCierreDeSesion()
            return
        }
        pausa(1.5)
        capturar("escanear-entrada")

        // Árbol de accesibilidad de Escanear: dice si los controles de abajo (Entrada/Salida, linterna, campo demo)
        // existen y dónde quedan respecto a la barra de pestañas.
        volcar("escanear-arbol")

        // Si algo abrió la hoja «¿Cambiar de función?», se descarta («Seguir en esta función»).
        descartarCambioDeFuncion()
        // La hoja «¿Cambiar de función?» se captura una vez por variante (si no salió ya al preparar la lista): se abre
        // desde la franja de función y se cierra con «Seguir en esta función». «Sí, cambiar de función» NO se toca aquí.
        if !capturadas.contains(where: { $0.contains("escanear-cambiar-funcion-hoja") }) {
            let barraDeFuncion = app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "Función:")).firstMatch
            if barraDeFuncion.exists, tocar(barraDeFuncion), porId("puerta.cambiarFuncion.seguir").waitForExistence(timeout: 8) {
                pausa(0.8)
                capturar("escanear-cambiar-funcion-hoja")
                descartarCambioDeFuncion()
            } else {
                omitir("escanear-cambiar-funcion-hoja: no se pudo abrir la hoja desde la franja de función")
            }
        }
        // En vivo ANTES de los veredictos de demostración: cada «pase» de demo suma 1 al «dentro» de este teléfono (no llega
        // al servidor) y la cifra dejaba de cuadrar con «han entrado» y «salieron» de la misma pantalla (5 contra 4 − 1).
        cerrarHojasAbiertas()
        if irAPestana("En vivo") {
            pausa(2)
            capturar("en-vivo")
            // R7 (run 50512495312): con letra grande y máxima En vivo no cabe y «Faltan», «Salieron», «Envío» y «Por puerta» quedan
            // abajo: se baja hasta el final real y se captura; luego se vuelve al inicio.
            capturarAlFinal("en-vivo-abajo", maximo: 10, avisar: false)
            subirAlInicio(5)
        } else {
            omitir("en-vivo: no se encontró la pestaña En vivo")
        }

        // Los veredictos se piden desde Escanear: se vuelve a esa pestaña por si algo cambió de pantalla.
        _ = irAPestana("Escanear")
        pausa(1)
        // Modo de pruebas sin cámara (`#if DEBUG`): el campo demo arranca visible con -BT_DEMO_PUERTA_CAMPO.
        // R7 (PU6-04): TODOS los veredictos de `CodigoDemoPuerta`, cada uno con su código en un campo limpio (la app ya vacía el campo
        // al pulsar «Probar»). En r6 los tres de letra grande salieron iguales («NO ES UN BOLETO»: los códigos se pegaban).
        // `demo:vencida` y `demo:sinpermiso` van al final de la prueba (ver `veredictosDeAviso`).
        veredictosDePuerta()
        ocultarCampoDemo()
        // Puerta v2: elegir mi puerta, código a mano, deshacer y el Perfil nuevo (`CapturasUITests+Puerta.swift`).
        puertaV2Capturas()

        // Modo Salida (el selector Entrada/Salida de la pantalla de escanear), por su identificador y, si no, por su texto.
        let modoSalida = porId("puerta.modo.salida")
        let entroEnSalida = (modoSalida.exists && modoSalida.tocable && tocar(modoSalida)) || tocarTexto("Salida", exacto: true, espera: 4)
        if entroEnSalida {
            pausa(1)
            capturar("escanear-salida")
            // El escaneo de SALIDA: el pase de demostración sigue el modo elegido (PU3-05).
            veredictoDeDemostracion("demo:pase", captura: "veredicto-salida")
            ocultarCampoDemo()
            let modoEntrada = porId("puerta.modo.entrada")
            if !(modoEntrada.exists && modoEntrada.tocable && tocar(modoEntrada)) {
                _ = tocarTexto("Entrada", exacto: true, espera: 4)
            }
            pausa(0.8)
        } else {
            omitir("escanear-salida: no se encontró el modo «Salida»")
        }

        // PU5-02: «dentro» de la cabecera de Escanear y el de En vivo salen de la misma cuenta. Los pases de demostración
        // ya movieron el número de este teléfono: En vivo se captura OTRA VEZ, ahora que cabecera y tabla deben coincidir.
        cerrarHojasAbiertas()
        if irAPestana("En vivo") {
            pausa(2)
            capturar("en-vivo-despues-de-pases")
        }
        _ = irAPestana("Escanear")
        pausa(0.8)

        // Historial de este equipo (teléfono: hoja; iPad: columna «Esta sesión», ya visible en el escáner).
        let botonHistorial = botonPorEtiqueta("Ver los últimos escaneos")
        if botonHistorial.exists {
            if tocarTexto("Ver los últimos escaneos") {
                if buscar([porEtiqueta("Últimos escaneos", exacto: true)], timeout: 8) != nil {
                    pausa(1)
                    capturar("historial-hoja")
                } else {
                    omitir("historial-hoja: no se abrió la hoja «Últimos escaneos»")
                    volcar("sin-historial")
                }
                cerrarHojasAbiertas()
            }
        } else if esIpad, buscar([porEtiqueta("Esta sesión")], timeout: 3) != nil {
            // iPad: el historial es la columna «Esta sesión» a la derecha del escáner (no hay hoja): se fotografía tal cual.
            capturar("historial-columna", nota: "iPad: columna «Esta sesión» (no hay hoja de historial)")
        } else if porId("puerta.sinCamara").exists {
            // R7 (run 50491299821): sin cámara (simulador) el escáner del teléfono en vertical solo pinta el selector Entrada/Salida
            // (`selectorSinCamara`) y NO la botonera (linterna, Historial, sonido), que vive en `controlesInferiores` y solo sale con
            // cámara (PuertaEscanerView.swift:199-203). La hoja «Últimos escaneos» no se puede abrir desde esta prueba: es de la APP.
            omitir("historial-hoja: sin cámara el escáner del teléfono vertical no pinta el botón «Ver los últimos escaneos» (PuertaEscanerView.swift:199-203, solo sale con cámara); no hay otra forma de abrir la hoja")
            volcar("sin-historial")
        } else {
            omitir("historial-hoja: no se encontró el botón «Ver los últimos escaneos» ni la columna «Esta sesión»")
            volcar("sin-historial")
        }

        cerrarHojasAbiertas()
        if irAPestana("Buscar") {
            capturar("buscar")
            if let campo = campoDeBusqueda(), campo.exists {
                tocar(campo)
                pausa(1.2)
                escribir(campo, "pruebas")
                pausa(1)
                capturar("buscar-teclado")
                cerrarTeclado()
                // La búsqueda de la puerta es en vivo (escribir ya consulta). JAMÁS se confirma una admisión: solo se
                // abre la hoja del boleto y se cancela.
                pausa(3.5)
                puertaBuscarResultados()
            }
        } else {
            omitir("buscar: no se encontró la pestaña Buscar")
        }

        // Puerta v2 en Marfil (teléfono vertical): relanza con la apariencia clara y vuelve a Noche.
        puertaV2EnMarfil()

        veredictosDeAviso()
        perfilYCierreDeSesion()
    }

    // MARK: - Recorridos comunes

    /// Lanza la app sin sesión, entra con la cuenta demo y espera a que salga la interfaz del perfil.
    func iniciar(rol: String) -> Bool {
        DiagnosticoTocable.carpeta = carpetaDeSalida()
        lanzar(rol)
        guard entrar(rol: rol) else { return false }
        pausa(2.5)
        despejarAlertas()
        return true
    }

    /// Perfil: arriba, abajo, y la hoja de «Cerrar sesión» (se mira y se CANCELA).
    func perfilYCierreDeSesion() {
        // Un teclado que quedó abierto (búsqueda, campo demo) tapa la barra de pestañas y el perfil nunca se alcanza.
        cerrarTeclado()
        cerrarHojasAbiertas()
        // En el admin la cuenta vive en «Más» › «Tu cuenta y ajustes»; en los demás perfiles es la pestaña «Perfil».
        var abierto = false
        if pestana("Perfil") == nil, irAMas() {
            pausa(1)
            capturar("mas")
            capturarAlFinal("mas-abajo", maximo: 3, avisar: false)
            let cuenta = botonPorEtiqueta("Tu cuenta y ajustes")
            if desplazarHasta(cuenta, maximo: 6), cuenta.exists {
                tocarVisible(cuenta)
                abierto = true
            }
        } else {
            abierto = irAPestana("Perfil")
        }
        guard abierto else {
            omitir("perfil: no se encontró la pestaña Perfil ni «Tu cuenta y ajustes» en Más")
            volcar("sin-perfil")
            return
        }
        pausa(1)
        // Una hoja que no se cerró taparía el perfil y la captura saldría con su nombre pero de otra pantalla: se cierra
        // y, si aun así sigue, no se guarda nada y se anota.
        func hayHojaAbierta() -> Bool {
            // Basta con que haya un botón «Cerrar» sobre la pantalla (visible o tapado, no importa): en el Perfil no hay
            // ninguno. Los que quedaron fuera de la ventana (contenido desplazado, otra hoja ya cerrada) no cuentan.
            let ventana = app.windows.firstMatch.frame
            let cerrar = app.buttons.matching(NSPredicate(format: "label == %@", "Cerrar"))
            return cerrar.allElementsBoundByIndex.contains { (boton: XCUIElement) -> Bool in
                boton.exists && !boton.frame.isEmpty && ventana.intersects(boton.frame)
            }
        }
        if hayHojaAbierta() {
            cerrarHoja()
            pausa(1)
        }
        if hayHojaAbierta() {
            omitir("perfil: una hoja seguía abierta encima del perfil y no se pudo cerrar; no se guardó nada con este nombre")
            volcar("hoja-no-cierra")
            return
        }
        subirAlInicio(2)
        capturar("perfil")
        capturarAlFinal("perfil-abajo", maximo: 8)
        let cerrarSesion = botonPorEtiqueta("Cerrar sesión", exacto: false)
        // Con el teléfono acostado el perfil es más largo que la pantalla: más gestos hasta el botón.
        if desplazarHasta(cerrarSesion, maximo: 10), tocar(cerrarSesion) {
            // La hoja de confirmación trae «Cancelar»: sin ella no se guarda nada con este nombre.
            if buscar([botonPorEtiqueta("Cancelar")], timeout: 6) != nil {
                pausa(0.8)
                capturar("perfil-cerrar-sesion-hoja")
                cancelarHoja("Cancelar")
            } else {
                omitir("perfil-cerrar-sesion-hoja: al tocar «Cerrar sesión» no apareció la hoja de confirmación")
                volcar("sin-hoja-cerrar-sesion")
            }
        } else {
            omitir("perfil-cerrar-sesion-hoja: no se encontró el botón «Cerrar sesión»")
        }
    }

    // MARK: - Comprador: el mapa del recinto

    /// Datos del plano sembrado por `seed-ci.ts` (evento «Gala en el Foro»): coordenadas del mapa de cada zona y las del
    /// recinto entero, para calcular dónde tocar con la cámara en «Ver todo» (el recinto ocupa el 86 % del marco).
    static let recintoAncho = 360.8
    static let recintoAlto = 530.0
    static let recintoCentroX = 260.0
    static let recintoCentroY = 265.0

    func zonaDelMapa(_ slug: String) -> (x: Double, y: Double) {
        switch slug {
        case "vip": return (260, 113)
        case "platea": return (260, 232)
        case "balcon": return (260, 366)
        default: return (260, 485)
        }
    }

    func elementoDelMapa() -> XCUIElement {
        return app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH %@", "Mapa del recinto")).firstMatch
    }

    /// Punto de la pantalla donde cae (x, y) del plano con la cámara en «Ver todo».
    func puntoDelPlano(_ mapa: XCUIElement, x: Double, y: Double) -> XCUICoordinate {
        let marco = mapa.frame
        let ancho = max(Double(marco.width), 1)
        let alto = max(Double(marco.height), 1)
        let escala = min(ancho * 0.86 / Self.recintoAncho, alto * 0.86 / Self.recintoAlto)
        let dx = 0.5 + ((x - Self.recintoCentroX) * escala) / ancho
        let dy = 0.5 + ((y - Self.recintoCentroY) * escala) / alto
        return mapa.coordinate(withNormalizedOffset: CGVector(dx: dx, dy: dy))
    }

    /// Punto a `(dx, dy)` puntos del centro del mapa (para tocar asientos con la cámara ya acercada).
    func puntoDesdeElCentro(_ mapa: XCUIElement, dx: Double, dy: Double) -> XCUICoordinate {
        let marco = mapa.frame
        let ancho = max(Double(marco.width), 1)
        let alto = max(Double(marco.height), 1)
        return mapa.coordinate(withNormalizedOffset: CGVector(dx: 0.5 + dx / ancho, dy: 0.5 + dy / alto))
    }

    /// Espera a que el mapa deje de ser el esqueleto y esté dibujado (con sus botones de acercar).
    func esperarMapaListo(timeout: TimeInterval) -> XCUIElement? {
        let limite = Date().addingTimeInterval(timeout)
        while Date() < limite {
            let mapa = elementoDelMapa()
            let esqueleto = porEtiqueta("Cargando el mapa del recinto")
            if mapa.exists && !esqueleto.exists && botonPorEtiqueta("Acercar el mapa").exists { return mapa }
            Thread.sleep(forTimeInterval: 0.4)
        }
        return nil
    }

    /// Lleva el mapa a la vista entero (en dos paneles ya está) con gestos cortos para no pasarse.
    func llevarMapaAVista(_ mapa: XCUIElement) -> Bool {
        for _ in 0..<10 {
            let marco = mapa.frame
            let pantalla = app.frame
            let cabeEntero = marco.minY >= pantalla.minY + 70 && marco.maxY <= pantalla.maxY - 40
            if cabeEntero && mapa.tocable { return true }
            if marco.height > pantalla.height - 120 && mapa.tocable { return true }
            if marco.minY < pantalla.minY + 70 {
                deslizarAbajo(0.18)
            } else {
                deslizarArriba(0.30)
            }
            pausa(0.7)
        }
        return mapa.tocable
    }

    func flujoDelMapa() {
        // Identidad: la ficha del evento con mapa trae «Zonas» y el mapa del recinto.
        // Con el recinto en 3D de portada (sistema v2) la ficha trae `ficha.explorar-3d` en vez del plano.
        guard buscar([app.staticTexts["Zonas"], porId("ficha.explorar-3d")], timeout: 12) != nil else {
            omitir("evento-con-mapa: no se abrió la ficha de «Gala en el Foro»")
            volcar("sin-ficha-gala")
            return
        }
        capturar("evento-con-mapa")
        asistenteDelEvento()
        // Flujo actual (3D de portada, «Elegir lugares», «Desde tu asiento»): ver `CapturasUITests+ElegirLugares.swift`. Si el 3D no
        // abre y la ficha cae al plano, sigue el flujo de siempre (plano en la ficha, «Plano · 3D», mapa a pantalla completa).
        if flujoDeLaFichaConEscena3D() {
            fichaDeArribaAAbajo()
            return
        }
        let mapaInicial = elementoDelMapa()
        _ = desplazarHasta(mapaInicial, maximo: 8)
        guard let mapa = esperarMapaListo(timeout: 30) else {
            omitir("mapa-completo: el mapa no terminó de cargar (o este evento no trae mapa)")
            volcar("sin-mapa")
            return
        }
        guard llevarMapaAVista(mapa) else {
            omitir("mapa-completo: el mapa no quedó a la vista")
            volcar("mapa-fuera-de-vista")
            return
        }
        // R7 (MAPA-R6: «No existe comprador-mapa-completo-*»): antes se omitía porque en iPad y en horizontal el mapa ya salía
        // entero en «evento-con-mapa» y `capturarSiCambio` lo daba por repetido. Ahora se ACERCA una vez con «Acercar el mapa» (la
        // cámara deja el encuadre) y se vuelve con «Ver todo el recinto»: así la captura sale en todas las variantes y prueba el botón.
        let acercarPrevio = botonPorEtiqueta("Acercar el mapa")
        if acercarPrevio.exists && acercarPrevio.tocable {
            acercarPrevio.tap()
            pausa(1.0)
        }
        // Cámara en «Ver todo» (si el botón existe es porque la cámara no está ya en el encuadre).
        let verTodo = botonPorEtiqueta("Ver todo el recinto")
        if verTodo.exists && verTodo.tocable {
            verTodo.tap()
            pausa(1.5)
        } else {
            // Sin «Ver todo» a la mano se deshace el acercamiento con «Alejar el mapa» para volver al encuadre del recinto.
            let alejar = botonPorEtiqueta("Alejar el mapa")
            if alejar.exists && alejar.tocable {
                alejar.tap()
                pausa(1.2)
            }
            omitir("mapa-completo (aviso): no se encontró el botón «Ver todo el recinto» tocable; se usó «Alejar el mapa» o se dejó el encuadre que había")
        }
        if mapa.exists && mapa.tocable {
            capturar("mapa-completo", nota: "recinto entero tras «Ver todo el recinto»")
        } else {
            omitir("mapa-completo: el mapa dejó de verse tras «Ver todo el recinto»")
            volcar("sin-mapa-completo")
        }
        // R7: la leyenda del mapa se pliega con letra grande (`mapa.leyenda.alternar`): se fotografía cerrada y abierta.
        let leyenda = porId("mapa.leyenda.alternar")
        if leyenda.exists && leyenda.tocable {
            leyenda.tap()
            pausa(1)
            capturar("mapa-leyenda", nota: "tras pulsar el botón de la leyenda (plegada o desplegada)")
            if leyenda.exists && leyenda.tocable {
                leyenda.tap()
                pausa(0.8)
            }
        }

        // Cada toque al plano pasa por `tocarEnElMapa`: no cae en el pie de compra (el total abría «Desglose» con letra
        // grande y la zona nunca se elegía), cierra «Desglose» si se abrió y reintenta.
        // Zona elegida: VIP, con su pastilla (precio y disponibles).
        let tocoVip = tocarEnElMapa { puntoDelPlano(mapa, x: zonaDelMapa("vip").x, y: zonaDelMapa("vip").y) }
        if tocoVip, buscar([botonPorEtiqueta("Cerrar")], timeout: 6) != nil {
            pausa(1)
            capturar("mapa-zona-elegida")
        } else {
            omitir("mapa-zona-elegida: al tocar la zona VIP no apareció su pastilla")
            volcar("sin-pastilla-vip")
        }

        // Zona agotada: el balcón (rayado, «Agotada» en la pastilla).
        let tocoBalcon = tocarEnElMapa { puntoDelPlano(mapa, x: zonaDelMapa("balcon").x, y: zonaDelMapa("balcon").y) }
        // R7: con la tarjeta de la zona en otro sitio (letra grande, horizontal) «Agotada» puede venir dentro de la etiqueta de un
        // botón o de un grupo y no como texto suelto: se acepta cualquier elemento cuya etiqueta sea o contenga «Agotada».
        let agotada = app.descendants(matching: .any).matching(NSPredicate(format: "label == %@ OR label CONTAINS[c] %@", "Agotada", "agotada")).firstMatch
        if tocoBalcon, buscar([agotada], timeout: 6) != nil {
            pausa(1)
            cerrarDesglose()
            capturar("mapa-zona-agotada", nota: "balcón agotado")
        } else {
            omitir("mapa-zona-agotada: al tocar el balcón no apareció «Agotada»")
            volcar("sin-pastilla-agotada")
        }

        // Acercar con asientos: se toca la platea y «Elegir asientos» (o, si no hay botón, el botón de acercar).
        tocarEnElMapa { puntoDelPlano(mapa, x: zonaDelMapa("platea").x, y: zonaDelMapa("platea").y) }
        pausa(1)
        // MAPA-R5-02: ahora hay dos «Elegir asientos» (la tarjeta de la zona en el mapa y el de la lista de zonas): se toca el
        // primero que se pueda tocar, no el primero que exista.
        let elegirAsientos = botonPorEtiqueta("Elegir asientos")
        _ = elegirAsientos.waitForExistence(timeout: 5)
        let tocables = app.buttons.matching(NSPredicate(format: "label == %@", "Elegir asientos")).allElementsBoundByIndex
        if let boton = tocables.first(where: { (candidato: XCUIElement) -> Bool in candidato.exists && candidato.tocable }) {
            boton.tap()
        } else {
            let acercar = botonPorEtiqueta("Acercar el mapa")
            for _ in 0..<2 where acercar.exists && acercar.tocable {
                acercar.tap()
                pausa(0.7)
            }
        }
        pausa(2.5)
        cerrarDesglose()
        capturar("mapa-acercado")

        // Asientos elegidos: la cámara quedó sobre el centro de la platea (asientos a ~22 pt entre sí); se prueban
        // varios puntos hasta tener dos asientos. Se comprueba con las fichas «Quitar Fila …» de «Tus asientos».
        let puntos: [(Double, Double)] = [
            (-11, 0), (11, 0), (-33, 0), (33, 0), (-11, 26), (11, 26), (-11, -26), (11, -26), (-55, 0), (55, 0)
        ]
        // Con letra grande la ficha es más larga y, al acercar, la página puede quedar desplazada con el centro del mapa fuera de
        // la pantalla: tocar «a 11 pt del centro» caía arriba, en el encabezado (ningún toque cayó en un asiento). Se desplaza
        // la ficha, por el borde, hasta que el centro del mapa quede entre el encabezado y el pie de compra.
        func tocarAsientosDelMapa() -> Int {
            for _ in 0..<5 {
                let centro = mapa.frame.midY
                let techo = techoDelPieDeCompra() - 40
                if centro < 170 {
                    deslizarAbajo(0.25)
                } else if centro > techo {
                    deslizarArriba(0.25)
                } else {
                    break
                }
                pausa(0.7)
            }
            var elegidos = 0
            for (dx, dy) in puntos where elegidos < 2 {
                let coordenada = puntoDesdeElCentro(mapa, dx: dx, dy: dy)
                // Un punto que cae en el pie de compra (total o «Comprar») no es un asiento: se salta.
                if coordenada.screenPoint.y > techoDelPieDeCompra() { continue }
                coordenada.tap()
                pausa(0.9)
                if cerrarDesglose() { continue }
                let fichas = app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "Quitar Fila"))
                elegidos = fichas.count
            }
            return elegidos
        }
        var elegidos = tocarAsientosDelMapa()
        // iPad vertical (r6): ni «Elegir asientos» ni «+» acercaban el mapa y la captura se perdía. Si el primer intento no dio
        // asientos se prueba, uno por uno, otro modo de acercar; cada uno deja su volcado y, si algo cambió, su captura, para
        // saber si falla el toque del capturador o el mapa de la app.
        if elegidos == 0 {
            let porId: (String) -> XCUIElement = { (id: String) -> XCUIElement in
                self.app.descendants(matching: .any).matching(identifier: id).firstMatch
            }
            let intentos: [(String, () -> Void)] = [
                ("tarjeta-por-coordenada", {
                    let b = porId("mapa.zona.elegirAsientos")
                    if b.exists { b.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap() }
                }),
                ("lista-por-coordenada", {
                    let b = porId("ficha.elegirAsientos")
                    if b.exists { b.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap() }
                }),
                ("mas-tres-veces", {
                    let b = self.botonPorEtiqueta("Acercar el mapa")
                    for _ in 0..<3 where b.exists {
                        b.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
                        self.pausa(0.8)
                    }
                }),
                ("pellizco", { mapa.pinch(withScale: 3, velocity: 1.5) }),
                ("doble-toque", { self.puntoDesdeElCentro(mapa, dx: 0, dy: 0).doubleTap() })
            ]
            for (indice, intento) in intentos.enumerated() where elegidos == 0 {
                let numero = indice + 1
                volcar("antes-acercar-\(numero)-\(intento.0)")
                intento.1()
                pausa(2.5)
                cerrarDesglose()
                _ = capturarSiCambio("mapa-acercado-intento-\(numero)-\(intento.0)", motivo: "el intento «\(intento.0)» no cambió la pantalla")
                elegidos = tocarAsientosDelMapa()
            }
        }
        // R7 (MAPA-R6: sin `asientos-elegidos` en iPhone horizontal): con la nueva disposición (el plano a toda la altura a la izquierda,
        // o a media altura arriba con letra grande) la separación entre asientos ya no es la de la lista de arriba. Último recurso:
        // un barrido en cuadrícula alrededor del centro del plano. Cada toque comprueba las fichas «Quitar Fila…»; si un toque
        // las bajó (volvió a tocar un asiento ya elegido y lo quitó) se repite para dejarlo elegido.
        if elegidos == 0 {
            elegidos = barridoDeAsientos(mapa)
        }
        if elegidos >= 1 {
            pausa(1)
            capturar("mapa-asientos-elegidos", nota: "\(elegidos) asientos")
            // El resumen («Tus asientos») queda más abajo en la ficha.
            let resumen = app.staticTexts["Tus asientos"]
            if desplazarHasta(resumen, maximo: 8) {
                pausa(0.8)
                // R7: siempre se guarda (MAPA-R6: «asientos-resumen» faltaba en iPad y en horizontal porque coincidía con
                // «asientos-elegidos»); si la pantalla no bajó, la nota lo dice.
                capturar("mapa-asientos-resumen", nota: "«Tus asientos» a la vista; si no se desplazó, coincide con «asientos-elegidos»")
            } else {
                omitir("mapa-asientos-resumen: no se encontró «Tus asientos» en la ficha")
            }
        } else {
            omitir("mapa-asientos-elegidos: ningún toque cayó en un asiento (¿la cámara quedó en otro lugar?)")
            volcar("sin-asientos-elegidos")
        }
        // M-3D: el mismo evento en 3D («Plano · 3D», «Desde tu asiento»), con los asientos que se acaban de elegir.
        flujoDelMapa3D()
        // Ronda 1: la ficha entera, de arriba a abajo.
        fichaDeArribaAAbajo()
    }

    /// Borde de arriba del pie fijo de compra de la ficha (el total con «Ver desglose» y «Comprar») y de la barra de
    /// pestañas de abajo: un toque por debajo de ese borde cae en ellos y no en el mapa.
    func techoDelPieDeCompra() -> CGFloat {
        var techo = app.windows.firstMatch.frame.height
        let total = app.buttons.matching(NSPredicate(format: "label ENDSWITH[c] %@", "Ver desglose")).firstMatch
        if total.exists && total.frame.height > 0 { techo = min(techo, total.frame.minY) }
        let comprar = botonComprarDelPie
        if comprar.exists && comprar.frame.height > 0 { techo = min(techo, comprar.frame.minY) }
        if let barra = perfilDeLaBarraInferior() { techo = min(techo, barra.frame.minY) }
        return techo - 10
    }

    /// Toca un punto del plano del mapa. Solo toca si el punto queda por encima del pie de compra (si no, desplaza la
    /// ficha para subirlo) y, si el toque abrió «Desglose» (cayó en el total), la cierra y reintenta. Hasta 4 intentos.
    /// Devuelve si tocó el plano. `punto` se recalcula en cada intento: el marco del mapa cambia al desplazar.
    @discardableResult
    func tocarEnElMapa(_ punto: () -> XCUICoordinate) -> Bool {
        cerrarDesglose()
        for intento in 0..<4 {
            let coordenada = punto()
            let y = coordenada.screenPoint.y
            if y > techoDelPieDeCompra() {
                deslizarArriba(0.2)
                pausa(0.7)
                continue
            }
            if y < 70 && intento < 2 {
                deslizarAbajo(0.2)
                pausa(0.7)
                continue
            }
            coordenada.tap()
            pausa(0.9)
            if cerrarDesglose() { continue }
            return true
        }
        return false
    }

    /// «Preguntar sobre este evento» (ficha con el asistente encendido): abre la hoja «Pregúntale a Black Ticket», la
    /// captura y la cierra. NO envía ninguna pregunta. El botón solo existe si la puerta de IA del API tiene su llave
    /// (en el CI normalmente no): sin él se anota y se sigue.
    func asistenteDelEvento() {
        let boton = botonPorEtiqueta("Preguntar sobre este evento")
        guard boton.waitForExistence(timeout: 4) else {
            omitir("evento-asistente-hoja: la ficha no trae «Preguntar sobre este evento» (el asistente depende de la llave de IA del API; el CI no la tiene)")
            return
        }
        guard boton.tocable, tocar(boton) else {
            omitir("evento-asistente-hoja: el botón «Preguntar sobre este evento» existe pero no se pudo tocar")
            volcar("asistente-no-toca")
            return
        }
        if buscar([porEtiqueta("Pregúntale a Black Ticket")], timeout: 8) != nil {
            pausa(1)
            capturar("evento-asistente-hoja")
            cerrarHoja()
            pausa(1)
        } else {
            omitir("evento-asistente-hoja: al tocar el botón no se abrió la hoja del asistente")
            volcar("sin-asistente")
        }
    }

    /// Escribe en el buscador del comprador, borrando lo anterior.
    func buscarEnComprador(_ texto: String) -> Bool {
        guard let campo = campoDeBusqueda(), campo.exists else { return false }
        tocar(campo)
        pausa(1)
        let borrar = app.buttons["Borrar texto"]
        if borrar.exists && borrar.tocable {
            borrar.tap()
            pausa(0.5)
        }
        escribir(campo, texto + "\n")
        pausa(3)
        return true
    }

    /// Abre el detalle de un boleto (la tarjeta del evento en «Boletos») y comprueba que es el detalle con su QR.
    func abrirBoleto(_ titulos: [String]) -> Bool {
        pausa(1)
        for titulo in titulos {
            let tarjeta = app.buttons.matching(NSPredicate(format: "label CONTAINS[c] %@", titulo)).firstMatch
            guard tarjeta.waitForExistence(timeout: 6) else { continue }
            _ = desplazarHasta(tarjeta, maximo: 4)
            guard tocar(tarjeta) else { continue }
            let qr = porEtiqueta("El código se genera en este")
            let transferir = botonPorEtiqueta("Transferir")
            let reventa = botonPorEtiqueta("Poner en reventa")
            if buscar([qr, transferir, reventa], timeout: 12) != nil {
                pausa(2)
                return true
            }
            volcar("boleto-no-abrio")
            volver()
        }
        return false
    }

    // MARK: - Comprador: lista de espera y abonos

    /// Aviso por enlace «Se liberó un lugar para ti» (`boletera://espera/<token>`): la prueba pide el enlace al vigía de
    /// `capturas-ios.sh`, la app abre la hoja con la cuenta atrás y «Comprar ahora» (que NUNCA se toca) y se cierra con «Cerrar».
    func avisoDeListaDeEspera() {
        guard pedirEnlace("boletera://espera/ci-espera-prueba-0001") else {
            omitir("espera-aviso: nadie abrió el enlace de la lista de espera (el vigía de enlaces solo existe en ios/scripts/capturas-ios.sh)")
            return
        }
        // El sistema puede preguntar «¿Abrir en BlackTicket?»: se acepta con «Abrir» (despejarAlertas).
        let aviso = porEtiqueta("Se liberó un lugar para ti")
        var visto = false
        let limite = Date().addingTimeInterval(30)
        while Date() < limite {
            despejarAlertas()
            if aviso.exists {
                visto = true
                break
            }
            Thread.sleep(forTimeInterval: 0.6)
        }
        guard visto else {
            omitir("espera-aviso: tras abrir el enlace no apareció «Se liberó un lugar para ti» (¿la liga venció o la app no la reconoció?)")
            volcar("sin-aviso-espera")
            cerrarHojasAbiertas()
            return
        }
        // La hoja pide la liga al API: solo se guarda cuando ya trae su cuenta atrás o «Comprar ahora».
        let listo = buscar([porEtiqueta("Tiempo para comprar"), botonPorEtiqueta("Comprar ahora", exacto: false)], timeout: 20)
        if listo != nil {
            pausa(1)
            capturar("espera-aviso")
            capturarAlFinal("espera-aviso-abajo", maximo: 4, avisar: false)
        } else {
            omitir("espera-aviso: la hoja abrió pero no mostró la liga (ni «Tiempo para comprar» ni «Comprar ahora»); no se guardó")
            volcar("espera-sin-liga")
        }
        // Se cierra con «Cerrar» de arriba (nunca con «Comprar ahora»).
        cerrarHoja()
        pausa(1)
        if aviso.exists {
            omitir("espera-aviso: la hoja no se cerró con «Cerrar»")
            volcar("espera-no-cierra")
            cerrarHoja()
        }
    }

    /// El mismo aviso con la liga ya vencida (`ci-espera-vencida-0002` del seed de CI): «Tu tiempo terminó» (maqueta 89). El vigía solo
    /// abre el enlace (no hay nada que renovar); la hoja se cierra con «Cerrar» y «Ver cartelera» NO se toca.
    func avisoVencidoDeListaDeEspera() {
        guard pedirEnlace("boletera://espera/ci-espera-vencida-0002") else {
            omitir("espera-vencida: nadie abrió el enlace de la lista de espera vencida (el vigía de enlaces solo existe en ios/scripts/capturas-ios.sh)")
            return
        }
        // El sistema puede preguntar «¿Abrir en BlackTicket?»: se acepta con «Abrir» (despejarAlertas).
        let titulos: [XCUIElement] = [porEtiqueta("Tu tiempo terminó"), porEtiqueta("Se acabó el tiempo")]
        var visto = false
        let limite = Date().addingTimeInterval(30)
        while Date() < limite {
            despejarAlertas()
            if titulos.contains(where: { (e: XCUIElement) -> Bool in e.exists }) {
                visto = true
                break
            }
            Thread.sleep(forTimeInterval: 0.6)
        }
        guard visto else {
            omitir("espera-vencida: tras abrir el enlace no apareció «Tu tiempo terminó» (¿la semilla de CI no trae la liga vencida?)")
            volcar("sin-aviso-vencido")
            cerrarHojasAbiertas()
            return
        }
        pausa(1)
        capturar("espera-vencida")
        cerrarHoja()
        pausa(1)
    }

    /// Evento agotado («Clásico de prueba»): su ficha con «Agotado» y «Avisarme si se libera», y la hoja que pide el correo.
    /// «Avisarme» (el botón que APUNTA a la persona en la lista) NO se toca: `tocar` lo niega y aquí no se busca.
    func eventoAgotadoYListaDeEspera() {
        var abierto = false
        if !horizontal, irAPestana("Inicio") {
            subirAlInicio(2)
            abierto = tocarTextoConDesplazamiento("Clásico de prueba", intentos: 6)
        }
        // En horizontal Inicio es un carrusel corto: se busca por una palabra que trae su título.
        if !abierto, irAPestana("Buscar"), buscarEnComprador("prueba") {
            abierto = tocarTextoConDesplazamiento("Clásico de prueba", intentos: 6)
        }
        guard abierto else {
            omitir("evento-agotado: no se encontró «Clásico de prueba» ni en Inicio ni buscando «prueba»")
            volcar("sin-clasico")
            volverAInicioDeComprador()
            return
        }
        let avisarme = botonPorEtiqueta("Avisarme si se libera", exacto: false)
        guard buscar([avisarme, porEtiqueta("Únete a la lista de espera")], timeout: 14) != nil else {
            if porEtiqueta("Aún no hay boletos a la venta").exists {
                // R7 (run 50491299821): la ficha dice «Aún no hay boletos a la venta» (EventoZonasView.swift:171-178) porque el API devolvió
                // `offers` vacío: `discovery.service.ts:272` solo manda las ofertas `isAvailable: true` y el seed de CI apaga esa bandera
                // en el evento agotado (`seed-ci.ts:134` `isAvailable: !o.agotado`); en producción la oferta sigue encendida con 0 disponibles.
                omitir("evento-agotado: la ficha de «Clásico de prueba» dice «Aún no hay boletos a la venta» (el API no manda la zona agotada: seed-ci.ts:134 apaga isAvailable; no es del capturador)")
            } else {
                omitir("evento-agotado: la ficha de «Clásico de prueba» no trae la invitación a la lista de espera")
            }
            volcar("sin-invitacion-espera")
            volver()
            volverAInicioDeComprador()
            return
        }
        pausa(1.5)
        _ = desplazarHasta(porEtiqueta("Únete a la lista de espera"), maximo: 6)
        capturar("evento-agotado")
        _ = desplazarHasta(avisarme, maximo: 4)
        if avisarme.exists, tocar(avisarme) {
            if buscar([porEtiqueta("Tu correo")], timeout: 8) != nil {
                pausa(1)
                capturar("evento-espera-hoja")
            } else {
                omitir("evento-espera-hoja: al tocar «Avisarme si se libera» no se abrió la hoja del correo")
                volcar("sin-hoja-espera")
            }
            // Se cierra con «Cerrar»; el botón «Avisarme» de la hoja no se toca.
            cerrarHoja()
            pausa(1)
        } else {
            omitir("evento-espera-hoja: no se pudo tocar «Avisarme si se libera»")
        }
        volver()
        volverAInicioDeComprador()
    }

    /// Deja al comprador en Inicio con el buscador limpio (después de abrir fichas desde Inicio o Buscar).
    func volverAInicioDeComprador() {
        cerrarTeclado()
        salirDeLaBusqueda()
        _ = irAPestana("Inicio")
        subirAlInicio(2)
    }

    /// «Abonos de temporada» (Perfil → Compras): la venta, el método SPEI elegido y «Mis abonos». «Pagar $…» NO se toca
    /// (crearía una compra real): por eso la pantalla «Pago de tu abono» (CLABE, concepto y referencia), que solo existe
    /// después de pagar, queda omitida con su motivo.
    func flujoDeAbonos() {
        guard irAPestana("Perfil") else {
            omitir("abonos-a-la-venta: no se encontró la pestaña Perfil")
            return
        }
        pausa(1)
        subirAlInicio(2)
        guard tocarTextoConDesplazamiento("Abonos de temporada", intentos: 8) else {
            omitir("abonos-a-la-venta: no se encontró la fila «Abonos de temporada» en el Perfil")
            volcar("sin-fila-abonos")
            return
        }
        guard buscar([botonPorEtiqueta("A la venta"), botonPorEtiqueta("Mis abonos")], timeout: 15) != nil else {
            omitir("abonos-a-la-venta: al tocar la fila no se abrió la pantalla (no apareció «A la venta»)")
            volcar("sin-abonos")
            volver()
            return
        }
        guard buscar([porEtiqueta("por abono")], timeout: 14) != nil else {
            omitir("abonos-a-la-venta: la pantalla abrió pero sin abonos a la venta (¿falta el abono del seed de CI?); no se guardó")
            volcar("abonos-sin-abonos")
            volver()
            return
        }
        pausa(1.5)
        capturar("abonos-a-la-venta")

        // Forma de pago: «Transferencia SPEI» solo se ELIGE (estado de la pantalla); «Pagar $…» no se toca nunca.
        let comoPagas = porEtiqueta("¿Cómo pagas?")
        if desplazarHasta(comoPagas, maximo: 6), tocarTexto("Transferencia SPEI", espera: 5) {
            pausa(1)
            capturarSiCambio("abonos-spei-elegido", motivo: "elegir «Transferencia SPEI» no cambió la pantalla (ya estaba elegida)")
            capturarAlFinal("abonos-pagar-abajo", maximo: 6, avisar: false)
        } else {
            omitir("abonos-spei-elegido: no se encontró «¿Cómo pagas?» con «Transferencia SPEI» (¿la organización no ofrece SPEI?)")
            volcar("sin-spei-abonos")
        }

        // «Mis abonos»: la compra del seed de CI.
        subirAlInicio(5)
        let misAbonos = botonPorEtiqueta("Mis abonos")
        if misAbonos.waitForExistence(timeout: 4), tocar(misAbonos) {
            let hay = buscar([porEtiqueta("Total pagado"), porEtiqueta("Comprado el"), porEtiqueta("Todavía no tienes abonos")], timeout: 12)
            if hay != nil {
                pausa(1)
                capturar("abonos-mis-abonos")
            } else {
                omitir("abonos-mis-abonos: al tocar «Mis abonos» no apareció ni la lista ni el aviso de vacío")
                volcar("sin-mis-abonos")
            }
        } else {
            omitir("abonos-mis-abonos: no se encontró el botón «Mis abonos»")
        }
        omitir("abonos-pago-spei: «Pago de tu abono» (CLABE, concepto y referencia) solo aparece después de «Pagar», que crea una compra; por regla no se paga, así que no se captura")
        volver()
    }

    /// «Membresía» (Perfil → Mi cuenta): los planes, lo que traen y el método de pago. «Pagar $…» NO se toca (crearía una compra).
    func flujoDeMembresia() {
        guard irAPestana("Perfil") else {
            omitir("membresia: no se encontró la pestaña Perfil")
            return
        }
        pausa(1)
        subirAlInicio(2)
        guard tocarTextoConDesplazamiento("Membresía", intentos: 8), buscar([porEtiqueta("Planes")], timeout: 15) != nil else {
            omitir("membresia: no se abrió la pantalla o no hay planes a la venta (¿falta la semilla de CI?)")
            volcar("sin-membresia")
            volver()
            return
        }
        pausa(1)
        capturar("membresia")
        let continuar = app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "Continuar")).firstMatch
        if continuar.waitForExistence(timeout: 4), tocar(continuar) {
            pausa(1)
            capturar("membresia-metodo")
            volver()
        }
        volver()
    }

    // MARK: - Admin: ficha del evento

    /// Toca el chip de una sección de la ficha y captura solo si quedó marcado y su sección está a la vista.
    func seccionDeFicha(_ id: String, chip: String, titulos: [String], captura: String) {
        var boton = porId("admin-seccion-" + id)
        if !boton.exists { boton = botonPorEtiqueta(chip) }
        guard boton.waitForExistence(timeout: 6) else {
            omitir("\(captura): no se encontró el chip «\(chip)»")
            return
        }
        guard boton.tocable else {
            omitir("\(captura): el chip «\(chip)» existe pero no se puede tocar")
            return
        }
        boton.tap()
        pausa(1.6)
        var visible = false
        for titulo in titulos {
            let texto = app.staticTexts.matching(NSPredicate(format: "label == %@", titulo)).firstMatch
            if texto.exists && texto.tocable { visible = true }
        }
        if boton.isSelected || visible {
            capturar(captura)
        } else {
            omitir("\(captura): tras tocar «\(chip)» ni el chip quedó marcado ni se ve su sección")
            volcar("sin-seccion-\(id)")
        }
    }

    // MARK: - Taquilla: cobro, entrega y hojas protegidas

    func botonDeCobrar() -> XCUIElement {
        let porIdentificador = porId("taquilla.vender.cobrar")
        if porIdentificador.exists { return porIdentificador }
        return app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "Cobrar")).firstMatch
    }

    func hojaDeCobroVisible() -> Bool {
        return porEtiqueta("Total a cobrar").waitForExistence(timeout: 6)
    }

    /// Va a Vender, elige el método y pulsa «Cobrar $…» (solo abre la hoja). Devuelve si la hoja de cobro se ve.
    func abrirHojaDeCobro(metodo: String?) -> Bool {
        guard irAPestana("Vender") else { return false }
        pausa(0.8)
        if let metodo {
            _ = tocarTexto(metodo, exacto: true, espera: 3)
            pausa(0.8)
        }
        var cobrar = botonDeCobrar()
        if !cobrar.exists {
            // La venta se reinició (zona sin elegir): se vuelve a elegir la primera zona con lugares.
            _ = tocarTextoConDesplazamiento("Quedan", intentos: 3)
            pausa(1.2)
            cobrar = botonDeCobrar()
        }
        guard cobrar.waitForExistence(timeout: 5) else { return false }
        _ = desplazarHasta(cobrar, maximo: 6)
        // TQ5-01: cambiar la forma de pago vuelve a cotizar con el servidor (la tarjeta se cotiza con CARD): «Cobrar» queda
        // apagado unos instantes. Se espera a que vuelva en vez de dar la hoja por imposible.
        let limiteDeCotizacion = Date().addingTimeInterval(12)
        while !cobrar.isEnabled && Date() < limiteDeCotizacion { pausa(0.4) }
        guard cobrar.tocable, cobrar.isEnabled else {
            omitir("hoja de cobro (\(metodo ?? "sin método")): el botón «Cobrar» no se puede pulsar (\(cobrar.label))")
            return false
        }
        cobrar.tap()
        let abierta = hojaDeCobroVisible()
        // Rediseño 09/10 (taquilla): la forma de pago `[Efectivo | Tarjeta | Mixto]` ya no está en la barra de Vender, se elige ARRIBA en
        // la hoja de cobro. Con la venta de antes el método ya venía elegido y tocarlo otra vez no cambia nada.
        // Efectivo también se elige: al cancelar una hoja en Mixto la app conserva esa forma de pago en la misma venta, y las ventas en
        // efectivo se saltaban (corrida 52055678526). Si ya está elegida no se toca.
        if abierta, let metodo {
            let opcion = porId("taquilla.vender.metodo." + metodo.lowercased())
            _ = desplazarHasta(opcion, maximo: 4)
            if opcion.exists && opcion.isSelected {
                pausa(0.3)
            } else if tocarTexto(metodo, exacto: true, espera: 3) {
                pausa(1)
            } else {
                omitir("hoja de cobro (\(metodo)): no se encontró «\(metodo)» dentro de la hoja para elegir la forma de pago")
            }
        }
        // TQ5-01: con tarjeta o mixto la hoja confirma el total con el servidor antes de enseñar la cifra de la terminal; la
        // captura se toma ya confirmada (si no llega, se anota y se deja el árbol para ver qué dijo la hoja).
        if abierta, metodo == "Tarjeta" || metodo == "Mixto" {
            // La hoja ya no escribe «Total confirmado por el servidor»: está lista cuando «Confirmar total» se enciende.
            let confirmarTotal = porId("taquilla.cobro.confirmar")
            let limiteDelTotal = Date().addingTimeInterval(15)
            // En mixto el botón sigue apagado hasta teclear el efectivo: basta con que la hoja ya no esté calculando.
            while !(confirmarTotal.exists && (confirmarTotal.isEnabled || metodo == "Mixto")) && Date() < limiteDelTotal { pausa(0.4) }
            if confirmarTotal.exists && (confirmarTotal.isEnabled || metodo == "Mixto") {
                pausa(0.6)
            } else {
                omitir("hoja de cobro (\(metodo ?? "")): «Confirmar total» no se encendió en 15 s (TQ5-01)")
                volcar("sin-total-confirmado")
            }
        }
        return abierta
    }

    /// Cierra la hoja de cobro sin cobrar: «Volver a la venta». Si la app pregunta si se sale con el cobro sin
    /// confirmar, se sale (nada se cobró: el botón de confirmar no se toca nunca fuera de la venta única).
    func cancelarHojaDeCobro() {
        let volverALaVenta = botonPorEtiqueta("Volver a la venta")
        // Con letra grande la hoja se desplaza para elegir la forma de pago y «Volver» queda arriba, fuera de la pantalla. Sin subir, la
        // hoja seguía abierta y el toque siguiente (la pestaña Vender) caía en «Confirmar total» (corrida 52221596716).
        if volverALaVenta.waitForExistence(timeout: 3) && !volverALaVenta.tocable { subirAlInicio(4) }
        if volverALaVenta.exists && volverALaVenta.tocable {
            volverALaVenta.tap()
        } else {
            cerrarHoja()
        }
        pausa(1)
        let salir = botonPorEtiqueta("Salir de todos modos")
        if salir.exists && salir.tocable {
            salir.tap()
            pausa(1)
        }
    }

    /// LA ÚNICA ESCRITURA DE NEGOCIO de las capturas: una venta completa en efectivo (importe exacto) en la base
    /// desechable del runner, para ver la pantalla de éxito. Solo con `BT_VENTA_UNICA=1` y una vez por ejecución.
    func ventaCompletaEnEfectivo() {
        guard ventaUnica else {
            omitir("cobro-exito: esta variante no hace la venta única (BT_VENTA_UNICA distinto de 1)")
            return
        }
        guard ventasHechas == 0 else { return }
        guard abrirHojaDeCobro(metodo: "Efectivo") else {
            omitir("cobro-exito: no se pudo abrir la hoja de cobro en efectivo")
            volcar("sin-hoja-venta-unica")
            return
        }
        // «Exacto» solo existe en la hoja de EFECTIVO: si no se puede pulsar, no es esa hoja y no se vende nada.
        // Con letra máxima el botón no existe en el árbol hasta desplazar.
        _ = desplazarHasta(porId("taquilla.cobro.efectivo.exacto"), maximo: 5)
        guard tocarTexto("Exacto", exacto: true, espera: 4) else {
            omitir("cobro-exito: la hoja de cobro no trae «Exacto» (no es la de efectivo); no se vende")
            volcar("sin-exacto-venta-unica")
            cancelarHojaDeCobro()
            return
        }
        pausa(0.6)
        let confirmar = porId("taquilla.cobro.confirmar")
        guard confirmar.waitForExistence(timeout: 6), confirmar.label.hasPrefix("Confirmar cobro") else {
            omitir("cobro-exito: el botón de confirmar no es el de efectivo (etiqueta «\(confirmar.label)»); no se vende")
            volcar("confirmar-no-es-efectivo")
            cancelarHojaDeCobro()
            return
        }
        guard confirmar.tocable else {
            omitir("cobro-exito: el botón «\(confirmar.label)» existe pero no se puede tocar")
            cancelarHojaDeCobro()
            return
        }
        ventasHechas += 1
        confirmar.tap()
        let nuevaVenta = botonPorEtiqueta("Nueva venta")
        if nuevaVenta.waitForExistence(timeout: 40) {
            pausa(1)
            capturar("cobro-exito")
            // Ola 2: la primera venta también deja ver «Dar el boleto» y «Anular venta» (solo se abren y se cierran).
            hojasDelExito()
            _ = tocar(nuevaVenta)
            pausa(1.5)
        } else {
            omitir("cobro-exito: tras confirmar no apareció la pantalla de éxito («Nueva venta»)")
            volcar("sin-exito-cobro")
        }
    }

    /// Resultados de «Entregar»: se quita el filtro por función si hace falta, se captura la lista y la tarjeta
    /// con la identificación revisada, sin entregar.
    func entregarMostrarResultados() {
        let hayResultados = buscar([
            app.staticTexts.matching(NSPredicate(format: "label MATCHES %@", "^[0-9]+ órdenes?$")).firstMatch,
            porEtiqueta("No encontramos órdenes"),
            porEtiqueta("Ninguna orden de esta función")
        ], timeout: 15)
        guard hayResultados != nil else {
            omitir("entregar-resultados: la búsqueda no devolvió ni órdenes ni el aviso de «sin resultados»")
            volcar("sin-resultados-entregar")
            return
        }
        // Empieza filtrada por la función de la venta: «Ver todas» muestra todas las órdenes encontradas.
        let verTodas = botonPorEtiqueta("Ver todas")
        if verTodas.exists && verTodas.tocable {
            verTodas.tap()
            pausa(1.2)
        }
        let casilla = porId("taquilla.entregar.identificacion")
        guard casilla.waitForExistence(timeout: 6) else {
            omitir("entregar-resultados: no hay ninguna orden por entregar")
            volcar("sin-ordenes-entregar")
            return
        }
        subirAlInicio(2)
        capturar("entregar-resultados")
        capturarAlFinal("entregar-resultados-abajo", maximo: 6)
        subirAlInicio(4)
        // Con la casilla marcada se enciende «Entregar N boletos». Se captura y se desmarca: aquí no se entrega nada.
        if casilla.tocable {
            casilla.tap()
            pausa(0.6)
            capturar("entregar-identificacion")
            casilla.tap()
        } else {
            omitir("entregar-identificacion: la casilla no se puede tocar")
        }
    }

    /// Pulsa un botón que ABRE una hoja de confirmación (el botón de la pantalla, no el de la hoja) y espera su título.
    /// Se niega si la hoja ya está abierta: en ese caso el botón con ese nombre sería el que CONFIRMA.
    /// `tituloId`: el identificador del título de esa hoja (los títulos ya no van en mayúsculas y el texto «Cerrar caja» también es el
    /// del botón de la pantalla: por eso la hoja se reconoce por su identificador y no por su texto).
    func abrirHojaProtegida(boton: String, tituloId: String) -> Bool {
        let encabezado = porId(tituloId)
        if encabezado.exists {
            omitir("hoja «\(tituloId)» ya abierta antes de pulsar «\(boton)»: no se toca")
            return false
        }
        let candidato = botonPorEtiqueta(boton)
        guard candidato.waitForExistence(timeout: 6) else { return false }
        _ = desplazarHasta(candidato, maximo: 6)
        guard candidato.tocable else { return false }
        candidato.tap()
        return encabezado.waitForExistence(timeout: 8)
    }

    /// Cancela una hoja con su botón (por nombre) y comprueba que se fue; si no, la arrastra hacia abajo.
    func cancelarHoja(_ nombre: String) {
        let boton = botonPorEtiqueta(nombre)
        if boton.waitForExistence(timeout: 3) && boton.tocable {
            boton.tap()
            pausa(1)
        } else {
            cerrarHoja()
        }
    }

    // MARK: - Puerta

    /// Deja en pantalla la lista «¿Qué función escaneas?». Si la app recordó una función, abre «¿Cambiar de función?»
    /// (se captura) y confirma el cambio para llegar a la lista.
    func prepararListaDeFunciones() -> Bool {
        let lista = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS[cd] %@", "QUÉ FUNCIÓN ESCANEAS")).firstMatch
        let barra = app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "Función:")).firstMatch
        guard buscar([lista, barra], timeout: 40) != nil else { return false }
        if lista.exists { return true }
        guard tocar(barra) else { return false }
        let seguir = porId("puerta.cambiarFuncion.seguir")
        guard seguir.waitForExistence(timeout: 8) else {
            volcar("sin-hoja-cambiar-funcion")
            return false
        }
        pausa(0.8)
        capturar("escanear-cambiar-funcion-hoja")
        let confirmar = porId("puerta.cambiarFuncion.confirmar")
        if confirmar.exists && confirmar.tocable {
            confirmar.tap()
        } else {
            _ = tocarTexto("Sí, cambiar de función", exacto: true, espera: 3)
        }
        return lista.waitForExistence(timeout: 15)
    }

    /// ¿Ya se ve la pantalla de escanear? (campo de ayuda, aviso de cámara, o la franja de función).
    func esperarEscaner(timeout: TimeInterval) -> Bool {
        let candidatos: [XCUIElement] = [
            porId("puerta.escaner.ayuda"),
            porId("puerta.sinCamara"),
            porEtiqueta("Apunta al QR"),
            porEtiqueta("No se pudo abrir la cámara"),
            porEtiqueta("Necesitamos la cámara")
        ]
        return buscar(candidatos, timeout: timeout) != nil
    }

    func descartarCambioDeFuncion() {
        let seguir = porId("puerta.cambiarFuncion.seguir")
        if seguir.waitForExistence(timeout: 1.5) && seguir.tocable {
            seguir.tap()
            pausa(1)
        }
    }

    /// Resultados de la búsqueda de la puerta + hojas de tres boletos distintos (sin pasar, ya entró, con nota).
    func puertaBuscarResultados() {
        // Cada fila lleva el identificador `puerta.buscar.resultado.<código>` (la etiqueta cuelga de un contenedor, no de
        // un botón: buscar «Pruebas. Código» entre los botones nunca encuentra nada).
        let filas = app.descendants(matching: .any).matching(
            NSPredicate(format: "identifier BEGINSWITH %@", "puerta.buscar.resultado."))
        guard filas.firstMatch.waitForExistence(timeout: 12) else {
            omitir("buscar-resultados: la búsqueda «pruebas» no devolvió boletos")
            volcar("sin-resultados-puerta")
            return
        }
        capturar("buscar-resultados")
        let casos: [(texto: String, captura: String)] = [
            ("Mauricio", "buscar-detalle-ya-entro-hoja"),
            ("Sofía", "buscar-detalle-nota-hoja"),
            ("Valentina", "buscar-detalle-hoja")
        ]
        for caso in casos {
            let fila = app.buttons.matching(NSPredicate(format: "label CONTAINS[cd] %@", caso.texto)).firstMatch
            // La lista es perezosa: con el teléfono acostado la fila aún no existe hasta desplazarse. Se baja (y, si hace
            // falta, se sube) hasta que exista y se pueda tocar, también con el gesto del centro.
            // Primero con pasos cortos DENTRO de la lista (con el teléfono acostado mide ~130 pt y cada fila ~118: un gesto
            // normal se pasa de largo y la fila nunca queda a la vista); si no hay lista identificable, el camino de siempre.
            var enLista = acomodarFilaEnLista(fila)
            if !enLista {
                // La lista perezosa descarga las filas que quedan lejos: en vez de perseguirlas a gestos, se afina la búsqueda
                // con el nombre (la búsqueda de la puerta es en vivo) y la fila queda arriba, a la vista.
                refinarBusquedaDePuerta(caso.texto)
                enLista = acomodarFilaEnLista(fila)
            }
            if !enLista { traerFilaDeResultados(fila) }
            guard fila.exists else {
                omitir("\(caso.captura): no apareció el boleto de «\(caso.texto)»")
                volcar("sin-fila-\(caso.captura)")
                continue
            }
            if enLista {
                guard tocarFilaDeLista(fila) else {
                    omitir("\(caso.captura): el boleto de «\(caso.texto)» no quedó a la vista dentro de la lista")
                    volcar("fila-fuera-de-lista-\(caso.captura)")
                    continue
                }
            } else {
                _ = desplazarHasta(fila, maximo: 3)
                guard tocar(fila) else { continue }
            }
            // Solo se abre la hoja del boleto; el botón de pasar NO se toca: se cancela con «Cancelar».
            if porId("puerta.admision.hoja").waitForExistence(timeout: 8) {
                pausa(1)
                capturar(caso.captura)
                // PU4-01: la casilla «Vi su identificación» vive en el pie fijo. Se MARCA (nunca se toca «Dejar pasar») para
                // ver el botón activo y sin el aviso de qué falta; después se cancela la hoja.
                if caso.captura == "buscar-detalle-hoja" {
                    // El contenedor de la hoja pone su identificador (`puerta.admision.hoja`) a la casilla: se busca por su etiqueta.
                    let casilla = app.buttons.matching(NSPredicate(format: "label == %@", "Vi su identificación")).firstMatch
                    if casilla.waitForExistence(timeout: 3) && casilla.tocable {
                        casilla.tap()
                        pausa(0.8)
                        capturar("buscar-detalle-identificacion-marcada")
                    } else {
                        omitir("buscar-detalle-identificacion-marcada: la casilla «Vi su identificación» no está a la vista")
                        volcar("sin-casilla-identificacion")
                    }
                }
                let cancelar = porId("puerta.admision.cancelar")
                if cancelar.exists && cancelar.tocable {
                    cancelar.tap()
                } else {
                    cerrarHoja()
                }
                pausa(1)
                if porId("puerta.admision.hoja").exists { cerrarHoja() }
            } else {
                omitir("\(caso.captura): al tocar el boleto no se abrió su hoja")
                volcar("sin-hoja-admision")
            }
        }
    }

    /// Cambia la búsqueda de la puerta por `nombre` (borra lo escrito y escribe el nombre; la búsqueda consulta en vivo).
    func refinarBusquedaDePuerta(_ nombre: String) {
        guard let campo = campoDeBusqueda(), campo.exists else { return }
        let borrar = botonPorEtiqueta("Borrar búsqueda")
        if borrar.exists && borrar.tocable {
            borrar.tap()
            pausa(0.8)
        }
        tocar(campo)
        pausa(0.8)
        escribir(campo, nombre)
        pausa(0.8)
        cerrarTeclado()
        pausa(3)
    }

    /// Desliza la lista de resultados `puntos` puntos (un paso corto, sin inercia que se pase de largo).
    func deslizarLista(_ lista: XCUIElement, puntos: CGFloat, haciaElFinal: Bool) {
        let zona = lista.frame
        let base = app.coordinate(withNormalizedOffset: .zero)
        let mitad = puntos / 2
        let inicio = zona.midY + (haciaElFinal ? mitad : -mitad)
        let fin = zona.midY + (haciaElFinal ? -mitad : mitad)
        base.withOffset(CGVector(dx: zona.midX, dy: inicio))
            .press(forDuration: 0.05, thenDragTo: base.withOffset(CGVector(dx: zona.midX, dy: fin)))
    }

    /// Deja `fila` con al menos el 80 % de su alto dentro de la lista de resultados, a pasos de 40 pt. Si la fila no existe
    /// (la lista es perezosa y descarga las de arriba al bajar), primero busca hacia el final y luego hacia el principio.
    /// Devuelve false si no hay lista identificable o la fila nunca llegó.
    func acomodarFilaEnLista(_ fila: XCUIElement) -> Bool {
        guard let lista = listaDeResultados() else { return false }
        for paso in 0..<44 {
            guard lista.exists else { return false }
            let zona = lista.frame
            if fila.exists, fila.frame.height > 0 {
                let marco = fila.frame
                let visible = marco.intersection(zona)
                if !visible.isNull, visible.height >= marco.height * 0.8 { return true }
                deslizarLista(lista, puntos: 40, haciaElFinal: marco.midY >= zona.midY)
            } else {
                deslizarLista(lista, puntos: 40, haciaElFinal: paso < 16)
            }
            pausa(0.5)
        }
        return false
    }

    /// Toca una fila de la lista de resultados: con `tocar` si se puede; si asoma por un borde de la lista (más del 60 % a la
    /// vista), por coordenada en la parte visible. Solo abre la hoja del boleto: la hoja se cancela después.
    func tocarFilaDeLista(_ fila: XCUIElement) -> Bool {
        // Siempre por coordenada en la parte visible: `tocar` desplaza la pantalla para «traer a la vista» y movía la lista.
        guard let lista = listaDeResultados() else { return false }
        let marco = fila.frame
        let visible = marco.intersection(lista.frame)
        guard !visible.isNull, visible.height >= marco.height * 0.6 else { return false }
        fila.coordinate(withNormalizedOffset: .zero)
            .withOffset(CGVector(dx: visible.midX - marco.minX, dy: visible.midY - marco.minY)).tap()
        pausa(0.9)
        return true
    }

    /// La lista de resultados: la hoja de desplazamiento MÁS CHICA que contiene filas de boletos (la página entera también
    /// es una y no sirve: sus filas se meten bajo el encabezado fijo).
    func listaDeResultados() -> XCUIElement? {
        let candidatas = app.scrollViews.containing(
            NSPredicate(format: "label CONTAINS[cd] %@", "Pruebas, CI-")).allElementsBoundByIndex
        return candidatas
            .filter { $0.exists && !$0.frame.isEmpty }
            .min { $0.frame.width * $0.frame.height < $1.frame.width * $1.frame.height }
    }

    /// Desplaza la lista de resultados de la puerta hasta que `fila` exista y se pueda tocar: primero hacia abajo con el
    /// gesto del borde y con el del centro, y si no aparece, de regreso hacia arriba.
    func traerFilaDeResultados(_ fila: XCUIElement) {
        // Primero con la propia lista: el encabezado (campo de búsqueda, Entrada/Salida) queda fijo y las filas se deslizan
        // POR DEBAJO; una fila medio escondida tras él «existe» y parece tocable, pero el toque cae en el encabezado
        // (iPhone vertical: «Mauricio» y «Sofía» no abrían su hoja). Se desliza la lista hasta que la fila quede entera
        // dentro de ella. Con el teléfono acostado la lista mide apenas ~130 pt y las filas de abajo ni existen (perezosa).
        if let lista = listaDeResultados() {
            for _ in 0..<14 {
                if fila.exists, fila.frame.height > 0 {
                    let marco = fila.frame
                    let zona = lista.frame.insetBy(dx: -1, dy: -1)
                    if zona.contains(marco) { return }
                    if marco.midY < lista.frame.midY { lista.swipeDown() } else { lista.swipeUp() }
                } else {
                    lista.swipeUp()
                }
                pausa(0.7)
            }
        }
        for intento in 0..<8 {
            if fila.exists && fila.tocable { return }
            if intento % 2 == 0 {
                deslizarArriba(0.4)
            } else {
                app.swipeUp()
            }
            pausa(0.7)
        }
        for intento in 0..<8 {
            if fila.exists && fila.tocable { return }
            if intento % 2 == 0 {
                deslizarAbajo(0.4)
            } else {
                app.swipeDown()
            }
            pausa(0.7)
        }
    }

    /// Con el campo demo a la vista: escribe el código, lo manda y captura el veredicto, que luego se cierra.
    func veredictoDeDemostracion(_ codigo: String, captura: String) {
        // PU4-12: el campo demo (`#if DEBUG`) ARRANCA OCULTO (el argumento -BT_DEMO_PUERTA_CAMPO solo lo deja disponible); sale con
        // una pulsación larga y, al terminar con los veredictos, se esconde (`ocultarCampoDemo`) para que Escanear se capture limpio.
        let visible = campoDemo() ?? mostrarCampoDemo()
        guard let campo = visible else {
            omitir("\(captura): no apareció el campo de demostración (¿la app no es DEBUG?)")
            volcar("sin-campo-demo")
            return
        }
        // Si el campo existe pero no se puede tocar, tocarlo por coordenadas pulsaría lo que haya encima: se anota.
        guard campo.tocable else {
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
        var veredicto = porId("puerta.veredicto")
        for intento in 0..<2 {
            if !pulsarProbarDemo() {
                omitir("\(captura): no se encontró el botón «Probar»")
                return
            }
            if veredicto.waitForExistence(timeout: intento == 0 ? 5 : 8) { break }
            veredicto = porId("puerta.veredicto")
        }
        guard veredicto.exists else {
            omitir("\(captura): no apareció la tarjeta de veredicto (puerta.veredicto)")
            volcar("sin-veredicto-\(captura)")
            return
        }
        // Rediseño 12: el pase limpio (`demo:pase`) se cierra solo a los 1.5 s, sin botón «Siguiente»; los demás veredictos esperan el toque.
        pausa(codigo == "demo:pase" ? 0.2 : 1)
        capturar(captura)
        // El veredicto es un botón a pantalla ancha: tocarlo lo cierra. Se comprueba que se fue.
        for _ in 0..<3 {
            if !porId("puerta.veredicto").exists { break }
            app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
            pausa(1.2)
        }
        if porId("puerta.veredicto").exists {
            omitir("\(captura): la tarjeta de veredicto no se pudo cerrar")
            volcar("veredicto-no-cierra")
        }
    }

    /// Pulsación larga (1 s) sobre la píldora «Apunta al QR…» o, sin cámara (el simulador), sobre la tarjeta «No se pudo abrir
    /// la cámara»: así sale el campo de demostración (PU4-12). Devuelve el campo o nil si la app no es DEBUG.
    func mostrarCampoDemo() -> XCUIElement? {
        for identificador in ["puerta.escaner.ayuda", "puerta.sinCamara"] {
            let sitio = porId(identificador)
            guard sitio.exists else { continue }
            sitio.press(forDuration: 1.2)
            pausa(1)
            if let campo = campoDemo() { return campo }
        }
        return nil
    }

    /// «Probar el código de demostración»: por su identificador y, si no, por su texto.
    func pulsarProbarDemo() -> Bool {
        let boton = porId("puerta.demo.probar")
        if boton.exists && boton.tocable {
            boton.tap()
            pausa(0.9)
            return true
        }
        return tocarTexto("Probar", exacto: false)
    }

    /// Esconde el campo de demostración (la «X» de su fila) antes de capturar una pantalla que no sea suya.
    func ocultarCampoDemo() {
        cerrarTeclado()
        let ocultar = porId("puerta.demo.ocultar")
        if ocultar.exists && ocultar.tocable {
            ocultar.tap()
            pausa(0.8)
        }
    }

    func campoDemo() -> XCUIElement? {
        let candidatos = [
            app.textFields.matching(NSPredicate(format: "placeholderValue CONTAINS[c] %@", "demo:pase")).firstMatch,
            app.textFields.matching(NSPredicate(format: "label CONTAINS[c] %@", "demo:pase")).firstMatch
        ]
        return candidatos.first { $0.exists }
    }

    // MARK: - Arranque y entrada

    /// `conservarSesion`: NO borra la sesión guardada (sin `-BT_REINICIAR_SESION`): así la app vuelve a abrir en el perfil con el que se
    /// entró. `red`: modo del gancho de pruebas `-BT_SIMULAR_RED` (`sin-senal`, `error`, `lento`, `vencida`): la app falla A PROPÓSITO
    /// cada petición salvo `auth/*`, `tenant/*` y `health`, para fotografiar sus estados de carga, error, sin señal y sesión vencida.
    func lanzar(_ nombrePerfil: String, conservarSesion: Bool = false, red: String? = nil) {
        // La cuenta es `scanner`, pero el perfil de la app (y el nombre de las capturas) es «puerta».
        perfil = nombrePerfil == "scanner" ? "puerta" : nombrePerfil
        XCUIDevice.shared.orientation = horizontal ? .landscapeLeft : .portrait
        app = XCUIApplication()
        var argumentos: [String] = conservarSesion ? [] : ["-BT_REINICIAR_SESION", "1"]
        argumentos += ["-AppleLanguages", "(es-MX)", "-AppleLocale", "es_MX"]
        // El simulador no incluye el contenido de un campo seguro en las capturas: solo en esta compilación la app dibuja los
        // puntos de la contraseña encima (`AuthRonda8.puntosPropiosActivos`). En un teléfono de verdad no existe esa capa.
        argumentos += ["-BT_PUNTOS_PROPIOS", "1"]
        if letraMaxima {
            argumentos += ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"]
        } else if letraGrande {
            argumentos += ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityL"]
        }
        if let red {
            argumentos += ["-BT_SIMULAR_RED", red]
        }
        // Fase 1 (sistema v2): `claro` u `oscuro` fuerza la apariencia de la app (Marfil o Noche); vacío = la que trae por omisión.
        if let apariencia = CapturasUITests.entorno["BT_APARIENCIA_APP"], ["claro", "oscuro", "auto"].contains(apariencia) {
            argumentos += ["-apariencia", apariencia]
        }
        if perfil == "admin" {
            // Crear evento con IA (M-EVENTOS): «Armar borrador» contesta con un borrador de prueba, sin llamar a la IA real
            // (`AdminEvDemoParaCapturas`, solo DEBUG). Con él se crea un BORRADOR en la base desechable del runner.
            argumentos += ["-BT_DEMO_IA", "1"]
        }
        if perfil == "puerta" {
            // El campo de demostración de Puerta (`#if DEBUG`) arranca visible.
            argumentos += ["-BT_DEMO_PUERTA_CAMPO", "1"]
            // El veredicto de un pase limpio se cierra solo a los 1.5 s: en la versión de pruebas se queda hasta el toque.
            argumentos += ["-BT_VEREDICTO_FIJO", "1"]
            // Si el API no trae al menos dos puertas, la versión de pruebas pone tres de demostración (Puerta v2: elegir mi puerta).
            argumentos += ["-BT_DEMO_PUERTAS", "1"]
        }
        // «¿Qué te gusta ver?» sale una vez por cuenta y tapa Inicio: solo la ve el recorrido que la captura.
        if !conPrimeraVez { argumentos += ["-BT_SIN_PRIMERA_VEZ", "1"] }
        // El simulador dibuja el 3D por software: con los 6 s de la app nunca se alcanzaba a fotografiar.
        argumentos += ["-BT_SEGUNDOS_3D", "60"]
        argumentos += argumentosExtra
        app.launchArguments = argumentos
        app.launchEnvironment["TZ"] = "America/Mexico_City"
        app.launch()
        XCTAssertTrue(app.wait(for: .runningForeground, timeout: 40), "La app no llegó a primer plano")
        XCUIDevice.shared.orientation = horizontal ? .landscapeLeft : .portrait
        pausa(1.5)
        despejarAlertas()
        // R7: en iPad se comprueba al arrancar cada prueba que la app ocupa toda la pantalla (si el simulador quedó con la app en una
        // ventana flotante de iPadOS 26, todo lo que sigue saldría sobre el fondo de pantalla): queda dicho en el resumen.
        if esIpad, ventanaFlotante() {
            omitir("\(nombrePerfil): la app arrancó en una VENTANA FLOTANTE de iPadOS (no ocupa toda la pantalla); las capturas de esta prueba se omiten mientras siga así")
            if !avisoVentanaFlotante {
                avisoVentanaFlotante = true
                volcar("ventana-flotante")
            }
        }
    }

    /// Escribe la cuenta de prueba y la contraseña (Return en la contraseña manda el formulario) y espera a que se vaya
    /// la pantalla Entrar. La contraseña llega por `BT_CLAVE`; nunca vive en este archivo.
    /// `esperarSalida` en false (R7, sesión vencida): se vuelve en cuanto se manda el formulario, sin esperar a que se vaya la pantalla
    /// Entrar (con el gancho `vencida` la app vuelve a Entrar a los pocos milisegundos y la espera no vería el hueco).
    func entrar(rol: String, esperarSalida: Bool = true) -> Bool {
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
        // Desde el 20-12-2026 «Entrar» abre con el código por correo; las cuentas de prueba entran con contraseña: se pasa a esa
        // opción (quien venció su sesión del equipo ya abre en contraseña y no trae el enlace).
        let alternar = porId("auth-entrar-modo-contrasena")
        if alternar.waitForExistence(timeout: 3) {
            _ = tocar(alternar)
            pausa(0.9)
        }
        // Recién abierta la app, el primer toque a veces no da el foco (iPad acostado): se reintenta antes de escribir.
        for _ in 0..<4 where !tieneFoco(correo) {
            tocar(correo)
            pausa(0.9)
        }
        guard tieneFoco(correo) else {
            volcar("sin-foco-correo")
            XCTFail("El campo del correo no tomó el foco para \(rol)")
            return false
        }
        correo.typeText(Self.correo(rol))
        let campoClave = app.secureTextFields.firstMatch
        if !campoClave.waitForExistence(timeout: 5) {
            // Con la letra máxima (AX XXXL) el primer toque a «Entrar con contraseña» no siempre se registra y la pantalla sigue en
            // «Enviar código» (el árbol de la corrida 50625200147 lo muestra: correo escrito, enlace y «Enviar código» a la vista).
            // Se repite por coordenada, con el teclado abierto, y se vuelve a escribir el correo si el cambio de modo lo vació.
            let alterna = porId("auth-entrar-modo-contrasena")
            if alterna.exists, !alterna.frame.isEmpty {
                alterna.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
                pausa(1.2)
                let escrito = (correo.value as? String) ?? ""
                if correo.exists, !escrito.hasPrefix(rol) {
                    tocar(correo)
                    pausa(0.6)
                    correo.typeText(Self.correo(rol))
                }
            }
        }
        guard campoClave.waitForExistence(timeout: 8) else {
            volcar("sin-campo-contrasena")
            XCTFail("No apareció el campo de contraseña")
            return false
        }
        // Con el teléfono (o el iPad) acostado el teclado del correo tapa la contraseña: se pulsa la tecla «siguiente»,
        // que pasa el foco a la contraseña sin tocar nada de la pantalla (la app la deja a la vista sobre el teclado).
        // Si esa tecla no aparece, se cierra el teclado.
        if horizontal || !campoClave.tocable {
            if !pulsarSiguiente() { cerrarTeclado() }
            pausa(0.8)
        }
        // En un simulador recién creado el primer toque a veces no da foco: se repite (centro y borde izquierdo) hasta 5 veces.
        var conFoco = tieneFoco(campoClave)
        for _ in 0..<5 where !conFoco {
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
        if !esperarSalida { return true }

        // La pantalla Entrar se va cuando el API contesta; si se queda, la entrada falló.
        let limite = Date().addingTimeInterval(60)
        while Date() < limite {
            despejarAlertas()
            if !app.secureTextFields.firstMatch.exists {
                // Quien administra y además vende o escanea escoge primero con qué perfil entra.
                let administracion = app.buttons.matching(NSPredicate(format: "label == %@", modoAlEntrar)).firstMatch
                if ["admin", "gerente"].contains(rol), administracion.waitForExistence(timeout: 15) {
                    pausa(1)
                    capturar("elegir-perfil")
                    tocar(administracion)
                    pausa(1.5)
                }
                return true
            }
            Thread.sleep(forTimeInterval: 0.5)
        }
        capturar("error-al-entrar")
        volcar("error-al-entrar")
        XCTFail("No se pudo entrar como \(rol) (el API no contestó o rechazó la cuenta)")
        return false
    }

    // MARK: - Captura

    /// Guarda `<perfil>-<nombre>-<variante>.png` en BT_SHOT_DIR y lo adjunta al resultado.
    func capturar(_ nombre: String, nota: String? = nil) {
        despejarAlertas()
        // R7 (fiabilidad): si la app ya no está al frente (se cerró, la tapó el sistema o volvió a la pantalla de inicio) la captura
        // sería de OTRA pantalla con el nombre de esta: no se guarda y queda dicho en el resumen.
        if app.state != .runningForeground {
            omitir("\(nombre): la app no estaba en primer plano (estado \(app.state.rawValue)); no se guardó")
            return
        }
        // R7: en iPad la app puede quedar en una ventana flotante de iPadOS 26 (marco redondeado sobre el fondo de pantalla): esa
        // captura no es la pantalla de la app a tamaño real, así que no se guarda con el nombre de la pantalla.
        if esIpad, ventanaFlotante() {
            omitir("\(nombre): la app está en una VENTANA FLOTANTE de iPadOS (no ocupa toda la pantalla); no se guardó")
            if !avisoVentanaFlotante {
                avisoVentanaFlotante = true
                volcar("ventana-flotante")
            }
            return
        }
        esperarSinCarga()
        pausa(1.2)
        let pantalla = XCUIScreen.main.screenshot()
        ultimaPantalla = pantalla.pngRepresentation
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

    /// Captura SOLO si antes aparece un elemento propio de esa pantalla; si no, no guarda nada con ese nombre.
    @discardableResult
    func capturarPantalla(_ nombre: String, esperando candidatos: [XCUIElement], timeout: TimeInterval = 10, nota: String? = nil) -> Bool {
        if buscar(candidatos, timeout: timeout) != nil {
            capturar(nombre, nota: nota)
            return true
        }
        omitir("\(nombre): no apareció la pantalla esperada (no se guardó, para no dejar otra pantalla con este nombre)")
        volcar("sin-\(nombre)")
        return false
    }

    /// Baja hasta el final REAL (gestos hasta que la pantalla ya no cambia) y captura solo si cambió respecto a la
    /// captura anterior: si el contenido ya terminaba ahí, lo dice en vez de guardar dos veces lo mismo.
    @discardableResult
    func capturarAlFinal(_ nombre: String, maximo: Int, nota: String? = nil, avisar: Bool = true) -> Bool {
        let antes = ultimaPantalla
        let pasos = irAlFinal(maximo: maximo)
        // El indicador de desplazamiento sigue a la vista un rato después del último gesto y hacía «distintas» (por unos
        // píxeles) dos pantallas iguales: se espera a que se apague antes de comparar.
        pausa(1.6)
        let actual = XCUIScreen.main.screenshot().pngRepresentation
        if let antes, antes == actual {
            if avisar {
                omitir("\(nombre): el contenido ya terminaba en la captura anterior (no hay nada más abajo)")
            }
            return false
        }
        capturar(nombre, nota: nota ?? "\(pasos) gestos hasta el final")
        return true
    }

    /// Captura SOLO si la pantalla cambió respecto a la captura anterior; si no, lo anota con `motivo` (así no se guardan
    /// dos archivos idénticos con nombres distintos). Devuelve si guardó.
    @discardableResult
    func capturarSiCambio(_ nombre: String, motivo: String, nota: String? = nil) -> Bool {
        // Igual que en `capturarAlFinal`: se espera a que se apague el indicador de desplazamiento antes de comparar.
        pausa(1.6)
        let actual = XCUIScreen.main.screenshot().pngRepresentation
        if let antes = ultimaPantalla, antes == actual {
            omitir("\(nombre): \(motivo)")
            return false
        }
        capturar(nombre, nota: nota)
        return true
    }

    /// Pide al script `capturas-ios.sh` que abra un enlace de la app en el simulador (la prueba no puede abrir URLs sola):
    /// escribe la dirección en `.abrir-url` dentro de BT_SHOT_DIR y espera, hasta 25 s, a que el vigía del script tome el
    /// archivo (lo borra). Devuelve si el vigía lo tomó. Sin script o sin BT_SHOT_DIR devuelve false.
    func pedirEnlace(_ url: String) -> Bool {
        guard let carpeta = carpetaDeSalida() else { return false }
        let archivo = carpeta.appendingPathComponent(".abrir-url")
        do {
            try url.write(to: archivo, atomically: true, encoding: .utf8)
        } catch {
            return false
        }
        let limite = Date().addingTimeInterval(25)
        while Date() < limite {
            if !FileManager.default.fileExists(atPath: archivo.path) { return true }
            Thread.sleep(forTimeInterval: 0.5)
        }
        try? FileManager.default.removeItem(at: archivo)
        return false
    }

    /// Cierra la hoja «Desglose» del total (se abre sin querer cuando un toque cae en el botón del total de la barra de
    /// compra de la ficha) con su botón «Entendido» o arrastrándola hacia abajo. Devuelve true si había una abierta.
    @discardableResult
    func cerrarDesglose() -> Bool {
        let titulo = app.staticTexts.matching(NSPredicate(format: "label == %@", "Desglose")).firstMatch
        guard titulo.exists else { return false }
        let entendido = botonPorEtiqueta("Entendido")
        if entendido.exists && entendido.tocable {
            entendido.tap()
        } else {
            let inicio = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.3))
            let fin = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.97))
            inicio.press(forDuration: 0.05, thenDragTo: fin)
        }
        pausa(1)
        return true
    }

    /// PNG sin canal alfa y con la orientación bien puesta: con el teléfono acostado, `XCUIScreen` entrega los
    /// píxeles de la pantalla vertical con la orientación solo como dato; al dibujarla en un lienzo nuevo queda de pie.
    func pngEnderezado(_ pantalla: XCUIScreenshot) -> Data {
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

    func omitir(_ motivo: String) {
        omitidas.append(motivo)
    }

    /// Árbol de accesibilidad de la pantalla actual: dice qué hay de verdad cuando algo no se encuentra.
    func volcar(_ nombre: String) {
        pasosDeDepuracion += 1
        let archivo = String(format: "debug/%@-%02d-%@-%@.txt", perfil, pasosDeDepuracion, nombre, variante)
        escribirTexto(archivo, app.debugDescription)
    }

    /// Una línea con el valor de cada campo de texto y los avisos de error que se ven (los que empiezan por «El», «La»,
    /// «Escribe», «Elige», «Usa»…): lo que hay que saber cuando un formulario no avanza.
    func resumenDeCampos() -> String {
        var campos: [String] = []
        for (indice, campo) in app.textFields.allElementsBoundByIndex.enumerated() where campo.exists {
            let valor = (campo.value as? String) ?? ""
            let digitos = valor.filter { $0.isNumber }.count
            let nombre = campo.placeholderValue ?? campo.label
            campos.append("campo \(indice) «\(nombre)»: «\(valor)» (\(digitos) dígitos)")
        }
        var avisos: [String] = []
        let textos = app.staticTexts.matching(NSPredicate(
            format: "label MATCHES[c] %@", "(?s)^(el |la |lleva |escribe |elige |usa |falta |revisa |ingresa ).*"
        ))
        for texto in textos.allElementsBoundByIndex.prefix(8) where texto.exists {
            avisos.append("«\(texto.label)»")
        }
        return "Campos: " + (campos.isEmpty ? "ninguno" : campos.joined(separator: "; "))
            + ". Avisos: " + (avisos.isEmpty ? "ninguno" : avisos.joined(separator: ", "))
    }

    func carpetaDeSalida() -> URL? {
        guard let ruta = Self.entorno["BT_SHOT_DIR"], !ruta.isEmpty else { return nil }
        let carpeta = URL(fileURLWithPath: ruta, isDirectory: true)
        try? FileManager.default.createDirectory(at: carpeta, withIntermediateDirectories: true)
        return carpeta
    }

    func escribirTexto(_ ruta: String, _ texto: String) {
        guard let carpeta = carpetaDeSalida() else { return }
        let destino = carpeta.appendingPathComponent(ruta)
        try? FileManager.default.createDirectory(at: destino.deletingLastPathComponent(), withIntermediateDirectories: true)
        try? texto.write(to: destino, atomically: true, encoding: .utf8)
    }

    // MARK: - Elementos por identificador o etiqueta

    func porId(_ identificador: String) -> XCUIElement {
        return app.descendants(matching: .any).matching(identifier: identificador).firstMatch
    }

    func porEtiqueta(_ texto: String, exacto: Bool = false) -> XCUIElement {
        return app.descendants(matching: .any).matching(predicadoDeTexto(texto, exacto: exacto)).firstMatch
    }

    /// La app pega la última palabra de un título a la anterior con un espacio fijo (U+00A0 o U+202F) para que no quede
    /// sola en el renglón de abajo («Noche␣Indie»); la prueba escribe espacios normales. Aquí los dos cuentan como el mismo
    /// espacio y no se distingue entre mayúsculas y minúsculas. Sin esto, «Noche Indie» no encuentra su tarjeta.
    func predicadoDeTexto(_ texto: String, exacto: Bool = false) -> NSPredicate {
        let escapado = texto.components(separatedBy: " ")
            .map { (trozo: String) -> String in NSRegularExpression.escapedPattern(for: trozo) }
            .joined(separator: "[ \u{00A0}\u{202F}]")
        let patron = exacto ? "(?s)" + escapado : "(?s).*" + escapado + ".*"
        return NSPredicate(format: "label MATCHES[c] %@", patron)
    }

    func botonPorEtiqueta(_ texto: String, exacto: Bool = true) -> XCUIElement {
        let predicado: NSPredicate = exacto
            ? NSPredicate(format: "label == %@", texto)
            : NSPredicate(format: "label CONTAINS[c] %@", texto)
        return app.buttons.matching(predicado).firstMatch
    }

    /// Toca por identificador (con scroll hasta que se pueda tocar) y, si la app no lo trae, por etiqueta.
    @discardableResult
    func tocarIdOTexto(_ identificador: String, _ texto: String, exacto: Bool = false) -> Bool {
        var elemento = porId(identificador)
        if !elemento.waitForExistence(timeout: 4) {
            elemento = exacto ? botonPorEtiqueta(texto) : porEtiqueta(texto)
        }
        guard elemento.waitForExistence(timeout: 6) else { return false }
        _ = desplazarHasta(elemento, maximo: 6)
        guard tocar(elemento) else { return false }
        pausa(0.9)
        return true
    }

    /// Algún error de campo a la vista («Error: …» o «Escribe tu …»).
    func esperarErroresDeCampo(segundos: TimeInterval = 6) -> Bool {
        let error = app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH %@", "Error:")).firstMatch
        let falta = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH %@", "Escribe")).firstMatch
        return buscar([error, falta], timeout: segundos) != nil
    }

    func campoConMarcador(_ marcador: String, respaldo: Int) -> XCUIElement {
        let porMarcador = app.textFields.matching(NSPredicate(format: "placeholderValue == %@", marcador)).firstMatch
        if porMarcador.exists { return porMarcador }
        return app.textFields.element(boundBy: respaldo)
    }

    /// Llena un campo: lo trae a la vista, le da foco, escribe y cierra el teclado.
    func llenar(_ campo: XCUIElement, _ texto: String) -> Bool {
        guard campo.waitForExistence(timeout: 6) else { return false }
        _ = desplazarHasta(campo, maximo: 5)
        escribir(campo, texto)
        let escrito = tieneFoco(campo) || app.keyboards.count > 0
        cerrarTeclado()
        pausa(0.5)
        return escrito
    }

    /// Deja el campo con exactamente los dígitos esperados (el formato con espacios no cuenta). Si quedó incompleto, lo toca,
    /// borra lo que tenga y lo escribe otra vez; hasta dos intentos.
    func asegurarDigitos(_ campo: XCUIElement, _ digitos: String) {
        func actuales() -> String {
            // Con letra grande el formulario se reacomoda y el campo (buscado por su marcador) sale un momento del árbol: pedirle
            // el valor entonces registra «Failed to get matching snapshot» y detiene el recorrido del registro (AUTH-R4-01).
            // Sin campo a la vista no hay nada leído: cuenta como vacío y el ciclo de abajo lo trae a la vista.
            guard campo.exists else { return "" }
            let valor = (campo.value as? String) ?? ""
            // Vacío, XCUITest devuelve el marcador («222 123 4567»): no cuenta como escrito.
            if valor == campo.placeholderValue { return "" }
            return valor.filter { $0.isNumber }
        }
        // En iPhone acostado el campo queda en el borde de la pantalla y la app lo desplaza al escribir: si se manda todo
        // junto, el foco se pierde a medio camino («222 1»). Se escribe de uno en uno y, si el foco se cae, se vuelve a
        // tocar (en el extremo derecho: el cursor queda al final), se borra y se escribe otra vez.
        for _ in 0..<4 where actuales() != digitos {
            _ = desplazarHasta(campo, maximo: 5)
            guard campo.exists else {
                pausa(0.6)
                continue
            }
            if !tieneFoco(campo) {
                if campo.tocable {
                    campo.coordinate(withNormalizedOffset: CGVector(dx: 0.98, dy: 0.5)).tap()
                } else {
                    tocar(campo)
                }
                pausa(0.9)
            }
            guard tieneFoco(campo) else { continue }
            let borrar = String(repeating: XCUIKeyboardKey.delete.rawValue, count: 16)
            campo.typeText(borrar)
            for caracter in digitos {
                guard tieneFoco(campo) else { break }
                campo.typeText(String(caracter))
                pausa(0.25)
            }
            pausa(0.4)
        }
        cerrarTeclado()
        pausa(0.5)
    }

    /// Llena varios campos seguidos de un mismo formulario. El primero se trae a la vista y se toca; los demás reciben
    /// el foco con la tecla «siguiente» del campo anterior (con el teclado abierto, el botón anclado y el teclado tapan
    /// los campos de abajo: tocarlos no es fiable y la app los trae a la vista ella sola). Si la tecla no pasó el foco,
    /// se cae al toque de siempre.
    func llenarEncadenado(_ campos: [(campo: XCUIElement, texto: String)], cerrarAlFinal: Bool = true) -> Bool {
        var escritos = 0
        for (i, par) in campos.enumerated() {
            guard par.campo.waitForExistence(timeout: 6) else { return false }
            if i > 0 && tieneFoco(par.campo) {
                par.campo.typeText(par.texto)
            } else {
                _ = desplazarHasta(par.campo, maximo: 5)
                escribir(par.campo, par.texto)
            }
            guard tieneFoco(par.campo) || app.keyboards.count > 0 else { return false }
            escritos += 1
            if i < campos.count - 1 { pulsarSiguiente() }
        }
        // R7: con la letra grande el teclado se queda abierto para fotografiar el paso 1 lleno ANTES de cerrarlo (la tecla «Ir»
        // del último campo manda el formulario al paso 2 y la captura «paso1-lleno» nunca salía).
        if cerrarAlFinal {
            cerrarTeclado()
            pausa(0.5)
        }
        return escritos == campos.count
    }

    // MARK: - Navegación

    /// Toca una pestaña por su título. La barra del comprador es la nativa (`tabBars`); las demás son botones con la
    /// etiqueta del título abajo de la pantalla (si hay varios con ese nombre, el más bajo).
    func irAPestana(_ titulo: String) -> Bool {
        despejarAlertas()
        var encontrada = false
        for intento in 0..<3 {
            guard let boton = pestana(titulo) else {
                // En iPad, con la búsqueda activa la barra de pestañas se esconde: se sale de la búsqueda y se reintenta.
                if intento == 0 { salirDeLaBusqueda() }
                // Dentro de la ficha de un evento (o de un boleto) la barra se esconde a propósito: se vuelve atrás.
                if intento == 1 { volver() }
                continue
            }
            encontrada = true
            // Una hoja abierta (orden, ficha, cobro…) tapa la barra: se cierra antes de tocar.
            if !boton.tocable && intento >= 1 { cerrarHojasAbiertas() }
            tocar(boton)
            pausa(1.2)
            // La pestaña queda «Selected»; si el primer toque se perdió (lista en movimiento, teclado) se repite.
            if let ahora = pestana(titulo), ahora.isSelected { return true }
        }
        return encontrada
    }

    /// «Módulos» del admin, en su cuadrícula (si quedó abierta «Tu cuenta», se regresa).
    func irAMas() -> Bool {
        guard pestana("Módulos") != nil else { return false }
        let atras = botonPorEtiqueta("Atrás")
        if atras.exists, atras.tocable {
            tocarVisible(atras)
            pausa(1)
        }
        return irAPestana("Módulos")
    }

    /// Abre una tarjeta de «Módulos» por su nombre. Solo navega.
    func abrirModuloDeMas(_ nombre: String) -> Bool {
        guard irAMas() else { return false }
        subirAlInicio(2)
        let modulo = app.buttons.matching(NSPredicate(format: "label == %@", nombre)).firstMatch
        // Con letra grande la cuadrícula mide varias pantallas y lo de abajo todavía no existe: se baja hasta encontrarlo.
        if !modulo.waitForExistence(timeout: 4) { deslizarArriba() }
        guard desplazarHasta(modulo, maximo: 12) else { return false }
        tocarVisible(modulo)
        pausa(1.5)
        return true
    }

    /// La última pestaña de la barra: «Perfil» o, en el admin, «Más».
    func pestanaDeCuenta() -> XCUIElement? { pestana("Perfil") ?? pestana("Módulos") }

    func pestana(_ titulo: String) -> XCUIElement? {
        let nativa = app.tabBars.buttons[titulo]
        if nativa.exists { return nativa }
        // Con insignia (p. ej. Boletos con 3) el nombre puede traer texto de más.
        let conInsignia = app.tabBars.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", titulo)).firstMatch
        if conInsignia.exists { return conInsignia }
        return elementoMasBajo(app.buttons.matching(NSPredicate(format: "label == %@", titulo)))
    }

    func salirDeLaBusqueda() {
        for nombre in ["Borrar texto", "Cancelar", "Cancel"] {
            let boton = app.buttons[nombre]
            if boton.exists && boton.tocable {
                boton.tap()
                pausa(0.8)
            }
        }
        cerrarTeclado()
    }

    func elementoMasBajo(_ consulta: XCUIElementQuery) -> XCUIElement? {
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
    func tocarTexto(_ texto: String, exacto: Bool = false, espera: TimeInterval = 6) -> Bool {
        let predicado = predicadoDeTexto(texto, exacto: exacto)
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
    func tocarTextoConDesplazamiento(_ texto: String, intentos: Int = 5) -> Bool {
        for intento in 0...intentos {
            if tocarTexto(texto, espera: intento == 0 ? 4 : 1.5) { return true }
            deslizarArriba()
            pausa(0.7)
        }
        return false
    }

    /// Abre la ficha de un evento por su título (prueba varios nombres del seed) y comprueba que es la ficha.
    func abrirEvento(_ titulos: [String]) -> Bool {
        for titulo in titulos where tocarTextoConDesplazamiento(titulo, intentos: 4) {
            if buscar([app.staticTexts["Zonas"]], timeout: 12) != nil {
                pausa(1.5)
                return true
            }
            volcar("evento-no-abrio")
            volver()
        }
        return false
    }

    /// Vuelve de un detalle: botón de atrás o cerrar y, si no hay, el gesto del borde izquierdo.
    func volver() {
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

    /// La ficha de un evento de Admin es una hoja con chips «Resumen / Zonas / Días / Dinero» que la lista de atrás no tiene.
    var chipResumen: XCUIElement {
        return app.descendants(matching: .any).matching(NSPredicate(format: "label == %@", "Resumen")).firstMatch
    }

    func fichaDeEventoVisible(espera: TimeInterval) -> Bool {
        let candidatos: [XCUIElement] = [porId("admin-seccion-resumen"), chipResumen, porEtiqueta("Datos del evento")]
        if buscar(candidatos, timeout: espera) != nil { return true }
        return false
    }

    /// Franja de la pantalla donde una tarjeta de la lista de eventos se ve y se puede tocar: debajo de los chips
    /// «Próximos / Anteriores» y encima de la barra inferior (si la barra va abajo; con el riel lateral, hasta el borde).
    /// `x` es una columna que cae DENTRO de la lista (en iPad acostado la ficha vive en el otro panel, y un gesto a la
    /// derecha de la pantalla desplazaría el panel equivocado).
    func franjaDeLaLista() -> (techo: CGFloat, base: CGFloat, x: CGFloat) {
        let ventana = app.windows.firstMatch.frame
        let chip = app.buttons.matching(NSPredicate(format: "label == %@", "Próximos")).firstMatch
        let techo: CGFloat = chip.exists ? chip.frame.maxY + 6 : 150
        var base: CGFloat = ventana.height - 4
        let perfiles = app.buttons.matching(NSPredicate(format: "label IN %@", ["Perfil", "Módulos"]))
        if let perfil = elementoMasBajo(perfiles), perfil.exists, perfil.frame.minY > ventana.height * 0.7 {
            base = perfil.frame.minY - 4
        }
        let x: CGFloat = chip.exists ? chip.frame.midX : ventana.midX
        return (techo, base, x)
    }

    /// Desplaza la LISTA de eventos (no la pantalla entera). `bajaLaLista`: el dedo va hacia abajo y se ve lo de arriba.
    func deslizarLista(bajaLaLista: Bool) {
        let franja = franjaDeLaLista()
        let alto = max(franja.base - franja.techo, 60)
        let arriba = franja.techo + alto * 0.12
        let abajo = franja.techo + alto * 0.88
        let origen = app.coordinate(withNormalizedOffset: .zero)
        let desde = origen.withOffset(CGVector(dx: franja.x, dy: bajaLaLista ? arriba : abajo))
        let hasta = origen.withOffset(CGVector(dx: franja.x, dy: bajaLaLista ? abajo : arriba))
        desde.press(forDuration: 0.05, thenDragTo: hasta)
    }

    /// Busca la tarjeta del evento por su título (con espacios fijos o normales) y la trae a la franja visible de la
    /// lista; nil si no aparece. Una tarjeta mitad escondida bajo el título de la pantalla o la barra no se toca por su
    /// centro (caería en lo de encima): primero se desplaza hasta verla casi entera.
    func tarjetaDeEventoALaVista(_ nombre: String) -> XCUIElement? {
        let tarjeta = app.buttons.matching(predicadoDeTexto(nombre)).firstMatch
        for intento in 0..<8 {
            let franja = franjaDeLaLista()
            if tarjeta.exists {
                let marco = tarjeta.frame
                let visible = min(marco.maxY, franja.base) - max(marco.minY, franja.techo)
                if visible >= min(marco.height, 110) { return tarjeta }
                deslizarLista(bajaLaLista: marco.midY < (franja.techo + franja.base) / 2)
            } else {
                // Aún no dibujada (la lista es perezosa): primero se busca hacia abajo y, al final, hacia arriba.
                deslizarLista(bajaLaLista: intento >= 5)
            }
            pausa(0.7)
        }
        return tarjeta.exists ? tarjeta : nil
    }

    /// Toca la parte VISIBLE de la tarjeta (la zona del título), nunca su centro si este quedó bajo otra cosa.
    func tocarTarjetaDeEvento(_ tarjeta: XCUIElement) {
        let etiqueta = tarjeta.label.lowercased()
            .folding(options: .diacriticInsensitive, locale: Locale(identifier: "es_MX"))
        if let motivo = Self.prohibidos.first(where: { etiqueta.contains($0) }) {
            omitir("TOQUE NEGADO a «\(tarjeta.label)» (regla: \(motivo))")
            return
        }
        let franja = franjaDeLaLista()
        let marco = tarjeta.frame
        let desde = max(marco.minY, franja.techo)
        let hasta = min(marco.maxY, franja.base)
        let y = desde + min(max(hasta - desde, 0), 120) / 2
        let x = marco.minX + marco.width * 0.35
        app.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: x, dy: y)).tap()
        pausa(0.9)
    }

    /// Toca un evento y comprueba que la ficha de verdad se abrió (si el toque cae con la lista aún en movimiento, solo la
    /// detiene): hasta 2 toques por evento candidato.
    func abrirFichaDeEvento(_ candidatos: [String]) -> Bool {
        for nombre in candidatos {
            guard let tarjeta = tarjetaDeEventoALaVista(nombre) else {
                // No estaba: se vuelve al principio de la lista para probar con el siguiente nombre.
                for _ in 0..<4 {
                    deslizarLista(bajaLaLista: true)
                    pausa(0.4)
                }
                continue
            }
            for _ in 0..<2 {
                tocarTarjetaDeEvento(tarjeta)
                if fichaDeEventoVisible(espera: 5) {
                    pausa(1)
                    return true
                }
                pausa(1.5)
            }
        }
        return false
    }

    /// Cierra la ficha: «Cerrar» (el más bajo) y, si sigue, arrastra su encabezado hacia abajo (hasta 3 veces: grande → medio → fuera).
    func cerrarFichaDeEvento() {
        volver()
        // R7 (iPad vertical, run 50491299821): en iPad la ficha va INCRUSTADA en el panel derecho (no es una hoja: no hay nada que
        // arrastrar) y este arrastre arrancaba en y = 60, en el borde superior de la ventana: en iPadOS 26 eso AGARRA LA VENTANA y la
        // convierte en una ventana flotante que ya no vuelve a pantalla completa (todas las capturas siguientes salían con fondo de
        // escritorio). En iPad no se arrastra nunca y en iPhone nunca se arranca en los primeros 120 pt.
        if esIpad { return }
        for _ in 0..<3 {
            let chip = porId("admin-seccion-resumen").exists ? porId("admin-seccion-resumen") : chipResumen
            guard chip.exists else { return }
            let desde = app.coordinate(withNormalizedOffset: .zero)
                .withOffset(CGVector(dx: app.frame.width / 2, dy: max(chip.frame.minY - 70, 120)))
            let hasta = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.97))
            desde.press(forDuration: 0.1, thenDragTo: hasta)
            pausa(1.3)
        }
    }

    /// Cierra una hoja inferior: «Cancelar»/«Cerrar» o arrastrándola hacia abajo.
    func cerrarHoja() {
        // Primero un botón que se pueda tocar de verdad: otro con el mismo nombre puede quedar escondido bajo la hoja
        // (en iPhone acostado el toque al primero «Cerrar» no cerraba la hoja de la orden y el Perfil salía con ella encima).
        func tocarBotonDeCierre() -> Bool {
            for nombre in ["Cancelar", "Cerrar", "Listo", "Hecho", "Entendido"] {
                let botones = app.buttons.matching(NSPredicate(format: "label == %@", nombre))
                for boton in botones.allElementsBoundByIndex.reversed() where boton.exists && boton.tocable {
                    if tocar(boton) {
                        pausa(1)
                        return true
                    }
                }
            }
            return false
        }
        if tocarBotonDeCierre() { return }
        // Con letra grande el «Cerrar» de las hojas va DENTRO del contenido que se desplaza: tras bajar hasta el final
        // (para capturarlo) queda fuera de la pantalla y no hay nada que tocar. Se sube el contenido hasta el inicio, donde
        // vuelve a verse, y se reintenta.
        for _ in 0..<3 {
            guard app.buttons.matching(NSPredicate(format: "label == %@", "Cerrar")).firstMatch.exists else { break }
            deslizarAbajo(0.7)
            pausa(0.6)
            if tocarBotonDeCierre() { return }
        }
        for nombre in ["Cancelar", "Cerrar", "Listo", "Hecho", "Entendido"] {
            let boton = app.buttons.matching(NSPredicate(format: "label == %@", nombre)).firstMatch
            guard boton.exists else { continue }
            let antes = XCUIScreen.main.screenshot().pngRepresentation
            if tocar(boton) {
                pausa(1)
                // Si el toque no movió nada, se prueba con el arrastre de abajo.
                if XCUIScreen.main.screenshot().pngRepresentation != antes { return }
                break
            }
        }
        let inicio = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.25))
        let fin = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.95))
        inicio.press(forDuration: 0.05, thenDragTo: fin)
        pausa(1)
    }

    /// Cierra lo que haya encima (hoja de orden, de ficha, de historial…) hasta que la barra de pestañas se pueda tocar.
    /// Se usa antes de cambiar de pestaña: una hoja abierta tapaba la pestaña siguiente y las capturas salían de otra pantalla.
    func cerrarHojasAbiertas(maximo: Int = 3) {
        for _ in 0..<maximo {
            if let barra = pestanaDeCuenta(), barra.exists, barra.tocable { return }
            if app.keyboards.count > 0 { cerrarTeclado() }
            let antes = XCUIScreen.main.screenshot().pngRepresentation
            cerrarHoja()
            pausa(0.8)
            if let barra = pestanaDeCuenta(), barra.exists, barra.tocable { return }
            let despues = XCUIScreen.main.screenshot().pngRepresentation
            if antes == despues { break }
        }
    }

    func deslizarAtras() {
        let inicio = app.coordinate(withNormalizedOffset: CGVector(dx: 0.01, dy: 0.5))
        let fin = app.coordinate(withNormalizedOffset: CGVector(dx: 0.9, dy: 0.5))
        inicio.press(forDuration: 0.05, thenDragTo: fin)
    }

    func campoDeBusqueda() -> XCUIElement? {
        // R7: Órdenes del admin tiene su propio campo (`admin-ordenes-busqueda`); en las demás pantallas es la búsqueda del sistema.
        let candidatos = [app.textFields["admin-ordenes-busqueda"], app.searchFields.firstMatch, app.textFields.firstMatch]
        return candidatos.first { $0.exists }
    }

    /// R7 (run 50512495312, iPhone horizontal, `taquilla.cobro.tarjeta.referencia`): al abrirse el teclado el formulario se reacomoda y
    /// el campo sale un instante del árbol; consultarlo entonces (`frame`, `label`, `tap`, `typeText`) registra «Failed to get matching
    /// snapshot» y detiene la prueba. Espera hasta `segundos` a que el elemento esté en el árbol DOS veces seguidas (que ya no esté
    /// moviéndose) y devuelve si lo logró; nunca toca el elemento.
    func esperarPresente(_ elemento: XCUIElement, segundos: TimeInterval = 3) -> Bool {
        let limite = Date().addingTimeInterval(segundos)
        var seguidas = 0
        while Date() < limite {
            if elemento.exists {
                seguidas += 1
                if seguidas >= 2 { return true }
            } else {
                seguidas = 0
            }
            Thread.sleep(forTimeInterval: 0.2)
        }
        return elemento.exists
    }

    /// Escribe en un campo asegurando antes que tenga el foco (a veces el primer toque no lo toma). Si no lo logra,
    /// lo anota y sigue, para que una falla de foco no tumbe el recorrido entero. Antes de CADA consulta al campo comprueba que siga en
    /// el árbol (espera hasta 3 s a que reaparezca); si no reaparece, lo anota y sigue sin tocarlo.
    func escribir(_ campo: XCUIElement, _ texto: String) {
        let resumen: String = texto.trimmingCharacters(in: .whitespacesAndNewlines)
        for _ in 0..<3 {
            guard esperarPresente(campo, segundos: 3) else {
                omitir("no se pudo escribir «\(resumen)»: el campo salió del árbol y no volvió en 3 s")
                volcar("campo-desaparecido")
                return
            }
            if tieneFoco(campo) { break }
            tocar(campo)
            pausa(0.9)
        }
        guard esperarPresente(campo, segundos: 3), tieneFoco(campo) else {
            omitir("no se pudo dar foco al campo para escribir «\(resumen)»")
            volcar("sin-foco")
            return
        }
        if campo.exists {
            campo.typeText(texto)
        } else {
            // El campo tiene el foco pero salió del árbol justo ahora: se escribe en lo que tenga el teclado, sin consultarlo.
            app.typeText(texto)
        }
    }

    /// ¿El campo tiene el teclado? (propiedad de accesibilidad de XCUITest que la API pública no expone).
    func tieneFoco(_ elemento: XCUIElement) -> Bool {
        // Con letra grande el formulario se reacomoda al abrir el teclado y el campo puede salir un instante del árbol:
        // pedirle `hasKeyboardFocus` entonces registra «Failed to get matching snapshot» (no se puede capturar) y tumba
        // el recorrido. Sin existir, simplemente no tiene el foco.
        guard elemento.exists else { return false }
        return (elemento.value(forKey: "hasKeyboardFocus") as? Bool) ?? false
    }

    /// Pulsa la tecla «siguiente» del teclado (identificador `Next:`; en español la etiqueta sale en minúsculas). No
    /// existe «Ir»/«Go» aquí a propósito: esa tecla ENVÍA el formulario (Entrar, Crear cuenta) y esta suite nunca lo hace.
    @discardableResult
    func pulsarSiguiente() -> Bool {
        guard app.keyboards.count > 0 else { return false }
        let tecla = app.keyboards.buttons.matching(
            NSPredicate(format: "identifier == %@ OR label IN[c] %@", "Next:", ["siguiente", "next"])).firstMatch
        guard tecla.exists else { return false }
        tecla.tap()
        pausa(0.8)
        return true
    }

    /// Cierra el teclado. Teclas que solo cierran o buscan (nunca «Ir»/«Go», que envía formularios); si no hay, un
    /// gesto hacia abajo, y si el teclado sigue (iPhone acostado: el centro de la pantalla cae entre columnas), un
    /// arrastre hacia abajo sobre la columna del formulario, que cierra el teclado «interactivamente».
    func cerrarTeclado() {
        guard app.keyboards.count > 0 else { return }
        for nombre in ["Return", "return", "Intro", "intro", "Listo", "listo", "Hecho", "hecho", "Done", "done",
                       "Buscar", "buscar", "Search", "search"] {
            let tecla = app.keyboards.buttons[nombre]
            if tecla.exists {
                tecla.tap()
                pausa(0.8)
                return
            }
        }
        app.swipeDown()
        pausa(0.8)
        if app.keyboards.count > 0 {
            let desde = app.coordinate(withNormalizedOffset: CGVector(dx: 0.7, dy: 0.2))
            let hasta = app.coordinate(withNormalizedOffset: CGVector(dx: 0.7, dy: 0.98))
            desde.press(forDuration: 0.05, thenDragTo: hasta)
            pausa(0.8)
        }
    }

    // MARK: - Desplazamiento

    /// Un gesto vertical hacia arriba (la pantalla baja). Parte del borde derecho: los carruseles y el mapa del
    /// centro no se comen el gesto. `fraccion` es cuánto de la altura recorre.
    func deslizarArriba(_ fraccion: CGFloat = 0.56) {
        let desde = app.coordinate(withNormalizedOffset: CGVector(dx: 0.96, dy: 0.5 + fraccion / 2))
        let hasta = app.coordinate(withNormalizedOffset: CGVector(dx: 0.96, dy: 0.5 - fraccion / 2))
        desde.press(forDuration: 0.05, thenDragTo: hasta)
    }

    func deslizarAbajo(_ fraccion: CGFloat = 0.56) {
        let desde = app.coordinate(withNormalizedOffset: CGVector(dx: 0.96, dy: 0.5 - fraccion / 2))
        let hasta = app.coordinate(withNormalizedOffset: CGVector(dx: 0.96, dy: 0.5 + fraccion / 2))
        desde.press(forDuration: 0.05, thenDragTo: hasta)
    }

    func desplazar(_ veces: Int) {
        for _ in 0..<veces {
            deslizarArriba()
            pausa(0.7)
        }
    }

    func subirAlInicio(_ veces: Int = 6) {
        for _ in 0..<veces {
            deslizarAbajo(0.7)
            pausa(0.4)
        }
    }

    /// Trae a la vista un elemento que existe pero quedó fuera de la pantalla: el sentido del gesto lo da dónde está
    /// (arriba del borde visible → la lista baja; si no, sube). Devuelve si quedó tocable.
    func traerAVista(_ elemento: XCUIElement, maximo: Int = 8) -> Bool {
        let alto = app.windows.firstMatch.frame.height
        for _ in 0..<maximo {
            if elemento.exists && elemento.tocable { return true }
            if elemento.frame.midY < alto * 0.25 {
                deslizarAbajo(0.40)
            } else {
                deslizarArriba(0.40)
            }
            pausa(0.6)
        }
        return elemento.exists && elemento.tocable
    }

    /// Desliza hasta que el elemento exista y se pueda tocar (primero hacia abajo en la pantalla; si se pasó, hacia
    /// arriba). Devuelve si quedó tocable.
    @discardableResult
    func desplazarHasta(_ elemento: XCUIElement, maximo: Int = 8) -> Bool {
        if tocableEstable(elemento) { return true }
        for _ in 0..<maximo {
            deslizarArriba(0.40)
            pausa(0.6)
            if tocableEstable(elemento) { return true }
        }
        for _ in 0..<maximo {
            deslizarAbajo(0.40)
            pausa(0.6)
            if tocableEstable(elemento) { return true }
        }
        return tocableEstable(elemento)
    }

    /// R7: `exists && tocable` pero con el elemento visto en el árbol dos veces (0,15 s de por medio): un campo que sale del árbol
    /// mientras el formulario se reacomoda no llega a `tocable` (que consulta su marco y su etiqueta y registraría un fallo).
    func tocableEstable(_ elemento: XCUIElement) -> Bool {
        guard elemento.exists else { return false }
        Thread.sleep(forTimeInterval: 0.15)
        guard elemento.exists else { return false }
        return elemento.tocable
    }

    /// Desliza hasta que la pantalla ya no cambia (o hasta `maximo` gestos). Devuelve cuántos gestos movieron algo.
    /// Cada gesto se intenta por el borde y, si no movió nada, con el gesto normal del centro (por si el borde cae
    /// sobre algo que no desplaza).
    @discardableResult
    func irAlFinal(maximo: Int) -> Int {
        var previa = XCUIScreen.main.screenshot().pngRepresentation
        var movidos = 0
        for _ in 0..<maximo {
            deslizarArriba()
            pausa(0.8)
            var actual = XCUIScreen.main.screenshot().pngRepresentation
            if actual == previa {
                app.swipeUp()
                pausa(0.8)
                actual = XCUIScreen.main.screenshot().pngRepresentation
                if actual == previa { break }
            }
            previa = actual
            movidos += 1
        }
        return movidos
    }

    // MARK: - Búsqueda y toques tolerantes

    func pausa(_ segundos: TimeInterval) {
        Thread.sleep(forTimeInterval: segundos)
    }

    /// Primer candidato que exista; consulta cada 0,25 s hasta agotar el tiempo.
    func buscar(_ candidatos: [XCUIElement], timeout: TimeInterval) -> XCUIElement? {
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
    /// entrega, transferencia, cierre de turno o caja, alta de cuenta o admisión (ver `prohibidos`).
    @discardableResult
    func tocar(_ elemento: XCUIElement) -> Bool {
        // R7: un elemento que ya salió del árbol (el formulario se reacomodó con el teclado) no se consulta: `label`, `frame` y `tap`
        // registran «Failed to get matching snapshot» y detienen la prueba entera.
        guard elemento.exists else {
            omitir("TOQUE OMITIDO: el elemento ya no estaba en pantalla")
            return false
        }
        let etiqueta = elemento.label.lowercased()
            .folding(options: .diacriticInsensitive, locale: Locale(identifier: "es_MX"))
        if let motivo = Self.prohibidos.first(where: { etiqueta.contains($0) }) {
            omitir("TOQUE NEGADO a «\(elemento.label)» (regla: \(motivo))")
            return false
        }
        let etiquetaLimpia = etiqueta.trimmingCharacters(in: .whitespacesAndNewlines)
        if Self.prohibidosExactos.contains(where: { etiquetaLimpia == $0 || etiquetaLimpia.hasPrefix($0 + ",") || etiquetaLimpia.hasPrefix($0 + ".") }) {
            omitir("TOQUE NEGADO a «\(elemento.label)» (regla: etiqueta exacta prohibida)")
            return false
        }
        if elemento.tocable {
            // Un elemento que asoma por un borde de la ventana (la tarjeta de Inicio en horizontal, con el marco en y = −3.5) no
            // tiene punto de activación válido: `tap()` registraría el mismo fallo que `isHittable` y detendría la prueba. Se
            // toca por coordenada, en el centro de lo que se ve (`tocable` ya comprobó que ese centro cae dentro).
            tocarVisible(elemento)
        } else {
            // Una fila que existe en la lista pero quedó fuera de la pantalla (arriba o abajo) no se toca «a ciegas»:
            // se desplaza hasta traerla a la vista.
            let ventana = app.windows.firstMatch.frame
            let marco = elemento.frame
            if marco.height > 0, marco.midY < 0 || marco.midY > ventana.height {
                if traerAVista(elemento) {
                    tocarVisible(elemento)
                    return true
                }
            }
            if tapadoPorLaBarra(elemento) {
                // La app ya no deja que la barra tape contenido (el contenido termina sobre ella): un elemento en esa
                // franja está recortado, más abajo del borde visible. Primero se desplaza hasta traerlo a la vista.
                if traerAVista(elemento) {
                    tocarVisible(elemento)
                    return true
                }
                // Si solo una parte queda bajo la barra, se toca la parte que sí se ve (nunca el centro: caería en la barra).
                guard let punto = puntoVisibleSobreLaBarra(elemento) else {
                    omitir("NO SE PUDO TOCAR «\(elemento.label)»: queda tapado por la barra de pestañas (defecto de la app)")
                    return false
                }
                guard elemento.exists else { return false }
                elemento.coordinate(withNormalizedOffset: punto).tap()
                return true
            }
            guard elemento.exists else {
                omitir("TOQUE OMITIDO: «\(etiquetaLimpia)» salió de la pantalla justo antes de tocarlo")
                return false
            }
            elemento.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
        }
        return true
    }

    /// Pulsa un elemento que `tocable` ya dio por visible. Si su marco asoma por un borde de la ventana (la tarjeta de Inicio
    /// en horizontal, con el marco en y = −3.5) `tap()` no puede calcular el punto de activación («Activation point invalid and
    /// no suggested hit point»), registra un fallo y detiene la prueba: se pulsa por coordenada, en el centro de lo que se ve.
    func tocarVisible(_ elemento: XCUIElement) {
        guard elemento.exists else { return }
        let ventana = app.windows.firstMatch.frame
        let marco = elemento.frame
        let visible = ventana.intersection(marco)
        if ventana.insetBy(dx: -1, dy: -1).contains(marco) || visible.isNull || visible.isEmpty {
            elemento.tap()
            return
        }
        let origen = elemento.coordinate(withNormalizedOffset: CGVector(dx: 0, dy: 0))
        origen.withOffset(CGVector(dx: visible.midX - marco.minX, dy: visible.midY - marco.minY)).tap()
    }

    /// Un elemento que no es «hittable» y cuyo centro cae en la franja de la barra de pestañas (la de «Perfil», que
    /// todos los perfiles traen) está debajo de ella: tocarlo por coordenadas pulsaría la pestaña de encima.
    /// Punto (relativo al elemento) de su parte que se ve por encima de la barra de pestañas, o nil si se ve menos de 16 pt.
    func puntoVisibleSobreLaBarra(_ elemento: XCUIElement) -> CGVector? {
        guard let perfil = perfilDeLaBarraInferior() else { return nil }
        let marco = elemento.frame
        guard marco.height > 0 else { return nil }
        let arribaDeLaBarra = perfil.frame.minY - 12
        let desde = max(marco.minY, 120)
        let hasta = min(marco.maxY, arribaDeLaBarra)
        guard hasta - desde >= 16 else { return nil }
        let y = (desde + hasta) / 2
        return CGVector(dx: 0.5, dy: (y - marco.minY) / marco.height)
    }

    /// El botón «Perfil» de la barra de pestañas de ABAJO, o nil si la barra no está abajo. Con el teléfono (o el iPad)
    /// acostado la navegación es un riel lateral: «Perfil» queda en su columna, cerca del borde de abajo, pero ningún
    /// contenido se mete debajo de él. Antes se tomaba ese botón como «barra» y los toques a filas legítimas (una fila de
    /// Puerta, p. ej.) se negaban por «tapada por la barra». Es barra de abajo solo si «Perfil» está en el 30 % de abajo
    /// de la ventana Y otra pestaña comparte su renglón (en un riel cada pestaña va en su propio renglón).
    func perfilDeLaBarraInferior() -> XCUIElement? {
        let alto = app.windows.firstMatch.frame.height
        let perfiles = app.buttons.matching(NSPredicate(format: "label IN %@", ["Perfil", "Módulos"]))
        guard let perfil = elementoMasBajo(perfiles), perfil.exists else { return nil }
        guard perfil.frame.minY > alto * 0.7 else { return nil }
        let hermanas = ["Inicio", "Buscar", "Boletos", "Hoy", "Eventos", "Órdenes", "Ordenes", "Ventas", "Entradas", "Vender",
                        "Entregar", "Corte", "Escanear", "En vivo"]
        for titulo in hermanas {
            let otra = app.buttons.matching(NSPredicate(format: "label == %@", titulo)).firstMatch
            guard otra.exists else { continue }
            if abs(otra.frame.minY - perfil.frame.minY) < 10 && abs(otra.frame.minX - perfil.frame.minX) > 20 {
                return perfil
            }
        }
        return nil
    }

    func tapadoPorLaBarra(_ elemento: XCUIElement) -> Bool {
        guard let perfil = perfilDeLaBarraInferior() else { return false }
        let titulosDeBarra = ["Perfil", "Módulos", "Hoy", "Eventos", "Órdenes", "Ordenes", "Ventas", "Entradas", "Vender", "Entregar",
                              "Corte", "Escanear", "En vivo", "Buscar", "Inicio", "Boletos"]
        if titulosDeBarra.contains(elemento.label) { return false }
        let marco = elemento.frame
        // Tapado si se mete en la franja de la barra (con un margen: el fondo de la barra empieza antes que sus botones).
        return marco.maxY > perfil.frame.minY + 8 && marco.midY > perfil.frame.minY - 60
    }

    /// Espera (poco) a que se apaguen los indicadores de carga.
    func esperarSinCarga(_ segundos: TimeInterval = 8) {
        let limite = Date().addingTimeInterval(segundos)
        while Date() < limite {
            if app.activityIndicators.count == 0 && app.progressIndicators.count == 0 { return }
            Thread.sleep(forTimeInterval: 0.3)
        }
    }

    // MARK: - Alertas del sistema

    func despejarAlertas() {
        let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        for _ in 0..<3 {
            let alerta = springboard.alerts.firstMatch
            guard alerta.exists, pulsarPermitir(en: alerta) else { return }
            Thread.sleep(forTimeInterval: 0.6)
        }
    }

    func pulsarPermitir(en alerta: XCUIElement) -> Bool {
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
