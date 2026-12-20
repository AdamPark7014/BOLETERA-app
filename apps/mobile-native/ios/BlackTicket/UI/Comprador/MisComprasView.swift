import SwiftUI

/// «Mis compras»: las compras de la cuenta con su estado, el recibo, los reembolsos y la factura (`GET orders/mine`).
/// Gemelo de `ui/comprador/MisComprasScreen.kt` (Android). La regla de negocio vive en el API; aquí solo se arma la pantalla.
///
/// No lleva su propio `NavigationStack`: la empuja el Perfil. La lista separa lo que sigue vivo («En curso») de lo demás
/// («Historial»); tocar una compra abre su detalle.
@MainActor
@Observable
final class MisComprasModelo {
    var estado: EstadoCarga<[Compra]> = .inicial
    /// «Ahora» se toma al cargar la lista: decide qué compras sin pagar siguen apartadas.
    var ahora = Date()
    var recargando = false

    func cargar(_ cuenta: ApiCuenta) async {
        guard !recargando else { return }
        recargando = true
        defer { recargando = false }
        // Con datos a la vista no se tapa la lista con el girador: se refresca en silencio y, si falla, se queda lo que había.
        let habia: [Compra]? = estado.valor
        if habia == nil { estado = .cargando }
        do {
            let lista: [Compra] = try await cuenta.compras()
            ahora = Date()
            estado = .listo(lista)
        } catch {
            if esCancelacion(error) { return }
            if habia == nil { estado = .desde(error) }
        }
    }

    func compra(folio: String) -> Compra? {
        estado.valor?.first { $0.folio == folio }
    }
}

/// El color de cada estado: ninguno es gris; la palabra va escrita siempre (el color solo apoya).
extension EstadoDeCompra {
    func color(_ piel: Piel) -> Color {
        switch self {
        case .pagada: return piel.exito
        case .porPagar, .vencida: return piel.aviso
        case .fallida: return piel.peligro
        case .cancelada: return ColorModulo.morado
        case .reembolsoEnCurso: return ColorModulo.azul
        case .reembolsada: return ColorModulo.turquesa
        }
    }

    var icono: String {
        switch self {
        case .pagada: return "ph_check_circle"
        case .porPagar: return "ph_clock"
        case .vencida: return "ph_hourglass"
        case .fallida: return "ph_warning_circle"
        case .cancelada: return "ph_x_circle"
        case .reembolsoEnCurso: return "ph_arrow_counter_clockwise"
        case .reembolsada: return "ph_arrow_circle_down"
        }
    }
}

@MainActor
struct MisComprasView: View {
    @Environment(\.piel) private var piel
    @Environment(SessionStore.self) private var sesion

    /// Lleva a la pestaña de boletos y cierra Mis compras (lo decide quien la empujó).
    var alVerBoletos: () -> Void = {}

