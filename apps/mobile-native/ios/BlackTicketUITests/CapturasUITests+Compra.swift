import UIKit
import XCTest

/// RONDA 7 · Compra completa del comprador hasta el boleto con su QR (`testCompra`).
///
/// Es la ÚNICA prueba que puede pulsar «Comprar», «Pagar» y «Simular pago», y solo si el script la lanza con `BT_COMPRA=1`. Corre en
/// la base DESECHABLE del runner y contra el API del CI, que en `NODE_ENV=development` y sin credenciales del banco está en MODO
/// DE DEMOSTRACIÓN de pagos (`payments/config` devuelve `demo: true`): no hay tarjeta real, no hay cargo, y «Simular pago» llama a
/// `POST orders/:id/demo-confirm`. Aun así, la prueba NO paga si la pantalla de Pago no trae el aviso «Modo demostración» (si algún
/// día el runner apunta a un API con pasarela real, aquí se detiene antes de tocar «Pagar»).
///
/// Va DESPUÉS de las demás pruebas de la variante (el script la pone al final) para que el boleto nuevo no cambie las cifras que
/// ven Admin, Promotor, Taquilla y Puerta. El evento es «Concierto de Prueba» (sin mapa, sin asientos): no es la «Función de hoy»
/// de la taquilla, la puerta y el promotor, ni la «Gala en el Foro» del mapa. El método de pago (`BT_COMPRA_METODO`) se reparte
/// entre variantes: tarjeta, SPEI u OXXO.
extension CapturasUITests {

    /// El «Comprar» del pie de la ficha. R7 (run 50491299821, iPhone vertical): `BEGINSWITH «Comprar»` también casaba con la tarjeta
    /// «Comprar en reventa, Boletos de otros compradores…», que sale ANTES en el árbol: se tocaba esa y se abría REVENTA en vez del Pago.
    var botonComprarDelPie: XCUIElement {
        let predicado = NSPredicate(
            format: "label BEGINSWITH[c] %@ AND NOT (label BEGINSWITH[c] %@)", "Comprar", "Comprar en reventa"
        )
        return app.buttons.matching(predicado).firstMatch
    }

    /// Pulsa un botón de la compra que `tocar` negaría por su etiqueta («Comprar», «Pagar $…», «Simular pago»). Solo con `BT_COMPRA=1`.
    @discardableResult
    func pulsarDeCompra(_ elemento: XCUIElement) -> Bool {
        guard compraAutorizada, elemento.exists else { return false }
        _ = desplazarHasta(elemento, maximo: 6)
        if elemento.tocable {
            tocarVisible(elemento)
        } else if elemento.isHittable {
            elemento.tap()
        } else {
            // Botón fijo en el pie de la pantalla que `tocable` no da por visible: se toca por su centro (existe y está activo).
            guard elemento.isEnabled else { return false }
            elemento.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
        }
        return true
    }

