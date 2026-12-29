import SwiftUI
import UIKit

// Boleto (iPhone v4): la barra con «Boleto 1 de 2», su zona y «···»; una tarjeta negra con la foto arriba y el nombre encima, zona, fila y
// asiento, el QR sobre una placa blanca con un anillo dorado que se vacía hasta la siguiente renovación, «Listo para entrar» y el titular
// con «Cambiar»; los puntos del carrusel; y debajo los accesos (Transferir, Revender, Calendario, Cómo llegar) y los datos de apoyo. Solo la presentación: el QR
// se genera en el teléfono (sirve sin señal), cada regla de transferir, reventa y titular, y cada hoja, son las de siempre.
// El montaje (carrusel, avisos, acciones y hojas) vive en `BoletoDetalleView` (extensión al final de su archivo); aquí van las piezas.

// MARK: Lógica pura

enum V4BoletoLogica {

    /// El ancho del cartel chico de la cabeza de la tarjeta.
    static let anchoDelCartel: CGFloat = 84

    /// El ancho de la columna del boleto en tableta vertical: 560 pt centrada (el QR a 252 pt y «Admisión general» en un renglón).
    static let columnaDeTableta: CGFloat = 560

    /// La placa del QR según el ancho de la tarjeta: 140 a 232 pt en teléfono; en una tarjeta ancha (480 pt o más, tableta) hasta 252.
    static func ladoDelQR(ancho: CGFloat) -> CGFloat {
        let tope: CGFloat = ancho >= 480 ? 252 : 232
        return min(tope, max(140, ((ancho - 2 * V4Espacio.s5) / 1.1).rounded(.down)))
    }

    /// Los segundos que faltan para que el anillo pase a ámbar: el código está por cambiar.
    static let segundosDeAviso = 3

    /// «Platea baja · Fila F»: zona y fila de las celdas del boleto (sin asiento, que va en su celda). Sin celdas (admisión general) va el
    /// texto completo de siempre.
    static func ubicacionCorta(celdas: [CeldaBoleto], respaldo: String) -> String {
        var partes: [String] = []
        for celda in celdas {
            if celda.etiqueta == "Zona" {
                partes.append(celda.valor)
            } else if celda.etiqueta == "Fila" {
                partes.append("Fila " + celda.valor)
            }
        }
        return partes.isEmpty ? respaldo : partes.joined(separator: " · ")
    }

    /// Lo que queda de la ventana del código, de 0 a 1 (1 = recién cambió). El anillo se vacía con esto.
    static func avance(milisRestantes: Int64, segundosTotales: Int) -> Double {
        guard segundosTotales > 0 else { return 0 }
        let total: Double = Double(segundosTotales) * 1000
        return min(1, max(0, Double(milisRestantes) / total))
    }

    static func renovacion(segundos: Int) -> String { "Se renueva en \(segundos) s" }

    /// La línea de conexión que acompaña a «En vivo».
    static func conexion(sincronizada: Bool) -> String {
        sincronizada ? "funciona sin internet" : "Sin conexión · copia guardada"
    }

    /// Lo que dice el boleto bajo su código cuando ya sirve para la puerta.
    static func listo(sincronizada: Bool) -> String {
        sincronizada ? "Listo para entrar, con o sin señal" : conexion(sincronizada: false)
    }

    /// Lo que lee VoiceOver de la línea «En vivo».
    static func vozDelEstado(segundos: Int, sincronizada: Bool) -> String {
        "En vivo. Se renueva en \(segundos) segundos. " + (sincronizada ? "Funciona sin internet." : "Sin conexión, copia guardada.")
    }
}

// MARK: Barra de arriba

/// Atrás a la izquierda, al centro «Boleto 1 de 2» con la zona y la fila debajo y, si lo hay, «···» a la derecha. Fija: lo que se desliza es la tarjeta, no la barra.
struct V4BoletoBarra: View {
    @Environment(\.piel) private var piel
    let titulo: String
    let subtitulo: String
    let alVolver: () -> Void
    /// El menú de la derecha; `nil` = nada.
    var menu: AnyView? = nil

