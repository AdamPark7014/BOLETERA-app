import Charts
import SwiftUI

// Promotor v4 · Ventas. El orden de la pantalla es el de la maqueta 55: avance con anillo, ritmo de venta, por zona y los dos botones
// (Compartir evento y Ventas en CSV); debajo, lo que el promotor ya tenía: por tipo de comprador, ventas por día y estado de cuenta.
// Los datos son los de siempre (`PromotorResumen`); lo que el API no manda (cuánto se esperaba vender, el matiz del cartel) no se dibuja.

// MARK: Contenido

/// Todo lo que se ve en Ventas cuando ya hay datos del evento. En iPad y con el teléfono acostado va en dos columnas.
struct V4PromotorVentasContenido: View {
    let datos: PromotorResumen
    let tipos: PromotorTiposModelo
    let cruce: PromotorCruceModelo
    let eventoId: String
    let titulo: String
    let dosColumnas: Bool
    @Binding var metrica: PromotorMetrica
    let preparando: Bool
    let archivo: PromotorArchivoListo?
    let alPrepararCsv: () -> Void
    let alAbrirEstadoDeCuenta: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: V4Espacio.s4) {
            if dosColumnas {
                HStack(alignment: .top, spacing: V4Espacio.s4) {
                    VStack(spacing: V4Espacio.s4) {
                        avance
                        notaDeDinero
                        ritmo
                    }
                    .frame(maxWidth: .infinity)
                    VStack(spacing: V4Espacio.s4) {
                        zonas
                        PromotorPorVenderTarjeta(zonas: datos.zonas)
                        PromotorTiposSeccion(modelo: tipos, eventoId: eventoId)
                    }
                    .frame(maxWidth: .infinity)
                }
                acciones
            } else {
                avance
                notaDeDinero
                ritmo
                zonas
                PromotorPorVenderTarjeta(zonas: datos.zonas)
                acciones
                PromotorTiposSeccion(modelo: tipos, eventoId: eventoId)
            }
            V4PromotorDiasTarjeta(dias: datos.dias, metrica: $metrica)
            V4PromotorFilaAccion(
                glifo: "bank",
                titulo: "Estado de cuenta",
                detalle: "Cobrado, descuentos, reserva y neto, para compartir",
                modulo: "liquidaciones",
                accion: alAbrirEstadoDeCuenta
            )
        }
    }

    private var avance: some View {
        V4PromotorAvance(totales: datos.totales).v4SobreColor("promotor")
    }

    @ViewBuilder
    private var notaDeDinero: some View {
        if let nota = PromotorNotaDinero.texto(totales: datos.totales) {
            V4PromotorAviso(texto: nota, tono: .info)
        }
    }

    private var ritmo: some View {
        V4PromotorRitmo(
            dias: datos.dias,
            faltan: max(0, datos.totales.capacidad - datos.totales.vendidos),
            empieza: datos.evento.empieza,
            vendidos: datos.totales.vendidos,
            porHora: datos.porHora
        )
    }

    /// Con ventas, cada zona por canal, tipo o día; mientras carga, sin ventas o si falla, la lista simple.
    @ViewBuilder
    private var zonas: some View {
        if cruce.eventoId == eventoId, let datosDelCruce = cruce.datos, datosDelCruce.seMuestra {
            PromotorCruceTarjeta(cruce: datosDelCruce, zonas: datos.zonas)
                .id(eventoId)
        } else {
            V4PromotorZonasTarjeta(zonas: datos.zonas)
        }
    }

    private var acciones: some View {
        V4PromotorAcciones(
            titulo: titulo,
            slug: datos.evento.slug,
            totales: datos.totales,
            preparando: preparando,
            archivo: archivo,
            alPrepararCsv: alPrepararCsv
        )
    }
}

// MARK: Avance

