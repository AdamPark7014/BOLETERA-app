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
                PromotorTituloSeccion("Por tipo de comprador")
                PromotorTiposError(mensaje: mensaje, sinSenal: sinSenal) {
                    Task { @MainActor in await modelo.cargar(api: api, eventoId: eventoId) }
                }
            }
        case .listo(let datos):
            if datos.seMuestra {
                PromotorTituloSeccion("Por tipo de comprador")
                PromotorTiposLista(datos: datos, eventoId: eventoId)
            }
        }
    }
}

/// El error de la sección, dentro de una tarjeta y con «Reintentar».
private struct PromotorTiposError: View {
    @Environment(\.piel) private var piel
    let mensaje: String
    let sinSenal: Bool
    let reintentar: () -> Void

    var body: some View {
        EstadoErrorView(mensaje: mensaje, sinSenal: sinSenal, reintentar: reintentar)
            .tarjeta(piel)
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
                if posicion > 0 { PromotorSeparador() }
                PromotorFilaTipo(
                    tipo: tipo,
                    abierta: abierto == tipo.tipo,
                    alTocar: {
                        withAnimation(.easeInOut(duration: 0.2)) {
                            abierto = PromotorTiposLogica.alternar(abierto: abierto, tocado: tipo.tipo)
                        }
                    }
                )
            }
        }
        .tarjeta(piel, relleno: Esp.m)
        .onChange(of: eventoId) { _, _ in abierto = nil }
    }
}

/// Un tipo: nombre y porcentaje arriba, la barra, «N boletos» y el dinero. Si trae zonas, se abre al tocarlo.
private struct PromotorFilaTipo: View {
    @Environment(\.piel) private var piel
    let tipo: PromotorTipoVendido
    let abierta: Bool
    let alTocar: () -> Void

    private var conDetalle: Bool { !tipo.zonas.isEmpty }

    var body: some View {
        if conDetalle {
            Button(action: alTocar) {
                renglon
            }
            .buttonStyle(EstiloPresionado())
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
        VStack(alignment: .leading, spacing: Esp.s) {
            EtiquetaValorBT {
                Text(tipo.tipo)
                    .font(Tipo.cuerpoSemi)
                    .foregroundStyle(piel.tinta)
                    .lineLimit(2)
                    .multilineTextAlignment(.leading)
            } valor: {
                HStack(spacing: Esp.mini) {
                    Text(PromotorTiposLogica.porcentajeTexto(tipo.porcentaje))
                        .font(Tipo.cuerpoNegrita)
                        .foregroundStyle(piel.tinta)
                        .tnum()
                        .lineLimit(1)
                    if conDetalle {
                        Image(systemName: abierta ? "chevron.up" : "chevron.down")
                            .font(.system(size: 13, weight: .semibold))
                            .foregroundStyle(piel.tintaSuave)
                            .accessibilityHidden(true)
                    }
                }
            }
            PromotorBarra(fraccion: PromotorTiposLogica.avance(tipo.porcentaje), color: ColorModulo.verde)
            EtiquetaValorBT {
                Text(Formato.boletos(tipo.boletos))
                    .font(Tipo.secundario)
                    .foregroundStyle(piel.tintaSuave)
                    .tnum()
            } valor: {
                Text(PromotorTiposLogica.ingresoTexto(tipo))
                    .font(Tipo.secundario)
                    .foregroundStyle(piel.tintaSuave)
                    .tnum()
                    .lineLimit(1)
            }
            if abierta {
                VStack(spacing: Esp.mini) {
                    // PR4-04: las columnas de las zonas dicen qué son (antes eran dos números sueltos).
                    PromotorEncabezadoZonasDeTipo()
                    ForEach(0..<tipo.zonas.count, id: \.self) { (posicion: Int) in
                        PromotorFilaZonaDeTipo(zona: tipo.zonas[posicion])
                    }
                }
                .padding(.leading, Esp.m)
                .padding(.top, Esp.mini)
            }
        }
        .padding(.vertical, Esp.s + Esp.mini)
        .frame(maxWidth: .infinity, alignment: .leading)
        .contentShape(Rectangle())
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
                HStack(spacing: Esp.m) {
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
        .font(Tipo.etiquetaNegrita)
        .foregroundStyle(piel.tintaSuave)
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
                VStack(alignment: .leading, spacing: Esp.mini) {
                    nombre
                    HStack(spacing: Esp.m) {
                        boletosConPalabra
                        dinero
                    }
                }
            } else {
                HStack(spacing: Esp.m) {
                    nombre
                        .frame(maxWidth: .infinity, alignment: .leading)
                    boletos
                        .frame(width: PromotorColumnasZona.boletos, alignment: .trailing)
                    dinero
                        .minimumScaleFactor(0.7)
                        .frame(width: PromotorColumnasZona.ingreso, alignment: .trailing)
                }
            }
        }
        .frame(maxWidth: .infinity, minHeight: 40, alignment: .leading)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(zona.zona): \(Formato.boletos(zona.boletos)), \(Formato.pesos(zona.ingreso))")
    }

