import SwiftUI
import UIKit

// M-ADMIN-2 (iOS) · Las piezas pequeñas que comparten Reportes, Reembolsos, Compradores y Calendario.
//
// Leen la piel del entorno (`@Environment(\.piel)`): dentro del Admin ya viene puesta; aquí no se pone otra. Todo color sale
// de `piel.bt` (nada de colores sueltos) y todo toque mide 48 pt como mínimo.

// MARK: Tarjeta y títulos

struct NegTarjeta<Contenido: View>: View {
    @Environment(\.piel) private var piel
    var realce = false
    @ViewBuilder var contenido: () -> Contenido

    /// Rediseño 20-12-2026: solo la cifra principal (`realce`) lleva caja; todo lo demás es un bloque plano con un filete arriba, sin
    /// cajas dentro de cajas ni paredes de tarjetas.
    var body: some View {
        if realce {
            VStack(alignment: .leading, spacing: Esp.s) { contenido() }
                .padding(Esp.m)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(piel.bt.surface3, in: RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous))
                .overlay(RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous).stroke(piel.bt.hairline, lineWidth: 1))
        } else {
            VStack(alignment: .leading, spacing: Esp.s) { contenido() }
                .padding(.vertical, Esp.m)
                .frame(maxWidth: .infinity, alignment: .leading)
                .overlay(alignment: .top) {
                    Rectangle().fill(piel.bt.hairline).frame(height: 1)
                }
        }
    }
}

struct NegTitulo: View {
    @Environment(\.piel) private var piel
    let texto: String

    var body: some View {
        Text(texto)
            .btRol(BtLetra.subhead)
            .foregroundStyle(piel.bt.text2)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.top, Esp.s)
            .accessibilityAddTraits(.isHeader)
    }
}

/// Una línea «concepto … valor».
struct NegFilaDato: View {
    @Environment(\.piel) private var piel
    let titulo: String
    let valor: String
    var color: Color? = nil

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: Esp.s) {
            Text(titulo)
                .btRol(BtLetra.callout)
                .foregroundStyle(piel.bt.text2)
                .frame(maxWidth: .infinity, alignment: .leading)
            Text(valor)
                .btRol(BtLetra.bodyStrong)
                .foregroundStyle(color ?? piel.bt.text1)
                .multilineTextAlignment(.trailing)
        }
        .accessibilityElement(children: .combine)
    }
}

/// Una cifra con su nota: dos de estas van lado a lado (con letra grande, una debajo de otra).
struct NegCifra: View {
    @Environment(\.piel) private var piel
    let titulo: String
    let valor: String
    var nota: String? = nil

    var body: some View {
        NegTarjeta {
            Text(titulo).btRol(BtLetra.callout).foregroundStyle(piel.bt.text2)
            Text(valor).btRol(BtLetra.title).foregroundStyle(piel.bt.text1).minimumScaleFactor(0.7).lineLimit(1)
            if let nota {
                Text(nota).btRol(BtLetra.caption).foregroundStyle(piel.bt.text2)
            }
        }
        .accessibilityElement(children: .combine)
    }
}

struct NegDosColumnas<Izq: View, Der: View>: View {
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    @ViewBuilder var izquierda: () -> Izq
    @ViewBuilder var derecha: () -> Der

    var body: some View {
        if tamanoLetra.isAccessibilitySize {
            VStack(spacing: Esp.s) { izquierda(); derecha() }
        } else {
            HStack(alignment: .top, spacing: Esp.s) { izquierda(); derecha() }
        }
    }
}

// MARK: Chips

struct NegChips<Valor: Hashable>: View {
    let opciones: [Valor]
    let elegido: Valor
    let titulo: (Valor) -> String
    let alElegir: (Valor) -> Void

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: Esp.s) {
                ForEach(opciones, id: \.self) { (o: Valor) in
                    ChipBT(titulo: titulo(o), elegido: o == elegido) { alElegir(o) }
                }
            }
            .padding(.horizontal, Esp.margen)
        }
        .scrollClipDisabled()
    }
}

// MARK: Gráficas

/// Ventas por día en barras: la última (hoy) resaltada. Sin eje: arriba la fecha del primero y del último día.
struct NegBarrasPorDia: View {
    @Environment(\.piel) private var piel
    let puntos: [NegPuntoDia]
    var alto: CGFloat = 96

    private var maximo: Double {
        var m: Double = 0
        for p in puntos where p.valor > m { m = p.valor }
        return max(m, 1)
    }

