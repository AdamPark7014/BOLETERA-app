import SwiftUI

// Compra terminada, sistema v4 (maqueta 15-confirmacion). El boleto es el protagonista: un sello chico, «¡Listo!» y la tarjeta negra con
// lo que se pagó. Los datos son los de siempre (`ResumenDeConfirmacion` y el modelo del pago): nada se calcula aquí.

// MARK: Lógica

/// Lo que cambia de un evento a otro en la tarjeta: cómo se compone la portada y de dónde sale la imagen.
struct V4CompraPortada: Equatable {
    let modo: V4PortadaModo
    let fuente: V4ArteFuente
    let glifo: String
    let credito: V4CreditoDeArte?
}

enum V4CompraLogica {

    /// La portada de la tarjeta: foto de la persona (con su crédito), cartel chico o nada; la misma regla del boleto.
    static func portada(evento: EventoCatalogo, escala: CGFloat) -> V4CompraPortada {
        let modo: V4PortadaModo = V4InicioBoletoLogica.modoDePortada(artwork: evento.artwork, imagen: evento.image)
        let glifo: String = V4Imagen.glifo(evento)
        switch modo {
        case .foto:
            let variante: String = evento.artwork.flatMap { (a: EventoArte) -> String? in V4InicioBoletoLogica.varianteDeFoto(a) } ?? "poster"
            let credito: V4CreditoDeArte? = evento.artwork?.creditoVisible.map { (texto: String) -> V4CreditoDeArte in
                V4CreditoDeArte(texto: texto, url: evento.artwork?.enlaceDelCredito)
            }
            return V4CompraPortada(
                modo: modo, fuente: V4Imagen.fuente(evento, variante: variante, ancho: 252, escala: escala), glifo: glifo, credito: credito)
        case .cartel:
            let variante: String = evento.artwork.flatMap { (a: EventoArte) -> String? in V4InicioBoletoLogica.varianteDeCartel(a) } ?? "poster"
            return V4CompraPortada(
                modo: modo, fuente: V4Imagen.fuente(evento, variante: variante, ancho: 92, escala: escala), glifo: glifo, credito: nil)
        case .banda, .sinImagen:
            return V4CompraPortada(modo: modo, fuente: .ninguna, glifo: glifo, credito: nil)
        }
    }

    /// El titular de lo comprado: quien paga (los boletos nacen a su nombre). Sin nombre, el correo.
    static func titular(nombre: String, correo: String) -> String {
        let n: String = nombre.trimmingCharacters(in: .whitespacesAndNewlines)
        return n.isEmpty ? correo.trimmingCharacters(in: .whitespacesAndNewlines) : n
    }
}

// MARK: Tarjeta negra

/// Todo lo que lleva la tarjeta de la compra.
struct V4CompraDatos {
    let titulo: String
    /// «sáb 27 feb · 21:00»; vacío si no hay fecha.
    let fecha: String
    let recinto: String?
    let portada: V4CompraPortada
    /// «$3,348.00» (el del servidor); `nil` si no se conoce.
    let total: String?
    let folio: String?
    let zona: String
    /// «Fila A · Asiento 3, Fila A · Asiento 4»; `nil` en admisión general.
    let lugares: String?
    let titular: String
    /// «2 boletos».
    let cantidad: String
}

