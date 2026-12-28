import SwiftUI

// El estilo v4 de la Taquilla. Las pantallas de la taquilla se escribieron con la escala de letra y los botones del sistema v2
// (`Tipografia`, `BotonPrincipal`, `.tarjeta`); aquí viven sus equivalentes v4 con los MISMOS tamaños y firmas, así las pantallas
// cambian de aspecto sin tocar lo que cobran, entregan o cuentan: Geist para el texto, Archivo ancho para las cifras, botones de pastilla
// y tarjetas con sombra suave (maquetas 08, 53, 54, 67, 68 y 69).

/// Las fuentes de la taquilla en el sistema v4, con la misma firma que `Tipografia` para sustituirla en las pantallas.
enum V4Taq {

    private static func estilo(_ tamano: CGFloat) -> Font.TextStyle {
        if tamano < 14 { return .footnote }
        if tamano < 18 { return .body }
        if tamano < 24 { return .title3 }
        if tamano < 32 { return .title2 }
        return .title
    }

    /// Texto en Geist. Geist no trae negrita: de semibold para arriba se queda en semibold.
    static func texto(_ tamano: CGFloat, _ peso: Font.Weight = .regular) -> Font {
        let nombre: String
        switch peso {
        case .ultraLight, .thin, .light, .regular: nombre = V4Fuente.regular
        case .medium: nombre = V4Fuente.medium
        default: nombre = V4Fuente.semibold
        }
        return Font.custom(nombre, size: tamano, relativeTo: estilo(tamano))
    }

    /// Cifras en Archivo ancho, con dígitos del mismo ancho.
    static func cifra(_ tamano: CGFloat, _ peso: Font.Weight = .bold) -> Font {
        let nombre: String = (peso == .semibold || peso == .medium) ? V4Fuente.anchoSemibold : V4Fuente.anchoBold
        return Font.custom(nombre, size: tamano, relativeTo: estilo(tamano)).monospacedDigit()
    }

    /// Tamaño exacto que no crece con el sistema (la cifra del cobro y de «Cobrado», que ya son enormes).
    static func fijo(_ tamano: CGFloat, _ peso: Font.Weight = .bold, condensada: Bool = false) -> Font {
        Font.custom(V4Fuente.anchoBold, fixedSize: tamano)
    }

    /// Nombres de personas y títulos de tarjeta: Archivo ancho seminegrita.
    static func nombre(_ tamano: CGFloat) -> Font {
        Font.custom(V4Fuente.anchoSemibold, size: tamano, relativeTo: estilo(tamano))
    }

    /// Título de pantalla y de hoja: Archivo ancho negrita, apretado.
    static func titulo(_ tamano: CGFloat) -> Font {
        Font.custom(V4Fuente.anchoBold, size: tamano, relativeTo: .title)
    }

    /// Folios y códigos.
    static func codigo(_ tamano: CGFloat) -> Font {
        Font.custom(V4Fuente.mono, size: tamano, relativeTo: .body)
    }

    static var cuerpo: Font { texto(16) }
    static var cuerpoSemi: Font { texto(16, .semibold) }
}

extension View {
    /// La tarjeta v4: una sola capa de `card` con sombra suave y esquinas de 22 (sin filete).
    func taqTarjeta(_ piel: Piel, relleno: CGFloat = Esp.m, radio: CGFloat = V4Radio.lg) -> some View {
        modifier(V4TaqTarjetaModificador(piel: piel, relleno: relleno, radio: radio))
    }
}

private struct V4TaqTarjetaModificador: ViewModifier {
    let piel: Piel
    let relleno: CGFloat
    let radio: CGFloat

    func body(content: Content) -> some View {
        let c: V4Colores = piel.v4
        content
            .padding(relleno)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background {
                RoundedRectangle(cornerRadius: radio, style: .continuous)
                    .fill(c.card)
                    .v4Sombra(1, radio: radio, c)
            }
    }
}

// MARK: Botones

