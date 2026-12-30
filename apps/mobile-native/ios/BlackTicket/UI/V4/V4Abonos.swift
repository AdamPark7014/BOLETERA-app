import SwiftUI

// Abonos de temporada, sistema v4 (maquetas 60 y 61): el título con el círculo de volver, las dos pestañas en una pista, cada abono con la
// tira de carteles de sus eventos, el detalle del elegido, cuántos y cómo pagas, la barra con el total y «Pagar», «Mis abonos» y el pago.
// Solo la presentación: el precio, las existencias, los métodos y el importe son los que manda el API; el total que se enseña antes de
// pagar es el de siempre (precio de un abono × cantidad) y el que vale es el que devuelve la compra.

// MARK: Lógica

/// Cómo se pinta un método de pago: su clave de ícono de módulo, su glifo y su color.
struct V4MetodoDeAbono: Equatable {
    let clave: String
    let glifo: String
    let colorBase: V4ColorMetodo
}

/// Color de un método de pago, sin atarlo a un `Color` para poder probarlo.
enum V4ColorMetodo: Equatable {
    case azul
    case violeta
    case coral
}

enum V4AbonosLogica {

    /// Los carteles de la tira de un abono: hasta cuatro, solo de los eventos que traen imagen.
    static let maximoDeCarteles = 4

    static func carteles(de abono: Abono) -> [URL] {
        var urls: [URL] = []
        for evento in abono.eventos {
            if let url = Configuracion.urlImagen(evento.imagen) { urls.append(url) }
            if urls.count == maximoDeCarteles { break }
        }
        return urls
    }

    /// Tarjeta, SPEI y OXXO: el mismo azul, violeta y coral de la maqueta.
    static func metodo(_ crudo: String) -> V4MetodoDeAbono {
        switch crudo.uppercased() {
        case "SPEI": return V4MetodoDeAbono(clave: "spei", glifo: "bank", colorBase: .violeta)
        case "OXXO": return V4MetodoDeAbono(clave: "oxxo", glifo: "storefront", colorBase: .coral)
        default: return V4MetodoDeAbono(clave: "tarjeta", glifo: "credit-card", colorBase: .azul)
        }
    }

    static func color(_ base: V4ColorMetodo) -> Color {
        switch base {
        case .azul: return V4Modulos.azul
        case .violeta: return V4Modulos.violeta
        case .coral: return V4Modulos.coral
        }
    }

    /// El texto del chip de eventos solo si el API dice cuántos son (nunca «Incluye 0 eventos»).
    static func textoDeEventos(_ n: Int) -> String? {
        Abonos.textoEventosSiHay(n)
    }
}

// MARK: Marco

/// El fondo de la barra fija de pago: a todo el ancho, con una línea arriba y el botón centrado.
struct V4AbonosFondoBarra: ViewModifier {
    func body(content: Content) -> some View {
        content
            .compradorAnchoLegible(Adaptable.anchoForma)
            .padding(.horizontal, V4Espacio.margen)
            .padding(.top, V4Espacio.s3)
            .padding(.bottom, V4Espacio.s2)
            .frame(maxWidth: .infinity)
            .v4PieFundido()
    }
}

// MARK: Un abono a la venta

/// Un abono: la tira de carteles, el nombre, la temporada, las fechas, el precio y cuántos eventos incluye. Se toca para elegirlo; uno
/// agotado se ve apagado y no se puede elegir.
struct V4AbonoTarjeta: View {
    @Environment(\.piel) private var piel

    let abono: Abono
    let seleccionado: Bool
    let alTocar: () -> Void

    /// Las fechas y la sede, cada una entera: si no caben juntas, la sede baja sin dejar el «·» colgando.
    private var detalleDeFechas: [String] {
        var partes: [String] = []
        if let rango = Abonos.rangoDeTemporada(empieza: abono.empieza, termina: abono.termina) { partes.append(rango) }
        if let sede = abono.sede { partes.append(sede) }
        return partes
    }

