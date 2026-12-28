import SwiftUI

// Sistema v2 de Black Ticket (SISTEMA-V2 §3): una sola marca, dos temas (Noche y Marfil), el oro como única acción,
// letra por roles y la familia de íconos Phosphor. Todo sale de `BtTokens.swift` (generado) y de `BtTemas`; aquí solo
// viven las piezas que los usan: íconos, letra por rol, botón pastilla, chip y hoja con tres alturas.
//
// Solo la piel del comprador es «v2» (`Piel.v2`). Las demás pieles siguen como estaban hasta sus fases (Puerta y Taquilla,
// Admin y Promotor): los componentes comunes (`BotonBT`, `ChipBT`, `TopBarBT`, `FilaBT`) se ven distinto según `piel.v2`.

// MARK: Piel → tokens

extension Piel {
    /// Los colores v2 del tema de esta piel (Noche si es oscura, Marfil si es clara).
    var bt: BtColores { oscura ? BtTemas.noche : BtTemas.marfil }
}

extension BtColores {
    /// El oro que se ve sobre este tema: champaña en Noche y tinta dorada en Marfil (el champaña sobre blanco no llega a 3:1).
    var acentoGlifo: Color { oscuro ? gold : goldText }
}

// MARK: Color que sigue al tema

extension Color {
    /// Un color con dos valores, Noche y Marfil, que cambia solo con el esquema de la pantalla. La piel del comprador fuerza
    /// el esquema (`preferredColorScheme`), así que este color siempre coincide con el tema que se está viendo.
    static func bt(noche: Color, marfil: Color) -> Color {
        Color(uiColor: UIColor { (rasgos: UITraitCollection) -> UIColor in
            UIColor(rasgos.userInterfaceStyle == .dark ? noche : marfil)
        })
    }
}

/// Los únicos colores con significado que el comprador usa fuera de la piel (SISTEMA-V2 §2: una sola marca). Reemplaza a
/// `ColorModulo`, que daba un tono distinto a cada módulo. Oro = acción y marca; aviso, éxito y peligro = estados.
enum BtAccion {
    /// Oro de acción: champaña en Noche, tinta dorada en Marfil (4.5:1 sobre el fondo de cada tema).
    static let marca = Color.bt(noche: BtTemas.noche.gold, marfil: BtTemas.marfil.goldText)
    static let aviso = Color.bt(noche: BtTemas.noche.warn, marfil: BtTemas.marfil.warn)
    static let exito = Color.bt(noche: BtTemas.noche.success, marfil: BtTemas.marfil.success)
    static let peligro = Color.bt(noche: BtTemas.noche.danger, marfil: BtTemas.marfil.danger)
    /// Lo apagado de un estado terminal («Usado», «Vencido»): ni éxito ni alarma.
    static let neutro = Color.bt(noche: BtTemas.noche.text2, marfil: BtTemas.marfil.text2)
}

// MARK: Letra por rol

/// Variantes de peso que los roles de `BtLetra` no traen (chips y etiquetas en Medium, cifras de talón en SemiBold).
enum BtFuente {
    static let calloutMedium: Font = Font.custom(V4Fuente.medium, size: 14, relativeTo: .subheadline)
    static let captionSemibold: Font = Font.custom(V4Fuente.semibold, size: 12, relativeTo: .caption)
    static let calloutSemibold: Font = Font.custom(V4Fuente.semibold, size: 14, relativeTo: .subheadline)
}

extension Text {
    /// Aplica un rol de `BtLetra`: fuente (la letra v4), espaciado, interlínea y mayúsculas solo donde el rol las pide.
    func btRol(_ rol: BtRolLetra) -> some View {
        self
            .font(rol.v4Font)
            .tracking(rol.tracking)
            .lineSpacing(max(0, rol.interlinea - rol.tamano))
            .textCase(rol.mayusculas ? Text.Case.uppercase : nil)
    }
}

// MARK: Íconos Phosphor

