import SwiftUI
import UIKit

// Piezas compartidas por las cuatro pestañas del admin. Todo lee los colores de la piel
// (`@Environment(\.piel)`): la interfaz ya viene con `.conPiel(.admin)` desde fuera.

// MARK: Colores por tono

extension AdminTono {
    /// El color de la piel para este tono. Lo neutro va en la tinta suave.
    func color(_ piel: Piel) -> Color {
        switch self {
        case .exito: return piel.exito
        case .aviso: return piel.aviso
        case .peligro: return piel.peligro
        case .neutro: return piel.tintaSuave
        }
    }

    /// Color de módulo para los cuadros de ícono (nunca gris).
    var colorModulo: Color {
        switch self {
        case .exito: return ColorModulo.verde
        case .aviso: return ColorModulo.ambar
        case .peligro: return ColorModulo.coral
        case .neutro: return ColorModulo.azul
        }
    }
}

// MARK: Colores legibles (solo de la piel)

enum AdminColores {

    /// Mezcla `base` con `otro` (0 = base, 1 = otro). Los colores de la piel son fijos, así que se pueden leer.
    static func mezclar(_ base: Color, con otro: Color, _ cuanto: Double) -> Color {
        var r1: CGFloat = 0
        var g1: CGFloat = 0
        var b1: CGFloat = 0
        var a1: CGFloat = 0
        var r2: CGFloat = 0
        var g2: CGFloat = 0
        var b2: CGFloat = 0
        var a2: CGFloat = 0
        let primero = UIColor(base)
        let segundo = UIColor(otro)
        guard primero.getRed(&r1, green: &g1, blue: &b1, alpha: &a1),
              segundo.getRed(&r2, green: &g2, blue: &b2, alpha: &a2) else { return base }
        let t = CGFloat(min(max(cuanto, 0), 1))
        return Color(
            .sRGB,
            red: Double(r1 + (r2 - r1) * t),
            green: Double(g1 + (g2 - g1) * t),
            blue: Double(b1 + (b2 - b1) * t),
            opacity: 1)
    }

    /// El color del TEXTO de algo teñido con `color` (píldora al 14 %, flecha de variación): más oscuro en la piel
    /// clara y más claro en la oscura o sobre una tarjeta negra, para llegar a 4.5:1. El verde de la piel clara
    /// pelón daba 2.6:1 sobre su propio tinte. Todo sale de colores de la piel (nada fijo).
    static func textoSobreTinte(_ color: Color, piel: Piel, sobreOscuro: Bool = false) -> Color {
        if piel.oscura || sobreOscuro { return mezclar(color, con: piel.sobreDestacado, 0.30) }
        return mezclar(color, con: piel.tinta, 0.45)
    }
}

extension AdminColores {

    /// El color de la píldora de un estado. «Agotado» va con el dorado de la marca y no con el verde de «va bien»
    /// (ADM-R4-08 y ADM-R3-10); todo lo demás, con el color de su tono.
    static func colorDeEstado(texto: String, tono: AdminTono, piel: Piel) -> Color {
        if AdminZonaAgotada.esTextoDeAgotado(texto) { return piel.doradoSobreDestacado }
        return tono.color(piel)
    }
}

extension Piel {
    /// El dorado de la marca sobre una tarjeta «destacada»: en la piel clara es la letra del acento; en la oscura,
    /// el acento mismo. Así no hay un dorado fijo en las pantallas del admin.
    var doradoSobreDestacado: Color { oscura ? acento : sobreAcento }

    /// Relleno de lo seleccionado en chips y segmentados (ADM-06): negro en la piel clara; tan en la oscura, donde el
    /// «destacado» marrón contra el fondo solo daba 1,3:1 (el mínimo de un componente de interfaz es 3:1).
    var seleccionRelleno: Color { Color(hex: hex.seleccionRelleno) }
    /// La letra de lo seleccionado, oscura sobre el tan y clara sobre el negro.
    var seleccionTexto: Color { Color(hex: hex.seleccionTexto) }
}

