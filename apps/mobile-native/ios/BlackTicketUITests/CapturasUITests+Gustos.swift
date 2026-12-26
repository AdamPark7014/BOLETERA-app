import XCTest

// «¿Qué te gusta ver?», la fila «Para ti» con su motivo y «Mis gustos». Solo cambia lo que se guarda en el simulador.

extension CapturasUITests {

    func primeraVezYParaTi() {
        let listo = porId("gustos.listo")
        if !listo.waitForExistence(timeout: 12) {
            // Con un boleto cercano la app abre en Boletos: la pregunta espera a Inicio.
            _ = irAPestana("Inicio")
        }
        guard listo.waitForExistence(timeout: 20) else {
            omitir("primera-vez: no salió «¿Qué te gusta ver?» (ya se contestó en este simulador o hay menos de 3 gustos con foto)")
            return
        }
        pausa(2)
        capturar("primera-vez")
        let opciones = app.buttons.matching(identifier: "gustos.opcion")
        for i in 0..<min(3, opciones.count) where opciones.element(boundBy: i).isHittable {
            tocar(opciones.element(boundBy: i))
            pausa(0.4)
        }
        capturar("primera-vez-elegidos")
        tocar(listo)
        pausa(2)

        let porQue = app.buttons.matching(identifier: "gustos.por-que").firstMatch
        guard porQue.waitForExistence(timeout: 6), desplazarHasta(porQue, maximo: 5) else {
            omitir("inicio-para-ti: con esos gustos no hay al menos dos eventos por recomendar")
            subirAlInicio()
            return
        }
        capturar("inicio-para-ti")
        tocar(porQue)
        if botonPorEtiqueta("Más como este").waitForExistence(timeout: 6) {
            pausa(0.8)
            capturar("inicio-para-ti-porque")
        } else {
            omitir("inicio-para-ti-porque: no abrió la hoja «Lo ves porque»")
        }
        cerrarHojasAbiertas()
        let misGustos = botonPorEtiqueta("Mis gustos")
        if misGustos.exists, tocar(misGustos), porEtiqueta("Se basan en").waitForExistence(timeout: 6) {
            pausa(0.8)
            capturar("mis-gustos")
            capturarAlFinal("mis-gustos-final", maximo: 3, avisar: false)
            volver()
        } else {
            omitir("mis-gustos: el botón de «Para ti» no la abrió")
        }
        subirAlInicio()
    }
}
