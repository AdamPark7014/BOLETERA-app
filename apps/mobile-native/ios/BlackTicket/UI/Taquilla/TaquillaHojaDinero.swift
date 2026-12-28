import SwiftUI
import UIKit

// Piezas de las hojas de dinero de la taquilla (Otro monto, Cobro mixto, Retirar efectivo, Cerrar caja). Salen del
// acomodo de «Abrir caja» (el que sí se veía bien en las capturas): el teclado COMPLETO a la vista, sin desplazar, y el
// botón de abajo como inset real de la hoja. Las reglas de reparto están en `TaquillaMedidaHoja` (Data/TaquillaRonda5).

/// Identificador del bloque de campos (nota, PIN, referencia): al abrirse el teclado del sistema la hoja se desplaza hasta
/// él, así el campo que se escribe y el botón de abajo quedan a la vista (TQ5-03, TQ5-04). Fuera del tipo genérico porque
/// un tipo genérico no puede tener propiedades estáticas guardadas.
private let idCamposHojaDinero: String = "taquilla.hoja.campos"

// MARK: Medidas

/// Alto que ocupa el encabezado (título, importes) de una hoja de dinero.
private struct AltoEncabezadoDineroClave: PreferenceKey {
    static let defaultValue: CGFloat = 0

    static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) {
        value = max(value, nextValue())
    }
}

/// Alto que ocupan los campos de debajo del teclado (PIN, nota, referencia).
private struct AltoCamposDineroClave: PreferenceKey {
    static let defaultValue: CGFloat = 0

    static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) {
        value = max(value, nextValue())
    }
}

// MARK: Hoja de dinero

/// Cuerpo de una hoja de dinero: encabezado (lo que se escribe), teclado completo y, debajo, los campos.
///
/// - De pie: una columna; el teclado se estira con el alto que sobra y no se desplaza nada.
/// - Acostado o ventana ancha (iPad): a la izquierda el encabezado y los campos, a la derecha el teclado.
/// - Si ni las 4 filas mínimas caben (letra muy grande, teléfono chico): la hoja se desplaza con la barra a la vista; el
///   teclado va justo debajo del importe y los campos debajo.
///
/// La barra de abajo (botón de confirmar) va FUERA, como `safeAreaInset` de quien usa la hoja: el alto que se mide aquí ya
/// no la incluye, así que nunca tapa el teclado ni el campo del PIN. El encabezado recibe `compacto` para escribirse más
/// corto cuando el cuerpo es bajo.
@MainActor
struct TaquillaHojaDinero<Encabezado: View, Campos: View, Alterno: View>: View {
    @Environment(\.piel) private var piel
    @Environment(\.verticalSizeClass) private var claseVertical

    @Binding var texto: String
    /// `false` cuando en lugar del teclado va `alterno` (el conteo por billetes y monedas): la hoja se desplaza.
    let tecladoVisible: Bool
    /// `false` si no hay campos debajo del teclado.
    let conCampos: Bool
    let encabezado: (Bool) -> Encabezado
    let campos: () -> Campos
    let alterno: () -> Alterno

    @State private var altoEncabezado: CGFloat = 0
    @State private var altoCampos: CGFloat = 0
    /// El mayor alto que ha tenido la hoja. El teclado del sistema (al escribir el PIN o la nota) solo la achica: con este
    /// valor el acomodo no cambia y el campo no pierde el foco al abrirse el teclado. Si cambia el ancho (se giró el
    /// equipo) se vuelve a medir.
    @State private var altoMaximo: CGFloat = 0

    init(
        texto: Binding<String>,
        tecladoVisible: Bool = true,
        conCampos: Bool = true,
        @ViewBuilder encabezado: @escaping (Bool) -> Encabezado,
        @ViewBuilder campos: @escaping () -> Campos,
        @ViewBuilder alterno: @escaping () -> Alterno
    ) {
        self._texto = texto
        self.tecladoVisible = tecladoVisible
        self.conCampos = conCampos
        self.encabezado = encabezado
        self.campos = campos
        self.alterno = alterno
    }

