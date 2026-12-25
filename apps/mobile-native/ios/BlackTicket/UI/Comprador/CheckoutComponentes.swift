import SwiftUI

// Piezas de la pantalla de pago. Cada una es chica a propósito: SwiftUI compila mejor vistas cortas.

// MARK: Resumen del apartado

/// Qué se está comprando y cuánto tiempo queda para pagar.
@MainActor
struct CheckoutResumen: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamano
    let modelo: CheckoutModelo

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .top, spacing: 12) {
                CarteleraCartel(
                    url: Configuracion.urlImagen(modelo.apartado.evento.image),
                    categoria: modelo.apartado.evento.category,
                    id: modelo.apartado.evento.id
                )
                .frame(width: 56, height: 72)
                .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
                VStack(alignment: .leading, spacing: 3) {
                    Text(modelo.apartado.evento.title)
                        .font(Tipografia.texto(17, .bold))
                        .foregroundStyle(piel.tinta)
                        .lineLimit(Adaptable.esLetraGrande(tamano) ? nil : 2)
                        .fixedSize(horizontal: false, vertical: true)
                    Text(Formato.fechaHoraDelEvento(modelo.apartado.evento.startsAt, zonaId: modelo.apartado.evento.timezone))
                        .font(Tipografia.cifra(13, .regular))
                        .foregroundStyle(piel.tintaSuave)
                        .fixedSize(horizontal: false, vertical: true)
                    Text(modelo.apartado.resumen)
                        .font(Tipografia.cifra(14, .semibold))
                        .foregroundStyle(piel.acento)
                        .fixedSize(horizontal: false, vertical: true)
                    if let lugares = modelo.apartado.detalleLugares {
                        Text(lugares)
                            .font(Tipografia.cifra(12, .regular))
                            .foregroundStyle(piel.tintaSuave)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            if !piel.v2 { reloj }
        }
        .tarjeta(piel)
    }

    @ViewBuilder
    private var reloj: some View {
        if modelo.orden == nil {
            if modelo.vencido {
                HStack(spacing: 8) {
                    IconoBT("lock.fill", tam: 22).foregroundStyle(piel.peligro)
                    Text("Venció")
                        .font(Tipografia.texto(15, .bold))
                        .foregroundStyle(piel.peligro)
                }
                .accessibilityElement(children: .combine)
            } else if let segundos = modelo.segundos {
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    IconoBT("timer", tam: 22)
                        .foregroundStyle(CompraReloj.estaPorVencer(segundos) ? piel.peligro : BtAccion.aviso)
                    Text("Tu apartado vence en \(CompraReloj.texto(segundos))")
                        .font(Tipografia.cifra(15, .semibold))
                        .foregroundStyle(CompraReloj.estaPorVencer(segundos) ? piel.peligro : piel.tinta)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .accessibilityElement(children: .combine)
            }
        }
    }
}

// MARK: Formulario

/// Todo lo que se llena antes de pagar.
@MainActor
struct CheckoutFormulario: View {
    @Environment(\.piel) private var piel
    @Bindable var modelo: CheckoutModelo
    let alVencer: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            if piel.v2 { CheckoutHeroeV2(modelo: modelo) }
            CheckoutResumen(modelo: modelo)
            if modelo.vencido {
                vencido
            }
            if !modelo.opcionesTipo.isEmpty {
                CheckoutTipos(modelo: modelo)
            }
            CheckoutDatos(modelo: modelo)
            CheckoutCodigo(modelo: modelo)
            CheckoutMetodos(modelo: modelo)
            if !piel.v2 { CheckoutTotal(modelo: modelo) }
            if modelo.apartado.config.demo {
                BannerAviso(texto: "Modo demostración: no se hace ningún cargo real.", tipo: .info)
            }
            if let error = modelo.errorPago {
                BannerAviso(texto: error, tipo: .error)
            }
        }
    }

    private var vencido: some View {
        VStack(alignment: .leading, spacing: 10) {
            BannerAviso(
                texto: "El apartado venció y los lugares se liberaron. Vuelve al evento para elegir otra vez.",
                tipo: .aviso
            )
            BotonSecundario(titulo: "Volver al evento", icono: "arrow.uturn.backward", color: BtAccion.marca) {
                alVencer()
            }
        }
    }
}