struct V4CompraTarjeta: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoDeLetra
    let datos: V4CompraDatos
    let ancho: CGFloat

    /// Letra grande: la tarjeta pasa a una sola columna y la foto o el cartel se quitan de detrás del texto (que ya ocupa todo el ancho).
    private var letraGrande: Bool { Adaptable.esLetraGrande(tamanoDeLetra) }

    private var modoDePortada: V4PortadaModo {
        letraGrande && (datos.portada.modo == .foto || datos.portada.modo == .cartel) ? .sinImagen : datos.portada.modo
    }

    var body: some View {
        let c: V4Colores = piel.v4
        let forma: RoundedRectangle = RoundedRectangle(cornerRadius: V4Radio.xxl, style: .continuous)
        VStack(spacing: 0) {
            cabeza
            V4Rasgado()
            cuerpo
        }
        .frame(maxWidth: .infinity)
        .background(alignment: .topTrailing) { fondoDeFoto }
        .background(forma.fill(V4Negro.boleto))
        .clipShape(forma)
        .overlay(forma.strokeBorder(V4Oro.c300.opacity(c.oscuro ? 0.34 : 0.24), lineWidth: 1))
        .v4Sombra(2, radio: V4Radio.xxl, c)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("checkout.resumen")
    }

    // MARK: Foto

    @ViewBuilder
    private var fondoDeFoto: some View {
        if modoDePortada == .foto {
            V4Arte(datos.portada.fuente, glifo: datos.portada.glifo)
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

    // MARK: Cabeza

    private var cabeza: some View {
        let partes: (principal: String, secundario: String?) = V4EventoLogica.partirTitulo(datos.titulo)
        return ZStack(alignment: .topLeading) {
            VStack(alignment: .leading, spacing: V4Espacio.s2) {
                LogoMarca(lado: 40)
                    .padding(.bottom, V4Espacio.s2)
                Text(partes.principal)
                    .v4(.titulo)
                    .foregroundStyle(Color.white)
                    .lineLimit(3)
                    .minimumScaleFactor(0.62)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityAddTraits(.isHeader)
                if let secundario = partes.secundario {
                    Text(secundario)
                        .font(V4Rol.fuerte.font)
                        .foregroundStyle(V4Oro.c300)
                        .lineLimit(2)
                        .fixedSize(horizontal: false, vertical: true)
                }
                Spacer(minLength: V4Espacio.s4)
                VStack(alignment: .leading, spacing: 2) {
                    if !datos.fecha.isEmpty {
                        Text(datos.fecha)
                            .font(V4Rol.fuerte.font)
                            .foregroundStyle(Color.white)
                            // Dos renglones: con «· hora de Cancún» detrás la fecha no se corta con puntos suspensivos.
                            .lineLimit(2)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    if let recinto = datos.recinto, !recinto.isEmpty {
                        Text(recinto)
                            .font(V4Rol.cuerpo.font)
                            .foregroundStyle(Color.white.opacity(0.72))
                            .lineLimit(2)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
            }
            .frame(maxWidth: modoDePortada == .foto ? ancho * 0.64 : .infinity, alignment: .leading)
            .padding(V4Espacio.s5)
            .frame(maxWidth: .infinity, minHeight: 214, alignment: .topLeading)
            if modoDePortada == .cartel {
                V4Arte(datos.portada.fuente, glifo: datos.portada.glifo)
                    .frame(width: 84, height: 112)
                    .clipShape(RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous))
                    .overlay(
                        RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous).strokeBorder(Color.white.opacity(0.16), lineWidth: 1)
                    )
                    .accessibilityHidden(true)
                    .padding(V4Espacio.s5)
                    .frame(maxWidth: .infinity, alignment: .topTrailing)
            }
            if modoDePortada == .foto, let credito = datos.portada.credito {
                lineaDeCredito(credito)
                    .padding(.trailing, V4Espacio.s3)
                    .padding(.top, 168)
                    .frame(maxWidth: .infinity, alignment: .topTrailing)
            }
        }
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
        .frame(maxWidth: ancho * 0.46, alignment: .trailing)
        .padding(.horizontal, V4Espacio.s2)
        .padding(.vertical, 2)
        .background(Capsule(style: .continuous).fill(Color.black.opacity(0.32)))
    }

    // MARK: Cuerpo

    private var cuerpo: some View {
        VStack(alignment: .leading, spacing: V4Espacio.s4) {
            if let total = datos.total {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Total pagado")
                        .font(V4Rol.etiqueta.font)
                        .foregroundStyle(Color.white.opacity(0.62))
                    Text(total)
                        .v4(.cifraXL)
                        .foregroundStyle(V4Oro.c200)
                        .lineLimit(1)
                        .minimumScaleFactor(0.5)
                }
                .accessibilityElement(children: .combine)
                separador
            }
            if let folio = datos.folio {
                V4CompraFolio(folio: folio)
                separador
            }
            celdas
            separador
            titular
        }
        .padding(.horizontal, V4Espacio.s5)
        .padding(.bottom, V4Espacio.s5)
        .padding(.top, V4Espacio.s3)
    }

    private var separador: some View {
        Rectangle().fill(Color.white.opacity(0.14)).frame(height: 1)
    }

    private var celdas: some View {
        let disposicion: AnyLayout = letraGrande
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: V4Espacio.s4))
            : AnyLayout(HStackLayout(alignment: .top, spacing: V4Espacio.s5))
        return disposicion {
            celda("Zona", datos.zona)
                .frame(maxWidth: .infinity, alignment: .leading)
                .layoutPriority(1)
            if let lugares = datos.lugares {
                celda("Lugares", lugares, letra: V4Rol.fuerte)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
    }

    private func celda(_ etiqueta: String, _ valor: String, letra: V4Rol = .cifraM) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(etiqueta)
                .font(V4Rol.etiqueta.font)
                .foregroundStyle(Color.white.opacity(0.62))
            Text(valor)
                .v4(letra)
                .foregroundStyle(Color.white)
                .lineLimit(4)
                .minimumScaleFactor(0.7)
                .fixedSize(horizontal: false, vertical: true)
        }
        .accessibilityElement(children: .combine)
    }

    private var titular: some View {
        let disposicion: AnyLayout = letraGrande
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: V4Espacio.s2))
            : AnyLayout(HStackLayout(alignment: .lastTextBaseline, spacing: V4Espacio.s3))
        return disposicion {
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
            Text(datos.cantidad)
                .font(V4Rol.fuerte.font)
                .foregroundStyle(V4Oro.c300)
        }
    }
}

