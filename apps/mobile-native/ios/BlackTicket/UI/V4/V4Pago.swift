import SwiftUI

// Pago, sistema v4 (maqueta 05-pago). Solo se ve el diseño: el modelo (`CheckoutModelo`) decide todo lo demás (total del servidor,
// bloqueos, llave de idempotencia, cuenta atrás, métodos) y aquí no se recalcula nada, salvo lo que ya hacía la pantalla de antes:
// la cuota mensual de los meses sin intereses es el total del servidor entre los meses.

// MARK: Lógica

/// Una línea del desglose del total: «Cargo por servicio · $300.00».
struct V4PagoLinea: Equatable, Identifiable {
    enum Tono { case normal, descuento }
    let titulo: String
    let valor: String
    var tono: Tono = .normal
    var id: String { titulo }
}

/// Lo que dice la pastilla de arriba a la derecha.
enum V4PagoRelojEstado: Equatable {
    /// Ya hay orden (se está pagando): no hay cuenta atrás.
    case oculto
    case corriendo(Int)
    case vencido
}

enum V4PagoLogica {

    /// Las iniciales del círculo del comprador: «Ana López Pérez» → «AL». Sin nombre, la inicial del correo; sin nada, vacío.
    static func iniciales(nombre: String, correo: String) -> String {
        let palabras: [Substring] = nombre.split(whereSeparator: { (c: Character) -> Bool in c.isWhitespace })
        // Los conectores no cuentan, igual que en el Perfil: «Comprador de Prueba» es CP en las dos pantallas.
        let utiles: [Substring] = palabras.filter { (p: Substring) -> Bool in !conectoresDeNombre.contains(p.lowercased()) }
        let letras: [Character] = (utiles.isEmpty ? palabras : utiles).prefix(2).compactMap { (p: Substring) -> Character? in p.first }
        if !letras.isEmpty { return String(letras).uppercased() }
        if let primera = correo.trimmingCharacters(in: .whitespacesAndNewlines).first { return String(primera).uppercased() }
        return ""
    }

    /// Cuánto del anillo queda lleno: lo que resta entre lo más alto que se vio (al abrir el pago).
    static func fraccion(segundos: Int, maximo: Int) -> Double {
        guard maximo > 0 else { return 0 }
        return min(1, max(0, Double(segundos) / Double(maximo)))
    }

    /// La pastilla del reloj, con la misma regla de siempre: con orden no hay cuenta atrás; vencido dice «Venció».
    static func reloj(segundos: Int?, vencido: Bool, hayOrden: Bool) -> V4PagoRelojEstado {
        if hayOrden { return .oculto }
        if vencido { return .vencido }
        if let segundos { return .corriendo(segundos) }
        return .oculto
    }

    /// Los planes a la vista: «1 pago» siempre primero (es el único modo de volver de un plan a meses) y los demás de menor a mayor.
    static func planes(_ configurados: [Int]) -> [Int] {
        var vistos: Set<Int> = [1]
        var salida: [Int] = [1]
        for plan in configurados.sorted() where plan > 1 && vistos.insert(plan).inserted {
            salida.append(plan)
        }
        return salida
    }

    static func etiquetaDePlan(_ meses: Int) -> String {
        meses <= 1 ? "1 pago" : "\(meses) meses"
    }

    /// Lo que se paga cada mes: el total del servidor entre los meses (1 pago es el total).
    static func cuota(total: Double, meses: Int) -> Double {
        meses <= 1 ? total : total / Double(meses)
    }

    static func nombreDeMetodo(_ metodo: String) -> String {
        switch metodo.uppercased() {
        case "CARD": return "Tarjeta"
        case "SPEI": return "Transferencia SPEI"
        case "OXXO": return "Efectivo en OXXO"
        default: return metodo
        }
    }

    static func detalleDeMetodo(_ metodo: String) -> String {
        metodo.uppercased() == "CARD" ? "Pagas en la página de tu banco" : "Te damos una referencia"
    }

    /// La clave del ícono v5, el glifo de respaldo y su color.
    static func iconoDeMetodo(_ metodo: String) -> (clave: String, glifo: String, color: Color) {
        switch metodo.uppercased() {
        case "SPEI": return ("spei", "bank", V4Modulos.violeta)
        case "OXXO": return ("oxxo", "storefront", V4Modulos.coral)
        default: return ("tarjeta", "credit-card", V4Modulos.azul)
        }
    }

    /// El desglose que manda el servidor: boletos, cargo por servicio, IVA y descuento; las líneas en cero no se dibujan.
    static func desglose(boletos: String, cotizacion: CotizacionCarrito) -> [V4PagoLinea] {
        var lineas: [V4PagoLinea] = [V4PagoLinea(titulo: boletos, valor: Formato.precio(cotizacion.subtotal))]
        if cotizacion.fees > 0 {
            lineas.append(V4PagoLinea(titulo: "Cargo por servicio", valor: Formato.precio(cotizacion.fees)))
        }
        if cotizacion.taxes > 0 {
            lineas.append(V4PagoLinea(titulo: "IVA", valor: Formato.precio(cotizacion.taxes)))
        }
        if cotizacion.discount > 0 {
            lineas.append(
                V4PagoLinea(titulo: "Descuento aplicado", valor: "−" + Formato.precio(cotizacion.discount), tono: .descuento))
        }
        return lineas
    }
}

// MARK: Barra de arriba

