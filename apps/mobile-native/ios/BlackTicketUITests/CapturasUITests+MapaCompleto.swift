import XCTest

// Capturas del mapa a pantalla completa (la hoja de tres alturas debajo del plano): reposo, media altura con la tarjeta de la zona
// y arriba con la lista de zonas. Corre al final del flujo del 3D, con la ficha de «Gala en el Foro» abierta y el plano a la vista.

extension CapturasUITests {

    /// «Rodeo de Prueba» (solo semilla de CI): el plano de un recinto por zonas, entero y acercado.
    func planoPorZonas() {
        capturar("rodeo-ficha")
        // En la ficha el plano es una miniatura que abre el mapa completo: ahí es donde se ve y se acerca.
        guard abrirMapaCompleto(con: porId("comprar-elige-zona"), nombre: "rodeo-plano") else { return }
        defer { salirDelMapaCompleto() }
        let plano = botonPorEtiqueta("Plano")
        if plano.exists, plano.tocable {
            tocarVisible(plano)
            pausa(1.5)
        }
        guard elementoDelMapa().waitForExistence(timeout: 30) else {
            omitir("rodeo-plano: el plano no quedó a la vista")
            volcar("sin-plano-rodeo")
            return
        }
        pausa(1)
        capturar("rodeo-plano", nota: "un cuadrito por lugar, «Pista» sobre tierra y el nombre de cada anillo dentro de él")
        let acercar = botonPorEtiqueta("Acercar el mapa")
        if acercar.exists, acercar.tocable {
            acercar.tap()
            pausa(1.5)
            capturar("rodeo-plano-cerca")
        } else {
            omitir("rodeo-plano-cerca: no se vio «Acercar el mapa»")
        }
    }

    func flujoDelMapaCompleto() {
        let abrir = app.buttons["mapa.completo.abrir"]
        let porTexto = botonPorEtiqueta("Ver el mapa en pantalla completa")
        _ = desplazarHasta(abrir.exists ? abrir : porTexto, maximo: 10)
        let boton = abrir.exists ? abrir : porTexto
        guard buscar([boton], timeout: 6) != nil, boton.tocable else {
            omitir("mapa-completo: la ficha no ofreció «Ver el mapa en pantalla completa» (el plano no cargó o no es teléfono vertical)")
            volcar("sin-mapa-completo")
            return
        }
        boton.tap()

        // La hoja entra medio segundo después de que la pantalla abre.
        let cerrar = app.buttons["mapa.completo.cerrar"]
        guard buscar([cerrar], timeout: 10) != nil else {
            omitir("mapa-completo: la pantalla completa no abrió")
            volcar("sin-pantalla-completa")
            return
        }
        pausa(3)
        capturar("mapa-completo", nota: "mapa a pantalla completa con la hoja a media altura: tarjeta de la zona, precios y barra de compra")

        // Un toque en el plano (arriba de la hoja) elige una zona y la hoja muestra su tarjeta.
        let ventana = app.windows.firstMatch.frame
        let punto = app.coordinate(withNormalizedOffset: .zero)
            .withOffset(CGVector(dx: ventana.width * 0.45, dy: ventana.height * 0.30))
        punto.tap()
        pausa(1.5)
        capturar("mapa-completo-zona", nota: "tras tocar el plano: la zona elegida y su tarjeta")

        // Arriba: la lista de zonas. Se sube con el asa de la hoja.
        let asa = app.descendants(matching: .any).matching(identifier: "mapa.completo.hoja").firstMatch
        if asa.exists && asa.frame.height > 0 {
            let inicio = app.coordinate(withNormalizedOffset: .zero)
                .withOffset(CGVector(dx: ventana.width * 0.5, dy: asa.frame.minY + 12))
            let fin = app.coordinate(withNormalizedOffset: .zero)
                .withOffset(CGVector(dx: ventana.width * 0.5, dy: ventana.height * 0.12))
            inicio.press(forDuration: 0.1, thenDragTo: fin)
            pausa(1.2)
            capturar("mapa-completo-lista", nota: "la hoja arriba: la lista de zonas con el precio de cada una")
        } else {
            omitir("mapa-completo-lista: no se encontró la hoja para subirla")
        }

        // Volver a la ficha.
        if cerrar.exists && cerrar.tocable {
            cerrar.tap()
            pausa(1)
        } else {
            // La hoja alta tapa «Cerrar»: se baja y se vuelve a intentar.
            let ventana2 = app.windows.firstMatch.frame
            let desde = app.coordinate(withNormalizedOffset: .zero)
                .withOffset(CGVector(dx: ventana2.width * 0.5, dy: ventana2.height * 0.12))
            let hasta = app.coordinate(withNormalizedOffset: .zero)
                .withOffset(CGVector(dx: ventana2.width * 0.5, dy: ventana2.height * 0.80))
            desde.press(forDuration: 0.1, thenDragTo: hasta)
            pausa(1)
            if cerrar.exists && cerrar.tocable { cerrar.tap(); pausa(1) }
        }
    }
}
