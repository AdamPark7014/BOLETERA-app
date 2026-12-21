import SwiftUI

// Promotor v4 · Entradas. Es el conteo de boletos escaneados en la puerta (`totals.checkedIn` y `checkedInLastHour`), no un aforo
// calculado: el anillo, «han entrado», «adentro ahora» y «salieron» dicen lo mismo, con las mismas palabras, que Puerta → En vivo.
// La maqueta no trae esta pantalla: sigue el molde de Ventas (anillo con sus cifras al lado, tarjetas planas y el selector arriba).

/// Lo que se ve en Entradas con datos del evento.
struct V4PromotorEntradasContenido: View {
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    let totales: PromotorTotales
    /// Entradas y salidas por día; vacío si no hubo lecturas.
    let puerta: [PromotorDiaPuerta]
    /// iPad y teléfono acostado: el anillo a un lado y los datos al otro.
    let dosColumnas: Bool
    /// iPad en pantalla completa: anillo más grande y letra de apoyo de al menos 14 pt.
    var tableta = false

    private var conteoPuerta: PromotorConteoPuerta {
        PromotorConteoPuerta.desde(totales: totales, puerta: puerta)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: V4Espacio.s4) {
            if totales.vendidos == 0 {
                sinVentas
            } else if dosColumnas {
                HStack(alignment: .top, spacing: V4Espacio.s4) {
                    V4PromotorEntradasAnillo(conteo: conteoPuerta, tableta: tableta)
                        .frame(maxWidth: .infinity)
                    VStack(spacing: V4Espacio.s4) {
                        cifrasSueltas
                        notaAlPie
                    }
                    .frame(maxWidth: .infinity)
                }
            } else {
                V4PromotorEntradasAnillo(conteo: conteoPuerta, tableta: tableta)
                cifrasSueltas
                notaAlPie
            }
            // Un evento de varias fechas se lee día por día; sin lecturas todavía, la sección no aparece.
            if !puerta.isEmpty {
                PromotorPuertaPorDia(dias: puerta)
            }
        }
    }

    private var sinVentas: some View {
        V4PromotorTarjeta(relleno: EdgeInsets(top: 28, leading: 20, bottom: 28, trailing: 20), espacio: 8) {
            VStack(spacing: V4Espacio.s2) {
                V4PromotorSinVentasMarca()
                Text("Todavía no hay boletos vendidos")
                    .v4(.seccion)
                    .multilineTextAlignment(.center)
                    .accessibilityAddTraits(.isHeader)
                V4PromotorSinVentasDetalle()
            }
            .frame(maxWidth: .infinity)
        }
    }

    /// «Última hora» y «Por entrar»: lado a lado, o uno sobre otro con letra grande.
    @ViewBuilder
    private var cifrasSueltas: some View {
        let movimiento: Bool = PromotorEntradasTexto.ultimaHoraTieneMovimiento(totales.adentroUltimaHora)
        if Adaptable.esLetraGrande(tamanoLetra) || dosColumnas {
            VStack(spacing: V4Espacio.s3) {
                V4PromotorDato(
                    etiqueta: "Última hora", valor: PromotorEntradasTexto.ultimaHora(totales.adentroUltimaHora), conMovimiento: movimiento)
                V4PromotorDato(etiqueta: "Por entrar", valor: Formato.entero(totales.porEntrar), conMovimiento: false)
            }
        } else {
            HStack(alignment: .top, spacing: V4Espacio.s3) {
                V4PromotorDato(
                    etiqueta: "Última hora", valor: PromotorEntradasTexto.ultimaHora(totales.adentroUltimaHora), conMovimiento: movimiento)
                V4PromotorDato(etiqueta: "Por entrar", valor: Formato.entero(totales.porEntrar), conMovimiento: false)
            }
        }
    }

    private var notaAlPie: some View {
        V4PromotorNota(texto: nota, tableta: tableta)
    }

    private var nota: String {
        if totales.adentro == 0 {
            return "Todavía no entra nadie. Verás aquí el conteo conforme escaneen los boletos en la puerta."
        }
        return "Cuenta los boletos ya escaneados en la puerta. Se actualiza solo cada \(PromotorAjustes.segundosRefresco) segundos."
    }
}

/// El adorno de «sin ventas»: un círculo con el glifo del boleto.
private struct V4PromotorSinVentasMarca: View {
    @Environment(\.piel) private var piel

    var body: some View {
        let c: V4Colores = piel.v4
        ZStack {
            Circle().fill(c.bg2)
            V4Glifo("ticket", .regular, tam: 30)
                .foregroundStyle(c.tx3)
        }
        .frame(width: 72, height: 72)
        .accessibilityHidden(true)
    }
}

private struct V4PromotorSinVentasDetalle: View {
    @Environment(\.piel) private var piel

    var body: some View {
        Text("Cuando se venda el primero, aquí verás cuántas personas van entrando.")
            .font(V4Rol.cuerpo.font)
            .foregroundStyle(piel.v4.tx2)
            .multilineTextAlignment(.center)
    }
}

/// Una nota de apoyo al pie.
struct V4PromotorNota: View {
    @Environment(\.piel) private var piel
    let texto: String
    var tableta = false

