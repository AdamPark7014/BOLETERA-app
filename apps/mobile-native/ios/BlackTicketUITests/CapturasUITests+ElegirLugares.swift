import UIKit
import XCTest

// El flujo ACTUAL del comprador con el recinto en 3D de portada (sistema v2, teléfono vertical), que sustituye al de «Plano · 3D» y
// «Ver el mapa en pantalla completa» (`+Mapa3D.swift` y `+MapaCompleto.swift` quedan solo para cuando el 3D no abre y la ficha cae al plano):
//
//   1. La ficha ES el recinto en 3D (`ficha.explorar-3d` «Explorar en 3D»; abajo la pastilla «Elegir lugares», id `comprar-elige-zona`).
//   2. «Elegir lugares» abre el mapa a pantalla completa (`mapa.completo.cerrar`, hoja `mapa.completo.hoja`) con el 3D, y los chips
//      «Precio» y «Ocupación».
//   3. «Plano» → se toca la platea → «Elegir asientos» (la hoja baja y el plano se acerca) → se tocan asientos.
//   4. «3D» otra vez con el asiento elegido y «Desde tu asiento» (`mapa.completo.desde-asiento`): panel `desde-asiento.panel` con
//      `.anterior`, `.mirar-atras`, `.siguiente`, `.elegir` («Elegir este lugar»), `.listo` y `.vista-general`.
//   5. Se cierra, la ficha trae los asientos elegidos y se vuelve a abrir con «Explorar en 3D» para ver que siguen elegidos.
//
// Nada compra ni aparta: elegir asientos solo llena la selección del teléfono (los asientos se apartan al pulsar «Comprar», que aquí
// jamás se toca). Un lienzo 3D negro no cuenta como captura: se mide con `esperarLienzoDibujado`, sin contar la hoja de abajo.

extension CapturasUITests {

    // MARK: - Ayudas

    /// El visor 3D de lo que esté abierto (la portada de la ficha o el de la pantalla completa; la ficha suelta el suyo mientras
    /// la pantalla completa está abierta).
    func visorDelRecinto() -> XCUIElement {
        return app.descendants(matching: .any)
            .matching(NSPredicate(format: "label BEGINSWITH %@", "Recinto en 3D")).firstMatch
    }

    /// Hasta dónde llega lo que NO tapa la hoja de abajo (en reposo mide 132 pt, a media altura 300 pt: `BtHojaAltura`).
    func topeSobreLaHoja(altura: CGFloat) -> CGFloat {
        return app.windows.firstMatch.frame.height - altura - 6
    }

    /// Sube o baja la hoja del mapa a pantalla completa arrastrando su asa.
    func moverLaHojaDelMapa(haciaArriba: Bool) {
        let ventana = app.windows.firstMatch.frame
        let hoja = porId("mapa.completo.hoja")
        var arranque: CGFloat = ventana.height - 300 + 12
        if hoja.exists, hoja.frame.height > 0, hoja.frame.minY > ventana.height * 0.3 {
            arranque = hoja.frame.minY + 12
        }
        let destinoY: CGFloat = haciaArriba ? ventana.height * 0.12 : ventana.height * 0.93
        let inicio = app.coordinate(withNormalizedOffset: .zero)
            .withOffset(CGVector(dx: ventana.width * 0.5, dy: arranque))
        let fin = app.coordinate(withNormalizedOffset: .zero)
            .withOffset(CGVector(dx: ventana.width * 0.5, dy: destinoY))
        inicio.press(forDuration: 0.1, thenDragTo: fin)
        pausa(1.2)
    }

    /// Toca un elemento de la ficha o del mapa completo: por su punto visible si se puede, por su centro si no.
    func tocarDelMapa(_ elemento: XCUIElement) {
        guard elemento.exists else { return }
        if elemento.tocable {
            tocarVisible(elemento)
        } else {
            elemento.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
        }
    }

    /// Abre el mapa a pantalla completa con `boton` (de la ficha) y espera su «Cerrar». Un segundo intento por si el primer toque
    /// cayó con la ficha todavía asentándose.
    func abrirMapaCompleto(con boton: XCUIElement, nombre: String) -> Bool {
        let cerrar = porId("mapa.completo.cerrar")
        for intento in 0..<2 {
            guard boton.exists else { break }
            if !boton.tocable && intento == 0 { _ = desplazarHasta(boton, maximo: 3) }
            tocarDelMapa(boton)
            if buscar([cerrar], timeout: 12) != nil {
                pausa(2.5)
                return true
            }
        }
        omitir("\(nombre): el botón no abrió el mapa a pantalla completa (no apareció `mapa.completo.cerrar`)")
        volcar("sin-mapa-completo-\(nombre)")
        return false
    }