/// De SF Symbols a Phosphor (`ph_*` en `Assets.xcassets/Phosphor`). Sale de `apps/mobile-native/iconos.json`; una prueba
/// comprueba que cada nombre existe en el catálogo.
enum PhMapa {
    static let deSF: [String: String] = [
        "arrow.clockwise": "ph_arrow_clockwise",
        "arrow.down.circle.fill": "ph_arrow_circle_down",
        "arrow.down.doc.fill": "ph_file_arrow_down",
        "arrow.down.right": "ph_arrow_down_right",
        "arrow.down.to.line": "ph_download_simple",
        "arrow.left.arrow.right": "ph_arrows_left_right",
        "arrow.right.circle.fill": "ph_arrow_circle_right",
        "arrow.triangle.2.circlepath": "ph_arrows_clockwise",
        "arrow.triangle.2.circlepath.icloud": "ph_cloud_arrow_up",
        "arrow.up": "ph_arrow_up",
        "arrow.up.circle.fill": "ph_arrow_circle_up",
        "arrow.up.left.and.arrow.down.right": "ph_arrows_out",
        "arrow.up.right": "ph_arrow_up_right",
        "arrow.up.right.circle.fill": "ph_arrow_circle_up_right",
        "arrow.uturn.backward": "ph_arrow_u_up_left",
        "arrow.uturn.backward.circle.fill": "ph_arrow_counter_clockwise",
        "banknote.fill": "ph_money",
        "bell.badge.fill": "ph_bell_ringing",
        "bell.fill": "ph_bell",
        "building.2.fill": "ph_buildings",
        "building.columns.fill": "ph_bank",
        "calendar": "ph_calendar_blank",
        "calendar.badge.clock": "ph_calendar_dots",
        "calendar.badge.exclamationmark": "ph_calendar_x",
        "camera.fill": "ph_camera",
        "chart.bar.xaxis": "ph_chart_bar",
        "chart.line.uptrend.xyaxis": "ph_chart_line_up",
        "checkmark": "ph_check",
        "checkmark.circle.fill": "ph_check_circle",
        "checkmark.seal.fill": "ph_seal_check",
        "checkmark.square.fill": "ph_check_square",
        "chevron.compact.down": "ph_caret_down",
        "chevron.down": "ph_caret_down",
        "chevron.left": "ph_caret_left",
        "chevron.right": "ph_caret_right",
        "chevron.up": "ph_caret_up",
        "chevron.up.chevron.down": "ph_caret_up_down",
        "circle": "ph_circle",
        "circle.lefthalf.filled": "ph_circle_half",
        "clock.arrow.circlepath": "ph_clock_counter_clockwise",
        "clock.badge.xmark.fill": "ph_clock_countdown",
        "clock.fill": "ph_clock",
        "creditcard.fill": "ph_credit_card",
        "delete.left.fill": "ph_backspace",
        "doc.on.doc": "ph_copy",
        "doc.on.doc.fill": "ph_copy",
        "doc.text": "ph_file_text",
        "doc.text.fill": "ph_file_text",
        "dollarsign.circle.fill": "ph_currency_circle_dollar",
        "door.left.hand.open": "ph_door_open",
        "dot.radiowaves.left.and.right": "ph_broadcast",
        "envelope": "ph_envelope_simple",
        "envelope.badge": "ph_envelope_simple",
        "envelope.fill": "ph_envelope_simple",
        "exclamationmark.circle.fill": "ph_warning_circle",
        "exclamationmark.octagon.fill": "ph_warning_octagon",
        "exclamationmark.triangle.fill": "ph_warning",
        "eye.fill": "ph_eye",
        "eye.slash.fill": "ph_eye_slash",
        "face.smiling.fill": "ph_smiley",
        "figure.2.and.child.holdinghands": "ph_users_three",
        "flashlight.off.fill": "ph_flashlight",
        "flashlight.on.fill": "ph_flashlight",
        "gearshape.fill": "ph_gear",
        "gift.fill": "ph_gift",
        "globe": "ph_globe",
        "hand.raised": "ph_hand_palm",
        "hand.tap.fill": "ph_hand_tap",
        "hourglass": "ph_hourglass",
        "house.fill": "ph_house",
        "icloud.slash": "ph_cloud_slash",
        "info.circle": "ph_info",
        "info.circle.fill": "ph_info",
        "iphone": "ph_device_mobile",
        "key.fill": "ph_key",
        "largecircle.fill.circle": "ph_radio_button",
        "line.3.horizontal.decrease": "ph_funnel",
        "line.3.horizontal.decrease.circle": "ph_funnel",
        "line.3.horizontal.decrease.circle.fill": "ph_funnel",
        "link.badge.plus": "ph_link",
        "list.bullet.circle.fill": "ph_list_bullets",
        "lock.fill": "ph_lock",
        "lock.open.fill": "ph_lock_open",
        "lock.shield": "ph_shield_check",
        "lock.shield.fill": "ph_shield_check",
        "magnifyingglass": "ph_magnifying_glass",
        "map": "ph_map_trifold",
        "mappin.and.ellipse": "ph_map_pin",
        "message": "ph_chat_circle",
        "message.fill": "ph_chat_circle",
        "minus": "ph_minus",
        "minus.circle": "ph_minus_circle",
        "minus.circle.fill": "ph_minus_circle",
        "music.mic": "ph_microphone_stage",
        "music.note": "ph_music_note",
        "nosign": "ph_prohibit",
        "paintpalette.fill": "ph_palette",
        "paperplane.fill": "ph_paper_plane_tilt",
        "party.popper.fill": "ph_confetti",
        "person.2.fill": "ph_users",
        "person.3.fill": "ph_users_three",
        "person.badge.clock.fill": "ph_clock_user",
        "person.crop.circle.badge.questionmark": "ph_user_circle_dashed",
        "person.crop.circle.fill": "ph_user_circle",
        "person.fill": "ph_user",
        "person.fill.checkmark": "ph_user_check",
        "person.wave.2.fill": "ph_hand_waving",
        "plus": "ph_plus",
        "plus.circle.fill": "ph_plus_circle",
        "qrcode": "ph_qr_code",
        "qrcode.viewfinder": "ph_scan",
        "questionmark.bubble": "ph_question",
        "rectangle.portrait.and.arrow.right": "ph_sign_out",
        "rectangle.portrait.and.arrow.right.fill": "ph_sign_out",
        "shippingbox.fill": "ph_package",
        "slider.horizontal.3": "ph_sliders_horizontal",
        "sparkles": "ph_sparkle",
        "speaker.slash.fill": "ph_speaker_slash",
        "speaker.wave.2.fill": "ph_speaker_high",
        "sportscourt.fill": "ph_soccer_ball",
        "square": "ph_square",
        "square.and.arrow.up": "ph_export",
        "square.grid.2x2.fill": "ph_squares_four",
        "square.split.2x1.fill": "ph_columns",
        "storefront.fill": "ph_storefront",
        "tablecells": "ph_table",
        "tag.fill": "ph_tag",
        "testtube.2": "ph_test_tube",
        "theatermasks.fill": "ph_mask_happy",
        "ticket": "ph_ticket",
        "ticket.fill": "ph_ticket",
        "timer": "ph_timer",
        "trash": "ph_trash",
        "tray": "ph_tray",
        "video.slash.fill": "ph_video_camera_slash",
        "wand.and.stars": "ph_magic_wand",
        "wifi.slash": "ph_wifi_slash",
        "xmark": "ph_x",
        "xmark.circle.fill": "ph_x_circle",
        "xmark.octagon.fill": "ph_warning_octagon",
    ]