/// Píldora con el estado de algo («En venta», «Completada»): texto de 12 pt con contraste de 4.5:1.
struct AdminEtiquetita: View {
    @Environment(\.piel) private var piel
    let texto: String
    let color: Color
    /// Va dentro de una tarjeta negra (aunque la piel sea clara): tinte más fuerte y texto claro.
    var sobreOscuro = false
    /// Renglones que puede ocupar un estado largo («Cobrado sin boleto, por reembolsar»).
    var lineas = 1

    var body: some View {
        Text(texto)
            .font(Tipografia.texto(12, .bold))
            .foregroundStyle(AdminColores.textoSobreTinte(color, piel: piel, sobreOscuro: sobreOscuro))
            .lineLimit(lineas)
            .multilineTextAlignment(.leading)
            .fixedSize(horizontal: false, vertical: lineas > 1)
            .padding(.horizontal, 10)
            .padding(.vertical, 4)
            .background(color.opacity(sobreOscuro ? 0.30 : 0.14), in: Capsule())
    }
}

// MARK: Carga con los cuatro estados

/// Pinta una pantalla según su estado: cargando, error (con «Sin señal» aparte), sin permiso o contenido.
/// Si ya había datos y el refresco falló, los datos se quedan y arriba sale un aviso.
struct AdminCargaView<Valor, Contenido: View>: View {
    let pantalla: AdminPantallaEstado<Valor>
    var textoCargando = "Cargando…"
    var detalleSinPermiso = "Tu rol no puede ver esta información. Si la necesitas, pídesela a un administrador."
    var reintentar: (() -> Void)? = nil
    @ViewBuilder var contenido: (Valor) -> Contenido

    var body: some View {
        if pantalla.sinPermiso {
            AdminSinPermisoView(detalle: detalleSinPermiso)
        } else if pantalla.sesionVencida {
            AdminSesionVencidaView()
        } else {
            cuerpo
        }
    }

    @ViewBuilder private var cuerpo: some View {
        switch pantalla.estado {
        case .inicial, .cargando:
            EstadoCargandoView(texto: textoCargando)
        case .fallo(let mensaje, let sinSenal):
            EstadoErrorView(mensaje: mensaje, sinSenal: sinSenal, reintentar: reintentar)
        case .listo(let valor):
            VStack(alignment: .leading, spacing: 12) {
                if let aviso = pantalla.aviso {
                    BannerAviso(texto: "No se pudo actualizar. \(aviso)", tipo: .aviso)
                    // Lo que se ve es lo último que llegó: el aviso siempre trae su salida (los estados de la ronda 8).
                    if let reintentar {
                        BotonTexto(titulo: "Reintentar", accion: reintentar)
                    }
                }
                contenido(valor)
            }
        }
    }
}

/// El rol no puede ver esta pantalla (403): se explica en palabras, sin código de error.
struct AdminSinPermisoView: View {
    var detalle = "Tu rol no puede ver esta información. Si la necesitas, pídesela a un administrador."

    var body: some View {
        EstadoVacioView(
            icono: "lock.fill",
            titulo: "Sin permiso para ver esto",
            detalle: detalle,
            color: ColorModulo.ambar)
    }
}

/// La sesión venció (401): se dice con palabras. La app ya está cerrando la sesión y regresa a «Entrar» con su aviso;
/// aquí no hay botón porque la salida no es de esta pantalla.
struct AdminSesionVencidaView: View {
    var body: some View {
        EstadoVacioView(
            icono: "lock.fill",
            titulo: AdminErrores.tituloSesionVencida,
            detalle: AdminErrores.detalleSesionVencida,
            color: ColorModulo.ambar)
    }
}

// MARK: Encabezado de las pestañas con barra

struct AdminTituloBarra: ViewModifier {
    @Environment(\.piel) private var piel
    let titulo: String
    /// En el centro (hojas con botones a los lados, como «Filtros») o a la izquierda (las pestañas del admin).
    var centrado = false
    /// El título lo dibuja otra pieza (la pantalla va dentro de otra que ya trae su encabezado): aquí solo se quita la barra.
    var fueraDeLaBarra = false

