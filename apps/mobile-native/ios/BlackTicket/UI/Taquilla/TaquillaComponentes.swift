import SwiftUI

// Piezas compartidas de la taquilla. Se usa de pie, con una mano y con prisa:
// letra de 17 pt o más, botones de 64 pt o más y cifras muy grandes.

extension View {
    /// Las hojas heredan el entorno, pero se repite la piel y el esquema para que la hoja
    /// nunca salga con los colores de otra interfaz.
    func taquillaHoja(_ piel: Piel) -> some View {
        self
            .environment(\.piel, piel)
            .tint(piel.acento)
            .preferredColorScheme(piel.esquema)
            // TQ5-11: la hoja también lleva la letra mínima de quiosco (en iPad, xxLarge).
            .letraDeQuiosco()
    }

    /// TQ-09: las cuatro pestañas de la taquilla (Vender, Entregar, Corte y Perfil) comparten un solo ancho máximo
    /// (640 pt, el del Perfil) y una sola x de título: la columna va pegada a la izquierda del área de contenido, con el
    /// margen de siempre. En un teléfono el ancho no llega al tope y no cambia nada.
    ///
    /// TQ3-12: en un iPad con dos paneles (Corte, Entregar) el tope sube a `TaquillaMostrador.anchoMaximo` (1040 pt); la
    /// columna sigue pegada a la izquierda con el mismo margen, así el título empieza en la misma x que en las demás pestañas.
    func taquillaColumna(maximo: CGFloat = MedidasEquipo.perfilMax) -> some View {
        self
            .padding(Esp.margen)
            .frame(maxWidth: maximo, alignment: .leading)
            .frame(maxWidth: .infinity, alignment: .leading)
    }

    /// Tarjeta que se puede elegir: con el acento y más gruesa cuando está elegida.
    func taquillaSeleccion(_ piel: Piel, activo: Bool, radio: CGFloat = 16) -> some View {
        self
            .padding(16)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(
                activo ? piel.destacado : piel.superficie,
                in: RoundedRectangle(cornerRadius: radio, style: .continuous)
            )
            .overlay(
                RoundedRectangle(cornerRadius: radio, style: .continuous)
                    .stroke(activo ? piel.acento : piel.borde, lineWidth: activo ? 2.5 : 1)
            )
    }
}

// MARK: Estados de pantalla (con letra de taquilla)

@MainActor
struct TaquillaCargando: View {
    @Environment(\.piel) private var piel
    var texto = "Cargando…"

    var body: some View {
        VStack(spacing: 14) {
            ProgressView().controlSize(.large).tint(piel.acento)
            Text(texto)
                .font(V4Taq.texto(17))
                .foregroundStyle(piel.tintaSuave)
        }
        .frame(maxWidth: .infinity, minHeight: 220)
        .accessibilityElement(children: .combine)
    }
}

/// Mensaje a pantalla: vacío, sin señal o error, con una salida de 64 pt.
@MainActor
struct TaquillaMensaje: View {
    enum Tono { case neutro, aviso, peligro }

    @Environment(\.piel) private var piel
    let icono: String
    let titulo: String
    var detalle: String? = nil
    var tono: Tono = .neutro
    var accionTitulo: String? = nil
    var accion: (() -> Void)? = nil

    private var color: Color {
        switch tono {
        case .neutro: return piel.acento
        case .aviso: return piel.aviso
        case .peligro: return piel.peligro
        }
    }

    var body: some View {
        VStack(spacing: 12) {
            Image(systemName: icono)
                .font(.system(size: 44, weight: .semibold))
                .foregroundStyle(color)
            Text(titulo)
                .font(V4Taq.texto(22, .bold))
                .foregroundStyle(piel.tinta)
                .multilineTextAlignment(.center)
            if let detalle {
                Text(detalle)
                    .font(V4Taq.texto(17))
                    .foregroundStyle(piel.tintaSuave)
                    .multilineTextAlignment(.center)
            }
            if let accionTitulo, let accion {
                TaqBotonSecundario(titulo: accionTitulo, color: color, alto: 64, tamano: 19, accion: accion)
                    .padding(.top, 6)
            }
        }
        .padding(.horizontal, 20)
        .padding(.vertical, 28)
        .frame(maxWidth: .infinity)
    }
}

