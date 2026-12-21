import UIKit
import XCTest

/// RONDA 7 · Puerta y mapa: los veredictos de demostración completos y el barrido de asientos del mapa.
extension CapturasUITests {

    // MARK: - Veredictos de la puerta

    /// Cada código `demo:xxx` de `CodigoDemoPuerta` (Data/PuertaRonda8.swift) con el nombre de su captura. Un código por vez: el
    /// campo de demostración se vacía solo al pulsar «Probar» (PU6-04) y `veredictoDeDemostracion` borra lo que quede. El orden
    /// importa en `demo:sinred`: la primera vez dice «PASA SIN CONFIRMAR» y la segunda «YA ENTRÓ» (sin señal).
    /// `demo:entrada` y `demo:salida` no se repiten aquí: con el modo Entrada eligiendo `demo:pase` sale lo mismo que `demo:entrada`,
    /// y `veredicto-salida` (más abajo) ya fotografía el de Salida.
    static let veredictosDeEntrada: [(codigo: String, captura: String)] = [
        ("demo:pase", "veredicto-pase"),
        ("demo:revisa", "veredicto-revisa"),
        ("demo:yaentro", "veredicto-yaentro"),
        ("demo:puerta", "veredicto-puerta"),
        ("demo:rechazo", "veredicto-rechazo"),
        ("demo:noboleto", "veredicto-noboleto"),
        ("demo:repite", "veredicto-aviso"),
        ("demo:sinconfirmar", "veredicto-sinconfirmar"),
        ("demo:sinred", "veredicto-sinred"),
        ("demo:sinred", "veredicto-sinred-yaentro")
    ]

    /// Todos los veredictos del escáner, uno tras otro, cada uno en la pantalla que le toca (en letra grande y letra máxima también).
    func veredictosDePuerta() {
        for veredicto in Self.veredictosDeEntrada {
            veredictoDeDemostracion(veredicto.codigo, captura: veredicto.captura)
        }
    }

    /// «Sin permiso» y «Sesión vencida»: van al final de la prueba por si «Sesión vencida» saca a la persona de la app.
    func veredictosDeAviso() {
        cerrarHojasAbiertas()
        _ = irAPestana("Escanear")
        pausa(0.8)
        colaPorConfirmar()
        veredictoDeDemostracion("demo:sinpermiso", captura: "veredicto-sinpermiso")
        veredictoDeDemostracion("demo:vencida", captura: "veredicto-vencida")
        ocultarCampoDemo()
    }

    /// «6 por confirmar» (21-12-2026): una cola simulada de pases de demostración que el servidor todavía no cuenta (nada llega al
    /// servidor: son los de `demo:sinconfirmar`, solo del teléfono) y las tres pantallas donde se dice: Escanear, En vivo y Perfil.
    /// Los de las pruebas anteriores también cuentan, así que la cifra puede pasar de 6: lo que se mira es que diga «N por confirmar».
    func colaPorConfirmar() {
        for n in 1...5 {
            veredictoDeDemostracion("demo:sinconfirmar", captura: "cola-pase-\(n)")
        }
        ocultarCampoDemo()
        cerrarHojasAbiertas()
        _ = irAPestana("Escanear")
        pausa(1)
        capturar("escanear-por-confirmar", nota: "chip «N por confirmar» tras una cola simulada de pases sin confirmar")
        if irAPestana("En vivo") {
            pausa(2)
            capturar("en-vivo-por-confirmar")
            capturarAlFinal("en-vivo-por-confirmar-abajo", maximo: 10, avisar: false)
            subirAlInicio(5)
        }
        if irAPestana("Perfil") {
            pausa(1)
            capturar("perfil-por-confirmar")
        }
        _ = irAPestana("Escanear")
        pausa(0.8)
    }

    // MARK: - Puerta v2 (20-12-2026): puerta, código a mano, deshacer y Marfil

