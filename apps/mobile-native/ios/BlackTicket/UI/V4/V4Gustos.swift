import SwiftUI

// «¿Qué te gusta ver?», «Mis gustos», la fila «Para ti» de Inicio y la hoja «Lo ves porque». Diseño aprobado por Adam el 25-12-2026.
// Las reglas viven en `V4GustosLogica`; aquí solo se dibujan. Mismos textos y orden que en Android (`V4Gustos.kt`).

// MARK: ¿Qué te gusta ver?

/// La primera vez (y con «Agregar» desde «Mis gustos»): los gustos que hay en la cartelera, con foto real de uno de sus eventos.
@MainActor
struct V4PrimeraVezView: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamano
    @Environment(\.dismiss) private var cerrar
    let gustos: [V4GustoConFoto]
    @State private var elegidos: Set<String>

    init(gustos: [V4GustoConFoto], yaElegidos: [String]) {
        self.gustos = gustos
        let claves: Set<String> = Set(yaElegidos.map { (g: String) -> String in V4GustosLogica.clave(g) })
        let puestos: [String] = gustos.map { (g: V4GustoConFoto) -> String in g.nombre }
            .filter { (n: String) -> Bool in claves.contains(V4GustosLogica.clave(n)) }
        _elegidos = State(initialValue: Set(puestos))
    }

    var body: some View {
        let c: V4Colores = piel.v4
        GeometryReader { (geo: GeometryProxy) in
            ScrollView {
                VStack(alignment: .leading, spacing: V4Espacio.s5) {
                    Text("¿Qué te gusta ver?")
                        .font(Font.custom(V4Fuente.anchoBold, size: 40, relativeTo: .largeTitle))
                        .tracking(-1)
                        .foregroundStyle(c.tx)
                        .fixedSize(horizontal: false, vertical: true)
                        .padding(.horizontal, V4Espacio.s1)
                        .accessibilityAddTraits(.isHeader)
                    // A dos columnas, un gusto que se queda solo al final ocupa todo el ancho: sin hueco a la derecha.
                    let n: Int = numeroDeColumnas(geo.size)
                    let alto: CGFloat = altoDeTarjeta(geo.size, columnas: n)
                    let solo: V4GustoConFoto? = n == 2 && gustos.count % 2 == 1 ? gustos.last : nil
                    VStack(spacing: 10) {
                        LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 10), count: n), spacing: 10) {
                            ForEach(solo == nil ? gustos : Array(gustos.dropLast())) { (g: V4GustoConFoto) in
                                V4TarjetaDeGusto(gusto: g, elegido: elegidos.contains(g.nombre), ancho: n == 2 ? max(220, geo.size.width / 2) : max(180, alto), alto: alto) { alternar(g.nombre) }
                            }
                        }
                        if let solo {
                            V4TarjetaDeGusto(gusto: solo, elegido: elegidos.contains(solo.nombre), ancho: max(420, min(geo.size.width, 760)), alto: alto) { alternar(solo.nombre) }
                        }
                    }
                }
                .padding(.horizontal, V4Espacio.s4)
                .padding(.top, V4Espacio.s8)
                .padding(.bottom, V4Espacio.s6)
                .frame(maxWidth: esTabletaAcostada(geo.size) ? Adaptable.anchoContenido : 760)
                .frame(maxWidth: .infinity)
            }
            .scrollIndicators(.hidden)
        }
        .safeAreaInset(edge: .bottom, spacing: 0) { pie }
        .background(c.bg.ignoresSafeArea())
        .interactiveDismissDisabled()
    }

    private func esTabletaAcostada(_ t: CGSize) -> Bool { t.width > t.height && t.height >= 600 }

    /// En iPad los carteles crecen para llenar la pantalla: con el alto del teléfono quedaban dos tercios vacíos.
    private func altoDeTarjeta(_ t: CGSize, columnas: Int) -> CGFloat {
        guard t.width >= 600, t.height >= 600 else { return 148 }
        if columnas == 5 { return 340 }
        return esTabletaAcostada(t) ? 220 : 260
    }

    private func numeroDeColumnas(_ t: CGSize) -> Int {
        if Adaptable.escalaDeLetra(tamano) >= 1.5 { return 2 }
        if esTabletaAcostada(t) { return gustos.count == 5 ? 5 : 4 }
        if t.width >= 600 && t.height >= 600 { return gustos.count <= 6 ? 2 : 3 }
        if t.width >= 600 { return 4 }
        // Pocos gustos en el teléfono: dos columnas con foto grande.
        return gustos.count <= 6 ? 2 : 3
    }

    private func alternar(_ nombre: String) {
        Haptica.toque(.light)
        let nuevos: Set<String> = elegidos.symmetricDifference([nombre])
        withAnimation(V4Mov.suave) { elegidos = nuevos }
    }

    private var pie: some View {
        let c: V4Colores = piel.v4
        let grande: Bool = Adaptable.esLetraGrande(tamano)
        return V4FilaAdaptable {
            V4Boton(titulo: "Ahora no", estilo: .tonal, ancho: grande) {
                GustosModelo.compartido.cambiar { (g: V4Gustos) -> V4Gustos in
                    var r: V4Gustos = g
                    r.preguntado = true
                    return r
                }
                cerrar()
            }
            .fixedSize(horizontal: !grande, vertical: false)
            .accessibilityIdentifier("gustos.ahora-no")
            V4Boton(titulo: elegidos.isEmpty ? "Ver eventos" : "Ver mis eventos · \(elegidos.count)") {
                let ofrecidos: [String] = gustos.map { (g: V4GustoConFoto) -> String in g.nombre }
                GustosModelo.compartido.cambiar { (g: V4Gustos) -> V4Gustos in
                    V4GustosLogica.conElegidos(g, ofrecidos: ofrecidos, elegidos: elegidos)
                }
                cerrar()
            }
            .accessibilityIdentifier("gustos.listo")
        }
        .padding(.horizontal, V4Espacio.s4)
        .padding(.vertical, V4Espacio.s3)
        .frame(maxWidth: 760)
        .frame(maxWidth: .infinity)
        .background(c.card.ignoresSafeArea(edges: .bottom))
        .overlay(alignment: .top) { Rectangle().fill(c.line).frame(height: 1) }
    }
}

