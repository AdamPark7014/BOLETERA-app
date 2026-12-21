import SwiftUI

/// Entregar: busca la orden (escribiendo o con la cámara) y entrega los boletos con un toque y una confirmación.
///
/// Jerarquía v2 (jerarquía móvil, §4.12): el campo de 56 pt manda, con el cursor ya puesto; la cámara a su derecha para
/// el QR de la orden o del boleto; la búsqueda es mientras se escribe. Cada orden es una tarjeta con quién es, qué función y
/// cuántos boletos (sin dinero) y UN botón principal de 56 pt, «Entregar boletos»; «Reenviar boletos» (o «Dar boleto» si no
/// hay correo) queda aparte, en tono neutro. El oro es solo para la acción principal.
///
/// Identificadores de accesibilidad estables (`TaquillaIds`, `TaquillaEntregarIds`): el buscador, «Buscar» (la lupa), la
/// cámara, la lista de resultados, cada orden (`taquilla.entregar.orden.<id>`), su botón «Entregar boletos»
/// (`taquilla.entregar.entregar.<id>`), su «Reenviar boletos» (`taquilla.entregar.reenviar.<id>`) y la confirmación
/// (`taquilla.entregar.confirmacion`, `.confirmar` y `.cancelar`). Con ellos el capturador arma el recorrido completo.
@MainActor
struct TaquillaEntregarView: View {
    @Environment(\.piel) private var piel
    @Environment(\.verticalSizeClass) private var claseVertical
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    let caja: TaquillaCaja
    let modelo: TaquillaEntregarModelo
    /// Título de la función que se está vendiendo; con él se ofrece el filtro «Solo esta función».
    var tituloFuncion: String? = nil

    /// Se tocó «Buscar» (la lupa) o Intro con menos de 2 letras: el campo lo dice.
    @State private var faltaTexto = false
    @State private var mostrandoEscaner = false
    /// T4: la orden a la que se le dan o reenvían los boletos (abre «Dar el boleto»).
    @State private var paraDar: TaquillaBoletoParaDar?
    @FocusState private var campoEnfocado: Bool

