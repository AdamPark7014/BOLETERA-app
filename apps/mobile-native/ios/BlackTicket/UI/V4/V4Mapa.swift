import SwiftUI

// Elegir lugares (iPhone v4). El marco de la pantalla completa del mapa: cabecera con «Plano · 3D», capas «Precio · Ocupación» y
// «Desde tu asiento», chips de zona (o la leyenda de la capa «Ocupación»), y lo que va dentro de la hoja de abajo (de qué zona y
// qué lugares se llevan). El plano y el 3D siguen siendo los de siempre: aquí solo cambia lo que los rodea.

// MARK: Lógica (pura, con pruebas)

/// Un chip de zona del plano: el nivel de la leyenda, las ofertas que lo forman y si es el elegido.
struct V4ChipDeZona: Identifiable, Equatable {
    let nivel: V4NivelLeyenda
    /// Las ofertas del nivel con lugares, en el orden en que se ofrecen; vacío si está agotado.
    let ofertaIds: [String]
    let elegida: Bool

    var id: String { nivel.id }
    /// Lo que se elige al tocar el chip: la primera zona del nivel con lugares. `nil`: agotado, no hay nada que elegir.
    var ofertaAElegir: String? { ofertaIds.first }
}

/// Cuánto se ha vendido, en el lenguaje de la capa «Ocupación» del 3D («45 % vendido · 1,204 lugares libres»).
struct V4ResumenOcupacion: Equatable {
    let porcentajeVendido: Int
    let libres: Int

    var texto: String {
        let lugares: String = libres == 1 ? "1 lugar libre" : "\(V4EventoLogica.miles(libres)) lugares libres"
        return "\(porcentajeVendido) % vendido · \(lugares)"
    }
}

enum V4MapaLogica {
    /// Los chips de zona, del nivel más caro al más barato (como la leyenda de la ficha).
    static func chips(ofertas: [Oferta], zonas: MapaZonas?, ofertaElegidaId: String?) -> [V4ChipDeZona] {
        let ordenados: [CompradorNivel] = V4EventoLogica.nivelesOrdenados(ofertas)
        let niveles: [V4NivelLeyenda] = V4EventoLogica.niveles(ofertas: ofertas, zonas: zonas)
        guard ordenados.count == niveles.count else { return [] }
        var salida: [V4ChipDeZona] = []
        for (i, nivel) in ordenados.enumerated() {
            let conLugares: [String] = nivel.zonas
                .filter { (z: CompradorZona) -> Bool in !z.oferta.agotada }
                .map { (z: CompradorZona) -> String in z.oferta.id }
            let todas: [String] = nivel.zonas.map { (z: CompradorZona) -> String in z.oferta.id }
            let elegida: Bool = ofertaElegidaId.map { (id: String) -> Bool in todas.contains(id) } ?? false
            salida.append(V4ChipDeZona(nivel: niveles[i], ofertaIds: conLugares, elegida: elegida))
        }
        return salida
    }

    /// Lo vendido de todo el recinto; `nil` si algún nivel no dice cuántos lugares tiene o cuántos quedan (no se inventa una cifra).
    static func ocupacion(_ niveles: [V4NivelLeyenda]) -> V4ResumenOcupacion? {
        guard !niveles.isEmpty else { return nil }
        var capacidad: Int = 0
        var libres: Int = 0
        for nivel in niveles {
            guard let l = nivel.libres, let c = nivel.capacidad, c > 0 else { return nil }
            capacidad += c
            libres += min(l, c)
        }
        guard capacidad > 0 else { return nil }
        let vendido: Double = Double(capacidad - libres) / Double(capacidad) * 100
        return V4ResumenOcupacion(porcentajeVendido: Int(vendido.rounded()), libres: libres)
    }

    /// Defecto 2 de las capturas reales: al volver de «Desde tu asiento» la hoja con el total y «Comprar» no regresaba, porque SwiftUI
    /// avisa «ya no está» (`nuevo == false`) cuando la hoja se esconde sola y esa pantalla lo tomaba como «cerrarla para siempre».
    /// Aquí solo se acepta «ponerla»; cerrar la pantalla apaga la hoja por su propio camino (`cerrarTodo`).
    static func hojaPuesta(actual: Bool, nuevo: Bool) -> Bool {
        nuevo ? true : actual
    }

