import SwiftUI
import UIKit

// Piezas únicas de la app (gemelas de `ui/comun/*` de Android): botón, fila, grupo, casilla, avatar, barra superior,
// hojas inferiores y esqueletos de carga. Todas leen sus colores de `\.piel` y sus tamaños de `Escala.swift`,
// así sirven en las cinco pieles y crecen con el tamaño de letra del sistema.

// MARK: Botón único

enum EstiloBoton {
    case primario
    case secundario
    case texto
}

/// Contraste del texto blanco sobre el rojo de un botón destructivo. Es el ÚNICO rojo de relleno de la app: el `peligro` de
/// cada piel (pensado como texto o borde sobre su fondo) daba 2.28:1 en la taquilla, 2.39:1 en el admin oscuro y 3.3:1 en el
/// comprador contra el texto blanco del botón. Funciones puras: se prueban sin pantalla (`ContrasteDestructivoTests`).
enum PielContraste {
    /// WCAG AA para texto normal.
    static let minimo: Double = 4.5

    /// El rojo de relleno de un botón destructivo: el `peligro` de la piel, oscurecido en pasos hasta que el texto blanco
    /// llegue a `minimo`. Si ya contrasta, se queda igual.
    static func rellenoDestructivo(_ peligro: UInt32) -> UInt32 {
        colorLegible(base: peligro, sobre: 0xFFFFFF, minimo: minimo)
    }

    /// Contraste del texto blanco sobre el relleno destructivo de una piel.
    static func contrasteBotonDestructivo(_ piel: Piel) -> Double {
        contrasteWcag(0xFFFFFF, rellenoDestructivo(piel.hex.peligro))
    }
}

extension Piel {
    /// El rojo de peligro como RELLENO de un botón con texto blanco (cerrar sesión, borrar, anular, cerrar caja): el mismo
    /// rojo de la piel, oscurecido lo justo para llegar a 4.5:1 contra el blanco. Como texto o ícono sobre las tarjetas, usa
    /// `peligroTexto`.
    var peligroRelleno: Color {
        Color(hex: PielContraste.rellenoDestructivo(hex.peligro))
    }
}

/// El botón de la app. 56 pt de alto y esquina de 14. No lo apagues para decir «falta algo»: déjalo activo y marca el
/// campo con un mensaje al tocarlo. `peligro` lo pinta de rojo (cerrar sesión, borrar) con el relleno de 4.5:1
/// (`Piel.peligroRelleno`), también cuando se fuerza un `color` de texto.
struct BotonBT: View {
    @Environment(\.piel) private var piel
    @Environment(\.isEnabled) private var habilitado

    let titulo: String
    var estilo: EstiloBoton = .primario
    var icono: String? = nil
    var cargando = false
    var peligro = false
    /// Para forzar un color (por ejemplo el de un perfil); `nil` usa el de la piel.
    var color: Color? = nil
    var alto: CGFloat = Alto.boton
    /// Tamaño de letra; la taquilla lo sube a 20.
    var tamano: CGFloat = 16
    var accion: () -> Void

    @State private var toques = 0

    private var colorTinta: Color {
        if let color { return color }
        return peligro ? piel.peligro : piel.acento
    }

    var body: some View {
        if piel.v2 {
            botonV2
        } else {
            botonClasico
        }
    }

    // MARK: Sistema v2 (comprador)

    /// Pastilla de 52 pt (SISTEMA-V2 §3.4). Principal = degradado oro (tinta en Marfil); secundario = contorno; el rojo es un
    /// lavado, nunca la masa más fuerte de la pantalla. Desactivado = contorno y letra apagados.
    @ViewBuilder private var botonV2: some View {
        let colores: BtColores = piel.bt
        if estilo == .texto {
            Button {
                toques += 1
                accion()
            } label: {
                etiquetaV2(colores)
                    .foregroundStyle(peligro ? colores.danger : (color ?? colores.goldText))
                    .frame(minHeight: Alto.toque)
                    .contentShape(Rectangle())
            }
            .buttonStyle(EstiloPresionado())
            .sensoryFeedback(.impact(weight: .light), trigger: toques)
            .accessibilityLabel(titulo)
        } else {
            Button {
                guard !cargando else { return }
                toques += 1
                accion()
            } label: {
                etiquetaV2(colores)
            }
            .buttonStyle(BtEstiloBoton(
                tipo: peligro ? .destructivo : (estilo == .primario ? .principal : .secundario),
                colores: colores,
                habilitado: habilitado || cargando,
                alto: alto == Alto.boton ? BtTamano.boton : alto
            ))
            .sensoryFeedback(.impact(weight: .light), trigger: toques)
            .accessibilityLabel(titulo)
        }
    }

    private func etiquetaV2(_ colores: BtColores) -> some View {
        HStack(spacing: Esp.s) {
            if cargando {
                ProgressView().tint(estilo == .primario && !peligro ? colores.letraPrincipal : colores.text1)
            } else if let icono {
                IconoBT(icono, tam: 20)
            }
            Text(titulo)
                .btRol(BtLetra.bodyStrong)
                .lineLimit(2)
                .multilineTextAlignment(.center)
                .minimumScaleFactor(0.85)
        }
        // Aire arriba y abajo para cuando el texto baja a dos renglones (letra grande): sin él la letra tocaba el borde de la pastilla.
        .padding(.vertical, estilo == .texto ? 0 : Esp.s)
    }

