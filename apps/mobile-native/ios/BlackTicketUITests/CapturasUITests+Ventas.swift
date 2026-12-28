import UIKit
import XCTest

/// RONDA 7 · Taquilla (TQ6-03): en lugar de UNA venta en efectivo (`BT_VENTA_UNICA`), el script pasa `BT_VENTAS` con una lista
/// ordenada de ventas por grupo/variante: `exacto`, `cambio`, `tarjeta`, `mixto`. Todo ocurre en la base DESECHABLE del runner y
/// con el cobro de PRUEBAS del API del CI (jamás hay una tarjeta real: la referencia que se escribe es inventada).
///
/// Cada venta deja: la hoja ya llena (tarjeta y mixto), la pantalla de éxito (`cobro-exito`, `cobro-exito-cambio`,
/// `cobro-exito-tarjeta`, `cobro-exito-mixto`) y, al terminar, el Corte (que ya cuenta lo vendido) por el recorrido normal de
/// `testTaquilla`. «Quedan N» se fotografía ANTES de vender (`vender-inicio`, `vender-zona`), así que ninguna cifra se contradice
/// dentro de una misma variante.
extension CapturasUITests {

    var esIpad: Bool { UIDevice.current.userInterfaceIdiom == .pad }

    /// ¿La app está en una ventana flotante de iPadOS 26 (no ocupa toda la pantalla)? Compara el área de la ventana con la de la pantalla
    /// (el área no depende de la orientación). Una ventana a pantalla completa mide el 100 %; la flotante de r7 medía ~75 %.
    func ventanaFlotante() -> Bool {
        var areaMayor: CGFloat = 0
        for ventana in app.windows.allElementsBoundByIndex where ventana.exists {
            let marco: CGRect = ventana.frame
            if !marco.isNull, !marco.isInfinite, !marco.isEmpty {
                areaMayor = max(areaMayor, marco.width * marco.height)
            }
        }
        guard areaMayor > 0 else { return false }
        // La pantalla en puntos (como el marco de la ventana): `UIScreen.main` del ejecutor de pruebas; si no da nada, el tamaño de la
        // captura. Con la orientación girada el área es la misma, así que no hace falta saber hacia dónde está.
        var pantalla: CGSize = UIScreen.main.bounds.size
        if pantalla.width <= 0 || pantalla.height <= 0 { pantalla = XCUIScreen.main.screenshot().image.size }
        guard pantalla.width > 0, pantalla.height > 0 else { return false }
        return areaMayor < (pantalla.width * pantalla.height) * 0.9
    }

    // MARK: - Retomar turno

    /// «Retomaste el turno de las …»: se fotografía arriba y, si «Cerrar ese turno…» queda bajo el pliegue (letra grande), también
    /// abajo; luego se sigue con ese turno («Cerrar ese turno y abrir uno nuevo» NO se toca nunca).
    func capturarRetomarTurno() {
        capturar("retomar-turno")
        if capturarAlFinal("retomar-turno-abajo", maximo: 4, avisar: false) {
            subirAlInicio(3)
        }
        if !tocarIdOTexto("taquilla.retomado.seguir", "Seguir con este turno", exacto: true) {
            omitir("retomar-turno: no se encontró «Seguir con este turno»")
            volcar("sin-seguir-turno")
        }
        pausa(1.5)
    }

    // MARK: - Caja abierta (R7)

