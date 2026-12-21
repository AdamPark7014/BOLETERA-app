import SwiftUI

/// «Por tipo de comprador» en Ventas: adulto, niño, INAPAM… con su barra, sus boletos y lo que dejó, y el detalle por zona al
/// tocar un renglón. La cuenta la hace el API (`promoter/events/:id/buyer-types`); aquí solo se pinta.
///
/// Cuándo se ve (la misma regla de la web): con dos tipos o más y con ventas. Con un solo tipo, o sin ventas, no hay nada que
/// comparar y la sección no aparece. Mientras carga no se reserva espacio (es un dato de apoyo y no debe mover lo demás); si
/// falla, dice qué pasó con «Reintentar», salvo que la cuenta no tenga permiso.
struct PromotorTiposSeccion: View {
    @Environment(\.api) private var api

    let modelo: PromotorTiposModelo
    let eventoId: String

    var body: some View {
        if modelo.eventoId == eventoId {
            cuerpo
        }
    }

    @ViewBuilder
    private var cuerpo: some View {
        switch modelo.estado {
        case .inicial, .cargando:
            EmptyView()
        case .fallo(let mensaje, let sinSenal):
            if !modelo.sinPermiso {
                V4PromotorTarjeta(espacio: 12) {
                    V4PromotorTitulo(texto: "Por tipo de comprador")
                    PromotorTiposError(mensaje: mensaje, sinSenal: sinSenal) {
                        Task { @MainActor in await modelo.cargar(api: api, eventoId: eventoId) }
                    }
                }
            }
        case .listo(let datos):
            if datos.seMuestra {
                V4PromotorTarjeta(relleno: EdgeInsets(top: 14, leading: 16, bottom: 6, trailing: 16), espacio: 4) {
                    V4PromotorTitulo(texto: "Por tipo de comprador")
                        .padding(.bottom, 4)
                    PromotorTiposLista(datos: datos, eventoId: eventoId)
                }
            }
        }
    }
}

/// El error de la sección, con su «Reintentar».
private struct PromotorTiposError: View {
    @Environment(\.piel) private var piel
    let mensaje: String
    let sinSenal: Bool
    let reintentar: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: V4Espacio.s3) {
            Text(sinSenal ? PromotorEstadosLista.detalleSinSenal : mensaje)
                .font(V4Rol.cuerpo.font)
                .foregroundStyle(piel.v4.tx2)
                .fixedSize(horizontal: false, vertical: true)
            V4Boton(titulo: "Reintentar", estilo: .tonal, alto: 48, ancho: false, accion: reintentar)
        }
    }
}

/// Los tipos, uno abajo del otro, con un solo renglón abierto a la vez (cambiar de evento lo cierra).
private struct PromotorTiposLista: View {
    @Environment(\.piel) private var piel
    let datos: PromotorVentasPorTipo
    let eventoId: String
    @State private var abierto: String?

    var body: some View {
        VStack(spacing: 0) {
            ForEach(0..<datos.tipos.count, id: \.self) { (posicion: Int) in
                let tipo: PromotorTipoVendido = datos.tipos[posicion]
                if posicion > 0 {
                    Rectangle()
                        .fill(piel.v4.line)
                        .frame(height: 1)
                        .accessibilityHidden(true)
                }
                PromotorFilaTipo(
                    tipo: tipo,
                    abierta: abierto == tipo.tipo,
                    alTocar: {
                        withAnimation(V4Mov.suave) {
                            abierto = PromotorTiposLogica.alternar(abierto: abierto, tocado: tipo.tipo)
                        }
                    }
                )
            }
        }
        .onChange(of: eventoId) { _, _ in abierto = nil }
    }
}

/// Un tipo: nombre y porcentaje arriba, la barra, «N boletos» y el dinero. Si trae zonas, se abre al tocarlo.
private struct PromotorFilaTipo: View {
    @Environment(\.piel) private var piel
    @Environment(\.v4Tinte) private var tinte
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    let tipo: PromotorTipoVendido
    let abierta: Bool
    let alTocar: () -> Void

    private var conDetalle: Bool { !tipo.zonas.isEmpty }

    var body: some View {
        if conDetalle {
            Button(action: alTocar) {
                renglon
            }
            .buttonStyle(.plain)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(PromotorTiposLogica.descripcion(tipo))
            .accessibilityValue(abierta ? "Abierto" : "Cerrado")
            .accessibilityHint(abierta ? "Toca para ocultar las zonas" : "Toca para ver las zonas")
            .accessibilityAddTraits(.isButton)
        } else {
            renglon
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(PromotorTiposLogica.descripcion(tipo))
        }
    }