/// Volver, «Pago» al centro y la cuenta atrás del apartado a la derecha.
struct V4PagoBarra: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoDeLetra
    let titulo: String
    let reloj: V4PagoRelojEstado
    /// `nil`: ya no se puede volver (pago confirmado).
    let alVolver: (() -> Void)?

    var body: some View {
        let c: V4Colores = piel.v4
        let rotulo: Text = Text(titulo)
            .font(Font.custom(V4Fuente.anchoSemibold, size: 22, relativeTo: .title3))
        Group {
            if Adaptable.esLetraGrande(tamanoDeLetra) {
                // Letra grande (maqueta 9b): volver, el título en lo que sobra y la cuenta atrás, sin encimarse.
                HStack(spacing: V4Espacio.s2) {
                    atras
                    rotulo
                        .foregroundStyle(c.tx)
                        .lineLimit(1)
                        .minimumScaleFactor(0.7)
                        .frame(maxWidth: .infinity)
                        .accessibilityAddTraits(.isHeader)
                    relojVisible
                }
            } else {
                ZStack {
                    rotulo
                        .foregroundStyle(c.tx)
                        .lineLimit(1)
                        .accessibilityAddTraits(.isHeader)
                    HStack(spacing: V4Espacio.s2) {
                        atras
                        Spacer(minLength: V4Espacio.s2)
                        relojVisible
                    }
                }
            }
        }
        .dynamicTypeSize(...DynamicTypeSize.accessibility2)
        .padding(.horizontal, V4Espacio.margen - 4)
        .padding(.vertical, V4Espacio.s2)
        .frame(maxWidth: .infinity)
        .v4CabeceraFundida()
    }

    @ViewBuilder
    private var atras: some View {
        if let alVolver {
            V4BotonRedondo(glifo: "caret-left", etiqueta: "Volver", peso: .negrita, lado: 44, accion: alVolver)
        } else {
            Color.clear.frame(width: 44, height: 44)
        }
    }

    @ViewBuilder
    private var relojVisible: some View {
        switch reloj {
        case .oculto:
            Color.clear.frame(width: 44, height: 44)
        case .corriendo(let segundos):
            V4PagoReloj(segundos: segundos)
        case .vencido:
            let c: V4Colores = piel.v4
            HStack(spacing: V4Espacio.s1) {
                V4Glifo("clock-countdown", .relleno, tam: 18)
                Text("Venció").font(V4Rol.fuerte.font)
            }
            .foregroundStyle(c.bad)
            .padding(.horizontal, V4Espacio.s4)
            .frame(minHeight: 44)
            .background(Capsule(style: .continuous).fill(c.badBg))
            .accessibilityElement(children: .combine)
        }
    }
}

/// Anillo que se vacía y «9:40». Roja con menos de 2 minutos.
struct V4PagoReloj: View {
    @Environment(\.piel) private var piel
    let segundos: Int
    @State private var maximo = 0

    var body: some View {
        let c: V4Colores = piel.v4
        let poco: Bool = CompraReloj.estaPorVencer(segundos)
        let color: Color = poco ? c.bad : c.tx
        let lleno: Double = V4PagoLogica.fraccion(segundos: segundos, maximo: max(maximo, segundos))
        HStack(spacing: V4Espacio.s2) {
            ZStack {
                Circle().stroke(c.line2, lineWidth: 3)
                Circle()
                    .trim(from: 0, to: CGFloat(lleno))
                    .stroke(color, style: StrokeStyle(lineWidth: 3, lineCap: .round))
                    .rotationEffect(.degrees(-90))
                    .animation(.linear(duration: 1), value: segundos)
            }
            .frame(width: 24, height: 24)
            Text(CompraReloj.texto(segundos))
                .font(Font.custom(V4Fuente.anchoSemibold, size: 18, relativeTo: .headline).monospacedDigit())
                .foregroundStyle(color)
                .lineLimit(1)
                .fixedSize()
        }
        .dynamicTypeSize(...DynamicTypeSize.xxLarge)
        .padding(.leading, V4Espacio.s3)
        .padding(.trailing, V4Espacio.s4)
        .frame(minHeight: 44)
        .background(Capsule(style: .continuous).fill(poco ? c.badBg : c.bg2))
        .onChange(of: segundos, initial: true) { (_: Int, nuevo: Int) in
            if nuevo > maximo { maximo = nuevo }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Tu apartado vence en " + CompraReloj.texto(segundos))
    }
}

// MARK: Avisos

enum V4PagoTonoAviso { case info, aviso, error }

/// Un aviso del pago (modo demostración, un error, un recordatorio): glifo y texto sobre un fondo suave del color del tono.
struct V4PagoAviso: View {
    @Environment(\.piel) private var piel
    let texto: String
    var tono: V4PagoTonoAviso = .info

    var body: some View {
        let c: V4Colores = piel.v4
        let par: (fondo: Color, color: Color, glifo: String) = estilo(c)
        HStack(alignment: .top, spacing: V4Espacio.s3) {
            V4Glifo(par.glifo, .relleno, tam: 20)
                .foregroundStyle(par.color)
            Text(texto)
                .font(V4Rol.cuerpo.font)
                .foregroundStyle(c.tx)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(V4Espacio.s4)
        .background(RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous).fill(par.fondo))
    }

    private func estilo(_ c: V4Colores) -> (fondo: Color, color: Color, glifo: String) {
        switch tono {
        case .info: return (c.infoBg, c.info, "info")
        case .aviso: return (c.warnBg, c.warn, "warning")
        case .error: return (c.badBg, c.bad, "warning-octagon")
        }
    }
}

// MARK: Evento

/// El evento que se paga: cartel, título, cuándo y dónde, y la zona con sus lugares.
@MainActor
struct V4PagoEvento: View {
    @Environment(\.piel) private var piel
    @Environment(\.displayScale) private var escala
    @Environment(\.dynamicTypeSize) private var tamanoDeLetra
    let modelo: CheckoutModelo

