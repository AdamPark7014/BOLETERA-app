import SwiftUI

/// Entradas: cuántas personas ya pasaron por la puerta y cuántas entraron en la última hora.
/// Es el conteo de boletos escaneados en el acceso (`totals.checkedIn` y `totals.checkedInLastHour`), no un aforo
/// calculado. Se actualiza solo cada 30 s mientras la pestaña está a la vista, y al jalar o tocar «Actualizar».
/// El diseño es el de v4 (`UI/V4/V4PromotorEntradas.swift`); aquí solo vive la carga y los estados.
@MainActor
struct PromotorEntradasView: View {
    @Environment(\.api) private var api
    @Environment(\.verticalSizeClass) private var claseVertical
    @Environment(\.horizontalSizeClass) private var claseHorizontal

    let evento: PromotorEvento
    let eventos: PromotorEventosModelo
    let resumen: PromotorResumenModelo
    /// El título, el renglón de apoyo y el selector de evento que van arriba de la pantalla.
    let cabecera: V4PromotorCabecera

    /// Ancho de la zona de contenido: hasta que se mide se supone un teléfono de pie (una columna).
    @State private var ancho: CGFloat = 390

    private var telefonoApaisado: Bool { claseVertical == .compact }

    /// iPad en pantalla completa: anillo y letra de apoyo a su tamaño.
    private var tableta: Bool {
        PromotorTableta.esTableta(horizontal: claseHorizontal, vertical: claseVertical)
    }

    var body: some View {
        V4PromotorPagina(
            columnaMax: PromotorMedidas.columnaDeEntradas(telefonoApaisado: telefonoApaisado),
            alRefrescar: { await resumen.cargar(api: api, eventoId: evento.id) }
        ) {
            cabecera
            V4PromotorAvisoRefresco(resumen: resumen)
            contenido
            V4PromotorActualizado(
                actualizado: resumen.actualizado,
                refrescando: resumen.refrescando,
                alActualizar: actualizar
            )
        }
        .background(
            GeometryReader { (geo: GeometryProxy) in
                Color.clear.preference(key: PromotorAnchoClave.self, value: geo.size.width)
            }
        )
        .onPreferenceChange(PromotorAnchoClave.self) { (nuevo: CGFloat) in
            if nuevo > 0 && nuevo != ancho { ancho = nuevo }
        }
        .promotorVigilar(eventoId: evento.id, eventos: eventos, resumen: resumen)
    }

    @ViewBuilder
    private var contenido: some View {
        if resumen.eventoId != evento.id {
            V4PromotorEsqueleto(texto: "Cargando entradas…", conSelector: false)
        } else {
            switch resumen.estado {
            case .inicial, .cargando:
                V4PromotorEsqueleto(texto: "Cargando entradas…", conSelector: false)
            case .fallo(let detalle, let sinSenal):
                V4PromotorEstadoVacio(
                    titulo: sinSenal
                        ? (PromotorEstadosLista.titulo(.sinSenal) ?? "Sin señal")
                        : "No pudimos cargar las entradas",
                    detalle: sinSenal ? PromotorEstadosLista.detalleSinSenal : detalle,
                    estado: sinSenal ? .sinSenal : .errorServidor,
                    conSoporte: false,
                    alActualizar: actualizar
                )
            case .listo(let datos):
                V4PromotorEntradasContenido(
                    totales: datos.totales,
                    puerta: datos.puerta,
                    dosColumnas: PromotorMedidas.entradasEnDosColumnas(ancho: ancho, telefonoApaisado: telefonoApaisado),
                    tableta: tableta
                )
            }
        }
    }

    private func actualizar() {
        Task { @MainActor in
            await resumen.cargar(api: api, eventoId: evento.id)
        }
    }
}