    var body: some View {
        let c: V4Colores = piel.v4
        let carteles: [URL] = V4AbonosLogica.carteles(de: abono)
        let forma: RoundedRectangle = RoundedRectangle(cornerRadius: V4Radio.xl, style: .continuous)
        Button(action: alTocar) {
            VStack(alignment: .leading, spacing: V4Espacio.s3) {
                if !carteles.isEmpty { tira(carteles) }
                HStack(alignment: .top, spacing: V4Espacio.s3) {
                    VStack(alignment: .leading, spacing: V4Espacio.s1) {
                        Text(abono.nombre)
                            .v4(.cifraM)
                            .foregroundStyle(abono.agotado ? c.tx2 : c.tx)
                            .v4Lineas(3)
                            .multilineTextAlignment(.leading)
                            .fixedSize(horizontal: false, vertical: true)
                        if let temporada = abono.temporada {
                            Text(temporada)
                                .font(V4Rol.fuerte.font)
                                .foregroundStyle(abono.agotado ? c.tx2 : c.goldText)
                                .multilineTextAlignment(.leading)
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    indicador(c)
                }
                if !detalleDeFechas.isEmpty {
                    V4Renglones(detalleDeFechas)
                        .font(V4Rol.cuerpo.font)
                        .foregroundStyle(c.tx2)
                        .multilineTextAlignment(.leading)
                        .fixedSize(horizontal: false, vertical: true)
                }
                if let descripcion = abono.descripcion {
                    Text(descripcion)
                        .font(V4Rol.cuerpo.font)
                        .foregroundStyle(abono.agotado ? c.tx2 : c.tx)
                        .v4Lineas(3)
                        .multilineTextAlignment(.leading)
                        .fixedSize(horizontal: false, vertical: true)
                }
                // El precio nunca se corta: si «$3,200.00 por abono» y el chip no caben en un renglón, el chip baja debajo.
                let precio = HStack(alignment: .firstTextBaseline, spacing: V4Espacio.s2) {
                    Text(Formato.precio(abono.precio))
                        .v4(.cifraL)
                        .foregroundStyle(abono.agotado ? c.tx2 : c.tx)
                        .lineLimit(1)
                        .fixedSize(horizontal: true, vertical: false)
                    Text("por abono")
                        .font(V4Rol.meta.font)
                        .foregroundStyle(c.tx2)
                        .lineLimit(1)
                        .fixedSize(horizontal: true, vertical: false)
                }
                // Sin «Incluye 0 eventos»: si el API no trae cuántos eventos son, no se dice.
                let eventos: String? = V4AbonosLogica.textoDeEventos(abono.numEventos)
                ViewThatFits(in: .horizontal) {
                    HStack(alignment: .bottom, spacing: V4Espacio.s3) {
                        precio
                        Spacer(minLength: V4Espacio.s2)
                        if let eventos { V4Chip(texto: eventos) }
                    }
                    VStack(alignment: .leading, spacing: V4Espacio.s2) {
                        precio
                        if let eventos { V4Chip(texto: eventos) }
                    }
                }
            }
            .padding(V4Espacio.s4)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(forma.fill(c.card))
            .overlay(forma.strokeBorder(seleccionado ? V4Oro.c500 : Color.clear, lineWidth: 2))
            .v4Sombra(1, radio: V4Radio.xl, c)
            .contentShape(forma)
        }
        .buttonStyle(V4EstiloPulsado(hundimiento: 0.985))
        .disabled(abono.agotado)
        .accessibilityElement(children: .combine)
        .accessibilityLabel(etiquetaHablada)
        .accessibilityHint(abono.agotado ? "" : "Toca para elegir este abono")
        .accessibilityAddTraits(seleccionado ? AccessibilityTraits([.isSelected, .isButton]) : AccessibilityTraits.isButton)
    }

    private func tira(_ urls: [URL]) -> some View {
        HStack(spacing: V4Espacio.s2) {
            ForEach(0..<urls.count, id: \.self) { (i: Int) in
                V4Arte(url: urls[i], glifo: "ticket")
                    .aspectRatio(0.9, contentMode: .fit)
                    .frame(maxWidth: .infinity)
                    .clipShape(RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous))
            }
        }
        .opacity(abono.agotado ? 0.6 : 1)
        .accessibilityHidden(true)
    }

    @ViewBuilder
    private func indicador(_ c: V4Colores) -> some View {
        if abono.agotado {
            V4EstadoChip(texto: "Agotado", tono: .malo)
        } else if seleccionado {
            ZStack {
                Circle().fill(V4Oro.c500)
                V4Glifo("check", .negrita, tam: 16).foregroundStyle(Color.white)
            }
            .frame(width: 32, height: 32)
            .accessibilityHidden(true)
        } else {
            Circle().strokeBorder(c.line2, lineWidth: 2)
                .frame(width: 32, height: 32)
                .accessibilityHidden(true)
        }
    }

    /// Lo que lee VoiceOver: nombre, temporada, precio, eventos y si está agotado o elegido.
    private var etiquetaHablada: String {
        var partes: [String] = [abono.nombre]
        if let temporada = abono.temporada { partes.append(temporada) }
        partes.append("\(Formato.precio(abono.precio)) por abono")
        if let eventos = Abonos.textoEventosSiHay(abono.numEventos) { partes.append(eventos) }
        if abono.agotado { partes.append("Agotado") } else if seleccionado { partes.append("Elegido") }
        return partes.joined(separator: ". ")
    }
}

// MARK: Detalle del abono elegido

/// El título pequeño de una parte de una tarjeta («Incluye», «¿Cuántos abonos?»).
struct V4EtiquetaDeSeccion: View {
    @Environment(\.piel) private var piel
    let texto: String

