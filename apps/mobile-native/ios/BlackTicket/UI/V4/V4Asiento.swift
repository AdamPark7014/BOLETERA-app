import SwiftUI

// «Desde tu asiento», sistema v4 (maqueta 04): la escena a sangre, dos pastillas de cristal arriba («Desde tu asiento» y «Vista general»),
// las flechas del asiento anterior y siguiente a los lados, «Mirar atrás» abajo en el centro y, debajo de la escena, una hoja con la zona,
// la fila y el asiento, el precio final, «Elegir este lugar» y «Listo, volver al mapa». Solo el marco: la escena es el visor 3D de siempre
// y cada botón llama a lo mismo que antes (`ControlVisor3D`, `EventoModelo.elegirEsteLugar`).

// MARK: Lógica

enum V4AsientoLogica {

    /// «Fila F · Asiento 11» (con palco: «Palco 3 · Fila A · Asiento 2»).
    static func lugar(_ info: InfoDeAsientoVista) -> String {
        descripcionDeAsiento(palco: info.palco, fila: info.fila, numero: info.numero)
    }

    /// Lo que lee VoiceOver de un botón de asiento vecino: cuál es y, si ya no hay de ese lado, que no hay.
    static func etiquetaDeVecino(titulo: String, habilitado: Bool) -> String {
        habilitado ? titulo + " libre" : titulo + ", no hay más de ese lado"
    }

    /// Qué ofrece la hoja según lo que se sabe del asiento.
    enum Accion: Equatable {
        /// El asiento aún no se conoce (el mapa no lo trae): solo se vuelve al mapa.
        case volver
        /// Libre y sin elegir: «Elegir este lugar» y, aparte, «Listo, volver al mapa».
        case elegir
        /// Ya está en la compra: «Listo, volver al mapa».
        case listo
    }

    static func accion(_ info: InfoDeAsientoVista?) -> Accion {
        guard let info else { return .volver }
        return info.elegido ? .listo : .elegir
    }
}

// MARK: Pastillas de arriba

/// «Desde tu asiento» (el título de la pantalla) y «Vista general» (vuelve al recinto entero), en cristal oscuro sobre la escena.
struct V4AsientoSuperior: View {
    let alVerGeneral: () -> Void

    var body: some View {
        HStack(spacing: V4Espacio.s3) {
            HStack(spacing: V4Espacio.s2) {
                V4Glifo("eye", .relleno, tam: 22)
                Text("Desde tu asiento")
                    .font(V4Rol.fuerte.font)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
            }
            .foregroundStyle(Color.white)
            .padding(.horizontal, V4Espacio.s4)
            .frame(minHeight: 52)
            .frame(maxWidth: .infinity)
            .v4CristalOscuro()
            .accessibilityElement(children: .combine)
            .accessibilityAddTraits(.isHeader)
            Button {
                Haptica.toque(.light)
                alVerGeneral()
            } label: {
                HStack(spacing: V4Espacio.s2) {
                    V4Glifo("map-trifold", .relleno, tam: 22)
                    Text("Vista general")
                        .font(V4Rol.fuerte.font)
                        .lineLimit(1)
                        .minimumScaleFactor(0.8)
                }
                .foregroundStyle(Color.white)
                .padding(.horizontal, V4Espacio.s4)
                .frame(minHeight: 52)
                .frame(maxWidth: .infinity)
                .v4CristalOscuro()
                .contentShape(Capsule())
            }
            .buttonStyle(V4EstiloPulsado(hundimiento: 0.96))
            .accessibilityLabel("Vista general")
            .accessibilityIdentifier("desde-asiento.vista-general")
        }
        .padding(.horizontal, V4Espacio.margen)
        .padding(.top, V4Espacio.s2)
    }
}

extension View {
    /// La pastilla de cristal oscuro sobre una escena: negro translúcido y filo claro, legible sobre cualquier cuadro del 3D.
    func v4CristalOscuro() -> some View {
        self
            .background(Color.black.opacity(0.5), in: Capsule())
            .background(.ultraThinMaterial, in: Capsule())
            .overlay(Capsule().strokeBorder(Color.white.opacity(0.18), lineWidth: 1))
    }
}