    var body: some View {
        let c: V4Colores = piel.v4
        let evento: EventoCatalogo = modelo.apartado.evento
        let zona: TimeZone = V4InicioBoletoLogica.zona(evento.timezone)
        let cuando: String = V4InicioBoletoLogica.fechaYHora(Formato.fecha(evento.startsAt), zona: zona)
        let recinto: String? = CompradorLogica.recintoCorto(evento.venueName)
        let linea: String = [cuando.isEmpty ? "Fecha por confirmar" : cuando, recinto].compactMap { (p: String?) -> String? in p }.joined(separator: " · ")
        let variante: String = evento.artwork.flatMap { (a: EventoArte) -> String? in V4InicioBoletoLogica.varianteDeCartel(a) } ?? "poster"
        V4Tarjeta(relleno: V4Espacio.s3) {
            HStack(alignment: .top, spacing: V4Espacio.s4) {
                V4Arte(V4Imagen.fuente(evento, variante: variante, ancho: 74, escala: escala), glifo: V4Imagen.glifo(evento))
                    .frame(width: 74, height: 98)
                    .clipShape(RoundedRectangle(cornerRadius: V4Radio.sm, style: .continuous))
                VStack(alignment: .leading, spacing: V4Espacio.s2) {
                    Text(evento.title)
                        .v4(.seccion)
                        .foregroundStyle(c.tx)
                        .lineLimit(letraGrande ? nil : 2)
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityAddTraits(.isHeader)
                    V4Renglones(linea: linea)
                        .font(V4Rol.meta.font)
                        .foregroundStyle(c.tx2)
                        .lineLimit(letraGrande ? nil : 2)
                        .fixedSize(horizontal: false, vertical: true)
                    V4PagoEtiquetaDeZona(nombre: modelo.apartado.oferta.name)
                    if let lugares = modelo.apartado.detalleLugares {
                        Text(lugares)
                            .font(V4Rol.meta.font)
                            .foregroundStyle(c.tx2)
                            .lineLimit(letraGrande ? nil : 2)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
        .environment(\.v4Tinte, V4Tinte(evento: evento, oscuro: c.oscuro))
    }

    private var letraGrande: Bool { Adaptable.esLetraGrande(tamanoDeLetra) }

}

/// «Platea baja» con su butaca, en el tinte del evento.
struct V4PagoEtiquetaDeZona: View {
    @Environment(\.v4Tinte) private var tinte
    let nombre: String

    var body: some View {
        HStack(spacing: V4Espacio.s1 + 2) {
            V4Glifo("armchair", .relleno, tam: 15)
            Text(nombre)
                .font(V4Rol.etiqueta.font)
                .lineLimit(1)
        }
        .foregroundStyle(tinte.evInk)
        .padding(.horizontal, V4Espacio.s3)
        .frame(minHeight: 30)
        .background(Capsule(style: .continuous).fill(tinte.evSoft))
        .accessibilityElement(children: .combine)
    }
}

// MARK: Comprador

/// Con quién se compra: iniciales, nombre y correo en una línea y un lápiz para cambiarlos. Si la cuenta no trae los datos completos (o la
/// persona toca el lápiz) se abren los tres campos de siempre, con las mismas validaciones.
@MainActor
struct V4PagoComprador: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoDeLetra
    @Bindable var modelo: CheckoutModelo
    @State private var editando = false

    private var enUnaLinea: Bool { modelo.datosDeCuenta && !editando && modelo.erroresFormulario.esValido }

    var body: some View {
        if enUnaLinea {
            resumen
        } else {
            campos
        }
    }

    private var resumen: some View {
        let c: V4Colores = piel.v4
        let iniciales: String = V4PagoLogica.iniciales(nombre: modelo.nombre, correo: modelo.correo)
        let grande: Bool = Adaptable.esLetraGrande(tamanoDeLetra)
        return V4Tarjeta(relleno: V4Espacio.s3) {
            HStack(alignment: grande ? .top : .center, spacing: V4Espacio.s4) {
                ZStack {
                    Circle().fill(c.ink)
                    if iniciales.isEmpty {
                        V4Glifo("user-circle", .relleno, tam: 28).foregroundStyle(c.onInk)
                    } else {
                        Text(iniciales)
                            .font(Font.custom(V4Fuente.anchoSemibold, size: 20, relativeTo: .headline))
                            .foregroundStyle(c.onInk)
                            .lineLimit(1)
                            // El círculo no crece: las iniciales tampoco, o se vuelven «…».
                            .dynamicTypeSize(...DynamicTypeSize.xLarge)
                    }
                }
                .frame(width: 56, height: 56)
                .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 2) {
                    Text(modelo.nombre)
                        .font(V4Rol.fuerte.font)
                        .foregroundStyle(c.tx)
                        .lineLimit(grande ? nil : 1)
                        .minimumScaleFactor(grande ? 1 : 0.8)
                        .fixedSize(horizontal: false, vertical: true)
                    Text(CorreoPerfilR8.paraMostrar(modelo.correo))
                        .accessibilityLabel(modelo.correo)
                        .font(V4Rol.cuerpo.font)
                        .foregroundStyle(c.tx2)
                        .lineLimit(grande ? nil : 1)
                        .minimumScaleFactor(grande ? 1 : 0.8)
                        .fixedSize(horizontal: false, vertical: true)
                    if grande {
                        // Letra grande (maqueta 9b): «Cambiar» en letras, debajo de los datos, en lugar del lápiz.
                        Button {
                            editando = true
                        } label: {
                            Text("Cambiar")
                                .font(V4Rol.fuerte.font)
                                .foregroundStyle(c.info)
                                .frame(minHeight: V4Espacio.toque, alignment: .leading)
                                .contentShape(Rectangle())
                        }
                        .buttonStyle(V4EstiloPulsado())
                        .accessibilityLabel("Cambiar mis datos")
                        .accessibilityIdentifier("checkout.cambiar-datos")
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                if !grande {
                    Button {
                        editando = true
                    } label: {
                        V4Glifo("pencil-simple", .regular, tam: 24)
                            .foregroundStyle(c.tx2)
                            .frame(width: V4Espacio.toqueMinimo, height: V4Espacio.toqueMinimo)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(V4EstiloPulsado())
                    .accessibilityLabel("Cambiar mis datos")
                    .accessibilityIdentifier("checkout.cambiar-datos")
                }
            }
        }
        .disabled(modelo.vencido)
    }

    private var campos: some View {
        let c: V4Colores = piel.v4
        let errores: CompraFormulario.Errores = modelo.erroresFormulario
        return V4Tarjeta {
            VStack(alignment: .leading, spacing: V4Espacio.s3) {
                HStack {
                    Text("Tus datos")
                        .v4(.seccion)
                        .foregroundStyle(c.tx)
                        .accessibilityAddTraits(.isHeader)
                    Spacer(minLength: V4Espacio.s2)
                    if modelo.datosDeCuenta && errores.esValido {
                        Button {
                            editando = false
                        } label: {
                            Text("Listo")
                                .font(V4Rol.fuerte.font)
                                .foregroundStyle(c.tx)
                                .frame(minWidth: V4Espacio.toqueMinimo, minHeight: V4Espacio.toqueMinimo)
                                .contentShape(Rectangle())
                        }
                        .buttonStyle(V4EstiloPulsado())
                        .accessibilityIdentifier("checkout.datos-listo")
                    }
                }
                CampoBT(
                    titulo: "Nombre completo",
                    texto: $modelo.nombre,
                    marcador: "Nombre y apellido",
                    contenido: .name,
                    mayusculas: .words,
                    error: errores.nombre
                )
                CampoBT(
                    titulo: "Correo",
                    texto: $modelo.correo,
                    marcador: "nombre@correo.com",
                    teclado: .emailAddress,
                    contenido: .emailAddress,
                    mayusculas: .never,
                    corregir: false,
                    error: errores.correo
                )
                CampoBT(
                    titulo: "Celular (opcional)",
                    texto: $modelo.celular,
                    marcador: "10 dígitos",
                    teclado: .phonePad,
                    contenido: .telephoneNumber,
                    mayusculas: .never,
                    corregir: false,
                    error: errores.celular
                )
                Text("Aquí te mandamos tus boletos y el comprobante.")
                    .font(V4Rol.meta.font)
                    .foregroundStyle(c.tx2)
            }
        }
        .disabled(modelo.vencido)
    }
}

// MARK: Tipos de boleto

/// «Tipo de boleto» (niño, estudiante…) cuando la zona los tiene: un renglón por tipo con − y +. Mismas cantidades, topes y avisos.
@MainActor
struct V4PagoTipos: View {
    @Environment(\.piel) private var piel
    let modelo: CheckoutModelo

    var body: some View {
        let c: V4Colores = piel.v4
        V4Tarjeta {
            VStack(alignment: .leading, spacing: V4Espacio.s3) {
                Text("Tipo de boleto")
                    .v4(.seccion)
                    .foregroundStyle(c.tx)
                    .accessibilityAddTraits(.isHeader)
                Text(CheckoutLogica.avisoCantidad(modelo.apartado.cantidad))
                    .font(V4Rol.meta.font)
                    .foregroundStyle(c.tx2)
                    .fixedSize(horizontal: false, vertical: true)
                ForEach(modelo.opcionesTipo, id: \.id) { (opcion: OpcionTipo) in
                    V4PagoTipoFila(modelo: modelo, opcion: opcion)
                }
                if let aviso = modelo.avisoTipos {
                    V4PagoAviso(texto: aviso, tono: .aviso)
                }
                partidas
            }
        }
        .disabled(modelo.vencido)
    }

    @ViewBuilder
    private var partidas: some View {
        if modelo.hayTotal, let cotizacion = modelo.cotizacion {
            let conTipo: [PartidaCotizacion] = cotizacion.partidasConTipo
            if !conTipo.isEmpty {
                VStack(alignment: .leading, spacing: V4Espacio.s1) {
                    ForEach(conTipo, id: \.self) { (partida: PartidaCotizacion) in
                        Text(CheckoutLogica.lineaPartida(partida))
                            .font(V4Rol.etiqueta.font)
                            .foregroundStyle(piel.v4.goldText)
                    }
                }
            }
        }
    }
}

@MainActor
struct V4PagoTipoFila: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoDeLetra
    let modelo: CheckoutModelo
    let opcion: OpcionTipo

    private var cantidad: Int { modelo.cantidadDe(opcion.tipo) }
    private var tope: Int { modelo.topeDe(opcion.tipo) }

    var body: some View {
        let c: V4Colores = piel.v4
        // Con letra grande el − y el + bajan debajo del nombre y del precio: nada se corta ni se encima.
        if Adaptable.esLetraGrande(tamanoDeLetra) {
            VStack(alignment: .leading, spacing: V4Espacio.s2) {
                datos(c)
                pasos(c)
            }
        } else {
            HStack(spacing: V4Espacio.s3) {
                datos(c)
                pasos(c)
            }
        }
    }

    private func datos(_ c: V4Colores) -> some View {
        Group {
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: V4Espacio.s2) {
                    Text(opcion.tipo.name)
                        .font(V4Rol.fuerte.font)
                        .foregroundStyle(c.tx)
                        .lineLimit(2)
                        .fixedSize(horizontal: false, vertical: true)
                    if opcion.tipo.discountPercent > 0 {
                        V4Chip(texto: "−\(opcion.tipo.discountPercent) %", tono: .ok)
                    }
                }
                if let precio = opcion.precio {
                    Text(Formato.precio(precio) + " c/u")
                        .font(V4Rol.meta.font)
                        .foregroundStyle(c.tx2)
                }
                if let nota = opcion.tipo.doorNote, !nota.isEmpty {
                    Text("En la puerta: " + nota)
                        .font(V4Rol.meta.font)
                        .foregroundStyle(c.tx2)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    private func pasos(_ c: V4Colores) -> some View {
        HStack(spacing: V4Espacio.s2) {
            paso(glifo: "minus", etiqueta: "Quitar un boleto \(opcion.tipo.name)", apagado: cantidad <= 0) {
                modelo.cambiarTipo(opcion.tipo, delta: -1)
            }
            Text("\(cantidad)")
                .font(V4Rol.cifraS.font)
                .foregroundStyle(c.tx)
                .frame(minWidth: 24)
            paso(glifo: "plus", etiqueta: "Agregar un boleto \(opcion.tipo.name)", apagado: cantidad >= tope) {
                modelo.cambiarTipo(opcion.tipo, delta: 1)
            }
        }
    }

    private func paso(glifo: String, etiqueta: String, apagado: Bool, accion: @escaping () -> Void) -> some View {
        let c: V4Colores = piel.v4
        return Button {
            Haptica.toque(.light)
            accion()
        } label: {
            V4Glifo(glifo, .negrita, tam: 18)
                .foregroundStyle(apagado ? c.tx3 : c.tx)
                .frame(width: 44, height: 44)
                .background(Circle().fill(c.bg2))
                .contentShape(Circle())
        }
        .buttonStyle(V4EstiloPulsado())
        .disabled(apagado)
        .accessibilityLabel(etiqueta)
    }
}

// MARK: Método de pago

/// «Método de pago»: tarjeta, SPEI y OXXO con su ícono; con tarjeta y un total que llegue al mínimo del banco, los meses sin intereses.
@MainActor
struct V4PagoMetodos: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoDeLetra
    @Bindable var modelo: CheckoutModelo

    var body: some View {
        let c: V4Colores = piel.v4
        VStack(alignment: .leading, spacing: V4Espacio.s2) {
            Text("Método de pago")
                .font(V4Rol.etiqueta.font)
                .foregroundStyle(c.tx2)
                .padding(.horizontal, V4Espacio.s1)
                .padding(.top, V4Espacio.s2)
                .accessibilityAddTraits(.isHeader)
            V4Tarjeta(relleno: 0) {
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(modelo.metodos, id: \.self) { (clave: String) in
                        V4PagoMetodoFila(
                            clave: clave,
                            activo: modelo.metodo == clave,
                            ultima: clave == modelo.metodos.last && !modelo.muestraMsi,
                            total: modelo.cotizacionVigente?.methodTotals[clave.uppercased()],
                            ahorro: modelo.cotizacionVigente?.ahorro(con: clave),
                            calculando: modelo.cotizando && !(modelo.cotizacion?.methodTotals.isEmpty ?? true)
                        ) {
                            Haptica.toque(.light)
                            modelo.metodo = clave
                            if clave != "CARD" { modelo.mensualidades = 1 }
                        }
                    }
                    if modelo.muestraMsi {
                        meses
                    }
                }
            }
            .disabled(modelo.vencido)
        }
    }

    private func plano(_ plan: Int, total: Double?) -> some View {
        V4PagoPlan(
            meses: plan,
            cuota: total.map { (t: Double) -> Double in V4PagoLogica.cuota(total: t, meses: plan) },
            activo: modelo.mensualidades == plan
        ) {
            Haptica.toque(.light)
            modelo.mensualidades = plan
        }
    }

    private var meses: some View {
        let c: V4Colores = piel.v4
        let planes: [Int] = V4PagoLogica.planes(modelo.apartado.config.plans)
        let total: Double? = modelo.total
        return VStack(alignment: .leading, spacing: V4Espacio.s2) {
            Text("Meses sin intereses")
                .font(V4Rol.etiqueta.font)
                .foregroundStyle(c.tx2)
                .padding(.horizontal, V4Espacio.s4)
                .padding(.top, V4Espacio.s3)
            if Adaptable.esLetraGrande(tamanoDeLetra) {
                // Letra grande (maqueta 9b): los planes en dos columnas, sin deslizar de lado.
                LazyVGrid(
                    columns: [GridItem(.flexible(), spacing: V4Espacio.s2), GridItem(.flexible(), spacing: V4Espacio.s2)],
                    spacing: V4Espacio.s2
                ) {
                    ForEach(planes, id: \.self) { (plan: Int) in
                        plano(plan, total: total)
                    }
                }
                .padding(.horizontal, V4Espacio.s4)
                .padding(.vertical, 2)
            } else {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(spacing: V4Espacio.s2) {
                        ForEach(planes, id: \.self) { (plan: Int) in
                            plano(plan, total: total)
                        }
                    }
                    .padding(.leading, V4Espacio.s4)
                    .padding(.trailing, V4FilaDeLado.aire)
                    .padding(.vertical, 2)
                }
                .v4SigueDeLado()
            }
            Text("Si el banco no los ofrece en este comercio, se cobra de contado.")
                .font(V4Rol.meta.font)
                .foregroundStyle(c.tx2)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.horizontal, V4Espacio.s4)
                .padding(.bottom, V4Espacio.s4)
        }
    }
}

/// Un método: ícono, nombre, cómo se paga y el círculo de elegido. Con precios por forma de pago, también su total y lo que se ahorra.
struct V4PagoMetodoFila: View {
    @Environment(\.piel) private var piel
    let clave: String
    let activo: Bool
    let ultima: Bool
    var total: Double?
    var ahorro: Double?
    /// Se está volviendo a cotizar: la fila lo dice en vez de enseñar el total de antes, y no cambia de alto.
    var calculando = false
    let accion: () -> Void

    var body: some View {
        let c: V4Colores = piel.v4
        let icono: (clave: String, glifo: String, color: Color) = V4PagoLogica.iconoDeMetodo(clave)
        let nombre: String = V4PagoLogica.nombreDeMetodo(clave)
        let detalle: String = V4PagoLogica.detalleDeMetodo(clave)
        Button(action: accion) {
            HStack(spacing: V4Espacio.s4) {
                V4IconoDeAccion(clave: icono.clave, glifo: icono.glifo, color: icono.color, lado: 48)
                VStack(alignment: .leading, spacing: 2) {
                    Text(nombre)
                        .font(V4Rol.fuerte.font)
                        .foregroundStyle(c.tx)
                        .multilineTextAlignment(.leading)
                    Text(detalle)
                        .font(V4Rol.meta.font)
                        .foregroundStyle(c.tx2)
                        .multilineTextAlignment(.leading)
                        .fixedSize(horizontal: false, vertical: true)
                    if calculando {
                        Text("Calculando…")
                            .font(V4Rol.fuerte.font)
                            .foregroundStyle(c.tx2)
                            .padding(.top, 2)
                    }
                    if let total {
                        ViewThatFits(in: .horizontal) {
                            HStack(alignment: .firstTextBaseline, spacing: V4Espacio.s2) { montos(total) }
                            VStack(alignment: .leading, spacing: 2) { montos(total) }
                        }
                        .padding(.top, 2)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                marca
            }
            .padding(.horizontal, V4Espacio.s4)
            .padding(.vertical, V4Espacio.s3)
            .frame(minHeight: 72)
            .contentShape(Rectangle())
        }
        .buttonStyle(V4EstiloPulsado(hundimiento: 0.98))
        .overlay(alignment: .bottom) {
            if !ultima {
                Rectangle().fill(c.line).frame(height: 1).padding(.leading, V4Espacio.s4 + 48 + V4Espacio.s4)
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(nombre)
        .accessibilityValue(([detalle, calculando ? "Calculando" : nil, total.map(Formato.precio), textoDeAhorro].compactMap { $0 }).joined(separator: ", "))
        .accessibilityAddTraits(activo ? AccessibilityTraits.isSelected : AccessibilityTraits())
    }

    private var textoDeAhorro: String? {
        guard let ahorro else { return nil }
        return "Ahorras " + Formato.precio(ahorro)
    }

    @ViewBuilder
    private func montos(_ total: Double) -> some View {
        let c: V4Colores = piel.v4
        Text(Formato.precio(total))
            .font(V4Rol.fuerte.font)
            .monospacedDigit()
            .foregroundStyle(c.tx)
            .lineLimit(1)
        if let textoDeAhorro {
            Text(textoDeAhorro)
                .font(V4Rol.meta.font)
                .monospacedDigit()
                .foregroundStyle(c.ok)
                .lineLimit(1)
        }
    }

    private var marca: some View {
        let c: V4Colores = piel.v4
        return ZStack {
            if activo {
                Circle().fill(c.ink)
                V4Glifo("check", .negrita, tam: 16).foregroundStyle(c.onInk)
            } else {
                Circle().strokeBorder(c.line2, lineWidth: 2)
            }
        }
        .frame(width: 30, height: 30)
        .accessibilityHidden(true)
    }
}

/// Un plan de meses sin intereses: «3 meses» y lo que se paga cada mes. El elegido lleva el filo de la tinta.
struct V4PagoPlan: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoDeLetra
    let meses: Int
    let cuota: Double?
    let activo: Bool
    let accion: () -> Void

    var body: some View {
        let c: V4Colores = piel.v4
        let forma: RoundedRectangle = RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous)
        let etiqueta: String = V4PagoLogica.etiquetaDePlan(meses)
        Button(action: accion) {
            VStack(alignment: .leading, spacing: 2) {
                Text(etiqueta)
                    .font(Font.custom(V4Fuente.anchoSemibold, size: 16, relativeTo: .body))
                    .foregroundStyle(c.tx)
                if let cuota {
                    Text(Formato.precio(cuota))
                        .font(Font.custom(V4Fuente.medium, size: 14, relativeTo: .subheadline).monospacedDigit())
                        .foregroundStyle(c.tx2)
                }
            }
            .padding(.horizontal, V4Espacio.s4)
            .padding(.vertical, V4Espacio.s2)
            .frame(minWidth: 96, maxWidth: Adaptable.esLetraGrande(tamanoDeLetra) ? .infinity : nil, minHeight: 58, alignment: .leading)
            .background(forma.fill(activo ? c.card : c.bg2))
            .overlay(forma.strokeBorder(activo ? c.ink : Color.clear, lineWidth: 2))
            .contentShape(forma)
        }
        .buttonStyle(V4EstiloPulsado(hundimiento: 0.97))
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(etiqueta)
        .accessibilityValue(cuota.map { (v: Double) -> String in Formato.precio(v) + (meses > 1 ? " al mes" : "") } ?? "")
        .accessibilityAddTraits(activo ? AccessibilityTraits.isSelected : AccessibilityTraits())
    }
}

// MARK: Totales

/// El desglose y el total que manda el servidor. Mientras llega, o si falló, no se inventa ninguno.
@MainActor
struct V4PagoTotales: View {
    @Environment(\.piel) private var piel
    @Environment(SessionStore.self) private var sesion
    let modelo: CheckoutModelo
    /// En dos columnas el total va fijo junto a «Pagar» y aquí queda solo el desglose.
    var conTotal: Bool = true

    var body: some View {
        let c: V4Colores = piel.v4
        V4Tarjeta {
            VStack(alignment: .leading, spacing: V4Espacio.s3) {
                desglose
                if conTotal {
                    Rectangle().fill(c.line).frame(height: 1)
                    V4PagoTotal(modelo: modelo)
                }
                if let error = modelo.errorCotizacion {
                    V4PagoAviso(texto: error, tono: .error)
                    V4Boton(titulo: "Volver a calcular", glifo: "arrow-clockwise", estilo: .secundario, alto: 48) {
                        Task { await modelo.cotizar(api: sesion.comprador) }
                    }
                }
            }
        }
    }

    @ViewBuilder
    private var desglose: some View {
        let c: V4Colores = piel.v4
        if modelo.hayTotal, let cotizacion = modelo.cotizacion {
            VStack(alignment: .leading, spacing: V4Espacio.s2) {
                ForEach(V4PagoLogica.desglose(boletos: modelo.apartado.resumen, cotizacion: cotizacion)) { (linea: V4PagoLinea) in
                    HStack(alignment: .firstTextBaseline, spacing: V4Espacio.s3) {
                        Text(linea.titulo)
                            .font(V4Rol.cuerpo.font)
                            .foregroundStyle(linea.tono == .descuento ? c.ok : c.tx2)
                            .fixedSize(horizontal: false, vertical: true)
                        Spacer(minLength: V4Espacio.s2)
                        Text(linea.valor)
                            .font(Font.custom(V4Fuente.medium, size: 16, relativeTo: .body).monospacedDigit())
                            .foregroundStyle(linea.tono == .descuento ? c.ok : c.tx)
                            .lineLimit(1)
                            .fixedSize(horizontal: true, vertical: false)
                    }
                    .accessibilityElement(children: .combine)
                }
            }
        } else if modelo.errorCotizacion == nil && modelo.avisoTipos == nil {
            HStack(spacing: V4Espacio.s2) {
                ProgressView().tint(c.tx2)
                Text("Calculando el total…")
                    .font(V4Rol.cuerpo.font)
                    .foregroundStyle(c.tx2)
            }
        } else {
            Text(modelo.apartado.resumen)
                .font(V4Rol.cuerpo.font)
                .foregroundStyle(c.tx2)
        }
    }
}

/// «Total a pagar» y su cifra.
@MainActor
struct V4PagoTotal: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoDeLetra
    let modelo: CheckoutModelo

    var body: some View {
        let c: V4Colores = piel.v4
        // Letra grande (maqueta 9b): «Total a pagar» arriba y la cifra debajo, sin comprimirla.
        let grande: Bool = Adaptable.esLetraGrande(tamanoDeLetra)
        let disposicion: AnyLayout = grande
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: V4Espacio.s1))
            : AnyLayout(HStackLayout(alignment: .lastTextBaseline, spacing: V4Espacio.s3))
        disposicion {
            VStack(alignment: .leading, spacing: 2) {
                Text("Total a pagar")
                    .font(V4Rol.fuerte.font)
                    .foregroundStyle(c.tx)
                Text("Incluye cargos e IVA")
                    .font(V4Rol.meta.font)
                    .foregroundStyle(c.tx2)
            }
            if !grande { Spacer(minLength: V4Espacio.s2) }
            cifra
        }
        .accessibilityElement(children: .combine)
    }

    @ViewBuilder
    private var cifra: some View {
        let c: V4Colores = piel.v4
        if let total = modelo.total {
            Text(Formato.precio(total))
                .font(V4Rol.cifraL.font)
                .tracking(V4Rol.cifraL.rastro * V4Rol.cifraL.tam)
                .foregroundStyle(c.tx)
                .lineLimit(1)
                .minimumScaleFactor(0.6)
                .accessibilityIdentifier("checkout.total")
        } else {
            Text("—")
                .font(V4Rol.cifraL.font)
                .foregroundStyle(c.tx3)
        }
    }
}

// MARK: Formulario completo

/// Todo lo del pago en el orden del diseño: evento, tipos de boleto, comprador, método, código de descuento, totales y avisos.
@MainActor
struct V4PagoFormulario: View {
    @Bindable var modelo: CheckoutModelo