    /// «F 11» para el chip de un asiento; palcos y asientos sin fila conservan su descripción completa.
    static func etiquetaDeAsiento(_ a: AsientoElegido) -> String {
        let fila: String = a.fila.trimmingCharacters(in: .whitespaces)
        let numero: String = a.numero.trimmingCharacters(in: .whitespaces)
        if a.palco > 0 || fila.isEmpty || numero.isEmpty { return a.descripcion }
        return fila + " " + numero
    }

    /// «Daniel Boaventura · sábado 27 de febrero · 21:00» bajo el título (el detalle es el día y la hora, o el recinto).
    static func subtitulo(titulo: String, detalle: String) -> String {
        [titulo, detalle].filter { (t: String) -> Bool in !t.isEmpty }.joined(separator: " · ")
    }
}

// MARK: Cabecera

/// Volver, «Plano · 3D» al centro y, a la derecha, restablecer la vista (3D) o «Vista general» (Desde tu asiento); debajo el título.
struct V4MapaCabecera: View {
    @Environment(\.piel) private var piel
    let titulo: String
    let subtitulo: String
    var conSelector = false
    var en3D = false
    let alVolver: () -> Void
    var alPlano: () -> Void = {}
    var alVer3D: () -> Void = {}
    /// Restablecer la vista del recinto (solo en el 3D); `nil`: no se ofrece.
    var alRestablecer: (() -> Void)? = nil
    /// «Vista general» (solo en «Desde tu asiento»); `nil`: no se ofrece.
    var alVerGeneral: (() -> Void)? = nil