private struct V4TarjetaDeGusto: View {
    @Environment(\.displayScale) private var escala
    let gusto: V4GustoConFoto
    let elegido: Bool
    /// Ancho de la foto que se pide (la tarjeta de todo el ancho necesita una más grande para no verse borrosa).
    let ancho: CGFloat
    var alto: CGFloat = 148
    let alTocar: () -> Void

    var body: some View {
        let forma: RoundedRectangle = RoundedRectangle(cornerRadius: elegido ? 20 : 24, style: .continuous)
        Button(action: alTocar) {
            V4Arte(V4Imagen.fuente(gusto.evento, variante: "card", ancho: ancho, escala: escala), glifo: V4Imagen.glifo(gusto.evento))
                .frame(maxWidth: .infinity)
                .frame(height: elegido ? alto - 12 : alto)
                .overlay(alignment: .bottom) {
                    LinearGradient(colors: [Color.black.opacity(0), Color.black.opacity(0.85)], startPoint: .top, endPoint: .bottom)
                        .frame(height: 82)
                }
                .overlay(alignment: .bottomLeading) {
                    Text(gusto.nombre)
                        .font(Font.custom(V4Fuente.anchoSemibold, size: 16, relativeTo: .headline))
                        .foregroundStyle(Color.white)
                        .lineLimit(2)
                        .minimumScaleFactor(0.8)
                        .multilineTextAlignment(.leading)
                        .padding(.leading, V4Espacio.s3)
                        .padding(.trailing, V4Espacio.s2)
                        .padding(.bottom, 11)
                }
                .clipShape(forma)
                .overlay(alignment: .topTrailing) {
                    if elegido {
                        V4Glifo("check", .negrita, tam: 17)
                            .foregroundStyle(V4Negro.marca)
                            .frame(width: 30, height: 30)
                            .background(Circle().fill(V4Oro.c200))
                            .padding(V4Espacio.s2)
                            .transition(.scale.combined(with: .opacity))
                    }
                }
                .padding(elegido ? 6 : 0)
                .overlay {
                    if elegido { RoundedRectangle(cornerRadius: 26, style: .continuous).strokeBorder(V4Oro.c500, lineWidth: 3) }
                }
                .contentShape(Rectangle())
        }
        .buttonStyle(V4EstiloPulsado(hundimiento: 0.96))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(gusto.nombre)
        .accessibilityAddTraits(elegido ? AccessibilityTraits([.isButton, .isSelected]) : AccessibilityTraits.isButton)
        .accessibilityIdentifier("gustos.opcion")
    }
}

