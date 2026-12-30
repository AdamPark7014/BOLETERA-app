import SwiftUI

// «Necesito un lugar accesible» (paridad con la web 401d84d8): un botón a la vista en el panel de selección, fuera de cualquier menú,
// que abre «Elegir por lista» con el filtro de accesibles puesto y el foco en él. Los lugares accesibles son los que el servidor marca
// `accessible`; la lista solo enseña asientos libres. Todavía no se manda `accessible` al apartado (el apartado de «Mejor lugar» no lo
// acepta): se eligen los asientos y se aparta por su id, igual que desde el plano.

/// El botón. Cada uno lleva su propia hoja: así no chocan dos presentaciones cuando la ficha tiene el mapa a pantalla completa.
@MainActor
struct EventoLugarAccesible: View {
    @Environment(\.piel) private var piel
    let modelo: EventoModelo
    @State private var abierta = false

    var body: some View {
        let c: V4Colores = piel.v4
        Button {
            Haptica.toque(.light)
            abierta = true
        } label: {
            HStack(spacing: V4Espacio.s3) {
                // Silla de ruedas con el trazo del catálogo (dibujo propio, igual que en Android: `V4Gl.Wheelchair`).
                V4Glifo("wheelchair", .negrita, tam: 24)
                    .foregroundStyle(c.goldText)
                    .frame(width: 28)
                Text("Necesito un lugar accesible")
                    .font(V4Rol.fuerte.font)
                    .foregroundStyle(c.tx)
                    .multilineTextAlignment(.leading)
                    .fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: .infinity, alignment: .leading)
                V4Glifo("caret-right", .regular, tam: 16)
                    .foregroundStyle(c.tx3)
            }
            .padding(.horizontal, V4Espacio.s4)
            .padding(.vertical, V4Espacio.s3)
            .frame(minHeight: 56)
            .background(RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous).fill(c.bg2))
            .overlay(RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous).strokeBorder(c.line, lineWidth: 1))
            .contentShape(RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous))
        }
        .buttonStyle(V4EstiloPulsado(hundimiento: 0.98))
        .accessibilityHint("Abre la lista de asientos con el filtro de lugares accesibles")
        .accessibilityIdentifier("ficha.lugar-accesible")
        .sheet(isPresented: $abierta) {
            V4ListaDeLugaresHoja(modelo: modelo, soloAccesiblesAlAbrir: true)
        }
    }
}

/// «Elegir por lista»: los asientos libres, por zona, con el filtro «Solo accesibles». Tocar un asiento lo elige (el mismo `AsientoElegido`
/// que el plano) y la barra de compra lo cuenta.
@MainActor
struct V4ListaDeLugaresHoja: View {
    @Environment(SessionStore.self) private var sesion
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    let modelo: EventoModelo
    let soloAccesiblesAlAbrir: Bool
    @State private var soloAccesibles = true
    @State private var todasLasZonas = false
    @State private var aviso: String?
    @AccessibilityFocusState private var focoEnElFiltro: Bool

    var body: some View {
        let c: V4Colores = piel.v4
        VStack(spacing: 0) {
            encabezado(c)
            ScrollView {
                VStack(alignment: .leading, spacing: V4Espacio.s4) {
                    filtros(c)
                    contenido(c)
                }
                .padding(.horizontal, V4Espacio.margen)
                .padding(.top, V4Espacio.s3)
                .padding(.bottom, V4Espacio.s4)
            }
            .scrollIndicators(.hidden)
        }
        .safeAreaInset(edge: .bottom, spacing: 0) { pie(c) }
        .background(c.bg.ignoresSafeArea())
        // En el iPad acostado la mitad de la hoja solo enseñaba un lugar: abre completa.
        .presentationDetents(UIDevice.current.userInterfaceIdiom == .pad ? [.large] : [.medium, .large])
        .presentationDragIndicator(.visible)
        .onAppear {
            soloAccesibles = soloAccesiblesAlAbrir
            modelo.cargarAsientos(api: sesion.comprador)
            // El foco va al filtro: lo primero que se oye con VoiceOver es «Solo accesibles».
            focoEnElFiltro = true
        }
    }

