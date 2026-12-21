import SwiftUI

/// Corte: cuánto efectivo debe haber en la caja, cómo va el turno y el cierre.
/// Se actualiza solo cada 30 segundos mientras la pantalla está a la vista, y al jalar hacia abajo.
///
/// Corte v2 (jerarquía móvil, §4.11): 1º «Efectivo que debe haber en caja», en blanco y grande (es un dato, no un éxito);
/// 2º el desglose como lista, sin tarjeta; 3º «Retirar efectivo» y las últimas ventas. «Cerrar caja» es una acción final y
/// NEUTRA (fondo oscuro, nunca verde ni el oro de acción) fija abajo. Con ventas sin enviar (T5) una tarjeta arriba lo dice,
/// ofrece «Enviar ahora» y el cierre queda apagado con su porqué a la vista. Cada venta reciente trae un menú discreto
/// «Reenviar boleto» (T4) y «Anular venta» (T3, con el PIN del gerente).
@MainActor
struct TaquillaCorteView: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    let caja: TaquillaCaja
    let modelo: TaquillaCorteModelo

    @State private var mostrarRetiro = false
    /// T3: la venta que se va a anular (la hoja pide el PIN del gerente).
    @State private var ventaParaAnular: TaquillaVentaParaAnular?
    /// T4: la venta cuyo boleto se reenvía.
    @State private var boletoParaDar: TaquillaBoletoParaDar?
    /// La venta cuyas acciones se están viendo. Salen en una hoja de acciones al pie, no en un menú que se abre encima de la fila
    /// y tapa lo que se quiere leer (capturas iPhone, ronda 1).
    @State private var ventaConAcciones: TaquillaVentaReciente?
    /// Aparte de la venta: al cerrarse la hoja la venta se queda, y el título no parpadea a «Esta venta».
    @State private var accionesVisibles = false

    /// Cambia cuando cambia la cuenta o el turno: el ciclo de refresco vuelve a empezar.
    private var claveTarea: String {
        let sesion: String = caja.turno?.sessionId ?? ""
        return "\(caja.generacion)|" + sesion
    }

    /// TQ3-12: en un iPad (700 pt o más de ancho libre y sin letra grande) el corte va en dos paneles: a la izquierda el
    /// efectivo que debe haber y el dinero del turno; a la derecha «Retirar efectivo» y las últimas ventas.
    private func dosPaneles(ancho: CGFloat) -> Bool {
        return TaquillaMostrador.dosPaneles(ancho: ancho, letraGrande: Adaptable.esLetraGrande(tamanoLetra))
    }

    var body: some View {
        NavigationStack {
            GeometryReader { (geo: GeometryProxy) in
                let dos: Bool = dosPaneles(ancho: geo.size.width)
                ScrollView {
                    VStack(spacing: BtEspacio.s4) {
                        TaquillaCabecera(titulo: "Corte", subtitulo: caja.subtitulo, sinSenal: caja.sinSenal)
                        contenido(dosPaneles: dos)
                    }
                    // La misma x de título que Vender, Entregar y Perfil (TQ-09); 1040 pt en dos paneles.
                    .taquillaColumna(maximo: TaquillaMostrador.anchoDeColumna(dosPaneles: dos))
                }
                .refreshable { await modelo.cargar() }
                .safeAreaInset(edge: .bottom, spacing: 0) { barraCerrar(dosPaneles: dos) }
            }
            .background(piel.fondo.ignoresSafeArea())
            // TQ3-07: lo que se desplaza no pasa por debajo del reloj sin un fondo que lo tape.
            .scrimBarraEstado()
            // TQ5-10: un degradado corto de entrada, sin el corte duro bajo el reloj.
            .degradadoDeEntrada()
            .toolbar(.hidden, for: .navigationBar)
        }
        .task(id: claveTarea) { await refrescar() }
        // Cerrar la caja y retirar efectivo se hacen contando dinero con el teclado: pantalla completa, sin fondo gris detrás.
        .fullScreenCover(item: cierrePedido, onDismiss: { modelo.descartarCierre() }) { (base: TaquillaBaseCierre) in
            hojaCierre(base)
        }
        .fullScreenCover(isPresented: $mostrarRetiro) { hojaRetiro }
        // T3: tras anular, el corte se vuelve a pedir (la venta anulada ya no cuenta ni aparece).
        .hojaAnularVenta(
            $ventaParaAnular,
            servicio: caja.servicio,
            sessionId: caja.turno?.sessionId
        ) { (_: TaquillaAnulada) in
            Task { await modelo.cargar() }
        }
        // T4: reenviar el boleto de una venta del turno.
        .hojaDarBoleto($boletoParaDar, servicio: caja.servicio, terminalId: caja.terminal?.id)
        .confirmationDialog(
            TaquillaCorteV2.tituloDeAcciones(ventaConAcciones, hora: ventaConAcciones.map { (v: TaquillaVentaReciente) -> String in Formato.hora(iso: v.creada) }),
            isPresented: $accionesVisibles,
            titleVisibility: .visible,
            presenting: ventaConAcciones
        ) { (venta: TaquillaVentaReciente) in
            Button(TaquillaCorteV2.textoReenviar) { boletoParaDar = TaquillaCorteV2.paraDar(venta) }
            Button(TaquillaCorteV2.textoAnular, role: .destructive) { ventaParaAnular = TaquillaCorteV2.paraAnular(venta) }
            Button("Cancelar", role: .cancel) {}
        }
        // «Cerrar ese turno y abrir uno nuevo» (hoja de turno retomado) deja el cierre listo al llegar aquí.
        .onChange(of: caja.cierreRetomadoPendiente, initial: true) { _, pendiente in
            if pendiente { abrirCierreDeTurnoRetomado() }
        }
    }

    /// Abre la hoja de cierre; si el corte todavía no cargó, lo carga primero.
    private func abrirCierreDeTurnoRetomado() {
        caja.cierreRetomadoAtendido()
        Task {
            if modelo.estado.valor == nil { await modelo.cargar() }
            guard let resumen = modelo.estado.valor else { return }
            empezarCierre(con: resumen)
        }
    }

    /// La hoja de cierre se presenta CON su base (el efectivo que debe haber y el umbral del PIN) tomada del mismo resumen
    /// que Corte tiene a la vista: no hay un valor aparte que pueda estar sin cargar (TQ3-03). Con ventas sin enviar no se
    /// abre: el aviso de la barra de abajo dice por qué.
    private func empezarCierre(con resumen: TaquillaResumen) {
        if !TaquillaCorteV2.puedeCerrar(pendientes: caja.pendientesSinSenal) { return }
        modelo.empezarCierre(con: resumen)
    }

    private var cierrePedido: Binding<TaquillaBaseCierre?> {
        return Binding<TaquillaBaseCierre?>(
            get: { modelo.baseCierre },
            set: { nuevo in
                if nuevo == nil { modelo.descartarCierre() }
            }
        )
    }

    private func refrescar() async {
        if !caja.abierta { return }
        await modelo.cargar()
        while !Task.isCancelled {
            try? await Task.sleep(nanoseconds: 30_000_000_000)
            if Task.isCancelled { break }
            if !caja.abierta { break }
            await modelo.cargar()
        }
    }

    // MARK: Contenido

    @ViewBuilder
    private func contenido(dosPaneles: Bool) -> some View {
        // TQ6-01: los cobros de tarjeta que pasaron en la terminal y no tienen venta, hasta que se resuelvan.
        if !caja.incidentes.isEmpty {
            TaquillaIncidentesCorte(incidentes: caja.incidentes) { (id: String) in
                caja.resolverIncidente(id: id)
            }
        }
        if caja.abierta {
            // T5: lo vendido sin señal, arriba de todo: es lo primero que hay que resolver.
            if !caja.cola.estaVacia {
                tarjetaSinEnviar
            }
            if let aviso = modelo.avisoRefresco {
                BannerAviso(texto: aviso + " Se muestran los datos de la última vez.", tipo: .aviso, tamano: 17)
            }
            switch modelo.estado {
            case .inicial, .cargando:
                esqueletoDelCorte
            case .fallo(let mensaje, let sinSenal):
                estadoDeFallo(mensaje: mensaje, sinSenal: sinSenal)
            case .listo(let resumen):
                resumenDelTurno(resumen, dosPaneles: dosPaneles)
            }
        } else {
            cajaCerrada
        }
    }

    /// Cargando: la forma de lo que va a llegar (la cifra, el desglose y el pie), no una rueda sola.
    private var esqueletoDelCorte: some View {
        VStack(alignment: .leading, spacing: BtEspacio.s5) {
            Esqueleto(ancho: 220, alto: 18, radio: 8)
            Esqueleto(ancho: 280, alto: 56, radio: 12)
            VStack(spacing: BtEspacio.s3) {
                Esqueleto(alto: 20, radio: 8)
                Esqueleto(alto: 20, radio: 8)
                Esqueleto(alto: 20, radio: 8)
                Esqueleto(alto: 20, radio: 8)
            }
            Esqueleto(alto: BtTamano.botonQuiosco, radio: BtRadio.pill)
        }
        .padding(.top, BtEspacio.s3)
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Cargando el corte")
    }

    /// Sin señal, error o sin permiso (403): cada uno con su palabra. Solo los dos primeros se reintentan.
    @ViewBuilder
    private func estadoDeFallo(mensaje: String, sinSenal: Bool) -> some View {
        let colores: BtColores = piel.bt
        let sinPermiso: Bool = modelo.sinPermiso
        let icono: String = sinPermiso ? "ph_lock" : (sinSenal ? "ph_wifi_slash" : "ph_warning")
        let titulo: String = sinPermiso ? TaquillaCorteV2.tituloSinPermiso : (sinSenal ? "Sin señal" : "No se pudo cargar")
        VStack(spacing: BtEspacio.s3) {
            IconoBT(icono, tam: BtTamano.iconoVacio)
                .foregroundStyle(sinPermiso || sinSenal ? colores.warn : colores.danger)
            Text(titulo)
                .btRol(BtLetra.headline)
                .foregroundStyle(colores.text1)
                .multilineTextAlignment(.center)
                .accessibilityAddTraits(.isHeader)
            Text(mensaje)
                .btRol(BtLetra.body)
                .foregroundStyle(colores.text2)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
            if !sinPermiso {
                BotonBT(
                    titulo: "Reintentar", estilo: .secundario, icono: "ph_arrow_clockwise",
                    alto: BtTamano.botonQuiosco, tamano: 19
                ) {
                    Task { await modelo.cargar() }
                }
                .accessibilityIdentifier("taquilla.corte.reintentar")
                .padding(.top, BtEspacio.s2)
            }
        }
        .padding(.horizontal, BtEspacio.s5)
        .padding(.vertical, BtEspacio.s7)
        .frame(maxWidth: .infinity)
    }

    private var cajaCerrada: some View {
        let colores: BtColores = piel.bt
        return VStack(spacing: BtEspacio.s5) {
            VStack(spacing: BtEspacio.s3) {
                IconoBT("ph_lock", tam: BtTamano.iconoVacio)
                    .foregroundStyle(colores.text2)
                Text("Caja cerrada")
                    .btRol(BtLetra.headline)
                    .foregroundStyle(colores.text1)
                    .multilineTextAlignment(.center)
                    .accessibilityAddTraits(.isHeader)
                Text("Abre la caja para vender y ver el corte del turno.")
                    .btRol(BtLetra.body)
                    .foregroundStyle(colores.text2)
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
                BotonBT(
                    titulo: "Abrir caja", estilo: .primario, icono: "ph_lock_open",
                    alto: BtTamano.botonQuiosco, tamano: 19
                ) {
                    caja.pedirApertura = true
                }
                .padding(.top, BtEspacio.s2)
            }
            .padding(.horizontal, BtEspacio.s5)
            .padding(.vertical, BtEspacio.s7)
            .frame(maxWidth: .infinity)
            if let ultimo = modelo.ultimoCierre {
                VStack(alignment: .leading, spacing: BtEspacio.s2) {
                    Text("Último corte")
                        .btRol(BtLetra.subhead)
                        .foregroundStyle(colores.text1)
                        .accessibilityAddTraits(.isHeader)
                    TaquillaReporteCierre(cierre: ultimo)
                }
            }
        }
    }

    // MARK: Ventas sin enviar (T5)

    /// «3 ventas sin enviar · $450.00»: lo vendido sin señal que el servidor todavía no tiene. «Enviar ahora» las manda; las
    /// que el servidor rechazó salen con su motivo, «Reintentar» y el aviso para el supervisor. Mientras haya alguna no se
    /// puede cerrar la caja.
    private var tarjetaSinEnviar: some View {
        let colores: BtColores = piel.bt
        let rechazadas: [TaquillaVentaEnCola] = caja.rechazadasSinSenal
        let errores: [String] = rechazadas.compactMap { (v: TaquillaVentaEnCola) -> String? in v.error }
        let porEnviar: Int = max(0, caja.pendientesSinSenal - rechazadas.count)
        let forma = RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous)
        return VStack(alignment: .leading, spacing: BtEspacio.s3) {
            HStack(alignment: .top, spacing: BtEspacio.s3) {
                IconoBT("ph_cloud_slash", tam: 24)
                    .foregroundStyle(colores.warn)
                VStack(alignment: .leading, spacing: BtEspacio.s1) {
                    Text(TaquillaCorteV2.titularSinEnviar(cantidad: caja.pendientesSinSenal, total: caja.totalSinEnviar))
                        .btRol(BtLetra.bodyStrong)
                        .foregroundStyle(colores.text1)
                        .fixedSize(horizontal: false, vertical: true)
                    Text(TaquillaCorteV2.ayudaSinEnviar(hayRechazadas: !rechazadas.isEmpty))
                        .btRol(BtLetra.body)
                        .foregroundStyle(colores.text2)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            ForEach(rechazadas) { (venta: TaquillaVentaEnCola) in
                filaRechazada(venta, colores: colores)
            }
            if let nota = TaquillaCorteV2.notaParaSupervisor(errores: errores) {
                Text(nota)
                    .btRol(BtLetra.bodyStrong)
                    .foregroundStyle(colores.text1)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if porEnviar > 0 {
                BotonBT(
                    titulo: caja.sincronizando ? "Enviando…" : "Enviar ahora",
                    estilo: .secundario, icono: "ph_cloud_arrow_up", cargando: caja.sincronizando,
                    alto: BtTamano.botonQuiosco, tamano: 19
                ) {
                    Task { await caja.sincronizarCola() }
                }
                .accessibilityIdentifier("taquilla.corte.enviar-ahora")
            }
            if !rechazadas.isEmpty {
                BotonBT(
                    titulo: caja.sincronizando ? "Enviando…" : "Reintentar",
                    estilo: .secundario, icono: "ph_arrow_clockwise", cargando: caja.sincronizando,
                    alto: BtTamano.botonQuiosco, tamano: 19
                ) {
                    Task { await caja.sincronizarCola(reintentarRechazadas: true) }
                }
                .accessibilityIdentifier("taquilla.corte.reintentar-rechazadas")
            }
        }
        .padding(BtEspacio.s4)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(colores.warnWash, in: forma)
        .overlay(forma.stroke(colores.warn.opacity(0.55), lineWidth: 1))
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("taquilla.corte.sin-enviar")
    }

    private func filaRechazada(_ venta: TaquillaVentaEnCola, colores: BtColores) -> some View {
        VStack(alignment: .leading, spacing: BtEspacio.s1) {
            Text(TaquillaCorteV2.lineaDeVentaEnCola(venta))
                .btRol(BtLetra.bodyStrong)
                .foregroundStyle(colores.text1)
                .fixedSize(horizontal: false, vertical: true)
            if let error = venta.error {
                HStack(alignment: .top, spacing: BtEspacio.s2) {
                    IconoBT("ph_warning_circle", tam: 20)
                        .foregroundStyle(colores.danger)
                    Text(error)
                        .btRol(BtLetra.body)
                        .foregroundStyle(colores.text1)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
        }
        .padding(.top, BtEspacio.s1)
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
    }

    // MARK: Resumen

    /// De pie: todo en una columna (lo del dinero, «Retirar efectivo» y las últimas ventas). En un iPad: dos paneles.
    @ViewBuilder
    private func resumenDelTurno(_ r: TaquillaResumen, dosPaneles: Bool) -> some View {
        if dosPaneles {
            HStack(alignment: .top, spacing: BtEspacio.s6) {
                panelDelDinero(r)
                    .frame(maxWidth: .infinity, alignment: .topLeading)
                panelDeAcciones(r, dosPaneles: true)
                    .frame(maxWidth: .infinity, alignment: .topLeading)
            }
        } else {
            VStack(alignment: .leading, spacing: BtEspacio.s6) {
                panelDelDinero(r)
                panelDeAcciones(r, dosPaneles: false)
            }
        }
    }

    /// Lo que ya se juntó: el efectivo que debe haber (el dato), su desglose, los conteos y el aviso de turno largo.
    private func panelDelDinero(_ r: TaquillaResumen) -> some View {
        let colores: BtColores = piel.bt
        return VStack(alignment: .leading, spacing: BtEspacio.s5) {
            VStack(alignment: .leading, spacing: BtEspacio.s1) {
                Text("Efectivo que debe haber en caja")
                    .btRol(BtLetra.bodyStrong)
                    .foregroundStyle(colores.text2)
                    .fixedSize(horizontal: false, vertical: true)
                // La cifra es un dato, no un éxito: blanca (tinta), nunca verde ni dorada.
                Text(Formato.moneda(r.efectivoEsperado))
                    .btCifra(BtLetra.moneyXL)
                    .foregroundStyle(colores.text1)
                    .lineLimit(1)
                    .minimumScaleFactor(0.5)
                Text("Fondo más ventas en efectivo, menos retiros.")
                    .btRol(BtLetra.body)
                    .foregroundStyle(colores.text2)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityElement(children: .combine)

            desgloseDelDinero(r, colores: colores)

            // El turno, en un solo renglón: desde cuándo, cuántas ventas y cortesías (un conteo no se lee como dinero).
            conteosDelTurno(r)

            if TaquillaTurno.demasiadoLargo(r.inicio ?? caja.inicioDelTurno) {
                BannerAviso(
                    texto: "Este turno lleva más de \(TaquillaTurno.horasTurnoLargo) horas abierto. Conviene cerrarlo y empezar uno nuevo.",
                    tipo: .aviso,
                    tamano: 17
                )
            }
        }
    }

    /// Fondo, ventas en efectivo y retiros (lo que arma la cifra de arriba); aparte, tarjeta y el total vendido. Lista simple:
    /// etiqueta a la izquierda, monto tabular a la derecha, sin tarjeta contenedora.
    private func desgloseDelDinero(_ r: TaquillaResumen, colores: BtColores) -> some View {
        VStack(alignment: .leading, spacing: BtEspacio.s3) {
            filaDeDinero("Fondo inicial", Formato.moneda(r.fondo), colores: colores)
            filaDeDinero("Ventas en efectivo", Formato.moneda(r.efectivo), colores: colores)
            if r.retiros > 0.004 {
                filaDeDinero("Retiros", "−" + Formato.moneda(r.retiros), colores: colores)
            }
            Rectangle()
                .fill(colores.hairline)
                .frame(height: 1)
                .accessibilityHidden(true)
            filaDeDinero("Ventas con tarjeta", Formato.moneda(r.tarjeta), colores: colores)
            filaDeDinero("Total vendido", Formato.moneda(r.ventaTotal), colores: colores, fuerte: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func filaDeDinero(_ titulo: String, _ valor: String, colores: BtColores, fuerte: Bool = false) -> some View {
        EtiquetaValorBT(espacio: BtEspacio.s3) {
            Text(titulo)
                .btRol(fuerte ? BtLetra.bodyStrong : BtLetra.body)
                .foregroundStyle(fuerte ? colores.text1 : colores.text2)
                .fixedSize(horizontal: false, vertical: true)
        } valor: {
            Text(valor)
                .btCifra(fuerte ? BtLetra.headline : BtLetra.bodyStrong)
                .foregroundStyle(colores.text1)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
        }
        .accessibilityElement(children: .combine)
    }

    private func conteosDelTurno(_ r: TaquillaResumen) -> some View {
        var partes: [String] = []
        if r.inicio != nil || caja.inicioDelTurno != nil {
            partes.append(TaquillaTextos.desdeCuando(inicio: r.inicio ?? caja.inicioDelTurno))
        }
        partes.append(TaquillaTextos.conteoVentas(r.transacciones))
        partes.append(TaquillaTextos.conteoCortesias(r.cortesias))
        return TaquillaLineaDePartes(texto: TaquillaTextos.unir(partes), tamano: 16)
    }

    /// Lo que se hace con la caja: «Retirar efectivo» (de 420 pt como máximo en un iPad) y las últimas ventas.
    private func panelDeAcciones(_ r: TaquillaResumen, dosPaneles: Bool) -> some View {
        VStack(alignment: .leading, spacing: BtEspacio.s6) {
            // TQ3-11: con letra grande el texto baja a dos renglones y necesita más alto para no tocar el borde.
            // Tonal (relleno suave, sin contorno gris), como el resto de los botones secundarios de la taquilla.
            TaquillaEntregarBoton(
                // TQ3-11: «Retirar efectivo» cabe en un renglón con letra grande; «de la caja» sobraba.
                titulo: "Retirar efectivo",
                icono: "ph_download_simple",
                tipo: .tonal,
                alto: Adaptable.esLetraGrande(tamanoLetra) ? 88 : BtTamano.botonQuiosco
            ) {
                modelo.empezarRetiro()
                mostrarRetiro = true
            }
            .accessibilityIdentifier("taquilla.corte.retirar")
            // El texto visible es corto; VoiceOver y el capturador siguen leyendo el nombre completo.
            .accessibilityLabel("Retirar efectivo de la caja")
            .frame(maxWidth: dosPaneles ? TaquillaMostrador.anchoBoton : CGFloat.infinity)

            recientes(r.recientes)
        }
    }

    // MARK: Últimas ventas

    private func recientes(_ ventas: [TaquillaVentaReciente]) -> some View {
        let colores: BtColores = piel.bt
        return VStack(alignment: .leading, spacing: BtEspacio.s2) {
            Text("Últimas ventas")
                .btRol(BtLetra.subhead)
                .foregroundStyle(colores.text1)
                .accessibilityAddTraits(.isHeader)
            if ventas.isEmpty {
                sinVentas(colores)
            } else {
                VStack(spacing: 0) {
                    ForEach(ventas) { (venta: TaquillaVentaReciente) in
                        filaVenta(venta, colores: colores)
                        if venta.id != ventas.last?.id {
                            Rectangle()
                                .fill(colores.hairline)
                                .frame(height: 1)
                                .accessibilityHidden(true)
                        }
                    }
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    /// Vacío: todavía no se cobra nada en este turno.
    private func sinVentas(_ colores: BtColores) -> some View {
        HStack(alignment: .top, spacing: BtEspacio.s3) {
            IconoBT("ph_receipt", tam: 28)
                .foregroundStyle(colores.text2)
            VStack(alignment: .leading, spacing: BtEspacio.s1) {
                Text(TaquillaCorteV2.tituloSinVentas)
                    .btRol(BtLetra.bodyStrong)
                    .foregroundStyle(colores.text1)
                Text(TaquillaCorteV2.detalleSinVentas)
                    .btRol(BtLetra.body)
                    .foregroundStyle(colores.text2)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .padding(.vertical, BtEspacio.s3)
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
    }

    private func filaVenta(_ venta: TaquillaVentaReciente, colores: BtColores) -> some View {
        HStack(alignment: .center, spacing: BtEspacio.s2) {
            HStack(alignment: .firstTextBaseline, spacing: BtEspacio.s3) {
                VStack(alignment: .leading, spacing: BtEspacio.s1) {
                    Text(venta.funcion.isEmpty ? "Venta" : venta.funcion)
                        .btRol(BtLetra.bodyStrong)
                        .foregroundStyle(colores.text1)
                        .lineLimit(2)
                    // TQ3-11: «1:25 p. m. · 1 boleto · Efectivo» en un renglón o una parte por renglón; sin «·» colgado.
                    TaquillaLineaDePartes(texto: detalle(de: venta), tamano: 16)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                Text(Formato.moneda(venta.total))
                    .btCifra(BtLetra.subhead)
                    .foregroundStyle(colores.text1)
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
            }
            .accessibilityElement(children: .combine)
            menuDeVenta(venta, colores: colores)
        }
        .padding(.vertical, BtEspacio.s2)
        .frame(minHeight: BtTamano.fila)
    }

    /// Lo que se puede hacer con una venta del turno, sin cargar la fila con botones: tres puntos de 56 pt que abren una hoja de
    /// acciones al pie. «Reenviar boleto» (T4) y, aparte y en rojo, «Anular venta» (T3: la hoja pide el PIN del gerente).
    private func menuDeVenta(_ venta: TaquillaVentaReciente, colores: BtColores) -> some View {
        Button {
            ventaConAcciones = venta
            accionesVisibles = true
        } label: {
            IconoBT("ph_dots_three_vertical", tam: 24)
                .foregroundStyle(colores.text2)
                .frame(width: 56, height: 56)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Acciones de la venta " + venta.folio)
        .accessibilityIdentifier("taquilla.corte.venta.acciones." + venta.id)
    }

    private func detalle(de venta: TaquillaVentaReciente) -> String {
        var partes: [String] = []
        let hora = Formato.hora(iso: venta.creada)
        if !hora.isEmpty { partes.append(hora) }
        if venta.boletos > 0 { partes.append(venta.boletos == 1 ? "1 boleto" : "\(venta.boletos) boletos") }
        if let metodo = venta.etiquetaMetodo { partes.append(metodo) }
        if let referencia = caja.almacen.referencia(orderId: venta.id) { partes.append("ref. " + referencia) }
        return TaquillaTextos.unir(partes)
    }

    // MARK: Cerrar

    /// «Cerrar caja»: acción final y NEUTRA (superficie oscura, letra clara; nunca verde ni el oro de acción), del ancho de la
    /// columna. En un iPad mide 420 pt como máximo y queda pegado a la izquierda, bajo «Efectivo que debe haber en caja»; de
    /// pie es del ancho de la columna. Con ventas sin enviar (T5) queda apagado y, justo encima, dice por qué: nunca se apaga
    /// en silencio.
    @ViewBuilder
    private func barraCerrar(dosPaneles: Bool) -> some View {
        if caja.abierta, let resumen = modelo.estado.valor {
            let columna: CGFloat = TaquillaMostrador.anchoDeColumna(dosPaneles: dosPaneles) - 2 * Esp.margen
            let ancho: CGFloat = dosPaneles ? TaquillaMostrador.anchoBoton : columna
            let pendientes: Int = caja.pendientesSinSenal
            let colores: BtColores = piel.bt
            TaquillaBarraInferior {
                VStack(alignment: .leading, spacing: BtEspacio.s2) {
                    if let aviso = TaquillaCorteV2.avisoNoCerrar(pendientes: pendientes) {
                        HStack(alignment: .top, spacing: BtEspacio.s2) {
                            IconoBT("ph_warning_circle", tam: 20)
                                .foregroundStyle(colores.warn)
                            Text(aviso)
                                .btRol(BtLetra.body)
                                .foregroundStyle(colores.text1)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                        .accessibilityElement(children: .combine)
                        .accessibilityIdentifier("taquilla.corte.no-cerrar")
                    }
                    TaquillaBotonNeutro(titulo: "Cerrar caja", icono: "ph_lock") {
                        empezarCierre(con: resumen)
                    }
                    .disabled(!TaquillaCorteV2.puedeCerrar(pendientes: pendientes))
                    .accessibilityIdentifier("taquilla.corte.cerrar-caja")
                }
                .frame(maxWidth: ancho)
                .frame(maxWidth: columna, alignment: .leading)
                .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
    }

    private func hojaCierre(_ base: TaquillaBaseCierre) -> some View {
        TaquillaCierreHoja(modelo: modelo, base: base)
            .taquillaHoja(piel)
    }

    private var hojaRetiro: some View {
        TaquillaRetiroHoja(modelo: modelo)
            .taquillaHoja(piel)
    }
}

// MARK: Piezas del Corte v2

extension Text {
    /// Un rol de `BtLetra` para una cifra de dinero: dígitos del mismo ancho (tabulares) aunque el rol no los pida, así los
    /// montos de una lista quedan alineados.
    func btCifra(_ rol: BtRolLetra) -> some View {
        self
            .font(rol.font.monospacedDigit())
            .tracking(rol.tracking)
            .lineSpacing(max(0, rol.interlinea - rol.tamano))
    }
}

/// Botón de una acción final y neutra («Cerrar caja»): pastilla clara con letra oscura (ver `TaquillaEstiloNeutro`). No usa el oro (que es de la acción
/// principal de cada pantalla), ni el verde (que dice «bien») ni el rojo (que dice «peligro»). Apagado se ve como contorno
/// con letra apagada, nunca como un relleno gris que parezca roto.
@MainActor
struct TaquillaBotonNeutro: View {
    @Environment(\.piel) private var piel
    @Environment(\.isEnabled) private var habilitado
    let titulo: String
    var icono: String? = nil
    var cargando = false
    var alto: CGFloat = BtTamano.botonQuiosco
    let accion: () -> Void

    var body: some View {
        let colores: BtColores = piel.bt
        Button {
            if cargando { return }
            accion()
        } label: {
            HStack(spacing: BtEspacio.s2) {
                if cargando {
                    // La pastilla es clara (`text1`): el giro va oscuro, no claro sobre claro.
                    ProgressView().tint(colores.canvas)
                } else if let icono {
                    IconoBT(icono, tam: 20)
                }
                Text(titulo)
                    .btRol(BtLetra.bodyStrong)
                    .lineLimit(2)
                    .multilineTextAlignment(.center)
                    .minimumScaleFactor(0.85)
            }
            .padding(.vertical, BtEspacio.s2)
        }
        .buttonStyle(TaquillaEstiloNeutro(colores: colores, habilitado: habilitado || cargando, alto: alto))
        .accessibilityLabel(titulo)
    }
}

/// El estilo de «Cerrar caja»: una pastilla CLARA con letra oscura (la inversa del tema), sin oro, verde ni rojo. Antes era un
/// gris oscuro sobre el fondo oscuro que parecía apagado (capturas iPhone, ronda 1). Apagado sigue siendo solo contorno.
private struct TaquillaEstiloNeutro: ButtonStyle {
    let colores: BtColores
    let habilitado: Bool
    let alto: CGFloat

    func makeBody(configuration: Configuration) -> some View {
        let presionado: Bool = configuration.isPressed
        configuration.label
            .foregroundStyle(habilitado ? colores.canvas : colores.textOff)
            .padding(.horizontal, BtEspacio.s4)
            .frame(maxWidth: .infinity, minHeight: alto)
            .background(habilitado ? colores.text1.opacity(presionado ? 0.82 : 1) : Color.clear, in: Capsule())
            .overlay(Capsule().stroke(habilitado ? Color.clear : colores.line, lineWidth: 1.5))
            .contentShape(Capsule())
            .scaleEffect(presionado ? BtMov.presionEscala : 1)
            .animation(BtMov.standard(BtMov.press), value: presionado)
    }
}

// MARK: Reporte

/// Esperado, contado y diferencia de un corte ya hecho. La diferencia va en verde si cuadra y en ámbar si no (nunca verde
/// cuando hay diferencia).
@MainActor
struct TaquillaReporteCierre: View {
    @Environment(\.piel) private var piel
    let cierre: TaquillaCierre

    private var colorDiferencia: Color {
        let colores: BtColores = piel.bt
        if abs(cierre.diferencia) < 0.005 { return colores.success }
        return colores.warn
    }

    var body: some View {
        let colores: BtColores = piel.bt
        VStack(alignment: .leading, spacing: BtEspacio.s3) {
            TaquillaFilaDato(titulo: "Efectivo esperado", valor: Formato.moneda(cierre.esperado))
            TaquillaFilaDato(titulo: "Efectivo contado", valor: Formato.moneda(cierre.contado))
            EtiquetaValorBT(espacio: BtEspacio.s3) {
                Text(TaquillaCorteLogica.etiqueta(cierre.diferencia))
                    .btRol(BtLetra.bodyStrong)
                    .foregroundStyle(colorDiferencia)
                    .fixedSize(horizontal: false, vertical: true)
            } valor: {
                Text(Formato.moneda(abs(cierre.diferencia)))
                    .btCifra(BtLetra.figure)
                    .foregroundStyle(colorDiferencia)
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
            }
            .accessibilityElement(children: .combine)
            Rectangle()
                .fill(colores.hairline)
                .frame(height: 1)
                .accessibilityHidden(true)
            TaquillaFilaDato(titulo: "Total vendido", valor: Formato.moneda(cierre.ventaTotal))
            TaquillaFilaDato(titulo: "Ventas", valor: Formato.entero(cierre.transacciones))
        }
        // Rediseño 20-12-2026: el reporte del cierre es una lista plana con un filete arriba, no una caja.
        .padding(.vertical, BtEspacio.s3)
        .frame(maxWidth: .infinity, alignment: .leading)
        .overlay(alignment: .top) {
            Rectangle().fill(colores.hairline).frame(height: 1).accessibilityHidden(true)
        }
    }
}

// MARK: Hoja de cierre

/// Cierre de caja: se cuenta el efectivo con el teclado grande y se ve la diferencia al instante.
/// El PIN de gerente solo aparece si la diferencia pasa del umbral del servidor.
///
/// TQ3-02: el teclado completo y el campo del PIN se ven SIN desplazar (reparto de `TaquillaHojaDinero`); «Cancelar» va
/// en el título y abajo queda un solo botón. En horizontal y en iPad el resumen va a la izquierda y el teclado a la derecha.
/// TQ3-03: «Debe haber» sale de `base`, la misma cifra que Corte dibuja («Efectivo que debe haber en caja»): viaja con la
/// hoja y, mientras está abierta, sigue al último resumen. Nunca es un valor aparte que pueda estar sin cargar.
///
/// Corte v2 (§4.11): «Contado» en grande y «Diferencia» EN VIVO debajo: verde con «cuadra», ámbar si no (con un ícono, no
/// solo color); el botón de abajo es neutro y, si hay diferencia, nombra la consecuencia («Cerrar con diferencia de −$20.00»).
@MainActor
struct TaquillaCierreHoja: View {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    let modelo: TaquillaCorteModelo
    /// Lo que se sabía al abrir la hoja; con la hoja abierta manda `modelo.baseCierre`.
    let base: TaquillaBaseCierre

    @State private var contadoTexto = ""
    // El PIN solo vive aquí, en memoria de esta hoja: no se guarda ni se registra en ningún lado.
    @State private var pin = ""
    /// «Contar por billetes y monedas»: piezas de cada denominación; el total pasa solo al efectivo contado.
    @State private var contarPorBilletes = false
    @State private var conteo: [Int: Int] = [:]

    private var vigente: TaquillaBaseCierre {
        return modelo.baseCierre ?? base
    }

    private var esperado: Double {
        return vigente.esperado
    }

    private var umbral: Double {
        return vigente.umbral
    }

    private var contado: Double? {
        return TaquillaDinero.montoDeTexto(contadoTexto)
    }

    private var diferencia: Double {
        guard let c = contado else { return 0 }
        return TaquillaCorteLogica.diferencia(contado: c, esperado: esperado)
    }

    private var tono: TaquillaTonoDiferencia {
        return TaquillaCorteV2.tono(contado: contado, esperado: esperado)
    }

    private var pedirPin: Bool {
        if modelo.pinFallo == .invalido { return true }
        guard let c = contado else { return false }
        return TaquillaCorteLogica.necesitaPin(contado: c, esperado: esperado, umbral: umbral)
    }

    private var puedeEnviar: Bool {
        if modelo.cerrando || contado == nil { return false }
        if pedirPin && pin.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return false }
        return true
    }

    /// Verde SOLO si cuadra; ámbar con cualquier diferencia; sin contar, el gris de apoyo.
    private var colorDiferencia: Color {
        let colores: BtColores = piel.bt
        switch tono {
        case .cuadra: return colores.success
        case .noCuadra: return colores.warn
        case .sinContar: return colores.text2
        }
    }

    var body: some View {
        Group {
            if let reporte = modelo.cierre {
                reporteFinal(reporte)
            } else {
                formulario
            }
        }
        .background(piel.fondo.ignoresSafeArea())
        .presentationDetents([.large])
        .presentationDragIndicator(.visible)
        .taquillaHojaAlta()
        .interactiveDismissDisabled(modelo.cerrando)
        .onChange(of: modelo.pinFallo) { _, nuevo in
            if nuevo == .invalido { pin = "" }
        }
        .onChange(of: modelo.cierre) { _, nuevo in
            if nuevo != nil { pin = "" }
        }
    }

    // MARK: Formulario

    private var formulario: some View {
        TaquillaHojaDinero(
            texto: $contadoTexto,
            tecladoVisible: !contarPorBilletes,
            conCampos: pedirPin && !contarPorBilletes,
            encabezado: { (compacto: Bool) in encabezado(compacto: compacto) },
            campos: { campoPin },
            alterno: { filasDeBilletes }
        )
        .safeAreaInset(edge: .bottom, spacing: 0) { barraCerrar }
    }

    private func encabezado(compacto: Bool) -> some View {
        let colores: BtColores = piel.bt
        return VStack(alignment: .leading, spacing: BtEspacio.s2) {
            TaquillaTituloHoja(
                titulo: "Cerrar caja",
                tamano: compacto ? 28 : 34,
                deshabilitado: modelo.cerrando,
                identificadorTitulo: "taquilla.cerrar-caja.titulo"
            ) {
                cerrar()
            }
            if !compacto {
                Text("Cuenta el efectivo del cajón y escríbelo aquí.")
                    .btRol(BtLetra.body)
                    .foregroundStyle(colores.text2)
                    .fixedSize(horizontal: false, vertical: true)
            }
            // Lo que debe haber: un dato (blanco), en una fila, sin tarjeta.
            EtiquetaValorBT(espacio: BtEspacio.s3) {
                Text("Debe haber")
                    .btRol(BtLetra.bodyStrong)
                    .foregroundStyle(colores.text2)
                    .fixedSize(horizontal: false, vertical: true)
            } valor: {
                Text(Formato.moneda(esperado))
                    .btCifra(BtLetra.subhead)
                    .foregroundStyle(colores.text1)
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
            }
            .accessibilityElement(children: .combine)
            .padding(.vertical, compacto ? BtEspacio.s1 : BtEspacio.s2)
            tarjetaContado(compacto: compacto)
            if let error = modelo.errorCierre {
                BannerAviso(texto: error, tipo: .error, tamano: 17)
            }
            // Contando por billetes la hoja se desplaza: el PIN va aquí arriba, antes de la lista, y no al final.
            if pedirPin && contarPorBilletes {
                campoPin
            }
        }
    }

    /// El efectivo contado (grande), su diferencia en vivo y, a un lado, el cambio entre teclear el total y contar por billetes.
    private func tarjetaContado(compacto: Bool) -> some View {
        let colores: BtColores = piel.bt
        let forma = RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous)
        return VStack(alignment: .leading, spacing: BtEspacio.s1) {
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .center, spacing: BtEspacio.s2) {
                    etiquetaContado
                    Spacer(minLength: BtEspacio.s2)
                    botonConteo
                }
                VStack(alignment: .leading, spacing: 0) {
                    etiquetaContado
                    botonConteo
                }
            }
            Text(TaquillaDinero.montoTecleado(contadoTexto))
                .btCifra(compacto ? BtLetra.money : BtLetra.moneyXL)
                .foregroundStyle(colores.text1)
                .lineLimit(1)
                .minimumScaleFactor(0.6)
            lineaDeDiferencia(compacto: compacto)
        }
        .padding(compacto ? BtEspacio.s3 : BtEspacio.s4)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(fondoDeContado(colores), in: forma)
        .overlay(forma.stroke(bordeDeContado(colores), lineWidth: 1))
    }

    private func fondoDeContado(_ colores: BtColores) -> Color {
        switch tono {
        case .cuadra: return colores.successWash
        case .noCuadra: return colores.warnWash
        case .sinContar: return colores.surface2
        }
    }

    private func bordeDeContado(_ colores: BtColores) -> Color {
        switch tono {
        case .cuadra: return colores.success.opacity(0.55)
        case .noCuadra: return colores.warn.opacity(0.55)
        case .sinContar: return colores.hairline
        }
    }

    private var etiquetaContado: some View {
        Text("Efectivo contado")
            .btRol(BtLetra.bodyStrong)
            .foregroundStyle(piel.bt.text2)
    }

    private var botonConteo: some View {
        BotonTexto(
            titulo: contarPorBilletes ? "Escribir el total" : "Contar billetes",
            color: piel.bt.goldText,
            tamano: 17
        ) {
            alternarConteo()
        }
        .disabled(modelo.cerrando)
    }

    /// «Diferencia» en vivo: ícono, color y palabra («$0.00 · cuadra», «−$20.00 · falta»), para que no dependa solo del color.
    private func lineaDeDiferencia(compacto: Bool) -> some View {
        return HStack(alignment: .center, spacing: BtEspacio.s2) {
            if tono != .sinContar {
                IconoBT(tono == .cuadra ? "ph_check_circle" : "ph_warning_circle", tam: 24, relleno: true)
                    .foregroundStyle(colorDiferencia)
            }
            Text(TaquillaCorteV2.textoDiferencia(contado: contado, esperado: esperado))
                .btCifra(tono == .sinContar ? BtLetra.body : (compacto ? BtLetra.headline : BtLetra.figure))
                .foregroundStyle(colorDiferencia)
                .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("taquilla.corte.diferencia")
    }

    private var campoPin: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("La diferencia pasa de \(Formato.moneda(umbral)): pide el PIN al gerente para cerrar.")
                .btRol(BtLetra.bodyStrong)
                .foregroundStyle(piel.bt.warn)
                .fixedSize(horizontal: false, vertical: true)
            CampoBT(
                titulo: "PIN de gerente",
                texto: $pin,
                marcador: "PIN",
                teclado: .numberPad,
                mayusculas: .never,
                corregir: false,
                error: modelo.pinFallo == .invalido ? "PIN incorrecto." : nil,
                segura: true,
                tamano: 19
            )
        }
    }

    // MARK: Contar por billetes

    private func alternarConteo() {
        contarPorBilletes.toggle()
        if contarPorBilletes {
            // Se empieza de cero: el total sale de las piezas contadas.
            conteo = [:]
            contadoTexto = ""
        }
    }

    private func cambiarPiezas(_ denominacion: Int, _ nuevas: Int) {
        conteo[denominacion] = max(0, nuevas)
        contadoTexto = TaquillaDenominaciones.hayConteo(conteo)
            ? TaquillaDinero.textoDeMonto(TaquillaDenominaciones.total(conteo))
            : ""
    }

    private var filasDeBilletes: some View {
        VStack(spacing: 0) {
            ForEach(TaquillaDenominaciones.todas, id: \.self) { valor in
                HStack(spacing: 12) {
                    Text(TaquillaDinero.billete(Double(valor)))
                        .btCifra(BtLetra.headline)
                        .foregroundStyle(piel.bt.text1)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    TaquillaContador(
                        valor: conteo[valor] ?? 0,
                        minimo: 0,
                        maximo: 9999,
                        lado: 48,
                        tamanoCifra: 26,
                        nombre: "Piezas de \(valor) pesos",
                        espacio: 8,
                        anchoCifra: 56
                    ) { nuevas in
                        cambiarPiezas(valor, nuevas)
                    }
                }
                .padding(.vertical, 6)
                if valor != TaquillaDenominaciones.todas.last {
                    Divider().overlay(piel.borde)
                }
            }
        }
    }

    /// Un solo botón abajo, NEUTRO: «Cerrar caja» (o «Cerrar con diferencia de −$20.00» cuando la hay). «Cancelar» está en el
    /// título. Se enciende solo con la cifra contada.
    private var barraCerrar: some View {
        TaquillaBarraInferior(enFilaApaisado: true) {
            TaquillaBotonNeutro(
                titulo: TaquillaCorteV2.textoBotonCerrar(contado: contado, esperado: esperado),
                icono: "ph_lock",
                cargando: modelo.cerrando
            ) {
                enviar()
            }
            .disabled(!puedeEnviar)
            .accessibilityIdentifier("taquilla.corte.cerrar-caja.confirmar")
        }
        .letraAcotada()
    }

    private func enviar() {
        let texto = contadoTexto
        let pinActual = pin
        Task {
            await modelo.cerrar(contadoTexto: texto, pin: pinActual)
        }
    }

    // MARK: Reporte final

    private func reporteFinal(_ reporte: TaquillaCierre) -> some View {
        let colores: BtColores = piel.bt
        return ScrollView {
            VStack(spacing: BtEspacio.s4) {
                IconoBT("ph_check_circle", tam: 72, relleno: true)
                    .foregroundStyle(colores.success)
                    .padding(.top, BtEspacio.s6)
                Text("Caja cerrada")
                    .btRol(BtLetra.headline)
                    .foregroundStyle(colores.text1)
                    .accessibilityAddTraits(.isHeader)
                TaquillaReporteCierre(cierre: reporte)
            }
            .padding(BtEspacio.s4)
            .columnaCentrada(maximo: MedidasEquipo.perfilMax)
        }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            TaquillaBarraInferior(enFilaApaisado: true) {
                BotonPrincipal(titulo: "Listo", icono: "ph_check", alto: 64, tamano: 19) {
                    modelo.descartarCierre()
                    cerrar()
                }
            }
        }
    }
}

// MARK: Retiro de efectivo

/// Retiro de efectivo a media jornada (por ejemplo, llevar billetes grandes a resguardo). Siempre con el PIN del
/// gerente, que solo vive en esta hoja. Queda en el corte y baja el efectivo que debe haber en caja.
///
/// TQ3-02: el teclado completo se ve sin desplazar, con la nota y el PIN debajo y por encima del botón; «Cancelar» va en
/// el título. En horizontal y en iPad: a la izquierda el monto, la nota y el PIN; a la derecha el teclado.
@MainActor
struct TaquillaRetiroHoja: View {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    let modelo: TaquillaCorteModelo

    @State private var montoTexto = ""
    @State private var nota = ""
    @State private var pin = ""

    private var monto: Double? { return TaquillaDinero.montoDeTexto(montoTexto) }

    private var puedeEnviar: Bool {
        if modelo.retirando { return false }
        return TaquillaAutorizar.faltaParaRetiro(monto: monto, pin: pin) == nil
    }

    var body: some View {
        TaquillaHojaDinero(
            texto: $montoTexto,
            encabezado: { (compacto: Bool) in encabezado(compacto: compacto) },
            campos: { campos }
        )
        .safeAreaInset(edge: .bottom, spacing: 0) { barra }
        .background(piel.fondo.ignoresSafeArea())
        .presentationDetents([.large])
        .presentationDragIndicator(.visible)
        .taquillaHojaAlta()
        .interactiveDismissDisabled(modelo.retirando)
    }

    private func encabezado(compacto: Bool) -> some View {
        VStack(alignment: .leading, spacing: BtEspacio.s2) {
            TaquillaTituloHoja(
                titulo: "Retirar efectivo",
                tamano: compacto ? 28 : 34,
                deshabilitado: modelo.retirando,
                identificadorTitulo: "taquilla.retirar.titulo"
            ) {
                cerrar()
            }
            if !compacto {
                Text("Queda en el corte del turno y baja el efectivo que debe haber en caja.")
                    .btRol(BtLetra.body)
                    .foregroundStyle(piel.bt.text2)
                    .fixedSize(horizontal: false, vertical: true)
            }
            // El monto es un dato que se escribe: blanco, no dorado (el oro es solo de la acción).
            TaquillaImporte(
                titulo: "Monto a retirar",
                valor: TaquillaDinero.montoTecleado(montoTexto),
                compacto: compacto
            )
            if let error = modelo.errorRetiro {
                BannerAviso(texto: error, tipo: .error, tamano: 17)
            }
        }
    }

    /// TQ5-04: el PIN (obligatorio) va primero y la nota (opcional) después. Con el teléfono acostado lo que cabe sobre la
    /// barra de abajo es el primer campo: antes quedaba la nota a la vista y el PIN, sin el que no se registra el retiro,
    /// escondido bajo el botón. Con el teclado del sistema abierto la hoja baja hasta los campos.
    private var campos: some View {
        VStack(alignment: .leading, spacing: 10) {
            CampoBT(
                titulo: "PIN de gerente",
                texto: $pin,
                marcador: "PIN",
                teclado: .numberPad,
                mayusculas: .never,
                corregir: false,
                segura: true,
                tamano: 19
            )
            CampoBT(
                titulo: "Nota (opcional)",
                texto: $nota,
                marcador: "A dónde va el efectivo",
                tamano: 19,
                formato: { String($0.prefix(80)) }
            )
        }
    }

    /// Un solo botón abajo; «Cancelar» está en el título.
    private var barra: some View {
        TaquillaBarraInferior(enFilaApaisado: true) {
            BotonPrincipal(
                titulo: "Registrar retiro",
                icono: "ph_download_simple",
                cargando: modelo.retirando,
                alto: 64,
                tamano: 19
            ) {
                enviar()
            }
            .disabled(!puedeEnviar)
        }
        .letraAcotada()
    }

    private func enviar() {
        let montoActual = montoTexto
        let notaActual = nota
        let pinActual = pin
        Task {
            let listo = await modelo.retirar(montoTexto: montoActual, nota: notaActual, pin: pinActual)
            pin = ""
            if listo { cerrar() }
        }
    }
}