    /// Los que traen gemelo relleno (`ph_x_fill`): barra de pestañas y estados.
    static let conRelleno: Set<String> = ["ph_bell", "ph_broadcast", "ph_calendar_blank", "ph_cash_register", "ph_chart_bar", "ph_chart_line_up", "ph_check_circle", "ph_heart", "ph_house", "ph_info", "ph_lock", "ph_magnifying_glass", "ph_package", "ph_receipt", "ph_scan", "ph_seal_check", "ph_tag", "ph_ticket", "ph_user", "ph_user_circle", "ph_warning", "ph_warning_circle", "ph_warning_octagon", "ph_x_circle"]

    /// El nombre del activo Phosphor para un símbolo de SF, o `nil` si no hay equivalente.
    static func nombre(sf: String) -> String? { deSF[sf] }

    /// El nombre final: el relleno si se pide y existe.
    static func final(_ ph: String, relleno: Bool) -> String {
        relleno && conRelleno.contains(ph) ? ph + "_fill" : ph
    }
}

/// Un ícono de la familia única. Acepta un nombre `ph_*` o un símbolo de SF que tenga equivalente (si no lo tiene, usa el
/// símbolo del sistema). Crece con la letra del sistema, hasta 1.6 veces. El color lo pone quien lo usa (`foregroundStyle`).
struct IconoBT: View {
    let nombre: String
    let relleno: Bool
    private let tam: CGFloat
    @ScaledMetric private var lado: CGFloat