// MARK: Cabecera

/// Título de la pantalla con el estado de la señal. «Caja 1 · Turno de Ana». Con la letra grande del sistema la señal
/// baja a su propio renglón y el subtítulo se lee entero (nunca «Turno de Cajero de…»).
///
/// TQ7-06: con letra de accesibilidad la señal baja SIEMPRE a su renglón (aunque la cabecera sea compacta) y el subtítulo no
/// tiene límite de renglones; con la cabecera compacta y letra normal (teléfono acostado) el subtítulo usa su versión corta
/// («Caja 1 · Turno de Cajero») en hasta dos renglones y a 17 pt, ya sin encogerse al 80 %.
@MainActor
struct TaquillaCabecera: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    let titulo: String
    let subtitulo: String
    let sinSenal: Bool
    /// TQ4-03 / TQ6-09: con el teléfono acostado o con letra grande el título baja a 26 pt, el subtítulo cabe en un renglón y
    /// la pastilla de señal se junta con ellos: el encabezado no se come las zonas.
    var compacta = false
    /// El subtítulo resumido para la cabecera compacta; sin él se usa `subtitulo`.
    var subtituloCorto: String? = nil
    /// T5: ventas guardadas sin señal que todavía no llegan al servidor. Con alguna, la pastilla lo dice.
    var pendientes: Int = 0
    /// Cuándo se abrió el turno (ISO). Con señal y todo enviado, la cabecera dice «Caja abierta · 18:00» (maquetas v4).
    var abiertaDesde: String? = nil

    var body: some View {
        let escala: CGFloat = Adaptable.escalaDeLetra(tamanoLetra)
        let apilada: Bool = TaquillaCabeceraReglas.senalApilada(escala: escala, compacta: compacta)
        let corto: Bool = TaquillaCabeceraReglas.subtituloCorto(escala: escala, compacta: compacta)
        let renglones: Int? = TaquillaCabeceraReglas.renglonesDelSubtitulo(escala: escala, compacta: compacta)
        let textoSubtitulo: String = corto ? (subtituloCorto ?? subtitulo) : subtitulo
        let disposicion: AnyLayout = apilada
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 8))
            : AnyLayout(HStackLayout(alignment: compacta ? .center : .top, spacing: 12))
        disposicion {
            VStack(alignment: .leading, spacing: 2) {
                // v2: un título de pantalla, no un cartel. La cifra (el total) es lo que manda en Vender.
                Text(titulo)
                    .font(Font.custom(V4Fuente.anchoBold, size: compacta ? 24 : 32, relativeTo: .title))
                    .tracking(compacta ? -0.4 : -0.9)
                    .foregroundStyle(piel.tinta)
                    .lineLimit(compacta ? 1 : 2)
                    .minimumScaleFactor(0.7)
                    .accessibilityAddTraits(.isHeader)
                Text(textoSubtitulo)
                    .font(V4Taq.texto(17))
                    .foregroundStyle(piel.tintaSuave)
                    .lineLimit(renglones)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            // v2: la pastilla solo sale cuando dice algo (sin señal o ventas por enviar); con señal y todo enviado no hay «En línea».
            if sinSenal || pendientes > 0 {
                TaquillaSenalPildora(sinSenal: sinSenal, pendientes: pendientes)
                    .layoutPriority(1)
            } else if let abiertaDesde {
                V4TaqPildoraCaja(hora: V4TaqFormato.hora(iso: abiertaDesde))
                    .layoutPriority(1)
            }
        }
    }
}

@MainActor
struct TaquillaSenalPildora: View {
    @Environment(\.piel) private var piel
    let sinSenal: Bool
    /// T5: ventas guardadas sin señal que esperan envío.
    var pendientes: Int = 0