    /// Cierra el mapa a pantalla completa (desde «Desde tu asiento» hacen falta dos toques: primero vuelve a la vista general).
    func salirDelMapaCompleto() {
        for _ in 0..<4 {
            // En «Desde tu asiento» (v4) no hay flecha de volver: «Vista general» (arriba) regresa al recinto entero.
            let vistaGeneral = porId("desde-asiento.vista-general")
            if vistaGeneral.exists, vistaGeneral.tocable {
                tocarDelMapa(vistaGeneral)
                pausa(1.6)
                continue
            }
            let cerrar = porId("mapa.completo.cerrar")
            guard cerrar.exists else { return }
            if !cerrar.tocable { moverLaHojaDelMapa(haciaArriba: false) }
            tocarDelMapa(cerrar)
            pausa(1.6)
        }
    }

    // MARK: - El flujo

    /// Devuelve `true` si la ficha trajo la portada en 3D (el flujo nuevo corrió, completo o con omisiones anotadas) y `false` si no (la
    /// ficha cayó al plano y sigue el flujo de siempre en `flujoDelMapa`). La ficha de «Gala en el Foro» ya debe estar abierta.
    func flujoDeLaFichaConEscena3D() -> Bool {
        let explorar = porId("ficha.explorar-3d")
        guard buscar([explorar], timeout: 25) != nil else { return false }

        // 1. La portada: el 3D dibujado, con «Explorar en 3D» y la pastilla «Elegir lugares» abajo.
        let visorDeLaFicha = visorDelRecinto()
        if buscar([visorDeLaFicha], timeout: 45) != nil {
            pausa(3)
            let nota = esperarLienzoDibujado(visorDeLaFicha, nombre: "ficha-escena-3d", maximo: 40)
            capturar("ficha-escena-3d", nota: "la portada de la ficha ES el recinto en 3D, con «Explorar en 3D» y «Elegir lugares»; \(nota)")
        } else {
            omitir("ficha-escena-3d: el visor 3D de la portada no apareció en 45 s")
            volcar("sin-visor-portada")
        }
        guard explorar.exists else {
            omitir("ficha-escena-3d: la ficha dejó el 3D y volvió al plano; sigue el flujo del plano")
            return false
        }

        // 2. «Elegir lugares» (la pastilla de abajo) abre el mapa a pantalla completa.
        let elegirLugares = porId("comprar-elige-zona")
        let entrada: XCUIElement = elegirLugares.exists ? elegirLugares : explorar
        guard abrirMapaCompleto(con: entrada, nombre: "elegir-lugares") else { return true }

        let visor = visorDelRecinto()
        if buscar([visor], timeout: 50) != nil {
            let nota = esperarLienzoDibujado(
                visor, nombre: "elegir-lugares-3d", maximo: 40, recortarEn: topeSobreLaHoja(altura: 300)
            )
            capturar("elegir-lugares-3d", nota: "el mapa a pantalla completa en 3D, la hoja a media altura, «Plano · 3D» y las capas; \(nota)")
        } else {
            omitir("elegir-lugares-3d: el visor 3D no apareció en 50 s dentro del mapa a pantalla completa")
            volcar("sin-visor-mapa-completo")
        }

        // Las capas de color: «Precio» y «Ocupación» (se encienden, se fotografían y se apagan).
        for capa in [("Precio", "precio"), ("Ocupación", "ocupacion")] {
            let chip = botonPorEtiqueta(capa.0)
            guard chip.exists, chip.tocable else {
                omitir("elegir-lugares-3d-\(capa.1): no se encontró el chip «\(capa.0)»")
                continue
            }
            tocarVisible(chip)
            pausa(3)
            capturar("elegir-lugares-3d-\(capa.1)", nota: "la capa «\(capa.0)» encendida sobre el recinto")
            if chip.exists && chip.tocable {
                tocarVisible(chip)
                pausa(1.2)
            }
        }

        // 3. Plano → zona → asientos.
        let elegidos = elegirAsientosEnElMapaCompleto()
        if elegidos >= 1 {
            pausa(1)
            capturar("elegir-lugares-asiento-elegido", nota: "\(elegidos) asiento(s) tocado(s) en el plano; la hoja trae «Tus asientos» y el total")
            volverAlRecintoEn3DConAsiento()
            desdeTuAsiento()
        } else {
            omitir("elegir-lugares-asiento-elegido: ningún toque eligió un asiento; no hay «Desde tu asiento» que fotografiar")
        }

        // 4. La ficha con lo elegido y el mapa otra vez (los asientos siguen elegidos).
        salirDelMapaCompleto()
        if buscar([explorar], timeout: 15) != nil {
            _ = buscar([visorDelRecinto()], timeout: 40)
            pausa(3)
            capturar("ficha-con-asientos", nota: "la ficha tras elegir lugares: la barra de abajo trae el total")
            if abrirMapaCompleto(con: explorar, nombre: "explorar-3d") {
                if buscar([visorDelRecinto()], timeout: 50) != nil {
                    let nota = esperarLienzoDibujado(
                        visorDelRecinto(), nombre: "elegir-lugares-reabierto", maximo: 40, recortarEn: topeSobreLaHoja(altura: 300)
                    )
                    capturar("elegir-lugares-reabierto", nota: "«Explorar en 3D» otra vez: lo elegido sigue elegido; \(nota)")
                } else {
                    omitir("elegir-lugares-reabierto: el visor 3D no volvió a aparecer")
                }
                salirDelMapaCompleto()
            }
        } else {
            omitir("ficha-con-asientos: al cerrar el mapa no volvió la ficha con «Explorar en 3D»")
            volcar("sin-ficha-tras-mapa")
        }
        return true
    }