    private var margen: CGFloat { return CGFloat(TaquillaMedidaHoja.margen) }
    private var separacion: CGFloat { return CGFloat(TaquillaMedidaHoja.separacion) }

    var body: some View {
        GeometryReader { (geo: GeometryProxy) in
            // El reparto se calcula con el alto sin el teclado del sistema (el mayor visto), no con el del momento.
            let altoEstable: CGFloat = max(altoMaximo, geo.size.height)
            let compacto: Bool = TaquillaMedidaHoja.encabezadoCompacto(
                alto: Double(altoEstable),
                apaisado: claseVertical == .compact
            )
            let acomodo: TaquillaMedidaHoja.Acomodo = TaquillaMedidaHoja.acomodo(
                ancho: Double(geo.size.width),
                alto: Double(altoEstable),
                altoEncabezado: Double(altoEncabezado),
                altoCampos: conCampos ? Double(altoCampos) : 0,
                tecladoVisible: tecladoVisible
            )
            cuerpo(acomodo: acomodo, compacto: compacto, alto: geo.size.height)
                .frame(width: geo.size.width, height: geo.size.height, alignment: .top)
                .onChange(of: geo.size.height, initial: true) { (_: CGFloat, nuevo: CGFloat) in
                    if nuevo > altoMaximo { altoMaximo = nuevo }
                }
                .onChange(of: geo.size.width) { (_: CGFloat, _: CGFloat) in
                    altoMaximo = geo.size.height
                }
        }
        .background(piel.fondo.ignoresSafeArea())
        // Las teclas y la letra de la hoja no crecen más de 1.3 veces con la letra del sistema: más y no cabría el teclado.
        .letraAcotada()
        .onPreferenceChange(AltoEncabezadoDineroClave.self) { (alto: CGFloat) in
            if abs(alto - altoEncabezado) > 0.5 { altoEncabezado = alto }
        }
        .onPreferenceChange(AltoCamposDineroClave.self) { (alto: CGFloat) in
            if abs(alto - altoCampos) > 0.5 { altoCampos = alto }
        }
    }

    // MARK: Acomodos

    /// Dos acomodos con una estructura que no cambia entre sí: la columna de pie y los dos paneles. Que `columna` sirva
    /// para «cabe» y para «se desplaza» (solo cambia el alto de la tecla) evita que un campo (PIN, nota) se recree y pierda
    /// el foco cuando el reparto cambia.
    @ViewBuilder
    private func cuerpo(acomodo: TaquillaMedidaHoja.Acomodo, compacto: Bool, alto: CGFloat) -> some View {
        if acomodo.enPaneles {
            paneles(tecla: CGFloat(acomodo.tecla), compacto: compacto, alto: alto)
        } else {
            columna(tecla: CGFloat(acomodo.tecla), compacto: compacto)
        }
    }

    /// Cuando se abre el teclado del sistema (se tocó la nota, el PIN o la referencia) la hoja baja hasta los campos: el
    /// campo enfocado y el botón de abajo quedan a la vista. Se espera un momento a que el teclado termine de subir.
    private func bajarALosCampos(_ proxy: ScrollViewProxy) {
        if !conCampos { return }
        Task { @MainActor in
            try? await Task.sleep(nanoseconds: 180_000_000)
            withAnimation(.easeOut(duration: 0.25)) {
                proxy.scrollTo(idCamposHojaDinero, anchor: .bottom)
            }
        }
    }