// MARK: Flechas y «Mirar atrás»

/// El asiento libre anterior y el siguiente a los lados de la escena y «Mirar atrás» debajo, en el centro.
@MainActor
struct V4AsientoMandos: View {
    let modelo: EventoModelo
    @ObservedObject var control: ControlVisor3D

    var body: some View {
        let id: String? = control.asientoId
        let vecinos: VecinosVisor3D? = control.vecinos.flatMap { (v: VecinosVisor3D) -> VecinosVisor3D? in v.asientoId == id ? v : nil }
        let anterior: String? = vecinos?.anterior
        let siguiente: String? = vecinos?.siguiente
        let tituloAnterior: String = FichaTresD.etiquetaDeVecino(
            numero: anterior.flatMap { (i: String) -> String? in modelo.infoDeAsiento(i)?.numero }, paso: -1)
        let tituloSiguiente: String = FichaTresD.etiquetaDeVecino(
            numero: siguiente.flatMap { (i: String) -> String? in modelo.infoDeAsiento(i)?.numero }, paso: 1)
        VStack(spacing: V4Espacio.s3) {
            Spacer(minLength: 0)
            HStack {
                flecha(
                    glifo: "caret-left", titulo: tituloAnterior, habilitado: anterior != nil,
                    identificador: "desde-asiento.anterior"
                ) { control.irAlVecino(-1) }
                Spacer(minLength: 0)
                flecha(
                    glifo: "caret-right", titulo: tituloSiguiente, habilitado: siguiente != nil,
                    identificador: "desde-asiento.siguiente"
                ) { control.irAlVecino(1) }
            }
            .padding(.horizontal, V4Espacio.s4)
            Button {
                Haptica.toque(.light)
                control.mirarAtras()
            } label: {
                HStack(spacing: V4Espacio.s2) {
                    V4Glifo("arrow-counter-clockwise", .negrita, tam: 20)
                    Text("Mirar atrás")
                        .font(V4Rol.fuerte.font)
                        .lineLimit(1)
                }
                .foregroundStyle(Color.white)
                .padding(.horizontal, V4Espacio.s5)
                .frame(minHeight: 48)
                .v4CristalOscuro()
                .contentShape(Capsule())
            }
            .buttonStyle(V4EstiloPulsado(hundimiento: 0.96))
            .accessibilityLabel("Mirar atrás")
            .accessibilityIdentifier("desde-asiento.mirar-atras")
            .padding(.bottom, V4Espacio.s10 * 2 + V4Espacio.s2)
        }
    }

    private func flecha(
        glifo: String, titulo: String, habilitado: Bool, identificador: String, accion: @escaping () -> Void
    ) -> some View {
        Button {
            Haptica.toque(.light)
            accion()
        } label: {
            V4Glifo(glifo, .negrita, tam: 24)
                .foregroundStyle(Color.white.opacity(habilitado ? 1 : 0.4))
                .frame(width: 56, height: 56)
                .background(Color.black.opacity(0.5), in: Circle())
                .background(.ultraThinMaterial, in: Circle())
                .overlay(Circle().strokeBorder(Color.white.opacity(0.18), lineWidth: 1))
                .contentShape(Circle())
        }
        .buttonStyle(V4EstiloPulsado(hundimiento: 0.94))
        .disabled(!habilitado)
        .accessibilityLabel(V4AsientoLogica.etiquetaDeVecino(titulo: titulo, habilitado: habilitado))
        .accessibilityIdentifier(identificador)
    }
}

// MARK: La hoja de abajo

/// La zona con su color, la fila y el asiento, cuántos quedan, el precio final y las dos salidas.
@MainActor
struct V4AsientoPanel: View {
    @Environment(\.piel) private var piel
    let modelo: EventoModelo
    @ObservedObject var control: ControlVisor3D