    // MARK: Partes

    private func encabezado(_ c: V4Colores) -> some View {
        HStack(alignment: .center, spacing: V4Espacio.s3) {
            Text("Elegir por lista")
                .v4(.seccion)
                .foregroundStyle(c.tx)
                .accessibilityAddTraits(.isHeader)
            Spacer(minLength: V4Espacio.s2)
            V4BotonRedondo(glifo: "x", etiqueta: "Cerrar", lado: 44) { cerrar() }
        }
        .padding(.horizontal, V4Espacio.margen)
        .padding(.top, V4Espacio.s4)
    }

    private func filtros(_ c: V4Colores) -> some View {
        VStack(alignment: .leading, spacing: V4Espacio.s2) {
            // Los chips no se parten por dentro: si no caben juntos, el segundo baja completo.
            CompradorFlujo {
                chip("Solo accesibles", activo: soloAccesibles, id: "lista-lugares.solo-accesibles") {
                    soloAccesibles.toggle()
                }
                .accessibilityFocused($focoEnElFiltro)
                if modelo.ofertaElegida != nil {
                    chip("Todas las zonas", activo: todasLasZonas, id: "lista-lugares.todas-las-zonas") {
                        todasLasZonas.toggle()
                    }
                }
            }
            if let oferta = modelo.ofertaElegida, !todasLasZonas {
                Text("Zona: " + oferta.name)
                    .font(V4Rol.meta.font)
                    .foregroundStyle(c.tx2)
            }
        }
    }

    private func chip(_ titulo: String, activo: Bool, id: String, accion: @escaping () -> Void) -> some View {
        let c: V4Colores = piel.v4
        return Button(action: accion) {
            HStack(spacing: V4Espacio.s1) {
                if activo { V4Glifo("check", .negrita, tam: 14) }
                Text(titulo).font(V4Rol.etiqueta.font).lineLimit(1)
            }
            .foregroundStyle(activo ? c.onInk : c.tx)
            .padding(.horizontal, V4Espacio.s3)
            .frame(minHeight: 44)
            .background(Capsule(style: .continuous).fill(activo ? c.ink : c.bg2))
            .contentShape(Capsule(style: .continuous))
        }
        .buttonStyle(V4EstiloPulsado(hundimiento: 0.97))
        .accessibilityAddTraits(activo ? .isSelected : [])
        .accessibilityIdentifier(id)
    }

    @ViewBuilder
    private func contenido(_ c: V4Colores) -> some View {
        switch modelo.mapaUi.faseAsientos {
        case .ninguna, .cargando:
            HStack(spacing: V4Espacio.s3) {
                ProgressView()
                Text("Cargando los asientos…")
                    .font(V4Rol.cuerpo.font)
                    .foregroundStyle(c.tx2)
            }
            .padding(.vertical, V4Espacio.s6)
        case .sinSenal:
            VStack(alignment: .leading, spacing: V4Espacio.s3) {
                Text("Sin señal: no pudimos ver qué asientos están libres.")
                    .font(V4Rol.cuerpo.font)
                    .foregroundStyle(c.tx2)
                V4Boton(titulo: "Reintentar", glifo: "arrow-clockwise", estilo: .tonal) {
                    modelo.cargarAsientos(api: sesion.comprador, forzar: true)
                }
            }
        case .lista:
            lista(c)
        }
    }