    init(_ nombre: String, tam: CGFloat = BtTamano.iconoAccion, relleno: Bool = false) {
        self.nombre = nombre
        self.relleno = relleno
        self.tam = tam
        self._lado = ScaledMetric(wrappedValue: tam, relativeTo: .body)
    }

    /// El `ph_*` de un nombre (ya `ph_*` o un símbolo de SF con equivalente); `nil` si no hay.
    static func activoPh(de nombre: String) -> String? {
        if nombre.hasPrefix("ph_") { return nombre }
        return PhMapa.nombre(sf: nombre)
    }

    var body: some View {
        let medida: CGFloat = min(lado, tam * 1.6)
        if let ph = IconoBT.activoPh(de: nombre) {
            Image(PhMapa.final(ph, relleno: relleno || nombre.contains(".fill")))
                .renderingMode(.template)
                .resizable()
                .scaledToFit()
                .frame(width: medida, height: medida)
                .accessibilityHidden(true)
        } else {
            Image(systemName: nombre)
                .font(.system(size: tam * 0.9, weight: .semibold))
                .frame(width: medida, height: medida)
                .accessibilityHidden(true)
        }
    }
}

// MARK: Botón pastilla

/// El relleno y la letra de un botón v2 según su tipo. Un solo principal por pantalla.
enum BtBotonTipo {
    case principal
    case secundario
    case tonal
    case destructivo
}

extension BtColores {
    /// El relleno del botón principal: en Noche, dorado PLANO (el mismo `ink` de `V4Boton`, sin degradado ni brillo); en Marfil,
    /// el negro de marca de siempre (que ya es plano). Un solo dorado en todos los botones (21-12-2026).
    var rellenoPrincipal: AnyShapeStyle {
        oscuro ? AnyShapeStyle(V4Paleta.noche.ink) : AnyShapeStyle(primaryFill)
    }

    /// La letra sobre `rellenoPrincipal`: en Noche, el `onInk` de `V4Boton` (11,5:1 sobre el dorado plano); en Marfil, el
    /// champaña de `V4Boton` (el oro amarillo de antes no era el de los demás botones).
    var letraPrincipal: Color {
        oscuro ? V4Paleta.noche.onInk : V4Paleta.marfil.onInk
    }
}

/// Estilo de pastilla de 52 pt: principal = dorado plano en Noche y negro de marca en Marfil (sin degradado ni brillo), secundario =
/// tarjeta con una línea fina, tonal = superficie 4, destructivo = lavado rojo. Desactivado = contorno apagado con letra apagada (nunca un relleno gris
/// que parezca roto).
struct BtEstiloBoton: ButtonStyle {
    let tipo: BtBotonTipo
    let colores: BtColores
    let habilitado: Bool
    var alto: CGFloat = BtTamano.boton

    func makeBody(configuration: Configuration) -> some View {
        let presionado: Bool = configuration.isPressed
        configuration.label
            .foregroundStyle(letra)
            .padding(.horizontal, BtEspacio.s4)
            .frame(maxWidth: .infinity, minHeight: alto)
            .background(fondo(presionado: presionado), in: Capsule())
            .overlay(Capsule().stroke(contorno, lineWidth: contornoAncho))
            .shadow(color: brillo, radius: presionado ? 4 : 12, x: 0, y: presionado ? 1 : 5)
            .contentShape(Capsule())
            .scaleEffect(presionado ? BtMov.presionEscala : 1)
            .animation(BtMov.standard(BtMov.press), value: presionado)
    }

    private var letra: Color {
        guard habilitado else { return colores.textOff }
        switch tipo {
        case .principal: return colores.letraPrincipal
        case .secundario: return colores.text1
        case .tonal: return colores.text1
        case .destructivo: return colores.danger
        }
    }