    var body: some View {
        VStack(alignment: .leading, spacing: V4Espacio.s3) {
            V4PagoEvento(modelo: modelo)
            V4PagoAvisoDeVencido(modelo: modelo)
            V4PagoDatosYMetodo(modelo: modelo)
            V4PagoTotales(modelo: modelo)
            V4PagoAvisoDeDemostracion(modelo: modelo)
        }
    }
}

/// Columna izquierda del pago acostado: el evento y el desglose. El total y «Pagar» van fijos debajo.
@MainActor
struct V4PagoLoComprado: View {
    let modelo: CheckoutModelo

    var body: some View {
        V4PagoEvento(modelo: modelo)
        V4PagoAvisoDeVencido(modelo: modelo)
        V4PagoTotales(modelo: modelo, conTotal: false)
        V4PagoAvisoDeDemostracion(modelo: modelo)
    }
}

/// Lo que se llena para pagar: tipos de boleto, comprador, método y código de descuento. En dos columnas es la derecha.
@MainActor
struct V4PagoDatosYMetodo: View {
    @Bindable var modelo: CheckoutModelo

    var body: some View {
        if !modelo.opcionesTipo.isEmpty {
            V4PagoTipos(modelo: modelo)
        }
        V4PagoComprador(modelo: modelo)
        V4PagoMetodos(modelo: modelo)
        CheckoutCodigo(modelo: modelo, v4: true)
    }
}

@MainActor
private struct V4PagoAvisoDeVencido: View {
    let modelo: CheckoutModelo