/// El anillo de lo vendido, «Boletos vendidos 535 de 738» y «Disponibles 203». Debajo, el ingreso de los boletos (con su aclaración),
/// que la maqueta no trae pero el promotor necesita ver.
struct V4PromotorAvance: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    let totales: PromotorTotales

    private var letraGrande: Bool { Adaptable.esLetraGrande(tamanoLetra) }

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
            ingreso
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(V4PromotorTexto.descripcionDelAvance(totales) + " Ingreso de boletos: \(Formato.pesos(totales.ingresoBoletos)).")
    }

    private var anillo: some View {
        let c: V4Colores = piel.v4
        return V4PromotorAnillo(fraccion: totales.fraccionVendida, lado: 118, grosor: 12) {
            VStack(spacing: 0) {
                HStack(alignment: .firstTextBaseline, spacing: 1) {
                    Text("\(totales.porcentajeVendido)")
                        .v4(.cifraL)
                        .foregroundStyle(c.tx)
                        .lineLimit(1)
                        .minimumScaleFactor(0.5)
                    Text("%")
                        .font(V4Rol.etiqueta.font)
                        .foregroundStyle(c.tx)
                }
                Text("vendido")
                    .font(V4Rol.meta.font)
                    .foregroundStyle(c.tx2)
                    .lineLimit(1)
            }
            .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
            .padding(.horizontal, 14)
        }
    }

    private var datos: some View {
        let c: V4Colores = piel.v4
        return VStack(alignment: .leading, spacing: 0) {
            Text("Boletos vendidos")
                .font(V4Rol.etiqueta.font)
                .foregroundStyle(c.tx3)
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    cifraVendidos.fixedSize(horizontal: true, vertical: false)
                    deCapacidad.fixedSize(horizontal: true, vertical: false)
                }
                VStack(alignment: .leading, spacing: 0) {
                    cifraVendidos
                    deCapacidad
                }
            }
            Rectangle()
                .fill(c.line)
                .frame(height: 1)
                .padding(.top, 8)
                .accessibilityHidden(true)
            HStack(alignment: .firstTextBaseline, spacing: V4Espacio.s2) {
                Text("Disponibles")
                    .font(V4Rol.etiqueta.font)
                    .foregroundStyle(c.tx3)
                Spacer(minLength: V4Espacio.s2)
                Text(Formato.entero(totales.disponibles))
                    .v4(.promotorFila)
                    .foregroundStyle(c.tx)
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
            }
            .padding(.top, 9)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var cifraVendidos: some View {
        Text(Formato.entero(totales.vendidos))
            .v4(.promotorCifra)
            .foregroundStyle(piel.v4.tx)
            .lineLimit(1)
            .minimumScaleFactor(0.5)
    }

    private var deCapacidad: some View {
        Text("de \(Formato.entero(totales.capacidad))")
            .font(Font.custom(V4Fuente.regular, size: 15, relativeTo: .subheadline))
            .foregroundStyle(piel.v4.tx3)
            .lineLimit(1)
    }

    /// El valor a precio de lista solo se enseña si cuenta una historia distinta al ingreso (taquilla, fuera de línea).
    private var mostrarValorDeLista: Bool {
        totales.valorVendido > 0 && abs(totales.valorVendido - totales.ingresoBoletos) >= 1
    }

    private var ingreso: some View {
        let c: V4Colores = piel.v4
        return VStack(alignment: .leading, spacing: 4) {
            Rectangle()
                .fill(c.line)
                .frame(height: 1)
                .accessibilityHidden(true)
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .firstTextBaseline, spacing: V4Espacio.s2) {
                    etiquetaIngreso.fixedSize(horizontal: true, vertical: false)
                    Spacer(minLength: V4Espacio.s2)
                    montoIngreso
                }
                VStack(alignment: .leading, spacing: 2) {
                    etiquetaIngreso
                    montoIngreso
                }
            }
            .padding(.top, 6)
            Text("De órdenes pagadas, ya con descuentos. No incluye cargo por servicio ni cortesías.")
                .font(V4Rol.meta.font)
                .foregroundStyle(c.tx3)
                .fixedSize(horizontal: false, vertical: true)
            if mostrarValorDeLista {
                Text("Los boletos vendidos, a precio de lista, valen \(Formato.pesos(totales.valorVendido)). No es dinero cobrado: cuenta también taquilla, ventas fuera de línea y cortesías.")
                    .font(V4Rol.meta.font)
                    .foregroundStyle(c.tx3)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }

    private var etiquetaIngreso: some View {
        Text("Ingreso de boletos")
            .font(V4Rol.etiqueta.font)
            .foregroundStyle(piel.v4.tx3)
    }

    private var montoIngreso: some View {
        Text(Formato.pesos(totales.ingresoBoletos))
            .v4(.promotorFila)
            .foregroundStyle(piel.v4.tx)
            .lineLimit(1)
            .minimumScaleFactor(0.6)
    }
}

// MARK: Ritmo de venta

/// La curva de lo vendido día tras día (acumulado real), cuánto se vendió hoy, ayer y el promedio de la semana, y en cuántos días se
/// vendería lo que falta si sigue así. La maqueta compara contra una curva «esperada»; el API no manda una, así que no se dibuja.
struct V4PromotorRitmo: View {
    @Environment(\.piel) private var piel
    @Environment(\.v4Tinte) private var tinte
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    let dias: [PromotorDia]
    let faltan: Int
    let empieza: String?
    /// Todos los boletos vendidos del evento: la misma cifra de la tarjeta de arriba.
    let vendidos: Int
    /// `hourly` del API: con él (y al menos un día anterior con venta) la curva compara hoy contra lo esperado; sin él, la de siempre.
    var porHora: PromotorVentasPorHora? = nil

