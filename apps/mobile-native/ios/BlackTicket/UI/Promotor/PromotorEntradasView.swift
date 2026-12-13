import SwiftUI

/// Entradas: cuántas personas ya pasaron por la puerta y cuántas entraron en la última hora.
/// Es el conteo de boletos escaneados en el acceso (`totals.checkedIn` y `totals.checkedInLastHour`), no un aforo
/// calculado. Se actualiza solo cada 30 s mientras la pestaña está a la vista, y al jalar o tocar «Actualizar».
@MainActor
struct PromotorEntradasView: View {
    @Environment(\.piel) private var piel
    @Environment(\.api) private var api

    let evento: PromotorEvento
    let eventos: PromotorEventosModelo
    let resumen: PromotorResumenModelo

    var body: some View {
        ScrollView {
            VStack(spacing: 14) {
                PromotorAvisoRefresco(resumen: resumen)
                PromotorActualizado(
                    actualizado: resumen.actualizado,
                    refrescando: resumen.refrescando,
                    alActualizar: actualizar
                )
                contenido
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 12)
            .frame(maxWidth: 720)
            .frame(maxWidth: .infinity)
        }
        .background(piel.fondo)
        .promotorVigilar(eventoId: evento.id, eventos: eventos, resumen: resumen)
    }

    @ViewBuilder
    private var contenido: some View {
        if resumen.eventoId != evento.id {
            EstadoCargandoView(texto: "Cargando entradas…")
        } else {
            switch resumen.estado {
            case .inicial, .cargando:
                EstadoCargandoView(texto: "Cargando entradas…")
            case .fallo(let detalle, let sinSenal):
                EstadoErrorView(mensaje: detalle, sinSenal: sinSenal, reintentar: actualizar)
            case .listo(let datos):
                PromotorEntradasContenido(totales: datos.totales)
            }
        }
    }

    private func actualizar() {
        Task { @MainActor in
            await resumen.cargar(api: api, eventoId: evento.id)
        }
    }
}

private struct PromotorEntradasContenido: View {
    @Environment(\.piel) private var piel
    let totales: PromotorTotales

    var body: some View {
        if totales.vendidos == 0 {
            EstadoVacioView(
                icono: "ticket",
                titulo: "Todavía no hay boletos vendidos",
                detalle: "Cuando se venda el primero, aquí verás cuántas personas van entrando.",
                color: PromotorColores.azulEntradas
            )
            .tarjeta(piel)
        } else {
            VStack(spacing: 14) {
                PromotorAnilloEntradas(totales: totales)
                HStack(alignment: .top, spacing: 12) {
                    PromotorDato(
                        etiqueta: "Última hora",
                        valor: "+\(Formato.entero(totales.adentroUltimaHora))",
                        color: PromotorColores.azulEntradas
                    )
                    PromotorDato(
                        etiqueta: "Por entrar",
                        valor: Formato.entero(totales.porEntrar),
                        color: piel.tinta
                    )
                }
                Text(nota)
                    .font(Tipografia.texto(13))
                    .foregroundStyle(piel.tintaSuave)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
    }

    private var nota: String {
        if totales.adentro == 0 {
            return "Todavía no entra nadie. Verás aquí el conteo conforme escaneen los boletos en la puerta."
        }
        return "Cuenta los boletos ya escaneados en la puerta. Se actualiza solo cada \(PromotorAjustes.segundosRefresco) segundos."
    }
}

/// Anillo grande: personas dentro sobre boletos vendidos.
struct PromotorAnilloEntradas: View {
    @Environment(\.piel) private var piel
    let totales: PromotorTotales

    var body: some View {
        VStack(spacing: 14) {
            PromotorAnillo(
                fraccion: totales.fraccionAdentro,
                color: PromotorColores.azulClaro,
                pista: piel.sobreDestacado.opacity(0.16),
                grosor: 14
            ) {
                VStack(spacing: 2) {
                    Text(Formato.entero(totales.adentro))
                        .font(Tipografia.cifra(48, .heavy))
                        .foregroundStyle(piel.sobreDestacado)
                        .lineLimit(1)
                        .minimumScaleFactor(0.5)
                    Text("personas dentro")
                        .font(Tipografia.texto(14))
                        .foregroundStyle(piel.sobreDestacado.opacity(0.85))
                }
                .padding(.horizontal, 24)
            }
            .frame(width: 190, height: 190)
            Text("\(Formato.pctTexto(totales.porcentajeAdentro)) de los \(Formato.entero(totales.vendidos)) boletos vendidos")
                .font(Tipografia.texto(14))
                .foregroundStyle(piel.sobreDestacado)
                .multilineTextAlignment(.center)
        }
        .padding(.vertical, 24)
        .padding(.horizontal, 20)
        .frame(maxWidth: .infinity)
        .background(piel.destacado, in: RoundedRectangle(cornerRadius: 24, style: .continuous))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(
            "\(totales.adentro) personas dentro, \(totales.porcentajeAdentro) por ciento de los \(totales.vendidos) boletos vendidos."
        )
    }
}