// MARK: Tipos de boleto

@MainActor
struct CheckoutTipos: View {
    @Environment(\.piel) private var piel
    let modelo: CheckoutModelo

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Tipo de boleto")
                .font(Tipografia.texto(17, .bold))
                .foregroundStyle(piel.tinta)
            Text(CheckoutLogica.avisoCantidad(modelo.apartado.cantidad))
                .font(Tipografia.texto(13))
                .foregroundStyle(piel.tintaSuave)
            ForEach(modelo.opcionesTipo, id: \.id) { (opcion: OpcionTipo) in
                CheckoutTipoFila(modelo: modelo, opcion: opcion)
            }
            if let aviso = modelo.avisoTipos {
                BannerAviso(texto: aviso, tipo: .aviso)
            }
            partidas
        }
        .tarjeta(piel)
        .disabled(modelo.vencido)
    }

    @ViewBuilder
    private var partidas: some View {
        if modelo.hayTotal, let cotizacion = modelo.cotizacion {
            let conTipo: [PartidaCotizacion] = cotizacion.partidasConTipo
            if !conTipo.isEmpty {
                VStack(alignment: .leading, spacing: 4) {
                    ForEach(conTipo, id: \.self) { (partida: PartidaCotizacion) in
                        Text(CheckoutLogica.lineaPartida(partida))
                            .font(Tipografia.cifra(13, .semibold))
                            .foregroundStyle(piel.acento)
                    }
                }
            }
        }
    }
}