    private var texto: some View {
        Text(titulo.uppercased())
            .font(Tipografia.titulo(26))
            .foregroundStyle(piel.tinta)
            .lineLimit(1)
            .minimumScaleFactor(0.7)
            // El título de la barra no crece más que la barra con la letra del sistema.
            .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
            .accessibilityAddTraits(.isHeader)
    }

    /// Un solo sistema de títulos (ADM-12): a la izquierda, en mayúsculas y en la letra de la marca, igual que «Hoy» y que
    /// «Perfil». Solo las hojas con botones a los lados lo llevan al centro.
    private var lugar: ToolbarItemPlacement {
        centrado ? ToolbarItemPlacement.principal : ToolbarItemPlacement.topBarLeading
    }

    @ViewBuilder private var tituloEnBarra: some View {
        if centrado {
            texto
        } else {
            // Su ancho entero: con un texto que puede encogerse la barra lo dejaba en un círculo («EV…»).
            texto.fixedSize(horizontal: true, vertical: false)
        }
    }

    @ViewBuilder
    func body(content: Content) -> some View {
        if fueraDeLaBarra {
            content.toolbar(.hidden, for: .navigationBar)
        } else {
            barraConTitulo(content)
        }
    }

    private func barraConTitulo(_ content: Content) -> some View {
        content
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                // En iOS 26 cada elemento de la barra se dibuja en una burbuja de vidrio del tamaño de un botón: con un
                // título de texto la dejaba recortada («VENTO», «RDENE» en las capturas, aun con el ancho completo).
                // Un título no es un botón: se le quita la burbuja.
                if #available(iOS 26.0, *) {
                    // Sin la burbuja el título queda ≈ 9 pt a la izquierda de la búsqueda y de las tarjetas (ADM-R3-07): la
                    // sangría lo alinea con el margen de 16 de la pantalla. En el centro (hojas) no lleva sangría.
                    ToolbarItem(placement: lugar) {
                        tituloEnBarra.padding(.leading, centrado ? 0 : AdminTituloR7.sangriaEnIOS26)
                    }
                    .sharedBackgroundVisibility(.hidden)
                } else {
                    ToolbarItem(placement: lugar) { tituloEnBarra }
                }
            }
            .toolbarBackground(piel.fondo, for: .navigationBar)
            .toolbarBackground(.visible, for: .navigationBar)
    }
}

extension View {
    /// Título de pantalla con la letra de la marca, en la barra superior (a la izquierda; `centrado` para las hojas).
    func adminTituloBarra(_ titulo: String, centrado: Bool = false, fueraDeLaBarra: Bool = false) -> some View {
        modifier(AdminTituloBarra(titulo: titulo, centrado: centrado, fueraDeLaBarra: fueraDeLaBarra))
    }
}

struct AdminSeccionTitulo: View {
    @Environment(\.piel) private var piel
    let titulo: String

    var body: some View {
        Text(titulo)
            .font(Tipografia.texto(18, .bold))
            .foregroundStyle(piel.tinta)
            .accessibilityAddTraits(.isHeader)
    }
}

// MARK: Chips

/// Botón de selección en forma de píldora (periodo, estado de orden, próximos/anteriores).
struct AdminChip: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    let titulo: String
    let activo: Bool
    var expandir = false
    /// `true` en una fila de chips de igual ancho (el selector de periodo de Hoy): con letra grande uno puede llevar dos
    /// renglones y otro uno, y todos deben medir lo mismo (ADM-R7-06). Quien lo use pone `.fixedSize(horizontal: false,
    /// vertical: true)` a la fila.
    var igualarAlto = false
    let accion: () -> Void

    var body: some View {
        Button(action: accion) {
            Text(titulo)
                .font(Tipografia.texto(14, activo ? .bold : .medium))
                .foregroundStyle(activo ? piel.seleccionTexto : piel.tinta)
                .lineLimit(Adaptable.esLetraGrande(tamanoLetra) ? 2 : 1)
                .multilineTextAlignment(.center)
                .padding(.horizontal, Esp.m)
                .padding(.vertical, Esp.mini)
                .frame(
                    maxWidth: expandir ? CGFloat.infinity : nil,
                    minHeight: 44,
                    maxHeight: igualarAlto ? CGFloat.infinity : nil)
                .background(activo ? piel.seleccionRelleno : piel.superficie, in: Capsule())
                .overlay(Capsule().stroke(activo ? piel.seleccionRelleno : piel.borde, lineWidth: activo ? 2 : 1))
                .contentShape(Capsule())
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityAddTraits(activo ? AccessibilityTraits.isSelected : AccessibilityTraits())
    }
}

