import SwiftUI

// Piezas de «Elegir lugares» y «Desde tu asiento» (maquetas 03 y 04): lo que antes vivía como botones sobre o bajo el recinto ahora va
// FUERA de él, en filas propias: cabecera, «Plano · 3D» con las capas, leyenda de precios con «restablecer» y el panel del asiento
// (anterior / siguiente, de qué asiento se trata, precio y «Elegir este lugar»).

/// Le da a su contenido el `ControlVisor3D` observado: el control es un `ObservableObject` (no `@Observable`), así que quien lo lee
/// dentro de una vista `@Observable` no se entera de sus cambios sin este puente.
struct ConControlDelVisor<Contenido: View>: View {
    @ObservedObject var control: ControlVisor3D
    let contenido: (ControlVisor3D) -> Contenido

    var body: some View { contenido(control) }
}

/// «Plano · 3D» con «Precio» y «Ocupación» al lado (3D de la pantalla completa). Observa el control para encender la capa activa.
struct FilaVistaConCapas: View {
    @ObservedObject var control: ControlVisor3D
    let alPlano: () -> Void
    let alVer3D: () -> Void
    let alDesdeAsiento: () -> Void

    var body: some View {
        FilaVistaMapa(
            en3D: true,
            conAsiento: false,
            alPlano: alPlano,
            alVer3D: alVer3D,
            alDesdeAsiento: alDesdeAsiento,
            capaActiva: control.capa,
            alElegirCapa: { (capa: CapaVisor3D) in control.elegirCapa(capa) }
        )
    }
}

/// Botón redondo de la cabecera (volver): 48 pt de toque, vidrio y línea fina.
struct BotonRedondoDeCabecera: View {
    @Environment(\.piel) private var piel
    let icono: String
    let etiqueta: String
    let identificador: String
    let accion: () -> Void