    var body: some View {
        let ahora: Date = Date()
        let ritmo: PromotorRitmo = PromotorRitmoUnico.ritmo(dias: dias, ahora: ahora)
        let estado: PromotorRitmoEstado = PromotorRitmoUnico.estado(ritmo, vendidos: vendidos)
        let puntos: [V4PromotorPunto] = V4PromotorCurva.acumulado(dias: dias)
        let horas: V4PromotorRitmoHora? = V4PromotorRitmoHora.de(porHora)
        V4PromotorTarjeta(relleno: EdgeInsets(top: 14, leading: 16, bottom: 12, trailing: 16), espacio: 8) {
            encabezado(ritmo: ritmo, estado: estado, horas: horas)
            if let horas {
                V4PromotorCurvaHoraVista(ritmo: horas)
                leyendaPorHora(horas)
            } else if V4PromotorCurva.sePuedeDibujar(puntos) {
                V4PromotorCurvaVista(puntos: puntos)
                leyenda(puntos: puntos)
            }
            if PromotorRitmoUnico.mostrarAyerYPromedio(estado) {
                cifras(ritmo)
            }
            explicacion(ritmo: ritmo, estado: estado, ahora: ahora)
        }
    }

    private func encabezado(ritmo: PromotorRitmo, estado: PromotorRitmoEstado, horas: V4PromotorRitmoHora?) -> some View {
        HStack(alignment: .center, spacing: V4Espacio.s2) {
            V4PromotorTitulo(texto: "Ritmo de venta")
            if let veredicto = horas?.estado {
                V4Chip(texto: veredicto.etiqueta, tono: veredicto == .adelantado ? .ok : (veredicto == .atrasado ? .aviso : .neutro))
                    .accessibilityIdentifier("promotor-ritmo-estado")
            } else if PromotorRitmoUnico.mostrarHoy(estado) && ritmo.hoy > 0 {
                V4Chip(texto: "Hoy \(Formato.entero(ritmo.hoy))", tono: .ok)
            }
        }
    }

    /// «Real» (línea llena) y «Esperado» (línea de rayas) y, debajo, hasta qué hora llega y cuántos días respaldan lo esperado.
    private func leyendaPorHora(_ horas: V4PromotorRitmoHora) -> some View {
        let c: V4Colores = piel.v4
        return VStack(alignment: .leading, spacing: 4) {
            HStack(spacing: V4Espacio.s4) {
                HStack(spacing: 6) {
                    Capsule(style: .continuous).fill(tinte.ev).frame(width: 18, height: 3)
                    Text("Real")
                        .font(Font.custom(V4Fuente.medium, size: 13, relativeTo: .caption))
                        .foregroundStyle(c.tx2)
                }
                HStack(spacing: 6) {
                    HStack(spacing: 3) {
                        Capsule(style: .continuous).fill(c.tx3).frame(width: 6, height: 3)
                        Capsule(style: .continuous).fill(c.tx3).frame(width: 6, height: 3)
                    }
                    Text("Esperado")
                        .font(Font.custom(V4Fuente.medium, size: 13, relativeTo: .caption))
                        .foregroundStyle(c.tx2)
                }
                Spacer(minLength: 0)
            }
            Text(horas.leyenda)
                .font(Font.custom(V4Fuente.medium, size: 12.5, relativeTo: .caption))
                .foregroundStyle(c.tx3)
                .fixedSize(horizontal: false, vertical: true)
        }
        .accessibilityElement(children: .combine)
    }

    private func leyenda(puntos: [V4PromotorPunto]) -> some View {
        let c: V4Colores = piel.v4
        return V4FilaAdaptable {
            HStack(spacing: 6) {
                Capsule(style: .continuous)
                    .fill(tinte.ev)
                    .frame(width: 16, height: 3)
                Text("Boletos acumulados")
                    .font(Font.custom(V4Fuente.medium, size: 12.5, relativeTo: .caption))
                    .foregroundStyle(c.tx3)
                    .lineLimit(2)
            }
            Spacer(minLength: V4Espacio.s2)
            Text(V4PromotorTexto.leyendaDeLaCurva(dias: V4PromotorCurva.diasConVentas(puntos)))
                .font(Font.custom(V4Fuente.medium, size: 12.5, relativeTo: .caption))
                .foregroundStyle(c.tx3)
                .v4Lineas(1)
        }
    }

