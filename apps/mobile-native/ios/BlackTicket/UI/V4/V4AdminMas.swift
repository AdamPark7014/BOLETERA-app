import SwiftUI

/// Un módulo de «Módulos»: su ícono 3D (`V4IconoModulo`), su nombre y, si lo hay, un dato real.
struct ModuloDeMas: Identifiable {
    /// El de la tabla única de módulos sin el modo («recintos»): con él se guardan los favoritos.
    let id: String
    let icono: String
    let nombre: String
    var dato: String? = nil
    let abrir: () -> Void
}

/// «Módulos»: buscador, los favoritos que cada quien elige en tarjetas de su color, todos los que su rol puede abrir en cuadrícula y la
/// cuenta. Los ajustes, lo legal y cerrar sesión están en «Tu cuenta»; pasar a otro perfil abre «Elige tu perfil», fuera del admin.
/// Gemelo de `V4AdminMas.kt`.
struct V4AdminMasView: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    let cuenta: String
    let nombre: String?
    let correo: String?
    let cargo: String
    let organizacion: String?
    let modulos: [ModuloDeMas]
    var anchoUtil: CGFloat = 0
    var puedeCambiarDePerfil = false
    /// Folio, nombre o correo directo a la lista de Ventas; `nil` si el rol no la ve.
    var alBuscarEnVentas: ((String) -> Void)? = nil
    let alAbrirCuenta: () -> Void

    @State private var eligiendoPerfil = false
    @State private var editando = false
    @State private var texto = ""
    @State private var guardados: [String]? = nil

    private var letraGrande: Bool { Adaptable.esLetraGrande(tamanoLetra) }
    private var ancha: Bool { anchoUtil >= 600 }
    private var pocos: Bool { FavoritosDeModulos.sonPocos(modulos.count) }
    private var buscado: String { texto.trimmingCharacters(in: .whitespacesAndNewlines) }

    private var idsFavoritos: [String] {
        FavoritosDeModulos.elegidos(guardados: guardados, disponibles: modulos.map { (m: ModuloDeMas) -> String in m.id })
    }

    /// En el orden en que se eligieron.
    private var favoritos: [ModuloDeMas] {
        pocos ? modulos : idsFavoritos.compactMap { (id: String) -> ModuloDeMas? in modulos.first { (m: ModuloDeMas) -> Bool in m.id == id } }
    }

    private func rejilla(_ cuantas: Int, _ aire: CGFloat) -> [GridItem] {
        Array(repeating: GridItem(.flexible(), spacing: aire, alignment: .top), count: cuantas)
    }

    private func limpio(_ texto: String?) -> String? {
        let t: String = (texto ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        return t.isEmpty ? nil : t
    }

    var body: some View {
        V4AdminPagina(espacio: V4Espacio.s5) {
            identidad
            if !pocos {
                V4AdminBusqueda(
                    placeholder: alBuscarEnVentas == nil ? "Buscar un módulo" : "Módulo, folio o cliente", texto: $texto,
                    identificador: "admin-modulos-busqueda", identificadorBorrar: "admin-modulos-busqueda-borrar",
                    alEnviar: abrirElPrimero)
            }
            if buscado.isEmpty || pocos {
                enGrande
                if !pocos { todos }
                ajustes
            } else {
                resultados
            }
        }
        .elegirPerfil($eligiendoPerfil)
        .onAppear { guardados = FavoritosDeModulos.leer(cuenta: cuenta) }
    }

    // MARK: Quién eres

    private var identidad: some View {
        let c: V4Colores = piel.v4
        let linea: String = [limpio(cargo), limpio(organizacion)].compactMap { (s: String?) -> String? in s }.joined(separator: " · ")
        return HStack(spacing: V4Espacio.s3) {
            VStack(alignment: .leading, spacing: 2) {
                Text("Módulos")
                    .v4(.titulo)
                    .foregroundStyle(c.tx)
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
                    .accessibilityAddTraits(.isHeader)
                if !linea.isEmpty {
                    V4Renglones(linea: linea).font(V4Rol.etiqueta.font).foregroundStyle(c.tx2).lineLimit(2)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            Button {
                Haptica.toque(.light)
                alAbrirCuenta()
            } label: {
                Text(inicialesDe(nombre: nombre, correo: correo))
                    .font(Font.custom(V4Fuente.anchoBold, size: 18, relativeTo: .title3))
                    .foregroundStyle(V4Oro.c300)
                    .lineLimit(1)
                    .minimumScaleFactor(0.5)
                    .dynamicTypeSize(...DynamicTypeSize.large)
                    .frame(width: 52, height: 52)
                    .background(Circle().fill(V4Negro.marca))
                    .overlay(Circle().strokeBorder(V4Oro.c500, lineWidth: 1.5))
                    .contentShape(Circle())
            }
            .buttonStyle(V4EstiloPulsado(hundimiento: 0.95))
            .accessibilityLabel("Tu cuenta: \(limpio(nombre) ?? limpio(correo) ?? "")")
        }
    }

    // MARK: Favoritos

    private var enGrande: some View {
        VStack(alignment: .leading, spacing: V4Espacio.s3) {
            if !pocos {
                encabezado("Favoritos") {
                    Button {
                        Haptica.toque(.light)
                        withAnimation(V4Mov.suave) { editando.toggle() }
                    } label: {
                        Text(editando ? "Listo" : "Editar")
                            .font(V4Rol.fuerte.font)
                            .foregroundStyle(piel.v4.goldText)
                            .frame(minWidth: V4Espacio.toqueMinimo, minHeight: V4Espacio.toqueMinimo, alignment: .trailing)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(editando ? "Terminar de elegir favoritos" : "Elegir favoritos")
                }
            }
            if favoritos.isEmpty {
                Text("Toca «Editar» y elige hasta \(FavoritosDeModulos.maximo).")
                    .font(V4Rol.cuerpo.font)
                    .foregroundStyle(piel.v4.tx2)
                    .frame(maxWidth: .infinity, alignment: .leading)
            } else {
                LazyVGrid(columns: rejilla(letraGrande ? 1 : (ancha ? 4 : 2), V4Espacio.s3), spacing: V4Espacio.s3) {
                    ForEach(favoritos) { (m: ModuloDeMas) in tarjeta(m) }
                }
            }
        }
    }

    private func encabezado<Accion: View>(_ titulo: String, @ViewBuilder accion: () -> Accion) -> some View {
        HStack(alignment: .center, spacing: V4Espacio.s3) {
            Text(titulo)
                .v4(.seccion)
                .foregroundStyle(piel.v4.tx)
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityAddTraits(.isHeader)
            accion()
        }
        .frame(minHeight: V4Espacio.toqueMinimo)
    }

    /// Un favorito en su color, con el ícono grande y el texto en blanco.
    private func tarjeta(_ m: ModuloDeMas) -> some View {
        boton(m) {
            V4Tarjeta(relleno: V4Espacio.s4) {
                VStack(alignment: .leading, spacing: V4Espacio.s3) {
                    V4IconoModulo(m.icono, lado: 56)
                    VStack(alignment: .leading, spacing: 0) {
                        Text(m.nombre)
                            .font(Font.custom(V4Fuente.anchoSemibold, size: 18, relativeTo: .headline))
                            .foregroundStyle(Color.white)
                            .lineLimit(2)
                        if let dato = m.dato {
                            Text(dato).font(V4Rol.meta.font).foregroundStyle(V4Paleta.sobreColor.tx2).lineLimit(2)
                        }
                    }
                }
                .multilineTextAlignment(.leading)
                .frame(maxWidth: .infinity, minHeight: 104, alignment: .topLeading)
            }
            .v4SobreColor(m.icono)
            .overlay(alignment: .topTrailing) { if editando && !pocos { marca(true).padding(V4Espacio.s3) } }
        }
    }

    // MARK: Todos

    private var todos: some View {
        VStack(alignment: .leading, spacing: V4Espacio.s3) {
            encabezado("Todos") { EmptyView() }
            V4Tarjeta(relleno: V4Espacio.s4) {
                LazyVGrid(columns: rejilla(letraGrande ? 2 : (ancha ? 7 : 4), V4Espacio.s2), spacing: V4Espacio.s5) {
                    ForEach(modulos) { (m: ModuloDeMas) in casilla(m) }
                }
                .padding(.vertical, V4Espacio.s1)
            }
        }
    }

    private func casilla(_ m: ModuloDeMas) -> some View {
        boton(m) {
            VStack(spacing: V4Espacio.s2) {
                V4IconoModulo(m.icono, lado: 58)
                    .overlay(alignment: .topTrailing) {
                        if editando { marca(idsFavoritos.contains(m.id)).offset(x: 8, y: -8) }
                    }
                Text(m.nombre)
                    .font(V4Rol.meta.font)
                    .foregroundStyle(piel.v4.tx)
                    .multilineTextAlignment(.center)
                    .lineLimit(2)
                    .minimumScaleFactor(0.85)
            }
            .frame(maxWidth: .infinity, alignment: .top)
        }
    }

    /// Al editar: palomita dorada en los elegidos, círculo vacío en los demás.
    private func marca(_ elegido: Bool) -> some View {
        let c: V4Colores = piel.v4
        return ZStack {
            Circle().fill(elegido ? V4Oro.c300 : c.card)
            Circle().strokeBorder(elegido ? V4Negro.marca : c.line2, lineWidth: 1.5)
            if elegido { V4Glifo("check", .negrita, tam: 13).foregroundStyle(V4Negro.marca) }
        }
        .frame(width: 26, height: 26)
        .accessibilityHidden(true)
    }

    /// Un toque abre el módulo; al editar, lo pone o lo quita de favoritos.
    private func boton<Etiqueta: View>(_ m: ModuloDeMas, @ViewBuilder etiqueta: () -> Etiqueta) -> some View {
        let elegido: Bool = editando && idsFavoritos.contains(m.id)
        return Button {
            Haptica.toque(.light)
            if editando && !pocos {
                let nuevos: [String] = FavoritosDeModulos.alternar(m.id, en: idsFavoritos)
                withAnimation(V4Mov.suave) { guardados = nuevos }
                FavoritosDeModulos.guardar(nuevos, cuenta: cuenta)
            } else {
                m.abrir()
            }
        } label: {
            etiqueta().contentShape(Rectangle())
        }
        .buttonStyle(V4EstiloPulsado(hundimiento: 0.96))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(m.nombre)
        .accessibilityValue(m.dato ?? "")
        .accessibilityAddTraits(elegido ? AccessibilityTraits([.isButton, .isSelected]) : AccessibilityTraits.isButton)
    }

    // MARK: Buscador

    private var encontrados: [ModuloDeMas] {
        modulos.filter { (m: ModuloDeMas) -> Bool in FavoritosDeModulos.coincide(m.nombre, con: buscado) }
    }

    private func abrirElPrimero() {
        guard !buscado.isEmpty else { return }
        if let primero = encontrados.first { primero.abrir() } else { alBuscarEnVentas?(buscado) }
    }

    @ViewBuilder private var resultados: some View {
        let hay: [ModuloDeMas] = encontrados
        if hay.isEmpty && alBuscarEnVentas == nil {
            V4AdminMensaje(glifo: "magnifying-glass", titulo: "Ningún módulo se llama así", detalle: "Prueba con otra palabra.")
        } else {
            V4Tarjeta(relleno: 0) {
                VStack(spacing: 0) {
                    ForEach(hay) { (m: ModuloDeMas) in
                        fila(m.nombre, icono: m.icono, detalle: m.dato, accion: m.abrir)
                        if m.id != hay.last?.id || alBuscarEnVentas != nil { raya }
                    }
                    if let alBuscarEnVentas {
                        fila("Buscar «\(buscado)» en Ventas", icono: "ordenes", detalle: "Folio, nombre o correo") { alBuscarEnVentas(buscado) }
                    }
                }
            }
        }
    }

    // MARK: Tu cuenta

    private var ajustes: some View {
        V4Tarjeta(relleno: 0) {
            VStack(spacing: 0) {
                fila("Tu cuenta y ajustes", accion: alAbrirCuenta)
                if puedeCambiarDePerfil {
                    raya
                    fila("Cambiar de perfil", accion: { eligiendoPerfil = true })
                }
            }
        }
    }

    private var raya: some View {
        Rectangle().fill(piel.v4.line).frame(height: 1).padding(.horizontal, V4Espacio.s4)
    }

    private func fila(_ titulo: String, icono: String? = nil, detalle: String? = nil, accion: @escaping () -> Void) -> some View {
        let c: V4Colores = piel.v4
        return Button {
            Haptica.toque(.light)
            accion()
        } label: {
            HStack(spacing: V4Espacio.s3) {
                if let icono { V4IconoModulo(icono, lado: 40) }
                VStack(alignment: .leading, spacing: 0) {
                    Text(titulo).font(V4Rol.fuerte.font).foregroundStyle(c.tx)
                    if let detalle { Text(detalle).font(V4Rol.meta.font).foregroundStyle(c.tx2) }
                }
                .multilineTextAlignment(.leading)
                .frame(maxWidth: .infinity, alignment: .leading)
                V4Glifo("caret-right", .regular, tam: 16).foregroundStyle(c.tx3)
            }
            .padding(.horizontal, V4Espacio.s4)
            .padding(.vertical, V4Espacio.s3)
            .frame(minHeight: 56)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .combine)
    }
}

/// «Tu cuenta»: el perfil de siempre (modo, apariencia, legales, cerrar sesión) con su regreso a «Módulos».
struct V4AdminCuentaView: View {
    @Environment(\.piel) private var piel
    let alAtras: () -> Void

    var body: some View {
        let cabecera = HStack(spacing: V4Espacio.s3) {
            V4BotonRedondo(glifo: "caret-left", etiqueta: "Atrás", accion: alAtras)
            Text("Tu cuenta")
                .v4(.seccion)
                .foregroundStyle(piel.v4.tx)
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityAddTraits(.isHeader)
        }
        .padding(.horizontal, V4Espacio.margen)
        .padding(.vertical, V4Espacio.s2)
        // Llega hasta el reloj: sin esto el nombre se veía detrás de la hora al bajar.
        .background { V4FondoLavado().ignoresSafeArea(edges: .top) }
        .v4CabeceraFundida()
        PerfilEquipoView(conTitulo: false, estiloV4: true, encabezado: AnyView(cabecera))
        .background(piel.fondo.ignoresSafeArea())
    }
}