    /// «Sin señal», «Sin señal · 2 por enviar» o «2 por enviar» (ya hay señal y se están mandando).
    private var texto: String {
        if pendientes > 0 {
            let por: String = TaquillaSinSenal.textoPendientes(pendientes)
            return sinSenal ? "Sin señal · " + por : por
        }
        return sinSenal ? "Sin señal" : "En línea"
    }

    var body: some View {
        // v2: el ámbar es solo para un problema real (sin señal o ventas sin enviar); «En línea» ya no se dibuja en verde.
        let color: Color = (sinSenal || pendientes > 0) ? piel.aviso : piel.exito
        HStack(spacing: 6) {
            Circle().fill(color).frame(width: 10, height: 10)
            // TQ7-06: la pastilla nunca se parte en dos renglones; si el renglón es muy angosto se ajusta.
            Text(texto)
                .font(V4Taq.texto(17, .semibold))
                .foregroundStyle(piel.tinta)
                .lineLimit(1)
                .minimumScaleFactor(0.8)
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 8)
        .background(color.opacity(0.16), in: Capsule())
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("taquilla.senal")
    }
}

// MARK: Barra de acción inferior

/// Barra pegada abajo con el importe y el botón grande. Va dentro de `safeAreaInset`, así el teclado
/// y la barra de pestañas la dejan siempre a la vista.
///
/// `enFilaApaisado`: en un teléfono acostado (poca altura) los botones van uno junto al otro en una sola fila baja, en
/// lugar de apilados: la barra no se come el 40 % de la pantalla (TQ-07, TQ-08). Solo lo piden las hojas de botones.
@MainActor
struct TaquillaBarraInferior<Contenido: View>: View {
    @Environment(\.piel) private var piel
    @Environment(\.verticalSizeClass) private var claseVertical
    var enFilaApaisado = false
    /// TQ4-10: en una hoja ancha (iPad) los botones van uno junto al otro aunque la altura no sea baja: la barra de dos
    /// renglones se comía el pie de la hoja y dejaba la línea del folio a medias.
    var enFila = false
    @ViewBuilder var contenido: () -> Contenido

    var body: some View {
        let fila: Bool = enFila || (enFilaApaisado && claseVertical == .compact)
        let disposicion: AnyLayout = fila
            ? AnyLayout(HStackLayout(alignment: .center, spacing: 12))
            : AnyLayout(VStackLayout(alignment: .center, spacing: 10))
        disposicion {
            contenido()
        }
        .padding(.horizontal, 16)
        .padding(.top, fila ? 8 : 12)
        .padding(.bottom, fila ? 8 : 10)
        .frame(maxWidth: .infinity)
        // TQ3-10: con el teléfono acostado la barra cubre también el área segura de los lados (sin la costura de dos
        // tonos junto a la isla o al borde): el relleno y el filete llegan de borde a borde.
        .background(piel.v4.card.ignoresSafeArea(edges: [.bottom, .horizontal]))
        .overlay(alignment: .top) {
            Rectangle().fill(piel.v4.line).frame(height: 1).ignoresSafeArea(edges: .horizontal)
        }
        // TQ6-04 / TQ5-03 / TQ4-10 / TQ6-12: lo que se desplaza por debajo de la barra no se corta de golpe: se desvanece en
        // un degradado corto justo encima de ella (el cuerpo desplazable ya termina sobre la barra, no debajo).
        .overlay(alignment: .top) {
            TaquillaDegradadoDeSalida()
                .offset(y: -TaquillaQuiosco.altoDegradado)
        }
    }
}

/// Franja corta que va de transparente a `fondo` justo encima de una barra fija. No recibe toques ni se lee en VoiceOver.
@MainActor
struct TaquillaDegradadoDeSalida: View {
    @Environment(\.piel) private var piel