// MARK: Mis gustos

/// Una fila de «Se basan en».
private struct V4FilaDeFuente: Identifiable {
    let id: V4FuenteDeGusto
    let modulo: String
    let nombre: String
    let detalle: String
}

@MainActor
struct V4MisGustosView: View {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    @Environment(SessionStore.self) private var sesion
    @Environment(CompradorNavegacion.self) private var nav
    @State private var agregando = false
    @State private var preguntaBorrar = false

    private var modelo: GustosModelo { GustosModelo.compartido }

    var body: some View {
        let g: V4Gustos = modelo.gustos ?? V4Gustos()
        ScrollView {
            VStack(alignment: .leading, spacing: V4Espacio.seccion) {
                V4CuentaEncabezado(titulo: "Mis gustos") { cerrar() }
                V4Tarjeta(relleno: 0) {
                    fila("guardados", "Sugerencias para mí", nil, encendido: g.encendidas) { (si: Bool) in
                        modelo.cambiar { (x: V4Gustos) -> V4Gustos in var r = x; r.encendidas = si; return r }
                    }
                }
                if g.encendidas {
                    fuentes(g)
                    masDeEsto(g)
                    if !g.menos.isEmpty {
                        VStack(alignment: .leading, spacing: V4Espacio.tituloContenido) {
                            V4TituloSeccion(titulo: "Menos de esto")
                            etiquetas(g.menos)
                        }
                    }
                }
                if !g.mas.isEmpty || !g.menos.isEmpty || !g.vistos.isEmpty {
                    V4Boton(titulo: "Borrar lo que sabe de mí", estilo: .peligro) { preguntaBorrar = true }
                }
            }
            .padding(.horizontal, V4Espacio.margen)
            .padding(.top, V4Espacio.s2)
            .padding(.bottom, V4Espacio.s8)
            .compradorAnchoLegible(Adaptable.anchoForma)
        }
        .paginaDeCuentaV4("musica")
        .task { await modelo.cargarSeguidos(api: sesion.comprador) }
        .fullScreenCover(isPresented: $agregando) {
            V4PrimeraVezView(gustos: modelo.ofrecidos, yaElegidos: modelo.gustos?.mas ?? [])
        }
        .confirmationDialog("¿Borrar tus gustos?", isPresented: $preguntaBorrar, titleVisibility: .visible) {
            Button("Borrar", role: .destructive) {
                modelo.borrar()
                Haptica.exito()
            }
            Button("Cancelar", role: .cancel) {}
        } message: {
            Text("Tus boletos, guardados y a quién sigues se quedan.")
        }
    }