    var body: some View {
        let c: V4Colores = piel.v4
        ZStack {
            VStack(spacing: 2) {
                Text(titulo)
                    .font(Font.custom(V4Fuente.semibold, size: 20, relativeTo: .title3))
                    .foregroundStyle(c.tx)
                    .v4Lineas(1)
                    .multilineTextAlignment(.center)
                    .minimumScaleFactor(0.8)
                    .accessibilityAddTraits(.isHeader)
                if !subtitulo.isEmpty {
                    Text(subtitulo)
                        .font(V4Rol.cuerpo.font)
                        .foregroundStyle(c.tx2)
                        .v4Lineas(1)
                        .minimumScaleFactor(0.8)
                        .multilineTextAlignment(.center)
                }
            }
            .padding(.horizontal, 64)
            HStack {
                V4BotonRedondo(glifo: "caret-left", etiqueta: "Volver", peso: .negrita, lado: 44, accion: alVolver)
                Spacer(minLength: 0)
                if let menu { menu }
            }
        }
        .padding(.horizontal, V4Espacio.margen - 4)
        .padding(.vertical, V4Espacio.s2)
        .frame(maxWidth: .infinity)
        // Es la barra de la pantalla: con la letra al máximo crecía a cuatro renglones y tapaba el boleto.
        .letraAcotada()
    }
}

// MARK: QR con anillo

/// El QR rotativo del boleto sobre una placa blanca, con el anillo dorado que se vacía hasta el próximo cambio, y debajo que
/// ya sirve para entrar. Sube el brillo al máximo mientras está en pantalla (se devuelve al salir).
@MainActor
struct V4BoletoCodigo: View {
    @Environment(\.piel) private var piel
    let boleto: WalletTicket
    let eventId: String
    /// Lado de la placa blanca (el QR lleva su zona blanca adentro).
    let lado: CGFloat
    let sincronizada: Bool

    @State private var modelo = CodigoRotativoModelo()
    @State private var brilloSubido = false

    private var anillo: CGFloat { (lado * 1.1).rounded() }

    var body: some View {
        VStack(spacing: V4Espacio.s4) {
            placaConAnillo
            estado
        }
        .task(id: boleto.id) {
            await modelo.correr(claveHex: boleto.signingKey, ticketId: boleto.id, eventId: eventId)
        }
        .onAppear {
            if !brilloSubido {
                brilloSubido = true
                Brillo.maximo()
            }
        }
        .onDisappear {
            if brilloSubido {
                brilloSubido = false
                Brillo.restaurar()
            }
        }
    }

    private var placaConAnillo: some View {
        let forma: RoundedRectangle = RoundedRectangle(cornerRadius: V4Radio.lg + 4, style: .continuous)
        return ZStack {
            anilloDeRenovacion
            ZStack {
                forma.fill(Color.white)
                contenidoDeLaPlaca
                    .padding(10)
            }
            .frame(width: lado, height: lado)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel("Código QR del boleto. Cambia cada \(RotatingTicketCode.rotationSeconds) segundos.")
        }
        .frame(width: anillo, height: anillo)
    }

    @ViewBuilder
    private var contenidoDeLaPlaca: some View {
        if let imagen = modelo.imagen {
            Image(uiImage: imagen)
                .interpolation(.none)
                .resizable()
                .scaledToFit()
        } else if modelo.fallo {
            VStack(spacing: V4Espacio.s2) {
                V4Glifo("warning", .relleno, tam: 30)
                    .foregroundStyle(piel.v4.bad)
                Text("Este boleto no se puede mostrar. Actualiza tus boletos con señal.")
                    .font(V4Rol.etiqueta.font)
                    .foregroundStyle(Color.black)
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
            }
        } else {
            ProgressView().tint(Color.black)
        }
    }

    /// El aro: una pista tenue y, encima, el tramo que queda de la ventana; pasa a ámbar en los últimos 3 s. Se repinta cuatro veces por
    /// segundo (solo mientras la pantalla se ve).
    private var anilloDeRenovacion: some View {
        let c: V4Colores = piel.v4
        return TimelineView(.periodic(from: Date(), by: 0.25)) { (_: TimelineViewDefaultContext) in
            let faltan: Int64 = RotatingTicketCode.millisUntilNextWindow(RotatingTicketCode.ahoraMillis())
            let avance: Double = V4BoletoLogica.avance(milisRestantes: faltan, segundosTotales: RotatingTicketCode.rotationSeconds)
            let porVencer: Bool = modelo.segundosRestantes <= V4BoletoLogica.segundosDeAviso
            ZStack {
                Circle().stroke(V4Oro.c300.opacity(0.22), lineWidth: 3)
                Circle()
                    .trim(from: 0, to: CGFloat(avance))
                    .stroke(porVencer ? c.warn : V4Oro.c300, style: StrokeStyle(lineWidth: 3, lineCap: .round))
                    .rotationEffect(.degrees(-90))
            }
        }
        .frame(width: anillo, height: anillo)
        .accessibilityHidden(true)
    }

