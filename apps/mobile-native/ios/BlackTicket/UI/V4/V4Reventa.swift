import SwiftUI

// Reventa, sistema v4 (maquetas 62 a 64 y 70 a 74, 78 y 80 a 82): el título grande con el círculo de volver, las tres pestañas en una pista,
// la tarjeta de cada anuncio con su cartel, la CLABE, los boletos que se pueden vender, las ventas propias y las hojas de comprar y poner
// en venta. Solo la presentación: de dónde salen los datos, las validaciones, los textos del servidor y las pruebas son los de siempre.
// El total de la compra NO se calcula aquí: el cargo por servicio es el `fee` que manda el API.

// MARK: Lógica

enum V4ReventaLogica {

    /// Lo que se suma de lo que manda el API: el precio que pide quien vende más el `fee` del anuncio. Sin `fee` no se muestra total
    /// (el servidor lo calcula al empezar el pago).
    static func totalAPagar(precio: Double, cargo: Double?) -> Double? {
        guard let cargo, cargo.isFinite, cargo >= 0 else { return nil }
        return precio + cargo
    }

    /// El color del chip de estado de una venta: en venta (verde), vendido (azul), lo demás (neutro).
    static func tono(deEstado estado: String) -> V4TonoChip {
        switch estado.uppercased() {
        case "ACTIVE": return .ok
        case "SOLD": return .info
        default: return .neutro
        }
    }

    /// El depósito ya llegó a la CLABE.
    static func depositado(_ estadoDeposito: String?) -> Bool {
        (estadoDeposito ?? "").uppercased() == "PAID"
    }

    /// Un cartel solo se busca para los anuncios que traen el id de su evento.
    static func catalogoPorId(_ eventos: [EventoCatalogo]) -> [String: EventoCatalogo] {
        var mapa: [String: EventoCatalogo] = [:]
        for evento in eventos { mapa[evento.id] = evento }
        return mapa
    }
}

// MARK: Una tarjeta v4 o la de siempre

/// Envuelve un bloque en la tarjeta v4 o en la clásica, según la pantalla.
struct TarjetaV4OClasica: ViewModifier {
    @Environment(\.piel) private var piel
    let v4: Bool

    func body(content: Content) -> some View {
        if v4 {
            V4Tarjeta(relleno: V4Espacio.s4, radio: V4Radio.xl) { content }
        } else {
            content.tarjeta(piel)
        }
    }
}

extension View {
    func tarjetaSegun(v4: Bool) -> some View {
        modifier(TarjetaV4OClasica(v4: v4))
    }
}

// MARK: Encabezado y pestañas

/// El círculo de volver, el título grande y su frase.
struct V4PantallaTitulo: View {
    @Environment(\.piel) private var piel
    let titulo: String
    var subtitulo: String = ""
    let alVolver: () -> Void

