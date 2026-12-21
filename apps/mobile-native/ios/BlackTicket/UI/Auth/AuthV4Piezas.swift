import Observation
import SwiftUI

// Las piezas de Entrar, Crear cuenta y la pantalla del código en el sistema v4 (láminas 24, 25 y 26 de `sistema-v4/pantallas`): el héroe
// de Entrar con carteles de eventos reales, el encabezado con el botón redondo de volver y el título grande, y los seis cuadros del
// código. Solo cambian letra, color, botones y espacios: lo que decide el acomodo (teclado, teléfono acostado, letra grande) sigue en
// `AuthMarco` y `AuthDisposicion`, y los datos y las validaciones no se tocan.

/// Letras de los enlaces de acceso: Geist SemiBold de 14 pt (el papel `etiqueta` de v4 es Medium; el enlace pide un peso más).
enum AuthLetra {
    static let enlace: Font = Font.custom(V4Fuente.semibold, size: 14, relativeTo: .subheadline)
}

// MARK: Héroe de Entrar

private struct HeroeAuthClave: EnvironmentKey {
    static let defaultValue = false
}

extension EnvironmentValues {
    /// El marco dibuja el héroe de Entrar (teléfono de pie, cabecera completa): el logo y el título van en él y no en la hoja.
    var heroeAuth: Bool {
        get { self[HeroeAuthClave.self] }
        set { self[HeroeAuthClave.self] = newValue }
    }
}

/// Dibuja su contenido según haya héroe o no (el marco pone `heroeAuth` en el entorno de lo que dibuja).
struct ConHeroe<Contenido: View>: View {
    @Environment(\.heroeAuth) private var heroe
    let contenido: (Bool) -> Contenido

    init(@ViewBuilder _ contenido: @escaping (Bool) -> Contenido) {
        self.contenido = contenido
    }

    var body: some View {
        contenido(heroe)
    }
}

enum AuthHeroeMedidas {
    /// Cuánto de la hoja se encima sobre el héroe: el radio de sus esquinas de arriba.
    static let solape: CGFloat = V4Radio.xl
    static let altoMinimo: CGFloat = 230
    static let altoMaximo: CGFloat = 380
    /// Cuántos carteles como máximo (más de cuatro los achica demasiado).
    static let maximoCarteles = 4
    /// Giro de cada cartel, en grados; se repite si hubiera más.
    static let giros: [Double] = [-7, 4, -3, 6]

    /// El alto del héroe, desde el borde de arriba de la pantalla (incluye la barra de estado): 38 % de la ventana, entre 230 y 380 pt.
    static func alto(ventana: CGFloat) -> CGFloat {
        min(max((ventana * 0.38).rounded(), altoMinimo), altoMaximo)
    }

    /// El ancho de cada cartel para repartir `cuantos` en `ancho` pt: se encimen un poco para que se lea como mosaico y no como fila.
    static func anchoDeCartel(ancho: CGFloat, cuantos: Int) -> CGFloat {
        guard cuantos > 0 else { return 0 }
        return (ancho / CGFloat(cuantos) * 1.12).rounded()
    }
}

/// Un cartel del héroe: la imagen real de un evento de la cartelera pública.
struct CartelAcceso: Identifiable {
    let id: String
    let fuente: V4ArteFuente
    let glifo: String
}

/// Los carteles del héroe. Salen de `GET discovery/events` (pública, sin sesión): los mismos eventos que verá la persona al entrar.
/// Sin señal o sin eventos con imagen no hay carteles y el héroe queda solo con la marca: no se inventa nada.
@MainActor
@Observable
final class MosaicoAcceso {
    static let compartido = MosaicoAcceso()

    private(set) var carteles: [CartelAcceso] = []
    @ObservationIgnored private var cargando = false

    func cargar(sesion: SessionStore) async {
        guard carteles.isEmpty, !cargando else { return }
        cargando = true
        defer { cargando = false }
        guard let lista = try? await sesion.comprador.eventos(limite: 12) else { return }
        var nuevos: [CartelAcceso] = []
        for evento in lista {
            let fuente: V4ArteFuente = V4Imagen.fuente(evento, variante: "poster", ancho: 120, escala: 3)
            guard fuente.url != nil else { continue }
            nuevos.append(CartelAcceso(id: evento.id, fuente: fuente, glifo: V4Imagen.glifo(evento)))
            if nuevos.count == AuthHeroeMedidas.maximoCarteles { break }
        }
        carteles = nuevos
    }
}

/// La cabecera de Entrar: siempre oscura (Noche), con el mosaico de carteles, el logo arriba a la izquierda y el título grande abajo.
/// La hoja del formulario se le encima 28 pt con las esquinas de arriba redondeadas.
@MainActor
struct HeroeEntrar: View {
    @Environment(SessionStore.self) private var sesion

    let titulo: String