    /// «● Listo para entrar, con o sin señal». Cuánto falta para el siguiente código lo dice el anillo (y VoiceOver, con segundos).
    private var estado: some View {
        let c: V4Colores = piel.v4
        return HStack(alignment: .firstTextBaseline, spacing: V4Espacio.s2) {
            Circle().fill(sincronizada ? V4Modulos.esmeralda : c.warn).frame(width: 9, height: 9)
            Text(V4BoletoLogica.listo(sincronizada: sincronizada))
                .font(Font.custom(V4Fuente.semibold, size: 15, relativeTo: .subheadline))
                .foregroundStyle(sincronizada ? Color.white : c.warn)
                .v4Lineas(2)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(V4BoletoLogica.vozDelEstado(segundos: modelo.segundosRestantes, sincronizada: sincronizada))
    }
}

/// El lugar del QR cuando el boleto ya no abre la puerta: el estado con su color y una frase, del mismo alto que la placa.
struct V4BoletoInactivo: View {
    @Environment(\.piel) private var piel
    let boleto: WalletTicket
    let lado: CGFloat

    var body: some View {
        let estado: EstadoBoletoInactivo = CompradorBoletosLogica.estadoInactivo(boleto)
        let color: Color = BoletoInactivoView.color(de: boleto, piel: piel)
        let forma: RoundedRectangle = RoundedRectangle(cornerRadius: V4Radio.lg + 4, style: .continuous)
        return VStack(spacing: V4Espacio.s2) {
            IconoBT(estado.icono, tam: 52)
                .font(.system(size: 48, weight: .semibold))
                .foregroundStyle(color)
            Text(estado.titulo)
                .font(Font.custom(V4Fuente.anchoSemibold, size: 22, relativeTo: .title3))
                .foregroundStyle(Color.white)
                .multilineTextAlignment(.center)
            Text(estado.detalle)
                .font(V4Rol.cuerpo.font)
                .foregroundStyle(Color.white.opacity(0.7))
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.horizontal, V4Espacio.s4)
        }
        .frame(maxWidth: .infinity, minHeight: lado * 1.1 + V4Espacio.s4 + 24)
        .background(forma.fill(Color.white.opacity(0.06)))
        .overlay(forma.strokeBorder(Color.white.opacity(0.12), lineWidth: 1))
        .accessibilityElement(children: .combine)
    }
}

// MARK: Tarjeta negra

/// Todo lo que lleva la tarjeta de UN boleto: se arma en `BoletoDetalleView` con los datos de siempre.
struct V4BoletoDatos {
    let boleto: WalletTicket
    let eventId: String
    let titulo: String
    /// «sáb 27 feb · 21:00» (en la zona horaria del evento); vacío si no hay fecha.
    let fecha: String
    let recinto: String?
    let modo: V4PortadaModo
    let fuente: V4ArteFuente
    let glifo: String
    let credito: V4CreditoDeArte?
    let celdas: [CeldaBoleto]
    let ubicacion: String
    let titular: String
    let sincronizada: Bool
    /// La foto va arriba a todo lo ancho con el nombre encima; `false` con un cartel con letras o sin imagen (nunca se le escribe encima).
    let conPortada: Bool
    /// Con esto, el titular lleva «Cambiar»; `nil` = solo se lee.
    let alEditarTitular: (() -> Void)?
}

struct V4BoletoTarjeta: View {
    @Environment(\.piel) private var piel
    @Environment(\.accessibilityReduceMotion) private var sinMovimiento
    let datos: V4BoletoDatos
    /// Ancho de la tarjeta: de él salen la columna del título y el lado del QR.
    let ancho: CGFloat

