import SwiftUI

/// Vender: elegir función y zona, cuántos boletos y cobrar. Pensada para una mano y de pie.
///
/// - Teléfono vertical: una columna y la barra de cobro anclada abajo.
/// - iPad y teléfono horizontal: dos paneles. A la izquierda la función, las zonas y el comprador; a la derecha
///   la venta con su barra de cobro, siempre a la vista.
///
/// La barra de cobro lleva `[− N +]`, la forma de pago `[Efectivo | Tarjeta | Mixto]` y `[Cobrar $X]`.
/// Una zona sola se elige sola y el total del servidor va siempre a la vista.
@MainActor
struct TaquillaVenderView: View {
    @Environment(\.piel) private var piel
    let caja: TaquillaCaja
    let modelo: TaquillaVenderModelo

    @State private var mostrarFunciones = false
    @State private var mostrarComprador = false
    @State private var mostrarCobro = false
    @State private var autorizar: TaquillaAutorizacion?

    var body: some View {
        NavigationStack {
            GeometryReader { geo in
                disposicion(ancho: Double(geo.size.width), alto: Double(geo.size.height))
            }
            .background(piel.fondo.ignoresSafeArea())
            .toolbar(.hidden, for: .navigationBar)
        }
        .task(id: caja.generacion) { await modelo.cargar() }
        .sheet(isPresented: $mostrarFunciones) { hojaFunciones }
        .sheet(isPresented: $mostrarComprador) { hojaComprador }
        .sheet(isPresented: $mostrarCobro, onDismiss: { modelo.alCerrarCobro() }) { hojaCobro }
        .sheet(item: $autorizar) { tipo in hojaAutorizar(tipo) }
    }

    /// Las funciones a la venta, solo si la caja está abierta y ya cargaron; si no, la pantalla muestra su estado.
    private var funcionesListas: [TaquillaFuncion]? {
        guard caja.abierta, let lista = modelo.funciones.valor, !lista.isEmpty else { return nil }
        return lista
    }

    // MARK: Disposición

    @ViewBuilder
    private func disposicion(ancho: Double, alto: Double) -> some View {
        if let lista = funcionesListas, TaquillaDisposicion.dosPaneles(ancho: ancho, alto: alto) {
            dosPaneles(lista, ancho: ancho)
        } else {
            unaColumna
        }
    }

    private var unaColumna: some View {
        ScrollView {
            VStack(spacing: 14) {
                TaquillaCabecera(titulo: "Vender", subtitulo: caja.subtitulo, sinSenal: caja.sinSenal)
                avisos
                contenidoPrincipal
                if funcionesListas != nil, modelo.oferta != nil {
                    resumenDeVenta
                }
            }
            .padding(16)
            // En iPad de pie no se estira de lado a lado: una columna centrada de 600 pt.
            .columnaCentrada()
        }
        .scrollDismissesKeyboard(.interactively)
        .refreshable { await modelo.cargar() }
        .safeAreaInset(edge: .bottom, spacing: 0) { barraCobro }
    }

    private func dosPaneles(_ lista: [TaquillaFuncion], ancho: Double) -> some View {
        HStack(spacing: 0) {
            ScrollView {
                VStack(spacing: 14) {
                    TaquillaCabecera(titulo: "Vender", subtitulo: caja.subtitulo, sinSenal: caja.sinSenal)
                    avisos
                    contenidoVenta(lista)
                }
                .padding(16)
            }
            .scrollDismissesKeyboard(.interactively)
            .refreshable { await modelo.cargar() }
            .frame(maxWidth: .infinity)

            Rectangle().fill(piel.borde).frame(width: 1)

            panelDeVenta
                .frame(width: CGFloat(TaquillaDisposicion.anchoDelPanelDeVenta(ancho: ancho)))
                .background(piel.fondo)
        }
    }