@MainActor
struct CheckoutTipoFila: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamano
    let modelo: CheckoutModelo
    let opcion: OpcionTipo

    private var cantidad: Int { modelo.cantidadDe(opcion.tipo) }
    private var tope: Int { modelo.topeDe(opcion.tipo) }

    /// Nombre y botones − / + en una fila; con letra grande, los botones pasan debajo del nombre y del precio.
    private var disposicion: AnyLayout {
        CompradorMedidas.filaOColumna(
            apilar: Adaptable.esLetraGrande(tamano), horizontal: .leading, vertical: .center, espacio: Esp.s
        )
    }

    var body: some View {
        disposicion {
            VStack(alignment: .leading, spacing: 3) {
                HStack(spacing: 6) {
                    Text(opcion.tipo.name)
                        .font(Tipografia.texto(16, .semibold))
                        .foregroundStyle(piel.tinta)
                        .fixedSize(horizontal: false, vertical: true)
                    if opcion.tipo.discountPercent > 0 {
                        Insignia(texto: "−\(opcion.tipo.discountPercent) %", color: piel.exito, tamano: 11)
                    }
                }
                if let precio = opcion.precio {
                    Text(Formato.precio(precio) + " c/u")
                        .font(Tipografia.cifra(13, .regular))
                        .foregroundStyle(piel.tintaSuave)
                        .fixedSize(horizontal: false, vertical: true)
                }
                if let nota = opcion.tipo.doorNote, !nota.isEmpty {
                    Text("En la puerta: " + nota)
                        .font(Tipografia.cifra(12, .regular))
                        .foregroundStyle(piel.tintaSuave)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            HStack(spacing: Esp.s) {
                Button {
                    modelo.cambiarTipo(opcion.tipo, delta: -1)
                } label: {
                    IconoBT("minus.circle.fill", tam: 31)
                        .font(.system(size: 28))
                        .foregroundStyle(piel.acento)
                        .frame(width: 44, height: 44)
                }
                .disabled(cantidad <= 0)
                .accessibilityLabel("Quitar un boleto \(opcion.tipo.name)")
                Text("\(cantidad)")
                    .font(Tipografia.cifra(20))
                    .foregroundStyle(piel.tinta)
                    .frame(minWidth: 24)
                Button {
                    modelo.cambiarTipo(opcion.tipo, delta: 1)
                } label: {
                    IconoBT("plus.circle.fill", tam: 31)
                        .font(.system(size: 28))
                        .foregroundStyle(piel.acento)
                        .frame(width: 44, height: 44)
                }
                .disabled(cantidad >= tope)
                .accessibilityLabel("Agregar un boleto \(opcion.tipo.name)")
            }
        }
    }
}

// MARK: Datos de quien compra

@MainActor
struct CheckoutDatos: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamano
    @Bindable var modelo: CheckoutModelo
    /// «Cambiar» abre los tres campos aunque los datos de la cuenta estén completos.
    @State private var editando = false

    /// Con los datos de la cuenta completos, tres campos llenos ocupaban la mitad de la pantalla y empujaban el método de pago fuera de
    /// vista: se enseña una línea con «Cambiar». Si la persona escribe los suyos (sin cuenta) siguen los campos de siempre.
    private var enUnaLinea: Bool { modelo.datosDeCuenta && !editando && modelo.erroresFormulario.esValido }

    var body: some View {
        if enUnaLinea {
            resumen
        } else {
            campos
        }
    }

    private var resumen: some View {
        VStack(alignment: .leading, spacing: Esp.mini) {
            // «Cambiar» en la línea del título: ya no gasta una fila entera de 44 pt y la pantalla deja ver más métodos de pago sin desplazar.
            HStack(alignment: .center, spacing: Esp.s) {
                Text("Tus datos")
                    .font(Tipografia.texto(17, .bold))
                    .foregroundStyle(piel.tinta)
                Spacer(minLength: Esp.s)
                Button {
                    editando = true
                } label: {
                    Text("Cambiar")
                        .font(Tipografia.texto(15, .semibold))
                        .foregroundStyle(piel.acento)
                        .frame(minWidth: 44, minHeight: 44, alignment: .trailing)
                        .contentShape(Rectangle())
                }
                .accessibilityLabel("Cambiar mis datos")
                .accessibilityIdentifier("checkout.cambiar-datos")
            }
            Text(CheckoutLogica.resumenDeDatos(nombre: modelo.nombre, correo: modelo.correo))
                .font(Tipografia.texto(15))
                .foregroundStyle(piel.tinta)
                .fixedSize(horizontal: false, vertical: true)
            Text("Aquí te mandamos tus boletos y el comprobante.")
                .font(Tipografia.texto(12))
                .foregroundStyle(piel.tintaSuave)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .tarjeta(piel)
        .disabled(modelo.vencido)
    }

    private var campos: some View {
        let errores: CompraFormulario.Errores = modelo.erroresFormulario
        return VStack(alignment: .leading, spacing: 12) {
            Text("Tus datos")
                .font(Tipografia.texto(17, .bold))
                .foregroundStyle(piel.tinta)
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
                .font(Tipografia.texto(12))
                .foregroundStyle(piel.tintaSuave)
        }
        .tarjeta(piel)
        .disabled(modelo.vencido)
    }
}

// MARK: Método de pago

@MainActor
struct CheckoutMetodos: View {
    @Environment(\.piel) private var piel
    @Bindable var modelo: CheckoutModelo

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Método")
                .font(Tipografia.texto(17, .bold))
                .foregroundStyle(piel.tinta)
            ForEach(modelo.metodos, id: \.self) { (clave: String) in
                CheckoutMetodoFila(
                    clave: clave,
                    activo: modelo.metodo == clave,
                    total: modelo.cotizacionVigente?.methodTotals[clave.uppercased()],
                    ahorro: modelo.cotizacionVigente?.ahorro(con: clave)
                ) {
                    modelo.metodo = clave
                    if clave != "CARD" { modelo.mensualidades = 1 }
                }
            }
            if modelo.muestraMsi {
                meses
            }
            if modelo.metodo == "CARD" {
                Text("Te abrimos el banco. Cuando termines, tus boletos aparecen en Mis boletos.")
                    .font(Tipografia.texto(13))
                    .foregroundStyle(piel.tintaSuave)
            }
        }
        .tarjeta(piel)
        .disabled(modelo.vencido)
    }

    private var meses: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Meses sin intereses")
                .font(Tipografia.texto(15, .semibold))
                .foregroundStyle(piel.tinta)
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 8) {
                    ForEach(modelo.apartado.config.plans, id: \.self) { (plan: Int) in
                        CarteleraChip(
                            titulo: CheckoutLogica.textoPlan(plan),
                            icono: "calendar",
                            color: BtAccion.marca,
                            activo: modelo.mensualidades == plan
                        ) {
                            modelo.mensualidades = plan
                        }
                    }
                }
            }
            Text("Si el banco no los ofrece en este comercio, se cobra de contado.")
                .font(Tipografia.texto(12))
                .foregroundStyle(piel.tintaSuave)
        }
    }
}