    var body: some View {
        let c: V4Colores = piel.v4
        VStack(alignment: .leading, spacing: V4Espacio.s3) {
            HStack(spacing: V4Espacio.s2) {
                V4BotonRedondo(
                    glifo: "caret-left", etiqueta: alVerGeneral == nil ? "Cerrar el mapa" : "Volver a la vista general",
                    peso: .negrita, accion: alVolver
                )
                .accessibilityIdentifier("mapa.completo.cerrar")
                Spacer(minLength: 0)
                if conSelector {
                    V4Segmentado(opciones: ["Plano", "3D"], seleccion: seleccion)
                        .frame(maxWidth: 200)
                }
                Spacer(minLength: 0)
                derecha(c)
            }
            VStack(alignment: .leading, spacing: 2) {
                Text(titulo)
                    .v4(V4Rol.titulo)
                    .foregroundStyle(c.tx)
                    // Un solo renglón: con letra enorme el título en dos le quitaba al mapa la mitad de su alto.
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
                    .dynamicTypeSize(...DynamicTypeSize.accessibility2)
                    .accessibilityAddTraits(.isHeader)
                if !subtitulo.isEmpty {
                    Text(subtitulo.sinPuntoAlInicio)
                        .font(V4Rol.cuerpo.font)
                        .foregroundStyle(c.tx2)
                        .v4Lineas(1)
                        .accessibilityLabel(subtitulo)
                        // Más grande que esto, la hora se cortaba («20…») y el recinto perdía otro renglón.
                        .dynamicTypeSize(...DynamicTypeSize.accessibility1)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
        }
        .padding(.horizontal, V4Espacio.margen)
        .padding(.top, V4Espacio.s2)
        .padding(.bottom, V4Espacio.s3)
    }

    private var seleccion: Binding<Int> {
        Binding<Int>(
            get: { () -> Int in en3D ? 1 : 0 },
            set: { (i: Int) -> Void in
                if i == 1 { alVer3D() } else { alPlano() }
            }
        )
    }

    @ViewBuilder
    private func derecha(_ c: V4Colores) -> some View {
        if let alVerGeneral {
            Button(action: alVerGeneral) {
                HStack(spacing: V4Espacio.s1 + 2) {
                    V4Glifo("map-trifold", .regular, tam: 18)
                    Text("Vista general")
                        .font(V4Rol.etiqueta.font)
                        .lineLimit(1)
                        .fixedSize(horizontal: true, vertical: false)
                }
                .foregroundStyle(c.goldText)
                .padding(.horizontal, V4Espacio.s3)
                .frame(minHeight: V4Espacio.toqueMinimo)
                .background(Capsule(style: .continuous).fill(c.card).v4Sombra(1, radio: 22, c))
                .contentShape(Capsule(style: .continuous))
            }
            .buttonStyle(V4EstiloPulsado())
            .accessibilityLabel("Vista general del recinto")
            .accessibilityIdentifier("desde-asiento.vista-general")
        } else if let alRestablecer {
            V4BotonRedondo(glifo: "arrows-in", etiqueta: "Restablecer la vista del recinto", peso: .negrita, accion: alRestablecer)
                .accessibilityIdentifier("mapa.completo.restablecer")
        } else {
            Color.clear.frame(width: V4Espacio.toqueMinimo, height: V4Espacio.toqueMinimo)
        }
    }
}

// MARK: Capas y «Desde tu asiento»

/// «Precio · Ocupación» (solo en el 3D) y, con lugares elegidos, «Desde tu asiento». Una fila propia: nada se encima al recinto.
struct V4MapaCapas: View {
    @Environment(\.piel) private var piel
    @ObservedObject var control: ControlVisor3D
    let en3D: Bool
    let conAsiento: Bool
    let alDesdeAsiento: () -> Void

    var body: some View {
        if en3D || conAsiento {
            ViewThatFits(in: .horizontal) {
                HStack(spacing: V4Espacio.s2) {
                    if en3D { capas }
                    Spacer(minLength: V4Espacio.s2)
                    if conAsiento { desdeTuAsiento }
                }
                VStack(alignment: .leading, spacing: V4Espacio.s2) {
                    if en3D { capas }
                    if conAsiento { desdeTuAsiento }
                }
            }
            .padding(.horizontal, V4Espacio.margen)
            .padding(.bottom, V4Espacio.s2)
            // Con la letra más grande estas píldoras medían más que el teléfono y ensanchaban toda la pantalla, sin márgenes.
            .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
        }
    }

    private var capas: some View {
        let c: V4Colores = piel.v4
        return HStack(spacing: 2) {
            capa("Precio", activa: control.capa == CapaVisor3D.precio, c) {
                control.elegirCapa(control.capa == CapaVisor3D.precio ? CapaVisor3D.zonas : CapaVisor3D.precio)
            }
            capa("Ocupación", activa: control.capa == CapaVisor3D.ocupacion, c) {
                control.elegirCapa(control.capa == CapaVisor3D.ocupacion ? CapaVisor3D.zonas : CapaVisor3D.ocupacion)
            }
        }
        .padding(3)
        .background(Capsule(style: .continuous).fill(c.card).v4Sombra(1, radio: 24, c))
    }

    private func capa(_ titulo: String, activa: Bool, _ c: V4Colores, accion: @escaping () -> Void) -> some View {
        Button {
            Haptica.toque(.light)
            accion()
        } label: {
            Text(titulo)
                .font(V4Rol.etiqueta.font)
                .lineLimit(1)
                .fixedSize(horizontal: true, vertical: false)
                .foregroundStyle(activa ? c.onInk : c.tx)
                .padding(.horizontal, V4Espacio.s4)
                .frame(minHeight: V4Espacio.toqueMinimo - 6)
                .background(Capsule(style: .continuous).fill(activa ? c.ink : Color.clear))
                .contentShape(Capsule(style: .continuous))
        }
        .buttonStyle(.plain)
        .accessibilityLabel(titulo)
        .accessibilityValue(activa ? "Encendido" : "Apagado")
        .accessibilityAddTraits(activa ? AccessibilityTraits([.isButton, .isSelected]) : AccessibilityTraits.isButton)
    }

    private var desdeTuAsiento: some View {
        let c: V4Colores = piel.v4
        return Button {
            Haptica.toque(.light)
            alDesdeAsiento()
        } label: {
            HStack(spacing: V4Espacio.s2) {
                V4Glifo("eye", .relleno, tam: 18)
                Text("Desde tu asiento")
                    .font(V4Rol.etiqueta.font)
                    .lineLimit(1)
                    .fixedSize(horizontal: true, vertical: false)
            }
            .foregroundStyle(c.goldText)
            .padding(.horizontal, V4Espacio.s4)
            .frame(minHeight: V4Espacio.toque)
            .background {
                Capsule(style: .continuous).fill(c.oscuro ? V4Oro.c300.opacity(0.16) : V4Oro.c100)
                    .overlay(Capsule(style: .continuous).strokeBorder(V4Oro.c300, lineWidth: 1))
            }
            .contentShape(Capsule(style: .continuous))
        }
        .buttonStyle(V4EstiloPulsado())
        .accessibilityLabel("Ver el recinto desde tu asiento")
        .accessibilityIdentifier("mapa.completo.desde-asiento")
    }
}

// MARK: Chips de zona

/// Las zonas del evento como chips que se deslizan: color del plano, nombre y precio. Tocar uno lo elige y el plano se centra en él.
struct V4MapaZonasChips: View {
    @Environment(\.piel) private var piel
    let chips: [V4ChipDeZona]
    /// El color con el que el plano pinta la zona (así el chip y el plano dicen lo mismo).
    let colorDe: (V4ChipDeZona) -> Color
    let alElegir: (V4ChipDeZona) -> Void

    var body: some View {
        let c: V4Colores = piel.v4
        ScrollViewReader { (lector: ScrollViewProxy) in
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: V4Espacio.s2) {
                    ForEach(chips) { (chip: V4ChipDeZona) in
                        boton(chip, c).id(chip.id)
                    }
                }
                .padding(.leading, V4Espacio.margen)
                .padding(.trailing, V4FilaDeLado.aire)
                .padding(.vertical, V4Espacio.s1)
            }
            .v4SigueDeLado()
            .onChange(of: chips.first(where: { (z: V4ChipDeZona) -> Bool in z.elegida })?.id) { _, id in
                guard let id else { return }
                withAnimation(V4Mov.suave) { lector.scrollTo(id, anchor: .center) }
            }
        }
        .accessibilityIdentifier("mapa.completo.zonas")
    }

