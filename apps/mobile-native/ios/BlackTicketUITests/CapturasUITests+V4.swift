import XCTest

// Capturas del sistema v4 del comprador (Inicio y Evento primero): una pasada corta, sin la compra ni las cuentas, para ver rápido la
// pantalla nueva en Noche y en Marfil. Perfil `v4` (`-f perfiles=v4`). Solo se MIRA y se cierra; nunca se compra.
//
// Además comprueba el defecto de función más serio de la ficha: tras CERRAR el mapa a pantalla completa, el 3D de la ficha tiene que
// volver a dibujarse (antes salía «El 3D no se dibujó bien en este teléfono»). El resultado queda anotado en el resumen de la corrida.

extension CapturasUITests {

    func testV4() throws {
        guard iniciar(rol: "comprador") else { return }
        pausa(2.5)
        capturar("v4-inicio")
        desplazar(1)
        capturarSiCambio("v4-inicio-desplazado", motivo: "Inicio cabe entero en esta pantalla: bajar no cambió nada")
        capturarAlFinal("v4-inicio-final", maximo: 8)
        subirAlInicio()

        v4InicioConBoleto()
        v4EventoSinMapa()
        cerrarHojasAbiertas()
        v4EventoConMapa()
        cerrarHojasAbiertas()
        v4Buscar()
    }

    /// Buscar (maquetas 10 y 11): el reposo (recientes, populares, categorías y frases de prueba), los resultados de una palabra y lo que la
    /// búsqueda entiende de una frase («Lo que entendí» con sus chips). Solo se busca; nada se compra.
    private func v4Buscar() {
        guard irAPestana("Buscar") else {
            omitir("v4-buscar: no se encontró la pestaña Buscar")
            return
        }
        pausa(1.5)
        capturar("v4-buscar", nota: "reposo: pista, recientes, populares, categorías y frases de prueba")
        desplazar(1)
        capturarSiCambio("v4-buscar-abajo", motivo: "Buscar cabe entero en esta pantalla")
        subirAlInicio()
        guard buscarEnComprador("indie") else {
            omitir("v4-buscar-resultados: no se encontró el campo de búsqueda")
            return
        }
        pausa(2.5)
        capturar("v4-buscar-resultados", nota: "tarjetas con cartel, categoría, cuándo, dónde y precio")
        desplazar(1)
        capturarSiCambio("v4-buscar-resultados-abajo", motivo: "los resultados caben en una pantalla")
        subirAlInicio()
        cerrarTeclado()
        if buscarEnComprador("concierto barato menos de 1000") {
            if buscar([porEtiqueta("Lo que entendí")], timeout: 12) != nil {
                pausa(1)
                capturar("v4-buscar-entendido", nota: "Filtros y los chips de lo que la búsqueda entendió, con su ×")
            } else {
                omitir("v4-buscar-entendido: la frase «concierto barato menos de 1000» no mostró «Lo que entendí»")
                volcar("sin-chips-v4")
            }
            cerrarTeclado()
        }
        // El buscador queda limpio y se regresa a Inicio.
        _ = buscarEnComprador("")
        cerrarTeclado()
        _ = irAPestana("Inicio")
    }

    /// Inicio con boleto (pantalla 47): la tarjeta con la cuenta regresiva y «Abrir QR», y a dónde lleva «Abrir QR» (directo al QR del primer
    /// boleto, sin pasar por la lista). Si la cuenta de prueba no tiene un boleto próximo, el Inicio sigue siendo la cartelera y se anota.
    private func v4InicioConBoleto() {
        let abrirQR = app.buttons["inicio.abrir-qr"]
        subirAlInicio(3)
        _ = desplazarHasta(abrirQR, maximo: 3)
        guard abrirQR.waitForExistence(timeout: 4) else {
            omitir("v4-inicio-con-boleto: la cuenta de prueba no tiene un boleto próximo (no salió «Abrir QR»); el Inicio quedó como cartelera")
            return
        }
        subirAlInicio(3)
        capturar("v4-inicio-con-boleto", nota: "tarjeta con foto, cuenta regresiva, Abrir QR y los accesos")
        _ = desplazarHasta(abrirQR, maximo: 3)
        guard abrirQR.tocable else {
            omitir("v4-inicio-abrir-qr: «Abrir QR» no estaba tocable")
            return
        }
        abrirQR.tap()
        pausa(3)
        capturar("v4-inicio-abrir-qr", nota: "«Abrir QR» llega directo al QR del primer boleto")
        volverAInicioDeComprador()
        pausa(1)
    }

    /// «Concierto de Prueba»: la ficha sin mapa del recinto (cartel, cuándo y dónde, lista de zonas).
    private func v4EventoSinMapa() {
        guard abrirEvento(["Concierto de Prueba", "Noche Indie", "Función de hoy", "Stand-up", "Festival de Verano"]) else {
            omitir("v4-evento-sin-mapa: no se abrió la ficha de ningún evento desde Inicio")
            volcar("sin-evento-v4")
            return
        }
        pausa(2)
        capturar("v4-evento-sin-mapa")
        desplazar(1)
        capturarSiCambio("v4-evento-sin-mapa-medio", motivo: "la ficha cabe en una pantalla")
        capturarAlFinal("v4-evento-sin-mapa-abajo", maximo: 10)
        volver()
    }