    var body: some View {
        VStack(spacing: Esp.s) {
            HStack(alignment: .bottom, spacing: puntos.count > 15 ? 2 : 4) {
                ForEach(0..<puntos.count, id: \.self) { (i: Int) in
                    let esUltimo: Bool = i == puntos.count - 1
                    RoundedRectangle(cornerRadius: 3, style: .continuous)
                        .fill(esUltimo ? piel.bt.goldText : piel.bt.text3.opacity(0.55))
                        .frame(maxWidth: .infinity)
                        .frame(height: max(3, alto * CGFloat(puntos[i].valor / maximo)))
                }
            }
            .frame(height: alto, alignment: .bottom)
            if let primero = puntos.first, let ultimo = puntos.last, puntos.count > 1 {
                HStack {
                    Text(NegPeriodoLogica.etiquetaDeDia(primero.dia))
                    Spacer(minLength: 0)
                    Text(NegPeriodoLogica.etiquetaDeDia(ultimo.dia))
                }
                .font(BtLetra.caption.v4Font)
                .foregroundStyle(piel.bt.text2)
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(etiquetaAccesible)
    }

    private var etiquetaAccesible: String {
        var mejor: NegPuntoDia? = nil
        for p in puntos where p.valor > (mejor?.valor ?? -1) { mejor = p }
        guard let m = mejor, m.valor > 0 else { return "Ventas por día: sin ventas." }
        return "Ventas por día. El mejor fue el \(NegPeriodoLogica.etiquetaDeDia(m.dia)) con \(Formato.pesos(m.valor))."
    }
}

/// Un reparto en barras horizontales: etiqueta, importe, porcentaje y la barra.
struct NegRepartoView: View {
    @Environment(\.piel) private var piel
    let filas: [NegFilaReparto]
    var mostrarOrdenes = false

    var body: some View {
        VStack(spacing: Esp.m) {
            ForEach(filas) { (f: NegFilaReparto) in
                VStack(alignment: .leading, spacing: 6) {
                    HStack(alignment: .firstTextBaseline, spacing: Esp.s) {
                        Text(f.etiqueta)
                            .btRol(BtLetra.body)
                            .foregroundStyle(piel.bt.text1)
                            .frame(maxWidth: .infinity, alignment: .leading)
                        Text(Formato.pesos(f.valor))
                            .btRol(BtLetra.bodyStrong)
                            .foregroundStyle(piel.bt.text1)
                        Text(Formato.pctTexto(Formato.pct(f.porcentaje)))
                            .btRol(BtLetra.caption)
                            .foregroundStyle(piel.bt.text2)
                            .frame(minWidth: 40, alignment: .trailing)
                    }
                    GeometryReader { (geo: GeometryProxy) in
                        ZStack(alignment: .leading) {
                            Capsule().fill(piel.bt.surface3)
                            Capsule()
                                .fill(piel.bt.goldText)
                                .frame(width: geo.size.width * CGFloat(min(max(f.porcentaje, 0), 100) / 100))
                        }
                    }
                    .frame(height: 8)
                    if mostrarOrdenes && (f.ordenes > 0 || f.boletos > 0) {
                        Text("\(f.ordenes) \(f.ordenes == 1 ? "orden" : "órdenes") · \(Formato.boletos(f.boletos))")
                            .btRol(BtLetra.caption)
                            .foregroundStyle(piel.bt.text2)
                    }
                }
                .accessibilityElement(children: .combine)
            }
        }
    }
}

/// Una barra de avance (0 a 1) con su marca de «lo esperado» opcional.
struct NegBarraAvance: View {
    @Environment(\.piel) private var piel
    let avance: Double
    var esperado: Double? = nil
    var color: Color? = nil

    var body: some View {
        GeometryReader { (geo: GeometryProxy) in
            ZStack(alignment: .leading) {
                Capsule().fill(piel.bt.surface3)
                Capsule()
                    .fill(color ?? piel.bt.goldText)
                    .frame(width: geo.size.width * CGFloat(min(max(avance, 0), 1)))
                if let esperado, esperado > 0, esperado < 1 {
                    Rectangle()
                        .fill(piel.bt.text1.opacity(0.7))
                        .frame(width: 2, height: 14)
                        .offset(x: geo.size.width * CGFloat(esperado) - 1)
                }
            }
        }
        .frame(height: 8)
        .accessibilityHidden(true)
    }
}

// MARK: Etiquetas

struct NegEtiqueta: View {
    enum Tono { case neutro, bueno, aviso, malo }

    @Environment(\.piel) private var piel
    let texto: String
    var tono: Tono = .neutro

    private var color: Color {
        switch tono {
        case .neutro: return piel.bt.text2
        case .bueno: return piel.bt.success
        case .aviso: return piel.bt.warn
        case .malo: return piel.bt.danger
        }
    }

    private var fondo: Color {
        switch tono {
        case .neutro: return piel.bt.surface3
        case .bueno: return piel.bt.successWash
        case .aviso: return piel.bt.warnWash
        case .malo: return piel.bt.dangerWash
        }
    }

    var body: some View {
        Text(texto)
            .btRol(BtLetra.caption)
            .foregroundStyle(color)
            .padding(.horizontal, Esp.s)
            .padding(.vertical, 4)
            .background(fondo, in: Capsule())
    }
}

// MARK: Hoja

/// El marco de las hojas de esta sección: título, cerrar, contenido que se desplaza y un pie fijo (los botones).
struct NegHojaMarco<Contenido: View, Pie: View>: View {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar

    let titulo: String
    let subtitulo: String?
    /// `false` mientras algo importante va en vuelo (un reembolso): la hoja no se puede cerrar a medio envío.
    let puedeCerrar: Bool
    let contenido: Contenido
    let pie: Pie

    init(
        titulo: String, subtitulo: String? = nil, puedeCerrar: Bool = true,
        @ViewBuilder contenido: () -> Contenido, @ViewBuilder pie: () -> Pie
    ) {
        self.titulo = titulo
        self.subtitulo = subtitulo
        self.puedeCerrar = puedeCerrar
        self.contenido = contenido()
        self.pie = pie()
    }

    var body: some View {
        VStack(spacing: 0) {
            HStack(alignment: .top, spacing: Esp.m) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(titulo)
                        .btRol(BtLetra.headline)
                        .foregroundStyle(piel.bt.text1)
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityAddTraits(.isHeader)
                    if let subtitulo {
                        Text(subtitulo).btRol(BtLetra.callout).foregroundStyle(piel.bt.text2)
                    }
                }
                Spacer(minLength: 0)
                Button { cerrar() } label: {
                    IconoBT("ph_x", tam: 22)
                        .foregroundStyle(piel.bt.text1)
                        .frame(width: Alto.toque, height: Alto.toque)
                        .background(piel.bt.surface3, in: Circle())
                }
                .buttonStyle(.plain)
                .disabled(!puedeCerrar)
                .opacity(puedeCerrar ? 1 : 0.4)
                .accessibilityLabel("Cerrar")
            }
            .padding(.horizontal, Esp.margen)
            .padding(.top, Esp.m)
            .padding(.bottom, Esp.s)

            ScrollView {
                VStack(alignment: .leading, spacing: Esp.m) { contenido }
                    .padding(.horizontal, Esp.margen)
                    .padding(.vertical, Esp.s)
                    .frame(maxWidth: 640)
                    .frame(maxWidth: .infinity)
            }
            .scrollDismissesKeyboard(.interactively)

            if Pie.self != EmptyView.self {
                VStack(spacing: Esp.s) { pie }
                    .padding(.horizontal, Esp.margen)
                    .padding(.top, Esp.s)
                    .padding(.bottom, Esp.m)
                    .frame(maxWidth: 640)
                    .frame(maxWidth: .infinity)
                    .background(piel.bt.canvas.opacity(0.96))
            }
        }
        .background(piel.bt.canvas.ignoresSafeArea())
    }
}