    /// Girar el teléfono en Pago no pierde lo elegido: 6 meses al acostar y SPEI al volver a vertical. Deja elegida la tarjeta a un pago.
    private func giroEnPago(_ pagar: XCUIElement) {
        /// El botón de pagar tarda en volver mientras el servidor recalcula el total.
        func espera(_ condicion: () -> Bool) -> Bool {
            let limite = Date().addingTimeInterval(15)
            while !condicion() && Date() < limite { pausa(0.5) }
            return condicion()
        }
        func girar(_ orientacion: UIDeviceOrientation) {
            XCUIDevice.shared.orientation = orientacion
            pausa(2.5)
        }
        /// Acostado, el gesto normal empieza sobre la barra de «Pagar» y no mueve la página: aquí va corto y por el centro.
        func bajarAcostado(_ veces: Int) {
            for _ in 0..<veces {
                deslizarArriba(0.28)
                pausa(0.7)
            }
        }
        func elegirAcostado(_ texto: String) -> Bool {
            let opcion = app.buttons.matching(predicadoDeTexto(texto, exacto: false)).firstMatch
            for _ in 0..<8 {
                // Toda la opción a la vista, sin asomar por el borde de abajo.
                if opcion.exists, opcion.frame.minY > 70, opcion.frame.maxY < app.frame.height - 24, tocar(opcion) {
                    pausa(0.9)
                    return true
                }
                bajarAcostado(1)
            }
            return false
        }
        let meses = porId("checkout.resumen-pago")
        guard tocarTextoConDesplazamiento("6 meses"), espera({ meses.exists }) else {
            omitir("compra-giro: no se pudieron elegir 6 meses; no se comprobó el giro en Pago")
            volcar("giro-sin-meses")
            return
        }
        let elegido: String = meses.label
        capturar("compra-giro-1-vertical", nota: "antes de girar: \(elegido)")

        girar(.landscapeLeft)
        if !espera({ pagar.exists && pagar.isEnabled && meses.exists && meses.label == elegido }) {
            volcar("giro-falla-meses")
            XCTFail("Al acostar el teléfono en Pago se perdieron los 6 meses elegidos")
        }
        if app.navigationBars["Pago"].exists {
            volcar("giro-falla-diseno")
            XCTFail("Con el teléfono acostado salió el Pago anterior")
        }
        // El total va fijo, junto al botón: debe verse entero sin deslizar.
        if !(pagar.exists && pagar.isHittable && pagar.label.contains("$")) {
            volcar("giro-falla-total")
            XCTFail("Con el teléfono acostado no se ve «Pagar» con el total")
        }
        capturar("compra-giro-2-acostado", nota: "acostado: \(elegido)")
        bajarAcostado(12)
        capturar("compra-giro-3-acostado-abajo", nota: "acostado, al final: el total del desglose")
        for _ in 0..<12 { deslizarAbajo(0.28) }

        if elegirAcostado("Transferencia SPEI"), espera({ pagar.exists && pagar.label.contains("Generar referencia") }) {
            capturar("compra-giro-4-acostado-spei")
            girar(.portrait)
            if !espera({ pagar.exists && pagar.label.contains("Generar referencia") }) {
                volcar("giro-falla-spei")
                XCTFail("Al volver a vertical en Pago se perdió la transferencia elegida")
            }
            capturar("compra-giro-5-vertical-spei")
        } else {
            omitir("compra-giro: acostado no se pudo elegir SPEI; no se comprobó el regreso a vertical")
            volcar("giro-sin-spei")
            girar(.portrait)
        }
        // Como estaba: tarjeta a un pago.
        subirAlInicio(4)
        _ = tocarTextoConDesplazamiento("Tarjeta")
        _ = tocarTextoConDesplazamiento("1 pago")
        subirAlInicio(3)
    }

