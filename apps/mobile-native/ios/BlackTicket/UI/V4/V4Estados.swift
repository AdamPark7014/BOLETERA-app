import SwiftUI

// Estados del sistema v4 (maquetas 40 a 46): vacío = el tile del módulo de 88 pt, una frase y una sola acción; cargando = esqueleto del
// mismo tamaño que el contenido real; sin señal = una línea ámbar bajo el título con lo que se está viendo y el contenido guardado;
// error genérico = «Sin señal» o «No se pudo cargar» con «Reintentar». Las piezas no traen textos propios: los pone quien las usa.

// MARK: Lógica

enum V4EstadosLogica {

    /// El título del error: sin señal o un fallo cualquiera (los mismos textos de siempre).
    static func tituloDeError(sinSenal: Bool) -> String {
        sinSenal ? "Sin señal" : "No se pudo cargar"
    }

    /// El glifo del tile del error.
    static func glifoDeError(sinSenal: Bool) -> String {
        sinSenal ? "wifi-slash" : "warning-octagon"
    }
}

// MARK: Vacío y error de pantalla completa

/// Un estado que ocupa el lugar del contenido: tile de 88 pt, título, frase y una sola acción.
struct V4EstadoPantalla: View {
    @Environment(\.piel) private var piel
    let clave: String
    let glifo: String
    let color: Color
    let titulo: String
    var detalle: String? = nil
    var accionTitulo: String? = nil
    var accionGlifo: String? = nil
    var accion: (() -> Void)? = nil

    var body: some View {
        let c: V4Colores = piel.v4
        VStack(spacing: V4Espacio.s4) {
            V4IconoDeAccion(clave: clave, glifo: glifo, color: color, lado: 88)
                .padding(.bottom, V4Espacio.s2)
            V4TextoEntero(titulo) { (t: Text) in
                t.v4(.titulo)
                    .foregroundStyle(c.tx)
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
                    .minimumScaleFactor(0.8)
                    .accessibilityAddTraits(.isHeader)
            }
            if let detalle, !detalle.isEmpty {
                Text(detalle.sinPalabraSola)
                    .accessibilityLabel(detalle)
                    .font(V4Rol.cuerpo.font)
                    .foregroundStyle(c.tx2)
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if let accionTitulo, let accion {
                V4Boton(titulo: accionTitulo, glifo: accionGlifo, alto: 56, ancho: false, accion: accion)
                    .padding(.top, V4Espacio.s2)
            }
        }
        .padding(.horizontal, V4Espacio.s6)
        .padding(.vertical, V4Espacio.s8)
        .frame(maxWidth: .infinity)
    }
}

/// El error de carga: «Sin señal» o «No se pudo cargar», lo que contó el servidor y «Reintentar».
struct V4EstadoError: View {
    let mensaje: String
    var sinSenal = false
    var reintentar: (() -> Void)? = nil

    var body: some View {
        V4EstadoPantalla(
            clave: "sinsenal",
            glifo: V4EstadosLogica.glifoDeError(sinSenal: sinSenal),
            color: V4Modulos.pizarra,
            titulo: V4EstadosLogica.tituloDeError(sinSenal: sinSenal),
            detalle: mensaje,
            accionTitulo: reintentar == nil ? nil : "Reintentar",
            accionGlifo: "arrow-clockwise",
            accion: reintentar
        )
    }
}

// MARK: Línea de sin señal

/// «Se muestran tus copias guardadas», en ámbar bajo el título, mientras se ve lo último que se guardó.
struct V4LineaSinSenal: View {
    @Environment(\.piel) private var piel
    let texto: String

    var body: some View {
        let c: V4Colores = piel.v4
        HStack(spacing: V4Espacio.s2) {
            V4Glifo("wifi-slash", .relleno, tam: 16).foregroundStyle(c.warn)
            Text(texto)
                .font(V4Rol.etiqueta.font)
                .foregroundStyle(c.warn)
                .fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 0)
        }
        .accessibilityElement(children: .combine)
    }
}

// MARK: Cargando

/// Una tarjeta de esqueleto del alto de la real, con su pulso (quieto con «Reducir movimiento»).
struct V4EsqueletoTarjeta: View {
    @Environment(\.piel) private var piel
    @Environment(\.accessibilityReduceMotion) private var sinMovimiento
    var alto: CGFloat = 120
    @State private var claro = false