    private func fondo(presionado: Bool) -> AnyShapeStyle {
        guard habilitado else { return AnyShapeStyle(Color.clear) }
        switch tipo {
        case .principal:
            return colores.rellenoPrincipal
        case .secundario:
            return AnyShapeStyle(presionado ? colores.surface3 : colores.surface2)
        case .tonal:
            return AnyShapeStyle(presionado ? colores.surface3 : colores.surface4)
        case .destructivo:
            return AnyShapeStyle(colores.dangerWash)
        }
    }

    private var contorno: Color {
        guard habilitado else { return colores.line }
        switch tipo {
        case .principal, .tonal, .destructivo: return Color.clear
        case .secundario: return colores.line
        }
    }

    private var contornoAncho: CGFloat {
        (!habilitado || tipo == .secundario) ? 1 : 0
    }

    /// Sin brillo dorado: los botones son planos (la sombra de los principales en Noche se quitó el 21-12-2026).
    private var brillo: Color { Color.clear }
}

// MARK: Chip

/// Chip de 40 pt del diseño v4: elegido = relleno de tinta con letra champaña; sin elegir = tarjeta con filete.
struct BtChipFondo: ViewModifier {
    @Environment(\.v4Modulo) private var modulo
    let colores: BtColores
    let elegido: Bool

    func body(content: Content) -> some View {
        let c: V4Colores = V4Paleta.de(oscuro: colores.oscuro)
        // Dentro de un módulo, lo elegido lleva su color, igual que los filtros de la pantalla.
        let puesto = pinturaDeFiltro(modulo, c)
        content
            .foregroundStyle(elegido ? puesto.letra : c.tx)
            .background(elegido ? puesto.fondo : AnyShapeStyle(c.card), in: Capsule())
            .overlay(Capsule().stroke(elegido ? Color.clear : c.line2, lineWidth: 1))
    }
}

// MARK: Hoja con tres alturas

/// Las tres alturas de la hoja del mapa y del cobro (SISTEMA-V2 §3.4): reposo ≈ 132, media ≈ 300, alta ≈ 90 %.
enum BtHojaAltura {
    static let reposo: CGFloat = 132
    static let media: CGFloat = 300
    static let altaFraccion: CGFloat = 0.9

    static var detentes: Set<PresentationDetent> {
        [.height(reposo), .height(media), .fraction(altaFraccion)]
    }
}

/// El asa de una hoja: 36 × 4.
struct BtAsaHoja: View {
    @Environment(\.piel) private var piel

    var body: some View {
        Capsule()
            .fill(piel.bt.controlLine.opacity(0.7))
            .frame(width: BtTamano.asaHojaAncho, height: BtTamano.asaHojaAlto)
            .accessibilityHidden(true)
    }
}

// MARK: Cartel de reserva

/// Monograma de la primera letra, al 8 %: lo que se ve cuando un evento no trae imagen (nunca un degradado vacío).
struct BtMonograma: View {
    let texto: String

    var body: some View {
        Text(String(texto.trimmingCharacters(in: .whitespaces).prefix(1)).uppercased())
            .font(Font.custom("ArchivoCondensed-ExtraBold", fixedSize: 160))
            .foregroundStyle(Color.white.opacity(0.08))
            .accessibilityHidden(true)
    }
}

// MARK: Vidrio y pastilla sobre imágenes

/// Un fondo de vidrio para lo que va SOBRE una foto o un cartel (ciudad, lupa, fecha, etiquetas): material fino con el tono
/// de Noche, porque la imagen siempre va oscurecida y estos elementos se ven igual en Noche y en Marfil.
struct BtVidrio<Forma: Shape>: ViewModifier {
    let forma: Forma

    func body(content: Content) -> some View {
        content
            .background(.ultraThinMaterial, in: forma)
            .background(BtTemas.noche.glass.opacity(0.55), in: forma)
            .overlay(forma.stroke(Color.white.opacity(0.14), lineWidth: 1))
    }
}

extension View {
    /// Vidrio en cápsula (pastillas y botones redondos sobre una imagen).
    func btVidrio() -> some View { modifier(BtVidrio(forma: Capsule())) }