// MARK: Segmentado de secciones (ADM-14)

/// Una opción del segmentado: `id` estable para las pruebas de interfaz («admin-seccion-zonas»).
struct AdminOpcionSegmento: Identifiable, Equatable {
    let id: String
    let titulo: String
}

/// Segmentado de iguales: todas las opciones a la vista, ninguna recortada ni escondida detrás de un desplazamiento.
/// Con letra grande pasa a una rejilla de dos columnas (cada texto cabe completo). La opción activa lleva el relleno de
/// selección con contraste de 3:1 también en la piel oscura (ADM-06).
struct AdminSegmentado: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    let opciones: [AdminOpcionSegmento]
    let activo: Int
    let accion: (Int) -> Void

    private func celda(_ indice: Int, _ opcion: AdminOpcionSegmento, enRejilla: Bool) -> some View {
        let elegido: Bool = indice == activo
        return Button {
            accion(indice)
        } label: {
            Text(opcion.titulo)
                .font(Tipografia.texto(14, elegido ? .bold : .medium))
                .foregroundStyle(elegido ? piel.seleccionTexto : piel.tinta)
                .lineLimit(1)
                .minimumScaleFactor(0.8)
                .multilineTextAlignment(.center)
                .padding(.horizontal, Esp.s)
                .frame(maxWidth: .infinity, minHeight: 44)
                .background(elegido ? piel.seleccionRelleno : piel.superficie, in: Capsule())
                .overlay(
                    Capsule().stroke(elegido ? piel.seleccionRelleno : piel.borde, lineWidth: elegido ? 2 : 1)
                )
                .contentShape(Capsule())
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityIdentifier("admin-seccion-" + opcion.id)
        .accessibilityAddTraits(elegido ? AccessibilityTraits.isSelected : AccessibilityTraits())
    }

    var body: some View {
        if Adaptable.esLetraGrande(tamanoLetra) {
            LazyVGrid(
                columns: [GridItem(.flexible(), spacing: 8), GridItem(.flexible(), spacing: 8)], spacing: 8
            ) {
                ForEach(Array(opciones.enumerated()), id: \.element.id) { (indice: Int, opcion: AdminOpcionSegmento) in
                    celda(indice, opcion, enRejilla: true)
                }
            }
        } else {
            HStack(spacing: 6) {
                ForEach(Array(opciones.enumerated()), id: \.element.id) { (indice: Int, opcion: AdminOpcionSegmento) in
                    celda(indice, opcion, enRejilla: false)
                }
            }
        }
    }
}

// MARK: Hojas (ADM-13)

private struct AdminHoja: ViewModifier {
    @Environment(\.piel) private var piel
    /// `false` cuando la ficha va incrustada en un panel (iPad) y no en una hoja: sin filo ni tamaño de hoja.
    let esHoja: Bool

    /// En la piel oscura la hoja es un poco más clara que el fondo y lleva un filo arriba: sobre el velo del fondo
    /// (#0d0d0d) una hoja del mismo color casi no se separaba.
    private var fondoHoja: Color {
        (esHoja && piel.oscura) ? AdminColores.mezclar(piel.fondo, con: piel.sobreDestacado, 0.07) : piel.fondo
    }