    var body: some View {
        let c: V4Colores = piel.v4
        RoundedRectangle(cornerRadius: V4Radio.xl, style: .continuous)
            .fill(c.card)
            .overlay(alignment: .topLeading) {
                VStack(alignment: .leading, spacing: V4Espacio.s3) {
                    HStack(spacing: V4Espacio.s3) {
                        Circle().fill(c.bg2).frame(width: 48, height: 48)
                        VStack(alignment: .leading, spacing: V4Espacio.s2) {
                            Capsule().fill(c.bg2).frame(height: 14)
                            Capsule().fill(c.bg2).frame(width: 140, height: 12)
                        }
                    }
                    Capsule().fill(c.bg2).frame(height: 12)
                }
                .padding(V4Espacio.s4)
            }
            .frame(maxWidth: .infinity)
            .frame(height: alto)
            .opacity(claro ? 0.55 : 1)
            .onAppear {
                guard !sinMovimiento else { return }
                withAnimation(.easeInOut(duration: 0.9).repeatForever(autoreverses: true)) { claro = true }
            }
            .accessibilityHidden(true)
    }
}

/// Varias tarjetas de esqueleto una tras otra.
struct V4EsqueletoLista: View {
    var filas = 3
    var alto: CGFloat = 120

    var body: some View {
        VStack(spacing: V4Espacio.s3) {
            ForEach(0..<filas, id: \.self) { _ in
                V4EsqueletoTarjeta(alto: alto)
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Cargando")
    }
}

/// Un hueco de esqueleto: una forma lisa que late (quieta con «Reducir movimiento»).
struct V4Hueco: View {
    @Environment(\.piel) private var piel
    @Environment(\.accessibilityReduceMotion) private var sinMovimiento
    var ancho: CGFloat? = nil
    var alto: CGFloat
    var radio: CGFloat = V4Radio.sm
    @State private var claro = false

    var body: some View {
        RoundedRectangle(cornerRadius: radio, style: .continuous)
            .fill(piel.v4.bg2)
            .frame(width: ancho, height: alto)
            .frame(maxWidth: ancho == nil ? .infinity : nil, alignment: .leading)
            .opacity(claro ? 0.55 : 1)
            .onAppear {
                guard !sinMovimiento else { return }
                withAnimation(.easeInOut(duration: 0.9).repeatForever(autoreverses: true)) { claro = true }
            }
            .accessibilityHidden(true)
    }
}

/// Inicio mientras llega la cartelera (maqueta 41): la cabecera, el saludo, la tarjeta grande, las categorías y la primera franja, con el
/// tamaño de lo que va a llegar para que nada salte.
struct V4EsqueletoInicio: View {
    var body: some View {
        VStack(alignment: .leading, spacing: V4Espacio.seccion) {
            VStack(alignment: .leading, spacing: V4Espacio.s4) {
                HStack(spacing: V4Espacio.s3) {
                    LogoMarca(lado: 44)
                        .shadow(color: Color.black.opacity(0.18), radius: 6, x: 0, y: 4)
                    V4Hueco(ancho: 132, alto: 44, radio: 22)
                    Spacer(minLength: 0)
                    V4Hueco(ancho: 44, alto: 44, radio: 22)
                }
                V4Hueco(ancho: 190, alto: 40, radio: V4Radio.md)
                V4Hueco(ancho: 130, alto: 22, radio: 11)
            }
            V4Hueco(alto: 396, radio: V4Radio.xxl)
            VStack(alignment: .leading, spacing: V4Espacio.s3) {
                V4Hueco(ancho: 140, alto: 24, radio: 12)
                HStack(spacing: V4Espacio.s3) {
                    ForEach(0..<4, id: \.self) { _ in
                        VStack(spacing: V4Espacio.s2) {
                            V4Hueco(ancho: 56, alto: 56, radio: 56 * V4Radio.tile)
                            V4Hueco(ancho: 48, alto: 12, radio: 6)
                        }
                        .frame(maxWidth: .infinity)
                    }
                }
            }
            VStack(alignment: .leading, spacing: V4Espacio.s3) {
                V4Hueco(ancho: 160, alto: 24, radio: 12)
                HStack(spacing: V4Espacio.s3) {
                    V4Hueco(alto: 250, radio: V4Radio.xl)
                    V4Hueco(alto: 250, radio: V4Radio.xl)
                }
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Cargando la cartelera")
        .accessibilityIdentifier(CargandoRonda8.inicio)
    }
}

/// Boletos mientras llegan (maqueta 44): el título de la sección y tres tarjetas del alto de las reales.
struct V4EsqueletoBoletos: View {
    var body: some View {
        VStack(alignment: .leading, spacing: V4Espacio.s3) {
            V4Hueco(ancho: 150, alto: 28, radio: 14)
            ForEach(0..<3, id: \.self) { _ in
                V4Hueco(alto: 160, radio: V4Radio.xl)
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Cargando tus boletos")
        .accessibilityIdentifier(CargandoRonda8.boletos)
    }
}

// MARK: Confirmación en hoja (maquetas 77 y 78)

private struct V4AltoDeHojaKey: PreferenceKey {
    static var defaultValue: CGFloat = 0
    static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) { value = max(value, nextValue()) }
}

/// «¿Cancelar esta transferencia?», «¿Quitar este anuncio?»: título grande, una frase, el botón rojo ancho y un «No, …» en texto.
/// La hoja mide lo que mide su contenido; con letra de accesibilidad sube a pantalla alta, como la de siempre.
struct V4HojaConfirmacion: View {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    let titulo: String
    let mensaje: String
    let textoAccion: String
    var textoCancelar = "Cancelar"
    var peligro = true
    let alConfirmar: () -> Void
    @State private var alto: CGFloat = 360

    var body: some View {
        let c: V4Colores = piel.v4
        let detentes: Set<PresentationDetent> = tamanoLetra.isAccessibilitySize
            ? [.large]
            : [.height(DetentesHojaR8.altoDeAjuste(contenido: alto)), .large]
        ScrollView {
            VStack(alignment: .leading, spacing: V4Espacio.s4) {
                Text(titulo)
                    .v4(.titulo)
                    .foregroundStyle(c.tx)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityAddTraits(.isHeader)
                Text(mensaje)
                    .font(V4Rol.cuerpo.font)
                    .foregroundStyle(c.tx2)
                    .fixedSize(horizontal: false, vertical: true)
                VStack(spacing: V4Espacio.s2) {
                    V4Boton(
                        titulo: textoAccion, glifo: peligro ? "x-circle" : nil,
                        estilo: peligro ? .peligro : .principal, alto: 56
                    ) {
                        cerrar()
                        alConfirmar()
                    }
                    V4Boton(titulo: textoCancelar, estilo: .texto, alto: V4Espacio.toque) { cerrar() }
                        .accessibilityIdentifier("hoja.cancelar")
                }
                .padding(.top, V4Espacio.s2)
            }
            .padding(.horizontal, V4Espacio.margen)
            .padding(.top, V4Espacio.s8)
            .padding(.bottom, V4Espacio.s4)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(
                GeometryReader { (g: GeometryProxy) in
                    Color.clear.preference(key: V4AltoDeHojaKey.self, value: g.size.height)
                }
            )
        }
        .scrollBounceBehavior(.basedOnSize)
        .onPreferenceChange(V4AltoDeHojaKey.self) { alto = $0 + 12 }
        .background(c.bg.ignoresSafeArea())
        .presentationDetents(detentes)
        .presentationDragIndicator(.visible)
        .presentationCornerRadius(V4Radio.xxl)
        .presentationBackground(c.bg)
    }
}

extension View {
    /// La confirmación de siempre (`hojaConfirmacion`) o, en el iPhone vertical v4, la de las maquetas 77 y 78. Mismo disparador, mismas
    /// palabras de título, frase y acción; solo cambia el aspecto (y «Cancelar» pasa a decir lo que se conserva).
    @ViewBuilder
    func hojaConfirmacionV4(
        _ presentada: Binding<Bool>,
        v4: Bool,
        titulo: String,
        mensaje: String,
        textoAccion: String,
        textoCancelar: String,
        peligro: Bool = true,
        alConfirmar: @escaping () -> Void
    ) -> some View {
        if v4 {
            sheet(isPresented: presentada) {
                V4HojaConfirmacion(
                    titulo: titulo, mensaje: mensaje, textoAccion: textoAccion, textoCancelar: textoCancelar,
                    peligro: peligro, alConfirmar: alConfirmar
                )
            }
        } else {
            hojaConfirmacion(
                presentada, titulo: titulo, mensaje: mensaje, textoAccion: textoAccion, peligro: peligro,
                alConfirmar: alConfirmar
            )
        }
    }
}