    @ViewBuilder
    private func cifras(_ ritmo: PromotorRitmo) -> some View {
        if Adaptable.esLetraGrande(tamanoLetra) {
            VStack(alignment: .leading, spacing: 10) {
                dato("Hoy hasta ahora", Formato.entero(ritmo.hoy))
                dato("Ayer", Formato.entero(ritmo.ayer))
                dato("Promedio 7 días", PromotorRitmoLogica.textoPromedio(ritmo.promedio7))
            }
        } else {
            HStack(alignment: .top, spacing: V4Espacio.s3) {
                dato("Hoy hasta ahora", Formato.entero(ritmo.hoy))
                dato("Ayer", Formato.entero(ritmo.ayer))
                dato("Promedio 7 días", PromotorRitmoLogica.textoPromedio(ritmo.promedio7))
            }
        }
    }

    private func dato(_ etiqueta: String, _ valor: String) -> some View {
        let c: V4Colores = piel.v4
        return VStack(alignment: .leading, spacing: 2) {
            Text(etiqueta)
                .font(V4Rol.meta.font)
                .foregroundStyle(c.tx3)
                .lineLimit(2)
            Text(valor)
                .v4(.cifraM)
                .foregroundStyle(c.tx)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
            Text("boletos")
                .font(V4Rol.meta.font)
                .foregroundStyle(c.tx3)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
    }

    @ViewBuilder
    private func explicacion(ritmo: PromotorRitmo, estado: PromotorRitmoEstado, ahora: Date) -> some View {
        let c: V4Colores = piel.v4
        if let linea = PromotorRitmoUnico.linea(estado) {
            Text(linea)
                .font(V4Rol.etiqueta.font)
                .foregroundStyle(c.tx2)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityIdentifier("promotor-ritmo-linea")
        } else if let frase = PromotorRitmoLogica.frase(faltan: faltan, promedio: ritmo.promedio7, empieza: empieza, ahora: ahora) {
            Text(frase)
                .font(V4Rol.etiqueta.font)
                .foregroundStyle(c.tx2)
                .fixedSize(horizontal: false, vertical: true)
        }
    }
}

/// La curva por hora de hoy: «Real» en el acento con su lavado y un punto hueco en la hora de ahora, y «Esperado» en rayas grises.
struct V4PromotorCurvaHoraVista: View {
    @Environment(\.piel) private var piel
    @Environment(\.v4Tinte) private var tinte
    let ritmo: V4PromotorRitmoHora

    var body: some View {
        let c: V4Colores = piel.v4
        let real: [V4PromotorPuntoHora] = ritmo.puntosReal
        let esperado: [V4PromotorPuntoHora] = ritmo.puntosEsperado
        let tope: Double = max(1, real.map { (p: V4PromotorPuntoHora) -> Double in p.valor }.max() ?? 1,
                               esperado.map { (p: V4PromotorPuntoHora) -> Double in p.valor }.max() ?? 1)
        Chart {
            ForEach(esperado) { (punto: V4PromotorPuntoHora) in
                LineMark(x: .value("Hora", punto.id), y: .value("Esperado", punto.valor), series: .value("Serie", "Esperado"))
                    .foregroundStyle(c.tx3)
                    .lineStyle(StrokeStyle(lineWidth: 2, lineCap: .round, dash: [5, 4]))
                    .interpolationMethod(.monotone)
            }
            ForEach(real) { (punto: V4PromotorPuntoHora) in
                AreaMark(x: .value("Hora", punto.id), y: .value("Real", punto.valor), series: .value("Serie", "Área"))
                    .foregroundStyle(
                        LinearGradient(
                            colors: [tinte.ev.opacity(0.28), tinte.ev.opacity(0.0)], startPoint: .top, endPoint: .bottom)
                    )
                    .interpolationMethod(.monotone)
                LineMark(x: .value("Hora", punto.id), y: .value("Real", punto.valor), series: .value("Serie", "Real"))
                    .foregroundStyle(tinte.ev)
                    .lineStyle(StrokeStyle(lineWidth: 3, lineCap: .round, lineJoin: .round))
                    .interpolationMethod(.monotone)
            }
            if let ultimo = real.last {
                PointMark(x: .value("Hora", ultimo.id), y: .value("Real", ultimo.valor))
                    .symbol {
                        ZStack {
                            Circle().fill(c.card)
                            Circle().strokeBorder(tinte.ev, lineWidth: 3)
                        }
                        .frame(width: 14, height: 14)
                    }
            }
        }
        .chartXAxis(.hidden)
        .chartYAxis(.hidden)
        .chartYScale(domain: 0...(tope * 1.1))
        .chartXScale(domain: 0...max(1, ritmo.hora), range: .plotDimension(padding: 8))
        .frame(height: 112)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(ritmo.descripcion)
        .accessibilityIdentifier("promotor-ritmo-curva-hora")
    }
}

/// La curva: línea del acento, lavado debajo y un punto hueco en el último día.
struct V4PromotorCurvaVista: View {
    @Environment(\.piel) private var piel
    @Environment(\.v4Tinte) private var tinte
    let puntos: [V4PromotorPunto]