    private func fuentes(_ g: V4Gustos) -> some View {
        let compras: Int = Set(nav.carteras.map { (w: Wallet) -> String in w.event.id }).count
        let guardados: Int = GuardadosModelo.compartido.ids.count
        let filas: [V4FilaDeFuente] = [
            V4FilaDeFuente(id: .compras, modulo: "compras", nombre: "Mis compras", detalle: contados(compras, "evento", "eventos")),
            V4FilaDeFuente(id: .guardados, modulo: "guardados", nombre: "Mis guardados", detalle: contados(guardados, "evento", "eventos")),
            V4FilaDeFuente(
                id: .siguiendo, modulo: "siguiendo", nombre: "A quién sigo",
                detalle: contados(modelo.deSeguidos.count, "fecha próxima", "fechas próximas")),
            V4FilaDeFuente(id: .vistos, modulo: "buscar", nombre: "Lo que veo", detalle: "Últimos 90 días"),
        ]
        let c: V4Colores = piel.v4
        return VStack(alignment: .leading, spacing: V4Espacio.tituloContenido) {
            V4TituloSeccion(titulo: "Se basan en")
            V4Tarjeta(relleno: 0) {
                VStack(spacing: 0) {
                    ForEach(filas) { (f: V4FilaDeFuente) in
                        if f.id != .compras { Rectangle().fill(c.line).frame(height: 1).padding(.leading, 80) }
                        fila(f.modulo, f.nombre, f.detalle, encendido: !g.apagadas.contains(f.id)) { (si: Bool) in
                            modelo.cambiar { (x: V4Gustos) -> V4Gustos in
                                var r: V4Gustos = x
                                if si { r.apagadas.remove(f.id) } else { r.apagadas.insert(f.id) }
                                return r
                            }
                        }
                    }
                }
            }
        }
    }

    private func masDeEsto(_ g: V4Gustos) -> some View {
        let c: V4Colores = piel.v4
        let agregar: (() -> Void)? = modelo.ofrecidos.isEmpty ? nil : { agregando = true }
        return VStack(alignment: .leading, spacing: V4Espacio.tituloContenido) {
            V4TituloSeccion(titulo: "Más de esto", accionTitulo: agregar == nil ? nil : "Agregar", accion: agregar)
            if g.mas.isEmpty {
                Text("Todavía no eliges ninguno.").font(V4Rol.cuerpo.font).foregroundStyle(c.tx2)
            } else {
                etiquetas(g.mas)
            }
        }
    }

    private func etiquetas(_ nombres: [String]) -> some View {
        let c: V4Colores = piel.v4
        return V4FlujoDeEtiquetas(espacio: V4Espacio.s2) {
            ForEach(nombres, id: \.self) { (n: String) in
                Button {
                    Haptica.toque(.light)
                    withAnimation(V4Mov.suave) { modelo.cambiar { (g: V4Gustos) -> V4Gustos in V4GustosLogica.sin(g, n) } }
                } label: {
                    HStack(spacing: V4Espacio.s2) {
                        Text(n).font(V4Rol.fuerte.font).foregroundStyle(c.tx).lineLimit(1)
                        V4Glifo("x", .negrita, tam: 15).foregroundStyle(c.tx3)
                    }
                    .padding(.leading, 18)
                    .padding(.trailing, 14)
                    .frame(minHeight: V4Espacio.toque)
                    .background(Capsule(style: .continuous).fill(c.card))
                    .overlay(Capsule(style: .continuous).strokeBorder(c.line2, lineWidth: 1))
                    .contentShape(Capsule(style: .continuous))
                }
                .buttonStyle(V4EstiloPulsado(hundimiento: 0.96))
                .accessibilityLabel("Quitar \(n)")
            }
        }
    }

    private func contados(_ n: Int, _ uno: String, _ varios: String) -> String { n == 1 ? "1 \(uno)" : "\(n) \(varios)" }