    /// Deja la caja ABIERTA y atiende «Retomaste el turno…». Tras reingresar con la sesión reiniciada la app no recuerda el turno: muestra la
    /// hoja «ABRIR CAJA» (o, si se cerró, «Caja cerrada»); al abrirla con $0 el servidor contesta que ese turno ya existía y, al cerrarse la
    /// hoja, sale «Retomaste el turno de las …» (`TaquillaCaja.mostrarRetomadoSiHay`). Run 50491299821: sin este paso la hoja se quedaba abierta
    /// y ninguna venta, ni «Retirar efectivo» ni «Cerrar caja» se pudieron ver. «Seguir con este turno» NO cierra el turno.
    /// `capturarRetomar` en false para las pruebas extra que no deben pisar `retomar-turno` de la prueba principal.
    /// Devuelve true si al final no hay hoja de abrir caja ni aviso «Caja cerrada».
    @discardableResult
    func cajaAbiertaOAbrir(capturarRetomar: Bool = true, esperar: TimeInterval = 12) -> Bool {
        let abrir = porId("taquilla.abrir-caja.abrir")
        let cerrada = app.staticTexts.matching(NSPredicate(format: "label == %@", "Caja cerrada")).firstMatch
        let retomaste = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH %@", "Retomaste el turno")).firstMatch
        _ = buscar([abrir, cerrada, retomaste], timeout: esperar)

        func atenderRetomaste() {
            let yaCapturada: Bool = capturadas.contains(where: { (c: String) -> Bool in c.hasPrefix("\(perfil)-retomar-turno-") })
            if capturarRetomar && !yaCapturada {
                capturarRetomarTurno()
            } else {
                _ = tocarIdOTexto("taquilla.retomado.seguir", "Seguir con este turno", exacto: true)
                pausa(1.5)
            }
        }

        for intento in 1...3 {
            if retomaste.exists { atenderRetomaste() }
            if abrir.exists {
                guard tocarIdOTexto("taquilla.abrir-caja.abrir", "Abrir caja", exacto: true) else {
                    omitir("caja: la hoja «Abrir caja» no dejó tocar el botón de abrir")
                    volcar("caja-sin-boton-abrir")
                    return false
                }
                pausa(3)
                if retomaste.waitForExistence(timeout: 7) { atenderRetomaste() }
                // El aviso «Caja cerrada» tarda un instante en irse tras abrirse la caja: se le da hasta 5 s antes de decidir.
                let limite = Date().addingTimeInterval(5)
                while (cerrada.exists || abrir.exists) && Date() < limite { pausa(0.5) }
                if abrir.exists {
                    // La hoja sigue abierta: el servidor rechazó la apertura (`errorAbrir` se pinta dentro de la hoja).
                    capturar("abrir-caja-error", nota: "la hoja sigue abierta tras «Abrir caja» (intento \(intento))")
                    volcar("caja-no-abre")
                }
            } else if cerrada.exists {
                // La hoja ya no está pero la caja sigue cerrada: se vuelve a abrir desde el botón de la pantalla.
                if !tocarTexto("Abrir caja", exacto: true, espera: 4) { break }
                pausa(2)
                continue
            }
            if !abrir.exists && !cerrada.exists { return true }
        }
        let abierta: Bool = !abrir.exists && !cerrada.exists
        if !abierta {
            omitir("caja: no quedó abierta tras volver a entrar (sigue la hoja «Abrir caja» o el aviso «Caja cerrada»); lo de vender y el Corte saldrá sin turno")
        }
        return abierta
    }

    // MARK: - Las ventas

    /// Hace, en orden, las ventas de `BT_VENTAS`. Sin lista no vende nada (la hoja de cobro solo se abre y se cancela).
    func ventasDeTaquilla() {
        _ = irAPestana("Vender")
        pausa(0.8)
        diagnosticarCobrar(botonDeCobrar(), "vender-antes-de-las-ventas")
        let omitidasAntes: Int = omitidas.count
        defer {
            // Un paso de cobro que no se pudo hacer es un fallo, no un «omitido» en verde.
            let saltados: [String] = omitidas.dropFirst(omitidasAntes).filter { (m: String) -> Bool in
                return (m.hasPrefix("cobro-exito") || m.contains("no se puede pulsar")) && !m.contains("(aviso)")
                    && !ventasPedidas.isEmpty
            }
            if !saltados.isEmpty { XCTFail("Se saltaron pasos de cobro: \(saltados.joined(separator: " | "))") }
        }
        guard !ventasPedidas.isEmpty else {
            omitir("cobro-exito: esta variante no hace ventas (BT_VENTAS vacío): solo se abren y cancelan las hojas de cobro")
            return
        }
        for venta in ventasPedidas {
            switch venta {
            case "exacto":
                ventaCompletaEnEfectivo()
            case "cambio":
                ventaEnEfectivoConCambio()
            case "tarjeta":
                ventaConTarjeta()
            case "mixto":
                ventaMixta()
            default:
                omitir("venta «\(venta)»: BT_VENTAS trae un tipo de venta que esta prueba no conoce")
            }
            cerrarHojasAbiertas()
        }
    }