struct CheckoutMetodoFila: View {
    @Environment(\.piel) private var piel
    let clave: String
    let activo: Bool
    /// Total de la compra con esta forma, cuando no todas cuestan igual.
    var total: Double?
    var ahorro: Double?
    let accion: () -> Void

    private var color: Color {
        switch clave.uppercased() {
        case "CARD": return BtAccion.marca
        case "SPEI": return BtAccion.marca
        default: return BtAccion.marca
        }
    }

    var body: some View {
        Button(action: accion) {
            HStack(spacing: 12) {
                IconoCuadro(sistema: CompraTextos.iconoMetodo(clave), color: color, lado: 38)
                VStack(alignment: .leading, spacing: 2) {
                    Text(CompraTextos.etiquetaMetodo(clave))
                        .font(Tipografia.texto(16, .semibold))
                        .foregroundStyle(piel.tinta)
                    if let ahorro {
                        Text("Ahorras \(Formato.precio(ahorro))")
                            .font(Tipografia.texto(14))
                            .foregroundStyle(piel.exito)
                    }
                }
                .multilineTextAlignment(.leading)
                .frame(maxWidth: .infinity, alignment: .leading)
                if let total {
                    Text(Formato.precio(total))
                        .font(Tipografia.texto(16, .semibold))
                        .monospacedDigit()
                        .foregroundStyle(piel.tinta)
                        .lineLimit(1)
                        .fixedSize()
                }
                IconoBT(activo ? "largecircle.fill.circle" : "circle", tam: 24)
                    .font(.system(size: 22))
                    .foregroundStyle(piel.acento)
                    .accessibilityHidden(true)
            }
            .frame(minHeight: 48)
            .padding(.horizontal, 10)
            .background(
                RoundedRectangle(cornerRadius: 12, style: .continuous)
                    .stroke(activo ? piel.acento : piel.borde, lineWidth: activo ? 2 : 1)
            )
            .contentShape(Rectangle())
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityAddTraits(activo ? AccessibilityTraits.isSelected : AccessibilityTraits())
    }
}

// MARK: Total

/// El total sale del servidor. Mientras llega, o si falló, no se inventa ninguno.
@MainActor
struct CheckoutTotal: View {
    @Environment(\.piel) private var piel
    @Environment(SessionStore.self) private var sesion
    let modelo: CheckoutModelo

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            // «Total» y el monto en una fila; con letra grande, uno debajo del otro: el monto nunca se corta.
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .firstTextBaseline) {
                    Text("Total")
                        .font(Tipografia.texto(17, .bold))
                        .foregroundStyle(piel.tinta)
                    Spacer()
                    cifra
                }
                VStack(alignment: .leading, spacing: Esp.mini) {
                    Text("Total")
                        .font(Tipografia.texto(17, .bold))
                        .foregroundStyle(piel.tinta)
                    cifra
                }
            }
            Text("Incluye cargos e IVA")
                .font(Tipografia.texto(13))
                .foregroundStyle(piel.tintaSuave)
            descuento
            if let error = modelo.errorCotizacion {
                BannerAviso(texto: error, tipo: .error)
                BotonSecundario(titulo: "Volver a calcular", icono: "arrow.clockwise", color: BtAccion.marca) {
                    Task { await modelo.cotizar(api: sesion.comprador) }
                }
            }
        }
        .tarjeta(piel)
    }

    @ViewBuilder
    private var cifra: some View {
        if let total = modelo.total {
            Text(Formato.precio(total))
                .font(Tipografia.cifra(28))
                .foregroundStyle(piel.acento)
                .fixedSize(horizontal: false, vertical: true)
        } else if modelo.errorCotizacion == nil && modelo.avisoTipos == nil {
            HStack(spacing: 8) {
                ProgressView().tint(piel.acento)
                Text("Calculando el total…")
                    .font(Tipografia.texto(14))
                    .foregroundStyle(piel.tintaSuave)
            }
        } else {
            Text("—")
                .font(Tipografia.cifra(28))
                .foregroundStyle(piel.tintaSuave)
        }
    }

    @ViewBuilder
    private var descuento: some View {
        if modelo.hayTotal, let cotizacion = modelo.cotizacion, cotizacion.discount > 0 {
            Text("Descuento aplicado: " + Formato.precio(cotizacion.discount))
                .font(Tipografia.cifra(13, .semibold))
                .foregroundStyle(piel.exito)
        }
    }
}

