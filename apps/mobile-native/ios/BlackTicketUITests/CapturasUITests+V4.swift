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
        v4VariasFechas()
        cerrarHojasAbiertas()
        v4Buscar()
        v4BoletosYBoleto()
        v4Perfil()
        v4ReventaTransferenciasYAbonos()
    }

    /// Transferencias (66), Reventa (62 a 64 y 70 a 74) y Abonos (60 y 61): las pantallas con su lista y las hojas de comprar y de poner en
    /// venta. Solo se miran: «Pagar», «Poner en venta», «Quitar anuncio» y «Pagar $…» de los abonos no se tocan nunca.
    private func v4ReventaTransferenciasYAbonos() {
        capturarFilaDelPerfil("Transferencias", nombre: "v4-transferencias")
        reventaDesdeBoletos()
        v4HojasDeReventa()
        flujoDeAbonos()
        flujoDeMembresia()
        _ = irAPestana("Inicio")
    }

    /// La hoja de comprar de un anuncio y la de poner un boleto en venta: se abren y se cierran sin confirmar nada.
    private func v4HojasDeReventa() {
        guard irAPestana("Boletos") else {
            omitir("v4-reventa-hojas: no se encontró la pestaña Boletos")
            return
        }
        pausa(1.2)
        let entrada = botonPorEtiqueta("Reventa de boletos")
        guard entrada.waitForExistence(timeout: 6), entrada.tocable, tocar(entrada) else {
            omitir("v4-reventa-hojas: la pestaña Boletos no trae «Reventa de boletos»")
            return
        }
        guard buscar([botonPorEtiqueta("Mis ventas")], timeout: 15) != nil else {
            omitir("v4-reventa-hojas: el botón no abrió Reventa")
            volver()
            return
        }
        pausa(2)
        let anuncio = app.buttons.matching(NSPredicate(format: "label CONTAINS[c] %@", "Reventa oficial")).firstMatch
        if anuncio.waitForExistence(timeout: 5), anuncio.tocable {
            tocarVisible(anuncio)
            pausa(2)
            capturar("v4-reventa-comprar-hoja", nota: "hoja del boleto de reventa: total a pagar, garantías y «Pagar» (no se toca)")
            cerrarHojasAbiertas(maximo: 1)
            pausa(1)
        } else {
            omitir("v4-reventa-comprar-hoja: no hay anuncios de reventa en la cuenta de prueba")
        }
        let vender = botonPorEtiqueta("Vender")
        if vender.waitForExistence(timeout: 4), vender.tocable {
            tocarVisible(vender)
            pausa(2)
            let poner = botonPorEtiqueta("Poner en venta")
            if poner.waitForExistence(timeout: 5), poner.tocable {
                tocarVisible(poner)
                pausa(1.8)
                capturar("v4-reventa-poner-en-venta", nota: "hoja de poner en venta: aviso, precio y «Poner en venta» (no se toca)")
                cerrarHojasAbiertas(maximo: 1)
                pausa(1)
            } else {
                omitir("v4-reventa-poner-en-venta: la cuenta de prueba no trae boletos que se puedan vender")
            }
        }
        volver()
        pausa(1)
    }

    /// Perfil (maquetas 13 y 14): la cabecera negra con el avatar y las cifras, Compras, y más abajo Mi cuenta, Ayuda, Legal y las dos salidas.
    /// Solo se mira; no se cierra la sesión ni se elimina la cuenta.
    private func v4Perfil() {
        guard irAPestana("Perfil") else {
            omitir("v4-perfil: no se encontró la pestaña Perfil")
            return
        }
        pausa(2)
        capturar("v4-perfil", nota: "iniciales, nombre y los accesos en tarjetas con su ícono")
        desplazar(1)
        capturarSiCambio("v4-perfil-medio", motivo: "el perfil cabe en una pantalla")
        capturarAlFinal("v4-perfil-abajo", maximo: 8)
        subirAlInicio(2)
        _ = irAPestana("Inicio")
    }

    /// Boletos (maqueta 12) y el boleto (maqueta 06): la lista con sus tarjetas, el QR con su anillo, el segundo boleto si hay, los datos de
    /// apoyo y el menú «Más». Solo se mira; no se transfiere ni se pone nada en reventa.
    private func v4BoletosYBoleto() {
        guard irAPestana("Boletos") else {
            omitir("v4-boletos: no se encontró la pestaña Boletos")
            return
        }
        pausa(2.5)
        capturar("v4-boletos", nota: "Próximos y Pasados con sus tarjetas, «Reventa» y «¿Compraste sin cuenta?»")
        desplazar(1)
        capturarSiCambio("v4-boletos-abajo", motivo: "Boletos cabe en una pantalla")
        subirAlInicio()
        let pasados = app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "Pasados")).firstMatch
        if pasados.waitForExistence(timeout: 4) {
            pasados.tap()
            pausa(1)
            capturar("v4-boletos-pasados", nota: "Los eventos que ya pasaron, en tarjetas chicas")
            app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "Próximos")).firstMatch.tap()
            pausa(1)
        }
        let titulos: [String] = ["Concierto de Prueba", "Noche Indie", "Gala en el Foro", "Stand-up", "Festival de Verano", "Función de hoy"]
        guard abrirBoleto(titulos) else {
            omitir("v4-boleto: no se abrió el detalle de ningún boleto de la cuenta de prueba")
            volcar("sin-boleto-v4")
            _ = irAPestana("Inicio")
            return
        }
        pausa(2)
        capturar("v4-boleto", nota: "tarjeta negra con el QR en su placa y el anillo dorado, «Listo para entrar», zona/fila/asiento, titular y las acciones")
        // El carrusel: un segundo boleto (si el evento trae más de uno).
        let ventana = app.windows.firstMatch
        let desde = ventana.coordinate(withNormalizedOffset: CGVector(dx: 0.86, dy: 0.42))
        let hasta = ventana.coordinate(withNormalizedOffset: CGVector(dx: 0.10, dy: 0.42))
        desde.press(forDuration: 0.05, thenDragTo: hasta)
        pausa(1.2)
        capturarSiCambio("v4-boleto-2", motivo: "este evento trae un solo boleto (no hay segundo que deslizar)")
        desplazar(1)
        capturarSiCambio("v4-boleto-abajo", motivo: "el boleto cabe en una pantalla")
        subirAlInicio(2)
        let mas = botonPorEtiqueta("Más acciones del boleto")
        if mas.exists, mas.tocable, mas.isEnabled {
            mas.tap()
            pausa(1.2)
            capturar("v4-boleto-mas", nota: "«Más»: repartir, calendario, reenviar y PDF")
            ventana.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.06)).tap()
            pausa(0.8)
        } else {
            omitir("v4-boleto-mas: el menú «Más» no estaba a la vista o estaba apagado")
        }
        volver()
        pausa(1)
        _ = irAPestana("Inicio")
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

    /// «Jazz en vivo» (solo semilla de CI, tres fechas): «Elige tu fecha» en la ficha y la ficha de otra fecha al tocarla.
    private func v4VariasFechas() {
        guard irAPestana("Buscar"), buscarEnComprador("jazz"), tocarTexto("Jazz en vivo", espera: 8) else {
            omitir("v4-evento-fechas: no se pudo abrir «Jazz en vivo» desde Buscar")
            volcar("sin-jazz-v4")
            return
        }
        pausa(3)
        let titulo = app.staticTexts["Elige tu fecha"]
        guard desplazarHasta(titulo, maximo: 6) else {
            omitir("v4-evento-fechas: la ficha no trae «Elige tu fecha»")
            volcar("sin-fechas-v4")
            volver()
            return
        }
        pausa(1)
        capturar("v4-evento-fechas", nota: "Elige tu fecha: la actual con contorno, las otras con su recinto y marca")
        let ultima = app.buttons.matching(NSPredicate(format: "label CONTAINS[c] %@", "Última fecha")).firstMatch
        // La tercera tarjeta queda fuera, a la derecha (la fila corre hasta la orilla): se desliza la fila antes de tocarla.
        let actual = app.descendants(matching: .any)
            .matching(NSPredicate(format: "label BEGINSWITH %@", "Fecha que estás viendo")).firstMatch
        // `isHittable` truena con una tarjeta del todo fuera de la pantalla: se mira su marco contra el de la ventana.
        let ventana: CGRect = app.windows.firstMatch.frame
        let aLaVista: () -> Bool = { ultima.exists && ventana.contains(CGPoint(x: ultima.frame.midX, y: ultima.frame.midY)) }
        if ultima.waitForExistence(timeout: 5), !aLaVista(), actual.exists {
            actual.swipeLeft()
            pausa(1)
        }
        if aLaVista() {
            ultima.tap()
            pausa(3)
            if desplazarHasta(app.staticTexts["Elige tu fecha"], maximo: 6) {
                pausa(1)
                capturar("v4-evento-fechas-otra", nota: "la ficha de la última fecha, con esa marcada")
            } else {
                omitir("v4-evento-fechas-otra: la ficha de la otra fecha no trae «Elige tu fecha»")
            }
            volver()
            pausa(1)
        } else {
            omitir("v4-evento-fechas-otra: la tarjeta «Última fecha» no quedó a la vista para tocarla")
        }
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
        // El recinto («Elige tu lugar») queda bajo el arte: se baja hasta que su título quede arriba y el recinto y su leyenda a la vista.
        v4LlevarElRecintoArriba()
        let visor = app.descendants(matching: .any)
            .matching(NSPredicate(format: "label BEGINSWITH %@", "Recinto en 3D")).firstMatch
        let hayVisor: Bool = buscar([visor], timeout: 45) != nil
        if hayVisor {
            traerLienzoALaVista(visor)
            v4LlevarElRecintoArriba()
            let nota = esperarLienzoDibujado(visor, nombre: "v4-evento-recinto")
            capturar("v4-evento-recinto", nota: "Elige tu lugar con el 3D y la leyenda; \(nota)")
        } else {
            omitir("v4-evento-recinto: el 3D no apareció en 45 s (¿sin WebGL en el simulador?); se captura lo que haya")
            capturar("v4-evento-recinto", nota: "Elige tu lugar sin 3D (silueta del recinto)")
        }
        v4RecintoEnPlano()
        capturarAlFinal("v4-evento-abajo", maximo: 10)

        v4CerrarYReabrirElMapa(visor: visor, habiaVisor: hayVisor)
        volver()
    }

    /// Lleva el título «Elige tu lugar» a la parte de arriba de la pantalla (justo bajo la franja de la ficha) sin pasarse: así la captura
    /// enseña el recinto, el selector «Plano | 3D» y la leyenda, y no la portada otra vez ni una franja tapada por la barra de compra.
    private func v4LlevarElRecintoArriba() {
        let alto: CGFloat = app.windows.firstMatch.frame.height
        let exacto = app.staticTexts.matching(NSPredicate(format: "label == %@", "Elige tu lugar")).firstMatch
        let titulo: XCUIElement = exacto.exists ? exacto : porEtiqueta("Elige tu lugar")
        for _ in 0..<12 {
            guard titulo.exists else {
                deslizarArriba(0.4)
                pausa(0.8)
                continue
            }
            let y: CGFloat = titulo.frame.minY
            if y >= alto * 0.13 && y <= alto * 0.27 { return }
            if y > alto * 0.27 {
                deslizarArriba(min(0.5, max(0.10, (y - alto * 0.19) / alto)))
            } else {
                deslizarAbajo(min(0.4, max(0.10, (alto * 0.19 - y) / alto)))
            }
            pausa(0.8)
        }
    }

    /// El mismo recinto en «Plano» (2D) dentro de la ficha, y de vuelta a «3D» para lo que sigue.
    private func v4RecintoEnPlano() {
        let plano = botonPorEtiqueta("Plano")
        guard plano.exists, plano.tocable else {
            omitir("v4-evento-plano: no se encontró el segmento «Plano» de la ficha")
            return
        }
        tocarVisible(plano)
        pausa(2.5)
        capturar("v4-evento-plano", nota: "Elige tu lugar en «Plano» (2D): el plano real del recinto con la leyenda de zonas")
        let tres = botonPorEtiqueta("3D")
        if tres.exists, tres.tocable {
            tocarVisible(tres)
            pausa(2)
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
        capturar("v4-mapa-completo", nota: "el mapa a pantalla completa en 3D: la hoja abre en su altura baja y el botón dice «Elige una zona» (apagado)")
        if cerrar.tocable {
            cerrar.tap()
        } else {
            omitir("v4-mapa-completo: el botón de cerrar no estaba tocable")
            return
        }
        // La ficha arma otra vez su 3D cuando la pantalla completa ya se fue: se espera a que dibuje (hasta 45 s).
        pausa(2)
        let falla = porEtiqueta("El 3D no se dibujó bien")
        v4LlevarElRecintoArriba()
        let volvio: Bool = buscar([visor], timeout: 45) != nil
        if volvio {
            traerLienzoALaVista(visor)
            v4LlevarElRecintoArriba()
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
        v4ZonaYButacaElegidas()
    }

    /// El mapa a pantalla completa en «Plano», una zona elegida y butacas elegidas; luego la ficha con lo elegido (la barra trae el total).
    /// Solo se llena la selección del teléfono: nada se aparta ni se compra.
    private func v4ZonaYButacaElegidas() {
        let abrir = app.buttons["mapa.completo.abrir"]
        subirAlInicio(3)
        _ = desplazarHasta(abrir, maximo: 8)
        guard abrir.exists, abrir.tocable else {
            omitir("v4-mapa-asiento-elegido: la ficha no ofreció «Mapa completo»")
            return
        }
        abrir.tap()
        guard buscar([app.buttons["mapa.completo.cerrar"]], timeout: 12) != nil else {
            omitir("v4-mapa-asiento-elegido: la pantalla completa no abrió")
            volcar("sin-pantalla-completa-v4-asientos")
            return
        }
        pausa(3)
        let elegidos: Int = elegirAsientosEnElMapaCompleto()
        if elegidos >= 1 {
            pausa(1)
            capturar("v4-mapa-asiento-elegido", nota: "\(elegidos) butaca(s) elegida(s): la hoja trae «Tus asientos» y el total")
        } else {
            omitir("v4-mapa-asiento-elegido: ningún toque eligió una butaca")
        }
        salirDelMapaCompleto()
        pausa(2)
        if elegidos >= 1 {
            v4LlevarElRecintoArriba()
            pausa(1)
            capturar("v4-evento-con-asientos", nota: "la ficha con las butacas elegidas: el plano las marca y la barra de abajo trae el total")
        }
    }
}