    /// Dentro del mapa a pantalla completa: «Plano», la platea, «Elegir asientos» y asientos tocados. Devuelve cuántos quedaron elegidos.
    func elegirAsientosEnElMapaCompleto() -> Int {
        let plano = botonPorEtiqueta("Plano")
        guard plano.exists, plano.tocable else {
            omitir("elegir-lugares-plano: no se encontró el segmento «Plano» del mapa a pantalla completa")
            volcar("sin-segmento-plano")
            return 0
        }
        tocarVisible(plano)
        pausa(2.5)
        let mapa = elementoDelMapa()
        guard mapa.waitForExistence(timeout: 30) else {
            omitir("elegir-lugares-plano: el plano no apareció en 30 s")
            volcar("sin-plano-mapa-completo")
            return 0
        }
        pausa(2)
        capturar("elegir-lugares-plano", nota: "el mismo mapa en «Plano», la hoja a media altura")

        // Una zona con asientos: la platea (y, si su punto queda bajo la hoja, el VIP).
        let ventana = app.windows.firstMatch.frame
        let tope: CGFloat = ventana.height - 300 - 10
        let botones: [XCUIElement] = [porId("mapa.zona.elegirAsientos"), porId("ficha.elegirAsientos")]
        var boton: XCUIElement?
        for slug in ["platea", "vip"] {
            let posicion = zonaDelMapa(slug)
            let punto = puntoDelPlano(mapa, x: posicion.x, y: posicion.y)
            let y: CGFloat = punto.screenPoint.y
            if y >= tope || y < 120 { continue }
            punto.tap()
            pausa(2)
            boton = buscar(botones, timeout: 7)
            if boton != nil { break }
        }
        guard let elegirAsientos = boton else {
            omitir("elegir-lugares-zona: al tocar el plano no apareció «Elegir asientos» en la tarjeta de la zona")
            volcar("sin-elegir-asientos-mapa-completo")
            return 0
        }
        capturar("elegir-lugares-zona", nota: "tras tocar la platea: su tarjeta con precio y «Elegir asientos» en la hoja")
        if !elegirAsientos.tocable { moverLaHojaDelMapa(haciaArriba: true) }
        if elegirAsientos.exists && !elegirAsientos.tocable { _ = desplazarHasta(elegirAsientos, maximo: 3) }
        guard elegirAsientos.exists, elegirAsientos.tocable else {
            omitir("elegir-lugares-asientos: «Elegir asientos» no quedó a la vista para tocarlo")
            volcar("elegir-asientos-fuera-de-vista")
            return 0
        }
        tocarVisible(elegirAsientos)
        // La cámara se acerca a los asientos y la hoja baja a su reposo.
        pausa(3.5)
        capturar("elegir-lugares-asientos", nota: "el plano acercado a los asientos de la zona; la hoja bajó a reposo")
        let elegidos = barridoDeAsientos(mapa)
        if elegidos == 0 { volcar("sin-asientos-mapa-completo") }
        return elegidos
    }

