import SwiftUI

// Piezas del comprador para el diseño por ANCHO (ronda 3 del capataz): las medidas del panel que llegan por el entorno,
// el riel de la izquierda (desde 600 pt), la rejilla de 1, 2 o 3 columnas y el cambio de fila a columna con letra
// grande. Las decisiones salen de `Adaptable` (UI/Comun); aquí solo se arman con las piezas de `ComponentesBT`.

// MARK: Medidas del panel

private struct MedidasCompradorKey: EnvironmentKey {
    static let defaultValue: MedidasBT = MedidasBT(ancho: 390, alto: 844)
}

extension EnvironmentValues {
    /// El espacio que tiene el contenido del comprador: el ancho de la ventana menos el riel, si lo hay.
    /// Lo pone `CompradorRaizView`; fuera de ella (hojas, vistas previas) vale lo de un iPhone vertical.
    var medidasComprador: MedidasBT {
        get { self[MedidasCompradorKey.self] }
        set { self[MedidasCompradorKey.self] = newValue }
    }
}

/// Cuentas del diseño del comprador. Son funciones puras para probarlas sin pantalla.
enum CompradorMedidas {

    /// Ancho del riel con letra normal; crece un poco con la letra grande para que «Boletos» entre entero.
    static let anchoRielBase: CGFloat = 88
    /// Aire entre el borde de arriba del riel y el primer botón (los botones van anclados arriba, no centrados).
    static let margenSuperiorRiel: CGFloat = Esp.m
    /// Cuánto del ancho se lleva el héroe de Inicio cuando la pantalla se reparte en dos paneles.
    static let fraccionHeroe: CGFloat = 0.46

    static func anchoRiel(_ tamano: DynamicTypeSize) -> CGFloat {
        anchoRielBase * min(max(Adaptable.escalaDeLetra(tamano), 1), 1.5)
    }

    /// Lo que queda para el contenido: el ancho de la ventana menos el riel (si ya se usa riel).
    static func panel(de total: MedidasBT, tamano: DynamicTypeSize) -> MedidasBT {
        let riel: CGFloat = total.usaRiel ? anchoRiel(tamano) : 0
        return MedidasBT(ancho: max(0, total.ancho - riel), alto: total.alto, claseRegular: total.claseRegular)
    }

    /// Columnas de una lista según el ancho del panel, ya con el tope del contenido (1,040 pt).
    static func columnas(panel ancho: CGFloat) -> Int {
        Adaptable.columnasLista(Adaptable.anchoUtil(ancho, maximo: Adaptable.anchoContenido))
    }

    /// Columnas de los RESULTADOS de una búsqueda: nunca más que resultados. Con uno solo, la tarjeta va a todo el ancho y no a la mitad
    /// con el resto vacío (iPad).
    static func columnasDeResultados(panel ancho: CGFloat, cuantos: Int) -> Int {
        min(columnas(panel: ancho), max(1, cuantos))
    }

    /// Ancho que mide cada celda de una rejilla: lo que hay (con tope), sin márgenes ni espacios entre celdas.
    static func anchoDeCelda(panel ancho: CGFloat, columnas: Int, separacion: CGFloat = Esp.m) -> CGFloat {
        let n: Int = max(1, columnas)
        let util: CGFloat = max(0, Adaptable.anchoUtil(ancho, maximo: Adaptable.anchoContenido) - 2 * Adaptable.margen)
        return max(0, (util - separacion * CGFloat(n - 1)) / CGFloat(n))
    }

    /// Dos piezas en una fila; con letra grande, una debajo de la otra. Sirve para no cortar precios ni fechas.
    static func filaOColumna(
        apilar: Bool,
        horizontal: HorizontalAlignment = .leading,
        vertical: VerticalAlignment = .center,
        espacio: CGFloat = Esp.s
    ) -> AnyLayout {
        if apilar { return AnyLayout(VStackLayout(alignment: horizontal, spacing: espacio)) }
        return AnyLayout(HStackLayout(alignment: vertical, spacing: espacio))
    }
}

// MARK: Pestañas: título e ícono

extension CompradorPestana {
    var titulo: String {
        switch self {
        case .inicio: return "Inicio"
        case .buscar: return "Buscar"
        case .boletos: return "Boletos"
        case .perfil: return "Perfil"
        }
    }

    var icono: String {
        switch self {
        case .inicio: return "house.fill"
        case .buscar: return "magnifyingglass"
        case .boletos: return "ticket.fill"
        case .perfil: return "person.crop.circle.fill"
        }
    }

    /// El glifo Phosphor de la pestaña (regular; `_fill` cuando está activa).
    var phIcono: String {
        switch self {
        case .inicio: return "ph_house"
        case .buscar: return "ph_magnifying_glass"
        case .boletos: return "ph_ticket"
        case .perfil: return "ph_user"
        }
    }
}

// MARK: Riel

