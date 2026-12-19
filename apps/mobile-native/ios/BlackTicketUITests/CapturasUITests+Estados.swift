import UIKit
import XCTest

/// RONDA 7 · Estados de las pantallas: cargando, error, sin señal, sesión vencida y vacío.
///
/// La app trae un gancho SOLO DE PRUEBAS (`Data/CompradorRonda8Red.swift`, `-BT_SIMULAR_RED <modo>`): con él cada petición al API
/// falla a propósito (salvo `auth/*`, `tenant/*` y `health`). Modos: `sin-senal` (falla en ~300 ms: «Sin señal» y «Reintentar»),
/// `error` (HTTP 500: «No se pudo cargar»), `lento` (espera 120 s: «Cargando…») y `vencida` (401: vuelve a Entrar). El gancho se lee
/// en CADA petición, así que el recorrido es: entrar normal (la sesión queda en el llavero), cerrar la app y abrirla de nuevo CON el
/// argumento y SIN `-BT_REINICIAR_SESION`; la app abre en la pantalla principal del perfil y ahí falla lo que pida.
///
/// Los estados «vacío» salen con la red normal: la cuenta del comprador `vacio@…` (sin boletos), una búsqueda sin resultados, órdenes
/// con un texto que no existe y «Anteriores» en Eventos.
extension CapturasUITests {

    /// Un modo del gancho de red con lo que debe verse y cómo se llama la captura.
    struct ModoDeRed {
        let red: String
        let captura: String
        /// Frases de la pantalla de ese estado (basta con que una aparezca).
        let textos: [String]
        /// Fragmentos de identificador de las pantallas con estado propio (promotor: `promotor-estado-sin-senal`, …).
        let identificadores: [String]
    }

    static let modosDeRed: [ModoDeRed] = [
        ModoDeRed(red: "sin-senal", captura: "estado-sin-senal", textos: ["Sin señal"], identificadores: ["estado-sin-senal", "estado.sinSenal"]),
        ModoDeRed(red: "error", captura: "estado-error", textos: ["No se pudo cargar", "El servidor no responde"], identificadores: ["estado-error", "estado.error"]),
        ModoDeRed(red: "lento", captura: "estado-cargando", textos: ["Cargando"], identificadores: ["estado-cargando", "estado.cargando"])
    ]

    /// Elementos que dicen que la pantalla está en ese estado.
    func elementosDeEstado(_ modo: ModoDeRed) -> [XCUIElement] {
        var candidatos: [XCUIElement] = []
        for texto in modo.textos {
            candidatos.append(app.staticTexts.matching(NSPredicate(format: "label CONTAINS[c] %@", texto)).firstMatch)
        }
        for identificador in modo.identificadores {
            candidatos.append(app.descendants(matching: .any).matching(NSPredicate(format: "identifier CONTAINS %@", identificador)).firstMatch)
        }
        return candidatos
    }

    /// Como `iniciar(rol:)`, pero la cuenta con que se entra (`cuenta@dominio`) no es la del perfil de la app: `vacio` es un comprador.
    func iniciarComo(perfilDeLaApp: String, cuenta: String) -> Bool {
        DiagnosticoTocable.carpeta = carpetaDeSalida()
        lanzar(perfilDeLaApp)
        guard entrar(rol: cuenta) else { return false }
        pausa(2.5)
        despejarAlertas()
        return true
    }

    /// Tras reabrir la app con la sesión guardada: cierra lo que estorbe (el aviso «Retomaste el turno…» de la taquilla).
    func despejarArranqueConSesion() {
        despejarAlertas()
        let seguir = porId("taquilla.retomado.seguir")
        if seguir.waitForExistence(timeout: 3) && seguir.tocable {
            seguir.tap()
            pausa(1.5)
        }
    }