/// El botón principal de la taquilla: pastilla de tinta (negra en Marfil) con letra champaña. Misma firma que `BotonPrincipal`;
/// el alto nunca baja de 56 pt.
struct TaqBotonPrincipal: View {
    let titulo: String
    var icono: String? = nil
    var cargando = false
    var alto: CGFloat = 56
    var tamano: CGFloat = 16
    var accion: () -> Void

    var body: some View {
        V4Boton(titulo: titulo, estilo: .principal, alto: max(56, alto), cargando: cargando, accion: accion)
    }
}

/// El botón secundario: tarjeta con filo. Misma firma que `BotonSecundario`; `color` (peligro) lo vuelve el rojo suave.
struct TaqBotonSecundario: View {
    @Environment(\.piel) private var piel
    let titulo: String
    var icono: String? = nil
    var color: Color? = nil
    var alto: CGFloat = 56
    var tamano: CGFloat = 16
    var accion: () -> Void

    var body: some View {
        let esPeligro: Bool = color != nil && (color == piel.peligro || color == piel.peligroTexto)
        V4Boton(titulo: titulo, estilo: esPeligro ? .peligro : .secundario, alto: max(56, alto), accion: accion)
    }
}

// MARK: Forma de pago

/// Una opción de la forma de pago: un cuadro con el ícono del módulo y su nombre; la elegida lleva filo de tinta de 2 pt. Con poca altura
/// (teléfono acostado, hoja con teclado) el ícono va al lado del nombre.
struct V4TaqMetodoOpcion: View {
    @Environment(\.piel) private var piel
    let clave: String
    let titulo: String
    let activo: Bool
    var alto: CGFloat = 92
    var bloqueado = false
    /// `false`: solo el nombre (tres opciones en un renglón con letra grande; con el ícono el nombre no cabía).
    var conIcono = true
    let accion: () -> Void

    var body: some View {
        let c: V4Colores = piel.v4
        let forma: RoundedRectangle = RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous)
        let alta: Bool = alto > 64
        let disposicion: AnyLayout = alta
            ? AnyLayout(VStackLayout(spacing: V4Espacio.s2))
            : AnyLayout(HStackLayout(spacing: V4Espacio.s2))
        Button(action: accion) {
            disposicion {
                if conIcono { V4IconoModulo(clave, lado: alta ? 40 : 28) }
                Text(titulo)
                    .font(V4Taq.texto(16, .semibold))
                    .foregroundStyle(c.tx)
                    .lineLimit(1)
                    .minimumScaleFactor(0.75)
            }
            .padding(.vertical, V4Espacio.s2)
            .padding(.horizontal, V4Espacio.s2)
            .frame(maxWidth: .infinity, minHeight: alto)
            .background(forma.fill(c.card))
            .overlay(forma.strokeBorder(activo ? c.ink : c.line2, lineWidth: activo ? 2 : 1))
            .opacity(bloqueado && !activo ? 0.45 : 1)
            .contentShape(forma)
        }
        .buttonStyle(V4EstiloPulsado())
    }
}

// MARK: Roles de letra del sistema anterior, en letra v4

extension BtRolLetra {
    /// El mismo rol con la letra v4: lo condensado y las cifras pasan a Archivo ancho (un poco más chico, porque es más ancho) y el
    /// texto a Geist. Conserva tamaño base, estilo dinámico y dígitos del mismo ancho.
    var v4Font: Font {
        let condensada: Bool = fuente.hasPrefix("ArchivoCondensed")
        let cifra: Bool = tabular || condensada
        let nombre: String
        let tam: CGFloat
        if cifra {
            nombre = (fuente.contains("SemiBold") || fuente.contains("Medium")) ? V4Fuente.anchoSemibold : V4Fuente.anchoBold
            tam = (tamano * 0.88).rounded()
        } else {
            tam = tamano
            if fuente.contains("Medium") {
                nombre = V4Fuente.medium
            } else if fuente.contains("SemiBold") || fuente.contains("Bold") {
                nombre = V4Fuente.semibold
            } else {
                nombre = V4Fuente.regular
            }
        }
        let base: Font
        if let estilo = estiloDinamico {
            base = Font.custom(nombre, size: tam, relativeTo: estilo)
        } else {
            base = Font.custom(nombre, fixedSize: tam)
        }
        return cifra ? base.monospacedDigit() : base
    }
}