    var body: some View {
        let c: V4Colores = piel.v4
        let tope: Double = max(1, puntos.last?.acumulado ?? 1)
        Chart {
            ForEach(puntos) { (punto: V4PromotorPunto) in
                AreaMark(x: .value("Día", punto.fecha), y: .value("Boletos", punto.acumulado))
                    .foregroundStyle(
                        LinearGradient(
                            colors: [tinte.ev.opacity(0.28), tinte.ev.opacity(0.0)], startPoint: .top, endPoint: .bottom)
                    )
                    .interpolationMethod(.monotone)
                LineMark(x: .value("Día", punto.fecha), y: .value("Boletos", punto.acumulado))
                    .foregroundStyle(tinte.ev)
                    .lineStyle(StrokeStyle(lineWidth: 3, lineCap: .round, lineJoin: .round))
                    .interpolationMethod(.monotone)
            }
            if let ultimo = puntos.last {
                PointMark(x: .value("Día", ultimo.fecha), y: .value("Boletos", ultimo.acumulado))
                    .symbol {
                        ZStack {
                            Circle().fill(c.card)
                            Circle().strokeBorder(tinte.ev, lineWidth: 3)
                        }
                        .frame(width: 14, height: 14)
                    }
            }
        }
        .chartXAxis(.hidden)
        .chartYAxis(.hidden)
        .chartYScale(domain: 0...(tope * 1.1))
        .chartXScale(range: .plotDimension(padding: 8))
        .frame(height: 104)
        .accessibilityLabel("Curva de boletos vendidos acumulados, de \(Formato.entero(Int(puntos.first?.acumulado ?? 0))) a \(Formato.entero(Int(tope)))")
    }
}

// MARK: Por zona

/// Cada zona con su cuadro de color, su barra y «vendidos/capacidad», de la que más dinero dejó a la que menos. Con más de 5 se ven las
/// primeras y un botón «Ver las N zonas». El color sale de la rampa del tinte del evento, de la zona más cara a la más barata.
struct V4PromotorZonasTarjeta: View {
    @Environment(\.piel) private var piel
    @Environment(\.v4Tinte) private var tinte
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    let zonas: [PromotorZona]
    @State private var verTodas = false

    var body: some View {
        V4PromotorTarjeta(relleno: EdgeInsets(top: 14, leading: 16, bottom: 10, trailing: 16), espacio: 4) {
            V4PromotorTitulo(texto: "Por zona")
                .padding(.bottom, 4)
            if zonas.isEmpty {
                Text("Este evento todavía no tiene zonas a la venta.")
                    .font(V4Rol.cuerpo.font)
                    .foregroundStyle(piel.v4.tx2)
                    .padding(.bottom, 4)
            } else {
                filas
                botonVerTodas
            }
        }
    }

    @ViewBuilder
    private var filas: some View {
        let visibles: [PromotorZona] = PromotorZonasOrden.visibles(zonas, verTodas: verTodas)
        let rangos: [String: Int] = V4PromotorZonas.rangos(zonas)
        let dosRenglones: Bool = Adaptable.esLetraGrande(tamanoLetra) || !V4PromotorZonas.nombresCaben(zonas)
        ForEach(visibles) { (zona: PromotorZona) in
            V4PromotorFilaZona(
                zona: zona,
                color: colorDe(zona, rangos: rangos),
                dosRenglones: dosRenglones
            )
        }
    }

    private func colorDe(_ zona: PromotorZona, rangos: [String: Int]) -> Color {
        let tono: (saturacion: Double, luminosidad: Double) = V4PromotorZonas.tonoDeZona(
            rango: rangos[zona.id] ?? 0, total: zonas.count, oscuro: tinte.oscuro)
        return Color(matiz: tinte.matiz, tono.saturacion, tono.luminosidad)
    }

