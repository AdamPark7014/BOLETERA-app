import SwiftUI

/// Entradas: cuántas personas ya pasaron por la puerta y cuántas entraron en la última hora.
/// Es el conteo de boletos escaneados en el acceso (`totals.checkedIn` y `totals.checkedInLastHour`), no un aforo
/// calculado. Se actualiza solo cada 30 s mientras la pestaña está a la vista, y al jalar o tocar «Actualizar».
@MainActor
struct PromotorEntradasView: View {
    @Environment(\.piel) private var piel
    @Environment(\.api) private var api
    @Environment(\.verticalSizeClass) private var claseVertical

    let evento: PromotorEvento
    let eventos: PromotorEventosModelo
    let resumen: PromotorResumenModelo

    /// Ancho de la zona de contenido: hasta que se mide se supone un teléfono de pie (una columna).
    @State private var ancho: CGFloat = 390

    private var telefonoApaisado: Bool { claseVertical == .compact }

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
            .padding(.top, 12)
            .padding(.bottom, 24)
            .columnaCentrada(maximo: PromotorMedidas.columnaDeEntradas(telefonoApaisado: telefonoApaisado))
        }
        .background(piel.fondo)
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
            EstadoCargandoView(texto: "Cargando entradas…")
        } else {
            switch resumen.estado {
            case .inicial, .cargando:
                EstadoCargandoView(texto: "Cargando entradas…")
            case .fallo(let detalle, let sinSenal):
                EstadoErrorView(mensaje: detalle, sinSenal: sinSenal, reintentar: actualizar)
            case .listo(let datos):
                PromotorEntradasContenido(
                    totales: datos.totales,
                    puerta: datos.puerta,
                    dosColumnas: PromotorMedidas.entradasEnDosColumnas(ancho: ancho, telefonoApaisado: telefonoApaisado))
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
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    let totales: PromotorTotales
    /// Entradas y salidas por día; vacío si no hubo lecturas.
    let puerta: [PromotorDiaPuerta]
    /// iPad y teléfono acostado: el anillo a un lado y los datos al otro (PR-03).
    let dosColumnas: Bool

    var body: some View {
        VStack(spacing: 14) {
            conteo
            // Un evento de varias fechas se lee día por día; sin lecturas todavía, la sección no aparece.
            if !puerta.isEmpty {
                PromotorPuertaPorDia(dias: puerta)
            }
        }
    }

    @ViewBuilder
    private var conteo: some View {
        if totales.vendidos == 0 {
            EstadoVacioView(
                icono: "ticket",
                titulo: "Todavía no hay boletos vendidos",
                detalle: "Cuando se venda el primero, aquí verás cuántas personas van entrando.",
                color: PromotorColores.azulEntradas
            )
            .tarjeta(piel)
        } else if dosColumnas {
            HStack(alignment: .top, spacing: 16) {
                PromotorAnilloEntradas(totales: totales)
                    .frame(maxWidth: .infinity)
                VStack(spacing: 14) {
                    datoUltimaHora
                    datoPorEntrar
                    notaAlPie
                }
                .frame(maxWidth: .infinity)
            }
        } else {
            VStack(spacing: 14) {
                PromotorAnilloEntradas(totales: totales)
                if Adaptable.esLetraGrande(tamanoLetra) {
                    VStack(spacing: 12) {
                        datoUltimaHora
                        datoPorEntrar
                    }
                } else {
                    HStack(alignment: .top, spacing: 12) {
                        datoUltimaHora
                        datoPorEntrar
                    }
                }
                notaAlPie
            }
        }
    }

    /// Sin entradas en la última hora es un 0 neutro: un «+0» en azul parecía un movimiento que no hubo (PR-13).
    private var datoUltimaHora: some View {
        PromotorDato(
            etiqueta: "Última hora",
            valor: PromotorEntradasTexto.ultimaHora(totales.adentroUltimaHora),
            color: PromotorEntradasTexto.ultimaHoraTieneMovimiento(totales.adentroUltimaHora)
                ? PromotorColores.azulEntradas : piel.tinta
        )
    }

    private var datoPorEntrar: some View {
        PromotorDato(
            etiqueta: "Por entrar",
            valor: Formato.entero(totales.porEntrar),
            color: piel.tinta
        )
    }

    private var notaAlPie: some View {
        Text(nota)
            .font(Tipografia.texto(13))
            .foregroundStyle(piel.tintaSuave)
            .frame(maxWidth: .infinity, alignment: .leading)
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
    @Environment(\.dynamicTypeSize) private var tamanoLetra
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
                    // Centrado y sin partirse a media palabra, también con letra grande.
                    Text("personas dentro")
                        .font(Tipografia.texto(14))
                        .foregroundStyle(piel.sobreDestacado.opacity(0.85))
                        .multilineTextAlignment(.center)
                        .lineLimit(2)
                        .minimumScaleFactor(0.8)
                }
                .padding(.horizontal, 24)
                .frame(maxWidth: .infinity)
            }
            .frame(width: lado, height: lado)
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

    private var lado: CGFloat {
        PromotorEntradasTexto.ladoDelAnillo(adentro: totales.adentro, letraGrande: Adaptable.esLetraGrande(tamanoLetra))
    }
}