extension Text {
    /// Un rol de `BtLetra` con la letra v4 (sustituye a `btRol` en la taquilla).
    func v4Rol(_ rol: BtRolLetra) -> some View {
        self
            .font(rol.v4Font)
            .lineSpacing(max(0, rol.interlinea - rol.tamano))
            .textCase(rol.mayusculas ? Text.Case.uppercase : nil)
    }
}

// MARK: Formato (24 horas, como en las maquetas)

/// Fecha y hora de la taquilla en 24 horas: «sáb 27 feb · 21:00». La hora de México, la misma que usa el resto de la app.
enum V4TaqFormato {
    private static let cerrojo = NSLock()
    private static var cache: [String: DateFormatter] = [:]

    private static func formateador(_ plantilla: String) -> DateFormatter {
        cerrojo.lock(); defer { cerrojo.unlock() }
        if let f = cache[plantilla] { return f }
        let f = DateFormatter()
        f.locale = Formato.idioma
        f.timeZone = Formato.zona
        f.setLocalizedDateFormatFromTemplate(plantilla)
        cache[plantilla] = f
        return f
    }

    /// «21:00».
    static func hora(_ d: Date) -> String {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.timeZone = Formato.zona
        f.dateFormat = "HH:mm"
        return f.string(from: d)
    }

    static func hora(iso: String?) -> String {
        guard let d = Formato.fecha(iso) else { return "" }
        return hora(d)
    }

    /// «$1,500» (sin centavos si el precio es entero) o «$1,500.50».
    static func precioCorto(_ valor: Double) -> String {
        return Formato.moneda(valor, centavos: false)
    }

    /// «sáb 27 feb · 21:00».
    static func fechaHora(_ iso: String?) -> String {
        guard let d = Formato.fecha(iso) else { return "Fecha por confirmar" }
        let dia: String = formateador("EEE d MMM").string(from: d).replacingOccurrences(of: ".", with: "")
        return dia + " · " + hora(d)
    }
}

extension V4TaqFormato {
    /// «sáb 27 feb · 21:00» en la hora del recinto del evento, con «· hora de Cancún» detrás si no es la de la Ciudad de México.
    static func fechaHoraDelEvento(_ iso: String?, zonaId: String?) -> String {
        guard let d = Formato.fecha(iso) else { return "Fecha por confirmar" }
        let z: TimeZone = Formato.zonaDelEvento(zonaId)
        let dia = DateFormatter()
        dia.locale = Formato.idioma
        dia.timeZone = z
        dia.setLocalizedDateFormatFromTemplate("EEE d MMM")
        let hora = DateFormatter()
        hora.locale = Locale(identifier: "en_US_POSIX")
        hora.timeZone = z
        hora.dateFormat = "HH:mm"
        var texto: String = dia.string(from: d).replacingOccurrences(of: ".", with: "") + " · " + hora.string(from: d)
        if let nota = Formato.notaDeZona(z, en: d) { texto += " · " + nota }
        return texto
    }
}

extension V4TaqFormato {
    /// «Turno desde las 18:00 · lleva 3 h 41 min». Si el turno empezó otro día (turno retomado) dice el día y suma días.
    static func turnoDesde(inicio: String?, ahora: Date = Date()) -> String? {
        guard let d = Formato.fecha(inicio) else { return nil }
        let minutos: Int = max(0, Int(ahora.timeIntervalSince(d) / 60))
        let horas: Int = minutos / 60
        let lleva: String
        if horas >= 24 {
            lleva = "\(horas / 24) d \(horas % 24) h"
        } else if horas > 0 {
            lleva = "\(horas) h \(minutos % 60) min"
        } else {
            lleva = "\(minutos) min"
        }
        var calendario = Calendar(identifier: .gregorian)
        calendario.timeZone = Formato.zona
        let mismoDia: Bool = calendario.isDate(d, inSameDayAs: ahora)
        let desde: String = mismoDia ? "las " + hora(d) : "el " + fechaHora(inicio)
        return "Turno desde " + desde + " · lleva " + lleva
    }
}