    private var botonClasico: some View {
        Button {
            guard !cargando else { return }
            toques += 1
            accion()
        } label: {
            HStack(spacing: Esp.s) {
                if cargando {
                    ProgressView().tint(estilo == .primario ? piel.sobreAcento : colorTinta)
                } else if let icono {
                    Image(systemName: icono).font(Tipografia.texto(tamano, .semibold))
                }
                Text(titulo)
                    .font(Tipografia.texto(tamano, .bold))
                    .lineLimit(2)
                    .multilineTextAlignment(.center)
                    .minimumScaleFactor(0.85)
            }
            .foregroundStyle(colorTexto)
            .padding(.horizontal, estilo == .texto ? 0 : Esp.m)
            .frame(maxWidth: .infinity, minHeight: estilo == .texto ? Alto.toque : alto)
            .background {
                switch estilo {
                case .primario:
                    RoundedRectangle(cornerRadius: Radio.boton, style: .continuous).fill(relleno)
                case .secundario:
                    RoundedRectangle(cornerRadius: Radio.boton, style: .continuous)
                        .stroke((peligro || color != nil) ? colorTinta : piel.bordeControl, lineWidth: 1.5)
                case .texto:
                    Color.clear
                }
            }
            .contentShape(Rectangle())
            // TQ4-04: un botón primario apagado ya no se atenúa al 40 % (ámbar sobre fondo oscuro ≈ 2:1, no se leía ni el texto):
            // lleva relleno neutro y letra de tinta, legibles, y solo la forma dice que no se puede tocar.
            .opacity(habilitado || estilo == .primario ? 1 : 0.55)
        }
        .buttonStyle(EstiloPresionado())
        .sensoryFeedback(.impact(weight: .light), trigger: toques)
        .accessibilityLabel(titulo)
    }

    /// Primario sin poder tocarse (y sin estar cargando): relleno neutro y letra de tinta, siempre legibles.
    private var apagadoPrimario: Bool { !habilitado && estilo == .primario && !cargando }

    private var relleno: Color {
        if apagadoPrimario { return piel.borde }
        if let color { return color }
        return peligro ? piel.peligroRelleno : piel.acento
    }

    private var colorTexto: Color {
        if apagadoPrimario { return piel.tinta.opacity(0.8) }
        switch estilo {
        case .primario: return peligro && color == nil ? Color.white : piel.sobreAcento
        case .secundario: return (peligro || color != nil) ? colorTinta : piel.tinta
        case .texto: return colorTinta
        }
    }
}

// MARK: Filas y grupos

/// Datos de una fila de lista; `GrupoBT` las dibuja con su divisor.
struct DatosFila {
    var titulo: String
    /// Nombre de un SF Symbol.
    var icono: String? = nil
    var subtitulo: String? = nil
    var valor: String? = nil
    var chevron = true
    var peligro = false
    /// Color del círculo del ícono. `nil` = círculo de tinta de la piel.
    var colorIcono: Color? = nil
    /// Fila elegida o abierta: lleva una palomita a la derecha en lugar del chevron.
    var marcada = false
    var accion: (() -> Void)? = nil
    /// El valor es el dato de la fila (una cifra, un total): va en tinta y en negrita, no en gris de apoyo (ronda 7, PU4-13).
    var valorDestacado = false
    /// El subtítulo se escribe completo, sin cortarlo con «…» (PR6-03: «Baja de esta cuenta» con letra grande). Por omisión
    /// sigue el tope de 3 renglones de siempre.
    var subtituloCompleto = false
    /// Clave del ícono 3D del módulo; si el catálogo la trae, va en lugar del ícono en su círculo.
    var modulo: String? = nil
    /// Una persona: sus iniciales en el círculo, en lugar de un ícono igual para todas.
    var iniciales: String? = nil
    /// Módulo cuyo color llena el círculo de las iniciales: en el equipo, el del trabajo de cada persona.
    var moduloDeIniciales: String? = nil

    /// El ícono 3D de la fila: el que se pidió o el que toca a su glifo. Lo peligroso se queda rojo y plano.
    var iconoDeModulo: String? {
        if let modulo { return modulo }
        guard !peligro, let icono else { return nil }
        return Self.moduloDelIcono(icono)
    }

    static func moduloDelIcono(_ icono: String) -> String? {
        switch icono {
        case "ph_ticket": return "boletos"
        case "ph_map_pin", "ph_map_trifold", "ph_buildings": return "recintos"
        case "ph_shield_check", "ph_lock": return "seguridad"
        case "ph_music_note": return "musica"
        case "ph_receipt": return "ordenes"
        case "ph_tag": return "cupones"
        case "ph_identification_card": return "abonos"
        case "ph_calendar_blank": return "calendario"
        case "ph_calendar_plus": return "agregar_calendario"
        case "ph_chart_bar", "ph_chart_line_up": return "reportes"
        case "ph_users": return "compradores"
        case "ph_arrows_left_right": return "transferencias"
        case "ph_bank": return "spei"
        default: return nil
        }
    }
}