    var body: some View {
        let colores: BtColores = piel.bt
        Button(action: accion) {
            IconoBT(icono, tam: 22)
                .foregroundStyle(colores.text1)
                .frame(width: BtTamano.tactilMinimo, height: BtTamano.tactilMinimo)
                .background(colores.glass, in: Circle())
                .overlay(Circle().strokeBorder(colores.line, lineWidth: 1))
                .contentShape(Circle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(etiqueta)
        .accessibilityIdentifier(identificador)
    }
}

/// La cabecera de la pantalla completa: volver, el nombre del evento y, debajo, cuándo y dónde. En «Desde tu asiento» el título cambia y a la
/// derecha aparece «Vista general».
struct CabeceraDelMapaCompleto: View {
    @Environment(\.piel) private var piel
    let titulo: String
    let subtitulo: String
    let alVolver: () -> Void
    /// «Vista general» (solo en «Desde tu asiento»); `nil` = no se ofrece.
    var alVerGeneral: (() -> Void)? = nil

    var body: some View {
        let colores: BtColores = piel.bt
        HStack(spacing: Esp.m) {
            BotonRedondoDeCabecera(
                icono: "ph_caret_left", etiqueta: alVerGeneral == nil ? "Cerrar el mapa" : "Volver a la vista general",
                identificador: "mapa.completo.cerrar", accion: alVolver
            )
            VStack(alignment: .leading, spacing: 2) {
                Text(titulo)
                    .btRol(BtLetra.headline)
                    .foregroundStyle(colores.text1)
                    .lineLimit(1)
                    .accessibilityAddTraits(.isHeader)
                if !subtitulo.isEmpty {
                    Text(subtitulo)
                        .btRol(BtLetra.callout)
                        .foregroundStyle(colores.text2)
                        .lineLimit(1)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            if let alVerGeneral {
                Button(action: alVerGeneral) {
                    HStack(spacing: Esp.mini + 2) {
                        IconoBT("ph_map_trifold", tam: 18)
                        Text("Vista general")
                            .font(BtFuente.calloutSemibold)
                            .lineLimit(1)
                            .fixedSize(horizontal: true, vertical: false)
                    }
                    .foregroundStyle(colores.goldText)
                    .frame(minHeight: BtTamano.tactilMinimo)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Vista general del recinto")
                .accessibilityIdentifier("desde-asiento.vista-general")
            }
        }
        .padding(.horizontal, Esp.margen)
        .padding(.vertical, Esp.s)
        .frame(minHeight: BtTamano.tactilMinimo + Esp.s)
    }
}

/// Debajo del recinto en 3D: la leyenda de precios (el más barato, una barra de dorado oscuro a claro, el más caro) y el botón de
/// restablecer la vista. Es lo único que queda «debajo de la escena»; no tapa nada del recinto.
struct LeyendaDelMapa3D: View {
    @Environment(\.piel) private var piel
    /// Rango de precios finales de las zonas con lugares; `nil` = sin leyenda de precios (solo el botón).
    let rango: (desde: Double, hasta: Double)?
    let alRestablecer: () -> Void

    var body: some View {
        let colores: BtColores = piel.bt
        HStack(spacing: Esp.s) {
            if let rango, rango.hasta - rango.desde >= 0.005 {
                Text(Formato.pesos(rango.desde, decimales: 0))
                    .btRol(BtLetra.callout)
                    .foregroundStyle(colores.text2)
                    .lineLimit(1)
                    .fixedSize(horizontal: true, vertical: false)
                Capsule()
                    .fill(LinearGradient(colors: [colores.goldDeep, colores.gold], startPoint: .leading, endPoint: .trailing))
                    .frame(height: 8)
                    .accessibilityHidden(true)
                Text(Formato.pesos(rango.hasta, decimales: 0))
                    .btRol(BtLetra.callout)
                    .foregroundStyle(colores.text2)
                    .lineLimit(1)
                    .fixedSize(horizontal: true, vertical: false)
            } else {
                Spacer(minLength: 0)
            }
            BotonRedondoDeCabecera(
                icono: "ph_arrows_clockwise", etiqueta: "Restablecer la vista del recinto",
                identificador: "mapa.completo.restablecer", accion: alRestablecer
            )
        }
        .padding(.horizontal, Esp.margen)
        .padding(.vertical, Esp.s)
        .accessibilityElement(children: .contain)
    }
}

/// Lo de abajo de «Desde tu asiento»: asiento anterior y siguiente (los LIBRES de al lado en la fila), de qué asiento se trata con su
/// precio final y «Elegir este lugar». Todo en filas propias: ninguna pieza se encima a la escena.
@MainActor
struct PanelDesdeTuAsiento: View {
    @Environment(\.piel) private var piel
    let modelo: EventoModelo
    @ObservedObject var control: ControlVisor3D

    var body: some View {
        let colores: BtColores = piel.bt
        let id: String? = control.asientoId
        let info: InfoDeAsientoVista? = id.flatMap { (i: String) -> InfoDeAsientoVista? in modelo.infoDeAsiento(i) }
        let vecinos: VecinosVisor3D? = control.vecinos.flatMap { (v: VecinosVisor3D) -> VecinosVisor3D? in v.asientoId == id ? v : nil }
        VStack(alignment: .leading, spacing: Esp.m) {
            filaDeVecinos(vecinos)
            if let info { datos(info, colores: colores) }
            accionPrincipal(info)
        }
        .padding(.horizontal, Esp.margen)
        .padding(.top, Esp.m)
        .padding(.bottom, Esp.s)
        .frame(maxWidth: .infinity)
        .background(colores.surface2.ignoresSafeArea(edges: .bottom))
        .overlay(alignment: .top) { Rectangle().fill(colores.hairline).frame(height: 1) }
        .accessibilityIdentifier("desde-asiento.panel")
    }

    // MARK: Anterior / siguiente

    private func filaDeVecinos(_ vecinos: VecinosVisor3D?) -> some View {
        let anterior: String? = vecinos?.anterior
        let siguiente: String? = vecinos?.siguiente
        let etiquetaAnterior: String = FichaTresD.etiquetaDeVecino(
            numero: anterior.flatMap { (i: String) -> String? in modelo.infoDeAsiento(i)?.numero }, paso: -1
        )
        let etiquetaSiguiente: String = FichaTresD.etiquetaDeVecino(
            numero: siguiente.flatMap { (i: String) -> String? in modelo.infoDeAsiento(i)?.numero }, paso: 1
        )
        return HStack(spacing: Esp.s) {
            BotonDeVecino(
                titulo: etiquetaAnterior, icono: "ph_caret_left", alFinal: false, habilitado: anterior != nil,
                identificador: "desde-asiento.anterior"
            ) { control.irAlVecino(-1) }
            BotonRedondoDeCabecera(
                icono: "ph_arrow_u_up_left", etiqueta: "Mirar atrás", identificador: "desde-asiento.mirar-atras"
            ) { control.mirarAtras() }
            BotonDeVecino(
                titulo: etiquetaSiguiente, icono: "ph_caret_right", alFinal: true, habilitado: siguiente != nil,
                identificador: "desde-asiento.siguiente"
            ) { control.irAlVecino(1) }
        }
    }

    // MARK: De qué asiento se trata

    private func datos(_ info: InfoDeAsientoVista, colores: BtColores) -> some View {
        HStack(alignment: .top, spacing: Esp.m) {
            VStack(alignment: .leading, spacing: 2) {
                Text(info.titulo)
                    .btRol(BtLetra.headline)
                    .foregroundStyle(colores.text1)
                    .fixedSize(horizontal: false, vertical: true)
                if let quedan = FichaTresD.disponibles(info.disponibles) {
                    Text(quedan + " en la zona")
                        .btRol(BtLetra.callout)
                        .foregroundStyle(colores.text2)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            if let precio = info.precio {
                VStack(alignment: .trailing, spacing: 2) {
                    Text(PrecioFicha.texto(precio))
                        .font(Tipografia.cifra(24, .bold))
                        .foregroundStyle(colores.text1)
                        .lineLimit(1)
                        .minimumScaleFactor(0.7)
                    Text("con cargos e IVA")
                        .btRol(BtLetra.callout)
                        .foregroundStyle(colores.text2)
                        .lineLimit(1)
                }
                .accessibilityElement(children: .combine)
            }
        }
        .accessibilityElement(children: .combine)
    }

    // MARK: Elegir

    @ViewBuilder
    private func accionPrincipal(_ info: InfoDeAsientoVista?) -> some View {
        if let info, info.elegido {
            // Ya está en la compra: se vuelve al recinto para seguir eligiendo o pagar desde la barra.
            BotonPrincipal(titulo: "Listo, volver al mapa", icono: "ph_check") { control.verRecinto() }
                .accessibilityIdentifier("desde-asiento.listo")
        } else if let info {
            BotonPrincipal(titulo: "Elegir este lugar") { modelo.elegirEsteLugar(info.id) }
                .accessibilityIdentifier("desde-asiento.elegir")
        } else {
            BotonPrincipal(titulo: "Volver al mapa") { control.verRecinto() }
                .accessibilityIdentifier("desde-asiento.listo")
        }
    }
}

/// «‹ Asiento 27» o «Asiento 29 ›»: una pastilla ancha, de 52 pt, con el chevron del lado al que lleva. Apagada si ya no hay de ese lado.
struct BotonDeVecino: View {
    @Environment(\.piel) private var piel
    let titulo: String
    let icono: String
    /// El chevron va después del texto (siguiente) o antes (anterior).
    let alFinal: Bool
    let habilitado: Bool
    let identificador: String
    let accion: () -> Void

    var body: some View {
        let colores: BtColores = piel.bt
        Button(action: accion) {
            HStack(spacing: Esp.s) {
                if !alFinal { IconoBT(icono, tam: 18) }
                Text(titulo)
                    .font(BtFuente.calloutSemibold)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
                if alFinal { IconoBT(icono, tam: 18) }
            }
            .foregroundStyle(habilitado ? colores.text1 : colores.text2.opacity(0.5))
            .frame(maxWidth: .infinity, minHeight: 52)
            .background(colores.glass, in: Capsule())
            .overlay(Capsule().strokeBorder(colores.line, lineWidth: 1))
            .contentShape(Capsule())
        }
        .buttonStyle(.plain)
        .disabled(!habilitado)
        .accessibilityLabel(habilitado ? titulo + " libre" : titulo + ", no hay más de ese lado")
        .accessibilityIdentifier(identificador)
    }
}