// MARK: Iniciales y avatar

enum V4TaqIniciales {
    /// «Ana López Pérez» → «AL»; un solo nombre → su inicial; vacío → «?».
    static func de(_ nombre: String) -> String {
        let palabras: [Substring] = nombre.split(whereSeparator: { (c: Character) -> Bool in c.isWhitespace })
        let letras: [String] = palabras.compactMap { (p: Substring) -> String? in
            guard let primera = p.first(where: { (c: Character) -> Bool in c.isLetter || c.isNumber }) else { return nil }
            return String(primera).uppercased()
        }
        if letras.isEmpty { return "?" }
        if letras.count == 1 { return letras[0] }
        return letras[0] + letras[1]
    }
}

/// Círculo con las iniciales de quien compró (neutro: el color no decía nada).
struct V4TaqAvatar: View {
    @Environment(\.piel) private var piel
    let nombre: String
    var lado: CGFloat = 52

    var body: some View {
        let c: V4Colores = piel.v4
        Text(V4TaqIniciales.de(nombre))
            .font(Font.custom(V4Fuente.anchoBold, size: lado * 0.34, relativeTo: .body))
            .foregroundStyle(c.tx)
            .frame(width: lado, height: lado)
            .background(Circle().fill(c.bg2))
            .overlay(Circle().strokeBorder(c.line2, lineWidth: 1))
            .accessibilityHidden(true)
    }
}

// MARK: Pastilla de la caja

/// «Caja abierta · 18:00»: el verde de las maquetas, con la hora en que se abrió el turno.
struct V4TaqPildoraCaja: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    let hora: String

    var body: some View {
        let c: V4Colores = piel.v4
        HStack(spacing: V4Espacio.s2) {
            Circle().fill(c.ok).frame(width: 9, height: 9)
            Text(hora.isEmpty ? "Caja abierta" : "Caja abierta · " + hora)
                .font(V4Taq.texto(16, .semibold))
                .foregroundStyle(c.ok)
                .lineLimit(1)
                .minimumScaleFactor(0.8)
        }
        .padding(.horizontal, V4Espacio.s4)
        .frame(minHeight: 40)
        .background(Capsule(style: .continuous).fill(c.okBg))
        // Con letra muy grande cede y se encoge: fija, ensanchaba la hoja y la cortaba por los dos lados.
        .fixedSize(horizontal: !tamanoLetra.isAccessibilitySize, vertical: false)
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("taquilla.caja.abierta")
    }
}

// MARK: Segmentos con etiqueta propia

/// Dos o tres opciones en una pista `bg2` con la elegida como pastilla de tarjeta. Cada opción puede llevar una etiqueta de
/// accesibilidad distinta de su texto (el botón de «Todas» sigue diciendo «Ver todas» para VoiceOver y para las pruebas).
struct V4TaqSegmentos: View {
    @Environment(\.piel) private var piel
    @Namespace private var espacio
    let titulos: [String]
    let etiquetas: [String]
    let seleccion: Int
    var alto: CGFloat = 52
    let elegir: (Int) -> Void

    var body: some View {
        let c: V4Colores = piel.v4
        HStack(spacing: 0) {
            ForEach(Array(titulos.enumerated()), id: \.offset) { (item: (offset: Int, element: String)) in
                let i: Int = item.offset
                let activa: Bool = i == seleccion
                Button {
                    if activa { return }
                    Haptica.toque(.light)
                    withAnimation(V4Mov.suave) { elegir(i) }
                } label: {
                    Text(item.element)
                        .font(V4Taq.texto(16, activa ? .semibold : .medium))
                        .foregroundStyle(activa ? c.tx : c.tx2)
                        .lineLimit(1)
                        .minimumScaleFactor(0.8)
                        .frame(maxWidth: .infinity, minHeight: alto - 8)
                        .background {
                            if activa {
                                Capsule(style: .continuous)
                                    .fill(c.oscuro ? c.card2 : c.card)
                                    .v4Sombra(1, radio: (alto - 8) / 2, c)
                                    .matchedGeometryEffect(id: "pastilla", in: espacio)
                            }
                        }
                        .contentShape(Capsule(style: .continuous))
                }
                .buttonStyle(.plain)
                .accessibilityLabel(i < etiquetas.count ? etiquetas[i] : item.element)
                .accessibilityAddTraits(activa ? AccessibilityTraits([.isButton, .isSelected]) : AccessibilityTraits.isButton)
            }
        }
        .padding(4)
        .background(Capsule(style: .continuous).fill(c.bg2))
    }
}

