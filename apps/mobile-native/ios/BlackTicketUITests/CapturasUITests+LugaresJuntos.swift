import UIKit
import XCTest

// «Necesito un lugar accesible» y «No hay lugares juntos» en la ficha de «Gala en el Foro» (paridad con la web 401d84d8 y Android).
//
// `seed-ci.ts` siembra la zona «Mezanine»: dos filas (A y B) de 8 asientos con los pares ya vendidos, así que quedan libres 1, 3, 5 y 7
// de cada fila y nunca dos juntos. «Mejor lugar» con 2 boletos responde `together:false`; A-1, A-3 y B-1 son accesibles.
//
//   1. Se elige «Mezanine» en la lista de zonas y se fotografía el botón «Necesito un lugar accesible» (id `ficha.lugar-accesible`).
//   2. El botón abre «Elegir por lista» (`lista-lugares.solo-accesibles` encendido): se fotografía la lista, un asiento elegido y se
//      deselecciona.
//   3. Con 2 boletos y «Mejor lugar» se pide el apartado (`ficha.apartar`) y se fotografía la hoja «No hay lugares juntos»
//      (`sin-juntos.continuar`, `sin-juntos.otra-zona`). «Buscar otra zona» suelta los lugares (DELETE de los apartados) y deja la
//      ficha sin zona.
//
// Se corre con la ficha de la Gala recién abierta por segunda vez (modelo nuevo: un boleto y ninguna zona) y se sale de ella al
// terminar, así lo demás del perfil no ve ni la zona ni los dos boletos.
//
// EXCEPCIÓN ÚNICA a «jamás se toca Comprar» de este arnés: el paso 3 toca `ficha.apartar` por su id, sin pasar por `tocar` (que niega
// «comprar»). Solo APARTA dos lugares de la base desechable del CI (no cobra, no crea orden, no abre ningún pago): si el servidor
// respondiera `together:true` la app abriría la pantalla de pago y el flujo vuelve con «Atrás» sin tocar nada ahí. «Buscar otra zona»
// (o «Elegir otra vez») devuelve los lugares. Para quitar la excepción basta con borrar el paso 3.
//
// Todo con salidas anotadas (`omitir` + `volcar`): si un paso no se puede, queda dicho y el resto del perfil sigue.

extension CapturasUITests {

    func flujoDeLugaresJuntosYAccesible() {
        let zona = "Mezanine"
        guard tocarTextoConDesplazamiento(zona, intentos: 8) else {
            omitir("lugares-juntos: la ficha no trae la zona «\(zona)» (el seed de CI no la sembró o la lista no la mostró)")
            volcar("sin-zona-mezanine")
            return
        }
        pausa(1.5)
        if porId("mapa.completo.cerrar").exists {
            // Elegir la zona en la lista no abre el mapa; si lo hizo, se cierra y se sigue.
            salirDelMapaCompleto()
        }
        lugarAccesibleDeLaFicha()
        sinLugaresJuntosDeLaFicha()
    }

    /// La barra fija de compra tapa lo que queda detrás: el toque caía en «Comprar» y abría el pago. Se sube hasta que asome arriba de ella.
    private func sacarDeLaBarraDeCompra(_ elemento: XCUIElement) {
        let apartar = porId("ficha.apartar")
        for _ in 0..<4 {
            // 70 pt: el renglón «1 boleto · zona» y el margen de la barra, encima del botón.
            guard apartar.exists, elemento.exists, elemento.frame.maxY > apartar.frame.minY - 70 else { return }
            deslizarArriba(0.18)
            pausa(0.6)
        }
    }

    // MARK: 1 y 2. Necesito un lugar accesible