    var body: some View {
        Text(texto)
            .font(Font.custom(V4Fuente.regular, size: PromotorTableta.apoyo(base: 13, tableta: tableta), relativeTo: .footnote))
            .foregroundStyle(piel.v4.tx3)
            .frame(maxWidth: .infinity, alignment: .leading)
            .fixedSize(horizontal: false, vertical: true)
    }
}

/// Un dato grande y plano en su tarjeta: «Última hora  +35». Sin entradas en la última hora es un 0 neutro: un «+0» con color parecía un
/// movimiento que no hubo.
struct V4PromotorDato: View {
    @Environment(\.piel) private var piel
    @Environment(\.v4Tinte) private var tinte
    let etiqueta: String
    let valor: String
    let conMovimiento: Bool

    var body: some View {
        let c: V4Colores = piel.v4
        V4PromotorTarjeta(relleno: EdgeInsets(top: 12, leading: 16, bottom: 12, trailing: 16), espacio: 2) {
            Text(etiqueta)
                .font(V4Rol.etiqueta.font)
                .foregroundStyle(c.tx3)
                .lineLimit(2)
            Text(valor)
                .v4(.cifraL)
                .foregroundStyle(conMovimiento ? tinte.evInk : c.tx)
                .lineLimit(1)
                .minimumScaleFactor(0.6)
        }
        .accessibilityElement(children: .combine)
    }
}

/// El anillo de las personas que ya entraron sobre los boletos vendidos, con «han entrado», «adentro ahora» y «salieron». «Han entrado»,
/// no «dentro»: lo que hay dentro es entraron menos salieron y va en su propia fila.
struct V4PromotorEntradasAnillo: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    let conteo: PromotorConteoPuerta
    var tableta = false

    private var letraGrande: Bool { Adaptable.esLetraGrande(tamanoLetra) }

    private var lado: CGFloat { tableta && !letraGrande ? 160 : 118 }

    var body: some View {
        V4PromotorTarjeta(relleno: EdgeInsets(top: 16, leading: 18, bottom: 16, trailing: 18), espacio: 12) {
            if letraGrande {
                VStack(alignment: .leading, spacing: V4Espacio.s4) {
                    anillo
                    datos
                }
            } else {
                HStack(alignment: .center, spacing: 20) {
                    anillo
                    datos
                }
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(descripcion)
    }

    private var descripcion: String {
        var texto: String = PromotorEntradasTexto.descripcionDelAnillo(conteo)
        if conteo.conSalidas {
            texto += " Adentro ahora \(Formato.entero(conteo.adentro)). Salieron \(Formato.entero(conteo.salieron))."
        }
        return texto
    }

    private var anillo: some View {
        let c: V4Colores = piel.v4
        return V4PromotorAnillo(fraccion: conteo.fraccionEntraron, lado: lado, grosor: 12) {
            VStack(spacing: 0) {
                HStack(alignment: .firstTextBaseline, spacing: 1) {
                    Text("\(conteo.porcentajeEntraron)")
                        .v4(.cifraL)
                        .foregroundStyle(c.tx)
                        .lineLimit(1)
                        .minimumScaleFactor(0.5)
                    Text("%")
                        .font(V4Rol.etiqueta.font)
                        .foregroundStyle(c.tx)
                }
                Text(PromotorEntradasTexto.rotuloDelAnillo)
                    .font(V4Rol.meta.font)
                    .foregroundStyle(c.tx2)
                    .lineLimit(2)
                    .multilineTextAlignment(.center)
                    .minimumScaleFactor(0.8)
            }
            .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
            .padding(.horizontal, 14)
        }
    }

    private var datos: some View {
        let c: V4Colores = piel.v4
        return VStack(alignment: .leading, spacing: 0) {
            Text("Han entrado")
                .font(V4Rol.etiqueta.font)
                .foregroundStyle(c.tx3)
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    cifraEntraron.fixedSize(horizontal: true, vertical: false)
                    deVendidos.fixedSize(horizontal: true, vertical: false)
                }
                VStack(alignment: .leading, spacing: 0) {
                    cifraEntraron
                    deVendidos
                }
            }
            if conteo.conSalidas {
                fila("Adentro ahora", conteo.adentro)
                fila("Salieron", conteo.salieron)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var cifraEntraron: some View {
        Text(Formato.entero(conteo.entraron))
            .v4(.promotorCifra)
            .foregroundStyle(piel.v4.tx)
            .lineLimit(1)
            .minimumScaleFactor(0.5)
    }

    private var deVendidos: some View {
        Text("de \(Formato.entero(conteo.vendidos))")
            .font(Font.custom(V4Fuente.regular, size: 15, relativeTo: .subheadline))
            .foregroundStyle(piel.v4.tx3)
            .lineLimit(1)
    }

    private func fila(_ etiqueta: String, _ valor: Int) -> some View {
        let c: V4Colores = piel.v4
        return VStack(alignment: .leading, spacing: 0) {
            Rectangle()
                .fill(c.line)
                .frame(height: 1)
                .padding(.top, 8)
                .accessibilityHidden(true)
            HStack(alignment: .firstTextBaseline, spacing: V4Espacio.s2) {
                Text(etiqueta)
                    .font(V4Rol.etiqueta.font)
                    .foregroundStyle(c.tx3)
                Spacer(minLength: V4Espacio.s2)
                Text(Formato.entero(valor))
                    .v4(.promotorFila)
                    .foregroundStyle(c.tx)
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
            }
            .padding(.top, 9)
        }
    }
}
