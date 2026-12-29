import UIKit
import XCTest

/// OLA 2 · Capturas de la taquilla que salieron con «Dar el boleto», «Anular venta», la venta sin señal y el escáner de Entregar.
///
/// Reglas (las mismas del capturador): solo se ABREN hojas para fotografiarlas y se cierran. NUNCA se pulsa «Anular venta» dentro de la
/// hoja (`taquilla.anular.confirmar`), ni «Mandar por WhatsApp o correo» (abriría la hoja de compartir del sistema), ni «Enviar ahora».
/// La venta sin señal corre con `-BT_SIMULAR_RED sin-senal`: ninguna petición llega al servidor, así que no hay venta real; lo que se
/// guarda queda en la cola del teléfono del runner (base desechable).
extension CapturasUITests {

    // MARK: - Pantalla de éxito: Dar el boleto y Anular

    /// Desde la pantalla de éxito de una venta: abre «Dar el boleto» (y su QR) y «Anular venta» solo para fotografiarlas y las cierra.
    func hojasDelExito() {
        // Dar el boleto.
        subirSobreNuevaVenta("taquilla.exito.dar-boleto")
        if tocarIdOTexto("taquilla.exito.dar-boleto", "Dar el boleto", exacto: true) {
            if buscar([porId("taquilla.dar-boleto.compartir")], timeout: 10) != nil {
                // El recibo y el enlace de la compra llegan del servidor un instante después de abrir la hoja.
                let limite = Date().addingTimeInterval(8)
                while !porId("taquilla.dar-boleto.compartir").isEnabled && Date() < limite { pausa(0.4) }
                pausa(1.2)
                capturar("dar-boleto-hoja", nota: "estado del correo, «Mandar por WhatsApp o correo» y el recibo")
                let qr = porId("taquilla.dar-boleto.qr")
                if qr.waitForExistence(timeout: 3), qr.isEnabled, tocar(qr) {
                    pausa(1.2)
                    if !capturarAlFinal("dar-boleto-qr", maximo: 3, nota: "QR del enlace de la compra", avisar: false) {
                        capturarSiCambio("dar-boleto-qr", motivo: "el QR no cambió la pantalla")
                    }
                } else {
                    omitir("dar-boleto-qr: «Mostrar el QR» no estaba disponible (sin enlace de la compra)")
                    volcar("sin-dar-boleto-qr")
                }
                hojaDeImprimir()
            } else {
                omitir("dar-boleto-hoja: no se abrió la hoja «Dar el boleto»")
                volcar("sin-dar-boleto")
            }
            cerrarDarBoleto()
        } else {
            omitir("dar-boleto-hoja: la pantalla de éxito no trae «Dar el boleto»")
        }

        // Anular venta: la hoja se abre y se cierra con «No anular».
        subirSobreNuevaVenta("taquilla.exito.anular")
        if tocarIdOTexto("taquilla.exito.anular", "Anular venta", exacto: true) {
            if buscar([porId("taquilla.anular.confirmar")], timeout: 8) != nil {
                pausa(1)
                capturar("anular-hoja", nota: "folio, total, motivos y PIN de gerente; solo se abre y se cierra")
                capturarAlFinal("anular-hoja-abajo", maximo: 3, avisar: false)
                cancelarHoja("No anular")
            } else {
                omitir("anular-hoja: no se abrió la hoja «Anular venta»")
                volcar("sin-anular")
                cerrarHojasAbiertas()
            }
        } else {
            omitir("anular-hoja: la pantalla de éxito no trae «Anular venta»")
        }
    }

    /// «Nueva venta» va fija abajo y, con la letra al máximo, tapa los botones de la venta: `tocable` los da por buenos y el
    /// toque caía en ella. Sube la pantalla hasta dejar el botón entero por encima. En el mostrador no va fija: no hace nada.
    func subirSobreNuevaVenta(_ identificador: String) {
        let boton = porId(identificador)
        let fija = porId("taquilla.exito.nueva-venta")
        guard boton.waitForExistence(timeout: 4) else { return }
        for _ in 0..<6 {
            guard boton.exists, fija.exists else { return }
            let techo = fija.frame.minY
            guard techo > app.windows.firstMatch.frame.height * 0.6, boton.frame.maxY > techo - 8 else { return }
            deslizarArriba(0.25)
            pausa(0.7)
        }
    }

