import SwiftUI

// «Ventas por día» del detalle de un evento (pestaña Días). Ronda 7 (ADM-R5-01 y ADM-R5-03):
//  - la fecha bajo cada barra es corta («sáb 12») y no se corta con «…»;
//  - los días en cero se quedan (con barra vacía) y la gráfica, las barras horizontales y la lista llevan EL MISMO orden:
//    cronológico, el más nuevo al final;
//  - con letra grande, o si el valor y la fecha no caben en su columna, la gráfica pasa a una fila por día
//    (fecha, barra, valor): nada se encima;
//  - las barras son de un morado sólido con contraste (nada de lila al 55 %) y las letras, de la tinta suave de la piel.
// La decisión de qué cabe y el orden viven en `AdminVentasPorDiaR7` (Data/AdminRonda7.swift) y están probados.

/// Mide el ancho del bloque para saber cuántas columnas caben.
private struct AdminAnchoDiasClave: PreferenceKey {
    static let defaultValue: CGFloat = 0

    static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) {
        let siguiente: CGFloat = nextValue()
        if siguiente > 0 { value = siguiente }
    }
}

struct AdminVentasPorDiaSeccion: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    /// Los días del evento tal como llegan del API (solo los que traen venta se usan).
    let dias: [PromotorDia]
    /// Hasta que se mide, se supone un teléfono vertical.
    @State private var anchoMedido: CGFloat = 358

    /// Relleno de la tarjeta: va dentro del ancho medido.
    private let relleno: CGFloat = 14

    private var serieDeLaGrafica: [AdminDiaVenta] {
        AdminVentasPorDiaR7.serie(dias, maximo: AdminVentasPorDiaR7.diasDeLaGrafica)
    }

    private var serieDeLaLista: [AdminDiaVenta] {
        AdminVentasPorDiaR7.serie(dias, maximo: AdminVentasPorDiaR7.diasDeLaLista)
    }

    private var disposicion: AdminDisposicionDias {
        AdminVentasPorDiaR7.disposicion(
            escalaDeLetra: Adaptable.escalaDeLetra(tamanoLetra),
            ancho: max(0, anchoMedido - 2 * relleno),
            serie: serieDeLaGrafica)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            AdminSeccionTitulo(titulo: "Ventas por día")
            contenido
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .background {
            GeometryReader { (geo: GeometryProxy) in
                Color.clear.preference(key: AdminAnchoDiasClave.self, value: geo.size.width)
            }
        }
        .onPreferenceChange(AdminAnchoDiasClave.self) { (ancho: CGFloat) in
            if ancho > 0 && abs(ancho - anchoMedido) > 0.5 { anchoMedido = ancho }
        }
    }

    @ViewBuilder private var contenido: some View {
        if AdminVentasPorDiaR7.hayGrafica(serieDeLaGrafica) {
            if disposicion == AdminDisposicionDias.barrasVerticales {
                AdminBarrasVerticalesDias(serie: serieDeLaGrafica)
                    .tarjeta(piel, relleno: relleno)
                listaDeDias
            } else {
                // La fila por día ya trae fecha, barra, valor y boletos: la lista de abajo sería lo mismo otra vez.
                AdminBarrasHorizontalesDias(serie: serieDeLaLista)
                    .tarjeta(piel, relleno: relleno)
            }
        } else {
            listaDeDias
        }
    }

    private var listaDeDias: some View {
        VStack(spacing: 6) {
            ForEach(serieDeLaLista) { (dia: AdminDiaVenta) in
                AdminFilaDato(
                    titulo: PromotorFechas.etiquetaDia(dia.id),
                    valor: AdminVentasPorDiaR7.textoDelDia(dia))
            }
        }
        .tarjeta(piel, relleno: relleno)
    }
}

// MARK: Columnas (letra normal)

/// Una columna por día: el valor encima, la barra y la fecha debajo. Cada día mide lo mismo de ancho.
struct AdminBarrasVerticalesDias: View {
    @Environment(\.piel) private var piel
    let serie: [AdminDiaVenta]

    private let alturaDeBarras: CGFloat = 104
    private let anchoMaximoDeBarra: CGFloat = 56

    private var colorDeBarra: Color { Color(hex: AdminPaletaR7.barraDeDia) }

    private func colorDeLetra(_ dia: AdminDiaVenta) -> Color {
        dia.esUltimo ? piel.tinta : Color(hex: AdminPaletaR7.etiquetaDeGrafica(piel.hex))
    }

    private func fuenteDeLetra(_ dia: AdminDiaVenta) -> Font {
        dia.esUltimo ? Tipo.etiquetaNegrita : Tipo.etiqueta
    }

    private func altoDeLaBarra(_ dia: AdminDiaVenta, techo: Double) -> CGFloat {
        let fraccion: Double = AdminVentasPorDiaR7.fraccion(dia.ingreso, techo: techo)
        let alto: CGFloat = alturaDeBarras * CGFloat(fraccion)
        // Un día con venta pequeña no desaparece: al menos 3 pt. Un día en cero deja solo la pista vacía.
        return dia.tieneVentas ? max(alto, 3) : 0
    }