    var body: some View {
        if modelo.vencido {
            V4PagoAviso(
                texto: "El apartado venció y los lugares se liberaron. Vuelve al evento para elegir otra vez.",
                tono: .aviso
            )
        }
    }
}

@MainActor
private struct V4PagoAvisoDeDemostracion: View {
    let modelo: CheckoutModelo

    var body: some View {
        if modelo.apartado.config.demo {
            V4PagoAviso(texto: "Modo demostración: no se hace ningún cargo real.", tono: .info)
        }
    }
}

// MARK: Barra de abajo

/// «Pagar $3,348.00» con candado, sola abajo. Con el apartado vencido, «Volver al evento». Arriba del botón, si hace falta: por qué está
/// apagado, con qué se paga a meses o el error del cobro.
@MainActor
struct V4PagoBarraInferior: View {
    @Environment(\.piel) private var piel
    let modelo: CheckoutModelo
    /// En dos columnas el total queda fijo arriba del botón y nada lo tapa.
    var conTotal: Bool = false
    let alVencer: () -> Void
    /// Tras `HOLD_NOT_YOURS`: «Elegir otra vez» o «Volver al evento».
    var alElegirDeNuevo: () -> Void = {}
    let alPagar: () -> Void
    /// «Ir a Mis boletos» / «Ver mi compra» cuando un intento anterior sigue en proceso (`ORDER_ACCESS_BUSY`).
    var alVerCompra: (CompraEnProceso) -> Void = { _ in }