    /// XCTest detiene la prueba entera si se pregunta `isHittable` por algo recortado por un desplazable: se mira antes.
    func sePuedePreguntarSiSeToca(_ boton: XCUIElement) -> Bool {
        let marco: CGRect = boton.frame
        guard app.windows.firstMatch.frame.insetBy(dx: -1, dy: -1).contains(marco) else { return false }
        let ident: String = boton.identifier
        if ident.isEmpty { return boton.tocable }
        let duenos = app.scrollViews.containing(NSPredicate(format: "identifier == %@", ident)).allElementsBoundByIndex
        for dueno in duenos where dueno.exists {
            if dueno.frame.intersects(marco) && !dueno.frame.insetBy(dx: -2, dy: -2).contains(marco) { return false }
        }
        return true
    }

    /// Deja en el registro de la corrida dónde está un botón de cobro, dónde la barra de pestañas, si se puede tocar y qué hay
    /// encima de su centro: con eso se sabe si falla la app o el guion.
    func diagnosticarCobrar(_ boton: XCUIElement, _ momento: String) {
        let ventana: CGRect = app.windows.firstMatch.frame
        var lineas: [String] = ["ventana=\(ventana)"]
        if let barra = perfilDeLaBarraInferior() {
            lineas.append("barra: Perfil en \(barra.frame) tocable=\(barra.isHittable)")
        } else {
            lineas.append("barra: no está en el árbol")
        }
        let teclado = app.keyboards.firstMatch
        if teclado.exists { lineas.append("teclado=\(teclado.frame)") }
        if boton.exists {
            let marco: CGRect = boton.frame
            let centro = CGPoint(x: marco.midX, y: marco.midY)
            let toque: String = sePuedePreguntarSiSeToca(boton) ? String(boton.isHittable) : "recortado"
            lineas.append(
                "botón «\(boton.label)» id=\(boton.identifier) marco=\(marco) enabled=\(boton.isEnabled) "
                    + "isHittable=\(toque) tocable=\(boton.tocable)"
            )
            if let foto = try? app.snapshot() {
                var encima: [String] = []
                func recorrer(_ e: XCUIElementSnapshot) {
                    if e.frame.contains(centro) && (!e.identifier.isEmpty || !e.label.isEmpty) {
                        encima.append("\(e.elementType.rawValue):\(e.identifier)«\(e.label.prefix(30))»\(e.frame)")
                    }
                    for hijo in e.children { recorrer(hijo) }
                }
                recorrer(foto)
                lineas.append("en su centro (de atrás hacia delante): " + encima.suffix(12).joined(separator: " > "))
            }
        } else {
            lineas.append("botón: no existe")
        }
        for l in lineas { print("[cobrar] \(variante) \(momento) · \(l)") }
    }

    /// Pulsa un botón que `tocar` negaría por su etiqueta («Confirmar cobro», «Registrar cobro de…»). SOLO se llama desde las
    /// ventas de arriba, que ya comprobaron la etiqueta esperada y corren en la base desechable del runner.
    @discardableResult
    func pulsarDeVenta(_ elemento: XCUIElement) -> Bool {
        guard elemento.exists else { return false }
        _ = desplazarHasta(elemento, maximo: 4)
        diagnosticarCobrar(elemento, "antes-de-pulsar")
        // La prueba de fuego es la de una persona: tocar su centro y que el toque le llegue.
        guard elemento.isEnabled, elemento.tocable || (sePuedePreguntarSiSeToca(elemento) && elemento.isHittable) else {
            return false
        }
        tocarVisible(elemento)
        return true
    }

    /// Escribe `digitos` en el teclado numérico propio de la hoja de cobro (botones «0»…«9»). Devuelve false si falta una tecla.
    func teclearEnLaHoja(_ digitos: String) -> Bool {
        for caracter in digitos {
            let tecla = app.buttons.matching(NSPredicate(format: "label == %@", String(caracter))).firstMatch
            guard tecla.waitForExistence(timeout: 3), tecla.tocable else { return false }
            tocarVisible(tecla)
            pausa(0.3)
        }
        return true
    }

    /// Espera la pantalla de éxito («Nueva venta»), la fotografía como `captura` solo si trae lo `exigido` (si no, anota el
    /// motivo y deja el árbol) y empieza otra venta.
    func cerrarVentaConExito(_ captura: String, exigido: [XCUIElement]) {
        let nuevaVenta = botonPorEtiqueta("Nueva venta")
        guard nuevaVenta.waitForExistence(timeout: 45) else {
            omitir("\(captura): tras confirmar no apareció la pantalla de éxito («Nueva venta»)")
            volcar("sin-exito-\(captura)")
            return
        }
        pausa(1)
        if exigido.isEmpty || buscar(exigido, timeout: 4) != nil {
            capturar(captura)
        } else {
            omitir("\(captura): la pantalla de éxito salió sin lo que esta venta debía mostrar (no se guardó con este nombre)")
            volcar("exito-incompleto-\(captura)")
        }
        // Ola 2: la primera venta (efectivo exacto) también deja ver «Dar el boleto» y «Anular venta» (solo se abren y se cierran).
        if captura == "cobro-exito" { hojasDelExito() }
        _ = tocar(nuevaVenta)
        pausa(1.5)
    }