    var body: some View {
        LinearGradient(
            colors: [piel.fondo.opacity(0), piel.fondo.opacity(0.92)],
            startPoint: .top,
            endPoint: .bottom
        )
        .frame(height: TaquillaQuiosco.altoDegradado)
        .frame(maxWidth: .infinity)
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
}

// MARK: Datos

@MainActor
struct TaquillaFilaDato: View {
    @Environment(\.piel) private var piel
    let titulo: String
    let valor: String
    var resaltar = false
    /// Para llamar la atención sobre una cifra (los retiros van en ámbar); `nil` usa la tinta de la piel.
    var color: Color? = nil
    /// El valor es un código que se lee en voz alta o se compara con el boleto (el folio): letra monoespaciada.
    var codigo = false

    var body: some View {
        // Con letra grande la etiqueta y el valor se apilan: ninguna palabra se parte a media palabra.
        EtiquetaValorBT(espacio: 12) {
            Text(titulo)
                .font(V4Taq.texto(17, resaltar ? .bold : .regular))
                .foregroundStyle(color ?? (resaltar ? piel.tinta : piel.tintaSuave))
                .fixedSize(horizontal: false, vertical: true)
        } valor: {
            Text(valor)
                .font(codigo ? V4Taq.codigo(resaltar ? 24 : 20) : V4Taq.cifra(resaltar ? 24 : 20, .semibold))
                .foregroundStyle(color ?? piel.tinta)
                // Un código (el folio «ORD XXXX XXXX XXXX») nunca se corta con «…»: si no cabe en un renglón, baja entre bloques.
                .lineLimit(codigo ? nil : 1)
                .minimumScaleFactor(codigo ? 1 : 0.7)
                .fixedSize(horizontal: false, vertical: codigo)
        }
        .accessibilityElement(children: .combine)
    }
}

// MARK: Contador y teclado

/// Menos / número / más, con botones de 64 pt.
@MainActor
struct TaquillaContador: View {
    @Environment(\.piel) private var piel
    let valor: Int
    let minimo: Int
    let maximo: Int
    var lado: CGFloat = 64
    var tamanoCifra: CGFloat = 44
    var nombre = "Cantidad"
    /// Separación entre los botones y la cifra; en la barra de cobro se achica.
    var espacio: CGFloat = 12
    var anchoCifra: CGFloat = 64
    let cambiar: (Int) -> Void

    var body: some View {
        HStack(spacing: espacio) {
            boton(icono: "minus", etiqueta: "Quitar uno", habilitado: valor > minimo) {
                cambiar(valor - 1)
            }
            Text("\(valor)")
                .font(V4Taq.cifra(tamanoCifra))
                .foregroundStyle(piel.tinta)
                .lineLimit(1)
                .minimumScaleFactor(0.6)
                .frame(minWidth: anchoCifra)
                .accessibilityLabel("\(nombre): \(valor)")
            boton(icono: "plus", etiqueta: "Agregar uno", habilitado: valor < maximo) {
                cambiar(valor + 1)
            }
        }
        .sensoryFeedback(.selection, trigger: valor)
    }

    /// «−» y «+» miden lo mismo y los dos tienen contenedor: el «+» es el botón principal (acento) y el «−» el
    /// secundario (superficie con borde). Sin límite que alcanzar, los dos se ven activos.
    private func boton(icono: String, etiqueta: String, habilitado: Bool, accion: @escaping () -> Void) -> some View {
        let principal: Bool = icono == "plus"
        let relleno: Color = principal ? piel.v4.ink : piel.v4.card
        let tinta: Color = principal ? piel.v4.onInk : piel.v4.tx
        return Button(action: accion) {
            Image(systemName: icono)
                .font(.system(size: 24, weight: .bold))
                .foregroundStyle(tinta)
                .frame(width: lado, height: lado)
                .background(relleno, in: RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous))
                .overlay(
                    RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous)
                        .strokeBorder(principal ? Color.clear : piel.v4.line2, lineWidth: 1)
                )
                .opacity(habilitado ? 1 : 0.4)
        }
        .buttonStyle(V4EstiloPulsado())
        .disabled(!habilitado)
        .accessibilityLabel(etiqueta)
    }
}