    private func lugarAccesibleDeLaFicha() {
        let boton = porId("ficha.lugar-accesible")
        guard desplazarHasta(boton, maximo: 8) else {
            omitir("lugar-accesible: no apareció «Necesito un lugar accesible» en «Tus boletos» (id ficha.lugar-accesible)")
            volcar("sin-boton-lugar-accesible")
            return
        }
        capturar("lugar-accesible-boton", nota: "«Necesito un lugar accesible» a la vista en «Tus boletos», fuera de «Más opciones»")
        sacarDeLaBarraDeCompra(boton)
        guard tocar(boton) else { return }
        let filtro = porId("lista-lugares.solo-accesibles")
        guard buscar([filtro], timeout: 12) != nil else {
            omitir("lugar-accesible-lista: el botón no abrió «Elegir por lista» (no apareció lista-lugares.solo-accesibles)")
            volcar("sin-lista-de-lugares")
            return
        }
        // Los estados de los asientos se piden al abrir: se espera a que se vayan «Cargando los asientos…».
        for _ in 0..<20 where porEtiqueta("Cargando los asientos").exists { pausa(0.5) }
        pausa(1.2)
        capturar("lugar-accesible-lista", nota: "«Elegir por lista» con «Solo accesibles» encendido: A-1, A-3 y B-1 de Mezanine (los libres accesibles)")

        let predicado = NSPredicate(format: "label BEGINSWITH %@", "Fila A · Asiento 1")
        let asiento = app.buttons.matching(predicado).firstMatch
        if asiento.exists, asiento.tocable {
            asiento.tap()
            pausa(1.0)
            capturar("lugar-accesible-elegido", nota: "un asiento accesible elegido: marca dorada y «1 de N» abajo")
            asiento.tap()
            pausa(0.8)
        } else {
            omitir("lugar-accesible-elegido: no se encontró el renglón «Fila A · Asiento 1» (accesible)")
        }
        let listo = porId("lista-lugares.listo")
        if listo.exists, listo.tocable {
            listo.tap()
        } else {
            app.swipeDown()
        }
        pausa(1.2)
    }

    // MARK: 3. No hay lugares juntos

    private func sinLugaresJuntosDeLaFicha() {
        let mas = botonPorEtiqueta("Un boleto más")
        guard desplazarHasta(mas, maximo: 8), mas.isEnabled else {
            omitir("sin-juntos: no hay «Un boleto más» tocable en la ficha con Mezanine elegida")
            volcar("sin-contador-de-boletos")
            return
        }
        sacarDeLaBarraDeCompra(mas)
        mas.tap()
        pausa(0.8)
        let mejor = porId("ficha.mejorLugar")
        if mejor.exists, mejor.tocable {
            mejor.tap()
            pausa(0.6)
        }
        let apartar = porId("ficha.apartar")
        guard buscar([apartar], timeout: 8) != nil, apartar.exists else {
            omitir("sin-juntos: no apareció el botón de apartar (id ficha.apartar)")
            volcar("sin-boton-apartar")
            return
        }
        if !apartar.tocable { _ = desplazarHasta(apartar, maximo: 4) }
        // Ver la nota del encabezado: solo aparta (base desechable del CI), no cobra ni abre un pago.
        apartar.tap()

        let continuar = porId("sin-juntos.continuar")
        if buscar([continuar], timeout: 25) != nil {
            pausa(1.2)
            capturar("sin-juntos", nota: "«No hay lugares juntos. Estos son los más cercanos.» con zona, fila y números, la cuenta atrás y «Continuar» / «Buscar otra zona»")
            let otra = porId("sin-juntos.otra-zona")
            if otra.exists, otra.tocable {
                otra.tap()
                pausa(2.0)
                capturar("sin-juntos-otra-zona", nota: "tras «Buscar otra zona»: los lugares se soltaron y se abre el mapa para elegir otra zona")
                if porId("mapa.completo.cerrar").exists { salirDelMapaCompleto() }
            } else {
                omitir("sin-juntos-otra-zona: no se pudo tocar «Buscar otra zona»")
            }
        } else {
            omitir("sin-juntos: no salió la hoja (el servidor no contestó together:false, o no apartó); se deja la ficha como estaba")
            volcar("sin-hoja-sin-juntos")
            soltarApartadoDeLaFicha()
        }
    }

    /// Si el apartado salió bien (la app abrió el pago o la barra dice «Continuar al pago»), se vuelve y se suelta sin tocar el pago.
    private func soltarApartadoDeLaFicha() {
        if porId("checkout.pagar").exists {
            let atras = botonPorEtiqueta("Atrás")
            if atras.exists { atras.tap() }
            pausa(1.5)
        }
        let otraVez = botonPorEtiqueta("Elegir otra vez")
        if otraVez.exists, otraVez.tocable {
            otraVez.tap()
            pausa(1.0)
        }
    }
}
