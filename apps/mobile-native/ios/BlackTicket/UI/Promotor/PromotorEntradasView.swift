import SwiftUI

/// Entradas: cuántas personas ya pasaron por la puerta y cuántas entraron en la última hora.
/// Es el conteo de boletos escaneados en el acceso (`totals.checkedIn` y `totals.checkedInLastHour`), no un aforo
/// calculado. Se actualiza solo cada 30 s mientras la pestaña está a la vista, y al jalar o tocar «Actualizar».
@MainActor
struct PromotorEntradasView: View {
    @Environment(\.piel) private var piel
    @Environment(\.api) private var api
    @Environment(\.verticalSizeClass) private var claseVertical
    @Environment(\.horizontalSizeClass) private var claseHorizontal

    let evento: PromotorEvento
    let eventos: PromotorEventosModelo
    let resumen: PromotorResumenModelo

    /// Ancho de la zona de contenido: hasta que se mide se supone un teléfono de pie (una columna).
    @State private var ancho: CGFloat = 390

    private var telefonoApaisado: Bool { claseVertical == .compact }

    /// iPad en pantalla completa (PR3-02): anillo y letra de apoyo a su tamaño.
    private var tableta: Bool {
        PromotorTableta.esTableta(horizontal: claseHorizontal, vertical: claseVertical)
    }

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
                    dosColumnas: PromotorMedidas.entradasEnDosColumnas(ancho: ancho, telefonoApaisado: telefonoApaisado),
                    tableta: tableta)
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
    /// iPad en pantalla completa: anillo más grande y letra de apoyo de al menos 14 pt (PR3-02).
    var tableta = false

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
                color: piel.acento
            )
            .tarjeta(piel)
        } else if dosColumnas {
            HStack(alignment: .top, spacing: 16) {
                PromotorAnilloEntradas(conteo: conteoPuerta, tableta: tableta)
                    .frame(maxWidth: .infinity)
                VStack(spacing: 14) {
                    tarjetaAdentro
                    datoUltimaHora
                    datoPorEntrar
                    notaAlPie
                }
                .frame(maxWidth: .infinity)
            }
        } else {
            VStack(spacing: 14) {
                PromotorAnilloEntradas(conteo: conteoPuerta)
                tarjetaAdentro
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

    /// Una sola fuente con Puerta → En vivo (PR4-01): han entrado (el anillo), adentro ahora y salieron.
    private var conteoPuerta: PromotorConteoPuerta {
        PromotorConteoPuerta.desde(totales: totales, puerta: puerta)
    }

    /// «Adentro ahora» y «Salieron» solo cuando el servidor mandó lecturas por día: sin ellas no se sabe cuántos salieron.
    @ViewBuilder
    private var tarjetaAdentro: some View {
        if conteoPuerta.conSalidas {
            PromotorAdentroTarjeta(conteo: conteoPuerta)
        }
    }

    /// Sin entradas en la última hora es un 0 neutro: un «+0» en azul parecía un movimiento que no hubo (PR-13).
    private var datoUltimaHora: some View {
        PromotorDato(
            etiqueta: "Última hora",
            valor: PromotorEntradasTexto.ultimaHora(totales.adentroUltimaHora),
            color: PromotorEntradasTexto.ultimaHoraTieneMovimiento(totales.adentroUltimaHora)
                ? piel.acento : piel.tinta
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
            .font(Tipografia.texto(PromotorTableta.apoyo(base: 13, tableta: tableta)))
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

/// «Adentro ahora» (entraron − salieron) y «Salieron»: las mismas palabras y la misma cuenta que Puerta → En vivo.
struct PromotorAdentroTarjeta: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    let conteo: PromotorConteoPuerta

    var body: some View {
        Group {
            if Adaptable.esLetraGrande(tamanoLetra) {
                VStack(alignment: .leading, spacing: 10) { cifras }
            } else {
                HStack(alignment: .top, spacing: 12) { cifras }
            }
        }
        .padding(.vertical, 12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .overlay(alignment: .top) {
            Rectangle().fill(piel.borde).frame(height: 1)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(
            "Adentro ahora \(Formato.entero(conteo.adentro)). Han entrado \(Formato.entero(conteo.entraron)) y salieron \(Formato.entero(conteo.salieron))."
        )
    }

    @ViewBuilder
    private var cifras: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text("Adentro ahora")
                .font(Tipografia.texto(14))
                .foregroundStyle(piel.tintaSuave)
            Text(Formato.entero(conteo.adentro))
                .font(Tipografia.cifra(34, .bold))
                .foregroundStyle(piel.acento)
                .lineLimit(1)
                .minimumScaleFactor(0.6)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        VStack(alignment: .leading, spacing: 4) {
            Text("Salieron")
                .font(Tipografia.texto(14))
                .foregroundStyle(piel.tintaSuave)
            Text(Formato.entero(conteo.salieron))
                .font(Tipografia.cifra(34, .bold))
                .foregroundStyle(piel.tinta)
                .lineLimit(1)
                .minimumScaleFactor(0.6)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// Anillo grande: personas que ya entraron sobre boletos vendidos. «Han entrado», no «dentro»: lo que hay dentro es
/// entraron − salieron y va en su propia tarjeta (PR4-01).
struct PromotorAnilloEntradas: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    let conteo: PromotorConteoPuerta
    /// iPad en pantalla completa (PR3-02): el anillo crece y la cifra con él.
    var tableta = false

    var body: some View {
        VStack(spacing: 14) {
            PromotorAnillo(
                fraccion: conteo.fraccionEntraron,
                color: PromotorColores.verdeClaro,
                pista: piel.sobreDestacado.opacity(0.16),
                grosor: 14
            ) {
                VStack(spacing: 2) {
                    Text(Formato.entero(conteo.entraron))
                        .font(Tipografia.cifra(tableta ? 64 : 48, .heavy))
                        .foregroundStyle(piel.sobreDestacado)
                        .lineLimit(1)
                        .minimumScaleFactor(0.5)
                    // Centrado y sin partirse a media palabra, también con letra grande.
                    Text(PromotorEntradasTexto.rotuloDelAnillo)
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
            Text("\(Formato.pctTexto(conteo.porcentajeEntraron)) de los \(Formato.entero(conteo.vendidos)) boletos vendidos")
                .font(Tipografia.texto(14))
                .foregroundStyle(piel.sobreDestacado)
                .multilineTextAlignment(.center)
        }
        .padding(.vertical, 24)
        .padding(.horizontal, 20)
        .frame(maxWidth: .infinity)
        .background(piel.destacado, in: RoundedRectangle(cornerRadius: 24, style: .continuous))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(PromotorEntradasTexto.descripcionDelAnillo(conteo))
    }

    private var lado: CGFloat {
        PromotorTableta.ladoDelAnillo(
            adentro: conteo.entraron, letraGrande: Adaptable.esLetraGrande(tamanoLetra), tableta: tableta)
    }
}