    /// Para cada modo de red: cierra la app, la abre con la sesión guardada y el gancho puesto, y fotografía cada pantalla de
    /// `pantallas` solo si de verdad muestra ese estado. La primera pantalla lleva el nombre base (`estado-sin-senal`); las
    /// demás, `estado-sin-senal-<pantalla>`. `pestana` nil = la pantalla en que abre la app.
    func estadosDeRed(perfilDeLaApp: String, pantallas: [(pestana: String?, nombre: String)]) {
        for modo in Self.modosDeRed {
            app.terminate()
            lanzar(perfilDeLaApp, conservarSesion: true, red: modo.red)
            pausa(modo.red == "lento" ? 2 : 3)
            despejarArranqueConSesion()
            for (indice, pantalla) in pantallas.enumerated() {
                if let pestana = pantalla.pestana {
                    guard irAPestana(pestana) else {
                        omitir("\(modo.captura)-\(pantalla.nombre): no se encontró la pestaña «\(pestana)» con el gancho de red puesto")
                        volcar("sin-pestana-\(modo.red)-\(pantalla.nombre)")
                        continue
                    }
                }
                pausa(modo.red == "lento" ? 1.5 : 2.5)
                let nombre: String = indice == 0 ? modo.captura : "\(modo.captura)-\(pantalla.nombre)"
                capturarPantalla(nombre, esperando: elementosDeEstado(modo), timeout: 12, nota: "pantalla «\(pantalla.nombre)» con -BT_SIMULAR_RED \(modo.red)")
            }
        }
    }

    /// Sesión vencida: el servidor contesta 401 y la app vuelve a Entrar.
    /// `pestanaDeRespaldo`: una pestaña que sí pide datos con sesión, por si la primera pantalla no llama al API (Inicio del comprador).
    func estadoDeSesionVencida(perfilDeLaApp: String, pestanaDeRespaldo: String) {
        app.terminate()
        lanzar(perfilDeLaApp, conservarSesion: true, red: "vencida")
        pausa(3)
        let entrar = app.textFields.firstMatch
        let boton = porId("auth-entrar-boton")
        let aviso = app.staticTexts.matching(NSPredicate(format: "label CONTAINS[c] %@", "sesión")).firstMatch
        // Si la sesión vence en la primera pantalla, la app ya quedó en Entrar; si no, alguna pestaña la hace pedir el API.
        if buscar([entrar, boton], timeout: 12) == nil {
            _ = irAPestana(pestanaDeRespaldo)
            pausa(2)
        }
        capturarPantalla("estado-sesion-vencida", esperando: [entrar, boton, aviso], timeout: 15, nota: "con -BT_SIMULAR_RED vencida (401)")
    }

    // MARK: - Una prueba por perfil

    @objc func testEstadosComprador() {
        sufijoResumen = "-estados"
        perfil = "comprador"
        // La cuenta SIN boletos: Boletos muestra el estado vacío y, con el gancho, el de error sin copia local. Es un comprador:
        // las capturas se llaman `comprador-…` aunque la cuenta sea `vacio@…`.
        guard iniciarComo(perfilDeLaApp: "comprador", cuenta: "vacio") else { return }
        capturar("estado-vacio-inicio-sesion", nota: "cuenta nueva sin boletos ni órdenes")
        if irAPestana("Boletos") {
            capturarPantalla("estado-vacio-boletos", esperando: [porEtiqueta("Todavía no hay boletos aquí")], timeout: 12)
        } else {
            omitir("estado-vacio-boletos: no se encontró la pestaña Boletos")
        }
        if irAPestana("Buscar") {
            if buscarEnComprador("zzzzqqxx") {
                cerrarTeclado()
                capturarPantalla("estado-vacio-buscar", esperando: [porEtiqueta("Prueba con otra palabra")], timeout: 15)
            } else {
                omitir("estado-vacio-buscar: no se pudo escribir en el buscador")
            }
            _ = buscarEnComprador("")
            cerrarTeclado()
        } else {
            omitir("estado-vacio-buscar: no se encontró la pestaña Buscar")
        }
        _ = irAPestana("Inicio")
        estadosDeRed(perfilDeLaApp: "comprador", pantallas: [(nil, "inicio"), ("Buscar", "buscar"), ("Boletos", "boletos")])
        estadoDeSesionVencida(perfilDeLaApp: "comprador", pestanaDeRespaldo: "Boletos")
    }