    /// Los pasos nuevos de la Puerta v2, uno tras otro y cada uno solo si su pantalla existe: elegir mi puerta, código a mano,
    /// «Entrada marcada · Deshacer» (y deshacer de verdad, con el pase de demostración: nada llega al servidor), el historial con su
    /// botón de deshacer y el Perfil con «Mi puerta» y «Tema». `sufijo` distingue Noche («») de Marfil («-marfil»).
    /// NUNCA se manda un código escrito al servidor ni se admite a nadie: el botón «Validar entrada» no se toca.
    func puertaV2Capturas(sufijo: String = "") {
        cerrarHojasAbiertas()
        _ = irAPestana("Escanear")
        pausa(0.8)

        // P1 · Elegir mi puerta (con el modo `-BT_DEMO_PUERTAS` siempre hay tres puertas; con el API real, las que traiga).
        let chip = porId("puerta.puertas.chip")
        if chip.waitForExistence(timeout: 8), tocar(chip) {
            if porId("puerta.puertas.hoja").waitForExistence(timeout: 8) {
                pausa(0.8)
                capturar("elegir-puerta\(sufijo)")
                let filas = app.descendants(matching: .any).matching(
                    NSPredicate(format: "identifier BEGINSWITH %@", "puerta.puertas.fila."))
                if filas.firstMatch.waitForExistence(timeout: 4), tocar(filas.firstMatch) {
                    pausa(1)
                    capturar("puerta-elegida\(sufijo)")
                } else {
                    omitir("puerta-elegida\(sufijo): no se encontró ninguna fila de puerta")
                    cerrarHojasAbiertas()
                }
            } else {
                omitir("elegir-puerta\(sufijo): no se abrió la hoja «Elige tu puerta»")
                volcar("sin-hoja-puertas\(sufijo)")
                cerrarHojasAbiertas()
            }
        } else {
            omitir("elegir-puerta\(sufijo): no apareció el chip «mi puerta» (puerta.puertas.chip): ni el API ni el modo de demostración dieron dos puertas")
            volcar("sin-chip-puerta\(sufijo)")
        }

        // P3 · Código a mano: se escribe, se captura y se cancela. NO se envía.
        let abrirCodigo = porId("puerta.codigo.abrir")
        if abrirCodigo.waitForExistence(timeout: 6), tocar(abrirCodigo) {
            let campo = porId("puerta.codigo.campo")
            if campo.waitForExistence(timeout: 8) {
                pausa(1)
                escribir(campo, "BT-7K2M9")
                pausa(0.8)
                capturar("codigo-a-mano\(sufijo)")
                cerrarTeclado()
                let cancelar = porId("puerta.codigo.cancelar")
                if cancelar.exists && cancelar.tocable { _ = tocar(cancelar) } else { cerrarHojasAbiertas() }
                pausa(0.8)
            } else {
                omitir("codigo-a-mano\(sufijo): no se abrió la hoja «Código a mano»")
                volcar("sin-hoja-codigo\(sufijo)")
                cerrarHojasAbiertas()
            }
        } else {
            omitir("codigo-a-mano\(sufijo): no se encontró el botón «Código» (puerta.codigo.abrir)")
            volcar("sin-boton-codigo\(sufijo)")
        }

        // P4 · Un pase de demostración deja «Entrada marcada · Deshacer»; se captura, se deshace y se ve la fila deshecha.
        veredictoDeDemostracion("demo:pase", captura: "veredicto-pase-con-puerta\(sufijo)")
        ocultarCampoDemo()
        // El aviso lleva su propio identificador (`puerta.deshacer.barra`) y SwiftUI se lo pone también al botón: se busca por etiqueta.
        let deshacer = botonPorEtiqueta("Deshacer la entrada")
        if deshacer.waitForExistence(timeout: 4) {
            capturar("deshacer\(sufijo)")
            if tocar(deshacer) {
                pausa(1.2)
                capturar("deshacer-hecho\(sufijo)")
            }
        } else {
            omitir("deshacer\(sufijo): no apareció «Entrada marcada · Deshacer» tras el pase de demostración")
            volcar("sin-deshacer\(sufijo)")
        }
        historialParaCaptura("historial-deshecha\(sufijo)")

        // Otro pase: su fila del historial ofrece «Deshacer entrada» mientras pasan menos de 10 minutos.
        veredictoDeDemostracion("demo:pase", captura: "veredicto-pase-otro\(sufijo)")
        ocultarCampoDemo()
        historialParaCaptura("historial-con-deshacer\(sufijo)", exigeDeshacer: true)

        // El Perfil trae «Mi puerta» y «Tema».
        if irAPestana("Perfil") {
            pausa(1)
            capturar("perfil-puerta-v2\(sufijo)")
            // «Mi puerta» y «Tema» están más abajo: se baja hasta verlos y se captura ese tramo.
            let tema = porEtiqueta("Pantalla", exacto: true)
            for _ in 0..<6 {
                if tema.exists && tema.tocable { break }
                deslizarAbajo(0.4)
                pausa(0.5)
            }
            if tema.exists {
                capturar("perfil-puerta-tema\(sufijo)")
            } else {
                omitir("perfil-puerta-tema\(sufijo): no apareció el grupo «Pantalla» (Tema) del Perfil")
            }
        }
        _ = irAPestana("Escanear")
        pausa(0.8)
    }