// MARK: Archivos para compartir

/// Un archivo ya escrito en la carpeta temporal, listo para el menú de compartir.
struct NegArchivo: Identifiable, Equatable {
    let url: URL
    var id: String { url.path }
    var nombre: String { url.lastPathComponent }
}

enum NegArchivos {
    /// Escribe `datos` en la carpeta temporal con `nombre`. Excel abre mejor un CSV con la marca de orden de bytes UTF-8.
    static func escribir(nombre: String, datos: Data) -> NegArchivo? {
        let seguro: String = nombre.replacingOccurrences(of: "/", with: "-").replacingOccurrences(of: "\\", with: "-")
        let url: URL = FileManager.default.temporaryDirectory.appendingPathComponent(seguro)
        do {
            try datos.write(to: url, options: .atomic)
            return NegArchivo(url: url)
        } catch {
            return nil
        }
    }

    static func escribirCsv(nombre: String, texto: String) -> NegArchivo? {
        var datos = Data([0xEF, 0xBB, 0xBF])
        datos.append(Data(texto.utf8))
        return escribir(nombre: nombre, datos: datos)
    }

    /// El CSV del servidor ya viene en UTF-8: solo se le pone la marca si no la trae.
    static func escribirCsv(nombre: String, datos: Data) -> NegArchivo? {
        if datos.starts(with: [0xEF, 0xBB, 0xBF]) { return escribir(nombre: nombre, datos: datos) }
        var con = Data([0xEF, 0xBB, 0xBF])
        con.append(datos)
        return escribir(nombre: nombre, datos: con)
    }
}

// MARK: Carga con aviso

/// Un error de carga en una línea: arriba de lo que ya se enseña, sin taparlo.
struct NegAvisoDeCarga: View {
    let mensaje: String

    var body: some View {
        BannerAviso(texto: mensaje, tipo: .aviso)
    }
}