    var body: some View {
        let c: V4Colores = piel.v4
        VStack(alignment: .leading, spacing: V4Espacio.s3) {
            V4BotonRedondo(glifo: "caret-left", etiqueta: "Volver", peso: .negrita, lado: 44, accion: alVolver)
            VStack(alignment: .leading, spacing: V4Espacio.s2) {
                V4TextoEntero(titulo) { (t: Text) in
                    t.v4(.display)
                        .foregroundStyle(c.tx)
                        .v4Lineas(2)
                        .minimumScaleFactor(0.8)
                        .accessibilityAddTraits(.isHeader)
                }
                if !subtitulo.isEmpty {
                    Text(subtitulo)
                        .font(V4Rol.cuerpo.font)
                        .foregroundStyle(c.tx2)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
        }
    }
}

// MARK: Comprar

/// Un boleto a la venta: cartel, evento, cuándo y dónde; el precio con el original y la flecha; y la franja de reventa oficial.
struct V4ReventaAnuncio: View {
    @Environment(\.piel) private var piel
    @Environment(\.displayScale) private var escala
    let anuncio: ReventaAnuncio
    var evento: EventoCatalogo? = nil
    let accion: () -> Void

    var body: some View {
        let c: V4Colores = piel.v4
        Button(action: accion) {
            V4Tarjeta(relleno: V4Espacio.s4, radio: V4Radio.xl) {
                VStack(alignment: .leading, spacing: V4Espacio.s4) {
                    V4FilaAdaptable(alineacion: .top, espacio: V4Espacio.s4) {
                        cartel
                        VStack(alignment: .leading, spacing: V4Espacio.s2) {
                            Text(anuncio.evento ?? "Evento")
                                .v4(.cifraM)
                                .foregroundStyle(c.tx)
                                .multilineTextAlignment(.leading)
                                .v4Lineas(2)
                                .fixedSize(horizontal: false, vertical: true)
                            if Formato.fecha(anuncio.empiezaEn) != nil {
                                linea(glifo: "calendar-dots", texto: Formato.fechaHoraDelEvento(anuncio.empiezaEn, zonaId: anuncio.zonaHorariaId).conInicialMayuscula, c)
                            }
                            if let lugar = anuncio.lugar, !lugar.isEmpty {
                                linea(glifo: "map-pin", texto: lugar, c)
                            }
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                    }
                    Rectangle().fill(c.line).frame(height: 1)
                    HStack(alignment: .center, spacing: V4Espacio.s3) {
                        VStack(alignment: .leading, spacing: V4Espacio.s1) {
                            Text(Formato.precio(anuncio.precio))
                                .v4(.cifraL)
                                .foregroundStyle(c.tx)
                                .lineLimit(1)
                                .minimumScaleFactor(0.7)
                            if let original = anuncio.precioOriginal, original > 0 {
                                Text("Original \(Formato.precio(original))")
                                    .font(V4Rol.meta.font)
                                    .foregroundStyle(c.tx2)
                                    .lineLimit(1)
                            }
                        }
                        Spacer(minLength: V4Espacio.s2)
                        V4Glifo("caret-right", .regular, tam: 18)
                            .foregroundStyle(c.tx)
                            .frame(width: 44, height: 44)
                            .background(Circle().fill(c.bg2))
                    }
                    garantia(c)
                }
            }
        }
        .buttonStyle(V4EstiloPulsado(hundimiento: 0.98))
        .accessibilityElement(children: .combine)
        .accessibilityHint("Abre la compra de este boleto")
    }

    private var cartel: some View {
        let fuente: V4ArteFuente = evento.map { (e: EventoCatalogo) -> V4ArteFuente in
            V4Imagen.fuente(e, variante: "poster", ancho: 78, escala: escala)
        } ?? V4ArteFuente(url: nil)
        return V4Arte(fuente, glifo: V4Imagen.glifo(evento))
            .frame(width: 78, height: 104)
            .clipShape(RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous))
            .accessibilityHidden(true)
    }

    private func linea(glifo: String, texto: String, _ c: V4Colores) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: V4Espacio.s2) {
            V4Glifo(glifo, .regular, tam: 18).foregroundStyle(c.tx2)
            Text(texto)
                .font(V4Rol.cuerpo.font)
                .foregroundStyle(c.tx2)
                // Dos renglones: «sáb 12 dic · 9:00 p. m. · hora de Cancún» no se corta con puntos suspensivos.
                .v4Lineas(2)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    private func garantia(_ c: V4Colores) -> some View {
        HStack(spacing: V4Espacio.s2) {
            V4Glifo("seal-check", .relleno, tam: 20).foregroundStyle(c.ok)
            Text("Reventa oficial · Verificado · QR nuevo al comprar")
                .font(V4Rol.etiqueta.font)
                .foregroundStyle(c.ok)
                .v4Lineas(2)
                .minimumScaleFactor(0.8)
            Spacer(minLength: 0)
        }
        .padding(.horizontal, V4Espacio.s3)
        .padding(.vertical, V4Espacio.s3)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous).fill(c.okBg))
    }
}