    /// Abre el historial (hoja en teléfono; columna en iPad), lo captura y lo cierra.
    func historialParaCaptura(_ nombre: String, exigeDeshacer: Bool = false) {
        cerrarHojasAbiertas()
        if botonPorEtiqueta("Ver los últimos escaneos").exists {
            if tocarTexto("Ver los últimos escaneos") {
                if buscar([porEtiqueta("Últimos escaneos", exacto: true)], timeout: 8) != nil {
                    pausa(1)
                    capturar(nombre)
                    if exigeDeshacer {
                        // Se comprueba con la hoja abierta: «Deshacer entrada» vive en la fila del pase.
                        let enHistorial = app.descendants(matching: .any).matching(
                            NSPredicate(format: "identifier BEGINSWITH %@ OR label BEGINSWITH %@",
                                        "puerta.historial.deshacer.", "Deshacer la entrada"))
                        if !enHistorial.firstMatch.exists {
                            omitir("\(nombre): la fila del pase no ofreció «Deshacer entrada»")
                        }
                    }
                } else {
                    omitir("\(nombre): no se abrió la hoja «Últimos escaneos»")
                }
                cerrarHojasAbiertas()
            }
        } else if esIpad {
            capturar(nombre, nota: "iPad: columna «Esta sesión»")
        } else {
            omitir("\(nombre): no hay botón «Ver los últimos escaneos» (¿sin cámara en el teléfono vertical?)")
        }
    }

    /// La Puerta en Marfil: se relanza con `-apariencia claro` (solo vale para esa apertura: no cambia lo guardado en el simulador),
    /// se repiten los pasos nuevos y se vuelve a la apertura normal (Noche). Solo teléfono vertical, con letra normal o máxima.
    /// Tras relanzar la app el simulador no siempre conserva la sesión: si pide entrar se vuelve a entrar con la cuenta de la prueba
    /// (igual que `reabrirConRed`) y, si la app no recordó la función, se elige la de hoy. Devuelve si llegó al escáner.
    func esperarEscanerTrasReabrir() -> Bool {
        if porId("auth-entrar-correo").waitForExistence(timeout: 8) {
            if !entrar(rol: "scanner") { return false }
            pausa(2.5)
            despejarAlertas()
        }
        if esperarEscaner(timeout: 25) { return true }
        if tocarTexto("Función de hoy") { return esperarEscaner(timeout: 25) }
        return false
    }