    private var renglon: some View {
        let c: V4Colores = piel.v4
        return VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .firstTextBaseline, spacing: V4Espacio.s2) {
                Text(tipo.tipo)
                    .font(V4Rol.fuerte.font)
                    .foregroundStyle(c.tx)
                    .lineLimit(2)
                    .multilineTextAlignment(.leading)
                Spacer(minLength: V4Espacio.s2)
                Text(PromotorTiposLogica.porcentajeTexto(tipo.porcentaje))
                    .font(Font.custom(V4Fuente.semibold, size: 14, relativeTo: .subheadline).monospacedDigit())
                    .foregroundStyle(c.tx)
                    .lineLimit(1)
                if conDetalle {
                    V4Glifo("caret-down", .regular, tam: 14)
                        .foregroundStyle(c.tx3)
                        .rotationEffect(.degrees(abierta ? 180 : 0))
                }
            }
            V4PromotorBarra(fraccion: PromotorTiposLogica.avance(tipo.porcentaje), color: tinte.ev)
            dosTextos(Formato.boletos(tipo.boletos), PromotorTiposLogica.ingresoTexto(tipo))
            if abierta {
                VStack(spacing: 2) {
                    // Las columnas de las zonas dicen qué son (antes eran dos números sueltos).
                    PromotorEncabezadoZonasDeTipo()
                    ForEach(0..<tipo.zonas.count, id: \.self) { (posicion: Int) in
                        PromotorFilaZonaDeTipo(zona: tipo.zonas[posicion])
                    }
                }
                .padding(.leading, V4Espacio.s4)
                .padding(.top, 2)
            }
        }
        .padding(.vertical, 12)
        .frame(maxWidth: .infinity, alignment: .leading)
        .contentShape(Rectangle())
    }

    /// Los boletos a la izquierda y el dinero a la derecha; con letra grande, uno sobre otro.
    private func dosTextos(_ izquierda: String, _ derecha: String) -> some View {
        let c: V4Colores = piel.v4
        return Group {
            if Adaptable.esLetraGrande(tamanoLetra) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(izquierda)
                    Text(derecha)
                }
            } else {
                HStack(spacing: V4Espacio.s2) {
                    Text(izquierda)
                    Spacer(minLength: V4Espacio.s2)
                    Text(derecha).lineLimit(1)
                }
            }
        }
        .font(V4Rol.meta.font.monospacedDigit())
        .foregroundStyle(c.tx3)
    }
}

/// Los anchos de las dos columnas de números de las zonas de un tipo: el encabezado y cada renglón comparten medida.
private enum PromotorColumnasZona {
    static let boletos: CGFloat = 56
    static let ingreso: CGFloat = 88
}

/// «Zona · Boletos · Ingreso» sobre las zonas de un tipo abierto. Con letra grande no hay columnas (cada zona va en dos
/// renglones y sus cifras llevan su palabra), así que el encabezado se vuelve una sola línea.
private struct PromotorEncabezadoZonasDeTipo: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra

    var body: some View {
        Group {
            if Adaptable.esLetraGrande(tamanoLetra) {
                Text("Zonas de este tipo")
                    .frame(maxWidth: .infinity, alignment: .leading)
            } else {
                HStack(spacing: V4Espacio.s4) {
                    Text("Zona")
                        .frame(maxWidth: .infinity, alignment: .leading)
                    Text("Boletos")
                        .lineLimit(1)
                        .frame(width: PromotorColumnasZona.boletos, alignment: .trailing)
                    Text("Ingreso")
                        .lineLimit(1)
                        .frame(width: PromotorColumnasZona.ingreso, alignment: .trailing)
                }
            }
        }
        .font(Font.custom(V4Fuente.medium, size: 12.5, relativeTo: .caption))
        .foregroundStyle(piel.v4.tx3)
        .accessibilityHidden(true)
    }
}