    var body: some View {
        let noche: V4Colores = V4Paleta.noche
        let arriba: CGFloat = AreaSegura.arriba
        GeometryReader { (geo: GeometryProxy) in
            ZStack(alignment: .topLeading) {
                noche.bg
                RadialGradient(
                    colors: [V4Oro.c300.opacity(0.20), Color.clear],
                    center: .topTrailing, startRadius: 0, endRadius: geo.size.width * 0.95)
                mosaico(geo.size, arriba: arriba)
                // Lo de abajo se oscurece hacia el fondo para que el título se lea sobre cualquier cartel.
                LinearGradient(
                    colors: [noche.bg.opacity(0), noche.bg.opacity(0.94)],
                    startPoint: UnitPoint(x: 0.5, y: 0.30), endPoint: .bottom)
                LogoMarca(lado: 44)
                    .padding(.leading, Esp.margenForma)
                    .padding(.top, arriba + V4Espacio.s3)
                V4TextoSinCortes(titulo, rol: V4Rol.display, maxLineas: 3, minimo: 0.6)
                    .foregroundStyle(noche.tx)
                    .accessibilityAddTraits(.isHeader)
                    .padding(.horizontal, Esp.margenForma)
                    .padding(.bottom, AuthHeroeMedidas.solape + V4Espacio.s4)
                    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottomLeading)
            }
            .frame(width: geo.size.width, height: geo.size.height, alignment: .topLeading)
            .clipped()
        }
        .task { await MosaicoAcceso.compartido.cargar(sesion: sesion) }
    }

    @ViewBuilder
    private func mosaico(_ medida: CGSize, arriba: CGFloat) -> some View {
        let carteles: [CartelAcceso] = MosaicoAcceso.compartido.carteles
        let cuantos: Int = carteles.count
        if cuantos >= 2 {
            let ancho: CGFloat = AuthHeroeMedidas.anchoDeCartel(ancho: medida.width, cuantos: cuantos)
            let alto: CGFloat = (ancho * 4 / 3).rounded()
            // Los carteles empiezan bajo el logo; los pares suben un poco para que no se lea como una fila.
            let centroY: CGFloat = arriba + 44 + V4Espacio.s3 + V4Espacio.s6 + alto / 2
            ForEach(Array(carteles.enumerated()), id: \.element.id) { (i: Int, cartel: CartelAcceso) in
                V4Arte(cartel.fuente, glifo: cartel.glifo)
                    .frame(width: ancho, height: alto)
                    .clipShape(RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous))
                    .overlay(
                        RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous)
                            .strokeBorder(Color.white.opacity(0.14), lineWidth: 1))
                    .shadow(color: Color.black.opacity(0.45), radius: 14, x: 0, y: 8)
                    .rotationEffect(.degrees(AuthHeroeMedidas.giros[i % AuthHeroeMedidas.giros.count]))
                    .position(
                        x: medida.width * (CGFloat(i) + 0.5) / CGFloat(cuantos),
                        y: centroY - (i % 2 == 0 ? 0 : V4Espacio.s6))
                    .accessibilityHidden(true)
            }
        }
    }
}

// MARK: Encabezado de Crear cuenta y del código

/// Botón redondo de volver y título grande (láminas 25 y 26). Con el teclado abierto en un teléfono (`.minima`) todo cabe en un renglón.
/// `HabilitarGestoDeVolver` deja el gesto del borde izquierdo para volver aunque la barra de navegación esté oculta.
struct EncabezadoAcceso: View {
    @Environment(\.piel) private var piel

    let titulo: String
    let cabecera: CabeceraAuth
    let alAtras: () -> Void
    /// Glifo de Phosphor sobre un círculo de tinta, encima del título (el sobre del código).
    var icono: String? = nil
    var centrado = false

    var body: some View {
        let c: V4Colores = piel.v4
        Group {
            if cabecera == .minima {
                HStack(spacing: V4Espacio.s3) {
                    V4BotonRedondo(glifo: "caret-left", etiqueta: "Atrás", peso: .negrita, lado: 44, accion: alAtras)
                    Text(titulo)
                        .v4(V4Rol.seccion)
                        .foregroundStyle(c.tx)
                        .lineLimit(2)
                        .accessibilityAddTraits(.isHeader)
                    Spacer(minLength: 0)
                }
            } else {
                VStack(alignment: centrado ? .center : .leading, spacing: V4Espacio.s4) {
                    HStack(spacing: 0) {
                        V4BotonRedondo(glifo: "caret-left", etiqueta: "Atrás", peso: .negrita, lado: 44, accion: alAtras)
                        Spacer(minLength: 0)
                    }
                    if let icono, cabecera == .completa {
                        IconoBT(icono, tam: 28)
                            .foregroundStyle(c.onInk)
                            .frame(width: 64, height: 64)
                            .background(Circle().fill(c.ink))
                            .accessibilityHidden(true)
                    }
                    V4TextoSinCortes(
                        titulo, rol: V4Rol.titulo, maxLineas: 3, alineacion: centrado ? .center : .leading, minimo: 0.5)
                        .foregroundStyle(c.tx)
                        .accessibilityAddTraits(.isHeader)
                }
                .frame(maxWidth: .infinity, alignment: centrado ? .center : .leading)
            }
        }
        .background(HabilitarGestoDeVolver())
    }
}