    func body(content: Content) -> some View {
        content
            .background(fondoHoja.ignoresSafeArea())
            .overlay(alignment: .top) {
                if esHoja && piel.oscura {
                    Rectangle()
                        .fill(piel.tintaSuave.opacity(0.4))
                        .frame(height: 1)
                        .allowsHitTesting(false)
                        .accessibilityHidden(true)
                }
            }
            // Siempre alta: a media altura la hoja cortaba el contenido y en iPad quedaba en el 30 % de la pantalla.
            .presentationDetents([.large])
            .presentationDragIndicator(.visible)
            // En iPad la hoja toma el tamaño de página (alta) en lugar de una tarjeta corta que cortaba el contenido
            // (ADM-R3-08 y ADM-R3-11).
            .conTamanoDePagina()
    }
}

private extension View {
    /// `presentationSizing(.page)` existe desde iOS 18; en iOS 17 la hoja queda como siempre.
    @ViewBuilder func conTamanoDePagina() -> some View {
        if #available(iOS 18.0, *) {
            self.presentationSizing(.page)
        } else {
            self
        }
    }
}

extension View {
    /// Fondo, filo y tamaño de las hojas del admin (evento, orden, filtros).
    func adminHoja(esHoja: Bool = true) -> some View {
        modifier(AdminHoja(esHoja: esHoja))
    }
}

// MARK: Barra de avance

/// Barra de avance con una marca opcional para lo que «debería ir» por la fecha.
struct AdminBarraAvance: View {
    @Environment(\.piel) private var piel
    let avance: Double
    var esperado: Double? = nil
    let color: Color
    var alto: CGFloat = 8

    var body: some View {
        GeometryReader { geo in
            ZStack(alignment: .leading) {
                Capsule().fill(piel.borde)
                Capsule()
                    .fill(color)
                    .frame(width: anchoRelleno(total: geo.size.width))
                // La raya de «lo que debería ir» solo se dibuja si dice algo (en 0 % era una raya sin información) y lleva un
                // contorno del color contrario: se ve sobre el relleno, sobre la pista y sobre la tarjeta (ADM-R6-02).
                if let esperado, AdminRayaR8.seDibuja(esperado: esperado) {
                    raya(esperado: esperado, ancho: geo.size.width)
                }
            }
            .frame(width: geo.size.width, height: geo.size.height)
        }
        .frame(height: alto + 6)
        .accessibilityHidden(true)
    }

    /// La raya: 2 pt de negro o blanco con 1 pt de contorno por lado, 2 pt más alta que la barra por arriba y por abajo.
    private func raya(esperado: Double, ancho: CGFloat) -> some View {
        let colores = AdminRayaR8.colores(
            relleno: color.hexSRGB ?? piel.hex.acento, pista: piel.hex.borde, superficie: piel.hex.superficie)
        let centro: CGFloat = AdminRayaR8.centroX(esperado: esperado, ancho: ancho)
        return ZStack {
            Rectangle()
                .fill(Color(hex: colores.contorno))
                .frame(width: AdminRayaR8.grosorTotal, height: alto + 6)
            Rectangle()
                .fill(Color(hex: colores.linea))
                .frame(width: AdminRayaR8.grosorLinea, height: alto + 4)
        }
        .offset(x: centro - AdminRayaR8.grosorTotal / 2)
    }

    private func anchoRelleno(total: CGFloat) -> CGFloat {
        let fraccion = CGFloat(min(max(avance, 0), 1))
        if fraccion <= 0 { return 0 }
        return max(alto, total * fraccion)
    }
}

// MARK: Variación contra el periodo anterior

/// Flecha y porcentaje contra el periodo anterior. No depende solo del color: lleva flecha y texto.
struct AdminVariacionView: View {
    @Environment(\.piel) private var piel
    let kpi: AdminKpi
    let comparacion: String
    /// Lo que se dice cuando no hay con qué comparar.
    var sinReferencia = "Sin periodo anterior con qué comparar"
    /// Sobre la tarjeta oscura el gris neutro cambia a un tono claro.
    var sobreOscuro = false

    private var color: Color {
        if kpi.tendencia == .sube || kpi.tendencia == .baja {
            return AdminColores.textoSobreTinte(kpi.tono.color(piel), piel: piel, sobreOscuro: sobreOscuro)
        }
        return sobreOscuro ? piel.sobreDestacado.opacity(0.75) : piel.tintaSuave
    }