    private func fila(_ modulo: String, _ titulo: String, _ detalle: String?, encendido: Bool, alCambiar: @escaping (Bool) -> Void) -> some View {
        let c: V4Colores = piel.v4
        return Toggle(isOn: Binding(get: { encendido }, set: { (si: Bool) in withAnimation(V4Mov.suave) { alCambiar(si) } })) {
            HStack(spacing: V4Espacio.s4) {
                V4IconoModulo(modulo, lado: 48)
                VStack(alignment: .leading, spacing: 2) {
                    Text(titulo).font(V4Rol.fuerte.font).foregroundStyle(c.tx)
                    if let detalle { Text(detalle).font(V4Rol.meta.font).foregroundStyle(c.tx2) }
                }
                .fixedSize(horizontal: false, vertical: true)
            }
        }
        .tint(c.ok)
        .padding(.horizontal, V4Espacio.s4)
        .padding(.vertical, V4Espacio.s3)
        .frame(minHeight: 72)
    }
}

/// Las etiquetas una tras otra, pasando de renglón cuando ya no caben.
private struct V4FlujoDeEtiquetas: Layout {
    let espacio: CGFloat

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let ancho: CGFloat = proposal.width ?? .infinity
        let r = acomodar(subviews, ancho: ancho)
        return CGSize(width: proposal.width ?? r.ancho, height: r.alto)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        let r = acomodar(subviews, ancho: bounds.width)
        for (i, p) in r.puntos.enumerated() {
            let t: CGSize = subviews[i].sizeThatFits(ProposedViewSize(width: bounds.width, height: nil))
            subviews[i].place(
                at: CGPoint(x: bounds.minX + p.x, y: bounds.minY + p.y), anchor: .topLeading,
                proposal: ProposedViewSize(width: min(t.width, bounds.width), height: t.height))
        }
    }

    private func acomodar(_ subviews: Subviews, ancho: CGFloat) -> (puntos: [CGPoint], ancho: CGFloat, alto: CGFloat) {
        var puntos: [CGPoint] = []
        var x: CGFloat = 0
        var y: CGFloat = 0
        var altoDelRenglon: CGFloat = 0
        var masAncho: CGFloat = 0
        for s in subviews {
            let t: CGSize = s.sizeThatFits(ProposedViewSize(width: ancho.isFinite ? ancho : nil, height: nil))
            if x > 0, x + t.width > ancho {
                x = 0
                y += altoDelRenglon + espacio
                altoDelRenglon = 0
            }
            puntos.append(CGPoint(x: x, y: y))
            x += t.width + espacio
            masAncho = max(masAncho, x - espacio)
            altoDelRenglon = max(altoDelRenglon, t.height)
        }
        return (puntos, masAncho, y + altoDelRenglon)
    }
}

// MARK: «Para ti» en Inicio

@MainActor
struct V4SeccionParaTi: View {
    @Environment(CompradorNavegacion.self) private var nav
    let eventos: [EventoCatalogo]
    let ahora: Date
    @State private var verGustos = false
    @State private var opciones: V4ParaTi?

    var body: some View {
        let lista: [V4ParaTi] = GustosModelo.compartido.paraTi(eventos, carteras: nav.carteras, ahora: ahora)
        // El contenedor se queda aunque la lista se vacíe (con «Menos como este»): la hoja y «Mis gustos» cuelgan de él.
        VStack(alignment: .leading, spacing: V4Espacio.tituloContenido) {
            if !lista.isEmpty {
                V4TituloSeccion(titulo: "Para ti", accionTitulo: "Mis gustos", accion: { verGustos = true })
                    .padding(.horizontal, V4Espacio.margen)
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(alignment: .top, spacing: 14) {
                        ForEach(lista) { (r: V4ParaTi) in
                            V4TarjetaDeCartel(evento: r.evento, ancho: 224, alto: 296, motivo: r.porque, alOpciones: { opciones = r })
                                .frame(width: 224)
                        }
                    }
                    .scrollTargetLayout()
                }
                .contentMargins(.horizontal, V4Espacio.margen, for: .scrollContent)
                .scrollTargetBehavior(.viewAligned)
            }
        }
        // Vacía no deja su hueco entre secciones.
        .padding(.bottom, lista.isEmpty ? -V4Espacio.seccion : 0)
        .navigationDestination(isPresented: $verGustos) { V4MisGustosView() }
        .sheet(item: $opciones) { (r: V4ParaTi) in V4HojaPorQue(item: r) }
    }
}