    private func columna(_ dia: AdminDiaVenta, techo: Double) -> some View {
        VStack(spacing: Esp.mini) {
            Text(AdminVentasPorDiaR7.valorCorto(dia))
                .font(fuenteDeLetra(dia))
                .foregroundStyle(colorDeLetra(dia))
                .lineLimit(1)
                .minimumScaleFactor(0.75)
                .tnum()
            ZStack(alignment: .bottom) {
                RoundedRectangle(cornerRadius: 4, style: .continuous)
                    .fill(piel.borde)
                    .frame(height: alturaDeBarras)
                RoundedRectangle(cornerRadius: 4, style: .continuous)
                    .fill(colorDeBarra)
                    .frame(height: altoDeLaBarra(dia, techo: techo))
            }
            .frame(maxWidth: anchoMaximoDeBarra)
            Text(dia.etiqueta)
                .font(fuenteDeLetra(dia))
                .foregroundStyle(colorDeLetra(dia))
                .lineLimit(1)
                .minimumScaleFactor(0.75)
        }
        .frame(maxWidth: .infinity)
    }

    var body: some View {
        let techo: Double = AdminVentasPorDiaR7.techo(serie)
        HStack(alignment: .bottom, spacing: AdminVentasPorDiaR7.separacionDeColumnas) {
            ForEach(serie) { (dia: AdminDiaVenta) in
                columna(dia, techo: techo)
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Gráfica de ventas por día")
        .accessibilityValue(AdminVentasPorDiaR7.resumenAccesible(serie))
    }
}

// MARK: Filas (letra grande o poco ancho)

/// Una fila por día: «sáb 12», la barra y el valor a la derecha; los boletos (o «Sin ventas») debajo. Si ni así caben
/// la fecha y el valor en un renglón, el valor baja y, en último caso, también la barra: nada se corta con «…».
struct AdminBarrasHorizontalesDias: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    let serie: [AdminDiaVenta]

    private var colorDeBarra: Color { Color(hex: AdminPaletaR7.barraDeDia) }

    /// Ancho que se le reserva a la fecha para que las barras de todas las filas arranquen en el mismo punto.
    private var anchoDeLaFecha: CGFloat {
        var mayor: CGFloat = 0
        let escala: CGFloat = Adaptable.escalaDeLetra(tamanoLetra)
        for dia in serie {
            mayor = max(mayor, AdminVentasPorDiaR7.anchoEstimado(dia.etiqueta, puntos: 14, escala: escala))
        }
        return mayor
    }

    private func fecha(_ dia: AdminDiaVenta) -> some View {
        Text(dia.etiqueta)
            .font(Tipografia.texto(14, dia.esUltimo ? .bold : .semibold))
            .foregroundStyle(piel.tinta)
            .lineLimit(1)
            .fixedSize(horizontal: true, vertical: false)
    }

    private func valor(_ dia: AdminDiaVenta) -> some View {
        Text(AdminVentasPorDiaR7.valorCompleto(dia))
            .font(Tipografia.cifra(16, dia.esUltimo ? .bold : .semibold))
            .foregroundStyle(piel.tinta)
            .lineLimit(1)
            .fixedSize(horizontal: true, vertical: false)
    }

    private func barra(_ dia: AdminDiaVenta, techo: Double) -> some View {
        AdminBarraAvance(
            avance: AdminVentasPorDiaR7.fraccion(dia.ingreso, techo: techo),
            color: colorDeBarra,
            alto: 10)
    }

    @ViewBuilder private func boletos(_ dia: AdminDiaVenta) -> some View {
        let texto: String = AdminVentasPorDiaR7.textoDeBoletos(dia)
        if !texto.isEmpty {
            Text(texto)
                .font(Tipografia.texto(13))
                .foregroundStyle(piel.tintaSuave)
                .tnum()
        }
    }

    private func fila(_ dia: AdminDiaVenta, techo: Double) -> some View {
        VStack(alignment: .leading, spacing: Esp.mini) {
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .center, spacing: Esp.s) {
                    fecha(dia).frame(minWidth: anchoDeLaFecha, alignment: .leading)
                    barra(dia, techo: techo).frame(minWidth: 40, maxWidth: .infinity)
                    valor(dia)
                }
                VStack(alignment: .leading, spacing: Esp.mini) {
                    HStack(alignment: .firstTextBaseline, spacing: Esp.s) {
                        fecha(dia)
                        Spacer(minLength: Esp.s)
                        valor(dia)
                    }
                    barra(dia, techo: techo)
                }
                VStack(alignment: .leading, spacing: Esp.mini) {
                    fecha(dia)
                    valor(dia)
                    barra(dia, techo: techo)
                }
            }
            boletos(dia)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(dia.etiqueta)
        .accessibilityValue(AdminVentasPorDiaR7.textoDelDia(dia))
    }

    var body: some View {
        let techo: Double = AdminVentasPorDiaR7.techo(serie)
        VStack(alignment: .leading, spacing: Esp.m) {
            ForEach(serie) { (dia: AdminDiaVenta) in
                fila(dia, techo: techo)
            }
        }
    }
}