    /// El botón que confirma la hoja, solo si su etiqueta empieza como se espera (así no se confunde un método con otro).
    func confirmarDeLaHoja(prefijo: String, captura: String) -> XCUIElement? {
        let confirmar = porId("taquilla.cobro.confirmar")
        guard confirmar.waitForExistence(timeout: 8) else {
            omitir("\(captura): la hoja no trae el botón de confirmar")
            volcar("sin-confirmar-\(captura)")
            return nil
        }
        // El botón puede tardar en prenderse (la tarjeta pide el total confirmado por el servidor).
        let limite = Date().addingTimeInterval(15)
        while !confirmar.isEnabled && Date() < limite { pausa(0.4) }
        guard confirmar.label.hasPrefix(prefijo) else {
            omitir("\(captura): el botón de confirmar dice «\(confirmar.label)», no «\(prefijo)…»; no se vende")
            volcar("confirmar-distinto-\(captura)")
            return nil
        }
        return confirmar
    }

    /// Tarjeta y mixto, paso 2: «Cobra en la terminal». Se escribe la referencia, se fotografía y se toca «Ya cobré».
    func pasoDeLaTerminal(captura: String) {
        let yaCobre = porId("taquilla.terminal.ya-cobre")
        guard yaCobre.waitForExistence(timeout: 25) else {
            omitir("\(captura): tras «Confirmar total» no salió «Cobra en la terminal»")
            volcar("sin-terminal-\(captura)")
            return
        }
        pausa(0.8)
        llenarReferenciaDeTarjeta()
        capturar("\(captura)-terminal", nota: "paso 2: la venta fija, «Ya cobré» y «No pasó»")
        guard pulsarDeVenta(yaCobre) else {
            omitir("\(captura): «Ya cobré» no se puede pulsar")
            volcar("sin-ya-cobre-\(captura)")
            return
        }
        pausa(1)
    }

    /// Efectivo con CAMBIO mayor que cero: «Otro monto» y un importe grande en el teclado de la hoja.
    func ventaEnEfectivoConCambio() {
        guard abrirHojaDeCobro(metodo: "Efectivo") else {
            diagnosticarCobrar(botonDeCobrar(), "cobro-exito-cambio-no-abre-la-hoja")
            omitir("cobro-exito-cambio: no se pudo abrir la hoja de cobro en efectivo")
            volcar("sin-hoja-venta-cambio")
            return
        }
        let otroMonto = porId("taquilla.cobro.efectivo.otro-monto")
        // Con letra muy grande las fichas quedan más abajo y no existen hasta desplazar (rejilla perezosa).
        _ = desplazarHasta(otroMonto, maximo: 5)
        let abrio: Bool = (otroMonto.waitForExistence(timeout: 4) && tocar(otroMonto)) || tocarTexto("Otro monto", exacto: true, espera: 3)
        guard abrio else {
            omitir("cobro-exito-cambio: la hoja de efectivo no trae «Otro monto»; no se vende")
            volcar("sin-otro-monto-venta-cambio")
            cancelarHojaDeCobro()
            return
        }
        pausa(0.8)
        // $5,000: más que cualquier boleto del seed de CI, así que sobra cambio.
        guard teclearEnLaHoja("5000") else {
            omitir("cobro-exito-cambio: no se pudo escribir el importe en el teclado de la hoja; no se vende")
            volcar("sin-teclado-venta-cambio")
            cancelarHojaDeCobro()
            return
        }
        pausa(0.8)
        let cambio = porId("taquilla.cobro.efectivo.cambio")
        if cambio.waitForExistence(timeout: 5) {
            capturar("cobro-efectivo-cambio-hoja", nota: "recibido $5,000 y el cambio a la vista")
        } else {
            omitir("cobro-efectivo-cambio-hoja: la hoja no mostró el cambio tras escribir el importe")
            volcar("sin-cambio-en-hoja")
        }
        guard let confirmar = confirmarDeLaHoja(prefijo: "Confirmar cobro", captura: "cobro-exito-cambio") else {
            cancelarHojaDeCobro()
            return
        }
        guard pulsarDeVenta(confirmar) else {
            omitir("cobro-exito-cambio: el botón «\(confirmar.label)» no se pudo pulsar")
            cancelarHojaDeCobro()
            return
        }
        cerrarVentaConExito("cobro-exito-cambio", exigido: [porId("taquilla.exito.cambio"), porEtiqueta("Entrega de cambio")])
    }

