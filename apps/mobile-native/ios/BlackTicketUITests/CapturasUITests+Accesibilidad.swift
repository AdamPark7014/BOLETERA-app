import UIKit
import XCTest

/// RONDA 7 · Accesibilidad: LETRA MÁXIMA (`UICTContentSizeCategoryAccessibilityXXXL`, BT_LETRA_GRANDE=2) en las pantallas clave de
/// cada perfil, y una pasada corta con MOVIMIENTO REDUCIDO.
///
/// Las pruebas `testMaxima*` corren en la variante `letra-maxima` (capturas `<perfil>-<pantalla>-<aparato>-letra-maxima.png`). Las
/// de Auth y Puerta reutilizan el recorrido completo (`testAuth`, `testPuerta`); las demás, un recorrido corto de lo importante
/// (la letra máxima rompe lo que la letra grande aún aguanta, y cada pantalla clave debe verse sola, sin cortes ni encimados).
extension CapturasUITests {

    // MARK: - Letra máxima

    @objc func testMaximaAuth() {
        do { try testAuth() } catch { XCTFail("testAuth lanzó \(error)") }
    }

    @objc func testMaximaComprador() {
        guard iniciar(rol: "comprador") else { return }
        capturar("inicio")
        capturarAlFinal("inicio-final", maximo: 8)
        subirAlInicio()

        // Evento CON mapa: ficha, mapa completo, zona elegida, acercado, asientos elegidos y resumen.
        if irAPestana("Buscar") {
            if buscarEnComprador("gala") {
                if tocarTexto("Gala en el Foro", espera: 8) {
                    pausa(2.5)
                    flujoDelMapa()
                    volver()
                } else {
                    omitir("mapa: la búsqueda «gala» no mostró «Gala en el Foro»")
                    volcar("sin-gala")
                }
            } else {
                omitir("mapa: no se pudo escribir «gala» en el buscador")
            }
            cerrarTeclado()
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
        perfilYCierreDeSesion()
    }

    @objc func testMaximaAdmin() {
        guard iniciar(rol: "admin") else { return }
        capturar("hoy")
        capturarAlFinal("hoy-final", maximo: 8)
        subirAlInicio()

        if irAPestana("Eventos") {
            capturar("eventos")
            let candidatos = ["Gala en el Foro", "Concierto de Prueba", "Noche Indie", "Función de hoy", "Festival de Verano"]
            if abrirFichaDeEvento(candidatos) {
                capturar("evento-detalle")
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
        if irAPestana("Órdenes") || irAPestana("Ordenes") {
            capturar("ordenes")
            if let campo = campoDeBusqueda(), campo.exists {
                tocar(campo)
                pausa(1.2)
                escribir(campo, "prueba\n")
                pausa(3.5)
                cerrarTeclado()
                capturar("ordenes-resultados")
            }
        } else {
            omitir("ordenes: no se encontró la pestaña Órdenes")
        }
        perfilYCierreDeSesion()
    }

    @objc func testMaximaPromotor() {
        guard iniciar(rol: "promotor") else { return }
        capturar("ventas")
        promotorVentasPorTipo()
        capturarAlFinal("ventas-final", maximo: 10)
        subirAlInicio(6)
        if irAPestana("Entradas") {
            pausa(1.5)
            capturar("entradas")
            capturarAlFinal("entradas-final", maximo: 8)
            subirAlInicio(6)
        } else {
            omitir("entradas: la barra no trae Entradas")
        }
        perfilYCierreDeSesion()
    }

    @objc func testMaximaTaquilla() {
        guard iniciar(rol: "taquilla") else { return }
        abrirCajaOSeguirTurno()
        capturar("vender-inicio")
        if tocarTextoConDesplazamiento("Quedan", intentos: 3) {
            pausa(1.5)
            capturar("vender-zona")
            if abrirHojaDeCobro(metodo: "Efectivo") {
                capturar("cobro-efectivo-hoja")
                cancelarHojaDeCobro()
            } else {
                omitir("cobro-efectivo-hoja: no se abrió la hoja de cobro")
                volcar("sin-cobro-efectivo")
            }
            // Las ventas que pida el script (efectivo exacto y con cambio): la pantalla de éxito con la letra máxima.
            ventasDeTaquilla()
        } else {
            omitir("vender-zona: no se encontró ninguna zona con lugares libres")
            volcar("sin-zona")
        }
        cerrarHojasAbiertas()
        if irAPestana("Corte") {
            pausa(1.5)
            capturar("corte")
        } else {
            omitir("corte: no se encontró la pestaña Corte")
        }
        perfilYCierreDeSesion()
    }

    @objc func testMaximaPuerta() {
        // Escanear, Salida, todos los veredictos, En vivo, Historial y Buscar (el recorrido completo de la puerta).
        do { try testPuerta() } catch { XCTFail("testPuerta lanzó \(error)") }
    }

    // MARK: - Movimiento reducido

    /// «Reducir movimiento» encendido en el simulador (lo hace `capturas-ios.sh` antes de esta variante): Entrar, Crear cuenta, Inicio y
    /// el mapa del recinto. La prueba lee `UIAccessibility.isReduceMotionEnabled` y lo anota: si el simulador no lo tomó, lo dice
    /// en el resumen en vez de dar por buenas unas capturas que no lo prueban.
    @objc func testMovimientoReducido() {
        sufijoResumen = "-movimiento"
        let activo: Bool = UIAccessibility.isReduceMotionEnabled
        capturadas.append("movimiento-reducido: UIAccessibility.isReduceMotionEnabled = \(activo) (BT_MOVIMIENTO_REDUCIDO=\(movimientoReducido ? "1" : "0"))")
        if !activo {
            omitir("movimiento-reducido: el simulador NO tiene «Reducir movimiento» activo (isReduceMotionEnabled = false); las capturas de esta variante no prueban el modo")
        }

        // Auth: Entrar y Crear cuenta paso 1.
        lanzar("auth")
        if buscar([app.textFields.firstMatch], timeout: 40) != nil {
            capturar("entrar-vacio")
            if tocarIdOTexto("auth-entrar-crear-cuenta", "Crea tu cuenta") {
                if buscar([porId("auth-registro-continuar")], timeout: 12) != nil {
                    pausa(1)
                    capturar("crear-cuenta-paso1")
                } else {
                    omitir("crear-cuenta-paso1: no se abrió el registro")
                }
            } else {
                omitir("crear-cuenta-paso1: no se encontró «Crea tu cuenta»")
            }
        } else {
            omitir("entrar-vacio: no apareció la pantalla Entrar")
            volcar("sin-entrar-movimiento")
        }

        // Comprador: Inicio y el mapa (donde la app anima el acercamiento).
        guard iniciar(rol: "comprador") else { return }
        capturar("inicio")
        if irAPestana("Buscar"), buscarEnComprador("gala") {
            if tocarTexto("Gala en el Foro", espera: 8) {
                pausa(2.5)
                flujoDelMapa()
                volver()
            } else {
                omitir("mapa: la búsqueda «gala» no mostró «Gala en el Foro»")
            }
            cerrarTeclado()
        } else {
            omitir("mapa: no se pudo buscar «gala»")
        }
    }
}