// MARK: Forma de pago de una venta

enum V4TaqMetodo {
    /// La clave del ícono de módulo de una venta según su forma de pago («Efectivo», «Tarjeta», «Mixto»); sin dato, «boletos».
    static func clave(etiqueta: String?) -> String {
        switch (etiqueta ?? "").trimmingCharacters(in: .whitespaces).lowercased() {
        case "efectivo": return "efectivo"
        case "tarjeta": return "tarjeta"
        case "mixto": return "mixto"
        case "cortesía", "cortesia": return "cortesia"
        default: return "boletos"
        }
    }
}

// MARK: Cierre del turno

enum V4TaqCierre {
    /// Lo que dice «Diferencia» en la hoja de cierre (maqueta 68): «Cuadra», «Falta $20.00» o «Sobra $20.00». Sin contar, un guion.
    static func textoDiferencia(contado: Double?, esperado: Double) -> String {
        guard let contado else { return "—" }
        return texto(diferencia: TaquillaCorteLogica.diferencia(contado: contado, esperado: esperado))
    }

    /// «Cuadra», «Falta $20.00» o «Sobra $20.00» a partir de la diferencia (contado − esperado).
    static func texto(diferencia d: Double) -> String {
        if abs(d) < 0.005 { return "Cuadra" }
        return (d < 0 ? "Falta " : "Sobra ") + Formato.moneda(abs(d))
    }

    /// El botón que cierra el turno: «Cerrar turno» y, si lo contado no cuadra, «Cerrar con diferencia» (la cifra va arriba).
    static func tituloBoton(tono: TaquillaTonoDiferencia) -> String {
        return tono == .noCuadra ? "Cerrar con diferencia" : "Cerrar turno"
    }
}

// MARK: Vender (maquetas 94 y 95)

/// El tono de cada zona: el azul del sistema, más firme en la más cara y más claro en la más barata (maqueta 94).
enum V4TaqZona {
    static func tono(_ oferta: TaquillaOferta, entre ofertas: [TaquillaOferta]) -> Color {
        return V4Modulos.azul.opacity(opacidad(de: oferta.id, precios: ofertas.map { (o: TaquillaOferta) -> (String, Double) in (o.id, o.precio) }))
    }

    /// 1.0 para la zona más cara, hasta 0.4 para la más barata. Una sola zona: 1.0.
    static func opacidad(de id: String, precios: [(String, Double)]) -> Double {
        let ordenadas: [(String, Double)] = precios.sorted { (a: (String, Double), b: (String, Double)) -> Bool in a.1 > b.1 }
        guard ordenadas.count > 1, let posicion = ordenadas.firstIndex(where: { (p: (String, Double)) -> Bool in p.0 == id }) else { return 1 }
        let paso: Double = Double(posicion) / Double(ordenadas.count - 1)
        return 1 - 0.6 * paso
    }

    /// Cuánto de la zona sigue libre (0...1) para la barra de la tarjeta. `nil` si el servidor no dijo el cupo total.
    static func fraccionLibre(libres: Int?, total: Int?) -> Double? {
        guard let libres, let total, total > 0 else { return nil }
        return min(1, max(0, Double(libres) / Double(total)))
    }

    /// «39 disponibles» / «1 disponible».
    static func disponibles(_ libres: Int) -> String {
        return libres == 1 ? "1 disponible" : Formato.entero(libres) + " disponibles"
    }