    @ViewBuilder
    private var botonVerTodas: some View {
        if let titulo = PromotorZonasOrden.textoDelBoton(total: zonas.count, verTodas: verTodas) {
            Button {
                withAnimation(V4Mov.suave) { verTodas.toggle() }
            } label: {
                HStack(spacing: 6) {
                    Text(titulo)
                        .font(V4Rol.etiqueta.font)
                        .foregroundStyle(piel.v4.info)
                    V4Glifo("caret-down", .regular, tam: 14)
                        .foregroundStyle(piel.v4.info)
                        .rotationEffect(.degrees(verTodas ? 180 : 0))
                    Spacer(minLength: 0)
                }
                .frame(maxWidth: .infinity, minHeight: V4Espacio.toqueMinimo, alignment: .leading)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
        }
    }
}

private struct V4PromotorFilaZona: View {
    @Environment(\.piel) private var piel
    let zona: PromotorZona
    let color: Color
    let dosRenglones: Bool

    var body: some View {
        Group {
            if dosRenglones {
                VStack(alignment: .leading, spacing: 6) {
                    HStack(alignment: .firstTextBaseline, spacing: 10) {
                        muestra
                        nombre
                            .frame(maxWidth: .infinity, alignment: .leading)
                        valor
                    }
                    V4PromotorBarra(fraccion: zona.fraccionVendida, color: color)
                }
                .padding(.vertical, 7)
            } else {
                HStack(spacing: 10) {
                    muestra
                    nombre
                        .frame(width: 96, alignment: .leading)
                    V4PromotorBarra(fraccion: zona.fraccionVendida, color: color)
                    valor
                        .frame(minWidth: 64, alignment: .trailing)
                }
                .frame(minHeight: 33)
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(V4PromotorZonas.descripcion(zona))
    }

    private var muestra: some View {
        RoundedRectangle(cornerRadius: 3, style: .continuous)
            .fill(color)
            .frame(width: 10, height: 10)
            .overlay(
                RoundedRectangle(cornerRadius: 3, style: .continuous)
                    .strokeBorder(Color.black.opacity(0.14), lineWidth: 1)
            )
    }

    private var nombre: some View {
        Text(zona.nombre)
            .font(V4Rol.etiqueta.font)
            .foregroundStyle(piel.v4.tx2)
            .lineLimit(dosRenglones ? 3 : 1)
            .minimumScaleFactor(dosRenglones ? 1 : 0.85)
    }

    private var valor: some View {
        let c: V4Colores = piel.v4
        return HStack(spacing: 0) {
            Text(Formato.entero(zona.vendidos))
                .font(Font.custom(V4Fuente.semibold, size: 14, relativeTo: .subheadline).monospacedDigit())
                .foregroundStyle(c.tx)
            Text("/\(Formato.entero(zona.capacidad))")
                .font(Font.custom(V4Fuente.regular, size: 14, relativeTo: .subheadline).monospacedDigit())
                .foregroundStyle(c.tx3)
        }
        .lineLimit(1)
        .fixedSize(horizontal: true, vertical: false)
    }
}

// MARK: Acciones

/// «Compartir evento» (negro) y «Ventas en CSV» (tonal), lado a lado si caben y, si no, uno sobre otro. Con el archivo ya preparado aparece
/// «Archivo listo» con el botón de compartir de iOS (en dos pasos para que el archivo ya exista cuando se elige a dónde mandarlo).
struct V4PromotorAcciones: View {
    @Environment(\.piel) private var piel
    let titulo: String
    let slug: String?
    let totales: PromotorTotales
    let preparando: Bool
    let archivo: PromotorArchivoListo?
    let alPrepararCsv: () -> Void

    @State private var toquesCsv = 0

    private var haySlug: Bool { !(slug ?? "").isEmpty }

    var body: some View {
        VStack(spacing: V4Espacio.s3) {
            if haySlug {
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: 10) {
                        compartir
                        csv
                    }
                    VStack(spacing: 10) {
                        compartir
                        csv
                    }
                }
            } else {
                csv
            }
            if let archivo {
                archivoListo(archivo)
            }
        }
    }

    @ViewBuilder
    private var compartir: some View {
        if let slug, !slug.isEmpty {
            ShareLink(
                item: Configuracion.urlEvento(slug: slug),
                subject: Text(titulo),
                message: Text(V4PromotorTexto.resumenParaCompartir(titulo: titulo, totales: totales))
            ) {
                V4PromotorEtiquetaAccion(texto: "Compartir evento", glifo: "share-network")
            }
            .buttonStyle(V4PromotorEstiloAccion(principal: true))
        }
    }

    private var csv: some View {
        let texto: String = V4PromotorTexto.botonCsv(hayArchivo: archivo != nil)
        return Button {
            guard !preparando else { return }
            toquesCsv += 1
            alPrepararCsv()
        } label: {
            V4PromotorEtiquetaAccion(texto: texto, glifo: "download-simple", cargando: preparando)
        }
        .buttonStyle(V4PromotorEstiloAccion(principal: false))
        .sensoryFeedback(.impact(weight: .light), trigger: toquesCsv)
        .accessibilityLabel(texto)
    }