    /// Por qué el botón está apagado, salvo cuando el motivo ya se ve en otra parte de la pantalla.
    private var motivo: String? {
        if modelo.errorCotizacion != nil { return nil }
        return CheckoutLogica.textoBloqueo(modelo.bloqueo)
    }

    var body: some View {
        let c: V4Colores = piel.v4
        VStack(spacing: V4Espacio.s2) {
            if let enProceso = modelo.compraEnProceso {
                // Un intento anterior sigue en curso y pudo cobrar: no hay «Pagar» ni «no se cobró»; se va a la compra o se revisa otra vez
                // con la misma llave.
                V4PagoAviso(texto: CompraEnProceso.mensaje, tono: .aviso)
                    .accessibilityIdentifier("checkout.compra-en-proceso")
                V4Boton(titulo: enProceso.tituloPrincipal, glifo: "ticket") { alVerCompra(enProceso) }
                    .accessibilityIdentifier("checkout.ver-compra")
                V4Boton(
                    titulo: CompraEnProceso.revisarOtraVez,
                    glifo: "arrow-clockwise",
                    estilo: .secundario,
                    cargando: modelo.procesando
                ) {
                    alPagar()
                }
                .disabled(!modelo.puedePagar)
                .accessibilityIdentifier("checkout.revisar-otra-vez")
            } else if let rechazo = modelo.apartadoNoValido {
                V4PagoAviso(texto: rechazo.mensaje, tono: .error)
                    .accessibilityIdentifier("checkout.apartado-no-valido")
                V4Boton(titulo: rechazo.boton, glifo: "arrow-u-up-left") { alElegirDeNuevo() }
                    .accessibilityIdentifier("checkout.elegir-de-nuevo")
            } else if modelo.vencido {
                V4Boton(titulo: "Volver al evento", glifo: "arrow-u-up-left") { alVencer() }
            } else {
                if conTotal { V4PagoTotal(modelo: modelo) }
                if let error = modelo.errorPago {
                    V4PagoAviso(texto: error, tono: .error)
                        .accessibilityIdentifier("checkout.error-pago")
                }
                if let apoyo = lineaDeApoyo {
                    Text(apoyo.texto)
                        .font(V4Rol.meta.font)
                        .foregroundStyle(c.tx2)
                        .multilineTextAlignment(.center)
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityIdentifier(apoyo.id)
                }
                V4Boton(
                    titulo: CheckoutLogica.textoBoton(bloqueo: modelo.bloqueo, metodo: modelo.metodo, total: modelo.total),
                    glifo: modelo.metodo == "CARD" ? "lock-simple" : "receipt",
                    cargando: modelo.procesando
                ) {
                    alPagar()
                }
                .disabled(!modelo.puedePagar)
                .accessibilityIdentifier("checkout.pagar")
            }
        }
        .padding(.horizontal, V4Espacio.margen)
        .padding(.top, V4Espacio.s3)
        .padding(.bottom, V4Espacio.s2)
        .frame(maxWidth: .infinity)
        .background(c.bg.ignoresSafeArea(edges: .bottom))
        .overlay(alignment: .top) { Rectangle().fill(c.line).frame(height: 1) }
    }