/// Una zona dentro de un tipo abierto: nombre, boletos y dinero.
private struct PromotorFilaZonaDeTipo: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    let zona: PromotorZonaDeTipo

    var body: some View {
        Group {
            if Adaptable.esLetraGrande(tamanoLetra) {
                VStack(alignment: .leading, spacing: 2) {
                    nombre
                    HStack(spacing: V4Espacio.s4) {
                        Text(Formato.boletos(zona.boletos))
                            .font(V4Rol.meta.font.monospacedDigit())
                            .foregroundStyle(piel.v4.tx)
                            .lineLimit(1)
                        dinero
                    }
                }
            } else {
                HStack(spacing: V4Espacio.s4) {
                    nombre
                        .frame(maxWidth: .infinity, alignment: .leading)
                    Text(Formato.entero(zona.boletos))
                        .font(V4Rol.meta.font.monospacedDigit())
                        .foregroundStyle(piel.v4.tx)
                        .lineLimit(1)
                        .frame(width: PromotorColumnasZona.boletos, alignment: .trailing)
                    dinero
                        .minimumScaleFactor(0.7)
                        .frame(width: PromotorColumnasZona.ingreso, alignment: .trailing)
                }
            }
        }
        .frame(maxWidth: .infinity, minHeight: 36, alignment: .leading)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(zona.zona): \(Formato.boletos(zona.boletos)), \(Formato.pesos(zona.ingreso))")
    }

    private var nombre: some View {
        Text(zona.zona)
            .font(V4Rol.meta.font)
            .foregroundStyle(piel.v4.tx2)
            .lineLimit(2)
            .multilineTextAlignment(.leading)
    }

    private var dinero: some View {
        Text(Formato.pesos(zona.ingreso))
            .font(V4Rol.meta.font.monospacedDigit())
            .foregroundStyle(piel.v4.tx3)
            .lineLimit(1)
    }
}

// MARK: Puerta por día

/// «Puerta por día» en Entradas: por cada fecha, cuántos entraron, cuántos salieron y cuántos quedan adentro (entradas menos
/// salidas, nunca menos de cero; el reingreso cuenta como entrada). Las cifras las cuenta el API (`door`). Un evento de
/// varias fechas se lee día por día; sin lecturas todavía, la sección no aparece. Con letra grande los tres datos se apilan
/// en renglones para que ninguna etiqueta se corte.
struct PromotorPuertaPorDia: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    let dias: [PromotorDiaPuerta]

    /// Desde 1.15 veces, tres columnas ya no dan para cinco cifras: se apilan.
    private var apilado: Bool { Adaptable.accionesEnPagina(tamanoLetra) }

    var body: some View {
        if !dias.isEmpty {
            V4PromotorTarjeta(espacio: 0) {
                V4PromotorTitulo(texto: "Puerta por día")
                    .padding(.bottom, V4Espacio.s2)
                ForEach(dias) { (dia: PromotorDiaPuerta) in
                    if dia.id != dias.first?.id {
                        Rectangle()
                            .fill(piel.v4.line)
                            .frame(height: 1)
                            .padding(.vertical, V4Espacio.s3)
                            .accessibilityHidden(true)
                    }
                    fila(dia)
                }
            }
        }
    }

    private func fila(_ dia: PromotorDiaPuerta) -> some View {
        let c: V4Colores = piel.v4
        return VStack(alignment: .leading, spacing: V4Espacio.s2) {
            Text(Formato.diaCorto(dia.dia))
                .font(V4Rol.fuerte.font)
                .foregroundStyle(c.tx)
                .lineLimit(1)
            if apilado {
                VStack(spacing: V4Espacio.s2) {
                    filaDato("Entraron", dia.entradas, c.tx)
                    filaDato("Salieron", dia.salidas, c.tx)
                    filaDato("Adentro", dia.adentro, c.ok)
                }
            } else {
                HStack(alignment: .top, spacing: V4Espacio.s2) {
                    cifra("Entraron", dia.entradas, c.tx)
                    cifra("Salieron", dia.salidas, c.tx)
                    cifra("Adentro", dia.adentro, c.ok)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(PromotorPuertaLogica.descripcion(dia))
    }

    private func cifra(_ etiqueta: String, _ valor: Int, _ color: Color) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(Formato.entero(valor))
                .v4(.cifraM)
                .foregroundStyle(color)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
            Text(etiqueta)
                .font(V4Rol.meta.font)
                .foregroundStyle(piel.v4.tx3)
                .lineLimit(1)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func filaDato(_ etiqueta: String, _ valor: Int, _ color: Color) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: V4Espacio.s2) {
            Text(etiqueta)
                .font(V4Rol.meta.font)
                .foregroundStyle(piel.v4.tx3)
            Spacer(minLength: V4Espacio.s2)
            Text(Formato.entero(valor))
                .v4(.cifraM)
                .foregroundStyle(color)
                .lineLimit(1)
        }
    }
}