    /// De pie (una columna), teléfono acostado (dos paneles de 320 pt a la izquierda) y mostrador de iPad (TQ3-12: a la
    /// izquierda el buscador, a la derecha la lista de órdenes).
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
            }
            .background(piel.fondo.ignoresSafeArea())
            // TQ3-07: lo que se desplaza no pasa por debajo del reloj sin un fondo que lo tape.
            .scrimBarraEstado()
            .degradadoDeEntrada()
            .toolbar(.hidden, for: .navigationBar)
        }
        .sheet(isPresented: confirmando) { hojaEntrega }
        .fullScreenCover(isPresented: $mostrandoEscaner) { escaner }
        // T4: «Reenviar boletos» / «Dar boleto» abre la hoja de dar el boleto de esta orden.
        .hojaDarBoleto($paraDar, servicio: caja.servicio, terminalId: caja.terminal?.id)
        .onChange(of: modelo.consulta) { (_: String, _: String) in
            faltaTexto = false
            modelo.consultaCambio()
        }
        .task { await enfocarAlAbrir() }
        // Sin escribir nada: lo que falta entregar de las próximas funciones (servidor nuevo); con uno anterior queda el buscador.
        .task { await modelo.cargarPorEntregar() }
    }

    /// El cursor ya está en el campo al abrir (lo más común en el mostrador es escribir o escanear). No con el teléfono
    /// acostado (el teclado se come la pantalla), ni con VoiceOver (mueve el foco solo), ni si ya hay algo escrito.
    private func enfocarAlAbrir() async {
        try? await Task.sleep(nanoseconds: 400_000_000)
        if claseVertical == .compact { return }
        if UIAccessibility.isVoiceOverRunning { return }
        if !modelo.consulta.isEmpty || mostrandoEscaner || modelo.paraEntregar != nil { return }
        campoEnfocado = true
    }

    @ViewBuilder
    private func cuerpo(_ modo: Acomodo, ancho: CGFloat) -> some View {
        switch modo {
        case .columna:
            enColumna(ancho: ancho)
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
    private func enColumna(ancho: CGFloat) -> some View {
        ScrollView {
            VStack(spacing: BtEspacio.s4) {
                TaquillaCabecera(
                    titulo: "Entregar",
                    subtitulo: "Busca la orden y entrega los boletos",
                    sinSenal: caja.sinSenal,
                    abiertaDesde: caja.turno?.inicio
                )
                buscador(angosto: ancho < 380)
                resultados
            }
            // El mismo ancho máximo y la misma x de título que Vender, Corte y Perfil (TQ-09).
            .taquillaColumna()
        }
        .scrollDismissesKeyboard(.interactively)
        .refreshable { await modelo.actualizar() }
    }

    /// Dos paneles: a la izquierda la cabecera y el buscador; a la derecha los resultados. En el teléfono acostado antes
    /// quedaban debajo del pliegue; en el iPad la columna única dejaba la mitad de la pantalla vacía (TQ3-12).
    /// `resultadosMax`: lo que mide como máximo la lista (en el iPad no pasa de 640 pt: una orden no es una tabla).
    private func dosPaneles(anchoBusqueda: CGFloat, resultadosMax: CGFloat) -> some View {
        HStack(alignment: .top, spacing: 0) {
            // TQ4-13: al abrirse el teclado (acostado) el panel baja hasta el buscador: no queda tapado.
            ScrollViewReader { (proxy: ScrollViewProxy) in
                ScrollView {
                    VStack(spacing: BtEspacio.s4) {
                        TaquillaCabecera(
                            titulo: "Entregar",
                            subtitulo: "Busca la orden y entrega los boletos",
                            sinSenal: caja.sinSenal,
                            compacta: claseVertical == .compact,
                            abiertaDesde: caja.turno?.inicio
                        )
                        buscador(angosto: true)
                        TaquillaMarcaDeFin()
                    }
                    .padding(BtEspacio.margen)
                }
                .scrollDismissesKeyboard(.interactively)
                .desplazaAlAbrirElTeclado(proxy)
            }
            .frame(width: anchoBusqueda)
            Rectangle().fill(piel.bt.hairline).frame(width: 1)
            ScrollView {
                resultados
                    .padding(BtEspacio.margen)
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

    /// El campo (56 pt) con la lupa a la izquierda y la cámara a su derecha. Con letra grande la cámara baja a su propio
    /// renglón, con texto, para que ni el campo ni el botón queden angostos. `angosto`: panel de 320 pt (iPad, teléfono
    /// acostado) o pantalla chica: el ejemplo del campo se acorta para que no se corte.
    private func buscador(angosto: Bool) -> some View {
        let c: BtColores = piel.bt
        let letraGrande: Bool = Adaptable.esLetraGrande(tamanoLetra)
        return VStack(alignment: .leading, spacing: BtEspacio.s2) {
            if letraGrande {
                VStack(spacing: BtEspacio.s2) {
                    campoDeBusqueda(c, angosto: angosto, conCamara: false)
                    botonDeCamara(c, conTexto: true)
                }
            } else {
                campoDeBusqueda(c, angosto: angosto, conCamara: true)
            }
            // Solo después de teclear algo: con el campo vacío no hay nada que corregir.
            if faltaTexto && !modelo.consulta.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                HStack(alignment: .top, spacing: BtEspacio.s2) {
                    IconoBT("ph_warning_circle", tam: BtTamano.iconoFila, relleno: true)
                        .foregroundStyle(c.danger)
                    Text("Escribe al menos 2 letras o números.")
                        .v4Rol(BtLetra.bodyStrong)
                        .foregroundStyle(c.danger)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .accessibilityElement(children: .combine)
            }
            if let aviso = modelo.avisoDeEscaneo {
                TaquillaEntregarAviso(texto: aviso, tipo: .aviso)
                    .accessibilityIdentifier(TaquillaEntregarIds.avisoEscaneo)
            }
        }
    }

    private func campoDeBusqueda(_ c: BtColores, angosto: Bool, conCamara: Bool) -> some View {
        let enlace = Binding<String>(
            get: { modelo.consulta },
            set: { nuevo in modelo.consulta = nuevo }
        )
        let forma = Capsule(style: .continuous)
        let v4: V4Colores = piel.v4
        let ejemplo: String = angosto ? "Folio o nombre" : "Folio, nombre o correo"
        return HStack(spacing: 0) {
            // «Buscar»: la lupa lanza la búsqueda ya, sin esperar la pausa (también sirve para refrescar el mismo texto).
            Button {
                buscarYa()
            } label: {
                IconoBT("ph_magnifying_glass", tam: BtTamano.iconoAccion)
                    .foregroundStyle(c.text2)
                    .frame(width: BtTamano.tactilMinimo, height: BtTamano.campo)
                    .contentShape(Rectangle())
            }
            .buttonStyle(EstiloPresionado())
            .accessibilityLabel("Buscar")
            .accessibilityIdentifier(TaquillaIds.entregarBuscar)

            TextField("", text: enlace, prompt: Text(ejemplo).foregroundStyle(piel.marcadorCampo))
                .focused($campoEnfocado)
                .font(V4Taq.texto(18))
                .foregroundStyle(c.text1)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled(true)
                .submitLabel(.search)
                .onSubmit { buscarYa() }
                .frame(maxWidth: .infinity, minHeight: BtTamano.campo, alignment: .leading)
                .accessibilityLabel("Folio, nombre o correo de la orden")
                .accessibilityIdentifier(TaquillaIds.entregarBuscador)

            if modelo.buscando {
                ProgressView()
                    .controlSize(.small)
                    .tint(c.text2)
                    .padding(.trailing, BtEspacio.s3)
                    .accessibilityLabel("Buscando")
            }
            if !modelo.consulta.isEmpty {
                Button {
                    modelo.limpiar()
                    faltaTexto = false
                    campoEnfocado = true
                } label: {
                    IconoBT("ph_x_circle", tam: BtTamano.iconoAccion, relleno: true)
                        .foregroundStyle(c.text2)
                        .frame(width: BtTamano.tactilMinimo, height: BtTamano.campo)
                        .contentShape(Rectangle())
                }
                .buttonStyle(EstiloPresionado())
                .accessibilityLabel("Borrar búsqueda")
                .accessibilityIdentifier(TaquillaEntregarIds.limpiar)
            }
            if conCamara {
                botonDeCamara(c, conTexto: false)
                    .padding(.trailing, 6)
            }
        }
        .background { forma.fill(v4.card).v4Sombra(1, radio: 28, v4) }
        .overlay(forma.strokeBorder(campoEnfocado ? v4.ink : v4.line, lineWidth: campoEnfocado ? 2 : 1))
        .contentShape(forma)
        .onTapGesture { campoEnfocado = true }
    }

    /// La cámara (T9): neutra, no es la acción principal. Con letra grande lleva su texto.
    private func botonDeCamara(_ c: BtColores, conTexto: Bool) -> some View {
        let forma = Capsule(style: .continuous)
        return Button {
            campoEnfocado = false
            mostrandoEscaner = true
        } label: {
            HStack(spacing: BtEspacio.s2) {
                IconoBT("ph_scan", tam: BtTamano.iconoAccion)
                if conTexto {
                    Text("Escanear código").v4Rol(BtLetra.bodyStrong)
                }
            }
            .foregroundStyle(c.text1)
            .padding(.horizontal, conTexto ? BtEspacio.s4 : 0)
            .frame(
                minWidth: conTexto ? BtTamano.campo : 44,
                maxWidth: conTexto ? CGFloat.infinity : 44,
                minHeight: conTexto ? BtTamano.campo : 44
            )
            .background(piel.v4.bg2, in: forma)
            .contentShape(forma)
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityLabel("Escanear código de la orden")
        .accessibilityHint("Abre la cámara para leer el QR de la orden o del boleto")
        .accessibilityIdentifier(TaquillaEntregarIds.escanear)
    }

    private var escaner: some View {
        TaquillaEntregarEscaner { (leido: String) in
            mostrandoEscaner = false
            Task { await modelo.aplicarEscaneo(leido) }
        }
        .taquillaHoja(piel)
    }

    private func buscarYa() {
        if !modelo.puedeBuscar {
            // Con el campo vacío solo se pone el cursor: el aviso de «al menos 2 letras» es para quien ya tecleó una.
            faltaTexto = !modelo.consulta.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            campoEnfocado = true
            return
        }
        faltaTexto = false
        Task { await modelo.buscarYa() }
    }

    // MARK: Resultados

    @ViewBuilder
    private var resultados: some View {
        let c: BtColores = piel.bt
        switch modelo.estado {
        case .inicial:
            TaquillaEntregarEstado(
                icono: "ph_magnifying_glass",
                titulo: "Busca una orden",
                detalle: "Escribe el folio, el nombre o el correo de quien compró, o escanea su código con la cámara."
            )
        case .cargando:
            VStack(spacing: BtEspacio.s3) {
                ProgressView().controlSize(.large).tint(c.text2)
                Text("Buscando…")
                    .v4Rol(BtLetra.body)
                    .foregroundStyle(c.text2)
            }
            .frame(maxWidth: .infinity, minHeight: 180)
            .accessibilityElement(children: .combine)
        case .fallo(let mensaje, let sinSenal):
            errorDeBusqueda(mensaje: mensaje, sinSenal: sinSenal)
                .accessibilityElement(children: .contain)
                .accessibilityIdentifier(TaquillaIds.entregarError)
        case .listo(let ordenes):
            if ordenes.isEmpty && modelo.esPorEntregar {
                TaquillaEntregarEstado(
                    icono: "ph_tray",
                    titulo: "No hay boletos por entregar",
                    detalle: "Cuando haya compras por entregar aparecen aquí. También puedes buscar una orden por folio, nombre o correo."
                )
                .accessibilityElement(children: .contain)
                .accessibilityIdentifier("taquilla.entregar.sin-pendientes")
            } else if ordenes.isEmpty {
                TaquillaEntregarEstado(
                    icono: "ph_tray",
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

    /// El error de la búsqueda, con su salida: sin señal y fallo del servidor piden «Reintentar»; sin permiso (403) no,
    /// porque repetir no lo arregla.
    @ViewBuilder
    private func errorDeBusqueda(mensaje: String, sinSenal: Bool) -> some View {
        if modelo.sinPermiso {
            TaquillaEntregarEstado(
                icono: "ph_lock",
                titulo: "Sin permiso",
                detalle: mensaje,
                tono: .aviso
            )
        } else {
            TaquillaEntregarEstado(
                icono: sinSenal ? "ph_wifi_slash" : "ph_warning",
                titulo: sinSenal ? "Sin señal" : "No se pudo buscar",
                detalle: mensaje,
                tono: sinSenal ? .aviso : .peligro,
                accionTitulo: "Reintentar",
                accion: { buscarYa() }
            )
        }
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
        // «Por entregar» (sin escribir nada) trae las próximas funciones de la organización: no se recorta a la función que se
        // vende, igual que en la taquilla web. El filtro «Solo esta función» es de las búsquedas.
        let porEntregar: Bool = modelo.esPorEntregar
        let visibles: [TaquillaOrden] = porEntregar
            ? TaquillaEntregas.sinEntregarPrimero(ordenes) : ordenesVisibles(ordenes)
        let c: BtColores = piel.bt
        return VStack(alignment: .leading, spacing: BtEspacio.s3) {
            if !porEntregar { filtroDeFuncion(c) }
            Text(porEntregar
                ? TaquillaEntregarReglas.textoPorEntregar(visibles.count)
                : TaquillaEntregarReglas.textoOrdenes(visibles.count))
                .font(V4Taq.titulo(22))
                .tracking(-0.3)
                .foregroundStyle(c.text1)
                .padding(.top, BtEspacio.s1)
            if visibles.isEmpty {
                // «Ver todas» ya está en el filtro de arriba: no se repite el botón aquí.
                TaquillaEntregarEstado(
                    icono: "ph_tray",
                    titulo: "Ninguna orden de esta función",
                    detalle: "Hay \(TaquillaEntregarReglas.textoOrdenes(ordenes.count)) de otras funciones. Toca «Ver todas», arriba, para verlas."
                )
            } else {
                // TQ3-08: solo la primera orden por entregar lleva el botón principal (oro); las demás, secundario.
                let primeraPorEntregar: String? = visibles.first(where: { (o: TaquillaOrden) -> Bool in
                    o.textoDeEntrega(usuarioId: modelo.usuarioId) == nil
                })?.id
                ForEach(visibles) { (orden: TaquillaOrden) in
                    tarjetaOrden(orden, principal: orden.id == primeraPorEntregar)
                }
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier(TaquillaIds.entregarResultados)
    }

    /// El filtro de función (TQ5-07): dice CUÁL está puesto («Mostrando solo: Función de hoy» o «Mostrando todas las
    /// funciones») y, aparte y con borde, el botón que lo cambia («Ver todas» / «Solo esta»). Por omisión se ven las
    /// órdenes de la función que se está vendiendo. En un renglón si cabe; si no, uno debajo del otro.
    @ViewBuilder
    private func filtroDeFuncion(_ c: BtColores) -> some View {
        if funcionDelFiltro != nil {
            // «Esta función | Todas»: dice cuál está puesto (maqueta 53). Para VoiceOver y las pruebas las dos opciones siguen
            // llamándose «Solo esta» y «Ver todas», como el botón de antes.
            V4TaqSegmentos(
                titulos: ["Esta función", "Todas"],
                etiquetas: ["Solo esta", "Ver todas"],
                seleccion: modelo.soloFuncion ? 0 : 1
            ) { (i: Int) in
                modelo.soloFuncion = (i == 0)
            }
            .accessibilityElement(children: .contain)
            .accessibilityIdentifier(TaquillaIds.entregarFiltro)
        }
    }

    // MARK: Tarjeta de una orden

    private func tarjetaOrden(_ orden: TaquillaOrden, principal: Bool) -> some View {
        let c: BtColores = piel.bt
        let entrega: String? = orden.textoDeEntrega(usuarioId: modelo.usuarioId).map { (t: String) -> String in V4Hora.a24(t) }
        let lugares: [String] = TaquillaEntregarReglas.lugares(orden)
        let tieneCorreo: Bool = TaquillaEntregarReglas.tieneCorreoDeVerdad(orden)
        var partes: [String] = []
        if orden.inicioFuncion != nil { partes.append(V4TaqFormato.fechaHora(orden.inicioFuncion)) }
        partes.append(TaquillaEntregarReglas.resumenDeBoletos(orden))
        return VStack(alignment: .leading, spacing: BtEspacio.s3) {
            // Quién: avatar con iniciales, el nombre manda; el folio, debajo, en bloques de 4 (se lee en voz alta, TQ5-08); a la
            // derecha, lo que pagó.
            HStack(alignment: .center, spacing: BtEspacio.s3) {
                V4TaqAvatar(nombre: orden.comprador)
                VStack(alignment: .leading, spacing: BtEspacio.s1) {
                    Text(orden.comprador)
                        .font(V4Taq.nombre(19))
                        .foregroundStyle(c.text1)
                        .fixedSize(horizontal: false, vertical: true)
                    if !orden.folio.isEmpty {
                        Text(TaquillaFolio.legible(orden.folio))
                            .font(V4Taq.codigo(15))
                            .foregroundStyle(c.text2)
                            // Nunca se corta con «…»: si no cabe en un renglón, baja entre bloques de 4.
                            .fixedSize(horizontal: false, vertical: true)
                            .accessibilityLabel("Folio " + TaquillaFolio.paraVoz(orden.folio))
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                if orden.total > 0 {
                    Text(Formato.moneda(orden.total))
                        .font(V4Taq.cifra(19))
                        .foregroundStyle(c.text1)
                        .fixedSize(horizontal: true, vertical: false)
                        .accessibilityLabel("Total " + Formato.moneda(orden.total))
                }
            }
            // Qué: la función, cuándo y cuántos boletos.
            VStack(alignment: .leading, spacing: BtEspacio.s2) {
                if !orden.funcion.isEmpty {
                    Text(orden.funcion)
                        .v4Rol(BtLetra.bodyStrong)
                        .foregroundStyle(c.text1)
                        .fixedSize(horizontal: false, vertical: true)
                }
                TaquillaEntregarPartes(partes: partes)
                if !lugares.isEmpty {
                    ForEach(lugares.indices, id: \.self) { (i: Int) in
                        Text(lugares[i])
                            .v4Rol(BtLetra.body)
                            .foregroundStyle(c.text2)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
            }
            if let entrega {
                TaquillaEntregarAviso(texto: entrega, tipo: .exito)
                    .accessibilityIdentifier(TaquillaIds.entregarHecho)
                // Ya entregada: lo que queda es reenviar, y entonces sí va a lo ancho.
                botonReenviar(orden, tieneCorreo: tieneCorreo, compacto: false)
            } else {
                // «Entregar boletos» y, a su lado, «Reenviar» como un botón cuadrado de solo ícono: la tarjeta pasa de 300 a
                // unos 240 pt y caben tres órdenes por pantalla (capturas iPhone, ronda 1). Con letra grande, uno bajo el otro.
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: BtEspacio.s2) {
                        botonEntregar(orden, principal: principal)
                        botonReenviar(orden, tieneCorreo: tieneCorreo, compacto: true)
                    }
                    VStack(spacing: BtEspacio.s2) {
                        botonEntregar(orden, principal: principal)
                        botonReenviar(orden, tieneCorreo: tieneCorreo, compacto: false)
                    }
                }
            }
        }
        // v4 (maqueta 53): cada orden es una tarjeta con sombra suave; el botón principal sigue siendo uno solo.
        .taqTarjeta(piel, relleno: BtEspacio.s4)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier(TaquillaIds.orden(orden.id))
    }

    /// TQ6-11: el botón es de ancho completo también en iPad. Un solo principal por pantalla (TQ3-08).
    private func botonEntregar(_ orden: TaquillaOrden, principal: Bool) -> some View {
        TaquillaEntregarBoton(
            titulo: "Entregar boletos",
            icono: "ph_package",
            tipo: principal ? .principal : .secundario
        ) {
            modelo.pedirEntrega(orden)
        }
        .accessibilityIdentifier(TaquillaIds.botonEntregar(orden.id))
    }

    /// T4: dar o reenviar los boletos. Neutro: no compite con «Entregar boletos». `compacto`: cuadrado de solo ícono (el título
    /// queda como etiqueta de accesibilidad).
    @ViewBuilder
    private func botonReenviar(_ orden: TaquillaOrden, tieneCorreo: Bool, compacto: Bool) -> some View {
        let titulo: String = TaquillaEntregarReglas.tituloDeReenvio(orden)
        let icono: String = tieneCorreo ? "ph_envelope_simple" : "ph_export"
        if compacto {
            Button {
                paraDar = TaquillaEntregarReglas.datosParaDar(orden)
            } label: {
                IconoBT(icono, tam: BtTamano.iconoFila + 2)
            }
            .frame(width: BtTamano.campo, height: BtTamano.campo)
            .background(Circle().fill(piel.v4.bg2))
            .contentShape(Circle())
            .buttonStyle(V4EstiloPulsado())
            .accessibilityLabel(titulo)
            .accessibilityIdentifier(TaquillaEntregarIds.reenviar(orden.id))
        } else {
            TaquillaEntregarBoton(titulo: titulo, icono: icono, tipo: .tonal) {
                paraDar = TaquillaEntregarReglas.datosParaDar(orden)
            }
            .accessibilityIdentifier(TaquillaEntregarIds.reenviar(orden.id))
        }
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

// MARK: Identificadores nuevos

/// Identificadores de lo que trae Entregar v2 (los de siempre siguen en `TaquillaIds`).
enum TaquillaEntregarIds {
    static let escanear = "taquilla.entregar.escanear"
    static let limpiar = "taquilla.entregar.limpiar"
    static let avisoEscaneo = "taquilla.entregar.aviso-escaneo"
    static let escaner = "taquilla.entregar.escaner"
    static let escanerCerrar = "taquilla.entregar.escaner.cerrar"
    static let escanerEscribir = "taquilla.entregar.escaner.escribir"

    static let prefijoReenviar = "taquilla.entregar.reenviar."

    /// El botón «Reenviar boletos» / «Dar boleto» de esa orden.
    static func reenviar(_ id: String) -> String { return prefijoReenviar + id }
}

// MARK: Piezas de Entregar

/// Botón de pastilla de Entregar (sistema v4): 56 pt de alto por omisión. Principal = tinta con letra champaña; secundario =
/// tarjeta con filo; tonal = hueco `bg2`. La etiqueta de accesibilidad es el título, tal cual.
@MainActor
struct TaquillaEntregarBoton: View {
    @Environment(\.piel) private var piel
    @Environment(\.isEnabled) private var habilitado

    let titulo: String
    var icono: String? = nil
    var tipo: BtBotonTipo = .principal
    var alto: CGFloat = BtTamano.campo
    var cargando: Bool = false
    var accion: () -> Void

    @State private var toques = 0

    private var estiloV4: V4EstiloBoton {
        switch tipo {
        case .principal: return .principal
        case .secundario: return .secundario
        case .tonal: return .tonal
        case .destructivo: return .peligro
        }
    }

    var body: some View {
        Button {
            if cargando { return }
            toques += 1
            accion()
        } label: {
            HStack(spacing: BtEspacio.s2) {
                if cargando {
                    ProgressView()
                }
                Text(titulo)
                    .lineLimit(2)
                    .multilineTextAlignment(.center)
                    .minimumScaleFactor(0.85)
            }
            // Aire arriba y abajo para cuando el texto baja a dos renglones (letra grande).
            .padding(.vertical, BtEspacio.s1)
        }
        .buttonStyle(V4EstiloDeBoton(estilo: estiloV4, alto: max(alto, 56), ancho: true))
        .sensoryFeedback(.impact(weight: .light), trigger: toques)
        .accessibilityLabel(titulo)
    }
}

/// Un aviso corto de Entregar: glifo de estado y texto sobre el lavado suave del tono (maqueta 67).
@MainActor
struct TaquillaEntregarAviso: View {
    enum Tipo { case exito, aviso, error, info }

    @Environment(\.piel) private var piel
    let texto: String
    var tipo: Tipo = .info
    /// Glifo Phosphor v4 propio (por ejemplo la credencial del aviso de identificación); sin él, el del tono.
    var glifo: String? = nil

    var body: some View {
        let c: V4Colores = piel.v4
        let par: (letra: Color, fondo: Color) = colores(c)
        HStack(alignment: .top, spacing: V4Espacio.s3) {
            V4Glifo(glifo ?? glifoDelTono, .relleno, tam: 26)
                .foregroundStyle(par.letra)
            Text(texto)
                .font(V4Taq.texto(17, .medium))
                .foregroundStyle(c.tx)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(V4Espacio.s4)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(par.fondo, in: RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous))
        .accessibilityElement(children: .combine)
    }

    private var glifoDelTono: String {
        switch tipo {
        case .exito: return "check-circle"
        case .aviso: return "warning"
        case .error: return "warning-octagon"
        case .info: return "info"
        }
    }

    private func colores(_ c: V4Colores) -> (letra: Color, fondo: Color) {
        switch tipo {
        case .exito: return (c.ok, c.okBg)
        case .aviso: return (c.warn, c.warnBg)
        case .error: return (c.bad, c.badBg)
        case .info: return (c.info, c.infoBg)
        }
    }
}

/// Un estado de pantalla de Entregar (instrucción, vacío, error, sin señal, sin permiso). El ícono es neutro: el oro es
/// solo para la acción principal. Los textos son estáticos y sueltos (no se juntan en uno) para que se lean y se busquen.
@MainActor
struct TaquillaEntregarEstado: View {
    enum Tono { case neutro, aviso, peligro }

    @Environment(\.piel) private var piel
    let icono: String
    let titulo: String
    var detalle: String? = nil
    var tono: Tono = .neutro
    var accionTitulo: String? = nil
    var accion: (() -> Void)? = nil

    var body: some View {
        let c: BtColores = piel.bt
        VStack(spacing: BtEspacio.s3) {
            IconoBT(icono, tam: BtTamano.iconoVacio)
                .foregroundStyle(colorDelIcono(c))
                .frame(width: 88, height: 88)
                .background(Circle().fill(piel.v4.bg2))
            Text(titulo)
                .v4Rol(BtLetra.headline)
                .foregroundStyle(c.text1)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
            if let detalle {
                Text(detalle)
                    .v4Rol(BtLetra.body)
                    .foregroundStyle(c.text2)
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if let accionTitulo, let accion {
                TaquillaEntregarBoton(titulo: accionTitulo, icono: "ph_arrow_clockwise", tipo: .secundario, accion: accion)
                    .frame(maxWidth: 320)
                    .padding(.top, BtEspacio.s1)
            }
        }
        .padding(.horizontal, BtEspacio.s5)
        .padding(.vertical, BtEspacio.s7)
        .frame(maxWidth: .infinity)
    }

    private func colorDelIcono(_ c: BtColores) -> Color {
        switch tono {
        case .neutro: return c.text2
        case .aviso: return c.warn
        case .peligro: return c.danger
        }
    }
}

/// Partes de una línea («sáb 27 feb · 21:00» y «2 boletos»): en una caja `bg2` con la fecha a la izquierda y lo demás a la derecha
/// si caben; si no, una por renglón. Nunca un «·» colgado al final (TQ3-10, TQ3-11).
@MainActor
struct TaquillaEntregarPartes: View {
    @Environment(\.piel) private var piel
    let partes: [String]

    var body: some View {
        let c: V4Colores = piel.v4
        let limpias: [String] = partes.filter { (p: String) -> Bool in
            !p.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        }
        let ultima: String = limpias.last ?? ""
        let primera: String = limpias.first ?? ""
        Group {
            if limpias.count >= 2 {
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: V4Espacio.s3) {
                        Text(primera)
                            .font(V4Taq.texto(16))
                            .foregroundStyle(c.tx2)
                            .fixedSize(horizontal: true, vertical: false)
                        Spacer(minLength: V4Espacio.s2)
                        Text(ultima)
                            .font(V4Taq.texto(16, .semibold))
                            .foregroundStyle(c.tx)
                            .fixedSize(horizontal: true, vertical: false)
                    }
                    VStack(alignment: .leading, spacing: V4Espacio.s1) {
                        ForEach(limpias.indices, id: \.self) { (i: Int) in
                            Text(limpias[i])
                                .font(V4Taq.texto(16, i == limpias.count - 1 ? .semibold : .regular))
                                .foregroundStyle(i == limpias.count - 1 ? c.tx : c.tx2)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                    }
                }
            } else {
                Text(TaquillaTextos.unir(limpias))
                    .font(V4Taq.texto(16))
                    .foregroundStyle(c.tx2)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .padding(.horizontal, V4Espacio.s4)
        .padding(.vertical, V4Espacio.s3)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(c.bg2, in: RoundedRectangle(cornerRadius: V4Radio.sm, style: .continuous))
    }
}

// MARK: Confirmación de la entrega

/// Confirmación antes de entregar: nombre, función y cuántos boletos se van. La usan Entregar y la pantalla de «Cobrado».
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
        let c: BtColores = piel.bt
        let lugares: [String] = TaquillaEntregarReglas.lugares(orden)
        ScrollView {
            VStack(alignment: .leading, spacing: BtEspacio.s4) {
                // Maqueta 67: la pregunta es el título; después, quién es y qué se entrega.
                Text("¿Entregar estos boletos?")
                    .font(V4Taq.titulo(30))
                    .tracking(-0.8)
                    .foregroundStyle(c.text1)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityAddTraits(.isHeader)
                    .accessibilityIdentifier("taquilla.entregar.confirmar-titulo")
                HStack(alignment: .top, spacing: BtEspacio.s3) {
                    V4TaqAvatar(nombre: orden.comprador)
                    VStack(alignment: .leading, spacing: BtEspacio.s1) {
                        Text(orden.comprador)
                            .font(V4Taq.nombre(20))
                            .foregroundStyle(c.text1)
                            .fixedSize(horizontal: false, vertical: true)
                        if !orden.folio.isEmpty {
                            // TQ5-08: el código en bloques de 4, sin guion bajo.
                            Text(TaquillaFolio.legible(orden.folio))
                                .font(V4Taq.codigo(15))
                                .foregroundStyle(c.text2)
                                .fixedSize(horizontal: false, vertical: true)
                                .accessibilityLabel("Folio " + TaquillaFolio.paraVoz(orden.folio))
                        }
                        if !orden.funcion.isEmpty {
                            Text(orden.funcion)
                                .font(V4Taq.texto(16, .medium))
                                .foregroundStyle(c.text2)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                        Text(TaquillaEntregarReglas.textoBoletos(orden.boletos.count))
                            .font(V4Taq.texto(18, .semibold))
                            .foregroundStyle(c.text1)
                            .padding(.top, BtEspacio.s1)
                        ForEach(lugares.indices, id: \.self) { (i: Int) in
                            Text(lugares[i])
                                .font(V4Taq.texto(16))
                                .foregroundStyle(c.text2)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
                .taqTarjeta(piel, relleno: BtEspacio.s4)
                .accessibilityElement(children: .combine)
                TaquillaEntregarAviso(
                    texto: "Pide una identificación o el correo con el que compró antes de entregar.",
                    tipo: .aviso,
                    glifo: "identification-card"
                )
                if let error = modelo.errorEntrega {
                    TaquillaEntregarAviso(texto: error, tipo: .error)
                }
            }
            .padding(BtEspacio.margen)
            .columnaCentrada()
            .accessibilityElement(children: .contain)
            .accessibilityIdentifier(TaquillaIds.entregarConfirmacion)
        }
        .background(piel.fondo.ignoresSafeArea())
        .safeAreaInset(edge: .bottom, spacing: 0) {
            // TQ4-10: en iPad (ancho regular) los dos botones van en una sola fila: la barra mide la mitad y el contenido queda
            // completo sobre ella.
            TaquillaBarraInferior(enFilaApaisado: true, enFila: claseHorizontal == .regular) {
                TaquillaEntregarBoton(
                    titulo: "Sí, entregar",
                    tipo: .principal,
                    alto: BtTamano.botonQuiosco,
                    cargando: modelo.entregando != nil
                ) {
                    Task { await modelo.confirmarEntrega() }
                }
                .frame(maxWidth: claseHorizontal == .regular ? CGFloat.infinity : TaquillaMostrador.anchoBoton)
                .accessibilityIdentifier(TaquillaIds.entregarConfirmar)
                // «Cancelar» es texto en las maquetas, pero con zona táctil de 56 pt (TQ5-06).
                V4Boton(titulo: "Cancelar", estilo: .texto, alto: 56) {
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