    @ViewBuilder
    private func lista(_ c: V4Colores) -> some View {
        if let zonas = modelo.zonasMapa, let estados = modelo.mapaUi.estados {
            let grupos: [GrupoDeLista] = ListaDeLugares.grupos(
                zonas: zonas, estados: estados, soloAccesibles: soloAccesibles,
                ofertaId: todasLasZonas ? nil : modelo.ofertaId
            )
            if grupos.isEmpty {
                vacio(estados, c)
            } else {
                VStack(alignment: .leading, spacing: V4Espacio.s5) {
                    ForEach(grupos) { (grupo: GrupoDeLista) in
                        VStack(alignment: .leading, spacing: V4Espacio.s2) {
                            Text(grupo.zona)
                                .font(V4Rol.fuerte.font)
                                .foregroundStyle(c.tx)
                                .accessibilityAddTraits(.isHeader)
                            ForEach(grupo.lugares) { (lugar: LugarDeLista) in
                                fila(lugar, c)
                            }
                            if grupo.sinMostrar > 0 {
                                Text("Y \(grupo.sinMostrar) más. Elige zona y toca el plano para ver el resto.")
                                    .font(V4Rol.meta.font)
                                    .foregroundStyle(c.tx3)
                            }
                        }
                    }
                }
            }
        }
    }

    private func vacio(_ estados: EstadosAsientos, _ c: V4Colores) -> some View {
        VStack(alignment: .leading, spacing: V4Espacio.s3) {
            Text(ListaDeLugares.textoSinLugares(soloAccesibles: soloAccesibles, hayAccesiblesMarcados: !estados.accesibles.isEmpty))
                .font(V4Rol.cuerpo.font)
                .foregroundStyle(c.tx2)
                .fixedSize(horizontal: false, vertical: true)
            if soloAccesibles {
                V4Boton(titulo: "Ver todos los lugares", estilo: .tonal) { soloAccesibles = false }
            }
        }
        .padding(.vertical, V4Espacio.s4)
    }

    private func fila(_ lugar: LugarDeLista, _ c: V4Colores) -> some View {
        let elegido: Bool = modelo.asientosElegidos.contains { (a: AsientoElegido) -> Bool in a.id == lugar.id }
        return Button {
            aviso = modelo.alternarAsientoDeLista(lugar.asiento)
            if aviso != nil { Haptica.aviso() }
        } label: {
            HStack(spacing: V4Espacio.s3) {
                V4Glifo(elegido ? "check-circle" : "armchair", elegido ? .relleno : .regular, tam: 22)
                    .foregroundStyle(elegido ? c.goldText : c.tx2)
                Text(lugar.asiento.descripcion)
                    .font(V4Rol.cuerpo.font)
                    .foregroundStyle(c.tx)
                    .frame(maxWidth: .infinity, alignment: .leading)
                if lugar.accesible {
                    V4Glifo("wheelchair", .negrita, tam: 18)
                        .foregroundStyle(c.goldText)
                }
            }
            .padding(.horizontal, V4Espacio.s4)
            .frame(minHeight: 52)
            .background(RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous).fill(elegido ? c.bg2 : c.card))
            .overlay(
                RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous)
                    .strokeBorder(elegido ? c.goldText : c.line, lineWidth: elegido ? 1.5 : 1)
            )
            .contentShape(RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous))
        }
        .buttonStyle(V4EstiloPulsado(hundimiento: 0.98))
        .accessibilityLabel(lugar.asiento.descripcion + (lugar.accesible ? ", accesible" : ""))
        .accessibilityAddTraits(elegido ? .isSelected : [])
    }

    private func pie(_ c: V4Colores) -> some View {
        VStack(spacing: V4Espacio.s2) {
            if let aviso {
                Text(aviso)
                    .font(V4Rol.meta.font)
                    .foregroundStyle(c.bad)
                    .multilineTextAlignment(.center)
            }
            Text(ListaDeLugares.resumenDeSeleccion(elegidos: modelo.asientosElegidos.count, maximo: modelo.maximoAsientos))
                .font(V4Rol.meta.font)
                .foregroundStyle(c.tx2)
            V4Boton(titulo: "Listo", glifo: "check-circle", estilo: .principal) { cerrar() }
                .accessibilityIdentifier("lista-lugares.listo")
        }
        .padding(.horizontal, V4Espacio.margen)
        .padding(.top, V4Espacio.s3)
        .padding(.bottom, V4Espacio.s3)
        .background(c.bg)
    }
}
