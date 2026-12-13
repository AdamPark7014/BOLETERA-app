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
                .font(Tipografia.texto(17))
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
                .font(Tipografia.texto(22, .bold))
                .foregroundStyle(piel.tinta)
                .multilineTextAlignment(.center)
            if let detalle {
                Text(detalle)
                    .font(Tipografia.texto(17))
                    .foregroundStyle(piel.tintaSuave)
                    .multilineTextAlignment(.center)
            }
            if let accionTitulo, let accion {
                BotonSecundario(titulo: accionTitulo, color: color, alto: 64, tamano: 19, accion: accion)
                    .padding(.top, 6)
            }
        }
        .padding(.horizontal, 20)
        .padding(.vertical, 28)
        .frame(maxWidth: .infinity)
    }
}

// MARK: Cabecera

/// Título de la pantalla con el estado de la señal. «Caja 1 · Turno de Ana».
@MainActor
struct TaquillaCabecera: View {
    @Environment(\.piel) private var piel
    let titulo: String
    let subtitulo: String
    let sinSenal: Bool

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                Text(titulo.uppercased())
                    .font(Tipografia.titulo(36))
                    .foregroundStyle(piel.tinta)
                    .accessibilityAddTraits(.isHeader)
                Text(subtitulo)
                    .font(Tipografia.texto(17))
                    .foregroundStyle(piel.tintaSuave)
                    .lineLimit(2)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            TaquillaSenalPildora(sinSenal: sinSenal)
        }
    }
}

@MainActor
struct TaquillaSenalPildora: View {
    @Environment(\.piel) private var piel
    let sinSenal: Bool

    var body: some View {
        let color: Color = sinSenal ? piel.aviso : piel.exito
        HStack(spacing: 6) {
            Circle().fill(color).frame(width: 10, height: 10)
            Text(sinSenal ? "Sin señal" : "En línea")
                .font(Tipografia.texto(17, .semibold))
                .foregroundStyle(piel.tinta)
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 8)
        .background(color.opacity(0.16), in: Capsule())
        .accessibilityElement(children: .combine)
    }
}

// MARK: Barra de acción inferior

/// Barra pegada abajo con el importe y el botón grande. Va dentro de `safeAreaInset`, así el teclado
/// y la barra de pestañas la dejan siempre a la vista.
@MainActor
struct TaquillaBarraInferior<Contenido: View>: View {
    @Environment(\.piel) private var piel
    @ViewBuilder var contenido: () -> Contenido

    var body: some View {
        VStack(spacing: 10) {
            contenido()
        }
        .padding(.horizontal, 16)
        .padding(.top, 12)
        .padding(.bottom, 10)
        .frame(maxWidth: .infinity)
        .background(piel.superficie.ignoresSafeArea(edges: .bottom))
        .overlay(alignment: .top) {
            Rectangle().fill(piel.borde).frame(height: 1)
        }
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

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 12) {
            Text(titulo)
                .font(Tipografia.texto(17, resaltar ? .bold : .regular))
                .foregroundStyle(color ?? (resaltar ? piel.tinta : piel.tintaSuave))
                .frame(maxWidth: .infinity, alignment: .leading)
            Text(valor)
                .font(Tipografia.cifra(resaltar ? 24 : 20, .semibold))
                .foregroundStyle(color ?? piel.tinta)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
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
                .font(Tipografia.cifra(tamanoCifra))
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

    private func boton(icono: String, etiqueta: String, habilitado: Bool, accion: @escaping () -> Void) -> some View {
        Button(action: accion) {
            Image(systemName: icono)
                .font(.system(size: 24, weight: .bold))
                .foregroundStyle(habilitado ? piel.sobreAcento : piel.tintaSuave)
                .frame(width: lado, height: lado)
                .background(
                    habilitado ? piel.acento : piel.superficie,
                    in: RoundedRectangle(cornerRadius: 14, style: .continuous)
                )
        }
        .buttonStyle(EstiloPresionado())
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
                        .font(Tipografia.cifra(30))
                }
            }
            .foregroundStyle(piel.tinta)
            .frame(maxWidth: .infinity, minHeight: alturaTecla)
            .background(piel.superficie, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: 14, style: .continuous).stroke(piel.borde, lineWidth: 1)
            )
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityLabel(nombreAccesible(simbolo))
    }
}

// MARK: Ficha de monto

/// Ficha táctil de 64 pt: «Exacto», «$500», «Otro monto».
@MainActor
struct TaquillaFicha: View {
    @Environment(\.piel) private var piel
    let titulo: String
    let activa: Bool
    let accion: () -> Void

    var body: some View {
        Button(action: accion) {
            Text(titulo)
                .font(Tipografia.cifra(22, .semibold))
                .foregroundStyle(activa ? piel.sobreAcento : piel.tinta)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
                .frame(maxWidth: .infinity, minHeight: 64)
                .background(
                    activa ? piel.acento : piel.superficie,
                    in: RoundedRectangle(cornerRadius: 14, style: .continuous)
                )
                .overlay(
                    RoundedRectangle(cornerRadius: 14, style: .continuous)
                        .stroke(activa ? piel.acento : piel.borde, lineWidth: 1)
                )
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityLabel(titulo)
        .accessibilityAddTraits(activa ? AccessibilityTraits([.isSelected, .isButton]) : AccessibilityTraits.isButton)
    }
}

// MARK: Forma de pago

/// Efectivo | Tarjeta | Mixto en una sola tira de 52 pt. La elegida va con el acento de la piel.
@MainActor
struct TaquillaSelectorMetodo: View {
    @Environment(\.piel) private var piel
    let opciones: [TaquillaMetodoPago]
    let seleccion: TaquillaMetodoPago
    var bloqueado = false
    let elegir: (TaquillaMetodoPago) -> Void

    var body: some View {
        HStack(spacing: 4) {
            ForEach(opciones) { metodo in
                segmento(metodo)
            }
        }
        .padding(4)
        .background(piel.superficie, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 16, style: .continuous).stroke(piel.borde, lineWidth: 1)
        )
        .sensoryFeedback(.selection, trigger: seleccion)
    }

    private func segmento(_ metodo: TaquillaMetodoPago) -> some View {
        let activo = metodo == seleccion
        return Button {
            elegir(metodo)
        } label: {
            Text(metodo.etiqueta)
                .font(Tipografia.texto(16, .bold))
                .foregroundStyle(activo ? piel.sobreAcento : piel.tinta)
                .lineLimit(1)
                .minimumScaleFactor(0.75)
                .frame(maxWidth: .infinity, minHeight: 44)
                .background(
                    activo ? piel.acento : Color.clear,
                    in: RoundedRectangle(cornerRadius: 12, style: .continuous)
                )
                .opacity(bloqueado && !activo ? 0.45 : 1)
        }
        .buttonStyle(EstiloPresionado())
        .disabled(bloqueado)
        .accessibilityLabel(metodo.etiqueta)
        .accessibilityAddTraits(activo ? AccessibilityTraits([.isSelected, .isButton]) : AccessibilityTraits.isButton)
    }
}