    private var lineaDeApoyo: (texto: String, id: String)? {
        if let motivo { return (motivo, "checkout.motivo") }
        if modelo.metodo == "CARD" && modelo.mensualidades > 1 { return (modelo.resumenDePago, "checkout.resumen-pago") }
        return nil
    }
}

// MARK: Después de pagar: ¿ya pagaste? y referencia

/// «¿Ya pagaste?»: la tarjeta que sigue a «Pagar» con tarjeta mientras el banco confirma.
@MainActor
struct V4PagoPendiente: View {
    @Environment(SessionStore.self) private var sesion
    @Environment(\.piel) private var piel
    let modelo: CheckoutModelo

    var body: some View {
        let c: V4Colores = piel.v4
        V4Tarjeta {
            VStack(alignment: .leading, spacing: V4Espacio.s4) {
                HStack(spacing: V4Espacio.s3) {
                    V4IconoDeAccion(clave: "recordatorios", glifo: "clock-countdown", color: V4Modulos.ambar, lado: 44)
                    Text("¿Ya pagaste?")
                        .v4(.seccion)
                        .foregroundStyle(c.tx)
                        .accessibilityAddTraits(.isHeader)
                }
                Text("Si ya terminaste en el banco, revisa tu pago. Si cerraste sin pagar, puedes volver al banco.")
                    .font(V4Rol.cuerpo.font)
                    .foregroundStyle(c.tx2)
                    .fixedSize(horizontal: false, vertical: true)
                if let aviso = modelo.avisoPago {
                    V4PagoAviso(texto: aviso, tono: .aviso)
                }
                V4Boton(titulo: "Sí, ya pagué", glifo: "check-circle") {
                    Task {
                        await modelo.verificar(
                            api: sesion.comprador,
                            intentos: CheckoutLogica.intentosVerificacion,
                            silencioso: false
                        )
                    }
                }
                .accessibilityIdentifier("checkout.ya-pague")
                #if DEBUG
                if modelo.puedeSimularPago {
                    // Solo pruebas (compilación DEBUG + API en modo demo): confirma el pago de la orden sin banco.
                    if let error = modelo.errorPago {
                        V4PagoAviso(texto: error, tono: .error)
                    }
                    BotonSimularPago(identificador: "checkout.simular-pago") {
                        Task { await modelo.simularPagoDemo(api: sesion.comprador) }
                    }
                }
                #endif
                if modelo.urlBanco != nil {
                    V4Boton(titulo: "Volver al banco", glifo: "bank", estilo: .secundario) {
                        modelo.reabrirBanco()
                    }
                }
                if let folio = modelo.orden?.publicId {
                    Text("Folio: " + folio)
                        .font(V4Rol.mono.font)
                        .foregroundStyle(c.tx2)
                }
            }
        }
    }
}

/// La referencia de SPEI u OXXO: cada dato con su «Copiar», el monto que manda la orden y cómo seguir.
@MainActor
struct V4PagoReferencia: View {
    @Environment(SessionStore.self) private var sesion
    @Environment(\.piel) private var piel
    let modelo: CheckoutModelo
    let alTerminar: () -> Void