    /// Panel derecho: lo que se está vendiendo y, abajo, la barra de cobro.
    private var panelDeVenta: some View {
        VStack(spacing: 0) {
            ScrollView {
                VStack(spacing: 14) {
                    if modelo.oferta != nil {
                        resumenDeVenta
                    } else {
                        TaquillaMensaje(
                            icono: "hand.tap.fill",
                            titulo: "Elige una zona",
                            detalle: "Toca una zona para armar la venta."
                        )
                    }
                }
                .padding(16)
            }
            barraCobro
        }
    }

    // MARK: Avisos

    @ViewBuilder
    private var avisos: some View {
        if let aviso = TaquillaTurno.avisoDeTurnoLargo(caja.inicioDelTurno), caja.abierta {
            BannerAviso(texto: aviso, tipo: .aviso, tamano: 17)
        }
        if modelo.hayCobroSinConfirmar {
            BannerAviso(
                texto: "Quedó un cobro sin confirmar. Si repites la misma venta y tocas «Cobrar», no se cobra doble.",
                tipo: .aviso, tamano: 17
            )
        }
        if let aviso = modelo.avisoRefresco {
            BannerAviso(texto: aviso + " Se muestran las funciones de la última vez.", tipo: .aviso, tamano: 17)
        }
    }

    // MARK: Contenido

    @ViewBuilder
    private var contenidoPrincipal: some View {
        if !caja.abierta {
            TaquillaMensaje(
                icono: "lock.fill",
                titulo: "Caja cerrada",
                detalle: "Abre la caja para empezar a vender. Entregar boletos no necesita turno.",
                accionTitulo: "Abrir caja",
                accion: { caja.pedirApertura = true }
            )
        } else {
            switch modelo.funciones {
            case .inicial, .cargando:
                TaquillaCargando(texto: "Buscando funciones…")
            case .fallo(let mensaje, let sinSenal):
                TaquillaMensaje(
                    icono: sinSenal ? "wifi.slash" : "exclamationmark.triangle.fill",
                    titulo: sinSenal ? "Sin señal" : "No se pudo cargar",
                    detalle: mensaje,
                    tono: .aviso,
                    accionTitulo: "Reintentar",
                    accion: { Task { await modelo.cargar() } }
                )
            case .listo(let lista):
                if lista.isEmpty {
                    TaquillaMensaje(
                        icono: "ticket",
                        titulo: "No hay funciones a la venta",
                        detalle: "Cuando haya una función disponible para tu taquilla aparece aquí. Desliza hacia abajo para actualizar.",
                        accionTitulo: "Actualizar",
                        accion: { Task { await modelo.cargar() } }
                    )
                } else {
                    contenidoVenta(lista)
                }
            }
        }
    }

    @ViewBuilder
    private func contenidoVenta(_ lista: [TaquillaFuncion]) -> some View {
        selectorFuncion(cantidadDeFunciones: lista.count)
        if let f = modelo.funcion {
            seccionZonas(f)
            if modelo.oferta != nil {
                seccionTipos
                filaComprador
            }
        }
    }

    // MARK: Función

