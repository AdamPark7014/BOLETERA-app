import SwiftUI

/// Una tarjeta de «Más»: su ícono 3D (`V4IconoModulo`), su nombre y, si lo hay, un dato real.
struct ModuloDeMas: Identifiable {
    let icono: String
    let nombre: String
    var dato: String? = nil
    let abrir: () -> Void

    var id: String { nombre }
}

/// «Más»: quién eres, los módulos que no caben en la barra (solo los que tu rol puede abrir) y tu cuenta. Los ajustes, el cambio de
/// modo, lo legal y cerrar sesión están en «Tu cuenta». Gemelo de `V4AdminMas.kt`.
struct V4AdminMasView: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    let nombre: String?
    let correo: String?
    let cargo: String
    let organizacion: String?
    let modulos: [ModuloDeMas]
    var anchoUtil: CGFloat = 0
    let alComprar: () -> Void
    let alAbrirCuenta: () -> Void

    private var columnas: [GridItem] {
        let cuantas: Int = Adaptable.esLetraGrande(tamanoLetra) ? 1 : (anchoUtil >= 600 ? 3 : 2)
        return Array(repeating: GridItem(.flexible(), spacing: V4Espacio.s3, alignment: .top), count: cuantas)
    }

    /// En dos columnas, el último que queda solo ocupa todo el ancho: no deja un hueco a su lado.
    private var ultimoSolo: ModuloDeMas? {
        columnas.count == 2 && modulos.count % 2 == 1 ? modulos.last : nil
    }

    private func limpio(_ texto: String?) -> String? {
        let t: String = (texto ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        return t.isEmpty ? nil : t
    }

    var body: some View {
        V4AdminPagina(espacio: V4Espacio.s4) {
            identidad
            VStack(spacing: V4Espacio.s3) {
                LazyVGrid(columns: columnas, spacing: V4Espacio.s3) {
                    ForEach(ultimoSolo == nil ? modulos : Array(modulos.dropLast())) { (m: ModuloDeMas) in tarjeta(m) }
                }
                if let ultimo = ultimoSolo { tarjeta(ultimo, enFila: true) }
            }
            V4Tarjeta(relleno: 0) {
                VStack(spacing: 0) {
                    fila("Tu cuenta y ajustes", accion: alAbrirCuenta)
                    Rectangle().fill(piel.v4.line).frame(height: 1).padding(.horizontal, V4Espacio.s4)
                    fila("Comprar boletos", accion: alComprar)
                }
            }
        }
    }

    private var identidad: some View {
        let c: V4Colores = piel.v4
        let linea: String = [limpio(cargo), limpio(organizacion)].compactMap { (s: String?) -> String? in s }.joined(separator: " · ")
        return HStack(spacing: 14) {
            Text(inicialesDe(nombre: nombre, correo: correo))
                .font(Font.custom(V4Fuente.anchoBold, size: 21, relativeTo: .title3))
                .foregroundStyle(V4Oro.c300)
                .lineLimit(1)
                .minimumScaleFactor(0.5)
                .dynamicTypeSize(...DynamicTypeSize.large)
                .frame(width: 62, height: 62)
                .background(Circle().fill(V4Negro.marca))
                .overlay(Circle().strokeBorder(V4Oro.c500, lineWidth: 1.5))
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                Text(limpio(nombre) ?? "Tu cuenta")
                    .font(Font.custom(V4Fuente.anchoBold, size: 28, relativeTo: .title))
                    .foregroundStyle(c.tx)
                    .lineLimit(2)
                    .minimumScaleFactor(0.8)
                    .accessibilityAddTraits(.isHeader)
                if !linea.isEmpty {
                    Text(linea).font(V4Rol.etiqueta.font).foregroundStyle(c.tx2).lineLimit(2)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(.bottom, V4Espacio.s1)
    }

    private func tarjeta(_ m: ModuloDeMas, enFila: Bool = false) -> some View {
        let c: V4Colores = piel.v4
        let acomodo: AnyLayout = enFila
            ? AnyLayout(HStackLayout(alignment: .center, spacing: 14))
            : AnyLayout(VStackLayout(alignment: .leading, spacing: V4Espacio.s3))
        return Button {
            Haptica.toque(.light)
            m.abrir()
        } label: {
            V4Tarjeta(relleno: V4Espacio.s4) {
                acomodo {
                    V4IconoModulo(m.icono, lado: 52)
                    VStack(alignment: .leading, spacing: 0) {
                        Text(m.nombre).font(V4Rol.fuerte.font).foregroundStyle(c.tx).lineLimit(2)
                        if let dato = m.dato {
                            Text(dato).font(V4Rol.meta.font).foregroundStyle(c.tx2).lineLimit(2)
                        }
                    }
                }
                .multilineTextAlignment(.leading)
                .frame(maxWidth: .infinity, minHeight: enFila ? 52 : 106, alignment: .leading)
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(V4EstiloPulsado(hundimiento: 0.97))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(m.nombre)
        .accessibilityValue(m.dato ?? "")
        .accessibilityAddTraits(.isButton)
    }

    private func fila(_ titulo: String, accion: @escaping () -> Void) -> some View {
        let c: V4Colores = piel.v4
        return Button {
            Haptica.toque(.light)
            accion()
        } label: {
            HStack(spacing: V4Espacio.s3) {
                Text(titulo)
                    .font(V4Rol.fuerte.font)
                    .foregroundStyle(c.tx)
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

/// «Tu cuenta»: el perfil de siempre (modo, apariencia, legales, cerrar sesión) con su regreso a «Más».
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
        .background(piel.fondo)
        PerfilEquipoView(conTitulo: false, estiloV4: true, encabezado: AnyView(cabecera))
        .background(piel.fondo.ignoresSafeArea())
    }
}