    private func boton(_ chip: V4ChipDeZona, _ c: V4Colores) -> some View {
        let agotado: Bool = chip.nivel.agotado
        return Button {
            Haptica.toque(.light)
            alElegir(chip)
        } label: {
            HStack(spacing: V4Espacio.s2) {
                RoundedRectangle(cornerRadius: 4, style: .continuous)
                    .fill(colorDe(chip))
                    .frame(width: 12, height: 12)
                Text(chip.nivel.nombre)
                    .font(V4Rol.etiqueta.font)
                    .foregroundStyle(c.tx)
                    .lineLimit(1)
                Text(agotado ? "Agotado" : PrecioFicha.texto(chip.nivel.desde))
                    .font(Font.custom(V4Fuente.semibold, size: 15, relativeTo: .subheadline).monospacedDigit())
                    .foregroundStyle(agotado ? c.bad : c.tx)
                    .lineLimit(1)
            }
            .padding(.horizontal, V4Espacio.s4)
            .frame(minHeight: V4Espacio.toque)
            .background {
                Capsule(style: .continuous).fill(chip.elegida ? V4Oro.c500.opacity(0.16) : c.card)
                    .overlay(Capsule(style: .continuous).strokeBorder(chip.elegida ? V4Oro.c500 : c.line, lineWidth: chip.elegida ? 2 : 1))
            }
            .opacity(agotado ? 0.6 : 1)
            .contentShape(Capsule(style: .continuous))
        }
        .buttonStyle(V4EstiloPulsado(hundimiento: 0.97))
        .disabled(chip.ofertaAElegir == nil)
        .accessibilityLabel(etiqueta(chip))
        .accessibilityAddTraits(chip.elegida ? AccessibilityTraits([.isButton, .isSelected]) : AccessibilityTraits.isButton)
    }

    private func etiqueta(_ chip: V4ChipDeZona) -> String {
        var partes: [String] = [chip.nivel.nombre]
        partes.append(chip.nivel.agotado ? "agotado" : "desde " + PrecioFicha.texto(chip.nivel.desde))
        if let libres = chip.nivel.textoLibres, !chip.nivel.agotado { partes.append(libres) }
        return partes.joined(separator: ", ")
    }
}

// MARK: Capa «Ocupación»

/// La leyenda de la capa «Ocupación»: de verde (casi vacía) a rojo (casi llena) y cuánto se ha vendido. Reemplaza a los chips de zona
/// mientras la capa está encendida (antes seguía la leyenda de zonas y no decía qué significaba cada color).
struct V4MapaLeyendaOcupacion: View {
    @Environment(\.piel) private var piel
    let resumen: V4ResumenOcupacion?