    private var icono: String {
        switch kpi.tendencia {
        case .sube: return "arrow.up.right"
        case .baja: return "arrow.down.right"
        case .igual, .sinReferencia: return "minus"
        }
    }

    private var texto: String {
        switch kpi.tendencia {
        case .sube, .baja:
            return "\(kpi.variacionTexto ?? "") \(comparacion)"
        case .igual:
            return "Igual \(comparacion)"
        case .sinReferencia:
            return sinReferencia
        }
    }

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 4) {
            Image(systemName: icono)
                .font(.system(size: 11, weight: .bold))
                .foregroundStyle(color)
            Text(texto)
                .font(Tipografia.texto(12, .semibold))
                .foregroundStyle(color)
                .multilineTextAlignment(.leading)
                // «129 % vs. ayer a esta hora» se lee entera, en los renglones que necesite (nada de «…»).
                .fixedSize(horizontal: false, vertical: true)
        }
        .accessibilityElement(children: .combine)
    }
}

// MARK: Tarjeta de indicador

struct AdminKpiTile: View {
    @Environment(\.piel) private var piel
    let icono: String
    let color: Color
    let titulo: String
    let valor: String
    let kpi: AdminKpi
    let comparacion: String
    var sinReferencia = "Sin periodo anterior con qué comparar"
    /// `false` cuando la pantalla dice una sola vez que no hay con qué comparar (debajo de la rejilla).
    var mostrarSinReferencia = true
    /// Si trae acción, la cifra se toca y lleva a su lista.
    var accion: (() -> Void)? = nil
    /// `false` en la tarjeta que va SOLA en su fila: estirarla la dejaba vacía de un 40 a un 55 % (ADM-R6-08).
    var estirar = true

    var body: some View {
        if let accion {
            Button(action: accion) { tarjetaDeCifra }
                .buttonStyle(EstiloPresionado())
                .accessibilityHint("Abre las órdenes de esta cifra")
        } else {
            tarjetaDeCifra
        }
    }

    private var textoTitulo: some View {
        Text(titulo)
            .font(Tipografia.texto(13, .semibold))
            .foregroundStyle(piel.tintaSuave)
    }

    private var chevron: some View {
        Image(systemName: "chevron.right")
            .font(.system(size: 11, weight: .bold))
            .foregroundStyle(piel.tintaSuave)
            .accessibilityHidden(true)
    }

    /// Ícono, título y flecha. Si el título cabe en un renglón junto al ícono, todo va en una fila; si no (teléfono acostado,
    /// «Pagos aprobados» y «Ticket promedio»), el título baja entero debajo del ícono y la flecha, sin «…» (ADM-R3-06).
    private var encabezado: some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 8) {
                IconoCuadro(sistema: icono, color: color, lado: 28)
                textoTitulo
                    .lineLimit(1)
                    .fixedSize(horizontal: true, vertical: false)
                if accion != nil {
                    Spacer(minLength: 0)
                    chevron
                }
            }
            VStack(alignment: .leading, spacing: 6) {
                HStack(spacing: 8) {
                    IconoCuadro(sistema: icono, color: color, lado: 28)
                    Spacer(minLength: 0)
                    if accion != nil { chevron }
                }
                textoTitulo
                    .multilineTextAlignment(.leading)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }

    private var tarjetaDeCifra: some View {
        VStack(alignment: .leading, spacing: 8) {
            encabezado
            Text(valor)
                .font(Tipografia.cifra(24))
                .foregroundStyle(piel.tinta)
                .lineLimit(1)
                .minimumScaleFactor(0.6)
            // El renglón de «vs. ayer» solo existe si hay dato (ADM-R5-04): sin él la tarjeta se compacta, en vez de
            // reservar 108 pt y quedar medio vacía.
            if AdminKpiR7.muestraVariacion(tendencia: kpi.tendencia, mostrarSinReferencia: mostrarSinReferencia) {
                AdminVariacionView(kpi: kpi, comparacion: comparacion, sinReferencia: sinReferencia)
            }
        }
        // Las tarjetas de una misma fila miden lo mismo (la más alta manda) sin reservar un alto fijo; la que va sola mide lo suyo.
        .frame(maxHeight: estirar ? CGFloat.infinity : nil, alignment: .topLeading)
        .tarjeta(piel, relleno: 14)
        .contentShape(RoundedRectangle(cornerRadius: Radio.tarjeta, style: .continuous))
        .accessibilityElement(children: .combine)
    }
}