// MARK: Los seis cuadros del código

enum CajasDeCodigoLogica {
    static let cantidad = 6

    /// Lo que lleva cada cuadro: el dígito o vacío.
    static func digitos(_ texto: String) -> [String] {
        let letras: [Character] = Array(texto)
        return (0..<cantidad).map { (i: Int) -> String in i < letras.count ? String(letras[i]) : "" }
    }

    /// El cuadro que espera el siguiente dígito (`nil` con los seis puestos).
    static func activa(_ texto: String) -> Int? {
        texto.count < cantidad ? texto.count : nil
    }
}

/// El campo del código de 6 dígitos: un solo campo del sistema (autorrelleno del código que llega por correo, teclado numérico, pegar)
/// con el texto transparente, y encima de él seis cuadros que muestran lo escrito. Tocar cualquier cuadro enfoca el campo.
struct CampoCodigoAcceso: View {
    @Environment(\.piel) private var piel
    @Environment(\.centrarCampo) private var centrar
    @Environment(\.formaAuth) private var forma
    @Environment(\.dynamicTypeSize) private var tamanoLetra

    var enfoque: FocusState<AuthCampo?>.Binding
    @Binding var texto: String
    var error: String? = nil
    var ayuda: String? = nil

    private var enfocado: Bool { enfoque.wrappedValue == .codigo }

    var body: some View {
        let c: V4Colores = piel.v4
        let digitos: [String] = CajasDeCodigoLogica.digitos(texto)
        let activa: Int? = enfocado ? CajasDeCodigoLogica.activa(texto) : nil
        let alto: CGFloat = AuthRonda8.altoCampo(forma: forma)
        VStack(alignment: .leading, spacing: Esp.s) {
            ZStack {
                HStack(spacing: V4Espacio.s2) {
                    ForEach(0..<CajasDeCodigoLogica.cantidad, id: \.self) { (i: Int) in
                        caja(digitos[i], activa: activa == i, conError: error != nil, c: c, alto: alto)
                    }
                }
                .accessibilityHidden(true)
                TextField("", text: $texto)
                    .focused(enfoque, equals: .codigo)
                    .keyboardType(.numberPad)
                    .textContentType(.oneTimeCode)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled(true)
                    .environment(\.colorScheme, piel.esquema)
                    .foregroundStyle(Color.clear)
                    .tint(Color.clear)
                    .frame(maxWidth: .infinity, minHeight: alto)
                    .contentShape(Rectangle())
                    .accessibilityLabel("Código")
                    .accessibilityIdentifier("auth-codigo-campo")
            }
            if let error {
                ErrorDeCampo(texto: error)
            } else if let ayuda, AuthDisposicion.mostrarAyuda(forma: forma, esencial: true) {
                Text(ayuda)
                    .v4(V4Rol.meta)
                    .foregroundStyle(c.tx3)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .padding(.top, AuthRonda8.aireSuperiorCampo(forma: forma, letraGrande: Adaptable.esLetraGrande(tamanoLetra)))
        .id(AuthCampo.codigo)
        .onChange(of: texto) { (_: String, nuevo: String) in
            // Solo dígitos y a lo más 6: «123 456» pegado queda «123456». Devuelve lo mismo cuando ya está limpio.
            if enfocado {
                let limpio: String = ReglasCodigo.soloDigitos(nuevo)
                if limpio != nuevo { texto = limpio }
            }
        }
        .onChange(of: enfoque.wrappedValue) { (_: AuthCampo?, nuevo: AuthCampo?) in
            if nuevo == .codigo {
                let limpio: String = ReglasCodigo.soloDigitos(texto)
                if limpio != texto { texto = limpio }
                centrar(.codigo)
            }
        }
    }

    private func caja(_ digito: String, activa: Bool, conError: Bool, c: V4Colores, alto: CGFloat) -> some View {
        let filo: Color = conError ? c.bad : (activa ? c.goldText : c.line2)
        return Text(digito)
            .font(V4Rol.cifraM.font)
            .foregroundStyle(c.tx)
            .lineLimit(1)
            .minimumScaleFactor(0.5)
            .frame(maxWidth: .infinity, minHeight: alto)
            .background(RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous).fill(c.card))
            .overlay(
                RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous)
                    .strokeBorder(filo, lineWidth: (activa || conError) ? 2 : 1))
    }
}