    /// «Imprimir»: la hoja con la impresora de la siembra y el aviso de que no contesta (el simulador no llega a ella).
    func hojaDeImprimir() {
        let boton = porId("taquilla.dar-boleto.imprimir")
        guard desplazarHasta(boton), tocar(boton) else {
            omitir("imprimir: no se pudo tocar «Imprimir» en «Dar el boleto»")
            volcar("sin-imprimir")
            return
        }
        let imprimir = porId("taquilla.imprimir.imprimir")
        if imprimir.waitForExistence(timeout: 12) {
            pausa(1)
            capturar("imprimir")
            _ = tocar(imprimir)
            if buscar([porEtiqueta("La impresora no contesta")], timeout: 20) != nil {
                pausa(0.8)
                capturar("imprimir-sin-impresora")
            } else {
                omitir("imprimir-sin-impresora: no salió el aviso")
                volcar("sin-aviso-de-impresora")
            }
        } else {
            omitir("imprimir: la hoja no enseñó la impresora de la siembra")
            volcar("sin-impresora")
        }
        // Abierta taparía lo que sigue.
        cerrarHoja()
        pausa(1)
    }

    /// Quien administra la taquilla: Perfil › Impresoras, una ficha y el alta. No guarda nada.
    func testImpresoras() throws {
        modoAlEntrar = "Taquilla"
        guard iniciar(rol: "gerente") else { return }
        cajaAbiertaOAbrir(capturarRetomar: false)
        guard irAPestana("Perfil") else {
            omitir("impresoras: no se encontró la pestaña Perfil")
            return
        }
        let fila = porEtiqueta("Impresoras")
        guard desplazarHasta(fila), tocar(fila), porId("taquilla.impresoras.agregar").waitForExistence(timeout: 12) else {
            omitir("impresoras: no se abrió la hoja")
            volcar("sin-impresoras")
            return
        }
        pausa(1.5)
        capturar("impresoras")
        if tocarTexto("Caja 1", espera: 5), porId("taquilla.impresora.guardar").waitForExistence(timeout: 8) {
            pausa(1.5)
            capturar("impresora-ficha")
            capturarAlFinal("impresora-ficha-abajo", maximo: 4, avisar: false)
            cerrarHoja()
            pausa(1)
        } else {
            omitir("impresora-ficha: no se abrió «Caja 1»")
        }
        if tocarIdOTexto("taquilla.impresoras.agregar", "Agregar impresora", exacto: true),
           porId("taquilla.impresora.guardar").waitForExistence(timeout: 8) {
            pausa(1.5)
            capturar("impresora-nueva")
        } else {
            omitir("impresora-nueva: no se abrió el formulario")
        }
    }

    /// Cierra «Dar el boleto» con su botón «Cerrar» (si salió de la vista por el desplazamiento, arrastrando la hoja).
    func cerrarDarBoleto() {
        let cerrar = porId("taquilla.dar-boleto.cerrar")
        if cerrar.exists && cerrar.tocable {
            tocarVisible(cerrar)
        } else {
            cerrarHoja()
        }
        pausa(1)
        if porId("taquilla.dar-boleto.compartir").exists {
            cerrarHoja()
            pausa(1)
        }
    }

    // MARK: - Entregar: escáner

    /// En el simulador no hay cámara: la hoja del escáner lo explica en pantalla («Aquí no se puede escanear»). Solo se mira.
    func capturarEscanerDeEntregar() {
        guard tocarIdOTexto("taquilla.entregar.escanear", "Escanear código", exacto: false) else {
            omitir("entregar-escaner: no se encontró el botón de escanear de Entregar")
            return
        }
        despejarAlertas()
        if buscar([porId("taquilla.entregar.escaner")], timeout: 8) != nil {
            pausa(1.5)
            capturar("entregar-escaner", nota: "en el simulador no hay cámara: la app lo explica y deja escribir el folio")
            let cerrar = porId("taquilla.entregar.escaner.cerrar")
            if cerrar.exists && cerrar.tocable {
                tocarVisible(cerrar)
            } else {
                cerrarHoja()
            }
            pausa(1)
        } else {
            omitir("entregar-escaner: no apareció la hoja del escáner")
            volcar("sin-escaner-entregar")
            cerrarHojasAbiertas()
        }
    }