    /// La placa del QR: grande para leerse de una pasada en la puerta, sin pasarse del ancho del teléfono. En una tarjeta ancha (tableta)
    /// crece hasta 252 pt: el QR es lo que se enseña en la puerta, no debe quedar chico en un iPad.
    private var ladoDelQR: CGFloat {
        V4BoletoLogica.ladoDelQR(ancho: ancho)
    }

    /// El ancho del cartel chico (84) y el aire que se le deja: el título nunca pasa por debajo de él.
    private var reservaDelCartel: CGFloat { datos.modo == .cartel ? V4BoletoLogica.anchoDelCartel + V4Espacio.s3 : 0 }

    var body: some View {
        let c: V4Colores = piel.v4
        let forma: RoundedRectangle = RoundedRectangle(cornerRadius: V4Radio.xxl, style: .continuous)
        VStack(spacing: 0) {
            if datos.conPortada { portada } else { cabeza }
            celdas
                .padding(.horizontal, V4Espacio.s5)
                .padding(.top, V4Espacio.s3)
                .padding(.bottom, V4Espacio.s2)
            V4Rasgado()
            cuerpo
        }
        .frame(maxWidth: .infinity)
        .background(alignment: .topTrailing) { fondoDeFoto }
        .background(forma.fill(V4Negro.boleto))
        .clipShape(forma)
        .overlay(forma.strokeBorder(V4Oro.c300.opacity(c.oscuro ? 0.34 : 0.24), lineWidth: 1))
        .accessibilityElement(children: .contain)
    }

    // MARK: Foto

    /// La foto va a la derecha (252 pt de ancho, 36 pt fuera del borde) y se desvanece hacia la izquierda y hacia abajo: el título y la
    /// fecha nunca quedan sobre la cara.
    @ViewBuilder
    private var fondoDeFoto: some View {
        if datos.modo == .foto, !datos.conPortada {
            V4Arte(datos.fuente, glifo: datos.glifo)
                .frame(width: 252, height: 300)
                .mask {
                    LinearGradient(
                        stops: [
                            .init(color: Color.clear, location: 0),
                            .init(color: Color.black, location: 0.42),
                            .init(color: Color.black, location: 1),
                        ],
                        startPoint: .leading, endPoint: .trailing)
                    .mask(
                        LinearGradient(
                            stops: [
                                .init(color: Color.black, location: 0),
                                .init(color: Color.black, location: 0.58),
                                .init(color: Color.clear, location: 0.86),
                            ],
                            startPoint: .top, endPoint: .bottom))
                }
                .offset(x: 36)
                .accessibilityHidden(true)
        }
    }

    // MARK: Portada