    var body: some View {
        let c: V4Colores = piel.v4
        V4Tarjeta(relleno: V4Espacio.s3 + 2, radio: V4Radio.md) {
            VStack(alignment: .leading, spacing: V4Espacio.s2) {
                HStack(spacing: V4Espacio.s3) {
                    Text("Vacía")
                        .font(V4Rol.meta.font)
                        .foregroundStyle(c.tx2)
                        .fixedSize(horizontal: true, vertical: false)
                    Capsule(style: .continuous)
                        .fill(LinearGradient(colors: V4Ocupacion.paradas, startPoint: .leading, endPoint: .trailing))
                        .frame(height: 10)
                        .accessibilityHidden(true)
                    Text("Llena")
                        .font(V4Rol.meta.font)
                        .foregroundStyle(c.tx2)
                        .fixedSize(horizontal: true, vertical: false)
                }
                // Sin cifras no se explica nada: la barra ya dice de qué color es vacía y de qué color es llena.
                if let texto = resumen?.texto {
                    Text(texto)
                        .font(V4Rol.meta.font)
                        .foregroundStyle(c.tx2)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
        }
        .padding(.horizontal, V4Espacio.margen)
        // Con la letra al máximo la leyenda se comía el mapa entero.
        .letraAcotada()
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("mapa.completo.leyenda-ocupacion")
    }
}

// MARK: Dentro de la hoja

/// Arriba de la hoja: de qué zona se trata y qué lugares se llevan (con una × para soltar cada uno). Sin zona elegida no sale nada.
@MainActor
struct V4MapaResumen: View {
    @Environment(\.piel) private var piel
    @Environment(\.v4Tinte) private var tinte
    let modelo: EventoModelo

    var body: some View {
        if let oferta = modelo.ofertaElegida {
            contenido(oferta, piel.v4)
        }
    }

    private func contenido(_ oferta: Oferta, _ c: V4Colores) -> some View {
        let zona: String = CompradorLogica.interpretarZona(oferta).rotulo
        let asientos: [AsientoElegido] = modelo.asientosElegidos
        let cantidad: Int = modelo.cantidadEfectiva
        return VStack(alignment: .leading, spacing: V4Espacio.s3) {
            HStack(alignment: .firstTextBaseline, spacing: V4Espacio.s2) {
                RoundedRectangle(cornerRadius: 4, style: .continuous)
                    .fill(tinte.ev)
                    .frame(width: 12, height: 12)
                Text(zona)
                    .v4(V4Rol.seccion)
                    .foregroundStyle(c.tx)
                    .lineLimit(2)
                Spacer(minLength: V4Espacio.s2)
                Text(cantidad == 1 ? "1 boleto" : "\(cantidad) boletos")
                    .font(V4Rol.etiqueta.font)
                    .foregroundStyle(c.tx2)
                    .lineLimit(1)
            }
            if asientos.isEmpty {
                if modelo.zonaElegidaTieneAsientos {
                    HStack(alignment: .top, spacing: V4Espacio.s2) {
                        V4Glifo("sparkle", .relleno, tam: 16)
                            .foregroundStyle(c.goldText)
                        Text("Sin elegir, te damos los mejores lugares juntos.")
                            .font(V4Rol.meta.font)
                            .foregroundStyle(c.tx2)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
            } else {
                Text(SeleccionAsientos.resumen(asientos))
                    .font(V4Rol.meta.font)
                    .foregroundStyle(c.tx2)
                    .fixedSize(horizontal: false, vertical: true)
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: V4Espacio.s2) {
                        ForEach(asientos) { (a: AsientoElegido) in
                            chipDeAsiento(a, c)
                        }
                    }
                }
            }
        }
        .accessibilityIdentifier("mapa.completo.resumen")
    }

    private func chipDeAsiento(_ a: AsientoElegido, _ c: V4Colores) -> some View {
        Button {
            Haptica.toque(.light)
            modelo.quitarAsiento(a)
        } label: {
            HStack(spacing: V4Espacio.s2) {
                Text(V4MapaLogica.etiquetaDeAsiento(a))
                    .font(V4Rol.etiqueta.font)
                    .lineLimit(1)
                V4Glifo("x", .negrita, tam: 14)
            }
            .foregroundStyle(c.goldText)
            .padding(.horizontal, V4Espacio.s4)
            .frame(minHeight: V4Espacio.toqueMinimo)
            .background {
                Capsule(style: .continuous).fill(c.oscuro ? V4Oro.c300.opacity(0.16) : V4Oro.c100)
                    .overlay(Capsule(style: .continuous).strokeBorder(V4Oro.c300.opacity(0.7), lineWidth: 1))
            }
            .contentShape(Capsule(style: .continuous))
        }
        .buttonStyle(V4EstiloPulsado())
        .accessibilityLabel("Quitar " + a.descripcion)
    }
}