    @objc func testEstadosAdmin() {
        sufijoResumen = "-estados"
        guard iniciar(rol: "admin") else { return }
        // Vacíos con la red normal: Órdenes con un texto que no existe y Eventos «Anteriores».
        if irAPestana("Órdenes") || irAPestana("Ordenes") {
            if let campo = campoDeBusqueda(), campo.exists {
                tocar(campo)
                pausa(1)
                escribir(campo, "zzzzqqxx\n")
                pausa(3)
                cerrarTeclado()
                capturarPantalla("estado-vacio-ordenes", esperando: [porEtiqueta("Nada con")], timeout: 12)
            } else {
                omitir("estado-vacio-ordenes: no se encontró el campo de búsqueda de Órdenes")
            }
        } else {
            omitir("estado-vacio-ordenes: no se encontró la pestaña Órdenes")
        }
        if irAPestana("Eventos") {
            let anteriores = botonPorEtiqueta("Anteriores", exacto: false)
            if anteriores.waitForExistence(timeout: 5), tocar(anteriores) {
                pausa(2)
                capturarPantalla(
                    "estado-vacio-eventos-anteriores",
                    esperando: [porEtiqueta("Todavía no hay eventos anteriores")],
                    timeout: 8,
                    nota: "solo sale si el seed no trae eventos pasados"
                )
            } else {
                omitir("estado-vacio-eventos-anteriores: no se encontró el chip «Anteriores»")
            }
        }
        _ = irAPestana("Hoy")
        estadosDeRed(perfilDeLaApp: "admin", pantallas: [(nil, "hoy"), ("Eventos", "eventos"), ("Órdenes", "ordenes")])
        estadoDeSesionVencida(perfilDeLaApp: "admin", pestanaDeRespaldo: "Órdenes")
    }

    @objc func testEstadosPromotor() {
        sufijoResumen = "-estados"
        guard iniciar(rol: "promotor") else { return }
        estadosDeRed(perfilDeLaApp: "promotor", pantallas: [(nil, "ventas"), ("Entradas", "entradas")])
        estadoDeSesionVencida(perfilDeLaApp: "promotor", pestanaDeRespaldo: "Entradas")
    }

    @objc func testEstadosTaquilla() {
        sufijoResumen = "-estados"
        guard iniciar(rol: "taquilla") else { return }
        abrirCajaOSeguirTurno()
        estadosDeRed(perfilDeLaApp: "taquilla", pantallas: [(nil, "vender"), ("Corte", "corte"), ("Entregar", "entregar")])
        estadoDeSesionVencida(perfilDeLaApp: "taquilla", pestanaDeRespaldo: "Corte")
    }

    @objc func testEstadosPuerta() {
        sufijoResumen = "-estados"
        guard iniciar(rol: "scanner") else { return }
        // La app recuerda la función elegida: se elige una vez con la red buena para que, con el gancho, abra en el escáner.
        if prepararListaDeFunciones(), tocarTexto("Función de hoy") {
            _ = esperarEscaner(timeout: 25)
        } else {
            omitir("estados de la puerta: no se pudo elegir la función antes de poner el gancho de red")
        }
        estadosDeRed(perfilDeLaApp: "scanner", pantallas: [("En vivo", "en-vivo"), ("Buscar", "buscar")])
    }

    // MARK: - Caja de la taquilla (para las pruebas reducidas)

    /// Abre la caja con $0 si pide abrirla (base desechable) o sigue con el turno que ya hay. Sin vender nada.
    func abrirCajaOSeguirTurno() {
        if buscar([app.staticTexts["ABRIR CAJA"], app.staticTexts["Abrir caja"]], timeout: 20) != nil {
            capturar("abrir-caja")
            _ = tocarTexto("$0", exacto: true)
            if tocarIdOTexto("taquilla.abrir-caja.abrir", "Abrir caja", exacto: true) {
                pausa(4)
            } else {
                omitir("abrir-caja: no se encontró el botón «Abrir caja»")
                volcar("sin-boton-abrir-caja")
            }
        }
        let retomar = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH %@", "Retomaste el turno")).firstMatch
        if retomar.waitForExistence(timeout: 5) {
            capturarRetomarTurno()
        }
    }
}