    private var nombre: some View {
        Text(zona.zona)
            .font(Tipo.secundario)
            .foregroundStyle(piel.tintaSuave)
            .lineLimit(2)
            .multilineTextAlignment(.leading)
    }

    private var boletos: some View {
        Text(Formato.entero(zona.boletos))
            .font(Tipo.secundario)
            .foregroundStyle(piel.tinta)
            .tnum()
            .lineLimit(1)
    }

    /// Con letra grande la cifra lleva su palabra («12 boletos»): sin columnas, un número suelto no dice qué cuenta.
    private var boletosConPalabra: some View {
        Text(Formato.boletos(zona.boletos))
            .font(Tipo.secundario)
            .foregroundStyle(piel.tinta)
            .tnum()
            .lineLimit(1)
    }

    private var dinero: some View {
        Text(Formato.pesos(zona.ingreso))
            .font(Tipo.secundario)
            .foregroundStyle(piel.tintaSuave)
            .tnum()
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
            VStack(alignment: .leading, spacing: Esp.s + Esp.mini) {
                PromotorTituloSeccion("Puerta por día")
                VStack(spacing: 0) {
                    ForEach(dias) { (dia: PromotorDiaPuerta) in
                        if dia.id != dias.first?.id { PromotorSeparador().padding(.vertical, Esp.s + Esp.mini) }
                        fila(dia)
                    }
                }
                .tarjeta(piel)
            }
        }
    }

    private func fila(_ dia: PromotorDiaPuerta) -> some View {
        VStack(alignment: .leading, spacing: Esp.s) {
            Text(Formato.diaCorto(dia.dia))
                .font(Tipo.cuerpoSemi)
                .foregroundStyle(piel.tinta)
                .lineLimit(1)
            if apilado {
                VStack(spacing: Esp.s) {
                    filaDato("Entraron", dia.entradas, piel.tinta)
                    filaDato("Salieron", dia.salidas, piel.tinta)
                    filaDato("Adentro", dia.adentro, ColorModulo.verde)
                }
            } else {
                HStack(alignment: .top, spacing: Esp.s) {
                    cifra("Entraron", dia.entradas, piel.tinta)
                    cifra("Salieron", dia.salidas, piel.tinta)
                    cifra("Adentro", dia.adentro, ColorModulo.verde)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(PromotorPuertaLogica.descripcion(dia))
    }

    private func cifra(_ etiqueta: String, _ valor: Int, _ color: Color) -> some View {
        VStack(alignment: .leading, spacing: Esp.mini) {
            Text(Formato.entero(valor))
                .font(Tipografia.cifra(24, .bold))
                .foregroundStyle(color)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
            Text(etiqueta)
                .font(Tipo.secundario)
                .foregroundStyle(piel.tintaSuave)
                .lineLimit(1)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func filaDato(_ etiqueta: String, _ valor: Int, _ color: Color) -> some View {
        EtiquetaValorBT {
            Text(etiqueta)
                .font(Tipo.secundario)
                .foregroundStyle(piel.tintaSuave)
        } valor: {
            Text(Formato.entero(valor))
                .font(Tipografia.cifra(24, .bold))
                .foregroundStyle(color)
                .lineLimit(1)
        }
    }
}