// MARK: Vender

/// Un boleto propio con «Poner en venta».
struct V4ReventaVendible: View {
    @Environment(\.piel) private var piel
    @Environment(\.displayScale) private var escala
    let vendible: ReventaVendible
    /// El evento en la cartelera, por su foto. Sin él (o sin foto), el respaldo de siempre con el glifo del boleto.
    var evento: EventoCatalogo? = nil
    let accion: () -> Void

    var body: some View {
        let c: V4Colores = piel.v4
        V4Tarjeta(relleno: V4Espacio.s4, radio: V4Radio.xl) {
            VStack(alignment: .leading, spacing: V4Espacio.s4) {
                V4FilaAdaptable(alineacion: .top, espacio: V4Espacio.s4) {
                    cartel
                    VStack(alignment: .leading, spacing: V4Espacio.s1) {
                        Text(vendible.evento)
                            .v4(.cifraS)
                            .foregroundStyle(c.tx)
                            .v4Lineas(2)
                            .fixedSize(horizontal: false, vertical: true)
                        if Formato.fecha(vendible.empiezaEn) != nil {
                            Text(Formato.fechaHoraDelEvento(vendible.empiezaEn, zonaId: vendible.zonaHorariaId).conInicialMayuscula)
                                .font(V4Rol.cuerpo.font)
                                .foregroundStyle(c.tx2)
                        }
                        Text(vendible.ubicacion)
                            .font(V4Rol.fuerte.font)
                            .foregroundStyle(c.tx)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
                V4Boton(titulo: "Poner en venta", glifo: "tag", estilo: .tonal, alto: V4Espacio.toque, accion: accion)
            }
        }
        .accessibilityElement(children: .contain)
    }

    private var cartel: some View {
        let fuente: V4ArteFuente = evento.map { (e: EventoCatalogo) -> V4ArteFuente in
            V4Imagen.fuente(e, variante: "poster", ancho: 64, escala: escala)
        } ?? V4ArteFuente(url: nil)
        return V4Arte(fuente, glifo: "ticket")
            .frame(width: 64, height: 84)
            .clipShape(RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous))
            .accessibilityHidden(true)
    }
}

// MARK: Mis ventas

/// El estado de una venta: un punto y la palabra en el color del estado.
struct V4EstadoChip: View {
    @Environment(\.piel) private var piel
    let texto: String
    let tono: V4TonoChip

    var body: some View {
        let c: V4Colores = piel.v4
        let par: (fondo: Color, letra: Color) = colores(c)
        HStack(spacing: V4Espacio.s2) {
            Circle().fill(par.letra).frame(width: 8, height: 8)
            Text(texto)
                .font(V4Rol.etiqueta.font)
                .lineLimit(1)
        }
        .foregroundStyle(par.letra)
        .padding(.horizontal, V4Espacio.s3)
        .frame(minHeight: 32)
        .background(Capsule(style: .continuous).fill(par.fondo))
        .fixedSize(horizontal: true, vertical: false)
        .accessibilityElement(children: .combine)
    }

    private func colores(_ c: V4Colores) -> (fondo: Color, letra: Color) {
        switch tono {
        case .ok: return (c.okBg, c.ok)
        case .info: return (c.infoBg, c.info)
        case .aviso: return (c.warnBg, c.warn)
        case .malo: return (c.badBg, c.bad)
        default: return (c.bg2, c.tx2)
        }
    }
}

/// Una venta propia: evento, precio, estado, depósito y «Quitar anuncio» si sigue activa.
struct V4ReventaVenta: View {
    @Environment(\.piel) private var piel
    let venta: ReventaMiVenta
    var quitando = false
    var alQuitar: () -> Void = {}