    var body: some View {
        Text(texto)
            .font(V4Rol.fuerte.font)
            .foregroundStyle(piel.v4.tx)
            .accessibilityAddTraits(.isHeader)
    }
}

/// Un evento de la lista de un abono: su cartel chico, el título y cuándo.
struct V4AbonoEventoFila: View {
    @Environment(\.piel) private var piel
    let evento: AbonoEvento

    var body: some View {
        let c: V4Colores = piel.v4
        HStack(spacing: V4Espacio.s3) {
            V4Arte(url: Configuracion.urlImagen(evento.imagen), glifo: "ticket")
                .frame(width: 52, height: 64)
                .clipShape(RoundedRectangle(cornerRadius: V4Radio.sm, style: .continuous))
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: V4Espacio.s1) {
                Text(evento.titulo)
                    .v4(.cifraS)
                    .foregroundStyle(c.tx)
                    .fixedSize(horizontal: false, vertical: true)
                if evento.empieza != nil {
                    Text(Formato.fechaEvento(evento.empieza).conInicialMayuscula)
                        .font(V4Rol.cuerpo.font)
                        .foregroundStyle(c.tx2)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .accessibilityElement(children: .combine)
    }
}

/// Qué incluye el abono y a qué eventos da entrada.
struct V4AbonoDetalle: View {
    @Environment(\.piel) private var piel

    let abono: Abono
    /// El nombre del abono como título del detalle (con varios abonos a la venta); sin él, el detalle sigue a la tarjeta elegida.
    var conNombre = true

    var body: some View {
        let c: V4Colores = piel.v4
        V4Tarjeta(relleno: V4Espacio.s5, radio: V4Radio.xl) {
            VStack(alignment: .leading, spacing: V4Espacio.s4) {
                if conNombre {
                    Text(abono.nombre)
                        .v4(.cifraM)
                        .foregroundStyle(c.tx)
                        .accessibilityAddTraits(.isHeader)
                }
                if !abono.beneficios.isEmpty {
                    VStack(alignment: .leading, spacing: V4Espacio.s3) {
                        V4EtiquetaDeSeccion(texto: "Incluye")
                        ForEach(0..<abono.beneficios.count, id: \.self) { (i: Int) in
                            HStack(alignment: .top, spacing: V4Espacio.s3) {
                                V4Glifo("check-circle", .relleno, tam: 22)
                                    .foregroundStyle(c.ok)
                                    .accessibilityHidden(true)
                                Text(abono.beneficios[i])
                                    .font(V4Rol.cuerpo.font)
                                    .foregroundStyle(c.tx)
                                    .fixedSize(horizontal: false, vertical: true)
                                    .frame(maxWidth: .infinity, alignment: .leading)
                            }
                        }
                    }
                }
                if !abono.eventos.isEmpty {
                    VStack(alignment: .leading, spacing: V4Espacio.s3) {
                        V4EtiquetaDeSeccion(texto: "Eventos del abono")
                        ForEach(0..<abono.eventos.count, id: \.self) { (i: Int) in
                            V4AbonoEventoFila(evento: abono.eventos[i])
                        }
                        if let faltan = Abonos.textoEventosFaltan(total: abono.numEventos, mostrados: abono.eventos.count) {
                            Text(faltan)
                                .font(V4Rol.fuerte.font)
                                .foregroundStyle(c.tx2)
                        }
                    }
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

// MARK: Cantidad y método de pago

/// «¿Cuántos abonos?» y «¿Cómo pagas?».
struct V4AbonosOpciones: View {
    @Environment(\.piel) private var piel

    let modelo: AbonosModelo

    var body: some View {
        V4Tarjeta(relleno: V4Espacio.s5, radio: V4Radio.xl) {
            VStack(alignment: .leading, spacing: V4Espacio.s5) {
                VStack(alignment: .leading, spacing: V4Espacio.s3) {
                    V4EtiquetaDeSeccion(texto: "¿Cuántos abonos?")
                    cantidad
                }
                VStack(alignment: .leading, spacing: V4Espacio.s3) {
                    V4EtiquetaDeSeccion(texto: "¿Cómo pagas?")
                    ForEach(0..<modelo.metodos.count, id: \.self) { (i: Int) in
                        let metodo: String = modelo.metodos[i]
                        V4AbonoMetodoFila(
                            metodo: metodo,
                            elegido: metodo == modelo.metodo,
                            alTocar: {
                                Haptica.toque(.light)
                                modelo.elegirMetodo(metodo)
                            }
                        )
                    }
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    private var cantidad: some View {
        let c: V4Colores = piel.v4
        return HStack(spacing: V4Espacio.s3) {
            boton(glifo: "minus", etiqueta: "Quitar un abono", activo: modelo.puedeQuitar) {
                modelo.cambiarCantidad(-1)
            }
            Text(Abonos.textoCantidad(modelo.cantidad))
                .v4(.cifraM)
                .foregroundStyle(c.tx)
                .lineLimit(1)
                .minimumScaleFactor(0.6)
                .frame(maxWidth: .infinity)
                .accessibilityLabel("Cantidad: \(Abonos.textoCantidad(modelo.cantidad))")
            boton(glifo: "plus", etiqueta: "Agregar un abono", activo: modelo.puedeAgregar) {
                modelo.cambiarCantidad(1)
            }
        }
    }

    private func boton(glifo: String, etiqueta: String, activo: Bool, accion: @escaping () -> Void) -> some View {
        let c: V4Colores = piel.v4
        return Button {
            Haptica.toque(.light)
            accion()
        } label: {
            V4Glifo(glifo, .negrita, tam: 22)
                .foregroundStyle(activo ? c.tx : c.tx3)
                .frame(width: 56, height: 56)
                .background(RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous).fill(c.bg2))
                .overlay(RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous).strokeBorder(c.line, lineWidth: 1))
                .contentShape(RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous))
        }
        .buttonStyle(V4EstiloPulsado(hundimiento: 0.95))
        .disabled(!activo)
        .accessibilityLabel(etiqueta)
    }
}

/// Una forma de pago: toda la fila se toca; el círculo dice cuál está elegida.
struct V4AbonoMetodoFila: View {
    @Environment(\.piel) private var piel

    let metodo: String
    let elegido: Bool
    let alTocar: () -> Void

    var body: some View {
        let c: V4Colores = piel.v4
        let datos: V4MetodoDeAbono = V4AbonosLogica.metodo(metodo)
        let forma: RoundedRectangle = RoundedRectangle(cornerRadius: V4Radio.lg, style: .continuous)
        Button(action: alTocar) {
            HStack(spacing: V4Espacio.s3) {
                V4IconoDeAccion(clave: datos.clave, glifo: datos.glifo, color: V4AbonosLogica.color(datos.colorBase), lado: 52)
                VStack(alignment: .leading, spacing: V4Espacio.s1) {
                    Text(Abonos.etiquetaMetodo(metodo))
                        .v4(.cifraS)
                        .foregroundStyle(c.tx)
                        .multilineTextAlignment(.leading)
                    let detalle: String = Abonos.detalleMetodo(metodo)
                    if !detalle.isEmpty {
                        Text(detalle)
                            .font(V4Rol.cuerpo.font)
                            .foregroundStyle(c.tx2)
                            .multilineTextAlignment(.leading)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                if elegido {
                    ZStack {
                        Circle().fill(V4Oro.c500)
                        V4Glifo("check", .negrita, tam: 14).foregroundStyle(Color.white)
                    }
                    .frame(width: 28, height: 28)
                    .accessibilityHidden(true)
                } else {
                    Circle().strokeBorder(c.line2, lineWidth: 2)
                        .frame(width: 28, height: 28)
                        .accessibilityHidden(true)
                }
            }
            .padding(V4Espacio.s3)
            .frame(maxWidth: .infinity, minHeight: 72, alignment: .leading)
            .background(forma.fill(c.bg))
            .overlay(forma.strokeBorder(elegido ? V4Oro.c500 : c.line, lineWidth: elegido ? 2 : 1))
            .contentShape(forma)
        }
        .buttonStyle(V4EstiloPulsado(hundimiento: 0.985))
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(elegido ? AccessibilityTraits([.isSelected, .isButton]) : AccessibilityTraits.isButton)
    }
}

// MARK: Barra de pago

/// El total y el botón «Pagar». Se usa fija abajo (teléfono), dentro de una tarjeta (iPad) o al final del contenido.
struct V4AbonosBarra: View {
    @Environment(\.piel) private var piel

    let modelo: AbonosModelo
    let comprar: () -> Void

    var body: some View {
        let c: V4Colores = piel.v4
        VStack(alignment: .leading, spacing: V4Espacio.s3) {
            HStack(alignment: .center) {
                VStack(alignment: .leading, spacing: V4Espacio.s1) {
                    Text("Total")
                        .font(V4Rol.fuerte.font)
                        .foregroundStyle(c.tx2)
                    Text(Abonos.textoCantidad(modelo.cantidad))
                        .font(V4Rol.cuerpo.font)
                        .foregroundStyle(c.tx2)
                }
                Spacer(minLength: V4Espacio.s3)
                Text(Formato.precio(modelo.total))
                    .v4(.cifraL)
                    .foregroundStyle(c.goldText)
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
            }
            .accessibilityElement(children: .combine)
            if let error = modelo.errorCompra {
                Text(error)
                    .font(V4Rol.cuerpo.font)
                    .foregroundStyle(c.bad)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityAddTraits(.updatesFrequently)
            }
            V4Boton(titulo: "Pagar \(Formato.precio(modelo.total))", glifo: "lock-simple", cargando: modelo.comprando, accion: comprar)
                .disabled(modelo.comprando)
        }
    }
}

// MARK: Mis abonos

/// Un abono ya pagado.
struct V4AbonoComprado: View {
    @Environment(\.piel) private var piel

    let compra: AbonoComprado
    /// Los eventos que cubre el abono (salen del catálogo a la venta; «Mis abonos» del API no los trae). Vacío = no se enseña.
    var eventos: [AbonoEvento] = []
    /// «Ver cartelera»: lleva a Inicio. `nil` = no hay botón.
    var verCartelera: (() -> Void)? = nil

    /// Las fechas y la sede, cada una entera: si no caben juntas, la sede baja sin dejar el «·» colgando.
    private var fechasYSede: [String] {
        var partes: [String] = []
        if let rango = Abonos.rangoDeTemporada(empieza: compra.empieza, termina: compra.termina) { partes.append(rango) }
        if let sede = compra.sede { partes.append(sede) }
        return partes
    }

    var body: some View {
        let c: V4Colores = piel.v4
        var cantidadYTemporada: String = Abonos.textoCantidad(compra.cantidad)
        if let temporada = compra.temporada { cantidadYTemporada += " · \(temporada)" }
        let visibles: Int = min(eventos.count, AbonosRonda8.eventosVisibles)
        return V4Tarjeta(relleno: V4Espacio.s5, radio: V4Radio.xl) {
            VStack(alignment: .leading, spacing: V4Espacio.s3) {
                Text(compra.nombre)
                    .v4(.cifraM)
                    .foregroundStyle(c.tx)
                    .v4Lineas(3)
                    .fixedSize(horizontal: false, vertical: true)
                Text(cantidadYTemporada)
                    .font(V4Rol.fuerte.font)
                    .foregroundStyle(c.goldText)
                if !fechasYSede.isEmpty {
                    V4Renglones(fechasYSede)
                        .font(V4Rol.cuerpo.font)
                        .foregroundStyle(c.tx2)
                        .fixedSize(horizontal: false, vertical: true)
                }
                Rectangle().fill(c.line).frame(height: 1)
                HStack(alignment: .firstTextBaseline) {
                    Text("Total pagado")
                        .font(V4Rol.cuerpo.font)
                        .foregroundStyle(c.tx2)
                    Spacer(minLength: V4Espacio.s3)
                    Text(Formato.precio(compra.total))
                        .v4(.cifraM)
                        .foregroundStyle(c.tx)
                }
                .accessibilityElement(children: .combine)
                if let fecha = Abonos.fechaDeCompra(compra.comprado) {
                    Text("Comprado el \(fecha)")
                        .font(V4Rol.cuerpo.font)
                        .foregroundStyle(c.tx2)
                }
                if !eventos.isEmpty {
                    Rectangle().fill(c.line).frame(height: 1)
                    V4EtiquetaDeSeccion(texto: "Eventos del abono")
                    ForEach(0..<visibles, id: \.self) { (i: Int) in
                        V4AbonoEventoFila(evento: eventos[i])
                    }
                    if eventos.count > visibles {
                        Text("y \(eventos.count - visibles) más")
                            .font(V4Rol.fuerte.font)
                            .foregroundStyle(c.tx2)
                    }
                }
                if let verCartelera {
                    V4Boton(titulo: "Ver cartelera", glifo: "ticket", estilo: .tonal, alto: V4Espacio.toque) { verCartelera() }
                        .accessibilityIdentifier("abonos.ver-cartelera")
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

// MARK: Pago de un abono

/// «Esperando el pago», «Pagado»…, con la frase que explica qué sigue.
struct V4AbonoEstadoTarjeta: View {
    @Environment(\.piel) private var piel

    let compra: CompraAbono
    /// La frase de qué sigue; sin ella, la de un abono.
    var mensaje: String? = nil

    var body: some View {
        let c: V4Colores = piel.v4
        let par: (fondo: Color, letra: Color) = colores(c)
        V4Tarjeta(relleno: V4Espacio.s4, radio: V4Radio.xl) {
            HStack(alignment: .top, spacing: V4Espacio.s3) {
                ZStack {
                    Circle().fill(par.fondo)
                    if compra.estado == .pendiente {
                        ProgressView().tint(par.letra)
                    } else {
                        V4Glifo(glifo, .relleno, tam: 24).foregroundStyle(par.letra)
                    }
                }
                .frame(width: 48, height: 48)
                .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: V4Espacio.s1) {
                    Text(Abonos.tituloEstado(compra.estado))
                        .v4(.cifraS)
                        .foregroundStyle(par.letra)
                    Text(mensaje ?? Abonos.mensajeEstado(compra))
                        .font(V4Rol.cuerpo.font)
                        .foregroundStyle(c.tx)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.updatesFrequently)
    }

    private var glifo: String {
        switch compra.estado {
        case .pagada: return "seal-check"
        case .pendiente: return "clock"
        case .rechazada: return "warning-octagon"
        case .enDevolucion: return "arrow-u-up-left"
        case .cerrada: return "x-circle"
        }
    }

    private func colores(_ c: V4Colores) -> (fondo: Color, letra: Color) {
        switch compra.estado {
        case .pagada: return (c.okBg, c.ok)
        case .pendiente, .enDevolucion: return (c.warnBg, c.warn)
        case .rechazada: return (c.badBg, c.bad)
        case .cerrada: return (c.bg2, c.tx2)
        }
    }
}

/// El importe exacto y, si el pago sigue pendiente, los datos para pagarlo (CLABE, concepto, referencia: se copian con un toque).
struct V4AbonoImporte: View {
    @Environment(\.piel) private var piel

    let compra: CompraAbono
    /// Qué se paga; sin él, «2 abonos · nombre».
    var detalle: String? = nil

    private var pendiente: Bool { compra.estado == .pendiente }

    var body: some View {
        let c: V4Colores = piel.v4
        V4Tarjeta(relleno: V4Espacio.s5, radio: V4Radio.xl) {
            VStack(alignment: .leading, spacing: V4Espacio.s3) {
                V4EtiquetaDeSeccion(texto: pendiente ? "Importe exacto" : "Importe")
                Text(Formato.precio(compra.monto))
                    .v4(.cifraXL)
                    .foregroundStyle(c.tx)
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
                Text(detalle ?? "\(Abonos.textoCantidad(compra.cantidad)) · \(compra.nombre)")
                    .font(V4Rol.cuerpo.font)
                    .foregroundStyle(c.tx2)
                    .fixedSize(horizontal: false, vertical: true)
                if pendiente {
                    Rectangle().fill(c.line).frame(height: 1)
                    fila("Forma de pago", Abonos.etiquetaMetodo(compra.metodo), c)
                    if let vence = compra.venceEn {
                        fila("Paga antes de", Formato.fechaEvento(vence).conInicialMayuscula, c)
                    }
                    if let clabe = compra.clabe {
                        V4PagoCampoCopiable(titulo: "CLABE", valor: clabe)
                    }
                    if let concepto = compra.concepto {
                        V4PagoCampoCopiable(titulo: "Concepto", valor: concepto)
                    }
                    if let referencia = compra.referencia {
                        V4PagoCampoCopiable(titulo: "Referencia", valor: referencia)
                    }
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    private func fila(_ etiqueta: String, _ valor: String, _ c: V4Colores) -> some View {
        // Lado a lado si caben en un renglón; con letra grande el dato baja completo debajo de su etiqueta.
        ViewThatFits(in: .horizontal) {
            HStack(alignment: .firstTextBaseline) {
                Text(etiqueta).font(V4Rol.cuerpo.font).foregroundStyle(c.tx2).lineLimit(1)
                Spacer(minLength: V4Espacio.s3)
                Text(valor).font(V4Rol.fuerte.font).foregroundStyle(c.tx).lineLimit(1)
            }
            VStack(alignment: .leading, spacing: 2) {
                Text(etiqueta).font(V4Rol.cuerpo.font).foregroundStyle(c.tx2)
                Text(valor)
                    .font(V4Rol.fuerte.font)
                    .foregroundStyle(c.tx)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .accessibilityElement(children: .combine)
    }
}