/// La barra de pestañas cuando hay ancho de sobra (iPad, iPhone acostado): a la izquierda, con las mismas cuatro
/// secciones y el dorado vivo en la activa. Con menos de 600 pt de ancho no se usa: ahí va la barra de abajo.
struct CompradorRiel: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamano
    @Binding var seleccion: CompradorPestana
    /// Boletos vigentes de eventos que no han pasado: el número que lleva Boletos.
    let proximos: Int
    /// Alto de la ventana: el riel ocupa todo el alto, con los cuatro botones ANCLADOS ARRIBA (como el riel del admin,
    /// COMP-R3-08: centrados quedaban flotando a media altura en iPad vertical); si no caben, el riel se desliza.
    let alto: CGFloat

    var body: some View {
        ScrollView(.vertical, showsIndicators: false) {
            VStack(spacing: Esp.s) {
                ForEach(CompradorPestana.allCases, id: \.self) { (pestana: CompradorPestana) in
                    boton(pestana)
                }
            }
            .padding(.horizontal, Esp.s)
            .padding(.top, CompradorMedidas.margenSuperiorRiel)
            .frame(maxWidth: .infinity, minHeight: alto, alignment: .top)
        }
        .scrollBounceBehavior(.basedOnSize)
        .frame(width: CompradorMedidas.anchoRiel(tamano))
        // Superficie propia (no el fondo de la pantalla) y divisor a todo el alto, también bajo la isla y la barra
        // de inicio (COMP-15: el filo se cortaba antes de los bordes).
        .background(piel.superficie.ignoresSafeArea(edges: .vertical))
        .overlay(alignment: .trailing) {
            Rectangle().fill(piel.borde).frame(width: 1).ignoresSafeArea(edges: .vertical)
        }
    }

    private func boton(_ pestana: CompradorPestana) -> some View {
        let activa: Bool = seleccion == pestana
        let insignia: Int = CompradorBarraRegla.insignia(de: pestana, proximos: proximos)
        let color: Color = activa ? piel.acento : piel.tintaSuave
        return Button {
            if !activa { Haptica.toque(.light) }
            seleccion = pestana
        } label: {
            VStack(spacing: Esp.mini) {
                IconoBT(pestana.phIcono, tam: BtTamano.iconoAccion, relleno: activa)
                    .foregroundStyle(color)
                    .padding(.horizontal, Esp.l)
                    .padding(.vertical, Esp.s)
                    .background(activa ? piel.acento.opacity(0.18) : Color.clear, in: Capsule())
                    .overlay(alignment: .topTrailing) {
                        if insignia > 0 { distintivo(insignia) }
                    }
                Text(pestana.titulo)
                    .font(activa ? Tipo.etiquetaNegrita : Tipo.etiqueta)
                    .foregroundStyle(color)
                    .lineLimit(1)
                    .minimumScaleFactor(0.75)
            }
            .frame(maxWidth: .infinity, minHeight: Alto.toque)
            .padding(.vertical, Esp.mini)
            .contentShape(Rectangle())
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(pestana.titulo)
        .accessibilityValue(insignia > 0 ? "\(insignia) próximos" : "")
        .accessibilityAddTraits(activa ? AccessibilityTraits([.isButton, .isSelected]) : AccessibilityTraits.isButton)
    }

    private func distintivo(_ cuantos: Int) -> some View {
        Text(CompradorBarraRegla.textoInsignia(cuantos))
            .font(Tipo.etiquetaNegrita)
            .foregroundStyle(piel.sobreAcento)
            .padding(.horizontal, Esp.s)
            .padding(.vertical, Esp.mini / 2)
            .background(piel.acento, in: Capsule())
            // Sin desplazarla a la derecha: el riel recorta lo que pasa de su ancho y el «3» salía cortado.
            .offset(x: 0, y: -Esp.mini)
            .accessibilityHidden(true)
    }
}

// MARK: Rejilla de 1, 2 o 3 columnas

/// Reparte una lista en filas de celdas iguales. Con una columna es la lista de siempre; con dos o tres (iPad, iPhone
/// acostado) las tarjetas no se estiran a 700 pt. Las filas se arman al mostrarse (`LazyVStack`).
struct CompradorRejilla<Elemento: Identifiable, Celda: View>: View {
    let elementos: [Elemento]
    let columnas: Int
    var separacion: CGFloat = Esp.m
    let celda: (Elemento) -> Celda

    init(
        elementos: [Elemento],
        columnas: Int,
        separacion: CGFloat = Esp.m,
        @ViewBuilder celda: @escaping (Elemento) -> Celda
    ) {
        self.elementos = elementos
        self.columnas = columnas
        self.separacion = separacion
        self.celda = celda
    }

    var body: some View {
        let n: Int = max(1, columnas)
        if n == 1 {
            LazyVStack(spacing: separacion) {
                ForEach(elementos) { (elemento: Elemento) in
                    celda(elemento)
                }
            }
        } else {
            let filas: [[Elemento]] = Adaptable.partirEnFilas(elementos, columnas: n)
            LazyVStack(spacing: separacion) {
                ForEach(0..<filas.count, id: \.self) { (posicion: Int) in
                    fila(filas[posicion], de: n)
                }
            }
        }
    }

    private func fila(_ elementosDeFila: [Elemento], de n: Int) -> some View {
        HStack(alignment: .top, spacing: separacion) {
            ForEach(elementosDeFila) { (elemento: Elemento) in
                celda(elemento)
                    .frame(maxWidth: .infinity, alignment: .top)
            }
            ForEach(0..<max(0, n - elementosDeFila.count), id: \.self) { (_: Int) in
                Color.clear
                    .frame(maxWidth: .infinity, maxHeight: 0)
                    .accessibilityHidden(true)
            }
        }
    }
}
