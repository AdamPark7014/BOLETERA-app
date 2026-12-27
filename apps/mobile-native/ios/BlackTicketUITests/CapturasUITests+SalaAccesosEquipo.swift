import UIKit
import XCTest

// Pantallas nuevas del Perfil que solo se MIRAN (21-12-2026):
//   · Promotor › «Con Black Ticket»: «Sala con Black Ticket» (conversaciones del evento con el equipo) y «Accesos» (cuentas de la
//     taquilla y la puerta por sucursal).
//   · Admin › Administración: «Equipo» (quién entra a la app y con qué rol; ve admin y gerente de recinto, solo administración da de
//     alta y de baja).
//
// REGLAS (solo lectura): no se toca «Agregar a alguien» ni ninguna fila del Equipo (tocarla abre «¿Dar de baja a esta persona?»), ni
// ninguna fila de Accesos (abre «Deshabilitar» y «Contraseña nueva»), ni «Marcar resuelto» / «Reabrir» / «Enviar» de la Sala. En la Sala
// solo se abren la lista, «Resueltas», el formulario de «Nueva conversación» (vacío, sin escribir) y, si hay, una conversación para leerla.

extension CapturasUITests {

    // MARK: - Ayudas

    /// Espera (hasta `maximo` s) a que se vaya el texto de carga de una hoja.
    private func esperarQueTermineDeCargar(_ texto: String, maximo: TimeInterval = 25) {
        let carga = porEtiqueta(texto)
        let limite = Date().addingTimeInterval(maximo)
        while carga.exists && Date() < limite { pausa(1) }
        pausa(1.5)
    }

    /// Abre una fila del Perfil (por su título) y espera su hoja. Devuelve si se abrió; si no, anota el motivo y no deja nada abierto.
    private func abrirFilaDelPerfil(_ titulo: String, captura: String) -> Bool {
        let fila = filaDeEventos(titulo)
        guard desplazarHasta(fila, maximo: 10) else {
            omitir("\(captura): el Perfil no trae la fila «\(titulo)» (¿la cuenta no la ve?)")
            volcar("sin-fila-\(captura)")
            return false
        }
        // Al bajar de más, la fila queda detrás del título fijo: tocarla ahí no abría nada.
        for _ in 0..<3 where fila.frame.midY < 190 {
            app.swipeDown(velocity: .slow)
            pausa(0.5)
        }
        pausa(0.6)
        capturar("perfil-\(captura)-fila", nota: "la fila «\(titulo)» en el Perfil")
        tocarVisible(fila)
        pausa(1.5)
        guard hojaDeEventosAbierta(timeout: 10) else {
            omitir("\(captura): al tocar «\(titulo)» no se abrió su hoja")
            volcar("sin-hoja-\(captura)")
            return false
        }
        return true
    }

    // MARK: - Admin: Equipo

    /// Desde el Perfil del Admin ya abierto: la fila «Equipo» y su lista. Termina en el Perfil. Solo lectura.
    func capturarEquipoDelPerfil() {
        guard abrirFilaDelPerfil("Equipo", captura: "equipo") else { return }
        esperarQueTermineDeCargar("Buscando al equipo")
        capturar("equipo", nota: "la lista del equipo con su rol y correo; solo se mira (no se toca «Agregar a alguien» ni ninguna fila)")
        capturarAlFinal("equipo-abajo", maximo: 4, avisar: false)
        cerrarHojaDeEventos()
        pausa(1)
    }

    // MARK: - Promotor: Sala y Accesos

