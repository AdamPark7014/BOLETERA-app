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

    /// Cierra la app y la abre de nuevo con el gancho de red `red` y SIN `-BT_REINICIAR_SESION`.
    /// R7 (run 50491299821): en las compilaciones de CI (sin firma) la sesión NO sobrevive a cerrar la app: en las cinco pruebas de
    /// estados la app abrió en «Entrar» (`*-sin-estado-sin-senal-*.txt` muestra `auth-entrar-*`), por eso no había pestañas ni estados.
    /// Si pide entrar, se entra otra vez con la cuenta de la prueba: las rutas `auth/*` no se simulan, y a partir de ahí cada petición
    /// de la pantalla principal falla como pide el gancho. `esperarSalida` false (sesión vencida): no se espera a que se vaya Entrar.
    /// Devuelve true si no hubo que entrar o si se entró.
    @discardableResult
    func reabrirConRed(_ perfilDeLaApp: String, red: String, cuenta: String, esperarSalida: Bool = true) -> Bool {
        app.terminate()
        lanzar(perfilDeLaApp, conservarSesion: true, red: red)
        let correo = porId("auth-entrar-correo")
        if correo.waitForExistence(timeout: 6) {
            if !entrar(rol: cuenta, esperarSalida: esperarSalida) { return false }
            pausa(esperarSalida ? 2.5 : 1)
            despejarAlertas()
        }
        return true
    }

    /// Para cada modo de red: cierra la app, la abre con el gancho puesto (volviendo a entrar si la sesión no sobrevivió) y
    /// fotografía cada pantalla de `pantallas` solo si de verdad muestra ese estado. La primera pantalla lleva el nombre base
    /// (`estado-sin-senal`); las demás, `estado-sin-senal-<pantalla>`. `pestana` nil = la pantalla en que abre la app.
    /// `cuenta`: la cuenta de la prueba (por omisión, la del perfil de la app).
    func estadosDeRed(perfilDeLaApp: String, cuenta: String? = nil, pantallas: [(pestana: String?, nombre: String)]) {
        for modo in Self.modosDeRed {
            guard reabrirConRed(perfilDeLaApp, red: modo.red, cuenta: cuenta ?? perfilDeLaApp) else {
                omitir("\(modo.captura): no se pudo volver a entrar con el gancho de red \(modo.red)")
                continue
            }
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

    /// Sesión vencida: el servidor contesta 401 y la app vuelve a Entrar CON su aviso «Tu sesión venció». Solo se guarda si el aviso
    /// aparece (una pantalla Entrar sin aviso es el login normal y no cuenta). Como en CI la sesión no sobrevive a cerrar la app, se
    /// entra de nuevo con el gancho puesto y es la primera petición de datos la que da el 401.
    /// `pestanaDeRespaldo`: una pestaña que sí pide datos con sesión, por si la primera pantalla no llama al API (Inicio del comprador).
    func estadoDeSesionVencida(perfilDeLaApp: String, cuenta: String? = nil, pestanaDeRespaldo: String) {
        let aviso = app.staticTexts.matching(NSPredicate(format: "label CONTAINS[c] %@", "sesión venció")).firstMatch
        guard reabrirConRed(perfilDeLaApp, red: "vencida", cuenta: cuenta ?? perfilDeLaApp, esperarSalida: false) else {
            omitir("estado-sesion-vencida: no se pudo volver a entrar para provocar el 401")
            return
        }
        // Si la sesión vence en la primera pantalla, la app ya vuelve a Entrar con el aviso; si no, alguna pestaña hace pedir el API.
        if !aviso.waitForExistence(timeout: 12) {
            despejarArranqueConSesion()
            _ = irAPestana(pestanaDeRespaldo)
            pausa(2)
        }
        capturarPantalla("estado-sesion-vencida", esperando: [aviso], timeout: 15, nota: "con -BT_SIMULAR_RED vencida (401): Entrar con «Tu sesión venció»")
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
                // R7: la pantalla dice ahora «Sin coincidencias exactas para «…»» y «Mira los eventos parecidos de abajo» (run 50491299821).
                capturarPantalla(
                    "estado-vacio-buscar",
                    esperando: [porEtiqueta("Sin coincidencias"), porEtiqueta("Prueba con otra palabra")],
                    timeout: 15
                )
            } else {
                omitir("estado-vacio-buscar: no se pudo escribir en el buscador")
            }
            _ = buscarEnComprador("")
            cerrarTeclado()
        } else {
            omitir("estado-vacio-buscar: no se encontró la pestaña Buscar")
        }
        _ = irAPestana("Inicio")
        estadosDeRed(perfilDeLaApp: "comprador", cuenta: "vacio", pantallas: [(nil, "inicio"), ("Buscar", "buscar"), ("Boletos", "boletos")])
        estadoDeSesionVencida(perfilDeLaApp: "comprador", cuenta: "vacio", pestanaDeRespaldo: "Boletos")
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
        // Ola 2 (T5): venta guardada sin señal y el Corte con ventas sin enviar (antes de la sesión vencida, que saca de la cuenta).
        ventaGuardadaSinSenal()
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

    /// Abre la caja con $0 si pide abrirla (base desechable) o sigue con el turno que ya hay. Sin vender nada. En las pruebas de estados
    /// no se fotografía la hoja ni «Retomaste el turno…»: esos nombres son de la prueba principal y no se deben pisar.
    func abrirCajaOSeguirTurno() {
        let soloEstados: Bool = sufijoResumen == "-estados"
        if buscar([porId("taquilla.abrir-caja.titulo"), app.staticTexts["Abrir caja"], app.staticTexts["ABRIR CAJA"]], timeout: 20) != nil {
            if !soloEstados { capturar("abrir-caja") }
        }
        // Ola 2: la hoja abre en un toque con el fondo de siempre («Abrir con $500»); `cajaAbiertaOAbrir` pulsa ese botón.
        cajaAbiertaOAbrir(capturarRetomar: !soloEstados)
    }
}