    // MARK: - Corte: menú de la venta

    /// El menú de tres puntos de la primera venta del turno («Reenviar boleto» / «Anular venta»). Se abre, se fotografía y se cierra
    /// tocando fuera; ninguna de sus opciones se pulsa.
    func capturarMenuDeVentaDelCorte() {
        let menu = app.descendants(matching: .any)
            .matching(NSPredicate(format: "identifier BEGINSWITH %@", "taquilla.corte.venta.acciones.")).firstMatch
        guard menu.waitForExistence(timeout: 4) else {
            omitir("corte-venta-menu: el Corte no trae ventas con menú")
            return
        }
        _ = desplazarHasta(menu, maximo: 6)
        guard menu.tocable, tocar(menu) else {
            omitir("corte-venta-menu: el menú de la venta no se pudo tocar")
            return
        }
        pausa(1)
        let opcion = botonPorEtiqueta("Reenviar boleto", exacto: false)
        if opcion.waitForExistence(timeout: 4) {
            capturar("corte-venta-menu", nota: "«Reenviar boleto» y «Anular venta» (solo se mira)")
            // La hoja llegó a abrirse vacía con la corrida en verde: sin sus dos opciones es una falla, no una omisión.
            // «Anular venta» abre su hoja con esta venta; se cierra con «No anular» y no se anula nada.
            let anular = botonPorEtiqueta("Anular venta", exacto: false)
            guard anular.exists, tocar(anular) else {
                XCTFail("El menú de la venta en Corte no trae «Anular venta»")
                cerrarHojasAbiertas()
                return
            }
            if buscar([porId("taquilla.anular.confirmar")], timeout: 8) != nil {
                pausa(1)
                capturar("corte-venta-anular", nota: "la hoja de anular abierta desde Corte (se cierra sin anular)")
                cancelarHoja("No anular")
            } else {
                XCTFail("«Anular venta» en Corte no abrió su hoja")
                cerrarHojasAbiertas()
            }
            return
        } else {
            XCTFail("El menú de la venta en Corte se abrió sin «Reenviar boleto»")
            omitir("corte-venta-menu: no se abrió el menú de la venta")
            volcar("sin-menu-venta")
        }
        // Se cierra tocando una esquina de la pantalla, fuera del menú.
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.05, dy: 0.12)).tap()
        pausa(1)
        if botonPorEtiqueta("Reenviar boleto", exacto: false).exists {
            app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.04)).tap()
            pausa(1)
        }
    }

    // MARK: - Asiento exacto (T7)

    /// «Elegir asiento» en Vender: abre el plano, lo fotografía, prueba tocar un asiento, lo usa en la venta y lo quita. Nada se cobra
    /// ni se aparta (los asientos solo se apartan al abrir la hoja de cobro, que aquí no se abre).
    func capturarAsientosDeVender() {
        // La función de hoy de la siembra no tiene plano: el que sí lo trae es «Gala en el Foro» (VIP, Platea y Balcón con asientos
        // numerados). Se cambia a esa función solo para esta parte y se vuelve a la de siempre, con una zona elegida, al terminar.
        let original: String? = tituloDeLaFuncionEnVender()
        var cambio = false
        // Desde el 20-12 (bc12a475) el botón solo sale cuando la app YA leyó el plano de la función y trae asientos numerados: se le da
        // tiempo (12 s) antes de decidir que la función de hoy no tiene plano.
        if !porId("taquilla.vender.elegir-asiento").waitForExistence(timeout: 12), elegirFuncionEnVender("Gala en el Foro") {
            cambio = true
            _ = tocarTextoConDesplazamiento("Quedan", intentos: 3)
            pausa(1.5)
            // La primera zona es la pista general, sin asientos numerados: se elige una que sí los tiene (asoma a la derecha del carrusel).
            let numerada = app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "Mezanine, ")).firstMatch
            if numerada.waitForExistence(timeout: 3) {
                tocarVisible(numerada)
                pausa(1.5)
            }
        }
        // 21-12: Vender en «Gala en el Foro» (zonas en renglones planos y el atajo «Lugar exacto» que solo sale con plano).
        if porId("taquilla.vender.elegir-asiento").exists {
            capturar("vender-gala", nota: "Vender en «Gala en el Foro» (con plano): zonas, el atajo «Lugar exacto» y la barra de total y Cobrar")
        } else {
            omitir("vender-gala: «Lugar exacto» (`taquilla.vender.elegir-asiento`) no salió en «Gala en el Foro»; la venta no ofrece asiento exacto")
            volcar("vender-gala-sin-lugar-exacto")
        }
        planoDeAsientosDeVender()
        if cambio {
            if let original = original, elegirFuncionEnVender(original) {
                _ = tocarTextoConDesplazamiento("Quedan", intentos: 3)
                pausa(1.5)
            } else {
                omitir("asientos: no se pudo volver a la función de siempre; las ventas siguientes salen en la gala")
            }
        }
    }

    /// El título de la función de arriba de Vender («Evento: Función de hoy, dom 20…» → «Función de hoy»).
    func tituloDeLaFuncionEnVender() -> String? {
        let tarjeta = porId("taquilla.vender.funcion")
        guard tarjeta.waitForExistence(timeout: 3) else { return nil }
        let etiqueta: String = tarjeta.label
        guard etiqueta.hasPrefix("Evento: ") else { return nil }
        let resto: String = String(etiqueta.dropFirst("Evento: ".count))
        let titulo: String = resto.components(separatedBy: ", ").first ?? resto
        return titulo.isEmpty ? nil : titulo
    }

    /// Abre la lista de funciones desde la tarjeta de arriba de Vender y toca la que se llama `titulo`. No cobra ni confirma nada.
    func elegirFuncionEnVender(_ titulo: String) -> Bool {
        subirAlInicio(2)
        let tarjeta = porId("taquilla.vender.funcion")
        guard tarjeta.waitForExistence(timeout: 4), tocar(tarjeta) else {
            omitir("funcion: no se pudo abrir la lista de funciones de Vender (¿una sola función?)")
            return false
        }
        // La tarjeta de Vender sigue debajo de la hoja y también dice el título: se descarta (su etiqueta empieza con «Evento: »).
        let fila = app.buttons.matching(NSPredicate(format: "label CONTAINS[cd] %@ AND NOT (label BEGINSWITH %@)", titulo, "Evento: ")).firstMatch
        guard fila.waitForExistence(timeout: 6) else {
            omitir("funcion: la lista de funciones no trae «\(titulo)»")
            volcar("sin-funcion-\(titulo.count)")
            cerrarHojasAbiertas()
            return false
        }
        pausa(0.6)
        guard tocar(fila) else {
            omitir("funcion: «\(titulo)» no se pudo tocar")
            cerrarHojasAbiertas()
            return false
        }
        pausa(1.8)
        return true
    }

    /// El plano: abre «Elegir asiento», fotografía, prueba tocar un asiento, lo usa y lo quita.
    private func planoDeAsientosDeVender() {
        let elegir = porId("taquilla.vender.elegir-asiento")
        // El plano se precarga al elegir la función: tras cambiar a «Gala en el Foro» el botón tarda en salir.
        guard elegir.waitForExistence(timeout: 30) else {
            omitir("asientos-plano: la zona elegida no ofrece «Elegir asiento» (sin plano, sin asientos numerados, sin señal o no se vio el botón)")
            volcar("sin-elegir-asiento")
            return
        }
        // Corrida 50714622109 (taquilla, con asientos): el botón existía (y=708) pero quedaba DETRÁS del panel fijo de cobro y el toque no
        // abría nada. Se sube la lista hasta que sea tocable y se pulsa por el punto visible.
        var subidas = 0
        while !elegir.isHittable && subidas < 5 {
            desplazar(1)
            pausa(0.6)
            subidas += 1
        }
        guard elegir.exists else {
            omitir("asientos-plano: «Elegir asiento» desapareció al desplazar la lista")
            return
        }
        tocarVisible(elegir)
        var abierta = buscar([porId("taquilla.asientos.titulo")], timeout: 12) != nil
        if !abierta {
            // Segundo intento: la primera pulsación pudo caer mientras la lista aún rebotaba.
            pausa(1)
            if elegir.exists { tocarVisible(elegir) }
            abierta = buscar([porId("taquilla.asientos.titulo")], timeout: 12) != nil
        }
        guard abierta else {
            omitir("asientos-plano: no se abrió la hoja «Elegir asientos»")
            volcar("sin-hoja-asientos")
            cerrarHojasAbiertas()
            return
        }
        // El plano se lee del servidor y se dibuja aparte (hasta varios MB); luego la cámara se acerca a los asientos de la zona.
        pausa(4)
        capturar("asientos-plano", nota: "plano del recinto con las zonas y la tarjeta de la zona")
        pausa(2)
        verElLugarEn3DDeLaTaquilla()

        // Un toque en el plano elige un asiento libre (si cae en un pasillo o en una zona sin asientos no pasa nada). El plano abre
        // COMPLETO (21-12): primero se toca una zona (la de la venta y, si no sirve, las demás) y «Elegir asientos» de su tarjeta acerca
        // la cámara a sus filas; ahí se prueban varios puntos hasta que «Usar» se enciende.
        let usar = porId("taquilla.asientos.usar")
        let puntos: [(CGFloat, CGFloat)] = [
            (0.50, 0.42), (0.44, 0.40), (0.56, 0.44), (0.50, 0.36), (0.38, 0.46), (0.62, 0.38), (0.50, 0.50), (0.46, 0.34),
        ]
        // La zona de la venta ya sale en su tarjeta: primero se usa su «Elegir asientos» (`nil`, sin tocar el plano). Luego, el centro de
        // cada zona del recinto de la siembra, como fracción del lienzo (la de hasta abajo, 0.89, es Mezanine).
        let zonas: [(CGFloat, CGFloat)?] = [nil, (0.50, 0.89), (0.50, 0.74), (0.50, 0.39), (0.50, 0.57), (0.50, 0.22)]
        let lienzo = app.descendants(matching: .any).matching(
            NSPredicate(format: "identifier == %@ AND label BEGINSWITH %@", "taquilla.asientos.plano", "Mapa del recinto")
        ).firstMatch
        var elegido = false
        var acercado = false
        for zona in zonas where !elegido {
            guard lienzo.exists else { break }
            if let (zx, zy) = zona {
                lienzo.coordinate(withNormalizedOffset: CGVector(dx: zx, dy: zy)).tap()
                pausa(1.2)
            }
            // Por su texto: dentro de esta hoja el botón hereda el identificador del plano (`taquilla.asientos.plano`), así que buscarlo por
            // `mapa.zona.elegirAsientos` nunca lo encontraba y el plano no se acercaba.
            let elegirAsientos = app.buttons.matching(NSPredicate(format: "label == %@", "Elegir asientos")).firstMatch
            if elegirAsientos.waitForExistence(timeout: 2.5), tocar(elegirAsientos) { pausa(2.5) }
            if !acercado {
                acercado = true
                capturarSiCambio("asientos-plano-acercado", motivo: "el plano no se acercó al tocar la zona", nota: "acercado a los asientos de la zona tocada")
            }
            for (x, y) in puntos {
                // Solo dentro del plano: con letra grande el plano empieza más abajo y el toque caía en «Ver el lugar en 3D», que se
                // quedaba abierto y dejaba sin probar los cobros (corrida 52158854818).
                let ventana: CGRect = app.windows.firstMatch.frame
                let punto = CGPoint(x: ventana.width * x, y: ventana.height * y)
                if lienzo.exists, !lienzo.frame.insetBy(dx: 4, dy: 4).contains(punto) {
                    lienzo.coordinate(withNormalizedOffset: CGVector(dx: x, dy: y + 0.08)).tap()
                } else {
                    app.coordinate(withNormalizedOffset: CGVector(dx: x, dy: y)).tap()
                }
                pausa(0.9)
                if usar.exists && usar.isEnabled { elegido = true; break }
            }
            if !elegido {
                let verTodo = botonPorEtiqueta("Ver todo el recinto", exacto: false)
                if verTodo.exists { _ = tocar(verTodo); pausa(1.2) }
            }
        }
        if elegido {
            capturar("asientos-elegidos", nota: "un asiento tocado en el plano: «Usar 1 asiento» y el resumen")
            if tocar(usar) {
                pausa(2.5)
                capturar("vender-asientos", nota: "la venta con el asiento exacto, la cantidad ya no se cambia con el contador")
                capturarAlFinal("vender-asientos-abajo", maximo: 6, avisar: false)
                let quitar = porId("taquilla.vender.quitar-asientos")
                if quitar.waitForExistence(timeout: 2) {
                    desplazarHasta(quitar)
                    if tocar(quitar) { pausa(1.5) }
                }
            } else {
                omitir("vender-asientos: «Usar» no se pudo pulsar")
                cerrarHojasAbiertas()
            }
        } else {
            omitir("asientos-elegidos: ningún toque en el plano eligió un asiento (la zona puede no tener asientos numerados o libres)")
            volcar("sin-asiento-tocado")
            capturar("asientos-sin-elegir", nota: "cómo quedó el plano sin poder elegir asiento")
            if !tocarIdOTexto("taquilla.asientos.cancelar", "Cancelar", exacto: true) { cerrarHoja() }
            pausa(1)
        }
        cerrarHojasAbiertas()
    }

    /// «Ver el lugar en 3D» de la hoja de asientos (`taquilla.asientos.ver-3d`): el visor del comprador con el plano de este evento. Solo
    /// se mira; se vuelve con «Atrás» a la hoja de asientos.
    private func verElLugarEn3DDeLaTaquilla() {
        let ver3D = porId("taquilla.asientos.ver-3d")
        // Con letra grande el botón va debajo del plano: se baja hasta él y, al terminar, se vuelve arriba.
        let abajo: Bool = ver3D.exists && !ver3D.tocable
        if abajo { _ = desplazarHasta(ver3D, maximo: 4) }
        defer { if abajo { subirAlInicio(3) } }
        guard ver3D.exists, ver3D.tocable else {
            omitir("asientos-plano-3d: la hoja de asientos no ofreció «Ver el lugar en 3D» a la vista")
            volcar("sin-ver-3d-taquilla")
            return
        }
        tocarVisible(ver3D)
        let visor = visorDelRecinto()
        guard buscar([visor], timeout: 50) != nil else {
            omitir("asientos-plano-3d: el visor 3D no apareció en 50 s (¿sin WebGL o falló «Armando el 3D»?)")
            volcar("sin-visor-3d-taquilla")
            volver()
            return
        }
        let esqueleto = porEtiqueta("Cargando el recinto en 3D")
        let limite = Date().addingTimeInterval(30)
        while esqueleto.exists && Date() < limite { pausa(1) }
        pausa(5)
        let nota = esperarLienzoDibujado(visor, nombre: "asientos-plano-3d")
        capturar("asientos-plano-3d", nota: "«Ver el lugar en 3D» desde la taquilla; \(nota)")
        // El 3D abre a pantalla completa con su propia equis; con `volver()` se quedaba encima y tapaba el resto del recorrido.
        if porId("mapa.completo.cerrar").exists { salirDelMapaCompleto() } else { volver() }
        pausa(1.5)
        if porId("mapa.completo.cerrar").exists {
            omitir("asientos-plano-3d: el 3D a pantalla completa no se cerró")
            volcar("3d-taquilla-abierto")
        }
        if !porId("taquilla.asientos.titulo").exists {
            omitir("asientos-plano-3d: al volver del 3D la hoja «Elegir asientos» ya no estaba abierta")
        }
    }

    // MARK: - Venta sin señal

    /// T5: con la red caída a propósito se vende en efectivo una zona de las funciones guardadas, la venta queda GUARDADA en el teléfono
    /// («Venta guardada») y el Corte la cuenta como «sin enviar». Nada llega al servidor.
    func ventaGuardadaSinSenal() {
        guard reabrirConRed("taquilla", red: "sin-senal", cuenta: "taquilla") else {
            omitir("venta-sin-senal: no se pudo volver a entrar con el gancho de red sin-senal")
            return
        }
        pausa(3)
        despejarArranqueConSesion()
        // Sin señal y sin caja abierta en el teléfono, la hoja «Abrir caja» no deja abrir: se fotografía ese estado y se sigue.
        let abrir = porId("taquilla.abrir-caja.abrir")
        if abrir.waitForExistence(timeout: 4) {
            capturar("abrir-caja-sin-senal", nota: "con -BT_SIMULAR_RED sin-senal: el botón de abrir queda apagado")
            omitir("venta-sin-senal: el teléfono no recordó el turno y la hoja «Abrir caja» no deja abrir sin señal; no se vende")
            volcar("sin-turno-sin-senal")
            return
        }
        guard irAPestana("Vender") else {
            omitir("venta-sin-senal: no se encontró la pestaña Vender")
            return
        }
        pausa(2)
        guard tocarTextoConDesplazamiento("Quedan", intentos: 3) else {
            omitir("venta-sin-senal: sin señal no salieron las zonas guardadas de la última vez")
            volcar("sin-zonas-sin-senal")
            capturar("vender-sin-senal", nota: "sin señal y sin zonas guardadas: la pantalla tal como quedó")
            return
        }
        pausa(1.5)
        capturar("vender-sin-senal", nota: "píldora «Sin señal», zonas guardadas y aviso de cortesías y códigos")
        guard abrirHojaDeCobro(metodo: "Efectivo") else {
            omitir("cobro-sin-senal-hoja: no se abrió la hoja de cobro sin señal")
            volcar("sin-hoja-sin-senal")
            return
        }
        capturar("cobro-sin-senal-hoja", nota: "total estimado y aviso «Sin señal: la venta se guarda en este teléfono»")
        guard let confirmar = confirmarDeLaHoja(prefijo: "Confirmar cobro", captura: "venta-guardada") else {
            cancelarHojaDeCobro()
            return
        }
        guard pulsarDeVenta(confirmar) else {
            omitir("venta-guardada: el botón «\(confirmar.label)» no se pudo pulsar")
            cancelarHojaDeCobro()
            return
        }
        let guardada = porId("taquilla.exito.guardada")
        let nuevaVenta = botonPorEtiqueta("Nueva venta")
        if buscar([guardada], timeout: 30) != nil {
            pausa(1)
            capturar("venta-guardada", nota: "«Venta guardada»: se envía sola cuando vuelve la señal")
        } else if nuevaVenta.exists {
            omitir("venta-guardada: salió la pantalla de éxito pero sin «Venta guardada» (¿llegó al servidor?)")
            volcar("exito-sin-guardada")
        } else {
            omitir("venta-guardada: tras confirmar no apareció la pantalla de éxito")
            volcar("sin-exito-sin-senal")
        }
        if nuevaVenta.exists { _ = tocar(nuevaVenta) }
        pausa(1.5)
        cerrarHojasAbiertas()
        // El Corte con la venta sin enviar.
        if irAPestana("Corte") {
            pausa(2)
            if buscar([porId("taquilla.corte.sin-enviar")], timeout: 10) != nil {
                capturar("corte-sin-enviar", nota: "ventas sin enviar con «Enviar ahora»; «Cerrar caja» apagado")
                capturarAlFinal("corte-sin-enviar-abajo", maximo: 5, avisar: false)
            } else {
                omitir("corte-sin-enviar: el Corte no mostró la tarjeta de ventas sin enviar")
                volcar("sin-corte-sin-enviar")
            }
        }
    }
}