// MARK: ¿Ya pagaste?

@MainActor
struct CheckoutPendiente: View {
    @Environment(SessionStore.self) private var sesion
    @Environment(\.piel) private var piel
    let modelo: CheckoutModelo

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 12) {
                IconoCuadro(sistema: "hourglass", color: BtAccion.marca, lado: 42)
                Text("¿Ya pagaste?")
                    .font(Tipografia.texto(20, .bold))
                    .foregroundStyle(piel.tinta)
            }
            Text("Si ya terminaste en el banco, revisa tu pago. Si cerraste sin pagar, puedes volver al banco.")
                .font(Tipografia.texto(14))
                .foregroundStyle(piel.tintaSuave)
            if let aviso = modelo.avisoPago {
                BannerAviso(texto: aviso, tipo: .aviso)
            }
            BotonPrincipal(titulo: "Sí, ya pagué", icono: "checkmark.circle.fill") {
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
                    BannerAviso(texto: error, tipo: .error)
                }
                BotonSimularPago(identificador: "checkout.simular-pago") {
                    Task { await modelo.simularPagoDemo(api: sesion.comprador) }
                }
            }
            #endif
            if modelo.urlBanco != nil {
                BotonSecundario(titulo: "Volver al banco", icono: "building.columns.fill", color: BtAccion.marca) {
                    modelo.reabrirBanco()
                }
            }
            if let folio = modelo.orden?.publicId {
                Text("Folio: " + folio)
                    .font(Tipografia.codigo(12))
                    .foregroundStyle(piel.tintaSuave)
            }
        }
        .tarjeta(piel)
    }
}

// MARK: Referencia SPEI / OXXO

@MainActor
struct CheckoutReferencia: View {
    @Environment(SessionStore.self) private var sesion
    @Environment(\.piel) private var piel
    let modelo: CheckoutModelo
    let alTerminar: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack(spacing: 12) {
                IconoCuadro(sistema: CompraTextos.iconoMetodo(modelo.metodo), color: BtAccion.marca, lado: 42)
                VStack(alignment: .leading, spacing: 2) {
                    Text("Referencia de pago")
                        .font(Tipografia.texto(20, .bold))
                        .foregroundStyle(piel.tinta)
                    Text(CompraTextos.etiquetaMetodo(modelo.metodo))
                        .font(Tipografia.texto(13))
                        .foregroundStyle(piel.tintaSuave)
                }
            }
            ForEach(CheckoutLogica.camposReferencia(modelo.orden?.paymentAction), id: \.id) { (campo: CampoReferencia) in
                CheckoutCampoCopiable(titulo: campo.titulo, valor: campo.valor)
            }
            if let total = modelo.orden?.totalAmount, !total.isEmpty {
                Text("Monto a pagar: " + total)
                    .font(Tipografia.cifra(14, .semibold))
                    .foregroundStyle(piel.acento)
                    .fixedSize(horizontal: false, vertical: true)
            }
            Text("Paga con esta referencia. Cuando se confirme el pago, tus boletos aparecen en Mis boletos.")
                .font(Tipografia.texto(13))
                .foregroundStyle(piel.tintaSuave)
            if let aviso = modelo.avisoPago {
                BannerAviso(texto: aviso, tipo: .aviso)
            }
            BotonPrincipal(titulo: "Revisar si ya se pagó", icono: "arrow.clockwise") {
                Task { await modelo.verificar(api: sesion.comprador, intentos: 1, silencioso: false) }
            }
            .accessibilityIdentifier("checkout.revisar-pago")
            #if DEBUG
            if modelo.puedeSimularPago {
                // Solo pruebas: SPEI y OXXO no tienen cómo pagarse en una API demo; esto confirma la orden.
                if let error = modelo.errorPago {
                    BannerAviso(texto: error, tipo: .error)
                }
                BotonSimularPago(identificador: "checkout.simular-pago") {
                    Task { await modelo.simularPagoDemo(api: sesion.comprador) }
                }
            }
            #endif
            BotonSecundario(titulo: "Cerrar y pagar después", icono: "xmark") {
                alTerminar()
            }
            .accessibilityIdentifier("checkout.cerrar-pagar-despues")
        }
        .tarjeta(piel)
    }
}