    private func archivoListo(_ archivo: PromotorArchivoListo) -> some View {
        let c: V4Colores = piel.v4
        return ShareLink(item: archivo.url, preview: SharePreview(archivo.nombre)) {
            HStack(spacing: V4Espacio.s3) {
                V4Glifo("file-text", .relleno, tam: 24)
                    .foregroundStyle(c.ok)
                VStack(alignment: .leading, spacing: 2) {
                    Text("Archivo listo")
                        .font(V4Rol.fuerte.font)
                        .foregroundStyle(c.tx)
                    Text(archivo.nombre)
                        .font(V4Rol.meta.font)
                        .foregroundStyle(c.tx3)
                        .lineLimit(1)
                        .truncationMode(.middle)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                Text("Compartir")
                    .font(V4Rol.etiqueta.font)
                    .foregroundStyle(c.goldText)
                V4Glifo("export", .regular, tam: 18)
                    .foregroundStyle(c.goldText)
            }
            .padding(.horizontal, V4Espacio.s4)
            .frame(maxWidth: .infinity, minHeight: 64, alignment: .leading)
            .background {
                RoundedRectangle(cornerRadius: V4Radio.lg, style: .continuous)
                    .fill(c.card)
                    .v4Sombra(1, radio: V4Radio.lg, c)
            }
            .contentShape(RoundedRectangle(cornerRadius: V4Radio.lg, style: .continuous))
        }
        .buttonStyle(V4EstiloPulsado(hundimiento: 0.98))
    }
}

// MARK: Ventas por día

/// Los boletos (o el ingreso) de cada día en barras, los últimos 7 días en renglones y «Ver los N días».
struct V4PromotorDiasTarjeta: View {
    @Environment(\.piel) private var piel
    @Environment(\.v4Tinte) private var tinte
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    let dias: [PromotorDia]
    @Binding var metrica: PromotorMetrica

    private var puntos: [PromotorPuntoDia] {
        PromotorGrafica.calendarioSeguido(PromotorGrafica.puntos(dias: dias, metrica: metrica, limite: 30), hoy: Date())
    }

    private var indice: Binding<Int> {
        Binding<Int>(
            get: { metrica == PromotorMetrica.boletos ? 0 : 1 },
            set: { (nuevo: Int) in metrica = nuevo == 0 ? PromotorMetrica.boletos : PromotorMetrica.ingreso }
        )
    }

    var body: some View {
        V4PromotorTarjeta(espacio: 12) {
            V4PromotorTitulo(texto: "Ventas por día")
            if dias.isEmpty {
                Text("Todavía no hay ventas en los últimos 60 días.")
                    .font(V4Rol.cuerpo.font)
                    .foregroundStyle(piel.v4.tx2)
            } else {
                V4Segmentado(
                    opciones: PromotorMetrica.allCases.map { (m: PromotorMetrica) -> String in m.titulo },
                    seleccion: indice
                )
                grafica
                ultimosDias
                verTodos
            }
        }
    }

    private var grafica: some View {
        let c: V4Colores = piel.v4
        let puntos: [PromotorPuntoDia] = self.puntos
        let conVenta: Int = puntos.filter { (p: PromotorPuntoDia) -> Bool in p.valor > 0 }.count
        let conEtiquetas: Bool = PromotorEtiquetasGrafica.mostrar(puntos: puntos.count, metrica: metrica)
        // Con uno a tres días la barra tiene ancho fijo; con el automático, un solo día era un bloque de dos tercios del ancho.
        let anchoBarra: MarkDimension = PromotorEtiquetasGrafica.anchoDeBarra(puntos: puntos.count)
            .map { (ancho: CGFloat) -> MarkDimension in .fixed(ancho) } ?? .automatic
        // Con letra grande caben tres fechas; más se enciman.
        let normal: Int = PromotorEtiquetasGrafica.cadaCuantosDias(puntos: puntos.count)
        let cada: Int = Adaptable.esLetraGrande(tamanoLetra) ? max(normal, (puntos.count + 2) / 3) : normal
        return Chart(puntos) { (punto: PromotorPuntoDia) in
            BarMark(
                x: .value("Día", punto.fecha, unit: .day),
                y: .value(metrica.titulo, punto.valor),
                width: anchoBarra
            )
            .foregroundStyle(tinte.ev)
            .cornerRadius(4)
            .annotation(position: .top, alignment: .center, spacing: 2) {
                if punto.valor > 0 && (conEtiquetas || conVenta <= PromotorEtiquetasGrafica.maximoIngreso) {
                    Text(PromotorEtiquetasGrafica.texto(punto.valor, metrica: metrica))
                        .font(V4Rol.meta.font)
                        .foregroundStyle(c.tx3)
                        .lineLimit(1)
                        .fixedSize()
                }
            }
        }
        // El eje marca DÍAS («14 dic»), uno por barra y, con muchos días, uno de cada tantos.
        .chartXAxis {
            AxisMarks(values: .stride(by: .day, count: cada)) { (_: AxisValue) in
                AxisValueLabel(format: .dateTime.day().month(.abbreviated), centered: true)
            }
        }
        .chartYAxis(.hidden)
        .environment(\.locale, Locale(identifier: "es_MX"))
        .frame(height: 170)
        .accessibilityLabel("Gráfica de \(metrica.titulo.lowercased()) por día, últimos \(puntos.count) días")
    }

