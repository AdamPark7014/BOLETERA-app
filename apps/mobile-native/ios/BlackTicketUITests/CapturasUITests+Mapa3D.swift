import XCTest

// Capturas del 3D dentro de la ficha del evento (M-3D): el selector «Plano · 3D», el visor, «Explorar en 3D», «Desde tu asiento»
// y la vuelta al plano. Corre al final de `flujoDelMapa()`, con la ficha de «Gala en el Foro» abierta (esa de la siembra de CI
// trae `seatMap.snapshotData`, así que el API de CI contesta `3d/events/:id/interactive`).
//
// La escena es una página web (WKWebView) con WebGL: en el simulador tarda y a veces no abre. Si no abre NO se inventa nada:
// queda anotado en el resumen y el volcado del árbol de accesibilidad en `debug/`.

extension CapturasUITests {

    /// El 3D de la ficha y, a continuación, el mapa a pantalla completa (otro archivo): los dos salen del mismo evento abierto.
    func flujoDelMapa3D() {
        flujoDelMapa3DSolo()
        flujoDelMapaCompleto()
    }

    private func flujoDelMapa3DSolo() {
        let tres = app.buttons.matching(NSPredicate(format: "label == %@", "3D")).firstMatch
        let plano = app.buttons.matching(NSPredicate(format: "label == %@", "Plano")).firstMatch

        // El selector vive justo encima del plano: se sube la ficha hasta verlo.
        _ = desplazarHasta(plano, maximo: 10)
        guard buscar([tres], timeout: 8) != nil, tres.tocable else {
            omitir("mapa-3d: la ficha no ofreció «Plano · 3D» (el evento no trae mapa 3D o el selector no quedó a la vista)")
            volcar("sin-selector-3d")
            return
        }
        capturar("mapa-3d-selector", nota: "«Plano · 3D» sobre el plano")

        // Plano → 3D. La página carga el mapa (hasta 6 MB) y arma la escena: se espera al visor, no un tiempo fijo.
        tres.tap()
        let visor = app.descendants(matching: .any)
            .matching(NSPredicate(format: "label BEGINSWITH %@", "Recinto en 3D")).firstMatch
        let esqueleto = porEtiqueta("Abriendo el recinto en 3D")
        guard buscar([visor], timeout: 45) != nil else {
            // Sin WebGL el visor se retira y la ficha vuelve al plano sin avisos: se anota para saber que pasó.
            omitir("mapa-3d: el visor no apareció en 45 s (¿sin WebGL en el simulador? la ficha vuelve al plano)")
            volcar("sin-visor-3d")
            return
        }
        let limite = Date().addingTimeInterval(30)
        while esqueleto.exists && Date() < limite { pausa(1) }
        pausa(6)   // deja que la escena dibuje el recinto
        _ = desplazarHasta(visor, maximo: 4)
        // Ronda 1: un lienzo negro no es una captura del 3D; se espera a que dibuje y la nota dice lo medido.
        let notaDelLienzo = esperarLienzoDibujado(visor, nombre: "mapa-3d")
        capturar("mapa-3d", nota: "vista general del recinto en 3D dentro de la ficha; \(notaDelLienzo)")

        // Dentro del scroll el visor no pelea con la página hasta que se toca «Explorar en 3D».
        let explorar = porEtiqueta("Explorar el recinto en 3D")
        if explorar.exists && explorar.tocable {
            explorar.tap()
            pausa(2.5)
            capturar("mapa-3d-explorando", nota: "controles del visor: capas, «Desde tu asiento» y recentrar")
        }

        // «Desde tu asiento»: con los asientos que se eligieron en el plano, la fila de arriba (o el visor) lo ofrece.
        let desde = botonPorEtiqueta("Ver el recinto desde tu asiento")
        let desdeVisor = botonPorEtiqueta("Desde tu asiento", exacto: false)
        if desde.exists && desde.tocable {
            desde.tap()
        } else if desdeVisor.exists && desdeVisor.tocable {
            desdeVisor.tap()
        } else {
            omitir("mapa-3d-desde-asiento: no había asientos elegidos (o «Desde tu asiento» no quedó a la vista)")
        }
        if desde.exists || desdeVisor.exists {
            pausa(5)
            let notaDesdeAsiento = esperarLienzoDibujado(visor, nombre: "mapa-3d-desde-asiento", maximo: 25)
            capturar("mapa-3d-desde-asiento", nota: "la vista desde la butaca elegida; \(notaDesdeAsiento)")
        }

        // 3D → Plano: el selector de arriba regresa al plano de siempre, con sus asientos elegidos.
        if plano.exists && plano.tocable || desplazarHasta(plano, maximo: 6) {
            plano.tap()
            pausa(2)
            capturar("mapa-3d-volver-plano", nota: "de vuelta en el plano, con lo elegido")
        } else {
            omitir("mapa-3d-volver-plano: «Plano» no quedó a la vista")
            volcar("sin-boton-plano")
        }
    }
}