    var body: some View {
        let c: V4Colores = piel.v4
        let info: InfoDeAsientoVista? = control.asientoId.flatMap { (i: String) -> InfoDeAsientoVista? in modelo.infoDeAsiento(i) }
        let forma: UnevenRoundedRectangle = UnevenRoundedRectangle(
            topLeadingRadius: V4Radio.xxl, topTrailingRadius: V4Radio.xxl, style: .continuous)
        VStack(alignment: .leading, spacing: V4Espacio.s4) {
            if let info { datos(info, c) }
            acciones(info)
        }
        .padding(.horizontal, V4Espacio.margen)
        .padding(.top, V4Espacio.s6)
        .padding(.bottom, V4Espacio.s4)
        .frame(maxWidth: .infinity)
        .background(alignment: .top) {
            forma.fill(c.card)
                .shadow(color: Color.black.opacity(0.22), radius: 18, x: 0, y: -4)
                .ignoresSafeArea(edges: .bottom)
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("desde-asiento.panel")
    }

    private func colorDeLaZona(_ info: InfoDeAsientoVista, _ c: V4Colores) -> Color {
        if let zonas = modelo.zonasMapa, let zona = zonas.zonas.first(where: { (z: ZonaMapa) -> Bool in z.nombre == info.zona }) {
            return V4Plano.color(zona.borde)
        }
        return c.tx3
    }

    private func datos(_ info: InfoDeAsientoVista, _ c: V4Colores) -> some View {
        let nombre: String = info.zona.trimmingCharacters(in: .whitespacesAndNewlines)
        let quedan: String? = FichaTresD.disponibles(info.disponibles)
        return HStack(alignment: .top, spacing: V4Espacio.s4) {
            VStack(alignment: .leading, spacing: V4Espacio.s1) {
                if !nombre.isEmpty {
                    HStack(spacing: V4Espacio.s2) {
                        RoundedRectangle(cornerRadius: 4, style: .continuous)
                            .fill(colorDeLaZona(info, c))
                            .frame(width: 16, height: 16)
                            .accessibilityHidden(true)
                        Text(nombre)
                            .v4(.cifraM)
                            .foregroundStyle(c.tx)
                            .lineLimit(2)
                            .minimumScaleFactor(0.8)
                    }
                }
                Text(V4AsientoLogica.lugar(info))
                    .font(V4Rol.cuerpo.font)
                    .foregroundStyle(c.tx2)
                    .fixedSize(horizontal: false, vertical: true)
                if let quedan {
                    Text(quedan)
                        .font(V4Rol.meta.font)
                        .foregroundStyle(c.tx2)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityElement(children: .combine)
            if let precio = info.precio {
                VStack(alignment: .trailing, spacing: V4Espacio.s1) {
                    Text(PrecioFicha.texto(precio))
                        .v4(.cifraL)
                        .foregroundStyle(c.tx)
                        .lineLimit(1)
                        .minimumScaleFactor(0.7)
                    Text("con cargos e IVA")
                        .font(V4Rol.meta.font)
                        .foregroundStyle(c.tx2)
                        .lineLimit(1)
                }
                .accessibilityElement(children: .combine)
            }
        }
    }

    @ViewBuilder
    private func acciones(_ info: InfoDeAsientoVista?) -> some View {
        switch V4AsientoLogica.accion(info) {
        case .elegir:
            VStack(spacing: V4Espacio.s2) {
                V4Boton(titulo: "Elegir este lugar") {
                    if let info { modelo.elegirEsteLugar(info.id) }
                }
                .accessibilityIdentifier("desde-asiento.elegir")
                V4Boton(titulo: "Listo, volver al mapa", estilo: .texto, alto: V4Espacio.toque) { control.verRecinto() }
                    .accessibilityIdentifier("desde-asiento.listo")
            }
        case .listo:
            // Ya está en la compra: se vuelve al recinto para seguir eligiendo o pagar desde la barra.
            V4Boton(titulo: "Listo, volver al mapa", glifo: "check-circle") { control.verRecinto() }
                .accessibilityIdentifier("desde-asiento.listo")
        case .volver:
            V4Boton(titulo: "Volver al mapa") { control.verRecinto() }
                .accessibilityIdentifier("desde-asiento.listo")
        }
    }
}