/// «Folio · BT-0227-48213» con su botón de copiar (para hablar con soporte).
struct V4CompraFolio: View {
    @Environment(\.dynamicTypeSize) private var tamanoDeLetra
    @State private var copiado = false
    let folio: String

    var body: some View {
        if Adaptable.esLetraGrande(tamanoDeLetra) {
            // Letra grande: el folio ocupa su renglón y el botón de copiar se queda al lado de la etiqueta.
            VStack(alignment: .leading, spacing: V4Espacio.s1) {
                HStack(spacing: V4Espacio.s3) {
                    Text("Folio")
                        .font(V4Rol.etiqueta.font)
                        .foregroundStyle(Color.white.opacity(0.62))
                    Spacer(minLength: V4Espacio.s2)
                    botonCopiar
                }
                textoDelFolio
            }
            .task(id: copiado) { await apagarElAviso() }
        } else {
            HStack(spacing: V4Espacio.s3) {
                Text("Folio")
                    .font(V4Rol.etiqueta.font)
                    .foregroundStyle(Color.white.opacity(0.62))
                Spacer(minLength: V4Espacio.s2)
                textoDelFolio
                botonCopiar
            }
            .task(id: copiado) { await apagarElAviso() }
        }
    }

    private var textoDelFolio: some View {
        Text(folio)
            .font(Font.custom(V4Fuente.mono, size: 16, relativeTo: .body))
            .foregroundStyle(Color.white)
            .lineLimit(1)
            .minimumScaleFactor(0.7)
            .textSelection(.enabled)
    }

    private func apagarElAviso() async {
        guard copiado else { return }
        try? await Task.sleep(nanoseconds: 2_000_000_000)
        copiado = false
    }

    private var botonCopiar: some View {
        Button {
            UIPasteboard.general.string = folio
            copiado = true
            Haptica.toque(.light)
        } label: {
            Group {
                if copiado {
                    V4Glifo("check", .negrita, tam: 18)
                } else {
                    V4Glifo("copy", .relleno, tam: 18)
                }
            }
            .foregroundStyle(copiado ? V4Oro.c200 : Color.white.opacity(0.72))
            .frame(width: V4Espacio.toqueMinimo, height: V4Espacio.toqueMinimo)
            .contentShape(Rectangle())
        }
        .buttonStyle(V4EstiloPulsado(hundimiento: 0.92))
        .accessibilityLabel(copiado ? "Folio copiado" : "Copiar el folio")
        .accessibilityIdentifier("checkout.copiar-folio")
    }
}

// MARK: Pantalla

/// El sello chico del color del evento y, a su lado, «¡Listo!» y la frase.
struct V4CompraEncabezado: View {
    @Environment(\.piel) private var piel
    @Environment(\.v4Tinte) private var tinte
    @Environment(\.dynamicTypeSize) private var tamanoDeLetra
    @Environment(\.accessibilityReduceMotion) private var sinMovimiento
    @State private var visible = false