    var body: some View {
        let c: V4Colores = piel.v4
        let icono: (clave: String, glifo: String, color: Color) = V4PagoLogica.iconoDeMetodo(modelo.metodo)
        V4Tarjeta {
            VStack(alignment: .leading, spacing: V4Espacio.s4) {
                HStack(spacing: V4Espacio.s3) {
                    V4IconoDeAccion(clave: icono.clave, glifo: icono.glifo, color: icono.color, lado: 44)
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Referencia de pago")
                            .v4(.seccion)
                            .foregroundStyle(c.tx)
                            .accessibilityAddTraits(.isHeader)
                        Text(V4PagoLogica.nombreDeMetodo(modelo.metodo))
                            .font(V4Rol.meta.font)
                            .foregroundStyle(c.tx2)
                    }
                }
                ForEach(CheckoutLogica.camposReferencia(modelo.orden?.paymentAction), id: \.id) { (campo: CampoReferencia) in
                    V4PagoCampoCopiable(titulo: campo.titulo, valor: campo.valor)
                }
                if let total = modelo.orden?.totalAmount, !total.isEmpty {
                    Text("Monto a pagar: " + (Double(total).map { Formato.precio($0) } ?? total))
                        .font(V4Rol.fuerte.font)
                        .foregroundStyle(c.tx)
                        .fixedSize(horizontal: false, vertical: true)
                }
                Text("Paga con esta referencia. Cuando se confirme el pago, tus boletos aparecen en Mis boletos.")
                    .font(V4Rol.cuerpo.font)
                    .foregroundStyle(c.tx2)
                    .fixedSize(horizontal: false, vertical: true)
                if let aviso = modelo.avisoPago {
                    V4PagoAviso(texto: aviso, tono: .aviso)
                }
                V4Boton(titulo: "Revisar si ya se pagó", glifo: "arrow-clockwise") {
                    Task { await modelo.verificar(api: sesion.comprador, intentos: 1, silencioso: false) }
                }
                .accessibilityIdentifier("checkout.revisar-pago")
                #if DEBUG
                if modelo.puedeSimularPago {
                    // Solo pruebas: SPEI y OXXO no tienen cómo pagarse en una API demo; esto confirma la orden.
                    if let error = modelo.errorPago {
                        V4PagoAviso(texto: error, tono: .error)
                    }
                    BotonSimularPago(identificador: "checkout.simular-pago") {
                        Task { await modelo.simularPagoDemo(api: sesion.comprador) }
                    }
                }
                #endif
                V4Boton(titulo: "Cerrar y pagar después", estilo: .tonal) {
                    alTerminar()
                }
                .accessibilityIdentifier("checkout.cerrar-pagar-despues")
            }
        }
    }
}

/// Un dato de la referencia (referencia, CLABE o concepto) que se copia con un toque.
struct V4PagoCampoCopiable: View {
    @Environment(\.piel) private var piel
    let titulo: String
    let valor: String
    @State private var copiado = false

    var body: some View {
        let c: V4Colores = piel.v4
        HStack(spacing: V4Espacio.s3) {
            VStack(alignment: .leading, spacing: 2) {
                Text(titulo)
                    .font(V4Rol.meta.font)
                    .foregroundStyle(c.tx2)
                Text(valor)
                    .font(Font.custom(V4Fuente.mono, size: 17, relativeTo: .body))
                    .foregroundStyle(c.tx)
                    .textSelection(.enabled)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            Button {
                UIPasteboard.general.string = valor
                copiado = true
                Haptica.toque(.light)
            } label: {
                HStack(spacing: V4Espacio.s1 + 2) {
                    if copiado {
                        V4Glifo("check", .negrita, tam: 16)
                    } else {
                        V4Glifo("copy", .relleno, tam: 16)
                    }
                    Text(copiado ? "Copiado" : "Copiar").font(V4Rol.etiqueta.font)
                }
                .foregroundStyle(copiado ? c.ok : c.tx)
                .padding(.horizontal, V4Espacio.s3)
                .frame(minHeight: V4Espacio.toqueMinimo)
                .background(Capsule(style: .continuous).fill(c.bg2))
                .contentShape(Capsule(style: .continuous))
            }
            .buttonStyle(V4EstiloPulsado())
            .accessibilityLabel("Copiar " + titulo)
        }
        .padding(V4Espacio.s3)
        .background(RoundedRectangle(cornerRadius: V4Radio.sm, style: .continuous).fill(c.card2))
        .task(id: copiado) {
            guard copiado else { return }
            try? await Task.sleep(nanoseconds: 2_000_000_000)
            copiado = false
        }
    }
}