    @State private var modelo = MisComprasModelo()
    @State private var abierta: String?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Esp.m) {
                EncabezadoPantalla(titulo: "Mis compras", subtitulo: subtitulo)
                contenido
            }
            .padding(.horizontal, Esp.margen)
            .padding(.top, Esp.mini)
            .padding(.bottom, Esp.xl)
            .compradorAnchoLegible(Adaptable.anchoForma)
        }
        .scrollIndicators(.hidden)
        .refreshable { await modelo.cargar(sesion.cuenta) }
        .background(piel.fondo.ignoresSafeArea())
        .ocultaBarraInferior()
        .navigationTitle("")
        .navigationBarTitleDisplayMode(.inline)
        .toolbarBackground(piel.fondo, for: .navigationBar)
        .toolbarColorScheme(piel.esquema, for: .navigationBar)
        .task { await modelo.cargar(sesion.cuenta) }
        .navigationDestination(item: $abierta) { (folio: String) in
            CompraDetalleView(modelo: modelo, folio: folio, alVerBoletos: alVerBoletos)
        }
    }

    private var subtitulo: String? {
        guard let n = modelo.estado.valor?.count, n > 0 else { return nil }
        return n == 1 ? "1 compra" : "\(n) compras"
    }

    @ViewBuilder
    private var contenido: some View {
        switch modelo.estado {
        case .inicial, .cargando:
            EsqueletoLista(filas: 4, alto: 76)
                .accessibilityLabel("Cargando tus compras")
        case .fallo(let mensaje, let sinSenal):
            EstadoErrorView(mensaje: mensaje, sinSenal: sinSenal) {
                Task { await modelo.cargar(sesion.cuenta) }
            }
        case .listo(let lista):
            if lista.isEmpty {
                EstadoVacioView(
                    icono: "ph_receipt",
                    titulo: "Aún no tienes compras",
                    detalle: "Cuando compres boletos, aquí verás el recibo, el estado del pago, los reembolsos y podrás pedir tu factura.",
                    color: BtAccion.marca,
                    accionTitulo: "Ver mis boletos",
                    accion: alVerBoletos
                )
            } else {
                listaDe(lista)
            }
        }
    }

    private func listaDe(_ lista: [Compra]) -> some View {
        let vigentes: [Compra] = lista.filter { $0.esVigente(ahora: modelo.ahora) }
        let resto: [Compra] = lista.filter { !$0.esVigente(ahora: modelo.ahora) }
        return VStack(alignment: .leading, spacing: Esp.s) {
            if !vigentes.isEmpty {
                etiqueta("En curso")
                ForEach(vigentes) { (c: Compra) in fila(c) }
            }
            if !resto.isEmpty {
                etiqueta(vigentes.isEmpty ? "Compras" : "Historial")
                    .padding(.top, vigentes.isEmpty ? 0 : Esp.m)
                ForEach(resto) { (c: Compra) in fila(c) }
            }
        }
    }

    private func etiqueta(_ texto: String) -> some View {
        Text(texto.uppercased())
            .font(Tipo.etiquetaNegrita)
            .foregroundStyle(piel.tintaSuave)
            .padding(.leading, Esp.mini)
            .accessibilityAddTraits(.isHeader)
    }

    private func fila(_ c: Compra) -> some View {
        FilaDeCompra(compra: c, ahora: modelo.ahora) {
            Haptica.toque(.light)
            abierta = c.folio
        }
    }
}

/// Una compra en la lista: círculo del estado, evento, «estado · boletos · total», fecha y, si hay algo pendiente, la frase.
private struct FilaDeCompra: View {
    @Environment(\.piel) private var piel
    let compra: Compra
    let ahora: Date
    let alTocar: () -> Void

    private var estado: EstadoDeCompra { compra.estadoEn(ahora: ahora) }
    private var titulo: String {
        let t: String = compra.evento?.titulo ?? ""
        return t.isEmpty ? "Compra \(compra.folio)" : t
    }

    private var resumen: String {
        var partes: [String] = [estado.titular]
        if compra.boletos > 0 { partes.append(compra.boletos == 1 ? "1 boleto" : "\(compra.boletos) boletos") }
        partes.append(Formato.precio(compra.total))
        return partes.joined(separator: " · ")
    }

    var body: some View {
        let color: Color = estado.color(piel)
        let aviso: ReglasDeCompra.AvisoDeCompra? = ReglasDeCompra.aviso(de: compra, ahora: ahora)
        let fecha: String = ReglasDeCompra.fechaConAnio(compra.creadaEn)
        return Button(action: alTocar) {
            HStack(spacing: Esp.m) {
                ZStack {
                    Circle().fill(color.opacity(0.14))
                    IconoBT(estado.icono, tam: 24, relleno: true).foregroundStyle(color)
                }
                .frame(width: 44, height: 44)
                VStack(alignment: .leading, spacing: 2) {
                    Text(titulo)
                        .font(Tipo.cuerpoSemi).foregroundStyle(piel.tinta)
                        .lineLimit(2).multilineTextAlignment(.leading)
                    Text(resumen)
                        .font(Tipo.secundario).foregroundStyle(piel.tintaSuave).tnum()
                        .lineLimit(2).multilineTextAlignment(.leading)
                    if !fecha.isEmpty {
                        Text("Compraste el \(fecha)")
                            .font(Tipo.secundario).foregroundStyle(piel.tintaSuave)
                    }
                    if let aviso {
                        Text(aviso.texto)
                            .font(Tipo.secundarioSemi)
                            .foregroundStyle(aviso.peligro ? piel.peligro : piel.tinta)
                            .multilineTextAlignment(.leading)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                IconoBT("ph_caret_right", tam: 20).foregroundStyle(piel.tintaSuave)
            }
            .padding(Esp.m)
            .frame(maxWidth: .infinity, minHeight: 76, alignment: .leading)
            .background(piel.superficie, in: RoundedRectangle(cornerRadius: Radio.tarjeta, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: Radio.tarjeta, style: .continuous).stroke(piel.borde, lineWidth: 1))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .combine)
        .accessibilityHint("Ver la compra de \(titulo)")
    }
}
