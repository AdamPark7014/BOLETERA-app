import SwiftUI

// Transferencias, sistema v4 (maquetas 65, 66 y 75 a 77): la hoja «Transferir boleto», la pantalla «Transferencias» con «Tengo un código»,
// lo que está por aceptar, lo que mandaste y lo que recibiste, y la hoja del código. Solo la presentación: las reglas, los mensajes del
// servidor, el correo enmascarado y las confirmaciones son los de siempre.

// MARK: Lógica

/// El color con que se pinta una transferencia en la lista.
enum V4TransferenciaTono: Equatable {
    case porAceptar
    case enviada
    case aceptada
    case cancelada
    case vencida
}

enum V4TransferenciasLogica {

    static func tono(estado: EstadoDeTransferencia, enviada: Bool) -> V4TransferenciaTono {
        switch estado {
        case .pendiente: return enviada ? .enviada : .porAceptar
        case .aceptada: return .aceptada
        case .cancelada: return .cancelada
        case .vencida: return .vencida
        }
    }

    /// El glifo del círculo: avión de papel si la mandaste, bandeja si la recibes.
    static func glifo(enviada: Bool) -> String {
        enviada ? "paper-plane-tilt" : "tray"
    }

    /// Evento y lugar en una línea: «sáb 27 feb · 21:00 · Platea baja».
    static func detalle(inicio: String?, zona: String?, zonaHorariaId: String? = nil) -> String {
        var partes: [String] = []
        if inicio != nil { partes.append(Formato.fechaHoraDelEvento(inicio, zonaId: zonaHorariaId).conInicialMayuscula) }
        if let zona, !zona.isEmpty { partes.append(zona) }
        return partes.joined(separator: " · ")
    }
}

// MARK: Hoja de transferir

/// El título de una hoja con su subtítulo y el círculo de cerrar.
struct V4HojaTitulo: View {
    @Environment(\.piel) private var piel
    let titulo: String
    let subtitulo: String
    let alCerrar: () -> Void

    var body: some View {
        let c: V4Colores = piel.v4
        HStack(alignment: .top, spacing: V4Espacio.s3) {
            VStack(alignment: .leading, spacing: V4Espacio.s1) {
                Text(titulo)
                    .v4(.titulo)
                    .foregroundStyle(c.tx)
                    .v4Lineas(2)
                    .minimumScaleFactor(0.8)
                    .accessibilityAddTraits(.isHeader)
                Text(subtitulo)
                    .font(V4Rol.cuerpo.font)
                    .foregroundStyle(c.tx2)
                    .v4Lineas(2)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            V4BotonRedondo(glifo: "x", etiqueta: "Cerrar", peso: .negrita, lado: 44, accion: alCerrar)
        }
    }
}

// MARK: Pantalla de transferencias

/// «¿Te mandaron un boleto?» con el botón «Tengo un código», siempre a la mano.
struct V4TransferenciaCodigo: View {
    @Environment(\.piel) private var piel
    let accion: () -> Void

    var body: some View {
        let c: V4Colores = piel.v4
        V4Tarjeta(relleno: V4Espacio.s5, radio: V4Radio.xl) {
            VStack(alignment: .leading, spacing: V4Espacio.s4) {
                VStack(alignment: .leading, spacing: V4Espacio.s1) {
                    Text("¿Te mandaron un boleto?")
                        .v4(.cifraS)
                        .foregroundStyle(c.tx)
                    Text("Escribe el código que llegó a tu correo.")
                        .font(V4Rol.cuerpo.font)
                        .foregroundStyle(c.tx2)
                        .fixedSize(horizontal: false, vertical: true)
                }
                V4Boton(titulo: "Tengo un código", glifo: "key", estilo: .tonal, alto: V4Espacio.toque, accion: accion)
            }
        }
    }
}

/// El título de una sección de la lista («Por aceptar», «Las que mandaste»).
struct V4TransferenciaSeccion<Contenido: View>: View {
    @Environment(\.piel) private var piel
    let titulo: String
    let contenido: Contenido

    init(titulo: String, @ViewBuilder contenido: () -> Contenido) {
        self.titulo = titulo
        self.contenido = contenido()
    }