    private func selectorFuncion(cantidadDeFunciones: Int) -> some View {
        let momento: TaquillaMomento = TaquillaFunciones.momento(modelo.funcion?.inicio)
        return Button {
            if cantidadDeFunciones > 1 { mostrarFunciones = true }
        } label: {
            HStack(spacing: 12) {
                VStack(alignment: .leading, spacing: 4) {
                    HStack(spacing: 8) {
                        Text("Función")
                            .font(Tipografia.texto(17, .semibold))
                            .foregroundStyle(piel.tintaSuave)
                        if let etiqueta = momento.etiqueta, modelo.funcion != nil {
                            Insignia(texto: etiqueta, color: momento == .enCurso ? piel.exito : piel.acento, tamano: 14)
                        }
                    }
                    Text(modelo.funcion?.titulo ?? "Elige una función")
                        .font(Tipografia.texto(22, .bold))
                        .foregroundStyle(piel.tinta)
                        .multilineTextAlignment(.leading)
                    if let detalle = modelo.funcion?.detalle, !detalle.isEmpty {
                        Text(detalle)
                            .font(Tipografia.texto(17))
                            .foregroundStyle(piel.tintaSuave)
                            .multilineTextAlignment(.leading)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                if cantidadDeFunciones > 1 {
                    Image(systemName: "chevron.up.chevron.down")
                        .font(.system(size: 20, weight: .semibold))
                        .foregroundStyle(ColorModulo.ambar)
                }
            }
            .tarjeta(piel)
            .frame(minHeight: 64)
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityLabel("Función: " + (modelo.funcion?.titulo ?? "sin elegir"))
        .accessibilityHint(cantidadDeFunciones > 1 ? "Toca para cambiar de función" : "")
    }

    // MARK: Zonas

    @ViewBuilder
    private func seccionZonas(_ f: TaquillaFuncion) -> some View {
        if f.ofertas.isEmpty {
            TaquillaMensaje(
                icono: "ticket",
                titulo: "Sin boletos a la venta",
                detalle: "Esta función no tiene zonas disponibles ahora."
            )
        } else {
            TaquillaZonasView(ofertas: f.ofertas, elegida: modelo.ofertaId) { id in
                modelo.elegirOferta(id)
            }
            .id(f.id)
        }
    }

    // MARK: Tipos de comprador

    @ViewBuilder
    private var seccionTipos: some View {
        let disponibles = modelo.tiposDisponibles
        if !disponibles.isEmpty {
            VStack(alignment: .leading, spacing: 12) {
                Text("Descuentos")
                    .font(Tipografia.texto(17, .semibold))
                    .foregroundStyle(piel.tintaSuave)
                ForEach(disponibles) { tipo in
                    filaTipo(tipo)
                }
                if let aviso = modelo.avisoTipos {
                    BannerAviso(texto: aviso, tipo: .error, tamano: 17)
                }
            }
            .tarjeta(piel)
        }
    }

    private func filaTipo(_ tipo: TaquillaTipoComprador) -> some View {
        let valor = modelo.tipos[tipo.id] ?? 0
        let tope = TaquillaTipos.maximoParaTipo(cantidad: modelo.cantidad, tipo: tipo, seleccion: modelo.tipos)
        return VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 8) {
                Text(tipo.nombre)
                    .font(Tipografia.texto(19, .bold))
                    .foregroundStyle(piel.tinta)
                if tipo.descuento > 0 {
                    Text("-\(tipo.descuento)%")
                        .font(Tipografia.texto(17, .bold))
                        .foregroundStyle(piel.exito)
                }
            }
            if let nota = tipo.notaPuerta {
                Text(nota)
                    .font(Tipografia.texto(17))
                    .foregroundStyle(piel.tintaSuave)
                    .fixedSize(horizontal: false, vertical: true)
            }
            TaquillaContador(
                valor: valor,
                minimo: 0,
                maximo: max(valor, tope),
                tamanoCifra: 32,
                nombre: tipo.nombre
            ) { nueva in
                modelo.cambiarTipo(tipo.id, a: nueva)
            }
            .frame(maxWidth: .infinity, alignment: .trailing)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    // MARK: Comprador

    private var filaComprador: some View {
        Button {
            mostrarComprador = true
        } label: {
            HStack(spacing: 12) {
                Image(systemName: "person.crop.circle.fill")
                    .font(.system(size: 26))
                    .foregroundStyle(ColorModulo.azul)
                VStack(alignment: .leading, spacing: 2) {
                    Text("Datos del comprador")
                        .font(Tipografia.texto(19, .semibold))
                        .foregroundStyle(piel.tinta)
                    Text(modelo.comprador.estaVacio ? "Opcional: nombre, correo o celular" : modelo.comprador.resumen)
                        .font(Tipografia.texto(17))
                        .foregroundStyle(piel.tintaSuave)
                        .lineLimit(1)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                Image(systemName: "chevron.right")
                    .font(.system(size: 17, weight: .semibold))
                    .foregroundStyle(piel.tintaSuave)
            }
            .tarjeta(piel)
            .frame(minHeight: 64)
        }
        .buttonStyle(EstiloPresionado())
    }

    // MARK: Resumen de la venta

    /// La zona elegida, de dónde sale el total (+ cargo + IVA), el descuento y las dos autorizaciones del gerente.
    private var resumenDeVenta: some View {
        VStack(alignment: .leading, spacing: 12) {
            if let o = modelo.oferta {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Venta")
                        .font(Tipografia.texto(17, .semibold))
                        .foregroundStyle(piel.tintaSuave)
                    Text(o.nombre)
                        .font(Tipografia.texto(21, .bold))
                        .foregroundStyle(piel.tinta)
                        .multilineTextAlignment(.leading)
                    Text(modelo.resumenVenta)
                        .font(Tipografia.texto(17))
                        .foregroundStyle(piel.tintaSuave)
                        .multilineTextAlignment(.leading)
                }
            }
            if let c = modelo.cotizacion {
                VStack(alignment: .leading, spacing: 6) {
                    TaquillaFilaDato(titulo: "Total", valor: Formato.moneda(c.total), resaltar: true)
                    Text(c.desglose)
                        .font(Tipografia.texto(17))
                        .foregroundStyle(piel.tintaSuave)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            if !modelo.codigoPromo.isEmpty {
                filaCodigoAplicado
            }
            if modelo.esCortesia {
                filaCortesiaAutorizada
            }
            Divider().overlay(piel.borde)
            opcionesDelGerente
        }
        .tarjeta(piel)
    }

    private var filaCodigoAplicado: some View {
        HStack(spacing: 10) {
            Image(systemName: "tag.fill")
                .foregroundStyle(piel.exito)
                .accessibilityHidden(true)
            Text("Código \(modelo.codigoPromo)")
                .font(Tipografia.texto(17, .semibold))
                .foregroundStyle(piel.tinta)
                .lineLimit(1)
            Spacer(minLength: 8)
            Button("Quitar") { modelo.quitarCodigo() }
                .font(Tipografia.texto(17, .semibold))
                .foregroundStyle(piel.peligro)
                .frame(minHeight: 44)
        }
    }

    private var filaCortesiaAutorizada: some View {
        HStack(spacing: 10) {
            Image(systemName: "gift.fill")
                .foregroundStyle(piel.acento)
                .accessibilityHidden(true)
            Text("Cortesía autorizada")
                .font(Tipografia.texto(17, .semibold))
                .foregroundStyle(piel.tinta)
            Spacer(minLength: 8)
            Button("Quitar") { modelo.quitarCortesia() }
                .font(Tipografia.texto(17, .semibold))
                .foregroundStyle(piel.peligro)
                .frame(minHeight: 44)
        }
    }

    /// «Cortesía» y «Código» piden el PIN del gerente antes de aplicarse.
    private var opcionesDelGerente: some View {
        HStack(spacing: 8) {
            fichaDelGerente(
                titulo: "Cortesía",
                icono: "gift.fill",
                activa: modelo.esCortesia,
                habilitada: modelo.cotizacion != nil
            ) {
                if modelo.esCortesia { modelo.quitarCortesia() } else { autorizar = .cortesia }
            }
            fichaDelGerente(
                titulo: "Código",
                icono: "tag.fill",
                activa: !modelo.codigoPromo.isEmpty,
                habilitada: modelo.cotizacion != nil && !modelo.esCortesia
            ) {
                if modelo.codigoPromo.isEmpty { autorizar = .codigo } else { modelo.quitarCodigo() }
            }
        }
    }

    private func fichaDelGerente(
        titulo: String,
        icono: String,
        activa: Bool,
        habilitada: Bool,
        accion: @escaping () -> Void
    ) -> some View {
        Button(action: accion) {
            HStack(spacing: 8) {
                Image(systemName: activa ? "checkmark.circle.fill" : icono)
                    .font(.system(size: 18, weight: .semibold))
                Text(titulo)
                    .font(Tipografia.texto(17, .bold))
            }
            .foregroundStyle(activa ? piel.sobreAcento : piel.tinta)
            .frame(maxWidth: .infinity, minHeight: 52)
            .background(
                activa ? piel.acento : piel.superficie,
                in: RoundedRectangle(cornerRadius: 14, style: .continuous)
            )
            .overlay(
                RoundedRectangle(cornerRadius: 14, style: .continuous)
                    .stroke(activa ? piel.acento : piel.borde, lineWidth: 1)
            )
            .opacity(habilitada || activa ? 1 : 0.45)
        }
        .buttonStyle(EstiloPresionado())
        .disabled(!habilitada && !activa)
        .accessibilityLabel(activa ? "\(titulo) aplicada. Toca para quitarla" : "\(titulo), con el PIN del gerente")
    }

    // MARK: Barra de cobro

    @ViewBuilder
    private var barraCobro: some View {
        if caja.abierta, modelo.venta != nil, modelo.cobrado == nil {
            TaquillaBarraInferior {
                if let error = modelo.errorCotizacion {
                    BannerAviso(texto: error, tipo: .error, tamano: 17)
                    BotonPrincipal(titulo: "Calcular el total otra vez", icono: "arrow.clockwise", alto: 64, tamano: 19) {
                        modelo.reintentarCotizacion()
                    }
                } else {
                    filaCantidadYPago
                    if let c = modelo.cotizacion {
                        Text(c.desglose)
                            .font(Tipografia.texto(14))
                            .foregroundStyle(piel.tintaSuave)
                            .lineLimit(2)
                            .minimumScaleFactor(0.8)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .accessibilityLabel("Total \(Formato.moneda(c.total)): " + c.desglose)
                    }
                    BotonPrincipal(
                        titulo: tituloDeCobrar,
                        icono: modelo.esCortesia ? "gift.fill" : "creditcard.fill",
                        cargando: modelo.cotizando,
                        alto: 64,
                        tamano: 20
                    ) {
                        mostrarCobro = true
                    }
                    .disabled(!modelo.puedeCobrar)
                }
            }
        }
    }

    private var tituloDeCobrar: String {
        if modelo.cotizando { return "Calculando…" }
        if modelo.esCortesia { return "Cortesía" }
        guard let c = modelo.cotizacion else { return "Cobrar" }
        return "Cobrar " + Formato.moneda(c.total)
    }

    /// `[− N +]` y `[Efectivo | Tarjeta | Mixto]` en una sola fila.
    private var filaCantidadYPago: some View {
        HStack(spacing: 12) {
            TaquillaContador(
                valor: modelo.cantidad,
                minimo: 1,
                maximo: max(1, modelo.maxCantidad),
                lado: 48,
                tamanoCifra: 28,
                nombre: "Boletos",
                espacio: 6,
                anchoCifra: 36
            ) { nueva in
                modelo.cambiarCantidad(nueva)
            }
            if modelo.esCortesia {
                Text("Sin cobro: cortesía")
                    .font(Tipografia.texto(17, .semibold))
                    .foregroundStyle(piel.tinta)
                    .frame(maxWidth: .infinity, minHeight: 52)
                    .background(piel.destacado, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
            } else {
                TaquillaSelectorMetodo(
                    opciones: TaquillaMetodoPago.deCobro,
                    seleccion: modelo.metodo,
                    bloqueado: modelo.hayCobroSinConfirmar || modelo.cobrando
                ) { metodo in
                    modelo.elegirMetodo(metodo)
                }
            }
        }
    }

    // MARK: Hojas

    private var hojaFunciones: some View {
        TaquillaFuncionesHoja(
            funciones: modelo.funciones.valor ?? [],
            elegida: modelo.funcionId
        ) { id in
            modelo.elegirFuncion(id)
        }
        .taquillaHoja(piel)
    }

    private var hojaComprador: some View {
        let enlace = Binding<TaquillaComprador>(
            get: { modelo.comprador },
            set: { modelo.comprador = $0 }
        )
        return TaquillaCompradorHoja(comprador: enlace)
            .taquillaHoja(piel)
    }

    private var hojaCobro: some View {
        TaquillaCobroHoja(modelo: modelo)
            .taquillaHoja(piel)
    }

    private func hojaAutorizar(_ tipo: TaquillaAutorizacion) -> some View {
        TaquillaAutorizarHoja(modelo: modelo, tipo: tipo)
            .taquillaHoja(piel)
    }
}