    @objc func testCompra() {
        sufijoResumen = "-compra"
        perfil = "comprador"
        guard compraAutorizada else {
            omitir("compra: BT_COMPRA no vale 1; no se compra nada")
            return
        }
        guard iniciar(rol: "comprador") else { return }

        // 1. «Concierto de Prueba» (sin mapa): se busca por nombre y se abre su ficha.
        var abrio = false
        if irAPestana("Buscar"), buscarEnComprador("concierto") {
            abrio = abrirEvento(["Concierto de Prueba"])
        }
        guard abrio else {
            omitir("compra: no se abrió la ficha de «Concierto de Prueba»")
            volcar("sin-ficha-compra")
            return
        }

        // 2. La primera zona con boletos (cada zona es un botón «Nombre, $… por boleto, …»).
        // En vertical se prefiere VIP: su precio alcanza los meses sin intereses que comprueba el giro en Pago.
        let zonas = app.buttons.matching(NSPredicate(format: "label CONTAINS %@", " por boleto"))
        _ = zonas.firstMatch.waitForExistence(timeout: 10)
        let vip = zonas.matching(NSPredicate(format: "label BEGINSWITH %@", "VIP")).firstMatch
        let zona: XCUIElement = !horizontal && vip.exists ? vip : zonas.firstMatch
        // El pie fijo («Elige una zona») tapa la segunda zona: se sube la página hasta librarlo, o el toque cae en el pie.
        let pie = porId("comprar-elige-zona")
        for _ in 0..<4 where zona.exists && pie.exists && zona.frame.maxY > pie.frame.minY - 16 {
            deslizarArriba(0.3)
            pausa(0.8)
        }
        guard zona.exists, desplazarHasta(zona, maximo: 8), tocar(zona) else {
            omitir("compra: no se encontró ninguna zona con boletos para elegir")
            volcar("sin-zona-compra")
            return
        }
        pausa(1.5)
        // Ronda 1: la ficha con la zona elegida (cantidad y total en el pie).
        capturar("compra-zona-elegida", nota: "zona elegida: cantidad y total en el pie de la ficha")
        // Maqueta 85: el desglose desplegado sobre «Comprar». Solo se abre y se cierra: no cobra ni aparta nada.
        let verDesglose = porId("ficha.ver-desglose")
        if verDesglose.waitForExistence(timeout: 4), tocar(verDesglose) {
            pausa(1)
            capturar("compra-desglose", nota: "desglose en línea del pie de la ficha (maqueta 85)")
            _ = tocar(verDesglose)
            pausa(0.5)
        } else {
            omitir("compra-desglose: no se encontró «Ver desglose» en el pie de la ficha")
        }

        // 3. «Comprar» (el botón principal del pie de la ficha; apagado mientras no hay zona).
        let comprar = botonComprarDelPie
        // En un iPhone de 375 pt el primer toque a veces no elige la zona (la pantalla seguía asentándose tras el último deslizar):
        // la barra sigue en «Elegir boletos». Elegir la misma zona dos veces es inocuo, así que se repite una vez con la pantalla quieta.
        if !comprar.waitForExistence(timeout: 4) {
            omitir("compra: la barra no pasó a «Comprar» tras el primer toque a la zona; se repite el toque")
            volcar("zona-sin-elegir")
            pausa(1.0)
            _ = desplazarHasta(zona, maximo: 3)
            _ = tocar(zona)
            pausa(1.5)
        }
        let limiteComprar = Date().addingTimeInterval(15)
        while !(comprar.exists && comprar.isEnabled) && Date() < limiteComprar { pausa(0.5) }
        guard comprar.exists, comprar.isEnabled, pulsarDeCompra(comprar) else {
            // `label` de un elemento que no existe registra «Failed to get matching snapshot» y tapa el motivo real: solo se lee si está.
            let etiquetaDelPie: String = comprar.exists ? comprar.label : "el botón no existe"
            omitir("compra: «Comprar» no se pudo pulsar tras elegir la zona (\(etiquetaDelPie))")
            volcar("sin-comprar")
            return
        }

        // 4. Pago. Apartar los lugares puede tardar (reto de seguridad del API y apartado).
        let pagar = porId("checkout.pagar")
        guard pagar.waitForExistence(timeout: 90) else {
            omitir("compra-pago: tras «Comprar» no apareció la pantalla de Pago (checkout.pagar) en 90 s")
            volcar("sin-pago")
            return
        }
        pausa(1.5)
        // Solo se paga si la pantalla dice que es de demostración (sin cargo real).
        guard buscar([porEtiqueta("Modo demostración")], timeout: 6) != nil else {
            omitir("compra: la pantalla de Pago no trae «Modo demostración»; NO se paga (el API no está en modo demo)")
            volcar("pago-sin-modo-demo")
            return
        }
        if !horizontal { giroEnPago(pagar) }
        // Método: tarjeta (por omisión), SPEI u OXXO.
        switch metodoDeCompra {
        case "spei":
            if !tocarTexto("Transferencia SPEI", espera: 5) { omitir("compra-pago: no se encontró «Transferencia SPEI»") }
        case "oxxo":
            if !tocarTexto("Efectivo en OXXO", espera: 5) { omitir("compra-pago: no se encontró «Efectivo en OXXO»") }
        default:
            if !tocarTexto("Tarjeta", exacto: true, espera: 3) {
                // La tarjeta ya viene elegida: no es un fallo.
                pausa(0.2)
            }
        }
        pausa(1.2)
        subirAlInicio(2)
        capturar("compra-pago", nota: "método \(metodoDeCompra), datos precargados y modo demostración")
        desplazar(1)
        capturarSiCambio("compra-pago-abajo", motivo: "El pago cabe en una pantalla: bajar no cambió nada")
        subirAlInicio(2)

        // 5. «Pagar $…» / «Generar referencia»: crea la orden PENDIENTE.
        let limitePagar = Date().addingTimeInterval(20)
        while !(pagar.exists && pagar.isEnabled) && Date() < limitePagar { pausa(0.5) }
        guard pagar.isEnabled, pulsarDeCompra(pagar) else {
            omitir("compra-pago-pendiente: el botón de pagar no se pudo pulsar (etiqueta «\(pagar.label)»)")
            volcar("sin-pagar")
            return
        }

        // 6. Pendiente: con tarjeta «¿Ya pagaste?» (en DEBUG la hoja del banco no se abre sola); con SPEI/OXXO la referencia.
        let yaPague = porId("checkout.ya-pague")
        let revisar = porId("checkout.revisar-pago")
        guard buscar([yaPague, revisar], timeout: 60) != nil else {
            omitir("compra-pago-pendiente: tras pagar no apareció «Sí, ya pagué» ni «Revisar si ya se pagó»")
            volcar("sin-pendiente")
            return
        }
        pausa(1.5)
        capturar("compra-pago-pendiente", nota: "orden PENDIENTE, método \(metodoDeCompra)")

        // 7. «Simular pago (solo pruebas)»: confirma la orden sin banco (POST orders/:id/demo-confirm).
        let simular = porId("checkout.simular-pago")
        guard simular.waitForExistence(timeout: 10), pulsarDeCompra(simular) else {
            omitir("compra-pago-confirmado: no se encontró «Simular pago (solo pruebas)» (¿el API no dijo demo: true?)")
            volcar("sin-simular-pago")
            return
        }

        // 8. «¡Pago confirmado!».
        guard porId("checkout.pagado").waitForExistence(timeout: 60) else {
            omitir("compra-pago-confirmado: tras simular el pago no apareció «¡Pago confirmado!»")
            volcar("sin-pago-confirmado")
            return
        }
        pausa(1.5)
        capturar("compra-pago-confirmado")

        // 9. «Ver mis boletos»: puede abrir el detalle de la orden nueva o la lista de Boletos.
        let verBoletos = porId("checkout.ver-mis-boletos")
        guard verBoletos.waitForExistence(timeout: 8), tocar(verBoletos) else {
            omitir("compra-boleto-nuevo: no se encontró «Ver mis boletos»")
            volcar("sin-ver-mis-boletos")
            return
        }
        pausa(3)
        let marcasDelDetalle: [XCUIElement] = [
            porEtiqueta("El código se genera en este"), botonPorEtiqueta("Transferir"), botonPorEtiqueta("Poner en reventa")
        ]
        if buscar(marcasDelDetalle, timeout: 12) != nil {
            // Fue directo al detalle del boleto nuevo.
            pausa(2)
            capturar("compra-boleto-detalle-qr")
            volver()
            pausa(1.5)
            if buscar([porEtiqueta("Todavía no hay boletos aquí"), app.buttons.firstMatch], timeout: 6) != nil {
                capturar("compra-boleto-nuevo")
            }
        } else {
            // Se quedó en la lista de Boletos, con el boleto nuevo arriba.
            _ = irAPestana("Boletos")
            pausa(2)
            capturarPantalla("compra-boleto-nuevo", esperando: [app.buttons.matching(NSPredicate(format: "label CONTAINS[c] %@", "Concierto de Prueba")).firstMatch], timeout: 12)
            if abrirBoleto(["Concierto de Prueba"]) {
                capturar("compra-boleto-detalle-qr")
                volver()
            } else {
                omitir("compra-boleto-detalle-qr: no se abrió el detalle del boleto nuevo")
                volcar("sin-detalle-boleto-nuevo")
            }
        }

        // 10. Salida de la compra: «Inicio» abre la cartelera, sin la hoja de Pago ni la compra encima.
        guard irAPestana("Inicio") else {
            volcar("salida-sin-inicio")
            XCTFail("Después de comprar no se pudo ir a «Inicio»")
            return
        }
        pausa(2)
        if pagar.exists || porId("checkout.pagado").exists {
            volcar("salida-con-compra-encima")
            XCTFail("Después de comprar, «Inicio» sigue mostrando la compra")
        }
        capturar("compra-salida-inicio", nota: "después de comprar, «Inicio» abre la cartelera")
    }
}