    /// Desde el Perfil del Promotor ya abierto: la Sala (lista, Resueltas, formulario vacío y una conversación si hay). Termina en el Perfil.
    func capturarSalaDelPromotor() {
        guard abrirFilaDelPerfil("Sala", captura: "sala") else { return }
        esperarQueTermineDeCargar("Abriendo la sala")
        capturar("sala", nota: "la sala del evento: resumen, «Nueva conversación», Abiertas y Resueltas")
        capturarAlFinal("sala-abajo", maximo: 4, avisar: false)

        // Resueltas (solo cambia el filtro) y de vuelta a Abiertas.
        let resueltas = botonPorEtiqueta("Resueltas", exacto: false)
        if resueltas.exists, resueltas.tocable {
            tocarVisible(resueltas)
            pausa(1.2)
            capturar("sala-resueltas", nota: "el filtro «Resueltas»")
            let abiertas = botonPorEtiqueta("Abiertas", exacto: false)
            if abiertas.exists, abiertas.tocable {
                tocarVisible(abiertas)
                pausa(1)
            }
        } else {
            omitir("sala-resueltas: la sala no trae el filtro «Resueltas»")
        }

        // Una conversación (la primera fila de la lista, debajo de los filtros), solo para leerla.
        abrirPrimeraConversacionDeLaSala()

        // El formulario de «Nueva conversación»: vacío; se vuelve a la lista sin escribir ni enviar.
        let nueva = botonPorEtiqueta("Nueva conversación", exacto: false)
        if nueva.exists, nueva.tocable {
            tocarVisible(nueva)
            pausa(1.5)
            capturar("sala-nueva", nota: "el formulario de «Nueva conversación», vacío; NO se escribe ni se envía")
            let lista = botonPorEtiqueta("Conversaciones", exacto: false)
            if lista.exists, lista.tocable {
                tocarVisible(lista)
                pausa(1.2)
            }
        } else {
            omitir("sala-nueva: la sala no ofrece «Nueva conversación» (esta cuenta no puede abrir conversaciones)")
        }
        cerrarHojaDeEventos()
        pausa(1)
    }

    /// Abre la primera conversación de la lista (la fila que queda debajo de los filtros «Abiertas» y «Resueltas») y la fotografía. No toca
    /// «Marcar resuelto», «Reabrir» ni «Enviar»: vuelve con «Conversaciones».
    private func abrirPrimeraConversacionDeLaSala() {
        let abiertas = botonPorEtiqueta("Abiertas", exacto: false)
        guard abiertas.exists else { return }
        let conocidos: [String] = [
            "Abiertas", "Resueltas", "Nueva conversación", "Conversaciones", "Cerrar", "Enviar", "Marcar resuelto", "Reabrir"
        ]
        let debajoDe: CGFloat = abiertas.frame.maxY
        var fila: XCUIElement?
        for boton in app.buttons.allElementsBoundByIndex where boton.exists {
            let marco = boton.frame
            if marco.isEmpty || marco.minY <= debajoDe { continue }
            let etiqueta: String = boton.label
            if etiqueta.isEmpty { continue }
            if conocidos.contains(where: { (c: String) -> Bool in etiqueta.hasPrefix(c) }) { continue }
            if !boton.tocable { continue }
            fila = boton
            break
        }
        guard let conversacion = fila else {
            omitir("sala-conversacion: la sala no tiene conversaciones abiertas que leer (lista vacía)")
            return
        }
        tocarVisible(conversacion)
        pausa(3)
        if botonPorEtiqueta("Conversaciones", exacto: false).exists {
            capturar("sala-conversacion", nota: "una conversación del evento, solo para leerla; no se responde ni se marca resuelta")
            capturarAlFinal("sala-conversacion-abajo", maximo: 4, avisar: false)
            let lista = botonPorEtiqueta("Conversaciones", exacto: false)
            if lista.exists {
                if !lista.tocable { subirAlInicio(3) }
                tocarDelMapa(lista)
                pausa(1.5)
            }
        } else {
            omitir("sala-conversacion: al tocar la primera fila no se abrió una conversación (no apareció «Conversaciones»)")
            volcar("sin-conversacion-sala")
        }
    }

    /// Desde el Perfil del Promotor ya abierto: «Accesos» (las cuentas de la taquilla y la puerta por sucursal). Termina en el Perfil. Solo lectura.
    func capturarAccesosDelPromotor() {
        guard abrirFilaDelPerfil("Accesos", captura: "accesos") else { return }
        esperarQueTermineDeCargar("Buscando los accesos")
        capturar("accesos", nota: "las cuentas de taquilla y puerta por sucursal; solo se mira (no se toca ninguna fila: abre «Deshabilitar»)")
        capturarAlFinal("accesos-abajo", maximo: 5, avisar: false)
        cerrarHojaDeEventos()
        pausa(1)
    }
}
