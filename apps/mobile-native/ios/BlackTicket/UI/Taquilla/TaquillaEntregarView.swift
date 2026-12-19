import SwiftUI

/// Entregar: busca la orden y entrega los boletos con un toque y una confirmación.
///
/// Identificadores de accesibilidad estables (`TaquillaIds`): el buscador, «Buscar», la lista de resultados, cada orden
/// (`taquilla.entregar.orden.<id>`), su botón «Entregar boletos» (`taquilla.entregar.entregar.<id>`) y la confirmación
/// (`taquilla.entregar.confirmacion`, `.confirmar` y `.cancelar`). Con ellos el capturador arma el recorrido completo:
/// resultados, detalle de la orden y entrega.
@MainActor
struct TaquillaEntregarView: View {
    @Environment(\.piel) private var piel
    @Environment(\.verticalSizeClass) private var claseVertical
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    let caja: TaquillaCaja
    let modelo: TaquillaEntregarModelo
    /// Título de la función que se está vendiendo; con él se ofrece el filtro «Solo esta función».
    var tituloFuncion: String? = nil

    /// Se tocó «Buscar» con menos de 2 letras: el campo lo dice (el botón no se apaga).
    @State private var faltaTexto = false

    /// De pie (una columna con la barra «Buscar» abajo), teléfono acostado (dos paneles de 320 pt a la izquierda) y
    /// mostrador de iPad (TQ3-12: a la izquierda el buscador, a la derecha la lista de órdenes).
    private enum Acomodo {
        case columna
        case telefonoApaisado
        case mostrador
    }

    private func acomodo(ancho: CGFloat) -> Acomodo {
        if claseVertical == .compact { return .telefonoApaisado }
        let grande: Bool = Adaptable.esLetraGrande(tamanoLetra)
        if TaquillaMostrador.dosPaneles(ancho: ancho, letraGrande: grande) { return .mostrador }
        return .columna
    }

    var body: some View {
        NavigationStack {
            GeometryReader { (geo: GeometryProxy) in
                let modo: Acomodo = acomodo(ancho: geo.size.width)
                cuerpo(modo, ancho: geo.size.width)
                    .safeAreaInset(edge: .bottom, spacing: 0) {
                        // Con dos paneles el botón va en el panel del buscador: una barra de ancho completo se comía
                        // el cuarto del alto (teléfono acostado) o quedaba lejos de la mano (iPad).
                        if modo == .columna { barraBuscar }
                    }
            }
            .background(piel.fondo.ignoresSafeArea())
            // TQ3-07: lo que se desplaza no pasa por debajo del reloj sin un fondo que lo tape.
            .scrimBarraEstado()
            .degradadoDeEntrada()
            .toolbar(.hidden, for: .navigationBar)
        }
        .sheet(isPresented: confirmando) { hojaEntrega }
    }

    @ViewBuilder
    private func cuerpo(_ modo: Acomodo, ancho: CGFloat) -> some View {
        switch modo {
        case .columna:
            enColumna
        case .telefonoApaisado:
            dosPaneles(anchoBusqueda: 320, resultadosMax: CGFloat.infinity)
        case .mostrador:
            dosPaneles(
                anchoBusqueda: TaquillaMostrador.anchoPanelDeBusqueda(ancho: ancho),
                resultadosMax: MedidasEquipo.perfilMax
            )
        }
    }

    /// De pie y en iPad: una sola columna que se desplaza (cabecera, buscador y resultados).
    private var enColumna: some View {
        ScrollView {
            VStack(spacing: 14) {
                TaquillaCabecera(
                    titulo: "Entregar",
                    subtitulo: "Busca la orden y entrega los boletos",
                    sinSenal: caja.sinSenal
                )
                buscador
                resultados
            }
            // El mismo ancho máximo y la misma x de título que Vender, Corte y Perfil (TQ-09).
            .taquillaColumna()
        }
        .scrollDismissesKeyboard(.interactively)
        .refreshable { await modelo.actualizar() }
    }

