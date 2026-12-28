import SwiftUI

/// «Por zona» con ventas: cada zona contra canal, tipo de comprador o día, en boletos o en dinero. Reemplaza a la lista simple
/// (la repite con más detalle), así que solo hay una sección con ese título. Gemela de `VentasCruzadas.kt` de Android.
struct PromotorCruceTarjeta: View {
    @Environment(\.piel) private var piel
    let cruce: PromotorCruce
    let zonas: [PromotorZona]
    @State private var dimension = 0
    @State private var unidad = 0
    @State private var verTodas = false

    private var enDinero: Bool { unidad == 1 }

    var body: some View {
        let c: V4Colores = piel.v4
        let elegida: PromotorCruceDimension = PromotorCruceDimension(rawValue: dimension) ?? .canal
        let t: PromotorCruceTabla = PromotorCruceLogica.tabla(cruce, por: elegida, enDinero: enDinero, zonas: zonas)
        let conVentas: Int = t.filas.filter { (f: PromotorCruceFila) -> Bool in f.total > 0 }.count
        let filas: [PromotorCruceFila] = verTodas ? t.filas : Array(t.filas.prefix(PromotorZonasOrden.visiblesAlInicio))
        V4PromotorTarjeta(espacio: 10) {
            V4PromotorTitulo(texto: "Por zona")
            Text("\(Formato.boletos(t.boletos)) · \(Formato.pesos(t.ingreso, decimales: 0)) en \(conVentas) de \(t.filas.count) zonas")
                .font(V4Rol.meta.font.monospacedDigit())
                .foregroundStyle(c.tx2)
                .fixedSize(horizontal: false, vertical: true)
            V4Segmentado(
                opciones: PromotorCruceDimension.allCases.map { (d: PromotorCruceDimension) -> String in d.titulo },
                seleccion: $dimension)
            V4Segmentado(opciones: ["Boletos", "Dinero"], seleccion: $unidad)
            Text(PromotorCruceLogica.explicacion(t, elegida))
                .font(V4Rol.meta.font)
                .foregroundStyle(c.tx2)
                .fixedSize(horizontal: false, vertical: true)
            ForEach(filas, id: \.zona) { (f: PromotorCruceFila) in
                linea
                PromotorCruceFilaView(fila: f, tabla: t, enDinero: enDinero)
            }
            if let titulo = PromotorZonasOrden.textoDelBoton(total: t.filas.count, verTodas: verTodas) {
                V4Boton(titulo: titulo, estilo: .tonal, alto: 48) {
                    withAnimation(V4Mov.suave) { verTodas.toggle() }
                }
            }
            if t.columnas.count > 1 {
                linea
                totales(t, elegida)
            }
        }
    }

    private var linea: some View {
        Rectangle().fill(piel.v4.line).frame(height: 1).accessibilityHidden(true)
    }

    private func totales(_ t: PromotorCruceTabla, _ d: PromotorCruceDimension) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("En total, por \(d.descripcion)")
                .font(V4Rol.etiqueta.font)
                .foregroundStyle(piel.v4.tx2)
            ForEach(t.columnas, id: \.clave) { (col: PromotorCruceColumna) in
                let parte: String = t.total > 0 ? " · \(Formato.pctTexto(Formato.pct(col.total * 100 / t.total)))" : ""
                PromotorDosTextos(
                    izquierda: col.etiqueta, derecha: PromotorCruceFilaView.texto(col.total, enDinero) + parte, fuerte: true)
            }
        }
    }
}

private struct PromotorCruceFilaView: View {
    @Environment(\.piel) private var piel
    @Environment(\.v4Tinte) private var tinte
    let fila: PromotorCruceFila
    let tabla: PromotorCruceTabla
    let enDinero: Bool