    func puertaV2EnMarfil() {
        if esIpad || horizontal || (letraGrande && !letraMaxima) { return }
        app.terminate()
        app = XCUIApplication()
        var argumentos: [String] = ["-AppleLanguages", "(es-MX)", "-AppleLocale", "es_MX", "-apariencia", "claro"]
        if letraMaxima {
            argumentos += ["-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"]
        }
        argumentos += ["-BT_DEMO_PUERTA_CAMPO", "1", "-BT_VEREDICTO_FIJO", "1", "-BT_DEMO_PUERTAS", "1"]
        app.launchArguments = argumentos
        app.launchEnvironment["TZ"] = "America/Mexico_City"
        app.launch()
        guard app.wait(for: .runningForeground, timeout: 40) else {
            omitir("marfil: la app no llegó a primer plano")
            return
        }
        pausa(2)
        despejarAlertas()
        if esperarEscanerTrasReabrir() {
            pausa(1.5)
            capturar("escanear-marfil")
            puertaV2Capturas(sufijo: "-marfil")
            veredictoDeDemostracion("demo:yaentro", captura: "veredicto-yaentro-marfil")
            ocultarCampoDemo()
        } else {
            omitir("marfil: tras relanzar no apareció el escáner (¿la app no recordó la función?)")
            volcar("sin-escaner-marfil")
        }
        // De vuelta a la apertura normal (Noche), con la misma sesión.
        app.terminate()
        lanzar("scanner", conservarSesion: true)
        if !esperarEscanerTrasReabrir() {
            omitir("marfil: tras volver a Noche no apareció el escáner")
            volcar("sin-escaner-tras-marfil")
        }
        pausa(1)
    }

    // MARK: - Mapa: asientos por barrido

    /// Número de fichas «Quitar Fila…» (uno por asiento elegido) en la ficha del evento.
    func asientosElegidosAhora() -> Int {
        return app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "Quitar Fila")).count
    }

    /// Último recurso para elegir dos asientos cuando los toques fijos de `flujoDelMapa` no cayeron en ninguno (cámara acercada a la
    /// zona, pero con otra separación entre asientos por la disposición nueva del mapa). Recorre en cuadrícula una franja alrededor del
    /// centro del plano; tras cada toque cuenta las fichas «Quitar Fila…»: si bajó, el toque deseleccionó un asiento y se repite
    /// ese mismo punto; se detiene con dos asientos elegidos. Devuelve cuántos quedaron.
    func barridoDeAsientos(_ mapa: XCUIElement) -> Int {
        guard mapa.exists else { return 0 }
        var elegidos = asientosElegidosAhora()
        var puntos: [(Double, Double)] = []
        for dy in [0.0, 14.0, -14.0, 28.0, -28.0, 42.0, -42.0] {
            for dx in [-8.0, 8.0, -24.0, 24.0, -40.0, 40.0, -56.0, 56.0, -72.0, 72.0] {
                puntos.append((dx, dy))
            }
        }
        for (dx, dy) in puntos where elegidos < 2 {
            let coordenada = puntoDesdeElCentro(mapa, dx: dx, dy: dy)
            // Un punto en el pie de compra (total o «Comprar») no es un asiento.
            if coordenada.screenPoint.y > techoDelPieDeCompra() { continue }
            if coordenada.screenPoint.y < 90 { continue }
            let antes = elegidos
            coordenada.tap()
            pausa(0.8)
            if cerrarDesglose() { continue }
            elegidos = asientosElegidosAhora()
            if elegidos < antes {
                // Se quitó un asiento ya elegido: se vuelve a tocar el mismo punto.
                coordenada.tap()
                pausa(0.8)
                if cerrarDesglose() { continue }
                elegidos = asientosElegidosAhora()
            }
        }
        if elegidos == 0 {
            volcar("barrido-sin-asientos")
        }
        return elegidos
    }
}