private struct V4AltoDePorQue: PreferenceKey {
    static let defaultValue: CGFloat = 0
    static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) { value = max(value, nextValue()) }
}

/// «Lo ves porque»: los motivos reales y dos botones, más o menos como este.
@MainActor
struct V4HojaPorQue: View {
    @Environment(\.piel) private var piel
    @Environment(\.displayScale) private var escala
    @Environment(\.dismiss) private var cerrar
    let item: V4ParaTi
    /// Lo que miden los motivos: la hoja mide eso más los dos botones. En el iPad la media altura cortaba el segundo motivo.
    @State private var altoMedido: CGFloat = 220
    private static let altoDeLosBotones: CGFloat = 170

    var body: some View {
        let c: V4Colores = piel.v4
        ScrollView {
            VStack(alignment: .leading, spacing: V4Espacio.s2) {
                HStack(spacing: V4Espacio.s4) {
                    V4Arte(V4Imagen.fuente(item.evento, variante: "card", ancho: 72, escala: escala), glifo: V4Imagen.glifo(item.evento))
                        .frame(width: 72, height: 90)
                        .clipShape(RoundedRectangle(cornerRadius: 18, style: .continuous))
                        .accessibilityHidden(true)
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Lo ves porque").font(V4Rol.meta.font).foregroundStyle(c.tx2)
                        Text(item.evento.title).v4(.seccion).foregroundStyle(c.tx).lineLimit(3).accessibilityAddTraits(.isHeader)
                    }
                }
                ForEach(item.razones) { (r: V4Razon) in
                    if r != item.razones.first { Rectangle().fill(c.line).frame(height: 1).padding(.leading, 60) }
                    HStack(spacing: V4Espacio.s4) {
                        V4IconoModulo(r.modulo, lado: 44)
                        Text(r.texto).font(V4Rol.fuerte.font).foregroundStyle(c.tx).fixedSize(horizontal: false, vertical: true)
                    }
                    .frame(minHeight: 60)
                }
            }
            .padding(.horizontal, V4Espacio.margen)
            .padding(.top, V4Espacio.s8)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(
                GeometryReader { (g: GeometryProxy) in
                    Color.clear.preference(key: V4AltoDePorQue.self, value: g.size.height)
                }
            )
        }
        .onPreferenceChange(V4AltoDePorQue.self) { (alto: CGFloat) in
            if alto > 0 { altoMedido = alto }
        }
        .scrollBounceBehavior(.basedOnSize)
        .safeAreaInset(edge: .bottom, spacing: 0) {
            VStack(spacing: 10) {
                V4Boton(titulo: "Más como este") { elegir { (g: V4Gustos) -> V4Gustos in V4GustosLogica.conMas(g, item.gusto) } }
                V4Boton(titulo: "Menos como este", estilo: .tonal) { elegir { (g: V4Gustos) -> V4Gustos in V4GustosLogica.conMenos(g, item.gusto) } }
            }
            .padding(.horizontal, V4Espacio.margen)
            .padding(.vertical, V4Espacio.s3)
            .background(c.card)
        }
        .background(c.card.ignoresSafeArea())
        .presentationDetents([.height(altoMedido + Self.altoDeLosBotones), .large])
        .presentationDragIndicator(.visible)
    }

    private func elegir(_ cambio: @escaping (V4Gustos) -> V4Gustos) {
        Haptica.exito()
        cerrar()
        withAnimation(V4Mov.suave) { GustosModelo.compartido.cambiar(cambio) }
    }
}