    /// Con asientos elegidos: de «Plano» otra vez a «3D» (los asientos salen marcados) y la foto del recinto en 3D con la hoja en reposo.
    private func volverAlRecintoEn3DConAsiento() {
        let tres = botonPorEtiqueta("3D")
        guard tres.exists, tres.tocable else {
            omitir("elegir-lugares-3d-asiento: no se encontró el segmento «3D»")
            volcar("sin-segmento-3d")
            return
        }
        tocarVisible(tres)
        pausa(3)
        let visor = visorDelRecinto()
        guard buscar([visor], timeout: 50) != nil else {
            omitir("elegir-lugares-3d-asiento: el visor 3D no volvió a abrir en 50 s")
            volcar("sin-visor-3d-asiento")
            return
        }
        let nota = esperarLienzoDibujado(
            visor, nombre: "elegir-lugares-3d-asiento", maximo: 40, recortarEn: topeSobreLaHoja(altura: 132)
        )
        capturar("elegir-lugares-3d-asiento", nota: "el recinto en 3D con el asiento elegido marcado; \(nota)")
    }

    /// «Desde tu asiento»: el chip de la hoja, el panel de abajo y sus botones (anterior, siguiente, mirar atrás, elegir este lugar,
    /// vista general). Todo se mira; «Elegir este lugar» solo suma otro asiento a la selección del teléfono.
    private func desdeTuAsiento() {
        let desde = porId("mapa.completo.desde-asiento")
        if !desde.exists || !desde.tocable {
            moverLaHojaDelMapa(haciaArriba: true)
            _ = desplazarHasta(desde, maximo: 3)
        }
        guard desde.exists, desde.tocable else {
            omitir("desde-tu-asiento: el chip «Desde tu asiento» de la hoja no quedó a la vista (¿sin asientos elegidos o sin 3D?)")
            volcar("sin-chip-desde-asiento")
            moverLaHojaDelMapa(haciaArriba: false)
            return
        }
        tocarVisible(desde)
        let panel = porId("desde-asiento.panel")
        guard buscar([panel], timeout: 60) != nil else {
            omitir("desde-tu-asiento: no apareció el panel de abajo (`desde-asiento.panel`) en 60 s")
            volcar("sin-panel-desde-asiento")
            return
        }
        pausa(3)
        let tope: CGFloat = panel.frame.minY > 0 ? panel.frame.minY - 4 : topeSobreLaHoja(altura: 220)
        let nota = esperarLienzoDibujado(visorDelRecinto(), nombre: "desde-tu-asiento", maximo: 40, recortarEn: tope)
        capturar("desde-tu-asiento", nota: "la vista desde la butaca, con el panel de abajo; \(nota)")

        let siguiente = porId("desde-asiento.siguiente")
        if siguiente.exists, siguiente.isEnabled, siguiente.tocable {
            tocarVisible(siguiente)
            pausa(4)
            capturar("desde-tu-asiento-siguiente", nota: "el asiento libre de al lado")
        } else {
            omitir("desde-tu-asiento-siguiente: no había asiento libre siguiente (o el botón estaba apagado)")
        }
        let atras = porId("desde-asiento.mirar-atras")
        if atras.exists, atras.tocable {
            tocarVisible(atras)
            pausa(3)
            capturar("desde-tu-asiento-mirar-atras", nota: "«Mirar atrás» desde la butaca")
            if atras.exists && atras.tocable {
                tocarVisible(atras)
                pausa(1.5)
            }
        }
        let elegir = porId("desde-asiento.elegir")
        if elegir.exists, elegir.tocable {
            tocarVisible(elegir)
            pausa(2)
            capturar("desde-tu-asiento-elegido", nota: "«Elegir este lugar»: el panel pasa a «Listo, volver al mapa»")
        } else {
            omitir("desde-tu-asiento-elegido: el asiento ya estaba elegido (el panel no ofrece «Elegir este lugar»)")
        }
        // De vuelta a la vista general, con la hoja y el total.
        let vistaGeneral = porId("desde-asiento.vista-general")
        let listo = porId("desde-asiento.listo")
        if vistaGeneral.exists, vistaGeneral.tocable {
            tocarVisible(vistaGeneral)
        } else if listo.exists, listo.tocable {
            tocarVisible(listo)
        } else {
            omitir("elegir-lugares-vista-general: no había «Vista general» ni «Listo, volver al mapa»")
            volcar("sin-vista-general")
            return
        }
        pausa(3)
        if buscar([visorDelRecinto()], timeout: 40) != nil {
            let nota2 = esperarLienzoDibujado(
                visorDelRecinto(), nombre: "elegir-lugares-vista-general", maximo: 40, recortarEn: topeSobreLaHoja(altura: 300)
            )
            capturar("elegir-lugares-vista-general", nota: "de vuelta del asiento: el recinto en 3D con lo elegido; \(nota2)")
        } else {
            omitir("elegir-lugares-vista-general: el visor 3D no volvió tras «Vista general»")
        }
    }
}