    /// «Gala en el Foro»: la ficha con el recinto en 3D, «Elige tu lugar», la leyenda de zonas y la barra de «Elegir lugares».
    private func v4EventoConMapa() {
        guard irAPestana("Buscar"), buscarEnComprador("gala"), tocarTexto("Gala en el Foro", espera: 8) else {
            omitir("v4-evento: no se pudo abrir «Gala en el Foro» desde Buscar")
            volcar("sin-gala-v4")
            return
        }
        pausa(3)
        capturar("v4-evento", nota: "la portada: arte, chips, título, cuándo y dónde")
        // El recinto («Elige tu lugar») queda bajo el arte: se baja hasta verlo.
        let elige = porEtiqueta("Elige tu lugar")
        _ = desplazarHasta(elige, maximo: 6)
        let visor = app.descendants(matching: .any)
            .matching(NSPredicate(format: "label BEGINSWITH %@", "Recinto en 3D")).firstMatch
        let hayVisor: Bool = buscar([visor], timeout: 45) != nil
        if hayVisor {
            traerLienzoALaVista(visor)
            v4SubirVisor(visor)
            let nota = esperarLienzoDibujado(visor, nombre: "v4-evento-recinto")
            capturar("v4-evento-recinto", nota: "Elige tu lugar con el 3D y la leyenda; \(nota)")
        } else {
            omitir("v4-evento-recinto: el 3D no apareció en 45 s (¿sin WebGL en el simulador?); se captura lo que haya")
            capturar("v4-evento-recinto", nota: "Elige tu lugar sin 3D (silueta del recinto)")
        }
        capturarAlFinal("v4-evento-abajo", maximo: 10)

        v4CerrarYReabrirElMapa(visor: visor, habiaVisor: hayVisor)
        volver()
    }

    /// Sube la ficha hasta que el 3D quede en la mitad de arriba de la pantalla, por encima de la barra flotante «Elegir lugares»: así la
    /// captura enseña el recinto entero y no solo una franja tapada por la barra.
    private func v4SubirVisor(_ visor: XCUIElement) {
        let alto: CGFloat = app.windows.firstMatch.frame.height
        for _ in 0..<5 {
            guard visor.exists, visor.frame.minY > alto * 0.40 else { return }
            deslizarArriba(0.3)
            pausa(0.7)
        }
    }

    /// DEFECTO 1: abrir el mapa completo, cerrarlo y comprobar que la ficha vuelve a dibujar el 3D.
    private func v4CerrarYReabrirElMapa(visor: XCUIElement, habiaVisor: Bool) {
        let abrir = app.buttons["mapa.completo.abrir"]
        subirAlInicio(3)
        _ = desplazarHasta(abrir, maximo: 8)
        guard abrir.exists, abrir.tocable else {
            omitir("v4-mapa-completo: la ficha no ofreció «Mapa completo»")
            volcar("sin-mapa-completo-v4")
            return
        }
        abrir.tap()
        let cerrar = app.buttons["mapa.completo.cerrar"]
        guard buscar([cerrar], timeout: 12) != nil else {
            omitir("v4-mapa-completo: la pantalla completa no abrió")
            volcar("sin-pantalla-completa-v4")
            return
        }
        pausa(4)
        capturar("v4-mapa-completo", nota: "el mapa a pantalla completa (se cierra enseguida)")
        if cerrar.tocable {
            cerrar.tap()
        } else {
            omitir("v4-mapa-completo: el botón de cerrar no estaba tocable")
            return
        }
        // La ficha arma otra vez su 3D cuando la pantalla completa ya se fue: se espera a que dibuje (hasta 45 s).
        pausa(2)
        let falla = porEtiqueta("El 3D no se dibujó bien")
        _ = desplazarHasta(porEtiqueta("Elige tu lugar"), maximo: 8)
        let volvio: Bool = buscar([visor], timeout: 45) != nil
        if volvio {
            traerLienzoALaVista(visor)
            v4SubirVisor(visor)
            let nota = esperarLienzoDibujado(visor, nombre: "v4-evento-tras-mapa")
            capturar("v4-evento-tras-mapa", nota: "tras cerrar el mapa completo; \(nota)")
        } else {
            capturar("v4-evento-tras-mapa", nota: "tras cerrar el mapa completo SIN visor 3D")
        }
        if falla.exists {
            omitir("DEFECTO 1 SIGUE: tras cerrar el mapa completo la ficha dice «El 3D no se dibujó bien en este teléfono»")
            volcar("defecto-1-3d-no-regresa")
        } else if habiaVisor && !volvio {
            omitir("DEFECTO 1 SIGUE: había 3D en la ficha y tras cerrar el mapa completo ya no hay visor ni aviso")
            volcar("defecto-1-3d-sin-visor")
        } else if habiaVisor {
            capturadas.append("(comprobado) tras cerrar el mapa completo la ficha volvió a dibujar el 3D")
        }
    }
}