/// Fila de lista de 56 pt (o más si lleva subtítulo): ícono en círculo, título, valor a la derecha, chevron y
/// divisor que empieza donde empieza el texto. Toda la fila es la zona táctil. Sin `accion` solo informa.
struct FilaBT: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    let datos: DatosFila
    var divisor = true

    /// El rojo de peligro como texto: aclarado lo justo para llegar a 4.5:1 sobre la tarjeta (en la puerta daba 2.65:1).
    private var colorTexto: Color { datos.peligro ? piel.peligroTexto : piel.tinta }

    /// Con letra grande el valor baja debajo del título: así ni el título se parte a media palabra («Aparienci/a») ni el
    /// valor se corta («Siempre o…»). El chevron queda centrado en el alto de la fila.
    private var apilar: Bool { Adaptable.esLetraGrande(tamanoLetra) && datos.valor != nil }

    var body: some View {
        if let accion = datos.accion {
            Button(action: accion) { contenido }
                .buttonStyle(EstiloPresionado())
                .accessibilityElement(children: .combine)
                .accessibilityAddTraits(datos.marcada ? AccessibilityTraits([.isButton, .isSelected]) : AccessibilityTraits.isButton)
        } else {
            contenido
                .accessibilityElement(children: .combine)
        }
    }

    private var contenido: some View {
        HStack(alignment: .center, spacing: Esp.m) {
            if let modulo = piel.v2 ? datos.iconoDeModulo : datos.modulo, V4IconoModulo.tieneImagen(modulo) {
                V4IconoModulo(modulo, lado: 40)
                    .frame(width: 36, height: 36)
            } else if let iniciales = datos.iniciales, !iniciales.isEmpty {
                Text(iniciales)
                    .font(.custom(V4Fuente.semibold, fixedSize: 13))
                    .foregroundStyle(datos.moduloDeIniciales == nil ? piel.tinta : Color.white)
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
                    .frame(width: 36, height: 36)
                    .background(
                        datos.moduloDeIniciales.map { (m: String) -> AnyShapeStyle in AnyShapeStyle(V4Degradado.de(m)) }
                            ?? AnyShapeStyle(piel.bt.surface3),
                        in: Circle())
                    .accessibilityHidden(true)
            } else if let icono = datos.icono {
                if piel.v2 {
                    // v2: sin mosaicos de color. Círculo de superficie 3 y el glifo en oro (en rojo si es peligro).
                    IconoBT(icono, tam: 20)
                        .foregroundStyle(datos.peligro ? piel.peligroTexto : piel.acento)
                        .frame(width: 36, height: 36)
                        .background(piel.bt.surface3, in: Circle())
                } else {
                    Image(systemName: icono)
                        .font(.system(size: 17, weight: .semibold))
                        .foregroundStyle(datos.colorIcono != nil ? Color.white : (datos.peligro ? piel.peligroTexto : piel.tinta))
                        .frame(width: 36, height: 36)
                        .background(
                            (datos.colorIcono ?? (datos.peligro ? piel.peligroTexto : piel.tinta).opacity(0.10)),
                            in: Circle()
                        )
                        .accessibilityHidden(true)
                }
            }
            VStack(alignment: .leading, spacing: 0) {
                Text(datos.titulo).font(Tipo.cuerpo).foregroundStyle(colorTexto).lineLimit(2)
                if let sub = datos.subtitulo {
                    let partes: [String] = sub.components(separatedBy: " · ")
                    // Con letra grande, «Pregunta · Urgente · mié 30 dic · 06:53» va un dato por renglón, sin «·» al final.
                    if datos.subtituloCompleto && (partes.count == 2 || (partes.count > 2 && Adaptable.esLetraGrande(tamanoLetra))) {
                        V4Renglones(linea: sub).font(piel.tipoSecundario).foregroundStyle(piel.tintaSuave)
                    } else {
                        Text(sub).font(piel.tipoSecundario).foregroundStyle(piel.tintaSuave)
                            .lineLimit(datos.subtituloCompleto ? nil : 3)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
                if apilar, let valor = datos.valor {
                    Text(valor).font(piel.tipoSecundario).foregroundStyle(piel.tintaSuave).lineLimit(3)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            if !apilar, let valor = datos.valor {
                // Un valor corto («$650») ocupa solo lo suyo: con el tope de 160 pt le quitaba sitio al subtítulo y lo partía.
                let corto: Bool = valor.count <= 12
                Text(valor)
                    .font(datos.valorDestacado ? Tipo.cuerpoNegrita : piel.tipoSecundario)
                    .monospacedDigit()
                    .foregroundStyle(datos.valorDestacado ? piel.tinta : piel.tintaSuave)
                    .lineLimit(1)
                    .fixedSize(horizontal: corto, vertical: false)
                    .frame(maxWidth: corto ? nil : 160, alignment: .trailing)
            }
            if datos.marcada {
                if piel.v2 { IconoBT("ph_check", tam: 20).foregroundStyle(piel.acento) } else {
                    Image(systemName: "checkmark").font(.system(size: 16, weight: .bold)).foregroundStyle(piel.acento)
                        .accessibilityHidden(true)
                }
            } else if datos.chevron && datos.accion != nil {
                if piel.v2 { IconoBT("ph_caret_right", tam: 18).foregroundStyle(piel.tintaSuave) } else {
                    Image(systemName: "chevron.right").font(.system(size: 13, weight: .semibold)).foregroundStyle(piel.tintaSuave)
                        .accessibilityHidden(true)
                }
            }
        }
        .padding(.horizontal, Esp.m)
        .padding(.vertical, datos.subtitulo != nil ? 12 : Esp.s)
        .frame(minHeight: datos.subtitulo != nil ? 72 : Alto.fila)
        .contentShape(Rectangle())
        .overlay(alignment: .bottom) {
            if divisor {
                Rectangle().fill(piel.borde).frame(height: 1)
                    .padding(.leading, datos.icono != nil ? Esp.m + 36 + Esp.m : Esp.m)
            }
        }
    }
}

/// Un título pequeño y una tarjeta con sus filas; quita el divisor de la última.
struct GrupoBT: View {
    @Environment(\.piel) private var piel
    var titulo: String? = nil
    let filas: [DatosFila]

    var body: some View {
        VStack(alignment: .leading, spacing: Esp.s) {
            if let titulo {
                Text(titulo)
                    .font(piel.v2 ? V4Rol.seccion.font : piel.tipoSecundarioNegrita)
                    .foregroundStyle(piel.v2 ? piel.v4.tx : piel.tintaSuave)
                    .padding(.horizontal, piel.v2 ? 0 : Esp.mini)
                    .accessibilityAddTraits(.isHeader)
            }
            let forma: RoundedRectangle = RoundedRectangle(cornerRadius: piel.v2 ? V4Radio.lg : Radio.tarjeta, style: .continuous)
            VStack(spacing: 0) {
                ForEach(Array(filas.enumerated()), id: \.offset) { indice, fila in
                    FilaBT(datos: fila, divisor: indice < filas.count - 1)
                }
            }
            .background(piel.superficie, in: forma)
            .overlay(forma.stroke(piel.v2 ? piel.v4.line : piel.borde, lineWidth: 1))
            .clipShape(forma)
        }
    }
}

// MARK: Casilla

/// Casilla con la fila entera como zona táctil. El texto admite enlaces (`AttributedString` con `.link`): al tocar
/// un enlace se avisa a `alAbrirEnlace` y la casilla no cambia.
struct CasillaBT: View {
    @Environment(\.piel) private var piel
    @Binding var marcada: Bool
    let texto: AttributedString
    var etiquetaAccesible: String? = nil
    var error: String? = nil
    var alAbrirEnlace: ((URL) -> Void)? = nil
    /// El cuadro se pega al borde izquierdo (queda en el mismo margen que los campos y las reglas de arriba); la zona táctil
    /// sigue siendo de 48 pt.
    var alineadaAlBorde = false

    @State private var toques = 0

    init(
        marcada: Binding<Bool>, texto: AttributedString, etiquetaAccesible: String? = nil, error: String? = nil,
        alAbrirEnlace: ((URL) -> Void)? = nil, alineadaAlBorde: Bool = false
    ) {
        self._marcada = marcada
        self.texto = texto
        self.etiquetaAccesible = etiquetaAccesible
        self.error = error
        self.alAbrirEnlace = alAbrirEnlace
        self.alineadaAlBorde = alineadaAlBorde
    }

    init(marcada: Binding<Bool>, _ texto: String, error: String? = nil) {
        self.init(marcada: marcada, texto: AttributedString(texto), etiquetaAccesible: texto, error: error)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: Esp.mini) {
            HStack(alignment: .center, spacing: Esp.m) {
                Button {
                    marcada.toggle()
                    toques += 1
                } label: {
                    Image(systemName: marcada ? "checkmark.square.fill" : "square")
                        .font(.system(size: 26))
                        .foregroundStyle(marcada ? piel.acento : (error != nil ? piel.peligro : piel.tintaSuave))
                        .frame(width: Alto.toque, height: Alto.toque, alignment: alineadaAlBorde ? .leading : .center)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(etiquetaAccesible ?? String(texto.characters))
                .accessibilityValue(marcada ? "Marcada" : "Sin marcar")
                .accessibilityAddTraits(.isButton)

                Text(texto)
                    .font(piel.tipoSecundario)
                    .foregroundStyle(piel.tintaSuave)
                    .tint(piel.acento)
                    .multilineTextAlignment(.leading)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .environment(\.openURL, OpenURLAction { url in
                        if let alAbrirEnlace {
                            alAbrirEnlace(url)
                            return .handled
                        }
                        return .systemAction
                    })
            }
            .frame(minHeight: Alto.fila)
            .sensoryFeedback(.selection, trigger: toques)
            if let error {
                // Con ícono: el error no depende solo del color rojo (daltonismo, modo sin color).
                Label {
                    Text(error).font(piel.tipoSecundario)
                } icon: {
                    Image(systemName: "exclamationmark.circle.fill")
                }
                .foregroundStyle(piel.peligro)
                .padding(.leading, Alto.toque + Esp.m)
                .accessibilityElement(children: .combine)
            }
        }
    }
}

// MARK: Avatar

/// Palabras que no cuentan para las iniciales de una persona.
let conectoresDeNombre: Set<String> = ["de", "del", "la", "las", "los", "el", "y"]

/// Iniciales de una persona: primera letra de las dos primeras palabras del NOMBRE. El correo solo se usa si no hay
/// nombre (y entonces es una sola letra, la de antes de la @), para no dar «CD» a «comprador@demo…».
func inicialesDe(nombre: String?, correo: String? = nil) -> String {
    let palabras = (nombre ?? "").split(whereSeparator: { $0.isWhitespace }).map(String.init).filter { !$0.isEmpty }
    if !palabras.isEmpty {
        // «Ana de la Cruz» es AC, no AD. Si el nombre es solo conectores, se usan tal cual.
        let utiles = palabras.filter { !conectoresDeNombre.contains($0.lowercased()) }
        return (utiles.isEmpty ? palabras : utiles).prefix(2).compactMap { $0.first.map { String($0).uppercased() } }.joined()
    }
    let letra = (correo ?? "").trimmingCharacters(in: .whitespaces).first(where: { $0.isLetter || $0.isNumber })
    return letra.map { String($0).uppercased() } ?? "?"
}

/// Círculo con las iniciales. `color` es el del perfil; el texto va en blanco, o en tinta oscura (`TintaAvatar.oscura`)
/// cuando el blanco no llega a 3:1 sobre ese color (ámbar de la taquilla, verde claro de la puerta). La letra no crece
/// con Dynamic Type: el círculo mide lo mismo siempre.
struct AvatarBT: View {
    let iniciales: String
    let color: Color
    var tamano: CGFloat = 80

    private var tinta: Color {
        if let fondo = color.hexSRGB, avatarUsaTintaOscura(fondo: fondo) {
            return Color(hex: TintaAvatar.oscura)
        }
        return Color.white
    }

    var body: some View {
        Text(iniciales)
            .font(.custom(Tipografia.Familia.bold, fixedSize: tamano * 0.35))
            .foregroundStyle(tinta)
            .frame(width: tamano, height: tamano)
            .background(color, in: Circle())
            .accessibilityHidden(true)
    }
}

// MARK: Barra superior

/// Una acción de la barra superior: ícono (SF Symbol) o texto.
struct AccionBarra: Identifiable {
    let id = UUID()
    var etiqueta: String
    var icono: String? = nil
    var titulo: String? = nil
    var accion: () -> Void
}

/// El encabezado único de toda pantalla. Arriba el «volver» (solo si hay a dónde volver) y las acciones; debajo el
/// título en Archivo condensado de 28 con un subtítulo opcional de 14. `compacto` (teclado abierto) lo deja en un
/// renglón. No pone el margen de la barra de estado: eso lo hace el `NavigationStack` o `safeAreaInset`.
struct TopBarBT: View {
    @Environment(\.piel) private var piel

    let titulo: String
    var subtitulo: String? = nil
    var alAtras: (() -> Void)? = nil
    var compacto = false
    var margen: CGFloat = Esp.margen
    var acciones: [AccionBarra] = []

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            if compacto {
                HStack(spacing: 0) {
                    if let alAtras { botonAtras(alAtras, conTexto: false) }
                    textoTitulo(lineas: 1)
                    Spacer(minLength: Esp.s)
                    botones
                }
                .frame(minHeight: Alto.toque)
            } else {
                if alAtras != nil {
                    HStack(spacing: 0) {
                        if let alAtras { botonAtras(alAtras) }
                        Spacer(minLength: 0)
                        botones
                    }
                    .frame(minHeight: Alto.toque)
                } else {
                    Spacer().frame(height: Esp.s)
                }
                HStack(alignment: .top, spacing: Esp.s) {
                    VStack(alignment: .leading, spacing: Esp.mini) {
                        textoTitulo(lineas: 2)
                        if let subtitulo {
                            Text(subtitulo).font(piel.tipoSecundario).foregroundStyle(piel.tintaSuave).lineLimit(2)
                        }
                    }
                    Spacer(minLength: 0)
                    if alAtras == nil { botones }
                }
            }
        }
        .padding(.horizontal, margen)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(HabilitarGestoDeVolver())
    }

    @ViewBuilder private func textoTitulo(lineas: Int) -> some View {
        if piel.v2 {
            // v2: título grande de 32/36 en condensada, en minúsculas con inicial (las mayúsculas solo van en el héroe).
            Text(titulo)
                .btRol(BtLetra.title)
                .foregroundStyle(piel.tinta)
                .lineLimit(lineas)
                .minimumScaleFactor(lineas == 1 ? 0.6 : 1)
                .accessibilityAddTraits(.isHeader)
        } else {
            tituloClasico(lineas: lineas)
        }
    }

    private func tituloClasico(lineas: Int) -> some View {
        Text(titulo)
            .font(Tipo.titulo)
            .textCase(.uppercase)
            .foregroundStyle(piel.tinta)
            .lineLimit(lineas)
            // En el renglón compacto (teléfono acostado, teclado abierto) el título va en UNA línea: si no cabe se
            // encoge hasta 60 % en vez de cortarse con «…» («PROTEGE TU CU…», AUTH-R6).
            .minimumScaleFactor(lineas == 1 ? 0.6 : 1)
            .accessibilityAddTraits(.isHeader)
    }

    /// AUTH-R3-08: el «‹» solo no dice a dónde lleva; con espacio (no en el renglón compacto) lleva su palabra: «‹ Atrás».
    private func botonAtras(_ accion: @escaping () -> Void, conTexto: Bool = true) -> some View {
        Button(action: accion) {
            HStack(spacing: 6) {
                if piel.v2 { IconoBT("ph_caret_left", tam: 22) } else {
                    Image(systemName: "chevron.left")
                        .font(.system(size: 18, weight: .semibold))
                }
                if conTexto {
                    Text("Atrás")
                        .font(Tipografia.texto(17, .semibold))
                        .lineLimit(1)
                }
            }
            .foregroundStyle(piel.tinta)
            .frame(minWidth: Alto.toque, minHeight: Alto.toque, alignment: .leading)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(conTexto ? "Atrás" : "Volver")
    }

    private var botones: some View {
        HStack(spacing: Esp.s) {
            ForEach(acciones) { a in
                Button(action: a.accion) {
                    Group {
                        if let icono = a.icono {
                            if piel.v2 { IconoBT(icono, tam: 24) } else {
                                Image(systemName: icono).font(.system(size: 18, weight: .semibold))
                            }
                        } else if let titulo = a.titulo {
                            Text(titulo).font(piel.tipoSecundarioNegrita)
                        }
                    }
                    .foregroundStyle(piel.acento)
                    .frame(minWidth: Alto.toque, minHeight: Alto.toque)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(a.etiqueta)
            }
        }
    }
}

/// Con la barra de navegación oculta iOS apaga el gesto de deslizar desde el borde para volver; esto lo devuelve.
struct HabilitarGestoDeVolver: UIViewControllerRepresentable {
    func makeUIViewController(context: Context) -> Controlador { Controlador() }
    func updateUIViewController(_ uiViewController: Controlador, context: Context) {}

    final class Controlador: UIViewController {
        override func viewDidAppear(_ animated: Bool) {
            super.viewDidAppear(animated)
            navigationController?.interactivePopGestureRecognizer?.delegate = nil
            navigationController?.interactivePopGestureRecognizer?.isEnabled = (navigationController?.viewControllers.count ?? 0) > 1
        }
    }
}

// MARK: Hojas inferiores (el diálogo estándar de la app)

private struct AlturaHojaKey: PreferenceKey {
    static let defaultValue: CGFloat = 0
    static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) { value = max(value, nextValue()) }
}

/// Contenedor de una hoja que mide su contenido y se ajusta a esa altura (con `large` por si la letra es enorme).
struct HojaAjustada<Contenido: View>: View {
    @Environment(\.piel) private var piel
    @Environment(\.horizontalSizeClass) private var claseHorizontal
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    @State private var alto: CGFloat = 360
    @ViewBuilder var contenido: () -> Contenido

    /// Con letra de accesibilidad la hoja va a pantalla alta (ADM-R7-07): a 640 pt el contenido se cortaba al pie.
    private var detentes: Set<PresentationDetent> {
        if DetentesHojaR8.soloGrande(letraAccesibilidad: tamanoLetra.isAccessibilitySize) {
            return [.large]
        }
        return [.height(DetentesHojaR8.altoDeAjuste(contenido: alto)), .large]
    }

    var body: some View {
        ScrollView {
            contenido()
                .padding(.horizontal, Esp.l)
                .padding(.top, Esp.l)
                .padding(.bottom, Esp.m)
                .background(
                    GeometryReader { g in
                        Color.clear.preference(key: AlturaHojaKey.self, value: g.size.height)
                    }
                )
        }
        .scrollBounceBehavior(.basedOnSize)
        .onPreferenceChange(AlturaHojaKey.self) { alto = $0 + 12 }
        .background(piel.fondo.ignoresSafeArea())
        // En iPad la hoja es una tarjeta sobre un fondo igual de oscuro: sin un borde claro casi no se separa (COMP-R3-07).
        .overlay {
            if claseHorizontal == .regular {
                RoundedRectangle(cornerRadius: Radio.hoja, style: .continuous)
                    .stroke(piel.tintaSuave.opacity(0.45), lineWidth: 1.5)
                    .ignoresSafeArea()
                    .allowsHitTesting(false)
            }
        }
        .presentationDetents(detentes)
        .presentationDragIndicator(.visible)
        .presentationCornerRadius(Radio.hoja)
    }
}

/// Alto del contenido de `HojaConPieFijo` y dónde empieza dentro del área visible (negativo al desplazarse hacia arriba).
private struct MedidaContenidoHoja: Equatable {
    var alto: CGFloat = 0
    var minY: CGFloat = 0
}

private struct MedidaContenidoHojaKey: PreferenceKey {
    static let defaultValue = MedidaContenidoHoja()
    static func reduce(value: inout MedidaContenidoHoja, nextValue: () -> MedidaContenidoHoja) { value = nextValue() }
}

/// Alto del área desplazable de `HojaConPieFijo` (lo que se ve del contenido).
private struct AltoVisibleHojaKey: PreferenceKey {
    static let defaultValue: CGFloat = 0
    static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) { value = max(value, nextValue()) }
}

/// Una hoja a pantalla alta con un pie FIJO (ADM-R7-07): el contenido se desplaza y el pie (los botones) siempre se ve debajo.
/// Es la `HojaAjustada` para cuando el texto no cabe (letra de accesibilidad). Mismo fondo, mismo borde en iPad.
struct HojaConPieFijo<Contenido: View, Pie: View>: View {
    @Environment(\.piel) private var piel
    @Environment(\.horizontalSizeClass) private var claseHorizontal
    @ViewBuilder var contenido: () -> Contenido
    @ViewBuilder var pie: () -> Pie

    /// Lo que mide el contenido desplazable y lo que se ve de él: de ahí sale si queda texto debajo (ADM-R8-01).
    @State private var medida = MedidaContenidoHoja()
    @State private var altoVisible: CGFloat = 0

    private static var espacioDeDesplazamiento: String { "hoja-con-pie-fijo" }

    /// ¿Hay más contenido debajo de lo que se ve? Con todo a la vista, o ya al final, no hay desvanecido.
    private var hayMasAbajo: Bool {
        DetentesHojaR8.hayMasAbajo(
            altoContenido: medida.alto, altoVisible: altoVisible, desplazamiento: -medida.minY)
    }

    var body: some View {
        VStack(spacing: 0) {
            ScrollView {
                contenido()
                    .padding(.horizontal, Esp.l)
                    .padding(.top, Esp.l)
                    .padding(.bottom, Esp.m)
                    .background(
                        GeometryReader { g in
                            Color.clear.preference(
                                key: MedidaContenidoHojaKey.self,
                                value: MedidaContenidoHoja(
                                    alto: g.size.height,
                                    minY: g.frame(in: .named(Self.espacioDeDesplazamiento)).minY)
                            )
                        }
                    )
            }
            .coordinateSpace(.named(Self.espacioDeDesplazamiento))
            .scrollBounceBehavior(.basedOnSize)
            // La barra de desplazamiento siempre a la vista y, mientras quede texto debajo, un desvanecido justo sobre el
            // pie: el aviso ya no se corta a media frase sin que se note que hay más (ADM-R8-01).
            .scrollIndicators(.visible)
            .background(
                GeometryReader { g in
                    Color.clear.preference(key: AltoVisibleHojaKey.self, value: g.size.height)
                }
            )
            .onPreferenceChange(MedidaContenidoHojaKey.self) { medida = $0 }
            .onPreferenceChange(AltoVisibleHojaKey.self) { altoVisible = $0 }
            .overlay(alignment: .bottom) {
                if hayMasAbajo {
                    LinearGradient(
                        colors: [piel.fondo.opacity(0), piel.fondo], startPoint: .top, endPoint: .bottom
                    )
                    .frame(height: DetentesHojaR8.altoDelDesvanecido)
                    .allowsHitTesting(false)
                    .accessibilityHidden(true)
                    .transition(.opacity)
                }
            }
            .animation(.easeInOut(duration: 0.15), value: hayMasAbajo)
            pie()
                .padding(.horizontal, Esp.l)
                .padding(.top, Esp.s)
                .padding(.bottom, Esp.m)
        }
        .background(piel.fondo.ignoresSafeArea())
        .overlay {
            if claseHorizontal == .regular {
                RoundedRectangle(cornerRadius: Radio.hoja, style: .continuous)
                    .stroke(piel.tintaSuave.opacity(0.45), lineWidth: 1.5)
                    .ignoresSafeArea()
                    .allowsHitTesting(false)
            }
        }
        .presentationDetents([.large])
        .presentationDragIndicator(.visible)
        .presentationCornerRadius(Radio.hoja)
    }
}

/// Una opción de `hojaEleccion`.
struct OpcionHoja: Identifiable, Equatable {
    var clave: String
    var titulo: String
    var detalle: String? = nil
    var elegida = false
    var id: String { clave }
}

private struct HojaConfirmacionView<Contenido: View>: View {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    let titulo: String
    let mensaje: String
    let textoAccion: String
    let peligro: Bool
    let accionHabilitada: Bool
    let alConfirmar: () -> Void
    @ViewBuilder let contenido: () -> Contenido

    var body: some View {
        HojaAjustada {
            VStack(alignment: .leading, spacing: Esp.m) {
                Text(titulo).font(Tipo.subtitulo).foregroundStyle(piel.tinta)
                    .accessibilityAddTraits(.isHeader)
                Text(mensaje).font(Tipo.cuerpo).foregroundStyle(piel.tintaSuave)
                    .fixedSize(horizontal: false, vertical: true)
                contenido()
                VStack(spacing: Esp.s) {
                    BotonBT(titulo: textoAccion, estilo: .primario, peligro: peligro) {
                        cerrar()
                        alConfirmar()
                    }
                    .disabled(!accionHabilitada)
                    BotonCancelar { cerrar() }
                }
                .padding(.top, Esp.s)
            }
        }
    }
}

private struct HojaEleccionView: View {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    let titulo: String
    let opciones: [OpcionHoja]
    let alElegir: (OpcionHoja) -> Void

    var body: some View {
        HojaAjustada {
            VStack(alignment: .leading, spacing: Esp.m) {
                Text(titulo).font(Tipo.subtitulo).foregroundStyle(piel.tinta)
                    .accessibilityAddTraits(.isHeader)
                GrupoBT(filas: opciones.map { opcion in
                    DatosFila(
                        titulo: opcion.titulo, subtitulo: opcion.detalle, chevron: false, marcada: opcion.elegida,
                        accion: {
                            alElegir(opcion)
                            cerrar()
                        }
                    )
                })
                BotonBT(titulo: "Cerrar", estilo: .texto) { cerrar() }
            }
        }
    }
}

/// Una confirmación sin contenido extra: hoja inferior de pie; en un teléfono acostado (poca altura) una hoja inferior se
/// vuelve una pantalla negra completa sin velo, así que ahí sale como diálogo al centro, con su velo (COMP-R3-07).
private struct ConfirmacionSegunPostura: ViewModifier {
    @Environment(\.verticalSizeClass) private var claseVertical
    @Binding var presentada: Bool
    let titulo: String
    let mensaje: String
    let textoAccion: String
    let peligro: Bool
    let alConfirmar: () -> Void

    func body(content: Content) -> some View {
        let acostado: Bool = claseVertical == .compact
        let rol: ButtonRole? = peligro ? .destructive : nil
        content
            .sheet(isPresented: acostado ? Binding<Bool>.constant(false) : $presentada) {
                HojaConfirmacionView(
                    titulo: titulo, mensaje: mensaje, textoAccion: textoAccion, peligro: peligro,
                    accionHabilitada: true, alConfirmar: alConfirmar, contenido: { EmptyView() }
                )
            }
            .alert(titulo, isPresented: acostado ? $presentada : Binding<Bool>.constant(false)) {
                Button(textoAccion, role: rol) { alConfirmar() }
                Button("Cancelar", role: .cancel) {}
            } message: {
                Text(mensaje)
            }
    }
}

extension View {
    /// Confirmación en una hoja inferior (de pie; acostado, en un teléfono, un diálogo al centro con velo). `contenido` va
    /// entre el mensaje y los botones (por ejemplo, el campo donde se escribe ELIMINAR) y siempre es una hoja.
    func hojaConfirmacion<Contenido: View>(
        _ presentada: Binding<Bool>,
        titulo: String,
        mensaje: String,
        textoAccion: String,
        peligro: Bool = false,
        accionHabilitada: Bool = true,
        alConfirmar: @escaping () -> Void,
        contenido: @escaping () -> Contenido
    ) -> some View {
        sheet(isPresented: presentada) {
            HojaConfirmacionView(
                titulo: titulo, mensaje: mensaje, textoAccion: textoAccion, peligro: peligro,
                accionHabilitada: accionHabilitada, alConfirmar: alConfirmar, contenido: contenido
            )
        }
    }

    /// Lo mismo, sin contenido extra.
    func hojaConfirmacion(
        _ presentada: Binding<Bool>,
        titulo: String,
        mensaje: String,
        textoAccion: String,
        peligro: Bool = false,
        alConfirmar: @escaping () -> Void
    ) -> some View {
        modifier(ConfirmacionSegunPostura(
            presentada: presentada, titulo: titulo, mensaje: mensaje, textoAccion: textoAccion,
            peligro: peligro, alConfirmar: alConfirmar
        ))
    }

    /// Lista de opciones en una hoja inferior; la elegida lleva palomita. Al tocar una se cierra sola.
    func hojaEleccion(
        _ presentada: Binding<Bool>,
        titulo: String,
        opciones: [OpcionHoja],
        alElegir: @escaping (OpcionHoja) -> Void
    ) -> some View {
        sheet(isPresented: presentada) {
            HojaEleccionView(titulo: titulo, opciones: opciones, alElegir: alElegir)
        }
    }
}

// MARK: Esqueletos de carga

/// Bloque gris que late mientras llega la información. Con «reducir movimiento» se queda quieto.
struct Esqueleto: View {
    @Environment(\.piel) private var piel
    @Environment(\.accessibilityReduceMotion) private var sinMovimiento
    var ancho: CGFloat? = nil
    var alto: CGFloat = 16
    var radio: CGFloat = 8
    @State private var claro = false

    var body: some View {
        RoundedRectangle(cornerRadius: radio, style: .continuous)
            .fill(piel.borde)
            .opacity(claro ? 0.45 : 0.9)
            .frame(width: ancho, height: alto)
            .frame(maxWidth: ancho == nil ? .infinity : nil, alignment: .leading)
            .onAppear {
                guard !sinMovimiento else { return }
                withAnimation(.easeInOut(duration: 0.9).repeatForever(autoreverses: true)) { claro = true }
            }
            .accessibilityHidden(true)
    }
}

/// Lista de filas de esqueleto para el primer arranque de una pantalla de lista.
struct EsqueletoLista: View {
    @Environment(\.piel) private var piel
    var filas = 5
    var alto: CGFloat = 72

    var body: some View {
        VStack(spacing: Esp.s) {
            ForEach(0..<filas, id: \.self) { _ in
                HStack(spacing: Esp.m) {
                    Esqueleto(ancho: 48, alto: 48, radio: 12)
                    VStack(alignment: .leading, spacing: Esp.s) {
                        Esqueleto(alto: 16)
                        Esqueleto(ancho: 140, alto: 12)
                    }
                }
                .padding(Esp.m)
                .frame(maxWidth: .infinity, minHeight: alto)
                .background(piel.superficie, in: RoundedRectangle(cornerRadius: Radio.tarjeta, style: .continuous))
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Cargando")
    }
}

// MARK: Chip

/// Etiqueta redondeada que se puede elegir (filtros de Buscar, sugerencias). Con `quitable` lleva una × al final y se
/// toca para quitarla («lo que entendí» del buscador); con letra grande el texto baja de renglón y no se corta.
struct ChipBT: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    let titulo: String
    var icono: String? = nil
    var elegido = false
    var quitable = false
    /// Lo que lee VoiceOver si no es el título (por ejemplo «Filtro: Rock»).
    var etiquetaAccesible: String? = nil
    var pistaAccesible: String? = nil
    var accion: () -> Void

    var body: some View {
        Button(action: accion) {
            etiqueta
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityLabel(etiquetaAccesible ?? titulo)
        .accessibilityHint(pistaAccesible ?? "")
        .accessibilityAddTraits(elegido ? AccessibilityTraits([.isButton, .isSelected]) : AccessibilityTraits.isButton)
    }
    /// El contenido del chip. v2: lavado dorado + filo dorado + letra gold-soft cuando está elegido; sin elegir, superficie 2.
    @ViewBuilder private var etiqueta: some View {
        let contenido = HStack(spacing: Esp.mini) {
            if let icono {
                if piel.v2 { IconoBT(icono, tam: 16, relleno: elegido) } else { Image(systemName: icono).font(.system(size: 13, weight: .semibold)) }
            }
            Text(titulo)
                .font(piel.v2 ? BtFuente.calloutMedium : piel.tipoSecundarioSemi)
                .lineLimit(quitable && Adaptable.esLetraGrande(tamanoLetra) ? nil : 1)
                .fixedSize(horizontal: false, vertical: quitable)
                .multilineTextAlignment(.leading)
            if quitable {
                if piel.v2 { IconoBT("ph_x", tam: 14) } else {
                    Image(systemName: "xmark").font(.system(size: 11, weight: .bold)).accessibilityHidden(true)
                }
            }
        }
        .padding(.horizontal, Esp.m)
        .padding(.vertical, quitable ? Esp.s : 0)
        .frame(minHeight: quitable ? 44 : 40)
        if piel.v2 {
            contenido
                .modifier(BtChipFondo(colores: piel.bt, elegido: elegido))
                .contentShape(Capsule())
        } else {
            contenido
                .foregroundStyle(elegido ? piel.sobreAcento : piel.tinta)
                .background(elegido ? piel.acento : piel.superficie, in: Capsule())
                .overlay(Capsule().stroke(elegido ? Color.clear : piel.borde, lineWidth: 1))
                .contentShape(Capsule())
        }
    }
}