/// Teclado numérico grande para importes: 1–9, punto, 0 y borrar. Escribe en `texto`
/// con las reglas de `TaquillaDinero.teclear` (2 decimales, 7 enteros, sin ceros a la izquierda).
///
/// En un iPad no se estira de lado a lado: nunca pasa de 480 pt y va centrado (`MedidasEquipo.tecladoMax`). Las teclas
/// no crecen más de 1.3 veces con la letra del sistema. `alturaTecla` es el alto mínimo de cada tecla: 64 pt por
/// omisión; la hoja de abrir caja lo mide para que las 4 filas quepan sin cortarse (de 56 a 96 pt).
@MainActor
struct TaquillaTeclado: View {
    @Environment(\.piel) private var piel
    @Binding var texto: String
    var alturaTecla: CGFloat = 64

    private let filas: [[String]] = [
        ["1", "2", "3"],
        ["4", "5", "6"],
        ["7", "8", "9"],
        [".", "0", "⌫"],
    ]

    var body: some View {
        VStack(spacing: ReglasTeclado.separacion) {
            ForEach(filas, id: \.self) { fila in
                HStack(spacing: ReglasTeclado.separacion) {
                    ForEach(fila, id: \.self) { simbolo in
                        tecla(simbolo)
                    }
                }
            }
        }
        .frame(maxWidth: MedidasEquipo.tecladoMax)
        .frame(maxWidth: .infinity)
        .letraAcotada()
        .sensoryFeedback(.selection, trigger: texto)
    }

    private func nombreAccesible(_ simbolo: String) -> String {
        if simbolo == "⌫" { return "Borrar" }
        if simbolo == "." { return "Punto decimal" }
        return simbolo
    }

    private func tecla(_ simbolo: String) -> some View {
        Button {
            texto = TaquillaDinero.teclear(texto, simbolo)
        } label: {
            ZStack {
                if simbolo == "⌫" {
                    Image(systemName: "delete.left.fill")
                        .font(.system(size: 26, weight: .semibold))
                } else {
                    Text(simbolo)
                        .font(V4Taq.cifra(30))
                }
            }
            .foregroundStyle(piel.v4.tx)
            .frame(maxWidth: .infinity, minHeight: alturaTecla)
            .background(piel.v4.card, in: RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous).strokeBorder(piel.v4.line, lineWidth: 1)
            )
        }
        .buttonStyle(V4EstiloPulsado())
        .accessibilityLabel(nombreAccesible(simbolo))
    }
}

// MARK: Ficha de monto

/// Ficha táctil de 64 pt (52 con el teléfono acostado): «Exacto», «$500», «Otro monto».
@MainActor
struct TaquillaFicha: View {
    @Environment(\.piel) private var piel
    let titulo: String
    let activa: Bool
    /// 64 pt por omisión; con el teléfono acostado las hojas las bajan a 52 para que quepa todo sin desplazar.
    var alto: CGFloat = 64
    /// Alto mínimo con letra grande. En la hoja con teclado baja a 56 pt: ahí la letra está acotada y el teclado debe verse entero.
    var pisoConLetraGrande: CGFloat = 96
    let accion: () -> Void
    @Environment(\.dynamicTypeSize) private var tamanoLetra