    var body: some View {
        let c: V4Colores = piel.v4
        VStack(alignment: .leading, spacing: V4Espacio.s3) {
            Text(titulo)
                .v4(.cifraM)
                .foregroundStyle(c.tx)
                .padding(.top, V4Espacio.s3)
                .accessibilityAddTraits(.isHeader)
            contenido
        }
    }
}

/// Una transferencia: círculo de color, evento, cuándo y dónde, a quién (el correo va enmascarado), cómo va, el mensaje y, si se puede,
/// su botón («Aceptar» o «Cancelar»).
struct V4TransferenciaFila: View {
    @Environment(\.piel) private var piel
    let transferencia: Transferencia
    let enviada: Bool
    let accion: String?
    let trabajando: Bool
    let alAccionar: () -> Void

    var body: some View {
        let c: V4Colores = piel.v4
        let tono: V4TransferenciaTono = V4TransferenciasLogica.tono(estado: transferencia.estado, enviada: enviada)
        let par: (fondo: Color, letra: Color) = colores(tono, c)
        let nombre: String = (transferencia.evento?.isEmpty == false ? transferencia.evento : nil) ?? "Boleto"
        let detalle: String = V4TransferenciasLogica.detalle(inicio: transferencia.inicio, zona: transferencia.zona, zonaHorariaId: transferencia.zonaHorariaId)
        V4Tarjeta(relleno: V4Espacio.s4, radio: V4Radio.xl) {
            VStack(alignment: .leading, spacing: V4Espacio.s4) {
                V4FilaAdaptable(alineacion: .top, espacio: V4Espacio.s4) {
                    ZStack {
                        Circle().fill(par.fondo)
                        V4Glifo(V4TransferenciasLogica.glifo(enviada: enviada), .relleno, tam: 26)
                            .foregroundStyle(par.letra)
                    }
                    .frame(width: 56, height: 56)
                    .accessibilityHidden(true)
                    VStack(alignment: .leading, spacing: V4Espacio.s1) {
                        Text(nombre)
                            .v4(.cifraS)
                            .foregroundStyle(c.tx)
                            .v4Lineas(2)
                            .fixedSize(horizontal: false, vertical: true)
                        if !detalle.isEmpty {
                            Text(detalle)
                                .font(V4Rol.cuerpo.font)
                                .foregroundStyle(c.tx2)
                                .v4Lineas(2)
                        }
                        if enviada {
                            Text("Para \(correoEnmascaradoParaMostrar(transferencia.correo))")
                                .font(V4Rol.cuerpo.font)
                                .foregroundStyle(c.tx2)
                                .v4Lineas(1)
                        }
                        Text(transferencia.estado.texto(enviada: enviada))
                            .font(V4Rol.fuerte.font)
                            .foregroundStyle(c.tx)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
                if let mensaje = transferencia.mensaje, !mensaje.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                    Text("«\(mensaje)»")
                        .font(V4Rol.cuerpo.font.italic())
                        .foregroundStyle(c.tx2)
                        .fixedSize(horizontal: false, vertical: true)
                }
                if let accion {
                    V4Boton(
                        titulo: accion, estilo: enviada ? .peligro : .principal, alto: V4Espacio.toque,
                        cargando: trabajando, accion: alAccionar
                    )
                    .disabled(trabajando)
                }
            }
        }
        .accessibilityElement(children: .contain)
    }

    private func colores(_ tono: V4TransferenciaTono, _ c: V4Colores) -> (fondo: Color, letra: Color) {
        switch tono {
        case .porAceptar: return (c.warnBg, c.goldText)
        case .enviada: return (c.infoBg, c.info)
        case .aceptada: return (c.okBg, c.ok)
        case .cancelada: return (c.bg2, c.tx2)
        case .vencida: return (c.warnBg, c.warn)
        }
    }
}

/// «Listo: el boleto ya está en tu cuenta.» con su «Ver boletos».
struct V4TransferenciaExito: View {
    @Environment(\.piel) private var piel
    let texto: String
    let alVerBoletos: () -> Void

    var body: some View {
        let c: V4Colores = piel.v4
        V4FilaAdaptable {
            V4Glifo("check-circle", .relleno, tam: 24).foregroundStyle(c.ok)
            Text(texto)
                .font(V4Rol.fuerte.font)
                .foregroundStyle(c.tx)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
            Button(action: alVerBoletos) {
                Text("Ver boletos")
                    .font(V4Rol.fuerte.font)
                    .foregroundStyle(c.goldText)
                    .frame(minHeight: V4Espacio.toque)
                    .contentShape(Rectangle())
            }
            .buttonStyle(V4EstiloPulsado(hundimiento: 0.96))
        }
        .padding(V4Espacio.s4)
        .background(RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous).fill(c.okBg))
        .accessibilityElement(children: .combine)
    }
}