    /// Tarjeta: confirmar el total, paso de la terminal con una referencia inventada y éxito.
    func ventaConTarjeta() {
        guard abrirHojaDeCobro(metodo: "Tarjeta") else {
            diagnosticarCobrar(botonDeCobrar(), "cobro-exito-tarjeta-no-abre-la-hoja")
            omitir("cobro-exito-tarjeta: no se pudo abrir la hoja de cobro con tarjeta")
            volcar("sin-hoja-venta-tarjeta")
            return
        }
        capturar("cobro-tarjeta-llena", nota: "paso 1: el total, antes de tocar la terminal")
        guard let confirmar = confirmarDeLaHoja(prefijo: "Confirmar total", captura: "cobro-exito-tarjeta") else {
            cancelarHojaDeCobro()
            return
        }
        guard pulsarDeVenta(confirmar) else {
            omitir("cobro-exito-tarjeta: el botón «\(confirmar.label)» no se pudo pulsar")
            cancelarHojaDeCobro()
            return
        }
        pasoDeLaTerminal(captura: "cobro-exito-tarjeta")
        cerrarVentaConExito("cobro-exito-tarjeta", exigido: [porId("taquilla.exito.total")])
    }

    /// Mixto: $50 en efectivo con el teclado de la hoja y el resto en tarjeta.
    func ventaMixta() {
        guard abrirHojaDeCobro(metodo: "Mixto") else {
            diagnosticarCobrar(botonDeCobrar(), "cobro-exito-mixto-no-abre-la-hoja")
            omitir("cobro-exito-mixto: no se pudo abrir la hoja de cobro mixto")
            volcar("sin-hoja-venta-mixto")
            return
        }
        guard teclearEnLaHoja("50") else {
            omitir("cobro-exito-mixto: no se pudo escribir el efectivo en el teclado de la hoja; no se vende")
            volcar("sin-teclado-venta-mixto")
            cancelarHojaDeCobro()
            return
        }
        pausa(0.8)
        capturar("cobro-mixto-llena", nota: "paso 1: $50 en efectivo y el resto en tarjeta")
        guard let confirmar = confirmarDeLaHoja(prefijo: "Confirmar total", captura: "cobro-exito-mixto") else {
            cancelarHojaDeCobro()
            return
        }
        guard pulsarDeVenta(confirmar) else {
            omitir("cobro-exito-mixto: el botón «\(confirmar.label)» no se pudo pulsar")
            cancelarHojaDeCobro()
            return
        }
        pasoDeLaTerminal(captura: "cobro-exito-mixto")
        cerrarVentaConExito("cobro-exito-mixto", exigido: [porId("taquilla.exito.total")])
    }

    /// Escribe una referencia de aprobación INVENTADA en la hoja de tarjeta o mixto (si el campo existe).
    func llenarReferenciaDeTarjeta() {
        // El identificador se propaga del contenedor del campo (`CampoBT`) a su título, al campo y a su ayuda: `porId` traería el
        // primero (el título, que nunca tiene el teclado). Se pide el CAMPO de texto, no cualquier elemento con ese identificador.
        let referencia = app.textFields.matching(identifier: "taquilla.cobro.tarjeta.referencia").firstMatch
        if !referencia.exists {
            // El campo sale al tocar «Anotar referencia de la terminal (opcional)».
            let anotar = porId("taquilla.terminal.anotar-referencia")
            if anotar.waitForExistence(timeout: 4) && anotar.tocable { anotar.tap() }
        }
        guard referencia.waitForExistence(timeout: 4) else {
            omitir("cobro-tarjeta-llena (aviso): la hoja no trae el campo de referencia")
            return
        }
        _ = desplazarHasta(referencia, maximo: 3)
        // Si la hoja ya trae la referencia (la misma venta de la captura anterior), no se vuelve a teclear: salía «AUT-7421AUT-7421».
        if (referencia.value as? String) == "AUT7421" { return }
        escribir(referencia, "AUT7421")
        cerrarTeclado()
        pausa(0.6)
    }
}