    /// «4 disponibles» se pinta en ámbar cuando quedan pocas.
    static func quedanPocas(libres: Int?) -> Bool {
        guard let libres else { return false }
        return libres > 0 && libres <= 10
    }
}

/// La cantidad de boletos: `[− N +]` con botones redondos blancos sobre una pista gris (maqueta 94).
struct V4TaqCantidad: View {
    @Environment(\.piel) private var piel
    let valor: Int
    let minimo: Int
    let maximo: Int
    var nombre = "Boletos"
    var lado: CGFloat = 56
    let cambiar: (Int) -> Void

    var body: some View {
        let c: V4Colores = piel.v4
        HStack(spacing: 0) {
            boton(icono: "minus", etiqueta: "Quitar uno", habilitado: valor > minimo) { cambiar(valor - 1) }
            Text("\(valor)")
                .font(V4Taq.cifra(34))
                .foregroundStyle(c.tx)
                .lineLimit(1)
                .minimumScaleFactor(0.6)
                .frame(maxWidth: .infinity)
                .accessibilityLabel("\(nombre): \(valor)")
            boton(icono: "plus", etiqueta: "Agregar uno", habilitado: valor < maximo) { cambiar(valor + 1) }
        }
        .padding(8)
        .background(RoundedRectangle(cornerRadius: (lado + 16) / 2, style: .continuous).fill(c.bg2))
        .sensoryFeedback(.selection, trigger: valor)
    }

    private func boton(icono: String, etiqueta: String, habilitado: Bool, accion: @escaping () -> Void) -> some View {
        let c: V4Colores = piel.v4
        return Button(action: accion) {
            Image(systemName: icono)
                .font(.system(size: 22, weight: .bold))
                .foregroundStyle(c.tx)
                .frame(width: lado, height: lado)
                .background(Circle().fill(c.card))
                .v4Sombra(1, radio: lado / 2, c)
                .opacity(habilitado ? 1 : 0.4)
        }
        .buttonStyle(V4EstiloPulsado())
        .disabled(!habilitado)
        .accessibilityLabel(etiqueta)
    }
}

/// Un renglón de acción de la tarjeta de venta: glifo, título, detalle y flecha; separado del siguiente por un filete.
struct V4TaqFilaAccion: View {
    @Environment(\.piel) private var piel
    @Environment(\.isEnabled) private var habilitado
    let glifo: String
    let titulo: String
    let detalle: String
    var activa = false
    let accion: () -> Void

    var body: some View {
        let c: V4Colores = piel.v4
        Button(action: accion) {
            HStack(alignment: .center, spacing: V4Espacio.s3) {
                V4Glifo(glifo, .regular, tam: 26)
                    .foregroundStyle(activa ? c.ok : c.tx2)
                    .frame(width: 32)
                VStack(alignment: .leading, spacing: 2) {
                    Text(titulo)
                        .font(V4Taq.nombre(18))
                        .foregroundStyle(c.tx)
                        .multilineTextAlignment(.leading)
                        .fixedSize(horizontal: false, vertical: true)
                    Text(detalle)
                        .font(V4Taq.texto(15))
                        .foregroundStyle(activa ? c.ok : c.tx2)
                        .multilineTextAlignment(.leading)
                        .lineLimit(3)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                if activa {
                    V4Glifo("check-circle", .relleno, tam: 24).foregroundStyle(c.ok)
                } else {
                    V4Glifo("caret-right", .regular, tam: 20).foregroundStyle(c.tx3)
                }
            }
            .padding(.vertical, V4Espacio.s3)
            .frame(maxWidth: .infinity, minHeight: 56, alignment: .leading)
            .contentShape(Rectangle())
            .opacity(habilitado ? 1 : 0.45)
        }
        .buttonStyle(V4EstiloPulsado(hundimiento: 0.98))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(titulo + ". " + detalle)
        .accessibilityAddTraits(.isButton)
    }
}

/// El filete que separa los renglones de la tarjeta de venta.
struct V4TaqFilete: View {
    @Environment(\.piel) private var piel