    var body: some View {
        let c: V4Colores = piel.v4
        V4Tarjeta(relleno: V4Espacio.s4, radio: V4Radio.xl) {
            VStack(alignment: .leading, spacing: V4Espacio.s4) {
                V4FilaAdaptable(alineacion: .top) {
                    VStack(alignment: .leading, spacing: V4Espacio.s1) {
                        Text(venta.evento ?? "Evento")
                            .v4(.cifraS)
                            .foregroundStyle(c.tx)
                            .v4Lineas(2)
                            .fixedSize(horizontal: false, vertical: true)
                        if Formato.fecha(venta.empiezaEn) != nil {
                            Text(Formato.fechaHoraDelEvento(venta.empiezaEn, zonaId: venta.zonaHorariaId).conInicialMayuscula)
                                .font(V4Rol.cuerpo.font)
                                .foregroundStyle(c.tx2)
                        }
                        if let lugar = venta.lugar, !lugar.isEmpty {
                            Text(lugar)
                                .font(V4Rol.cuerpo.font)
                                .foregroundStyle(c.tx2)
                                .v4Lineas(2)
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    VStack(alignment: .trailing, spacing: V4Espacio.s2) {
                        Text(Formato.precio(venta.precio))
                            .v4(.cifraM)
                            .foregroundStyle(c.tx)
                            .lineLimit(1)
                            .minimumScaleFactor(0.7)
                        V4EstadoChip(
                            texto: CompradorBoletosLogica.etiquetaEstadoVenta(venta.estado),
                            tono: V4ReventaLogica.tono(deEstado: venta.estado))
                    }
                }
                if let deposito = CompradorBoletosLogica.etiquetaDeposito(venta.estadoDeposito) {
                    Rectangle().fill(c.line).frame(height: 1)
                    HStack(spacing: V4Espacio.s3) {
                        V4Glifo("currency-circle-dollar", .relleno, tam: 28)
                            .foregroundStyle(V4ReventaLogica.depositado(venta.estadoDeposito) ? c.ok : c.warn)
                        (
                            Text(deposito).font(V4Rol.fuerte.font).foregroundColor(c.tx)
                                + Text(venta.neto.map { (neto: Double) -> String in " · Recibes \(Formato.precio(neto))" } ?? "")
                                .font(V4Rol.cuerpo.font).foregroundColor(c.tx2)
                        )
                        .fixedSize(horizontal: false, vertical: true)
                        Spacer(minLength: 0)
                    }
                    .accessibilityElement(children: .combine)
                }
                if venta.estaActiva {
                    V4Boton(
                        titulo: quitando ? "Quitando…" : "Quitar anuncio", glifo: "x-circle", estilo: .peligro,
                        alto: V4Espacio.toque, cargando: quitando, accion: alQuitar
                    )
                    .disabled(quitando)
                }
            }
        }
        .accessibilityElement(children: .contain)
    }
}

// MARK: Las hojas

/// El encabezado de una hoja de reventa: el ícono de reventa, el título y, debajo, el evento y el lugar.
struct V4HojaCabecera: View {
    @Environment(\.piel) private var piel
    let titulo: String
    let evento: String
    var detalle: String? = nil

    var body: some View {
        let c: V4Colores = piel.v4
        V4FilaAdaptable(espacio: V4Espacio.s4) {
            V4IconoDeAccion(clave: "reventa", glifo: "arrows-left-right", color: V4Modulos.esmeralda, lado: 64)
            VStack(alignment: .leading, spacing: V4Espacio.s1) {
                Text(titulo)
                    .v4(.titulo)
                    .foregroundStyle(c.tx)
                    .v4Lineas(2)
                    .minimumScaleFactor(0.8)
                    .accessibilityAddTraits(.isHeader)
                Text(evento)
                    .font(V4Rol.fuerte.font)
                    .foregroundStyle(c.tx2)
                    .v4Lineas(2)
                if let detalle, !detalle.isEmpty {
                    Text(detalle)
                        .font(V4Rol.cuerpo.font)
                        .foregroundStyle(c.tx2)
                        .v4Lineas(2)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

/// El resultado de un paso de la hoja: un sello de color, el título y la explicación.
struct V4ReventaResultado: View {
    enum Tono { case ok, malo, info }

    @Environment(\.piel) private var piel
    let glifo: String
    let tono: Tono
    let titulo: String
    let detalle: String

    var body: some View {
        let c: V4Colores = piel.v4
        let par: (fondo: Color, letra: Color) = colores(c)
        VStack(spacing: V4Espacio.s3) {
            ZStack {
                Circle().fill(par.fondo)
                V4Glifo(glifo, .relleno, tam: 36).foregroundStyle(par.letra)
            }
            .frame(width: 72, height: 72)
            .accessibilityHidden(true)
            Text(titulo)
                .v4(.cifraM)
                .foregroundStyle(c.tx)
                .multilineTextAlignment(.center)
                .accessibilityAddTraits(.isHeader)
            Text(detalle)
                .font(V4Rol.cuerpo.font)
                .foregroundStyle(c.tx2)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity)
        .padding(.top, V4Espacio.s2)
        .accessibilityElement(children: .combine)
    }

    private func colores(_ c: V4Colores) -> (fondo: Color, letra: Color) {
        switch tono {
        case .ok: return (c.okBg, c.ok)
        case .malo: return (c.badBg, c.bad)
        case .info: return (c.infoBg, c.info)
        }
    }
}

/// Una línea de garantía de la compra: un glifo dorado y la frase.
struct V4ReventaGarantia: View {
    @Environment(\.piel) private var piel
    let glifo: String
    let texto: String

    var body: some View {
        let c: V4Colores = piel.v4
        HStack(alignment: .top, spacing: V4Espacio.s3) {
            V4Glifo(glifo, .relleno, tam: 24)
                .foregroundStyle(c.goldText)
                .frame(width: 28)
            Text(texto)
                .font(V4Rol.cuerpo.font)
                .foregroundStyle(c.tx)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
        .accessibilityElement(children: .combine)
    }
}

/// «TOTAL A PAGAR» con la cifra grande, el desglose que manda el API y el precio original.
struct V4ReventaTotales: View {
    @Environment(\.piel) private var piel
    let anuncio: ReventaAnuncio

    var body: some View {
        let c: V4Colores = piel.v4
        let total: Double? = V4ReventaLogica.totalAPagar(precio: anuncio.precio, cargo: anuncio.cargo)
        V4Tarjeta(relleno: V4Espacio.s4, radio: V4Radio.xl) {
            VStack(alignment: .leading, spacing: V4Espacio.s3) {
                Text(total == nil ? "Precio del boleto" : "Total a pagar")
                    .font(V4Rol.etiqueta.font)
                    .tracking(0.8)
                    .foregroundStyle(c.tx2)
                Text(Formato.precio(total ?? anuncio.precio))
                    .v4(.display)
                    .foregroundStyle(c.tx)
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
                    .accessibilityIdentifier("reventa.total")
                if let cargo = anuncio.cargo {
                    Rectangle().fill(c.line).frame(height: 1)
                    fila("Boleto", Formato.precio(anuncio.precio), c)
                    fila("Cargo por servicio", Formato.precio(cargo), c)
                }
                if let original = anuncio.precioOriginal, original > 0 {
                    Text("Precio original del boleto: \(Formato.precio(original))")
                        .font(V4Rol.cuerpo.font)
                        .foregroundStyle(c.tx2)
                }
            }
        }
        .accessibilityElement(children: .combine)
    }

    private func fila(_ titulo: String, _ valor: String, _ c: V4Colores) -> some View {
        HStack {
            Text(titulo).font(V4Rol.cuerpo.font).foregroundStyle(c.tx2)
            Spacer(minLength: V4Espacio.s3)
            Text(valor).font(V4Rol.fuerte.font).foregroundStyle(c.tx)
        }
    }
}
