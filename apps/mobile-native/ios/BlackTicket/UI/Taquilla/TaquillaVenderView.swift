import SwiftUI

/// Vender: elegir función y zona, cuántos boletos y cobrar. Pensada para una mano y de pie.
///
/// - Teléfono vertical: una columna. La cantidad `[− N +]` va bajo las zonas y la barra de abajo lleva la forma de pago
///   `[Efectivo | Tarjeta | Mixto]` y `[Cobrar $X]`. Con la letra grande del sistema la barra es de una sola línea
///   (solo el botón con el total) y la forma de pago pasa al desplazamiento (TQ-06).
/// - iPad: dos paneles. A la izquierda la función, las zonas (en rejilla) y el comprador; a la derecha la venta con su
///   cantidad, el total, la forma de pago y el botón de cobrar pegado al total (TQ-09).
/// - Teléfono acostado: dos paneles, con una barra de cobro de una sola línea (solo el botón) anclada abajo del panel de
///   la venta; la forma de pago va dentro de la tarjeta.
///
/// Un solo desglose del total por pantalla (el de la tarjeta de la venta) y un solo formato de dinero. Una zona sola se
/// elige sola y el total del servidor va siempre a la vista.
@MainActor
struct TaquillaVenderView: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    @Environment(\.verticalSizeClass) private var claseVertical
    let caja: TaquillaCaja
    let modelo: TaquillaVenderModelo
    /// El modelo de «Entregar»: con él, la pantalla de «Cobrado» entrega los boletos recién vendidos (TQ3-05).
    var entregar: TaquillaEntregarModelo? = nil
    /// El corte del turno: en el panel del iPad enseña las últimas ventas (TQ3-12). Sin él no se enseñan.
    var corte: TaquillaCorteModelo? = nil

    @State private var mostrarFunciones = false
    @State private var mostrarComprador = false
    @State private var mostrarCobro = false
    @State private var mostrarAsientos = false
    @State private var autorizar: TaquillaAutorizacion?
    /// «Código o cortesía» (atajo de la lista plana): la hoja que deja elegir cuál de las dos.
    @State private var eligiendoDescuento = false

    var body: some View {
        NavigationStack {
            GeometryReader { geo in
                disposicion(ancho: Double(geo.size.width), alto: Double(geo.size.height))
            }
            .background(piel.fondo.ignoresSafeArea())
            // TQ3-07: lo que se desplaza no pasa por debajo del reloj sin un fondo que lo tape.
            .scrimBarraEstado()
            .degradadoDeEntrada()
            .toolbar(.hidden, for: .navigationBar)
        }
        .task(id: caja.generacion) { await modelo.cargar() }
        // TQ3-12: el panel del iPad enseña las últimas ventas: se piden al abrir y después de cada cobro.
        .task(id: (caja.turno?.sessionId ?? "") + "|" + (modelo.cobrado?.orderId ?? "")) {
            if caja.abierta { await corte?.cargar() }
        }
        // Elegir la función es una lista corta: sigue siendo una hoja. Cobrar, autorizar, los datos del comprador y el plano de
        // asientos son pasos de trabajo: van a pantalla completa, sin el fondo gris de una hoja detrás.
        .sheet(isPresented: $mostrarFunciones) { hojaFunciones }
        .fullScreenCover(isPresented: $mostrarComprador) { hojaComprador }
        .fullScreenCover(isPresented: $mostrarCobro, onDismiss: { modelo.alCerrarCobro() }) { hojaCobro }
        .fullScreenCover(item: $autorizar) { tipo in hojaAutorizar(tipo) }
        .fullScreenCover(isPresented: $mostrarAsientos) { hojaAsientos }
        .hojaEleccion($eligiendoDescuento, titulo: "Código o cortesía", opciones: opcionesDeDescuento) { (opcion: OpcionHoja) in
            elegirDescuento(opcion)
        }
        // El plano de asientos se lee al elegir la función, no al tocar «Elegir asiento»: así el botón solo sale si el evento
        // de verdad tiene asientos numerados (antes salía siempre y abría una pantalla vacía).
        .task(id: claveDelPlano) { modelo.precargarPlano() }
    }

    /// Cambia cuando hay otra función, se abre o se cierra la caja o cambia la señal: se vuelve a preguntar si hay plano.
    private var claveDelPlano: String {
        let f: String = modelo.funcion?.id ?? ""
        return f + "|" + (caja.abierta ? "1" : "0") + "|" + (caja.sinSenal ? "0" : "1")
    }

    /// Las funciones a la venta, solo si la caja está abierta y ya cargaron; si no, la pantalla muestra su estado.
    private var funcionesListas: [TaquillaFuncion]? {
        guard caja.abierta, let lista = modelo.funciones.valor, !lista.isEmpty else { return nil }
        return lista
    }

    private var letraGrande: Bool { return Adaptable.esLetraGrande(tamanoLetra) }

    /// Teléfono acostado: mide poco de alto.
    private var apaisado: Bool { return claseVertical == .compact }

    /// La forma de pago va dentro de la tarjeta de la venta (en el desplazamiento) y no en la barra de abajo: con letra
    /// grande y con el teléfono acostado la barra queda de una sola línea.
    ///
    /// TQ4-03: acostado y con letra normal, el selector va en la barra (48 pt) con el botón (56 pt) apilados; así nunca queda
    /// partido por la mitad en el desplazamiento. Con letra grande sigue en el desplazamiento.
    private var pagoEnDesplazamiento: Bool {
        return !TaquillaVistaVender.pagoEnBarra(letraGrande: letraGrande)
    }

    /// TQ4-03 / TQ6-09: teléfono acostado o letra grande → encabezado y tarjeta de la función compactos.
    private var encabezadoCompacto: Bool {
        return TaquillaVistaVender.encabezadoCompacto(telefonoApaisado: apaisado, letraGrande: letraGrande)
    }

    /// ¿Hay una venta armada que se pueda cobrar?
    private var cobroVisible: Bool {
        return caja.abierta && modelo.venta != nil && modelo.cobrado == nil
    }

    // MARK: Disposición

    @ViewBuilder
    private func disposicion(ancho: Double, alto: Double) -> some View {
        if let lista = funcionesListas, TaquillaDisposicion.dosPaneles(ancho: ancho, alto: alto) {
            dosPaneles(lista, ancho: ancho, enLinea: TaquillaDisposicion.cobroEnLinea(ancho: ancho, alto: alto))
        } else {
            unaColumna
        }
    }

    private var unaColumna: some View {
        ScrollView {
            VStack(spacing: 14) {
                TaquillaCabecera(
                    titulo: "Vender", subtitulo: caja.subtitulo, sinSenal: caja.sinSenal,
                    compacta: encabezadoCompacto, subtituloCorto: caja.subtituloCorto, pendientes: caja.pendientesSinSenal
                )
                avisos
                contenidoPrincipal
                if funcionesListas != nil, modelo.oferta != nil {
                    if listaPlana {
                        resumenPlano
                    } else {
                        resumenDeVenta(conBoletos: false, conPago: false, conCobro: false, conTotal: false)
                    }
                }
            }
            // En iPad la columna no se estira de lado a lado: 640 pt, con la misma x de título que las demás pestañas.
            .taquillaColumna()
        }
        .scrollDismissesKeyboard(.interactively)
        .refreshable { await modelo.cargar() }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            // Una sola barra baja para todo (total + «Cobrar»): la de antes sumaba el selector de pago y tapaba cerca del 40 % de
            // la pantalla, y «Elegir asiento» quedaba escondido detrás. La forma de pago se elige en la hoja de cobro.
            barraCobroPlana
        }
    }

    /// Rediseño 09 (20-12-2026): con una columna y pocas zonas, las zonas son renglones planos con su «+», los atajos van en una fila
    /// y la barra de abajo lleva el total y «Cobrar»; la forma de pago se elige en la hoja de cobro (pantalla 10).
    private var listaPlana: Bool {
        guard let f = modelo.funcion else { return false }
        return TaquillaPlano.usaRenglones(f.ofertas)
    }

    /// `enLinea` es el panel alto de un iPad: ahí las tarjetas, las cifras y los botones van más grandes (`grande`) para
    /// que la venta ocupe la pantalla de un mostrador y no la mitad de arriba (TQ3-12).
    private func dosPaneles(_ lista: [TaquillaFuncion], ancho: Double, enLinea: Bool) -> some View {
        HStack(spacing: 0) {
            ScrollView {
                VStack(spacing: enLinea ? 18 : 14) {
                    TaquillaCabecera(
                        titulo: "Vender", subtitulo: caja.subtitulo, sinSenal: caja.sinSenal,
                        compacta: encabezadoCompacto, subtituloCorto: caja.subtituloCorto, pendientes: caja.pendientesSinSenal
                    )
                    avisos
                    contenidoVenta(lista, conBoletos: false, grande: enLinea)
                }
                .taquillaColumna()
            }
            .scrollDismissesKeyboard(.interactively)
            .refreshable { await modelo.cargar() }
            .frame(maxWidth: .infinity)

            Rectangle().fill(piel.borde).frame(width: 1)

            panelDeVenta(enLinea: enLinea)
                .frame(width: CGFloat(TaquillaDisposicion.anchoDelPanelDeVenta(ancho: ancho)))
                .background(piel.fondo)
        }
    }

    /// Panel derecho: lo que se está vendiendo. Con el panel alto (iPad) el botón de cobrar va dentro de la tarjeta,
    /// pegado al total; con el teléfono acostado va anclado abajo.
    private func panelDeVenta(enLinea: Bool) -> some View {
        VStack(spacing: 0) {
            ScrollView {
                VStack(spacing: 14) {
                    if modelo.oferta != nil {
                        resumenDeVenta(
                            conBoletos: true,
                            conPago: enLinea || pagoEnDesplazamiento,
                            conCobro: enLinea && cobroVisible,
                            grande: enLinea
                        )
                    } else {
                        TaquillaMensaje(
                            icono: "hand.tap.fill",
                            titulo: "Elige una zona",
                            detalle: "Toca una zona para armar la venta."
                        )
                    }
                    // TQ3-12: en el panel alto del iPad, bajo la venta, las últimas ventas reales del turno (no se inventa nada).
                    if enLinea, !ventasDelPanel.isEmpty {
                        TaquillaUltimasVentas(ventas: ventasDelPanel)
                    }
                }
                .padding(16)
            }
            if !enLinea {
                barraCobro(conTotal: false)
            }
        }
    }

    /// Las ventas recientes del turno que se enseñan en el panel del iPad.
    private var ventasDelPanel: [TaquillaVentaReciente] {
        guard caja.abierta, let recientes = corte?.estado.valor?.recientes else { return [] }
        return TaquillaVistaVender.ventasParaElPanel(recientes)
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
        if modelo.funcionesDeCopia {
            // T5: sin señal y con las funciones que el teléfono guardó: se puede vender en efectivo.
            BannerAviso(
                texto: TaquillaSinSenal.copiaDeFunciones + " " + TaquillaSinSenal.soloEfectivo,
                tipo: .aviso, tamano: 17
            )
            .accessibilityIdentifier("taquilla.vender.copia")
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
                    detalle: sinSenal ? mensaje + " Abre Vender una vez con señal y quedan guardadas las funciones para vender sin ella." : mensaje,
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
                    contenidoVenta(lista, conBoletos: true)
                }
            }
        }
    }

    /// La función, las zonas y, bajo ellas, la cantidad (solo con una columna: en dos paneles la cantidad vive en el
    /// panel de la venta), los descuentos y el comprador.
    @ViewBuilder
    private func contenidoVenta(_ lista: [TaquillaFuncion], conBoletos: Bool, grande: Bool = false) -> some View {
        selectorFuncion(cantidadDeFunciones: lista.count, grande: grande)
        if let f = modelo.funcion {
            if conBoletos && TaquillaPlano.usaRenglones(f.ofertas) {
                contenidoPlano(f)
            } else {
                seccionZonas(f, grande: grande)
                if modelo.oferta != nil {
                    if conBoletos {
                        filaBoletos().tarjeta(piel)
                    }
                    seccionTipos
                    filaComprador()
                }
            }
        }
    }

    /// Pantalla 09: las zonas como renglones planos (cada una con su «+» o su «− N +»), los asientos elegidos si hay, los atajos
    /// «Lugar exacto» y «Código o cortesía», los descuentos por tipo y el comprador. Sin tarjetas dentro de tarjetas.
    @ViewBuilder
    private func contenidoPlano(_ f: TaquillaFuncion) -> some View {
        TaquillaZonasPlanas(
            ofertas: f.ofertas,
            elegida: modelo.ofertaId,
            cargosPorOferta: modelo.cargosPorOferta,
            cantidad: modelo.cantidad,
            maximo: max(1, modelo.maxCantidad),
            conAsientos: modelo.conAsientos,
            elegir: { (id: String) in modelo.elegirOferta(id) },
            cambiarCantidad: { (nueva: Int) in modelo.cambiarCantidad(nueva) }
        )
        .id(f.id)
        if modelo.oferta != nil {
            if modelo.conAsientos {
                filaAsientosElegidos(grande: false)
            }
            atajos
            seccionTipos
            filaComprador(plana: true)
        }
    }

    // MARK: Atajos (pantalla 09)

    /// «Lugar exacto» (solo si el evento tiene plano con asientos numerados) y «Código o cortesía» (con el PIN del gerente).
    private var atajos: some View {
        let disposicion: AnyLayout = letraGrande
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 8))
            : AnyLayout(HStackLayout(alignment: .center, spacing: 8))
        let haySenal: Bool = !modelo.cotizacionEstimada
        let aplicado: Bool = modelo.esCortesia || !modelo.codigoPromo.isEmpty
        return VStack(alignment: .leading, spacing: 8) {
            disposicion {
                if modelo.puedeElegirAsiento && !modelo.conAsientos {
                    TaquillaAtajo(titulo: "Lugar exacto", icono: "ph_map_trifold") {
                        modelo.abrirPlano()
                        mostrarAsientos = true
                    }
                    .accessibilityIdentifier("taquilla.vender.elegir-asiento")
                }
                TaquillaAtajo(
                    titulo: "Código o cortesía",
                    icono: "ph_tag",
                    habilitado: !opcionesDeDescuento.isEmpty,
                    activo: aplicado
                ) {
                    eligiendoDescuento = true
                }
                .accessibilityIdentifier("taquilla.vender.descuento")
            }
            if !haySenal {
                Text("Cortesías y códigos de descuento necesitan señal.")
                    .font(Tipografia.texto(15))
                    .foregroundStyle(piel.tintaSuave)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }

    /// Lo que se puede hacer con el PIN del gerente ahora: aplicar o quitar una cortesía o un código (las mismas reglas que tenían
    /// las dos fichas de antes: sin cotización o sin señal no se ofrecen; con cortesía no hay código).
    private var opcionesDeDescuento: [OpcionHoja] {
        let haySenal: Bool = !modelo.cotizacionEstimada
        var lista: [OpcionHoja] = []
        if modelo.esCortesia || (modelo.cotizacion != nil && haySenal) {
            lista.append(OpcionHoja(
                clave: "cortesia", titulo: "Cortesía",
                detalle: modelo.esCortesia ? "Aplicada. Toca para quitarla" : "Sin cobro, con el PIN del gerente",
                elegida: modelo.esCortesia
            ))
        }
        if !modelo.codigoPromo.isEmpty || (modelo.cotizacion != nil && !modelo.esCortesia && haySenal) {
            lista.append(OpcionHoja(
                clave: "codigo", titulo: "Código de descuento",
                detalle: modelo.codigoPromo.isEmpty ? "Con el PIN del gerente" : "Aplicado. Toca para quitarlo",
                elegida: !modelo.codigoPromo.isEmpty
            ))
        }
        return lista
    }

    /// La opción elegida en la hoja. Aplicar pide el PIN en otra pantalla completa: se espera a que la hoja termine de cerrarse.
    private func elegirDescuento(_ opcion: OpcionHoja) {
        if opcion.clave == "cortesia" {
            if modelo.esCortesia {
                modelo.quitarCortesia()
            } else {
                presentarAutorizacion(.cortesia)
            }
        } else {
            if modelo.codigoPromo.isEmpty {
                presentarAutorizacion(.codigo)
            } else {
                modelo.quitarCodigo()
            }
        }
    }

    private func presentarAutorizacion(_ tipo: TaquillaAutorizacion) {
        Task { @MainActor in
            try? await Task.sleep(nanoseconds: 450_000_000)
            autorizar = tipo
        }
    }

    // MARK: Función

    /// La tarjeta de la función: el nombre del evento es el título y, debajo, cuándo y dónde, una sola vez (TQ-03).
    private func selectorFuncion(cantidadDeFunciones: Int, grande: Bool = false) -> some View {
        let momento: TaquillaMomento = TaquillaFunciones.momento(modelo.funcion?.inicio)
        let compacta: Bool = encabezadoCompacto && !grande
        // TQ8-02: con letra de accesibilidad la tarjeta no limita los renglones (antes cortaba «3:40 p. m. · A…» y perdía la sede).
        let renglones: Int? = TaquillaCabeceraReglas.renglonesDeLaTarjetaDelEvento(
            escala: Adaptable.escalaDeLetra(tamanoLetra),
            compacta: compacta
        )
        return Button {
            if cantidadDeFunciones > 1 { mostrarFunciones = true }
        } label: {
            HStack(spacing: 12) {
                VStack(alignment: .leading, spacing: 4) {
                    if let etiqueta = momento.etiqueta, modelo.funcion != nil {
                        // TQ5-11: la insignia («Hoy», «En curso») a 16 pt, no 14.
                        Insignia(texto: etiqueta, color: momento == .enCurso ? piel.exito : piel.acento, tamano: 17)
                    }
                    Text(modelo.funcion?.titulo ?? "Elige una función")
                        .font(Tipografia.texto(grande ? 28 : 22, .bold))
                        .foregroundStyle(piel.tinta)
                        .multilineTextAlignment(.leading)
                        .lineLimit(renglones)
                        .fixedSize(horizontal: false, vertical: true)
                    if let detalle = modelo.funcion?.detalle, !detalle.isEmpty {
                        if compacta {
                            // TQ4-12 / TQ6-09: acostado o con letra grande, el detalle va junto («Sáb 20 dic · 8:00 p. m. · Foro»).
                            Text(TaquillaTextos.unir(TaquillaTextos.partes(de: detalle)))
                                .font(Tipografia.texto(17))
                                .foregroundStyle(piel.tintaSuave)
                                .lineLimit(renglones)
                                .fixedSize(horizontal: false, vertical: true)
                        } else {
                            // TQ3-11: «Sáb 20 dic · 8:00 p. m. · Foro» en un renglón o una parte por renglón; sin «·» colgado.
                            TaquillaLineaDePartes(texto: detalle)
                        }
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                if cantidadDeFunciones > 1 {
                    Image(systemName: "chevron.up.chevron.down")
                        .font(.system(size: 20, weight: .semibold))
                        .foregroundStyle(piel.acento)
                        .accessibilityHidden(true)
                }
            }
            .tarjeta(piel)
            .frame(minHeight: 64)
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityIdentifier("taquilla.vender.funcion")
        .accessibilityLabel("Evento: " + (modelo.funcion?.titulo ?? "sin elegir") + ", " + (modelo.funcion?.detalle ?? ""))
        .accessibilityHint(cantidadDeFunciones > 1 ? "Toca para cambiar de función" : "")
    }

    // MARK: Zonas

    @ViewBuilder
    private func seccionZonas(_ f: TaquillaFuncion, grande: Bool = false) -> some View {
        if f.ofertas.isEmpty {
            TaquillaMensaje(
                icono: "ticket",
                titulo: "Sin boletos a la venta",
                detalle: "Esta función no tiene zonas disponibles ahora."
            )
        } else {
            TaquillaZonasView(
                ofertas: f.ofertas,
                elegida: modelo.ofertaId,
                cargosPorOferta: modelo.cargosPorOferta,
                grande: grande
            ) { id in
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

    /// `plana`: pantalla 09, un renglón con filete y sin tarjeta; si no, la tarjeta de siempre (iPad, acostado, muchas zonas).
    private func filaComprador(plana: Bool = false) -> some View {
        Button {
            mostrarComprador = true
        } label: {
            HStack(spacing: 12) {
                // TQ5-09: el ícono lleva el acento de la piel de la taquilla, no un azul suelto.
                Image(systemName: "person.crop.circle.fill")
                    .font(.system(size: 26))
                    .foregroundStyle(piel.acento)
                VStack(alignment: .leading, spacing: 2) {
                    Text("Datos del comprador")
                        .font(Tipografia.texto(19, .semibold))
                        .foregroundStyle(piel.tinta)
                    Text(modelo.comprador.estaVacio ? "Opcional · para mandarle el boleto" : modelo.comprador.resumen)
                        .font(Tipografia.texto(17))
                        .foregroundStyle(piel.tintaSuave)
                        // TQ8-03: en la columna angosta del iPad vertical «Opcional: nombre, correo o celu…» salía cortado.
                        .lineLimit(2)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                Image(systemName: "chevron.right")
                    .font(.system(size: 17, weight: .semibold))
                    .foregroundStyle(piel.tintaSuave)
            }
            .modifier(RenglonDelCompradorModificador(plana: plana, piel: piel))
            .frame(minHeight: 64)
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityIdentifier("taquilla.vender.comprador")
    }

    // MARK: Cantidad y forma de pago

    /// Un renglón «etiqueta + control»: en un renglón con letra normal; apilados con letra grande (ninguna palabra se
    /// parte y el control no se corta).
    private func renglonConControl<Control: View>(_ etiqueta: String, @ViewBuilder control: () -> Control) -> some View {
        let rotulo = Text(etiqueta)
            .font(Tipografia.texto(17, .semibold))
            .foregroundStyle(piel.tintaSuave)
            .lineLimit(1)
        let mando = control()
        // El rótulo nunca se parte en letras («B/ol/et/os» en la columna del mostrador de iPad, r6): si no cabe junto al control,
        // el control baja debajo de él.
        let apilado = VStack(alignment: .leading, spacing: 8) {
            rotulo
            mando
        }
        let enRenglon = HStack(alignment: .center, spacing: 12) {
            rotulo.fixedSize(horizontal: true, vertical: false)
            Spacer(minLength: 8)
            mando
        }
        return Group {
            if letraGrande {
                apilado
            } else {
                ViewThatFits(in: .horizontal) {
                    enRenglon
                    apilado
                }
            }
        }
    }

    /// Cuántos boletos lleva la venta: el contador `[− N +]`, o los asientos exactos si se eligieron en el plano (T7), y debajo el
    /// botón para elegirlos cuando el evento los tiene.
    private func filaBoletos(grande: Bool = false) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            if modelo.conAsientos {
                filaAsientosElegidos(grande: grande)
            } else {
                contadorDeBoletos(grande: grande)
            }
            if modelo.puedeElegirAsiento && !modelo.conAsientos {
                botonElegirAsiento
            }
        }
    }

    // MARK: Asiento exacto (T7)

    private var hojaAsientos: some View {
        TaquillaAsientosHoja(modelo: modelo.plano) { (lista: [AsientoElegido], ofertaId: String?) in
            modelo.aplicarAsientos(lista, ofertaId: ofertaId)
        }
    }

    /// «Elegir asiento»: abre el plano del recinto para vender un lugar exacto.
    private var botonElegirAsiento: some View {
        Button {
            modelo.abrirPlano()
            mostrarAsientos = true
        } label: {
            HStack(spacing: 12) {
                IconoBT("ph_map_trifold", tam: 26)
                    .foregroundStyle(piel.acento)
                VStack(alignment: .leading, spacing: 2) {
                    Text("Elegir asiento")
                        .font(Tipografia.texto(19, .semibold))
                        .foregroundStyle(piel.tinta)
                    Text("Vende un lugar exacto en el plano")
                        .font(Tipografia.texto(17))
                        .foregroundStyle(piel.tintaSuave)
                        .lineLimit(2)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                Image(systemName: "chevron.right")
                    .font(.system(size: 17, weight: .semibold))
                    .foregroundStyle(piel.tintaSuave)
            }
            .frame(minHeight: 56)
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityIdentifier("taquilla.vender.elegir-asiento")
    }

    /// Los asientos elegidos («3 asientos · Fila A: 1–3») con «Cambiar» y «Quitar».
    private func filaAsientosElegidos(grande: Bool) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Asientos")
                .font(Tipografia.texto(17, .semibold))
                .foregroundStyle(piel.tintaSuave)
            Text(TaquillaAsientos.titulo(cantidad: modelo.asientos.count))
                .font(Tipografia.texto(grande ? 30 : 24, .bold))
                .foregroundStyle(piel.tinta)
                .accessibilityIdentifier("taquilla.vender.asientos")
            Text(TaquillaAsientos.resumen(modelo.asientos))
                .font(Tipografia.texto(17))
                .foregroundStyle(piel.tintaSuave)
                .fixedSize(horizontal: false, vertical: true)
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 12) {
                    botonCambiarAsientos
                    botonQuitarAsientos
                }
                VStack(spacing: 8) {
                    botonCambiarAsientos
                    botonQuitarAsientos
                }
            }
        }
    }

    private var botonCambiarAsientos: some View {
        TaquillaEntregarBoton(titulo: "Cambiar asientos", icono: "pencil", tipo: .tonal, alto: 56) {
            modelo.abrirPlano()
            mostrarAsientos = true
        }
        .accessibilityIdentifier("taquilla.vender.cambiar-asientos")
    }

    private var botonQuitarAsientos: some View {
        BotonTexto(titulo: "Quitar", color: piel.peligro, tamano: 17) {
            modelo.quitarAsientos()
        }
        .accessibilityIdentifier("taquilla.vender.quitar-asientos")
    }

    /// `[− N +]` con botones de 56 pt (72 pt en el mostrador de iPad): cuántos boletos lleva esta venta.
    private func contadorDeBoletos(grande: Bool = false) -> some View {
        renglonConControl("Boletos") {
            TaquillaContador(
                valor: modelo.cantidad,
                minimo: 1,
                maximo: max(1, modelo.maxCantidad),
                lado: grande ? 72 : 56,
                tamanoCifra: grande ? 48 : 32,
                nombre: "Boletos",
                espacio: 8,
                anchoCifra: grande ? 64 : 44
            ) { nueva in
                modelo.cambiarCantidad(nueva)
            }
        }
    }

    /// `[Efectivo | Tarjeta | Mixto]`, o «Sin cobro: cortesía» si la venta es una cortesía.
    private func selectorDePago(grande: Bool = false, alto: CGFloat? = nil) -> some View {
        let altoSelector: CGFloat = alto ?? TaquillaVistaVender.altoDelSelector(apaisado: false, grande: grande)
        return Group {
            if modelo.esCortesia {
                Text("Sin cobro: cortesía")
                    .font(Tipografia.texto(17, .semibold))
                    .foregroundStyle(piel.tinta)
                    .frame(maxWidth: .infinity, minHeight: altoSelector)
                    .background(piel.destacado, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
            } else {
                TaquillaSelectorMetodo(
                    opciones: TaquillaMetodoPago.deCobro,
                    seleccion: modelo.metodo,
                    bloqueado: modelo.hayCobroSinConfirmar || modelo.cobrando,
                    alto: altoSelector
                ) { metodo in
                    modelo.elegirMetodo(metodo)
                }
            }
        }
    }

    // MARK: Resumen de la venta

    /// La venta: qué se vende, de dónde sale el total (UN solo desglose por pantalla: el de aquí), la cantidad y la forma
    /// de pago cuando no van en la barra de abajo, el botón de cobrar cuando va pegado al total, el descuento y las dos
    /// autorizaciones del gerente.
    ///
    /// `grande` (panel alto de iPad, TQ3-12): el total pasa a 48 pt y los controles y el botón de cobrar crecen, para que
    /// la tarjeta llene el panel y se lea de pie, sin cambiar qué se muestra ni el orden.
    private func resumenDeVenta(
        conBoletos: Bool, conPago: Bool, conCobro: Bool, grande: Bool = false, conTotal: Bool = true
    ) -> some View {
        VStack(alignment: .leading, spacing: grande ? 20 : 12) {
            // v2: con una sola columna el total vive en el pie fijo (la cifra que manda); aquí no se repite.
            if modelo.oferta != nil && conTotal {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Venta")
                        .font(Tipografia.texto(17, .semibold))
                        .foregroundStyle(piel.tintaSuave)
                    // «1 boleto · General»: la zona se nombra una sola vez.
                    TaquillaLineaDePartes(
                        texto: modelo.resumenVenta,
                        tamano: grande ? 26 : 21,
                        peso: .bold,
                        color: piel.tinta
                    )
                }
            }
            if conBoletos {
                filaBoletos(grande: grande)
            }
            if let c = modelo.cotizacion, !conTotal {
                // El desglose (cargos, IVA aparte o descuento) sigue a la vista aunque el total esté en el pie.
                if let desglose = c.desgloseSiAporta {
                    Text(desglose)
                        .font(Tipografia.texto(17))
                        .foregroundStyle(piel.tintaSuave)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            if let c = modelo.cotizacion, conTotal {
                VStack(alignment: .leading, spacing: 6) {
                    totalDeLaVenta(c.total, grande: grande)
                    // TQ6-06: el desglose solo sale si dice algo que el total no dice (cargos, IVA aparte o descuento); si no,
                    // «$500.00» repetía el «Total $500.00» pero sin rótulo.
                    if let desglose = c.desgloseSiAporta {
                        Text(desglose)
                            .font(Tipografia.texto(17))
                            .foregroundStyle(piel.tintaSuave)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
            }
            if conPago && cobroVisible && (modelo.errorCotizacion == nil || caja.sinSenal) {
                selectorDePago(grande: grande)
            }
            if conCobro {
                botonDeCobro(grande: grande)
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

    /// «Total $X». En el mostrador de iPad la cifra va a 48 pt (la que el cliente lee al otro lado); en las demás
    /// pantallas es la fila de siempre. El total sale del servidor (la cotización), no se calcula aquí.
    @ViewBuilder
    private func totalDeLaVenta(_ total: Double, grande: Bool) -> some View {
        if grande {
            EtiquetaValorBT(espacio: 12) {
                Text("Total")
                    .font(Tipografia.texto(19, .bold))
                    .foregroundStyle(piel.tinta)
                    .fixedSize(horizontal: false, vertical: true)
            } valor: {
                Text(Formato.moneda(total))
                    .font(Tipografia.cifra(56))
                    .foregroundStyle(piel.tinta)
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
            }
            .accessibilityElement(children: .combine)
        } else {
            TaquillaFilaDato(titulo: "Total", valor: Formato.moneda(total), resaltar: true)
        }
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
                .frame(minHeight: TaquillaQuiosco.toqueMinimo)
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
                .frame(minHeight: TaquillaQuiosco.toqueMinimo)
        }
    }

    /// «Cortesía» y «Código» piden el PIN del gerente antes de aplicarse; la línea de arriba dice qué hace cada una.
    private var opcionesDelGerente: some View {
        let disposicion: AnyLayout = letraGrande
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 8))
            : AnyLayout(HStackLayout(alignment: .center, spacing: 8))
        // v2: sin el párrafo que explicaba las dos fichas: cada una dice «con el PIN del gerente» a VoiceOver. Cortesía y código
        // piden al servidor comprobar el PIN: sin señal no se pueden usar (y se dice por qué, una vez, en lugar de apagarlas mudas).
        let haySenal: Bool = !modelo.cotizacionEstimada
        return VStack(alignment: .leading, spacing: 8) {
            disposicion {
                fichaDelGerente(
                    titulo: "Cortesía",
                    icono: "gift.fill",
                    activa: modelo.esCortesia,
                    habilitada: modelo.cotizacion != nil && haySenal
                ) {
                    if modelo.esCortesia { modelo.quitarCortesia() } else { autorizar = .cortesia }
                }
                fichaDelGerente(
                    titulo: "Código",
                    icono: "tag.fill",
                    activa: !modelo.codigoPromo.isEmpty,
                    habilitada: modelo.cotizacion != nil && !modelo.esCortesia && haySenal
                ) {
                    if modelo.codigoPromo.isEmpty { autorizar = .codigo } else { modelo.quitarCodigo() }
                }
            }
            if !haySenal {
                Text("Cortesías y códigos de descuento necesitan señal.")
                    .font(Tipografia.texto(15))
                    .foregroundStyle(piel.tintaSuave)
                    .fixedSize(horizontal: false, vertical: true)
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

    /// La barra anclada abajo. Con letra normal lleva la forma de pago y el botón; con letra grande, solo el botón con
    /// el total (una línea) y la forma de pago está en el desplazamiento (TQ-06). El desglose NO se repite aquí: ya está
    /// en la tarjeta de la venta.
    ///
    /// v2: `conTotal` pone arriba del selector la línea del total («2 boletos · General» a la izquierda y la cifra a 40 pt a la
    /// derecha): es lo que decide la venta y queda en la zona del pulgar.
    @ViewBuilder
    private func barraCobro(conTotal: Bool) -> some View {
        if cobroVisible {
            TaquillaBarraInferior {
                if conTotal, let c = modelo.cotizacion, modelo.errorCotizacion == nil {
                    totalDelPie(c.total)
                }
                if !pagoEnDesplazamiento && (modelo.errorCotizacion == nil || caja.sinSenal) {
                    // TQ4-03: acostado, el selector mide 48 pt y el botón 56 pt (de pie, 56 y 64).
                    selectorDePago(alto: TaquillaVistaVender.altoDelSelector(apaisado: apaisado, grande: false))
                }
                botonDeCobro()
            }
        }
    }

    // MARK: Pantalla 09: resumen plano y barra de cobro

    /// Bajo la lista plana: lo que cambia el total (cargos, IVA aparte o descuento) y el código o la cortesía ya aplicados, cada
    /// uno con su «Quitar». Sin tarjeta, sin selector de pago (esa elección es de la hoja de cobro) y sin repetir el total.
    @ViewBuilder
    private var resumenPlano: some View {
        let desglose: String? = modelo.cotizacion?.desgloseSiAporta
        if desglose != nil || !modelo.codigoPromo.isEmpty || modelo.esCortesia {
            VStack(alignment: .leading, spacing: 8) {
                if let desglose {
                    Text(desglose)
                        .font(Tipografia.texto(17))
                        .foregroundStyle(piel.tintaSuave)
                        .fixedSize(horizontal: false, vertical: true)
                }
                if !modelo.codigoPromo.isEmpty {
                    filaCodigoAplicado
                }
                if modelo.esCortesia {
                    filaCortesiaAutorizada
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    /// La barra de abajo de la pantalla 09: a la izquierda qué se vende y el total (la cifra que manda), a la derecha el único botón
    /// principal. Con letra grande el total queda arriba y el botón abajo, a todo el ancho. Si falló la cotización, el aviso y
    /// «Calcular el total otra vez» (`botonDeCobro`).
    @ViewBuilder
    private var barraCobroPlana: some View {
        if cobroVisible {
            TaquillaBarraInferior {
                if modelo.errorCotizacion != nil {
                    botonDeCobro()
                } else {
                    let disposicion: AnyLayout = letraGrande
                        ? AnyLayout(VStackLayout(alignment: .leading, spacing: 10))
                        : AnyLayout(HStackLayout(alignment: .center, spacing: 12))
                    disposicion {
                        if let c = modelo.cotizacion {
                            totalPlano(c.total)
                        }
                        botonDeCobrarPlano
                    }
                }
            }
        }
    }

    /// «2 boletos · Oro» (chico, gris) y la cifra (grande, tabular).
    private func totalPlano(_ total: Double) -> some View {
        let c: BtColores = piel.bt
        let estimado: Bool = modelo.cotizacionEstimada
        return VStack(alignment: .leading, spacing: 0) {
            Text(modelo.resumenVenta)
                .btRol(BtLetra.callout)
                .foregroundStyle(c.text2)
                .lineLimit(2)
            if estimado {
                Text(TaquillaSinSenal.estimadoRotulo)
                    .btRol(BtLetra.caption)
                    .foregroundStyle(c.warn)
            }
            Text(Formato.moneda(total))
                .font(Tipografia.cifra(34))
                .foregroundStyle(c.text1)
                .lineLimit(1)
                .minimumScaleFactor(0.6)
                .accessibilityIdentifier("taquilla.vender.total")
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .dynamicTypeSize(...DynamicTypeSize.xxLarge)
        .accessibilityElement(children: .combine)
        .accessibilityLabel("Total " + Formato.moneda(total) + ", " + modelo.resumenVenta + (estimado ? ", estimado" : ""))
    }

    /// «Cobrar» (la cifra ya está a su izquierda), 64 pt. Para VoiceOver y las pruebas sigue diciendo «Cobrar $X».
    private var botonDeCobrarPlano: some View {
        let titulo: String = modelo.cotizando ? "Calculando…" : (modelo.esCortesia ? "Cortesía" : "Cobrar")
        return BotonPrincipal(
            titulo: titulo,
            cargando: modelo.cotizando,
            alto: TaquillaVistaVender.altoDelBotonDeCobro(apaisado: false, grande: false),
            tamano: 20
        ) {
            mostrarCobro = true
        }
        .frame(width: letraGrande ? nil : 168)
        .disabled(!modelo.puedeCobrar)
        .accessibilityLabel(tituloDeCobrar)
        .accessibilityIdentifier("taquilla.vender.cobrar")
    }

    /// La línea del total del pie fijo: qué se vende (chico, gris) y cuánto cuesta (grande, tabular).
    private func totalDelPie(_ total: Double) -> some View {
        let c: BtColores = piel.bt
        let estimado: Bool = modelo.cotizacionEstimada
        return HStack(alignment: .firstTextBaseline, spacing: BtEspacio.s3) {
            VStack(alignment: .leading, spacing: 0) {
                Text(modelo.resumenVenta)
                    .btRol(BtLetra.callout)
                    .foregroundStyle(c.text2)
                    .lineLimit(2)
                if estimado {
                    Text(TaquillaSinSenal.estimadoRotulo)
                        .btRol(BtLetra.caption)
                        .foregroundStyle(c.warn)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            Text(Formato.moneda(total))
                .font(Tipografia.cifra(40))
                .foregroundStyle(c.text1)
                .lineLimit(1)
                .minimumScaleFactor(0.6)
                .accessibilityIdentifier("taquilla.vender.total")
        }
        // La cifra del pie no crece más allá de xxLarge: con letra enorme el botón de abajo no se queda sin lugar.
        .dynamicTypeSize(...DynamicTypeSize.xxLarge)
        .accessibilityElement(children: .combine)
        .accessibilityLabel("Total " + Formato.moneda(total) + ", " + modelo.resumenVenta + (estimado ? ", estimado" : ""))
    }

    /// El botón «Cobrar $X» (o, si falló la cotización, el aviso y «Calcular el total otra vez»). 64 pt de alto
    /// (80 pt en el mostrador de iPad).
    @ViewBuilder
    private func botonDeCobro(grande: Bool = false) -> some View {
        let altoBoton: CGFloat = TaquillaVistaVender.altoDelBotonDeCobro(apaisado: apaisado && !grande, grande: grande)
        if let error = modelo.errorCotizacion {
            BannerAviso(texto: error, tipo: .error, tamano: 17)
            BotonPrincipal(
                titulo: "Calcular el total otra vez",
                icono: "arrow.clockwise",
                alto: altoBoton,
                tamano: 19
            ) {
                modelo.reintentarCotizacion()
            }
        } else {
            BotonPrincipal(
                titulo: tituloDeCobrar,
                icono: modelo.esCortesia ? "gift.fill" : (modelo.metodo == .efectivo ? "banknote.fill" : "creditcard.fill"),
                cargando: modelo.cotizando,
                alto: altoBoton,
                tamano: grande ? 22 : 20
            ) {
                mostrarCobro = true
            }
            .disabled(!modelo.puedeCobrar)
            .accessibilityIdentifier("taquilla.vender.cobrar")
        }
    }

    private var tituloDeCobrar: String {
        if modelo.cotizando { return "Calculando…" }
        if modelo.esCortesia { return "Cortesía" }
        guard let c = modelo.cotizacion else { return "Cobrar" }
        return "Cobrar " + Formato.moneda(c.total)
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
        TaquillaCobroHoja(modelo: modelo, entregar: entregar)
            .taquillaHoja(piel)
    }

    private func hojaAutorizar(_ tipo: TaquillaAutorizacion) -> some View {
        TaquillaAutorizarHoja(modelo: modelo, tipo: tipo)
            .taquillaHoja(piel)
    }
}