    /// De pie: encabezado, teclado con el alto que sobra y campos. Cuando todo cabe (`columna`) no hay nada que desplazar;
    /// cuando no (`desplazable`, teclas al mínimo) la hoja se desplaza con la barra de desplazamiento a la vista y el
    /// teclado justo debajo del importe. Con el teclado del sistema abierto, el campo enfocado queda a la vista.
    private func columna(tecla: CGFloat, compacto: Bool) -> some View {
        ScrollViewReader { (proxy: ScrollViewProxy) in
            ScrollView {
                VStack(spacing: separacion) {
                    encabezadoMedido(compacto: compacto)
                    if tecladoVisible {
                        TaquillaTeclado(texto: $texto, alturaTecla: tecla)
                    } else {
                        alterno()
                    }
                    if conCampos {
                        camposMedidos
                    }
                }
                .padding(margen)
                .columnaCentrada(maximo: MedidasEquipo.perfilMax)
            }
            .scrollIndicators(.visible)
            .scrollBounceBehavior(.basedOnSize)
            .scrollDismissesKeyboard(.interactively)
            .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillShowNotification)) { (_: Notification) in
                bajarALosCampos(proxy)
            }
        }
    }

    /// ¿Lo de la izquierda es más alto que la hoja? Entonces hay algo debajo del borde que se ve cortado (TQ5-03/04): se
    /// dibuja un degradado abajo que lo dice, y al abrirse el teclado la hoja baja hasta los campos.
    private func desborda(alto: CGFloat) -> Bool {
        let campos: CGFloat = conCampos ? altoCampos + separacion : 0
        let contenido: CGFloat = altoEncabezado + campos + 2 * margen
        return altoEncabezado > 0 && contenido > alto + 1
    }

    /// Acostado o iPad: a la izquierda lo que se escribe y los campos (se desplaza si hace falta); a la derecha el teclado.
    private func paneles(tecla: CGFloat, compacto: Bool, alto: CGFloat) -> some View {
        HStack(alignment: .center, spacing: Esp.l) {
            ScrollViewReader { (proxy: ScrollViewProxy) in
                ScrollView {
                    VStack(spacing: separacion) {
                        encabezadoMedido(compacto: compacto)
                        if conCampos {
                            camposMedidos
                        }
                    }
                    .padding(margen)
                }
                .scrollIndicators(.visible)
                .scrollDismissesKeyboard(.interactively)
                .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillShowNotification)) { (_: Notification) in
                    bajarALosCampos(proxy)
                }
            }
            .overlay(alignment: .bottom) {
                if desborda(alto: alto) {
                    LinearGradient(
                        colors: [piel.fondo.opacity(0), piel.fondo],
                        startPoint: .top,
                        endPoint: .bottom
                    )
                    .frame(height: 20)
                    .allowsHitTesting(false)
                    .accessibilityHidden(true)
                }
            }
            .frame(maxWidth: .infinity)
            if tecladoVisible {
                TaquillaTeclado(texto: $texto, alturaTecla: tecla)
                    .padding(margen)
                    .frame(maxWidth: MedidasEquipo.tecladoMax + 2 * margen)
                    .frame(maxHeight: .infinity)
            } else {
                ScrollView {
                    alterno().padding(margen)
                }
                .scrollIndicators(.visible)
                .frame(maxWidth: .infinity)
            }
        }
    }

    // MARK: Medidores

    private func encabezadoMedido(compacto: Bool) -> some View {
        encabezado(compacto)
            .background(
                GeometryReader { (g: GeometryProxy) in
                    Color.clear.preference(key: AltoEncabezadoDineroClave.self, value: g.size.height)
                }
            )
    }

    private var camposMedidos: some View {
        campos()
            .background(
                GeometryReader { (g: GeometryProxy) in
                    Color.clear.preference(key: AltoCamposDineroClave.self, value: g.size.height)
                }
            )
            .id(idCamposHojaDinero)
    }
}

extension TaquillaHojaDinero where Alterno == EmptyView {
    /// La hoja con teclado siempre (sin conteo por billetes).
    init(
        texto: Binding<String>,
        conCampos: Bool = true,
        @ViewBuilder encabezado: @escaping (Bool) -> Encabezado,
        @ViewBuilder campos: @escaping () -> Campos
    ) {
        self.init(
            texto: texto,
            tecladoVisible: true,
            conCampos: conCampos,
            encabezado: encabezado,
            campos: campos,
            alterno: { EmptyView() }
        )
    }
}

// MARK: Título con «Cancelar»