    /// Dos paneles: a la izquierda la cabecera, el buscador y «Buscar»; a la derecha los resultados. En el teléfono
    /// acostado antes quedaban debajo del pliegue y tapados por la barra (en una pantalla de 390 pt de alto no se veía ni
    /// una orden); en el iPad la columna única dejaba la mitad de la pantalla vacía (TQ3-12).
    /// `resultadosMax`: lo que mide como máximo la lista (en el iPad no pasa de 640 pt: una orden no es una tabla).
    private func dosPaneles(anchoBusqueda: CGFloat, resultadosMax: CGFloat) -> some View {
        HStack(alignment: .top, spacing: 0) {
            // TQ4-13: al abrirse el teclado (acostado) el panel baja hasta el buscador y «Buscar»: no quedan tapados.
            ScrollViewReader { (proxy: ScrollViewProxy) in
                ScrollView {
                    VStack(spacing: 14) {
                        TaquillaCabecera(
                            titulo: "Entregar",
                            subtitulo: "Busca la orden y entrega los boletos",
                            sinSenal: caja.sinSenal,
                            compacta: claseVertical == .compact
                        )
                        buscador
                        botonBuscar
                        TaquillaMarcaDeFin()
                    }
                    .padding(Esp.margen)
                }
                .scrollDismissesKeyboard(.interactively)
                .desplazaAlAbrirElTeclado(proxy)
            }
            .frame(width: anchoBusqueda)
            Rectangle().fill(piel.borde).frame(width: 1)
            ScrollView {
                resultados
                    .padding(Esp.margen)
                    .frame(maxWidth: resultadosMax, alignment: .leading)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            .scrollDismissesKeyboard(.interactively)
            .refreshable { await modelo.actualizar() }
        }
    }

    private var confirmando: Binding<Bool> {
        return Binding<Bool>(
            get: { modelo.paraEntregar != nil },
            set: { abierta in
                if !abierta { modelo.cancelarEntrega() }
            }
        )
    }

    // MARK: Buscador

    private var buscador: some View {
        let enlace = Binding<String>(
            get: { modelo.consulta },
            set: { nuevo in
                modelo.consulta = nuevo
                if faltaTexto { faltaTexto = false }
            }
        )
        return CampoBT(
            titulo: "Folio, nombre, correo o celular",
            texto: enlace,
            // TQ8-04: «Al menos 2 letras o nú…» salía cortado en el panel angosto del iPad vertical.
            marcador: "2+ letras o números",
            mayusculas: .never,
            corregir: false,
            error: faltaTexto ? "Escribe al menos 2 letras o números." : nil,
            tamano: 20,
            alAceptar: { buscar() }
        )
        .accessibilityIdentifier(TaquillaIds.entregarBuscador)
    }

    /// Ya hay órdenes en la lista: cada una trae su «Entregar boletos» principal y «Buscar» baja a secundario, para que no
    /// compitan dos botones ámbar (TQ3-08).
    private var hayResultados: Bool {
        if case .listo(let ordenes) = modelo.estado { return !ordenes.isEmpty }
        return false
    }

    /// «Buscar» se apaga (gris) mientras el campo tiene menos de 2 letras o números (TQ3-08). Escribir y tocar «Intro» en el
    /// teclado sigue avisando qué falta (`faltaTexto`).
    @ViewBuilder
    private var botonBuscar: some View {
        let alto: CGFloat = claseVertical == .compact ? 56 : 64
        if hayResultados {
            BotonSecundario(titulo: "Buscar", icono: "magnifyingglass", alto: alto, tamano: 19) {
                buscar()
            }
            .disabled(!modelo.puedeBuscar || modelo.buscando)
            .accessibilityIdentifier(TaquillaIds.entregarBuscar)
        } else {
            BotonPrincipal(
                titulo: "Buscar",
                icono: "magnifyingglass",
                cargando: modelo.buscando,
                alto: alto,
                tamano: 19
            ) {
                buscar()
            }
            .disabled(!modelo.puedeBuscar)
            .accessibilityIdentifier(TaquillaIds.entregarBuscar)
        }
    }

    private var barraBuscar: some View {
        TaquillaBarraInferior { botonBuscar }
    }

    private func buscar() {
        if !modelo.puedeBuscar {
            faltaTexto = true
            return
        }
        Task { await modelo.buscar() }
    }

    // MARK: Resultados

    @ViewBuilder
    private var resultados: some View {
        switch modelo.estado {
        case .inicial:
            TaquillaMensaje(
                icono: "magnifyingglass",
                titulo: "Busca una orden",
                detalle: "Escribe el folio, el nombre, el correo o el celular de quien compró."
            )
        case .cargando:
            TaquillaCargando(texto: "Buscando…")
        case .fallo(let mensaje, let sinSenal):
            TaquillaMensaje(
                icono: sinSenal ? "wifi.slash" : "exclamationmark.triangle.fill",
                titulo: sinSenal ? "Sin señal" : "No se pudo buscar",
                detalle: mensaje,
                tono: .aviso,
                accionTitulo: "Reintentar",
                accion: { buscar() }
            )
            .accessibilityElement(children: .contain)
            .accessibilityIdentifier(TaquillaIds.entregarError)
        case .listo(let ordenes):
            if ordenes.isEmpty {
                TaquillaMensaje(
                    icono: "tray",
                    titulo: "No encontramos órdenes",
                    detalle: "No hay resultados para «\(modelo.terminoBuscado)». Revisa el folio o el nombre."
                )
                .accessibilityElement(children: .contain)
                .accessibilityIdentifier(TaquillaIds.entregarVacio)
            } else {
                listaDeOrdenes(ordenes)
            }
        }
    }

    private func textoOrdenes(_ cantidad: Int) -> String {
        return cantidad == 1 ? "1 orden" : "\(cantidad) órdenes"
    }

    /// Un título de función con letras, o `nil`.
    private var funcionDelFiltro: String? {
        guard let t = tituloFuncion?.trimmingCharacters(in: .whitespacesAndNewlines), !t.isEmpty else { return nil }
        return t
    }

    /// Sin entregar primero y, si el filtro está puesto, solo las de la función que se vende.
    private func ordenesVisibles(_ ordenes: [TaquillaOrden]) -> [TaquillaOrden] {
        let ordenadas = TaquillaEntregas.sinEntregarPrimero(ordenes)
        guard modelo.soloFuncion, let titulo = funcionDelFiltro else { return ordenadas }
        return TaquillaEntregas.deLaFuncion(ordenadas, titulo: titulo)
    }

    private func listaDeOrdenes(_ ordenes: [TaquillaOrden]) -> some View {
        let visibles = ordenesVisibles(ordenes)
        return VStack(alignment: .leading, spacing: 12) {
            filtroDeFuncion
            Text(textoOrdenes(visibles.count))
                .font(Tipografia.texto(17, .semibold))
                .foregroundStyle(piel.tintaSuave)
            if visibles.isEmpty {
                // «Ver todas» ya está en el filtro de arriba: no se repite el botón aquí.
                TaquillaMensaje(
                    icono: "tray",
                    titulo: "Ninguna orden de esta función",
                    detalle: "Hay \(textoOrdenes(ordenes.count)) de otras funciones. Toca «Ver todas», arriba, para verlas."
                )
            } else {
                // TQ3-08: solo la primera orden por entregar lleva el botón principal (ámbar); las demás, secundario.
                let primeraPorEntregar: String? = visibles.first(where: { (o: TaquillaOrden) in
                    o.textoDeEntrega(usuarioId: modelo.usuarioId) == nil
                })?.id
                ForEach(visibles) { orden in
                    tarjetaOrden(orden, principal: orden.id == primeraPorEntregar)
                }
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier(TaquillaIds.entregarResultados)
    }

    /// El filtro de función (TQ5-07): arriba dice CUÁL está puesto («Mostrando solo: Función de hoy» o «Mostrando todas las
    /// funciones») y abajo, aparte y con borde, el botón que lo cambia («Ver todas» / «Solo esta»). Antes la etiqueta de
    /// estado y la acción iban pegadas y no se sabía si el filtro ya estaba puesto. Por omisión se ven las órdenes de la
    /// función que se está vendiendo.
    @ViewBuilder
    private var filtroDeFuncion: some View {
        if let titulo = funcionDelFiltro {
            VStack(alignment: .leading, spacing: 10) {
                HStack(alignment: .top, spacing: 10) {
                    Image(systemName: modelo.soloFuncion ? "line.3.horizontal.decrease.circle.fill" : "list.bullet.circle.fill")
                        .font(.system(size: 22, weight: .semibold))
                        .foregroundStyle(piel.acento)
                        .accessibilityHidden(true)
                    Text(TaquillaTextos.estadoDelFiltro(soloFuncion: modelo.soloFuncion, titulo: titulo))
                        .font(Tipografia.texto(17, .semibold))
                        .foregroundStyle(piel.tinta)
                        .fixedSize(horizontal: false, vertical: true)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                .accessibilityElement(children: .combine)
                BotonSecundario(
                    titulo: TaquillaTextos.accionDelFiltro(soloFuncion: modelo.soloFuncion),
                    alto: Alto.toque,
                    tamano: 17
                ) {
                    modelo.soloFuncion.toggle()
                }
                .accessibilityIdentifier(TaquillaIds.entregarFiltro)
            }
            .tarjeta(piel, relleno: 12)
        }
    }

    private func tarjetaOrden(_ orden: TaquillaOrden, principal: Bool) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            EtiquetaValorBT(espacio: 8) {
                Text(orden.comprador)
                    .font(Tipografia.texto(21, .bold))
                    .foregroundStyle(piel.tinta)
                    .fixedSize(horizontal: false, vertical: true)
            } valor: {
                if !orden.folio.isEmpty {
                    // TQ5-08: monoespaciado, sin guion bajo y en bloques de 4 (se lee en voz alta).
                    Text(TaquillaFolio.legible(orden.folio))
                        .font(Tipografia.codigo(17))
                        .foregroundStyle(piel.tintaSuave)
                        // Nunca se corta con «…»: si no cabe en un renglón, baja entre bloques de 4.
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityLabel("Folio " + TaquillaFolio.paraVoz(orden.folio))
                }
            }
            if !orden.funcion.isEmpty {
                Text(orden.funcion)
                    .font(Tipografia.texto(17, .semibold))
                    .foregroundStyle(piel.tinta)
            }
            // TQ3-10, TQ3-11: las partes van en un renglón o una por renglón, sin «·» colgado al final.
            if orden.inicioFuncion != nil {
                TaquillaLineaDePartes(texto: Formato.fechaHora(orden.inicioFuncion))
            }
            TaquillaLineaDePartes(
                texto: TaquillaTextos.unir([textoBoletos(orden.boletos.count), Formato.moneda(orden.total)])
            )
            // El resumen de lugares solo se pone cuando la lista de abajo no los muestra todos (más de 6): si no, el
            // mismo lugar salía dos veces en la tarjeta.
            if orden.boletos.count > 6 {
                Text(TaquillaEntregas.resumenDeBoletos(orden.boletos))
                    .font(Tipografia.texto(17, .semibold))
                    .foregroundStyle(piel.tinta)
            }
            boletos(orden)
            if let texto = orden.textoDeEntrega(usuarioId: modelo.usuarioId) {
                BannerAviso(texto: texto, tipo: .exito, tamano: 17)
                    .accessibilityIdentifier(TaquillaIds.entregarHecho)
            } else {
                // TQ6-11: el botón es de ancho completo también en iPad (antes ocupaba ≈ 70 % de la tarjeta).
                if principal {
                    BotonPrincipal(titulo: "Entregar boletos", icono: "shippingbox.fill", alto: 64, tamano: 19) {
                        modelo.pedirEntrega(orden)
                    }
                    .frame(maxWidth: .infinity)
                    .accessibilityIdentifier(TaquillaIds.botonEntregar(orden.id))
                } else {
                    BotonSecundario(titulo: "Entregar boletos", icono: "shippingbox.fill", alto: 64, tamano: 19) {
                        modelo.pedirEntrega(orden)
                    }
                    .frame(maxWidth: .infinity)
                    .accessibilityIdentifier(TaquillaIds.botonEntregar(orden.id))
                }
            }
        }
        .tarjeta(piel)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier(TaquillaIds.orden(orden.id))
    }

    @ViewBuilder
    private func boletos(_ orden: TaquillaOrden) -> some View {
        let visibles = Array(orden.boletos.prefix(6))
        if !visibles.isEmpty {
            VStack(alignment: .leading, spacing: 4) {
                ForEach(visibles.indices, id: \.self) { i in
                    let boleto = visibles[i]
                    Text(lineaDeBoleto(boleto))
                        .font(Tipografia.texto(17))
                        .foregroundStyle(piel.tintaSuave)
                }
                if orden.boletos.count > visibles.count {
                    Text("y \(orden.boletos.count - visibles.count) más")
                        .font(Tipografia.texto(17))
                        .foregroundStyle(piel.tintaSuave)
                }
            }
        }
    }

    private func textoBoletos(_ cantidad: Int) -> String {
        return cantidad == 1 ? "1 boleto" : "\(cantidad) boletos"
    }

    /// El lugar como se dice en voz alta («Platea · fila A · asiento 1»), sin el código interno del boleto (TQ3-08).
    private func lineaDeBoleto(_ boleto: TaquillaBoleto) -> String {
        if boleto.esGeneral { return "Entrada general" }
        return TaquillaEntregas.lugarLegible(boleto.lugar)
    }

    // MARK: Confirmación

    @ViewBuilder
    private var hojaEntrega: some View {
        if let orden = modelo.paraEntregar {
            TaquillaEntregaHoja(modelo: modelo, orden: orden)
                .taquillaHoja(piel)
        } else {
            Color.clear
        }
    }
}

/// Confirmación antes de entregar: nombre, función y cuántos boletos se van.
@MainActor
struct TaquillaEntregaHoja: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    @Environment(\.horizontalSizeClass) private var claseHorizontal
    let modelo: TaquillaEntregarModelo
    let orden: TaquillaOrden

    /// TQ4-10: con letra grande o en un iPad la hoja va a pantalla casi completa; en media hoja la tarjeta del folio
    /// quedaba tapada por el botón «Entregar». Un teléfono con letra normal puede quedarse en media hoja.
    private var detentes: Set<PresentationDetent> {
        let grande: Bool = TaquillaMostrador.hojaDeEntregaGrande(
            letraGrande: Adaptable.esLetraGrande(tamanoLetra),
            anchoRegular: claseHorizontal == .regular
        )
        if grande { return [.large] }
        return [.medium, .large]
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                Text("ENTREGAR BOLETOS")
                    .font(Tipografia.titulo(32))
                    .foregroundStyle(piel.tinta)
                    .accessibilityAddTraits(.isHeader)
                VStack(alignment: .leading, spacing: 6) {
                    Text(orden.comprador)
                        .font(Tipografia.texto(24, .bold))
                        .foregroundStyle(piel.tinta)
                    if !orden.funcion.isEmpty {
                        Text(orden.funcion)
                            .font(Tipografia.texto(19, .semibold))
                            .foregroundStyle(piel.tinta)
                    }
                    Text(orden.boletos.count == 1 ? "1 boleto" : "\(orden.boletos.count) boletos")
                        .font(Tipografia.cifra(40))
                        .foregroundStyle(piel.acento)
                    if !orden.folio.isEmpty {
                        // TQ5-08: «Folio» y el código en bloques de 4, monoespaciado y sin guion bajo.
                        Text("Folio " + TaquillaFolio.legible(orden.folio))
                            .font(Tipografia.codigo(19))
                            .foregroundStyle(piel.tintaSuave)
                            .fixedSize(horizontal: false, vertical: true)
                            .accessibilityLabel("Folio " + TaquillaFolio.paraVoz(orden.folio))
                    }
                }
                .tarjeta(piel)
                if let error = modelo.errorEntrega {
                    BannerAviso(texto: error, tipo: .error, tamano: 17)
                }
            }
            .padding(16)
            .columnaCentrada()
            .accessibilityElement(children: .contain)
            .accessibilityIdentifier(TaquillaIds.entregarConfirmacion)
        }
        .background(piel.fondo.ignoresSafeArea())
        .safeAreaInset(edge: .bottom, spacing: 0) {
            // TQ4-10: en iPad (ancho regular) «Entregar» y «Cancelar» van en una sola fila: la barra mide la mitad y la línea del
            // folio queda completa sobre ella.
            TaquillaBarraInferior(enFilaApaisado: true, enFila: claseHorizontal == .regular) {
                BotonPrincipal(
                    titulo: "Entregar",
                    icono: "checkmark.circle.fill",
                    cargando: modelo.entregando != nil,
                    alto: 64,
                    tamano: 19
                ) {
                    Task { await modelo.confirmarEntrega() }
                }
                .frame(maxWidth: claseHorizontal == .regular ? CGFloat.infinity : TaquillaMostrador.anchoBoton)
                .accessibilityIdentifier(TaquillaIds.entregarConfirmar)
                // TQ5-06: «Cancelar» es siempre un botón con borde y zona táctil visible (antes, texto suelto).
                BotonSecundario(titulo: "Cancelar", alto: Alto.boton, tamano: 17) {
                    modelo.cancelarEntrega()
                }
                .frame(maxWidth: claseHorizontal == .regular ? CGFloat.infinity : TaquillaMostrador.anchoBoton)
                .disabled(modelo.entregando != nil)
                .accessibilityIdentifier(TaquillaIds.entregarCancelar)
            }
        }
        .presentationDetents(detentes)
        .presentationDragIndicator(.visible)
        // TQ4-10: en iPad la hoja era un formSheet flotante de alto fijo que no crecía con su contenido: la línea «Folio CI ORD 0023»
        // quedaba cortada bajo Entregar/Cancelar. Con `.page` (iOS 18) ocupa la pantalla como las hojas de dinero y el folio sale entero.
        .taquillaHojaAlta()
        .interactiveDismissDisabled(modelo.entregando != nil)
    }
}