    /// La foto del evento a todo lo ancho, con el nombre, cuándo y dónde sobre su parte de abajo, que se funde con el negro del boleto.
    private var portada: some View {
        let partes: (principal: String, secundario: String?) = V4EventoLogica.partirTitulo(datos.titulo)
        let fecha: String = datos.fecha.prefix(1).uppercased() + String(datos.fecha.dropFirst())
        let donde: String = [fecha, datos.recinto ?? ""].filter { (t: String) -> Bool in !t.isEmpty }.joined(separator: " · ")
        return VStack(alignment: .leading, spacing: V4Espacio.s1) {
            Spacer(minLength: 96)
            V4TextoSinCortes(partes.principal, rol: V4Rol.titulo, maxLineas: 3, minimo: 0.5)
                .foregroundStyle(Color.white)
                .accessibilityAddTraits(.isHeader)
            if let secundario = partes.secundario {
                Text(secundario)
                    .font(V4Rol.fuerte.font)
                    .foregroundStyle(V4Oro.c300)
                    .v4Lineas(2)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if !donde.isEmpty {
                V4Renglones(linea: donde)
                    .font(V4Rol.cuerpo.font)
                    .foregroundStyle(Color.white.opacity(0.82))
                    .v4Lineas(3)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if let credito = datos.credito {
                lineaDeCredito(credito)
            }
        }
        .padding(.horizontal, V4Espacio.s5)
        .padding(.bottom, V4Espacio.s1)
        .frame(maxWidth: .infinity, minHeight: min(300, max(200, ancho * 0.6)), alignment: .bottomLeading)
        .background {
            ZStack {
                V4Arte(datos.fuente, glifo: datos.glifo)
                LinearGradient(
                    stops: [
                        .init(color: V4Negro.boleto.opacity(0), location: 0),
                        .init(color: V4Negro.boleto.opacity(0), location: 0.35),
                        .init(color: V4Negro.boleto.opacity(0.86), location: 0.80),
                        .init(color: V4Negro.boleto, location: 1),
                    ],
                    startPoint: .top, endPoint: .bottom)
            }
            .accessibilityHidden(true)
        }
    }

    // MARK: Cabeza: marca, título, cuándo y dónde

    private var cabeza: some View {
        let partes: (principal: String, secundario: String?) = V4EventoLogica.partirTitulo(datos.titulo)
        return ZStack(alignment: .topLeading) {
            VStack(alignment: .leading, spacing: V4Espacio.s2) {
                LogoMarca(lado: 40)
                    .padding(.bottom, V4Espacio.s2)
                // El título va completo y a un lado del cartel, nunca detrás de él; una palabra larga baja de tamaño antes de partirse.
                V4TextoSinCortes(partes.principal, rol: V4Rol.titulo, maxLineas: 3, minimo: 0.5)
                    .foregroundStyle(Color.white)
                    .padding(.trailing, reservaDelCartel)
                    .accessibilityAddTraits(.isHeader)
                if let secundario = partes.secundario {
                    Text(secundario)
                        .font(V4Rol.fuerte.font)
                        .foregroundStyle(V4Oro.c300)
                        .v4Lineas(2)
                        .fixedSize(horizontal: false, vertical: true)
                        .padding(.trailing, reservaDelCartel)
                }
                Spacer(minLength: V4Espacio.s4)
                VStack(alignment: .leading, spacing: 2) {
                    if !datos.fecha.isEmpty {
                        Text(datos.fecha)
                            .font(V4Rol.fuerte.font)
                            .foregroundStyle(Color.white)
                            // Dos renglones: con «· hora de Cancún» detrás la fecha no se corta con puntos suspensivos.
                            .v4Lineas(2)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    if let recinto = datos.recinto, !recinto.isEmpty {
                        Text(recinto)
                            .font(V4Rol.cuerpo.font)
                            .foregroundStyle(Color.white.opacity(0.72))
                            .v4Lineas(2)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
            }
            .frame(maxWidth: datos.modo == .foto ? ancho * 0.64 : .infinity, alignment: .leading)
            .padding(V4Espacio.s5)
            .frame(maxWidth: .infinity, minHeight: 214, alignment: .topLeading)
            if datos.modo == .cartel {
                cartelChico
                    .padding(V4Espacio.s5)
                    .frame(maxWidth: .infinity, alignment: .topTrailing)
            }
            if datos.modo == .foto, let credito = datos.credito {
                lineaDeCredito(credito)
                    .padding(.trailing, V4Espacio.s3)
                    .padding(.top, 168)
                    .frame(maxWidth: .infinity, alignment: .topTrailing)
            }
        }
    }

    /// Un cartel que no es una foto de la persona (un póster con letras): va chico y entero, a la derecha, sin desvanecerse.
    private var cartelChico: some View {
        V4Arte(datos.fuente, glifo: datos.glifo)
            .frame(width: V4BoletoLogica.anchoDelCartel, height: 112)
            .clipShape(RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous).strokeBorder(Color.white.opacity(0.16), lineWidth: 1))
            .accessibilityHidden(true)
    }

    private func lineaDeCredito(_ credito: V4CreditoDeArte) -> some View {
        let texto: Text = Text(credito.texto)
            .font(Font.custom(V4Fuente.regular, size: 11, relativeTo: .caption2))
        return Group {
            if let url = credito.url {
                CreditoDeFoto(credito: credito.texto, fuente: url) { texto.underline() }
            } else {
                texto
            }
        }
        .foregroundStyle(Color.white.opacity(0.78))
        .lineLimit(1)
        .dynamicTypeSize(...DynamicTypeSize.xLarge)
        .frame(maxWidth: ancho * 0.46, alignment: .trailing)
        .padding(.horizontal, V4Espacio.s2)
        .padding(.vertical, 2)
        .background(Capsule(style: .continuous).fill(Color.black.opacity(0.32)))
    }

    // MARK: Cuerpo: QR, zona/fila/asiento y titular

    private var cuerpo: some View {
        VStack(spacing: V4Espacio.s4) {
            if datos.boleto.esUtilizable {
                V4BoletoCodigo(boleto: datos.boleto, eventId: datos.eventId, lado: ladoDelQR, sincronizada: datos.sincronizada)
                    .padding(.top, V4Espacio.s2)
            } else {
                V4BoletoInactivo(boleto: datos.boleto, lado: ladoDelQR)
                    .padding(.top, V4Espacio.s2)
            }
            Rectangle().fill(Color.white.opacity(0.14)).frame(height: 1)
            titular
        }
        .padding(.horizontal, V4Espacio.s5)
        .padding(.bottom, V4Espacio.s5)
        .padding(.top, V4Espacio.s2)
    }

    private var celdas: some View {
        let lista: [CeldaBoleto] = datos.celdas.isEmpty
            ? [CeldaBoleto(etiqueta: "Acceso", valor: datos.ubicacion)]
            : datos.celdas
        return V4FilaAdaptable(alineacion: .top, espacio: V4Espacio.s4) {
            ForEach(lista, id: \.etiqueta) { (celda: CeldaBoleto) in
                VStack(alignment: .leading, spacing: 2) {
                    Text(celda.etiqueta)
                        .font(V4Rol.etiqueta.font)
                        .foregroundStyle(Color.white.opacity(0.62))
                    Text(celda.valor)
                        .v4(.cifraM)
                        .foregroundStyle(Color.white)
                        .lineLimit(2)
                        .minimumScaleFactor(0.6)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .frame(maxWidth: celda.etiqueta == "Zona" || celda.etiqueta == "Acceso" ? CGFloat.infinity : nil, alignment: .leading)
                .layoutPriority(celda.etiqueta == "Zona" || celda.etiqueta == "Acceso" ? 1 : 2)
                .accessibilityElement(children: .combine)
            }
            if lista.count < 3 { Spacer(minLength: 0).frame(maxHeight: 0) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var titular: some View {
        V4FilaAdaptable {
            VStack(alignment: .leading, spacing: 2) {
                Text("Titular")
                    .font(V4Rol.etiqueta.font)
                    .foregroundStyle(Color.white.opacity(0.62))
                Text(datos.titular)
                    .font(V4Rol.fuerte.font)
                    .foregroundStyle(Color.white)
                    .lineLimit(2)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityElement(children: .combine)
            if let alEditar = datos.alEditarTitular {
                Button {
                    Haptica.toque(.light)
                    alEditar()
                } label: {
                    Text("Cambiar")
                        .font(V4Rol.fuerte.font)
                        .foregroundStyle(V4Oro.c300)
                        .frame(minWidth: V4Espacio.toque, minHeight: V4Espacio.toque)
                        .contentShape(Rectangle())
                }
                .buttonStyle(V4EstiloPulsado(hundimiento: 0.95))
                .accessibilityLabel("Cambiar el nombre del titular")
                .accessibilityIdentifier("boleto.titular.cambiar")
            }
        }
    }
}

// MARK: Puntos del carrusel

/// La página elegida es una píldora de tinta; las demás, puntos. Con un solo boleto no se dibujan.
struct V4PuntosDelCarrusel: View {
    @Environment(\.piel) private var piel
    let total: Int
    let actual: Int

    var body: some View {
        let c: V4Colores = piel.v4
        HStack(spacing: 6) {
            ForEach(0..<max(total, 0), id: \.self) { (i: Int) in
                Capsule(style: .continuous)
                    .fill(i == actual ? c.ink : c.line2)
                    .frame(width: i == actual ? 26 : 8, height: 8)
            }
        }
        .animation(.easeOut(duration: 0.18), value: actual)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(BoletoLegible.pistaDeDeslizar(actual: actual, total: total))
    }
}

// MARK: Acciones

/// El ícono de una acción: la imagen del set de módulos si ya está en el catálogo y, mientras no, un tile del color del módulo con su glifo.
struct V4IconoDeAccion: View {
    let clave: String
    let glifo: String
    let color: Color
    var lado: CGFloat = 34

    var body: some View {
        if V4IconoModulo.tieneImagen(clave) {
            V4IconoModulo(clave, lado: lado)
        } else {
            let forma: RoundedRectangle = RoundedRectangle(cornerRadius: lado * V4Radio.tile, style: .continuous)
            ZStack {
                forma.fill(LinearGradient(colors: [color.opacity(0.86), color], startPoint: .top, endPoint: .bottom))
                forma.strokeBorder(Color.white.opacity(0.2), lineWidth: 1)
                V4Glifo(glifo, .relleno, tam: lado * 0.54)
                    .foregroundStyle(Color.white)
            }
            .frame(width: lado, height: lado)
            .shadow(color: color.opacity(0.3), radius: lado * 0.18, x: 0, y: lado * 0.1)
            .accessibilityHidden(true)
        }
    }
}

/// Cuánto ocupa una píldora de acción: lo natural (ícono de 34 y letra de 16), una versión compacta o, si ni así cabe, la que se reparte el
/// ancho y encoge la letra.
enum V4AjusteDePildora {
    case natural
    case compacta
    case flexible
}

/// Una píldora blanca con el ícono de su módulo y su nombre. Apagada baja a 40 %, como el resto de las acciones.
struct V4PildoraDeAccion: View {
    @Environment(\.piel) private var piel
    @Environment(\.isEnabled) private var habilitada
    let titulo: String
    let clave: String
    let glifo: String
    let color: Color
    var ajuste: V4AjusteDePildora = .natural

    private var lado: CGFloat { ajuste == .natural ? 34 : 30 }
    private var letra: CGFloat { ajuste == .natural ? 16 : 14.5 }

    var body: some View {
        let c: V4Colores = piel.v4
        HStack(spacing: ajuste == .natural ? V4Espacio.s2 : 6) {
            V4IconoDeAccion(clave: clave, glifo: glifo, color: color, lado: lado)
            Text(titulo)
                .font(Font.custom(V4Fuente.semibold, size: letra, relativeTo: .body))
                .foregroundStyle(c.tx)
                .lineLimit(1)
                .minimumScaleFactor(ajuste == .flexible ? 0.7 : 1)
        }
        .padding(.leading, ajuste == .natural ? V4Espacio.s2 : 6)
        .padding(.trailing, ajuste == .natural ? 14 : V4Espacio.s3)
        .frame(maxWidth: ajuste == .flexible ? CGFloat.infinity : nil, minHeight: 56)
        .fixedSize(horizontal: ajuste != .flexible, vertical: false)
        .background(Capsule(style: .continuous).fill(c.card).v4Sombra(1, radio: 18, c))
        .overlay { if c.oscuro { Capsule(style: .continuous).strokeBorder(c.line, lineWidth: 1) } }
        .contentShape(Capsule(style: .continuous))
        .opacity(habilitada ? 1 : 0.4)
    }
}

/// Un acceso del boleto: el ícono de su módulo y su nombre debajo. Apagado baja a 40 %.
struct V4AccesoDelBoleto: View {
    @Environment(\.piel) private var piel
    @Environment(\.isEnabled) private var habilitado
    let titulo: String
    let clave: String
    let glifo: String
    let color: Color

    var body: some View {
        VStack(spacing: V4Espacio.s2) {
            V4IconoDeAccion(clave: clave, glifo: glifo, color: color, lado: 52)
            Text(titulo)
                .font(Font.custom(V4Fuente.semibold, size: 14, relativeTo: .subheadline))
                .foregroundStyle(piel.v4.tx)
                .lineLimit(2)
                .minimumScaleFactor(0.8)
                .multilineTextAlignment(.center)
        }
        .padding(.vertical, V4Espacio.s2)
        .frame(maxWidth: .infinity, minHeight: 88, alignment: .top)
        .contentShape(Rectangle())
        .opacity(habilitado ? 1 : 0.4)
    }
}

// MARK: Datos de apoyo

/// Puerta, tipo de boleto, el código del boleto (se copia, para soporte o la puerta), la nota de que el QR se genera en el teléfono y el
/// código de la orden. Lo mismo de siempre, en una tarjeta.
struct V4BoletoDetalles: View {
    @Environment(\.piel) private var piel
    let boleto: WalletTicket
    /// El folio de la orden (para copiarlo); `nil` si el boleto no lo trae.
    let folio: String?

    @State private var codigoCopiado = false
    @State private var folioCopiado = false

    private var puerta: String? { CompradorBoletosLogica.puerta(boleto.gate) }
    private var tipoAMostrar: String? {
        CompradorBoletosLogica.tipoVisible(tipo: boleto.ticketType, zona: boleto.section, fila: boleto.row)
    }
    private var hayCodigo: Bool { !boleto.code.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }

    var body: some View {
        let c: V4Colores = piel.v4
        V4Tarjeta(relleno: V4Espacio.s4) {
            VStack(alignment: .leading, spacing: V4Espacio.s4) {
                if let puerta {
                    dato(titulo: "Puerta", valor: puerta)
                }
                if tipoAMostrar != nil || boleto.buyerType != nil {
                    tipo
                }
                if hayCodigo {
                    filaDeCopia(
                        titulo: BoletoRonda8.tituloCodigoBoleto, ayuda: BoletoRonda8.ayudaCodigoBoleto, copiado: codigoCopiado,
                        etiqueta: codigoCopiado ? "Código copiado" : "Copiar el código completo del boleto", id: nil
                    ) { copiar(boleto.code, marca: $codigoCopiado) }
                    .contextMenu {
                        Button("Copiar código completo") { copiar(boleto.code, marca: $codigoCopiado) }
                    }
                }
                if let folio {
                    filaDeCopia(
                        titulo: BoletoRonda8.tituloCodigoOrden, ayuda: BoletoRonda8.ayudaCodigoOrden, copiado: folioCopiado,
                        etiqueta: "Copiar el código de orden", id: "boleto.copiar-codigo-orden"
                    ) { copiar(folio, marca: $folioCopiado) }
                }
                if boleto.esUtilizable {
                    Rectangle().fill(c.line).frame(height: 1)
                    nota
                }
            }
        }
    }

    private func dato(titulo: String, valor: String) -> some View {
        let c: V4Colores = piel.v4
        return VStack(alignment: .leading, spacing: 2) {
            Text(titulo)
                .font(V4Rol.etiqueta.font)
                .foregroundStyle(c.tx3)
            Text(valor)
                .font(V4Rol.fuerte.font)
                .foregroundStyle(c.tx)
                .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
    }

    private var tipo: some View {
        V4FilaAdaptable {
            dato(titulo: "Tipo de boleto", valor: tipoAMostrar ?? (boleto.ticketType ?? "General"))
            if let comprador = boleto.buyerType {
                V4Chip(texto: comprador, tono: .neutro)
            }
        }
    }

    private func filaDeCopia(
        titulo: String, ayuda: String, copiado: Bool, etiqueta: String, id: String?, accion: @escaping () -> Void
    ) -> some View {
        let c: V4Colores = piel.v4
        let boton: some View = Button {
            accion()
        } label: {
            V4Glifo(copiado ? "check-circle" : "copy", .relleno, tam: 22)
                .foregroundStyle(copiado ? c.ok : c.tx2)
                .frame(width: V4Espacio.toque, height: V4Espacio.toque)
                .contentShape(Rectangle())
        }
        .buttonStyle(V4EstiloPulsado(hundimiento: 0.92))
        .accessibilityLabel(etiqueta)
        return HStack(spacing: V4Espacio.s3) {
            VStack(alignment: .leading, spacing: 2) {
                Text(titulo)
                    .font(V4Rol.fuerte.font)
                    .foregroundStyle(c.tx)
                Text(ayuda)
                    .font(V4Rol.meta.font)
                    .foregroundStyle(c.tx3)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            if let id {
                boton.accessibilityIdentifier(id)
            } else {
                boton
            }
        }
    }

    private var nota: some View {
        let c: V4Colores = piel.v4
        return HStack(alignment: .top, spacing: V4Espacio.s3) {
            V4Glifo("shield-check", .relleno, tam: 22)
                .foregroundStyle(c.goldText)
            Text("El código se genera en este \(TextosSalida.aparatoActual()). Una captura no sirve: caduca en \(RotatingTicketCode.rotationSeconds) segundos.")
                .font(V4Rol.meta.font)
                .foregroundStyle(c.tx2)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    private func copiar(_ texto: String, marca: Binding<Bool>) {
        // Todo en el actor principal (portapapeles, vibración y el estado de la pantalla), sin depender de dónde se llame.
        Task { @MainActor in
            UIPasteboard.general.string = texto
            Haptica.toque(.light)
            marca.wrappedValue = true
            try? await Task.sleep(nanoseconds: 2_000_000_000)
            marca.wrappedValue = false
        }
    }
}
