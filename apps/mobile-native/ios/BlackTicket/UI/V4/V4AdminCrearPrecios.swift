import SwiftUI

// «Zonas y precios» de un recinto con plano: cada zona ya trae su nombre y sus lugares y solo se escribe su precio, como en el panel
// web. Las secciones de una misma gradería van en un solo campo hasta que se pidan por separado.

@MainActor
struct V4AdminPreciosDelPlano: View {
    @Environment(\.piel) private var piel
    @Environment(\.api) private var api
    let modelo: AdminEvCrearModelo
    @State private var separadas = false

    var body: some View {
        let c: V4Colores = piel.v4
        V4AdminCrearTarjeta(titulo: "Zonas y precios", subtitulo: "Precio por boleto, sin cargo por servicio ni IVA.") {
            switch modelo.lecturaDelPlano {
            case .leyendo:
                ForEach(0..<3, id: \.self) { (_: Int) in
                    RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous).fill(c.bg2).frame(height: 56)
                }
                .accessibilityHidden(true)
                Text("Leyendo el plano del recinto…")
                    .font(V4Rol.cuerpo.font)
                    .foregroundStyle(c.tx2)
            case .fallo(let mensaje):
                V4AdminAvisoCaja(lineas: [mensaje], tono: .malo, titulo: "No se pudo leer el plano del recinto")
                V4AdminBotonConGlifo(titulo: "Reintentar", glifo: "arrow-clockwise", estilo: .tonal) {
                    Task { await modelo.prepararZonas(api: api, otraVez: true) }
                }
            default:
                campos(c)
            }
            if !modelo.borrador.notaDePrecios.isEmpty {
                V4AdminAvisoCaja(lineas: [modelo.borrador.notaDePrecios], tono: .info)
            }
        }
    }

    @ViewBuilder private func campos(_ c: V4Colores) -> some View {
        let b: AdminEvBorrador = modelo.borrador
        let faltas: [AdminEvFalta] = modelo.faltas
        let grupos: [AdminEvGrupoDePrecio] = AdminEvPreciosPorZona.grupos(b.zonas, separadas: separadas)
        ForEach(grupos) { (g: AdminEvGrupoDePrecio) in
            if g.id != grupos.first?.id { Rectangle().fill(c.line).frame(height: 1) }
            V4AdminFilaDePrecio(
                modelo: modelo, grupo: g,
                conError: AdminEvCrearReglas.mensajeDe(
                    faltas, campo: .zonas, indice: g.indices.first, mostrar: modelo.mostrarFaltas) != nil)
        }
        if let precio = AdminEvPreciosPorZona.precioParaLasDemas(grupos) {
            V4AdminBotonConGlifo(titulo: "Poner \(Formato.pesos(precio)) a las demás", estilo: .tonal) {
                modelo.borrador = AdminEvPreciosPorZona.ponerEnLasQueFaltan(precio, de: modelo.borrador)
            }
            .accessibilityIdentifier("admin-crear-precio-demas")
        }
        if AdminEvPreciosPorZona.sePuedenSeparar(b.zonas, separadas: separadas) {
            V4AdminBotonTexto(titulo: "Poner precio por sección") { separadas = true }
        }
        Text("\(Formato.entero(b.cupoTotal)) lugares en el plano")
            .font(V4Rol.cuerpo.font)
            .foregroundStyle(c.tx2)
    }
}

/// Una zona del plano: nombre y lugares a la izquierda, su precio a la derecha (abajo con letra grande).
@MainActor
private struct V4AdminFilaDePrecio: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    let modelo: AdminEvCrearModelo
    let grupo: AdminEvGrupoDePrecio
    let conError: Bool
    @State private var escrito: String = ""
    @FocusState private var enfocado: Bool

    /// Lo que se teclea manda mientras diga lo mismo que el borrador; si el precio cambió por otro lado, se escribe el nuevo.
    private var enlace: Binding<String> {
        Binding<String>(
            get: {
                if (AdminEvNumero.leer(escrito) ?? 0) == grupo.precio { return escrito }
                return grupo.precio > 0 ? AdminEvNumero.sinCerosDeMas(grupo.precio) : ""
            },
            set: { (nuevo: String) in
                let limpio: String = AdminEvCrearReglas.limpiarPrecio(nuevo)
                escrito = limpio
                modelo.borrador = AdminEvPreciosPorZona.poner(
                    AdminEvNumero.leer(limpio) ?? 0, en: grupo.indices, de: modelo.borrador)
            })
    }

    var body: some View {
        let c: V4Colores = piel.v4
        let grande: Bool = Adaptable.esLetraGrande(tamanoLetra)
        let acomodo: AnyLayout = grande
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: V4Espacio.s2))
            : AnyLayout(HStackLayout(alignment: .center, spacing: V4Espacio.s3))
        acomodo {
            VStack(alignment: .leading, spacing: 2) {
                Text(grupo.etiqueta)
                    .font(V4Rol.fuerte.font)
                    .foregroundStyle(c.tx)
                    .fixedSize(horizontal: false, vertical: true)
                Text(V4AdminCrearLogica.textoDeLugares(grupo.lugares))
                    .font(V4Rol.meta.font)
                    .foregroundStyle(c.tx2)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            VStack(alignment: .leading, spacing: V4Espacio.s1) {
                HStack(spacing: V4Espacio.s1) {
                    Text("$").foregroundStyle(c.tx2).accessibilityHidden(true)
                    TextField("", text: enlace)
                        .foregroundStyle(c.tx)
                        .tint(V4Oro.c600)
                        .keyboardType(.decimalPad)
                        .focused($enfocado)
                        .accessibilityLabel("Precio de \(grupo.etiqueta)")
                }
                .font(V4Rol.cuerpo.font)
                .modifier(V4AdminMarcoDeCampo(enfocado: enfocado, conError: conError))
                .contentShape(Rectangle())
                .onTapGesture { enfocado = true }
                V4AdminPieDeCampo(error: conError ? "Escribe el precio." : nil)
            }
            .frame(width: grande ? nil : 140)
        }
    }
}