    static func texto(_ v: Double, _ enDinero: Bool) -> String {
        enDinero ? Formato.pesos(v, decimales: 0) : Formato.entero(Int(v.rounded()))
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            PromotorDosTextos(
                izquierda: fila.zona, derecha: fila.total > 0 ? Self.texto(fila.total, enDinero) : "Sin ventas", fuerte: true)
            if fila.aforo > 0 {
                V4PromotorBarra(fraccion: Double(fila.vendidos) / Double(fila.aforo), color: tinte.ev)
                Text("\(Formato.entero(fila.vendidos)) de \(Formato.entero(fila.aforo)) · \(Formato.pctTexto(Formato.pct(parte: fila.vendidos, total: fila.aforo))) del aforo")
                    .font(V4Rol.meta.font.monospacedDigit())
                    .foregroundStyle(piel.v4.tx2)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if tabla.unica == nil {
                // Solo lo que vendió: un renglón de ceros no dice nada.
                ForEach(Array(tabla.columnas.enumerated()), id: \.element.clave) { (item: (offset: Int, element: PromotorCruceColumna)) in
                    let v: Double = fila.porColumna.indices.contains(item.offset) ? fila.porColumna[item.offset] : 0
                    if v > 0 {
                        PromotorDosTextos(izquierda: item.element.etiqueta, derecha: Self.texto(v, enDinero), fuerte: false)
                    }
                }
            }
        }
        .padding(.vertical, 4)
    }
}

/// Un nombre a la izquierda y su cifra a la derecha; con letra grande, uno sobre otro.
private struct PromotorDosTextos: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    let izquierda: String
    let derecha: String
    let fuerte: Bool

    var body: some View {
        Group {
            if Adaptable.esLetraGrande(tamanoLetra) {
                VStack(alignment: .leading, spacing: 2) { nombre; cifra }
                    .frame(maxWidth: .infinity, alignment: .leading)
            } else {
                HStack(alignment: .firstTextBaseline, spacing: V4Espacio.s2) {
                    nombre
                    Spacer(minLength: V4Espacio.s2)
                    cifra.lineLimit(1).fixedSize(horizontal: true, vertical: false)
                }
            }
        }
        .accessibilityElement(children: .combine)
    }

    private var nombre: some View {
        Text(izquierda)
            .font(fuerte ? V4Rol.fuerte.font : V4Rol.meta.font)
            .foregroundStyle(fuerte ? piel.v4.tx : piel.v4.tx2)
            .fixedSize(horizontal: false, vertical: true)
    }

    private var cifra: some View {
        Text(derecha)
            .font((fuerte ? V4Rol.fuerte.font : V4Rol.meta.font).monospacedDigit())
            .foregroundStyle(piel.v4.tx)
    }
}

/// «Lo que queda por vender»: el dinero pendiente a precio de lista y las zonas que más tienen, arriba.
struct PromotorPorVenderTarjeta: View {
    @Environment(\.piel) private var piel
    let zonas: [PromotorZona]
    @State private var verTodas = false

    var body: some View {
        let p: PromotorPorVender = PromotorPorVender.de(zonas)
        if p.disponibles > 0 {
            let c: V4Colores = piel.v4
            let filas: [PromotorZonaPorVender] = verTodas ? p.zonas : Array(p.zonas.prefix(PromotorZonasOrden.visiblesAlInicio))
            V4PromotorTarjeta(espacio: 10) {
                V4PromotorTitulo(texto: "Lo que queda por vender")
                Text(Formato.pesos(p.importe, decimales: 0))
                    .v4(.cifraM)
                    .foregroundStyle(c.tx)
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
                Text(p.detalle)
                    .font(V4Rol.meta.font.monospacedDigit())
                    .foregroundStyle(c.tx2)
                    .fixedSize(horizontal: false, vertical: true)
                ForEach(filas) { (z: PromotorZonaPorVender) in
                    Rectangle().fill(c.line).frame(height: 1).accessibilityHidden(true)
                    VStack(alignment: .leading, spacing: 2) {
                        PromotorDosTextos(
                            izquierda: z.zona, derecha: z.disponibles > 0 ? Formato.pesos(z.importe, decimales: 0) : "Agotada", fuerte: true)
                        // Si no cabe en un renglón, se parte entre los dos datos, nunca «20 / % vendido».
                        V4Renglones([
                            "\(z.disponibles == 1 ? "Queda" : "Quedan") \(Formato.boletos(z.disponibles))",
                            Formato.pctTexto(Formato.pct(parte: z.vendidos, total: z.aforo)) + " vendido",
                        ])
                        .font(V4Rol.meta.font.monospacedDigit())
                        .foregroundStyle(c.tx2)
                    }
                }
                if let titulo = PromotorZonasOrden.textoDelBoton(total: p.zonas.count, verTodas: verTodas) {
                    V4Boton(titulo: titulo, estilo: .tonal, alto: 48) {
                        withAnimation(V4Mov.suave) { verTodas.toggle() }
                    }
                }
            }
        }
    }
}