    /// Los últimos 7 días en renglones: la gráfica no se lee con VoiceOver y los números exactos ayudan a todos.
    private var ultimosDias: some View {
        let lista: [PromotorDia] = Array(dias.suffix(7).reversed())
        return VStack(spacing: 0) {
            ForEach(lista) { (dia: PromotorDia) in
                V4PromotorFilaDia(dia: dia)
                if dia.id != lista.last?.id {
                    Rectangle()
                        .fill(piel.v4.line)
                        .frame(height: 1)
                        .accessibilityHidden(true)
                }
            }
        }
    }

    @ViewBuilder
    private var verTodos: some View {
        if dias.count > 7 {
            NavigationLink {
                PromotorDiasView(dias: dias)
            } label: {
                HStack {
                    Text("Ver los \(dias.count) días")
                        .font(V4Rol.etiqueta.font)
                        .foregroundStyle(piel.v4.info)
                    Spacer(minLength: 0)
                    V4Glifo("caret-right", .regular, tam: 14)
                        .foregroundStyle(piel.v4.info)
                }
                .frame(maxWidth: .infinity, minHeight: V4Espacio.toqueMinimo)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
        }
    }
}

/// Un día: la fecha y «N boletos · N órdenes» a la izquierda y lo que dejó a la derecha (debajo, con letra grande).
struct V4PromotorFilaDia: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    let dia: PromotorDia

    private var letraGrande: Bool { Adaptable.esLetraGrande(tamanoLetra) }

    var body: some View {
        Group {
            if PromotorFilaDiaMedidas.importeJuntoAlDia(letraGrande: letraGrande) {
                VStack(alignment: .leading, spacing: 2) {
                    fecha
                    importe
                    detalle
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            } else {
                HStack(spacing: V4Espacio.s3) {
                    VStack(alignment: .leading, spacing: 2) {
                        fecha
                        detalle
                    }
                    Spacer(minLength: V4Espacio.s2)
                    importe
                }
            }
        }
        .padding(.vertical, 6)
        .frame(minHeight: PromotorFilaDiaMedidas.alturaMinima(letraGrande: letraGrande))
        .accessibilityElement(children: .combine)
    }

    private var fecha: some View {
        Text(PromotorFechas.etiquetaDia(dia.dia))
            .font(V4Rol.fuerte.font)
            .foregroundStyle(piel.v4.tx)
    }

    private var detalle: some View {
        Text(PromotorTextoLinea.pegarSeparadores("\(PromotorTexto.boletos(dia.boletos)) · \(PromotorTexto.ordenes(dia.ordenes))"))
            .font(V4Rol.meta.font)
            .foregroundStyle(piel.v4.tx3)
    }

    private var importe: some View {
        Text(Formato.pesos(dia.ingreso))
            .v4(.cifraS)
            .foregroundStyle(piel.v4.tx)
            .lineLimit(1)
    }
}

/// Todos los días con ventas (el servicio manda hasta 60), del más nuevo al más viejo.
struct PromotorDiasView: View {
    @Environment(\.piel) private var piel
    let dias: [PromotorDia]

    var body: some View {
        let c: V4Colores = piel.v4
        ScrollView {
            LazyVStack(spacing: 0) {
                ForEach(Array(dias.reversed())) { (dia: PromotorDia) in
                    V4PromotorFilaDia(dia: dia)
                        .padding(.horizontal, V4Espacio.margen)
                    Rectangle()
                        .fill(c.line)
                        .frame(height: 1)
                        .padding(.horizontal, V4Espacio.margen)
                        .accessibilityHidden(true)
                }
            }
            .padding(.vertical, V4Espacio.s2)
            .columnaCentrada(maximo: PromotorMedidas.anchoMaximo)
        }
        .v4Fondo()
        .navigationTitle("Ventas por día")
        .navigationBarTitleDisplayMode(.inline)
    }
}