// MARK: Renglón de dato (título a la izquierda, valor a la derecha)

struct AdminFilaDato: View {
    @Environment(\.piel) private var piel
    let titulo: String
    let valor: String
    var destacado = false

    private var textoTitulo: some View {
        Text(titulo)
            .font(Tipografia.texto(15))
            .foregroundStyle(piel.tintaSuave)
    }

    private func textoValor(alineacion: TextAlignment) -> some View {
        Text(valor)
            .font(destacado ? Tipografia.cifra(18) : Tipografia.texto(15, .semibold))
            .foregroundStyle(piel.tinta)
            .multilineTextAlignment(alineacion)
            .tnum()
    }

    /// Título y valor en un renglón; con letra grande o poco ancho, uno debajo del otro (nada se corta ni se encima).
    var body: some View {
        ViewThatFits(in: .horizontal) {
            HStack(alignment: .firstTextBaseline, spacing: Esp.s) {
                textoTitulo
                Spacer(minLength: Esp.s)
                textoValor(alineacion: .trailing)
            }
            VStack(alignment: .leading, spacing: Esp.mini) {
                textoTitulo
                textoValor(alineacion: .leading)
            }
        }
        .padding(.vertical, Esp.mini / 2)
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
    }
}

/// Dato corto para las rejillas del detalle de un evento.
struct AdminMiniDato: View {
    @Environment(\.piel) private var piel
    let titulo: String
    let valor: String
    let color: Color

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(titulo)
                .font(Tipografia.texto(13, .semibold))
                .foregroundStyle(piel.tintaSuave)
            Text(valor)
                .font(Tipografia.cifra(22))
                .foregroundStyle(color)
                .lineLimit(1)
                .minimumScaleFactor(0.6)
        }
        .renglonPlano()
        .accessibilityElement(children: .combine)
    }
}

// MARK: Botón de cerrar para las hojas

struct AdminBotonCerrar: View {
    @Environment(\.dismiss) private var cerrar
    @Environment(\.piel) private var piel

    var body: some View {
        Button {
            cerrar()
        } label: {
            Image(systemName: "xmark.circle.fill")
                .font(.system(size: 28))
                .foregroundStyle(piel.tintaSuave)
                .frame(width: 44, height: 44)
                .contentShape(Rectangle())
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityLabel("Cerrar")
    }
}

// MARK: Indicador «En vivo»

struct AdminIndicadorVivo: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    let texto: String
    let color: Color

    /// La letra va en la versión OSCURA del color (en la piel clara) o CLARA (en la oscura), como el resto de las píldoras
    /// teñidas: el verde pelón sobre su propio tinte daba 2.64:1 (ADM-R5-02). Ahora ≥ 4.5:1 en las dos pieles.
    private var colorDeLetra: Color {
        AdminColores.textoSobreTinte(color, piel: piel)
    }

    var body: some View {
        HStack(spacing: 6) {
            Circle().fill(colorDeLetra).frame(width: 8, height: 8)
            Text(texto)
                .font(Tipografia.texto(12, .semibold).monospacedDigit())
                .foregroundStyle(colorDeLetra)
                // Con letra grande «En vivo · 10:59 a. m.» pasa a dos renglones en vez de cortarse con «…» (ADM-R7-06).
                .lineLimit(Adaptable.esLetraGrande(tamanoLetra) ? 2 : 1)
                .multilineTextAlignment(.leading)
                .fixedSize(horizontal: false, vertical: true)
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 6)
        .background(color.opacity(AdminPaletaR7.opacidadDeTinte), in: Capsule())
        .accessibilityElement(children: .combine)
    }
}