    var body: some View {
        let c: V4Colores = piel.v4
        // Letra grande: el sello va arriba y el texto debajo, a todo el ancho.
        let disposicion: AnyLayout = Adaptable.esLetraGrande(tamanoDeLetra)
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: V4Espacio.s3))
            : AnyLayout(HStackLayout(alignment: .center, spacing: V4Espacio.s4))
        disposicion {
            ZStack {
                Circle().fill(LinearGradient(colors: [tinte.ev, tinte.evDeepAlto], startPoint: .top, endPoint: .bottom))
                Circle().strokeBorder(Color.white.opacity(0.22), lineWidth: 1)
                V4Glifo("check", .negrita, tam: 28).foregroundStyle(Color.white)
            }
            .frame(width: 64, height: 64)
            .shadow(color: tinte.evGlow, radius: 14, x: 0, y: 8)
            .scaleEffect(visible || sinMovimiento ? 1 : 0.6)
            .opacity(visible || sinMovimiento ? 1 : 0)
            .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: V4Espacio.s1) {
                Text("¡Listo!")
                    .v4(.titulo)
                    .foregroundStyle(c.tx)
                    .accessibilityAddTraits(.isHeader)
                    .accessibilityIdentifier("checkout.pagado")
                Text("Pago confirmado. Tus boletos ya están en tu cuenta.")
                    .font(V4Rol.cuerpo.font)
                    .foregroundStyle(c.tx2)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .onAppear {
            Haptica.exito()
            withAnimation(V4Mov.resorte) { visible = true }
        }
    }
}

/// La compra terminada completa: encabezado, tarjeta, «Ver mis boletos», calendario y «Seguir explorando».
@MainActor
struct V4CompraContenido: View {
    @Environment(\.piel) private var piel
    @Environment(\.displayScale) private var escala
    @Environment(\.medidasComprador) private var medidas
    let modelo: CheckoutModelo
    let resumen: ResumenDeConfirmacion
    /// Con cuenta se puede ir a los boletos; sin ella, se avisa a qué correo llegaron.
    let hayCuenta: Bool
    let alVerBoletos: () -> Void
    let alSeguir: () -> Void

    var body: some View {
        let c: V4Colores = piel.v4
        let evento: EventoCatalogo = modelo.apartado.evento
        let zona: TimeZone = V4InicioBoletoLogica.zona(evento.timezone)
        let fecha: String = V4InicioBoletoLogica.fechaYHora(Formato.fecha(evento.startsAt), zona: zona)
        let datos: V4CompraDatos = V4CompraDatos(
            titulo: evento.title,
            fecha: fecha,
            recinto: resumen.donde,
            portada: V4CompraLogica.portada(evento: evento, escala: escala),
            total: resumen.total,
            folio: resumen.folio,
            zona: modelo.apartado.oferta.name,
            lugares: resumen.lugares,
            titular: V4CompraLogica.titular(nombre: modelo.nombre, correo: modelo.correo),
            cantidad: CompraTextos.boletos(modelo.apartado.cantidad)
        )
        let ancho: CGFloat = max(280, min(medidas.ancho, Adaptable.anchoForma) - 2 * V4Espacio.margen)
        VStack(spacing: V4Espacio.s5) {
            V4CompraEncabezado()
            V4CompraTarjeta(datos: datos, ancho: ancho)
            VStack(spacing: V4Espacio.s2) {
                if hayCuenta {
                    V4Boton(titulo: "Ver mis boletos") { alVerBoletos() }
                        .accessibilityIdentifier("checkout.ver-mis-boletos")
                } else {
                    V4PagoAviso(
                        texto: "Te enviamos los boletos a \(modelo.correo). Entra con ese correo para verlos aquí.",
                        tono: .info
                    )
                }
                BotonAgregarAlCalendario(apartado: modelo.apartado, resumen: resumen, folio: resumen.folio, v4: true)
                V4Boton(titulo: "Seguir explorando", estilo: .texto) { alSeguir() }
                    .accessibilityIdentifier("checkout.seguir-explorando")
            }
        }
        .environment(\.v4Tinte, V4Tinte(evento: evento, oscuro: c.oscuro))
        .frame(maxWidth: .infinity)
    }
}