    var body: some View {
        Rectangle().fill(piel.v4.line).frame(height: 1)
    }
}

/// El campo del PIN de gerente (diseño 79): título arriba, un campo alto con borde champaña y los puntos grandes; el mensaje de error
/// va debajo, con glifo y palabras. Sigue siendo un `SecureField` de verdad (teclado numérico, sin autocorrección), sin ojo.
struct V4TaqCampoPin: View {
    @Environment(\.piel) private var piel
    let titulo: String
    @Binding var texto: String
    var error: String? = nil
    var identificador = "taquilla.pin"
    @FocusState private var enfocado: Bool

    var body: some View {
        let c: V4Colores = piel.v4
        let forma: RoundedRectangle = RoundedRectangle(cornerRadius: V4Radio.lg, style: .continuous)
        return VStack(alignment: .leading, spacing: V4Espacio.s2) {
            Text(titulo)
                .font(V4Taq.texto(16, .semibold))
                .foregroundStyle(c.tx2)
            SecureField("", text: $texto, prompt: Text("PIN").foregroundStyle(c.tx3))
                .focused($enfocado)
                .font(V4Taq.cifra(30))
                .foregroundStyle(c.tx)
                .keyboardType(.numberPad)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled(true)
                .padding(.horizontal, V4Espacio.s4)
                .frame(maxWidth: .infinity, minHeight: 64, alignment: .leading)
                .background(c.card, in: forma)
                .overlay(forma.stroke(error != nil ? c.bad : V4Oro.c500, lineWidth: 2))
                .contentShape(forma)
                .onTapGesture { enfocado = true }
                .accessibilityLabel(titulo)
                .accessibilityIdentifier(identificador)
            if let error {
                HStack(alignment: .firstTextBaseline, spacing: V4Espacio.s2) {
                    V4Glifo("warning-octagon", .relleno, tam: 18)
                    Text(error).font(V4Taq.texto(16, .semibold))
                }
                .foregroundStyle(c.bad)
                .accessibilityElement(children: .combine)
                .accessibilityLabel("Error: " + error)
            }
        }
    }
}

/// Cómo se nombra una venta en las listas del Corte y de «Últimas ventas» (maqueta 54: «2 × Platea baja» y debajo «21:36 · Efectivo»).
enum V4TaqVentaTexto {

    /// «2 × Platea baja»; con varias zonas, «1 × Platea baja + 1 × Luneta». Sin zona (API anterior) `nil`: la fila se queda como estaba,
    /// con el nombre de la función.
    static func titulo(_ venta: TaquillaVentaReciente) -> String? {
        let con: [TaquillaVentaZona] = venta.zonas.filter { (z: TaquillaVentaZona) -> Bool in z.cantidad > 0 }
        if !con.isEmpty {
            return con.map { (z: TaquillaVentaZona) -> String in "\(z.cantidad) × \(z.nombre)" }.joined(separator: " + ")
        }
        guard let zona = venta.zonaNombre else { return nil }
        // Sin el desglose, con un solo nombre se antepone la cantidad; con varios («A + B») no se sabe cuántos de cada uno.
        if venta.boletos > 0 && !zona.contains(" + ") { return "\(venta.boletos) × \(zona)" }
        return zona
    }

    /// Las partes del renglón de abajo. Con zona en el título, la cantidad ya va ahí y no se repite como «2 boletos».
    static func partes(_ venta: TaquillaVentaReciente, hora: String, referencia: String? = nil) -> [String] {
        var partes: [String] = []
        if !hora.isEmpty { partes.append(hora) }
        if titulo(venta) == nil && venta.boletos > 0 { partes.append(venta.boletos == 1 ? "1 boleto" : "\(venta.boletos) boletos") }
        if let metodo = venta.etiquetaMetodo { partes.append(metodo) }
        if let reparto = venta.repartoMixto { partes.append(reparto) }
        if let referencia, !referencia.isEmpty { partes.append("ref. " + referencia) }
        return partes
    }
}
