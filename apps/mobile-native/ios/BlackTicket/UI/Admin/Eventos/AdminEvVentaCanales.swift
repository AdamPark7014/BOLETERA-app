import SwiftUI

// Canales de venta: cómo se reparten los boletos entre la web y la app, la taquilla y los socios por API. Tiene que sumar 100 %.
// Es la gemela de `HojaCanalesDeVenta` de Android (`HojaDePublicar.kt`): mismos textos y mismo reparto. A diferencia de Android,
// aquí «Guardar» no se toca mientras no sume 100 y el aviso con lo que falta se ve desde que se cambia una caja.

/// La hoja del reparto de canales. Guarda con `servicio.guardarCanales`, llama a `alGuardar` y se cierra sola.
@MainActor
struct AdminEvCanalesHoja: View {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    let evento: AdminEvEditable
    let servicio: AdminEventosServicio
    let alGuardar: () -> Void

    @State private var web: String
    @State private var taquilla: String
    @State private var socios: String
    /// El reparto que había al abrir: con algo cambiado y sin guardar, arrastrar la hoja hacia abajo ya no la cierra de golpe.
    @State private var original: AdminEvCanales
    @State private var trabajando = false
    @State private var problema: String?

    init(evento: AdminEvEditable, servicio: AdminEventosServicio, alGuardar: @escaping () -> Void) {
        self.evento = evento
        self.servicio = servicio
        self.alGuardar = alGuardar
        let inicial: AdminEvCanales = evento.canales ?? AdminEvCanales(web: 100, taquilla: 0, api: 0)
        _web = State(initialValue: String(inicial.web))
        _taquilla = State(initialValue: String(inicial.taquilla))
        _socios = State(initialValue: String(inicial.api))
        _original = State(initialValue: inicial)
    }

    /// El reparto que dicen las tres cajas.
    private var canales: AdminEvCanales {
        AdminEvVentaReglas.canalesDeTextos(web: web, taquilla: taquilla, api: socios)
    }

    var body: some View {
        let actual: AdminEvCanales = canales
        AdminHojaMarco(titulo: "Canales de venta", subtitulo: "Qué parte de los boletos se vende por cada canal") {
            repartosComunes(actual)
            campos
            total(actual)
        }
        .scrollDismissesKeyboard(.interactively)
        .interactiveDismissDisabled(trabajando || canales != original)
        .safeAreaInset(edge: .bottom, spacing: 0) {
            AdminEvVentaPie(
                textoDelBoton: "Guardar cambios", problema: problema, trabajando: trabajando, habilitado: actual.suma100
            ) {
                guardar()
            }
        }
    }

    // MARK: Atajos

    private func repartosComunes(_ actual: AdminEvCanales) -> some View {
        VStack(alignment: .leading, spacing: Esp.s) {
            AdminV2TituloGrupo(texto: "Repartos comunes")
            AdminFlujoChips(espacio: Esp.s) {
                ForEach(AdminEvVentaReglas.repartosDeCanales) { (r: AdminEvVentaReparto) in
                    ChipBT(titulo: r.nombre, elegido: actual == r.canales) {
                        aplicar(r.canales)
                    }
                }
            }
        }
    }

    private func aplicar(_ c: AdminEvCanales) {
        web = String(c.web)
        taquilla = String(c.taquilla)
        socios = String(c.api)
    }

    // MARK: Ajuste fino

    private var campos: some View {
        VStack(alignment: .leading, spacing: Esp.m) {
            CampoBT(
                titulo: "Web y app (%)", texto: $web, marcador: "0", teclado: .numberPad,
                formato: { (x: String) -> String in AdminEvVentaReglas.soloDigitos(x, maximo: 3) })
            CampoBT(
                titulo: "Taquilla (%)", texto: $taquilla, marcador: "0", teclado: .numberPad,
                formato: { (x: String) -> String in AdminEvVentaReglas.soloDigitos(x, maximo: 3) })
            CampoBT(
                titulo: "Socios comerciales (%)", texto: $socios, marcador: "0", teclado: .numberPad,
                formato: { (x: String) -> String in AdminEvVentaReglas.soloDigitos(x, maximo: 3) })
        }
    }

    // MARK: El total en vivo

    private func total(_ actual: AdminEvCanales) -> some View {
        let colores: BtColores = piel.bt
        let bien: Bool = actual.suma100
        let color: Color = bien ? colores.success : colores.danger
        let icono: String = bien ? "ph_check_circle" : "ph_warning"
        return VStack(alignment: .leading, spacing: Esp.s) {
            HStack(spacing: Esp.s) {
                IconoBT(icono, tam: 20, relleno: true)
                    .foregroundStyle(color)
                Text(AdminEvVentaReglas.totalDeCanales(actual))
                    .btRol(BtLetra.bodyStrong)
                    .foregroundStyle(color)
                Spacer(minLength: Esp.s)
                Text(AdminEvVentaReglas.apoyoDeCanales(actual))
                    .btRol(BtLetra.callout)
                    .foregroundStyle(colores.text2)
            }
            .accessibilityElement(children: .combine)
            barra(actual, color: color)
            if let aviso = AdminEvVentaReglas.avisoDeCanales(actual) {
                AdminV2Aviso(texto: aviso, tipo: .error)
            }
        }
        .padding(Esp.m)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(colores.surface1, in: RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous).stroke(colores.hairline, lineWidth: 1))
    }

    /// Qué tanto del 100 % está repartido.
    private func barra(_ actual: AdminEvCanales, color: Color) -> some View {
        let repartido: Double = min(max(Double(actual.total), 0), 100) / 100
        return GeometryReader { (geo: GeometryProxy) in
            ZStack(alignment: .leading) {
                Capsule().fill(piel.bt.surface3)
                Capsule()
                    .fill(color)
                    .frame(width: geo.size.width * CGFloat(repartido))
            }
        }
        .frame(height: 8)
        .accessibilityHidden(true)
    }

    // MARK: Guardar

    private func guardar() {
        let actual: AdminEvCanales = canales
        guard !trabajando, actual.suma100 else { return }
        problema = nil
        trabajando = true
        Task {
            do {
                try await servicio.guardarCanales(evento.id, actual)
                trabajando = false
                alGuardar()
                cerrar()
            } catch {
                trabajando = false
                if esCancelacion(error) { return }
                problema = AdminEvErrores.mensaje(error)
            }
        }
    }
}
