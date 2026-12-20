import Observation
import SwiftUI

// M-EVENTOS (iOS) · «Duplicar evento»: una copia en borrador con fecha nueva. Gemelo de `HojaDuplicarEvento` (`HojasDeRiesgo.kt`).
// Copia zonas, precios, fases, artistas y tipos de comprador y recorre todos los horarios a la fecha nueva; no copia ventas ni
// boletos. Una copia es un evento nuevo: si el servidor no contestó bien se avisa que se revise la lista antes de volver a
// intentarlo, y una vez creada la copia el botón ya no puede crear otra.

// MARK: Modelo

@MainActor @Observable
final class AdminEvRiesgoDuplicarModelo {
    let evento: AdminEvEditable
    let servicio: AdminEventosServicio

    var duplicando: Bool = false
    var fallo: AdminEvRiesgoFallo? = nil
    /// La copia ya existe (aunque el servidor no haya devuelto su id): no se puede crear otra desde esta hoja.
    var yaSeCreo: Bool = false

    init(evento: AdminEvEditable, servicio: AdminEventosServicio) {
        self.evento = evento
        self.servicio = servicio
    }

    /// Crea la copia y devuelve su id. Con otra copia en curso, o ya creada, no hace nada.
    func duplicar(inicio: String, titulo: String) async -> String? {
        if duplicando || yaSeCreo { return nil }
        duplicando = true
        fallo = nil
        defer { duplicando = false }
        let cuerpo: [String: Any] = AdminEvEdicion.cuerpoDeDuplicado(inicio: inicio, titulo: titulo, zonaId: evento.zonaHoraria)
        do {
            let nuevo: String = try await servicio.duplicar(eventoId: evento.id, cuerpo)
            yaSeCreo = true
            if nuevo.isEmpty {
                fallo = AdminEvRiesgoFallo(
                    clase: AdminEvRiesgoFallo.Clase.general,
                    mensaje: "La copia ya se creó, pero no pudimos abrirla. Búscala como borrador en la lista de eventos.",
                    incierto: false)
                return nil
            }
            return nuevo
        } catch {
            if esCancelacion(error) { return nil }
            fallo = AdminEvRiesgoFallo.de(
                error, dudaSi: "Antes de volver a intentarlo, revisa en la lista de eventos si la copia ya existe.")
            return nil
        }
    }
}

// MARK: La hoja

@MainActor
struct AdminEvDuplicarHoja: View {
    let evento: AdminEvEditable
    let servicio: AdminEventosServicio
    let alDuplicar: (String) -> Void

    @Environment(\.dismiss) private var cerrar
    @State private var modelo: AdminEvRiesgoDuplicarModelo
    @State private var inicio: String
    @State private var titulo: String
    @State private var intento: Bool = false

    init(evento: AdminEvEditable, servicio: AdminEventosServicio, alDuplicar: @escaping (String) -> Void) {
        self.evento = evento
        self.servicio = servicio
        self.alDuplicar = alDuplicar
        let ahora: String = AdminEvFecha.ahoraEn(Date(), zonaId: evento.zonaHoraria)
        let propuesta: String = AdminEvRiesgoReglas.fechaPropuestaParaLaCopia(inicioLocal: evento.inicioLocal, ahoraLocal: ahora)
        self._modelo = State(initialValue: AdminEvRiesgoDuplicarModelo(evento: evento, servicio: servicio))
        self._inicio = State(initialValue: propuesta)
        self._titulo = State(initialValue: AdminEvEdicion.tituloDeCopia(evento.titulo))
    }

    /// Lo que falta, con la hora de ahora en la zona del recinto (la copia no puede quedar en el pasado).
    private var falta: String? {
        let ahora: String = AdminEvFecha.ahoraEn(Date(), zonaId: evento.zonaHoraria)
        return AdminEvEdicion.faltaDeDuplicado(inicio: inicio, titulo: titulo, ahoraLocal: ahora)
    }

    private var errorDeLaFecha: String? {
        if !intento { return nil }
        return AdminEvRiesgoReglas.errorDeLaFechaDeCopia(falta: falta, inicio: inicio)
    }

    private var errorDelTitulo: String? {
        if !intento { return nil }
        return AdminEvRiesgoReglas.errorDelTituloDeCopia(falta: falta)
    }

    var body: some View {
        AdminHojaMarco(titulo: "Duplicar evento", subtitulo: evento.titulo) {
            AdminV2Texto(
                texto:
                    "Copia las zonas, los precios, las fases, los artistas y los tipos de comprador, y recorre todos los horarios a la fecha nueva. No copia ventas ni boletos."
            )
            AdminEvCampoFecha(
                titulo: "Fecha de la copia", texto: $inicio, zonaId: evento.zonaHoraria, error: errorDeLaFecha)
            CampoBT(titulo: "Título de la copia", texto: $titulo, error: errorDelTitulo)
        }
        .scrollDismissesKeyboard(.interactively)
        .safeAreaInset(edge: .bottom, spacing: 0) {
            pie
        }
        .interactiveDismissDisabled(modelo.duplicando)
    }

    @ViewBuilder private var pie: some View {
        AdminEvPieFijo {
            if let f = modelo.fallo {
                AdminV2Aviso(texto: f.mensaje, tipo: .error)
            }
            if modelo.yaSeCreo {
                BotonBT(titulo: "Cerrar", estilo: .secundario) {
                    cerrar()
                }
            } else {
                BotonBT(titulo: "Crear la copia", icono: "ph_copy", cargando: modelo.duplicando) {
                    crear()
                }
            }
        }
    }

    private func crear() {
        intento = true
        if falta != nil { return }
        let inicioElegido: String = inicio
        let tituloElegido: String = titulo
        Task {
            let nuevo: String? = await modelo.duplicar(inicio: inicioElegido, titulo: tituloElegido)
            if let nuevo {
                alDuplicar(nuevo)
                cerrar()
            }
        }
    }
}