/// Un dato que se copia con un toque (referencia, CLABE o concepto).
struct CheckoutCampoCopiable: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamano
    let titulo: String
    let valor: String
    @State private var copiado = false

    /// El dato y «Copiar» en una fila; con letra grande, «Copiar» pasa debajo y la referencia no se corta.
    private var disposicion: AnyLayout {
        CompradorMedidas.filaOColumna(
            apilar: Adaptable.esLetraGrande(tamano), horizontal: .leading, vertical: .center, espacio: 10
        )
    }

    var body: some View {
        disposicion {
            VStack(alignment: .leading, spacing: 2) {
                Text(titulo)
                    .font(Tipografia.texto(12, .semibold))
                    .foregroundStyle(piel.tintaSuave)
                Text(valor)
                    .font(Tipografia.codigo(17))
                    .foregroundStyle(piel.tinta)
                    .textSelection(.enabled)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            Button {
                UIPasteboard.general.string = valor
                copiado = true
                Haptica.toque(.light)
            } label: {
                HStack(spacing: 6) {
                    IconoBT(copiado ? "checkmark" : "doc.on.doc.fill", tam: 15)
                        .font(.system(size: 14, weight: .semibold))
                    Text(copiado ? "Copiado" : "Copiar")
                        .font(Tipografia.texto(14, .semibold))
                }
                .foregroundStyle(copiado ? piel.exito : piel.acento)
                .padding(.horizontal, 12)
                .frame(minHeight: 44)
            }
            .accessibilityLabel("Copiar " + titulo)
        }
        .padding(12)
        .background(piel.fondo, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
        .task(id: copiado) {
            guard copiado else { return }
            try? await Task.sleep(nanoseconds: 2_000_000_000)
            copiado = false
        }
    }
}

// MARK: Pagado

@MainActor
struct CheckoutPagado: View {
    @Environment(SessionStore.self) private var sesion
    // Opcional: la hoja de la lista de espera (RootView) no lleva `CompradorNavegacion`, y con la versión
    // no opcional la app se cae al tocar «Ver mis boletos» desde ahí.
    @Environment(CompradorNavegacion.self) private var nav: CompradorNavegacion?
    @Environment(\.cerrarHojaCompra) private var cerrarHoja
    @Environment(\.piel) private var piel
    // En una hoja (lista de espera) no llega `medidasComprador` y vale un iPhone vertical: el margen sale en 0.
    @Environment(\.medidasComprador) private var medidas
    @Environment(\.verticalSizeClass) private var claseVertical
    @Environment(\.dynamicTypeSize) private var tamano
    let modelo: CheckoutModelo
    let alTerminar: () -> Void

    /// La compra terminada v4 (teléfono vertical): el boleto como protagonista; con letra grande la tarjeta pasa a una columna.
    private var usaV4: Bool {
        piel.v2 && V4InicioContenido.aplica(ancho: medidas.ancho) && claseVertical != .compact
    }

    var body: some View {
        if usaV4 { v4 } else if piel.v2 { v2 } else { clasica }
    }

    private var v4: some View {
        V4CompraContenido(
            modelo: modelo,
            resumen: resumen,
            hayCuenta: sesion.usuario != nil,
            alVerBoletos: {
                let folio: String? = modelo.orden?.publicId
                alTerminar()
                nav?.irABoletos(abrirOrden: folio)
                cerrarHoja?()
            },
            alSeguir: {
                alTerminar()
                cerrarHoja?()
            }
        )
        .padding(.top, V4Espacio.s2)
    }

    /// Lo comprado: evento, cuándo y dónde, boletos y lugares, total (el del servidor) y folio.
    private var resumen: ResumenDeConfirmacion {
        ResumenDeConfirmacion.armar(
            apartado: modelo.apartado, total: modelo.total,
            totalDeLaOrden: modelo.orden?.totalAmount, folio: modelo.orden?.publicId
        )
    }

    private var v2: some View {
        let datos: ResumenDeConfirmacion = resumen
        return VStack(spacing: Esp.m) {
            CheckoutPagadoV2(titulo: modelo.apartado.evento.title, resumen: datos)
            if sesion.usuario == nil {
                BannerAviso(
                    texto: "Te enviamos los boletos a \(modelo.correo). Entra con ese correo para verlos aquí.",
                    tipo: .info
                )
            } else {
                BotonPrincipal(titulo: "Ver mis boletos", icono: "ticket.fill") {
                    let folio: String? = modelo.orden?.publicId
                    alTerminar()
                    nav?.irABoletos(abrirOrden: folio)
                    cerrarHoja?()
                }
                .accessibilityIdentifier("checkout.ver-mis-boletos")
            }
            BotonAgregarAlCalendario(apartado: modelo.apartado, resumen: datos, folio: datos.folio)
            BotonTexto(titulo: "Seguir explorando") {
                alTerminar()
                cerrarHoja?()
            }
            .accessibilityIdentifier("checkout.seguir-explorando")
        }
        .padding(.vertical, 8)
        .padding(.top, PagoRonda8.margenSuperiorConfirmacion(ancho: medidas.ancho, alto: medidas.alto))
        .frame(maxWidth: .infinity)
    }

    private var clasica: some View {
        VStack(spacing: 14) {
            IconoBT("checkmark.seal.fill", tam: 66)
                .font(.system(size: 60))
                .foregroundStyle(piel.exito)
                .padding(.top, 12)
                .accessibilityHidden(true)
            Text("¡Pago confirmado!".uppercased())
                .font(Tipografia.titulo(30))
                .foregroundStyle(piel.tinta)
                .multilineTextAlignment(.center)
                .accessibilityIdentifier("checkout.pagado")
            Text("Tus boletos de «\(modelo.apartado.evento.title)» ya están listos.")
                .font(Tipografia.texto(16))
                .foregroundStyle(piel.tintaSuave)
                .multilineTextAlignment(.center)
            if sesion.usuario == nil {
                BannerAviso(
                    texto: "Te enviamos los boletos a \(modelo.correo). Entra con ese correo para verlos aquí.",
                    tipo: .info
                )
            } else {
                BotonPrincipal(titulo: "Ver mis boletos", icono: "ticket.fill") {
                    let folio: String? = modelo.orden?.publicId
                    alTerminar()
                    nav?.irABoletos(abrirOrden: folio)
                    cerrarHoja?()
                }
                .accessibilityIdentifier("checkout.ver-mis-boletos")
            }
            BotonSecundario(titulo: "Seguir explorando") {
                alTerminar()
                cerrarHoja?()
            }
            .accessibilityIdentifier("checkout.seguir-explorando")
        }
        .padding(.vertical, 8)
        // iPad: la confirmación baja hacia el centro óptico en vez de quedar pegada arriba con el resto en negro (COMP-R7-06).
        .padding(.top, PagoRonda8.margenSuperiorConfirmacion(ancho: medidas.ancho, alto: medidas.alto))
        .frame(maxWidth: .infinity)
    }
}

#if DEBUG
/// El atajo de las compilaciones de prueba: confirma la orden sin pasar por el banco. Se ve como lo que es, una herramienta (borde
/// punteado, letra chica, sin color de marca), para que nadie lo confunda con «Sí, ya pagué»; en lo que se publica no existe.
struct BotonSimularPago: View {
    @Environment(\.piel) private var piel
    let identificador: String
    let accion: () -> Void

    var body: some View {
        Button(action: accion) {
            HStack(spacing: Esp.s) {
                Image(systemName: "testtube.2")
                Text("Solo pruebas · simular el pago")
            }
            .font(Tipo.secundario)
            .foregroundStyle(piel.tintaSuave)
            .frame(maxWidth: .infinity, minHeight: Alto.toque)
            .overlay(
                RoundedRectangle(cornerRadius: Radio.campo, style: .continuous)
                    .strokeBorder(piel.borde, style: StrokeStyle(lineWidth: 1, dash: [5, 4]))
            )
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Simular pago (solo pruebas)")
        .accessibilityIdentifier(identificador)
    }
}
#endif