    var body: some View {
        // TQ3-06: todas las fichas de una fila miden lo mismo. Con letra normal el alto es fijo (el texto cabe en dos
        // renglones); con letra grande, ninguna baja de 96 pt para que «Otro monto» y «Exacto» no queden a distinta altura.
        let letraGrande: Bool = Adaptable.esLetraGrande(tamanoLetra)
        let piso: CGFloat = TaquillaQuiosco.alto(letraGrande ? max(alto, pisoConLetraGrande) : alto)
        let techo: CGFloat? = letraGrande ? nil : piso
        let c: V4Colores = piel.v4
        let texto = Text(titulo)
            .font(V4Taq.cifra(21, .semibold))
            .foregroundStyle(activa ? c.onInk : c.tx)
        Button(action: accion) {
            // TQ3-06 / TQ7-01: en UN renglón si cabe («Otro monto», «$1,000»); si no, en dos renglones por palabras y con aire a
            // los lados (nunca «Otro m…»). Una cifra sola («$1,000») no se parte: en un renglón o ajustada, nunca a media cifra.
            ViewThatFits(in: .horizontal) {
                texto
                    .lineLimit(1)
                    .fixedSize(horizontal: true, vertical: false)
                texto
                    .lineLimit(2)
                    .minimumScaleFactor(0.65)
                    .multilineTextAlignment(.center)
            }
            .padding(.horizontal, 8)
            .padding(.vertical, 4)
            .frame(maxWidth: .infinity, minHeight: piso, maxHeight: techo)
            .background(
                activa ? c.ink : c.card,
                in: RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous)
            )
            .overlay(
                RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous)
                    .strokeBorder(activa ? Color.clear : c.line2, lineWidth: 1)
            )
        }
        .buttonStyle(V4EstiloPulsado())
        .accessibilityLabel(titulo)
        .accessibilityAddTraits(activa ? AccessibilityTraits([.isSelected, .isButton]) : AccessibilityTraits.isButton)
    }
}

// MARK: Forma de pago

/// Efectivo | Tarjeta | Mixto. La elegida va con el acento de la piel. Cada opción mide 56 pt y lleva su nombre completo
/// (nunca «Efec…»): la tira va en su propio renglón y ocupa todo el ancho. Con la letra grande del sistema las tres
/// opciones se apilan, una por renglón.
@MainActor
struct TaquillaSelectorMetodo: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    let opciones: [TaquillaMetodoPago]
    let seleccion: TaquillaMetodoPago
    var bloqueado = false
    /// Alto de cada opción: 56 pt de siempre; 72 pt en el mostrador de iPad (TQ3-12).
    var alto: CGFloat = 56
    /// En la hoja con teclado las tres van siempre en un renglón: apiladas empujaban el 7, 8, 9 y 0 bajo la barra. Con letra grande
    /// van sin ícono (ahí la letra está acotada y el nombre solo sí cabe).
    var enFila = false
    let elegir: (TaquillaMetodoPago) -> Void

    var body: some View {
        let letraGrande: Bool = Adaptable.esLetraGrande(tamanoLetra)
        let apiladas: Bool = letraGrande && !enFila
        let disposicion: AnyLayout = apiladas
            ? AnyLayout(VStackLayout(alignment: .center, spacing: 8))
            : AnyLayout(HStackLayout(alignment: .center, spacing: 8))
        disposicion {
            ForEach(opciones) { metodo in
                V4TaqMetodoOpcion(
                    clave: Self.claveDeModulo(metodo),
                    titulo: metodo.etiqueta,
                    activo: metodo == seleccion,
                    alto: alto,
                    bloqueado: bloqueado,
                    conIcono: !(enFila && letraGrande)
                ) {
                    elegir(metodo)
                }
                .disabled(bloqueado)
                .accessibilityIdentifier("taquilla.vender.metodo." + metodo.etiqueta.lowercased())
                .accessibilityLabel(metodo.etiqueta)
                .accessibilityAddTraits(metodo == seleccion ? AccessibilityTraits([.isSelected, .isButton]) : AccessibilityTraits.isButton)
            }
        }
        .sensoryFeedback(.selection, trigger: seleccion)
    }

    /// La clave del ícono de módulo de cada forma de pago (el catálogo v5 trae efectivo, tarjeta, mixto y cortesía).
    static func claveDeModulo(_ metodo: TaquillaMetodoPago) -> String {
        switch metodo {
        case .efectivo: return "efectivo"
        case .tarjeta: return "tarjeta"
        case .mixto: return "mixto"
        case .cortesia: return "cortesia"
        }
    }
}