    /// Vidrio con esquina redonda (tarjetas pequeñas sobre una imagen).
    func btVidrio(radio: CGFloat) -> some View {
        modifier(BtVidrio(forma: RoundedRectangle(cornerRadius: radio, style: .continuous)))
    }
}

/// La pastilla de acción dibujada, SIN ser un botón: va dentro de un `NavigationLink` o de una tarjeta que ya se toca entera
/// (el héroe de Inicio, la barra de la ficha). Se ve igual que `BotonBT` v2.
struct BtPildora: View {
    @Environment(\.piel) private var piel
    let titulo: String
    var icono: String? = nil
    var tipo: BtBotonTipo = .principal
    var alto: CGFloat = BtTamano.boton
    /// Sobre una foto siempre se usa el tema Noche (el héroe va oscurecido en los dos temas).
    var sobreImagen = false
    var expandida = false

    private var colores: BtColores { sobreImagen ? BtTemas.noche : piel.bt }

    var body: some View {
        HStack(spacing: Esp.s) {
            if let icono { IconoBT(icono, tam: 20) }
            Text(titulo)
                .btRol(BtLetra.bodyStrong)
                .lineLimit(1)
                .minimumScaleFactor(0.8)
        }
        .foregroundStyle(tipo == .principal ? colores.letraPrincipal : colores.text1)
        .padding(.horizontal, BtEspacio.s6)
        .frame(maxWidth: expandida ? .infinity : nil, minHeight: alto)
        .background(fondo, in: Capsule())
        .overlay(Capsule().stroke(tipo == .secundario ? colores.controlLine : Color.clear, lineWidth: 1.5))
        .accessibilityElement(children: .ignore)
    }

    private var fondo: AnyShapeStyle {
        switch tipo {
        case .principal: return colores.rellenoPrincipal
        case .secundario: return AnyShapeStyle(Color.clear)
        case .tonal: return AnyShapeStyle(colores.surface4)
        case .destructivo: return AnyShapeStyle(colores.dangerWash)
        }
    }
}

/// Los puntos de un carrusel: el activo es una pastilla dorada, los demás puntos tenues. Se ven igual en Noche y en Marfil
/// (el control del sistema sigue la apariencia del teléfono, no la de la app).
struct PuntosDePaginaBT: View {
    @Environment(\.piel) private var piel
    let total: Int
    let actual: Int

    var body: some View {
        HStack(spacing: 6) {
            ForEach(0..<max(total, 0), id: \.self) { (i: Int) in
                Capsule()
                    .fill(i == actual ? piel.bt.goldText : piel.bt.text3.opacity(0.45))
                    .frame(width: i == actual ? 18 : 8, height: 8)
            }
        }
        .padding(.horizontal, Esp.s)
        .padding(.vertical, 6)
        .background(piel.bt.surface3, in: Capsule())
    }
}

// MARK: Cartel de reserva (sin imagen)

extension BtMonograma {
    /// Un número estable (0…1) sacado del id del evento: el mismo evento siempre se ve igual y dos eventos no se parecen.
    static func semilla(_ id: String) -> Double {
        var h: UInt32 = 5381
        for e in id.unicodeScalars { h = (h &* 33) &+ e.value }
        return Double(h % 1000) / 1000
    }
}

/// El fondo de un cartel sin imagen: superficie oscura con un resplandor dorado que cambia de lugar por evento y la inicial
/// del título al 8 %. Nunca un degradado vacío ni un ícono de categoría.
struct BtCartelReserva: View {
    let id: String
    let titulo: String

    var body: some View {
        let s: Double = BtMonograma.semilla(id)
        let n = BtTemas.noche
        ZStack {
            LinearGradient(colors: [n.surface3, n.surface1], startPoint: .top, endPoint: .bottom)
            RadialGradient(
                colors: [n.gold.opacity(0.26), n.gold.opacity(0)],
                center: UnitPoint(x: 0.15 + 0.7 * s, y: 0.18 + 0.25 * (1 - s)),
                startRadius: 4, endRadius: 260
            )
            BtMonograma(texto: titulo.isEmpty ? id : titulo)
                .offset(x: 18 * (s - 0.5), y: 10)
        }
        .accessibilityHidden(true)
    }
}