/// El título de una hoja de dinero con «Cancelar» a la derecha: así el botón de abajo es uno solo (confirmar) y el cuerpo
/// gana ~58 pt para el teclado.
@MainActor
struct TaquillaTituloHoja: View {
    @Environment(\.piel) private var piel
    let titulo: String
    var tamano: CGFloat = 34
    var textoCancelar = "Cancelar"
    var deshabilitado = false
    /// El identificador del botón de cancelar (el capturador y las pruebas de interfaz lo buscan por aquí).
    var identificadorCancelar = "taquilla.hoja.cancelar"
    /// El identificador del título (el capturador comprueba por aquí qué hoja se abrió, sin depender de su texto).
    var identificadorTitulo = "taquilla.hoja.titulo"
    /// Maqueta 68: «Cerrar turno» lleva «Cancelar» abajo, junto al botón que cierra, y no en el título.
    var conCancelar = true
    let cancelar: () -> Void

    /// v2: el título va en minúsculas y mayúscula inicial («Cerrar caja»), con el rol `title` (o `headline` en la hoja compacta).
    private var rol: BtRolLetra {
        return tamano >= 28 ? BtLetra.title : BtLetra.headline
    }

    var body: some View {
        HStack(alignment: .center, spacing: 8) {
            Text(titulo)
                .v4Rol(rol)
                .foregroundStyle(piel.tinta)
                .lineLimit(2)
                .minimumScaleFactor(0.7)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityAddTraits(.isHeader)
                .accessibilityIdentifier(identificadorTitulo)
            if conCancelar {
                TaquillaBotonCancelar(titulo: textoCancelar, accion: cancelar)
                    .disabled(deshabilitado)
                    .accessibilityIdentifier(identificadorCancelar)
            }
        }
    }
}

// MARK: Cancelar

/// «Cancelar» de las hojas de la taquilla (TQ5-06): una pastilla tonal (relleno suave, sin contorno gris) y zona táctil de
/// 48 pt a la vista. Es secundaria: no compite con el título ni con el botón principal de la pantalla.
@MainActor
struct TaquillaBotonCancelar: View {
    @Environment(\.piel) private var piel
    @Environment(\.isEnabled) private var habilitado
    var titulo = "Cancelar"
    let accion: () -> Void

    var body: some View {
        Button(action: accion) {
            Text(titulo)
                .font(V4Taq.texto(17, .semibold))
                .foregroundStyle(piel.tinta)
                .lineLimit(1)
                .fixedSize(horizontal: true, vertical: false)
                .padding(.horizontal, Esp.m)
                .frame(minHeight: TaquillaQuiosco.toqueMinimo)
                .background(piel.bt.surface4, in: Capsule())
                .contentShape(Capsule())
                .opacity(habilitado ? 1 : 0.55)
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityLabel(titulo)
    }
}

// MARK: Importe en tarjeta

/// Un importe grande con su nombre: «Monto a retirar», «Efectivo contado». `compacto` baja la cifra y el relleno.
@MainActor
struct TaquillaImporte<Pie: View>: View {
    @Environment(\.piel) private var piel
    let titulo: String
    let valor: String
    var color: Color? = nil
    var compacto = false
    let pie: () -> Pie

    init(
        titulo: String,
        valor: String,
        color: Color? = nil,
        compacto: Bool = false,
        @ViewBuilder pie: @escaping () -> Pie
    ) {
        self.titulo = titulo
        self.valor = valor
        self.color = color
        self.compacto = compacto
        self.pie = pie
    }

    var body: some View {
        // Corte v2: el importe es un dato que se escribe, en blanco (tinta); el oro es solo de la acción. Cifras tabulares.
        VStack(alignment: .leading, spacing: 2) {
            Text(titulo)
                .v4Rol(BtLetra.bodyStrong)
                .foregroundStyle(piel.bt.text2)
            Text(valor)
                .btCifra(compacto ? BtLetra.money : BtLetra.moneyXL)
                .foregroundStyle(color ?? piel.bt.text1)
                .lineLimit(1)
                .minimumScaleFactor(0.6)
            pie()
        }
        .taqTarjeta(piel, relleno: compacto ? 12 : 16)
        .accessibilityElement(children: .combine)
    }
}

extension TaquillaImporte where Pie == EmptyView {
    init(titulo: String, valor: String, color: Color? = nil, compacto: Bool = false) {
        self.init(titulo: titulo, valor: valor, color: color, compacto: compacto, pie: { EmptyView() })
    }
}

// MARK: Tamaño de la hoja en iPad

extension View {
    /// En iPad (iOS 18 en adelante) la hoja de dinero ocupa la pantalla como una página: un formSheet de alto fijo dejaba
    /// más de la mitad vacía y solo la fila 1-2-3 del teclado. En iPhone y en iOS 17 no cambia nada (el reparto mide el
    /// alto real y, si no cabe, se desplaza).
    @ViewBuilder
    func taquillaHojaAlta() -> some View {
        if #available(iOS 18.0, *) {
            self.presentationSizing(.page)
        } else {
            self
        }
    }
}

// MARK: Partes sin separadores colgados

/// «1:25 p. m. · 1 boleto · Efectivo»: en un renglón si cabe; si no, una parte por renglón. Nunca queda el «·» al final de
/// un renglón (TQ3-10, TQ3-11): el separador solo existe cuando todo cabe junto.
@MainActor
struct TaquillaLineaDePartes: View {
    @Environment(\.piel) private var piel
    /// Las partes unidas con « · ».
    let texto: String
    var tamano: CGFloat = 17
    var peso: Font.Weight = .regular
    var color: Color? = nil

    var body: some View {
        let partes: [String] = TaquillaTextos.partes(de: V4Hora.a24(texto))
        let tinta: Color = color ?? piel.tintaSuave
        ViewThatFits(in: .horizontal) {
            Text(TaquillaTextos.unir(partes))
                .font(V4Taq.texto(tamano, peso))
                .foregroundStyle(tinta)
                .fixedSize(horizontal: true, vertical: false)
            // Si no cabe en uno: DOS renglones con las partes de dos en dos («8:24 p. m. · 1 boleto» / «Efectivo · ref. AUT-7421»),
            // no una parte por renglón (una fila de 5 líneas con la mitad derecha vacía, capturas iPhone ronda 1).
            // (Con 2 partes o menos es el mismo texto que el de arriba: si ese no cupo, este tampoco, y pasa al de abajo.)
            VStack(alignment: .leading, spacing: 2) {
                ForEach(Self.pares(de: partes), id: \.self) { (renglon: String) in
                    Text(renglon)
                        .font(V4Taq.texto(tamano, peso))
                        .foregroundStyle(tinta)
                        .fixedSize(horizontal: true, vertical: false)
                }
            }
            // Las dos cortas del principio juntas («01:21 · Mixto») y las demás solas: una venta mixta ocupaba cuatro renglones.
            if partes.count > 2 {
                VStack(alignment: .leading, spacing: 2) {
                    ForEach([TaquillaTextos.unir(Array(partes.prefix(2)))] + Array(partes.dropFirst(2)), id: \.self) { (renglon: String) in
                        Text(renglon)
                            .font(V4Taq.texto(tamano, peso))
                            .foregroundStyle(tinta)
                            .fixedSize(horizontal: true, vertical: false)
                    }
                }
            }
            VStack(alignment: .leading, spacing: 2) {
                ForEach(partes.indices, id: \.self) { (i: Int) in
                    Text(partes[i])
                        .font(V4Taq.texto(tamano, peso))
                        .foregroundStyle(tinta)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    /// Las partes de dos en dos, cada pareja unida con « · » («A · B», «C · D»; con impares, la última sola).
    static func pares(de partes: [String]) -> [String] {
        var renglones: [String] = []
        var i: Int = 0
        while i < partes.count {
            let fin: Int = min(i + 2, partes.count)
            renglones.append(TaquillaTextos.unir(Array(partes[i..<fin])))
            i = fin
        }
        return renglones
    }
}
