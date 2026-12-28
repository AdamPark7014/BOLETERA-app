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
    /// «Reintentar ahora» de los cobros con terminal anotados.
    var reintentar: (() async -> Void)? = nil

    @State private var mostrarRetiro = false
    /// T3: la venta que se va a anular (la hoja pide el PIN del gerente).
    @State private var ventaParaAnular: TaquillaVentaParaAnular?
    /// T4: la venta cuyo boleto se reenvía.
    @State private var boletoParaDar: TaquillaBoletoParaDar?
    /// La venta cuyas acciones se están viendo. Salen en una hoja de acciones al pie, no en un menú que se abre encima de la fila
    /// y tapa lo que se quiere leer (capturas iPhone, ronda 1).
    @State private var ventaConAcciones: TaquillaVentaReciente?
    /// Lo que se eligió en la hoja de acciones, con su venta: se abre cuando esa hoja ya se cerró (dos hojas a la vez no se
    /// presentan, y al cerrarse `ventaConAcciones` ya está vacía).
    @State private var accionElegida: TaquillaAccionElegida?

    /// Cambia cuando cambia la cuenta o el turno: el ciclo de refresco vuelve a empezar.
    private var claveTarea: String {
        let sesion: String = caja.turno?.sessionId ?? ""
        return "\(caja.generacion)|" + sesion
    }

    /// TQ3-12: en un iPad acostado (700 pt o más de ancho libre y sin letra grande) el corte va en dos paneles: a la izquierda el
    /// efectivo que debe haber y el dinero del turno; a la derecha «Retirar efectivo» y las últimas ventas. De pie, una sola columna
    /// (`TaquillaMostrador.corteEnDosPaneles`).
    private func dosPaneles(ancho: CGFloat) -> Bool {
        return TaquillaMostrador.dosPaneles(ancho: ancho, letraGrande: Adaptable.esLetraGrande(tamanoLetra))
    }

    var body: some View {
        NavigationStack {
            GeometryReader { (geo: GeometryProxy) in
                // iPad: el ancho de la columna es el de los dos paneles (1040) aunque de pie el corte vaya en UNA sola columna.
                let ancha: Bool = dosPaneles(ancho: geo.size.width)
                let dos: Bool = TaquillaMostrador.corteEnDosPaneles(
                    ancho: geo.size.width, alto: geo.size.height, letraGrande: Adaptable.esLetraGrande(tamanoLetra)
                )
                ScrollView {
                    VStack(spacing: BtEspacio.s4) {
                        // «Caja abierta · hora» se quitó de aquí: «Turno desde las … · lleva N min», debajo, dice lo mismo con más dato.
                        TaquillaCabecera(titulo: "Corte", subtitulo: caja.subtitulo, sinSenal: caja.sinSenal)
                        contenido(dosPaneles: dos)
                    }
                    // La misma x de título que Vender, Entregar y Perfil (TQ-09); 1040 pt en un iPad.
                    .taquillaColumna(maximo: TaquillaMostrador.anchoDeColumna(dosPaneles: ancha))
                }
                .refreshable { await modelo.cargar() }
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
        // Hoja propia y no `confirmationDialog`: en iOS 26 ese sale como globo translúcido a media pantalla, sin señalar la venta y con
        // la lista y la barra de abajo viéndose detrás de «Anular venta».
        // La hoja se presenta CON su venta (`item`): con `isPresented` y la venta aparte, la primera vez salía vacía y tapaba el Corte.
        .sheet(item: $ventaConAcciones, onDismiss: abrirAccionElegida) { (venta: TaquillaVentaReciente) in
            TaquillaAccionesDeVentaHoja(venta: venta, detalle: detalle(de: venta)) { (accion: TaquillaAccionDeVenta) in
                accionElegida = TaquillaAccionElegida(accion: accion, venta: venta)
                ventaConAcciones = nil
            }
            .taquillaHoja(piel)
        }
        // «Cerrar ese turno y abrir uno nuevo» (hoja de turno retomado) deja el cierre listo al llegar aquí.
        .onChange(of: caja.cierreRetomadoPendiente, initial: true) { _, pendiente in
            if pendiente { abrirCierreDeTurnoRetomado() }
        }
    }

    private func abrirAccionElegida() {
        guard let elegida = accionElegida else { return }
        accionElegida = nil
        switch elegida.accion {
        case .reenviar: boletoParaDar = TaquillaCorteV2.paraDar(elegida.venta)
        case .anular: ventaParaAnular = TaquillaCorteV2.paraAnular(elegida.venta)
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
    ///
    /// Única excepción: lo que bloquea son ventas todavía «en proceso» en el servidor con más de 15 minutos y 3 reintentos. Entonces
    /// la hoja es la de «Cerrar con supervisor»: pide el PIN de un gerente y esas ventas quedan «Por revisar».
    private func empezarCierre(con resumen: TaquillaResumen) {
        let puede: Bool = TaquillaCorteV2.puedeCerrar(pendientes: caja.pendientesSinSenal)
        let conSupervisor: Bool = !puede && caja.cierreConSupervisorPosible
        if !puede && !conSupervisor { return }
        modelo.empezarCierre(con: resumen, conSupervisor: conSupervisor)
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
        // Devoluciones y cobros con terminal sin registrar: la pantalla completa sale sola, y aquí quedan a la vista (las que se
        // dejaron al gerente y las ya devueltas en este turno). Con la caja cerrada también se ven.
        if hayDevolucionesQueEnsenar {
            tarjetaDevoluciones
        }
        // «Por revisar»: el cliente ya pagó y el servidor contestó un 409 del cobro. Va antes que todo: son ventas que no se pueden
        // perder ni repetir, y se ven aunque la caja esté cerrada.
        if !caja.porRevisar.isEmpty {
            tarjetaPorRevisar
                // Por si el gerente ya resolvió alguna.
                .task { await caja.revisarPorRevisar() }
        }
        // T5: lo vendido sin señal, arriba de todo: es lo primero que hay que resolver. También con la caja cerrada: un supervisor puede
        // haber cerrado con ventas en proceso y una de ellas pudo cambiar después.
        if caja.cola.cantidad > caja.porRevisar.count {
            tarjetaSinEnviar
        }
        if caja.abierta {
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
                .v4Rol(BtLetra.headline)
                .foregroundStyle(colores.text1)
                .multilineTextAlignment(.center)
                .accessibilityAddTraits(.isHeader)
            Text(mensaje)
                .v4Rol(BtLetra.body)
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
                    .v4Rol(BtLetra.headline)
                    .foregroundStyle(colores.text1)
                    .multilineTextAlignment(.center)
                    .accessibilityAddTraits(.isHeader)
                Text("Abre la caja para vender y ver el corte del turno.")
                    .v4Rol(BtLetra.body)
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
                        .v4Rol(BtLetra.subhead)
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
        // Las «por revisar» tienen su propia tarjeta: aquí solo lo que se manda solo y lo que otra causa rechazó.
        let normales: [TaquillaVentaEnCola] = caja.cola.ventas.filter { (v: TaquillaVentaEnCola) in v.conflicto == nil }
        let totalNormales: Double = TaquillaDinero.redondear2(
            normales.reduce(0) { (suma: Double, v: TaquillaVentaEnCola) in suma + v.total }
        )
        let porEnviar: Int = max(0, normales.count - rechazadas.count)
        let forma = RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous)
        return VStack(alignment: .leading, spacing: BtEspacio.s3) {
            HStack(alignment: .top, spacing: BtEspacio.s3) {
                IconoBT("ph_cloud_slash", tam: 24)
                    .foregroundStyle(colores.warn)
                VStack(alignment: .leading, spacing: BtEspacio.s1) {
                    Text(TaquillaCorteV2.titularSinEnviar(cantidad: normales.count, total: totalNormales))
                        .v4Rol(BtLetra.bodyStrong)
                        .foregroundStyle(colores.text1)
                        .fixedSize(horizontal: false, vertical: true)
                    Text(TaquillaCorteV2.ayudaSinEnviar(hayRechazadas: !rechazadas.isEmpty))
                        .v4Rol(BtLetra.body)
                        .foregroundStyle(colores.text2)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            ForEach(rechazadas) { (venta: TaquillaVentaEnCola) in
                filaRechazada(venta, colores: colores)
            }
            if let nota = TaquillaCorteV2.notaParaSupervisor(errores: errores) {
                Text(nota)
                    .v4Rol(BtLetra.bodyStrong)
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

    // MARK: Devoluciones y cobros con terminal

    private var casosDelCorte: [TaquillaDevolucion] {
        return TaquillaDevoluciones.delCorte(caja.devoluciones, sessionId: caja.turno?.sessionId)
    }

    private var hayDevolucionesQueEnsenar: Bool {
        if !casosDelCorte.isEmpty || !caja.cobradosSinRegistrar.isEmpty { return true }
        if !caja.sinRegistrarSoloEnServidor.isEmpty || !caja.porRegistrarSoloEnServidor.isEmpty { return true }
        if !caja.faltaSegunServidor.isEmpty { return true }
        let delApi: Double = modelo.estado.valor?.devolucionesPorRegistrar ?? 0
        return delApi > 0.004
    }

    private var tarjetaDevoluciones: some View {
        let colores: BtColores = piel.bt
        let forma = RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous)
        let casos: [TaquillaDevolucion] = casosDelCorte
        let sinRegistrar: [CobroEnTerminal] = caja.cobradosSinRegistrar
        let abiertos: Bool = casos.contains(where: { $0.devuelto == nil })
        // El renglón del API manda; lo de este teléfono que aún no sube solo se cuenta cuando el API no lo trae.
        let delTelefono: Int = casos.filter { $0.porAvisar == true || $0.porRegistrar != nil }.count
        let delApi: TaquillaResumen? = modelo.estado.valor.flatMap { $0.devolucionesPorRegistrar > 0.004 ? $0 : nil }
        let tinta: Color = abiertos ? colores.danger : colores.warn
        return VStack(alignment: .leading, spacing: BtEspacio.s3) {
            if let r = delApi {
                Text(CobroConTerminal.porRegistrarConImporte(
                    r.devolucionesPorRegistrarCuantas, Formato.moneda(r.devolucionesPorRegistrar)
                ))
                    .v4Rol(BtLetra.bodyStrong)
                    .foregroundStyle(colores.text1)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("taquilla.corte.por-registrar.cuantas")
            } else if delTelefono > 0 {
                Text(CobroConTerminal.porRegistrar(delTelefono))
                    .v4Rol(BtLetra.bodyStrong)
                    .foregroundStyle(colores.text1)
                    .accessibilityIdentifier("taquilla.corte.por-registrar.cuantas")
            }
            ForEach(sinRegistrar) { (cobro: CobroEnTerminal) in
                filaPorRegistrar(cobro, colores: colores)
            }
            ForEach(casos) { (d: TaquillaDevolucion) in
                filaDeDevolucion(d, colores: colores)
            }
            ForEach(caja.sinRegistrarSoloEnServidor) { (venta: VentaDeCaja) in
                filaSoloEnServidor(venta, colores: colores)
            }
            ForEach(caja.faltaSegunServidor) { (venta: VentaDeCaja) in
                Text(CobroConTerminal.todaviaFalta(Formato.moneda(venta.porDevolver ?? 0)))
                    .v4Rol(BtLetra.bodyStrong)
                    .foregroundStyle(colores.text1)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityIdentifier("taquilla.corte.todavia-falta")
            }
            ForEach(caja.porRegistrarSoloEnServidor) { (venta: VentaDeCaja) in
                filaDevueltaSinRegistrar(venta, colores: colores)
            }
            if caja.sinRegistrarAlCerrar > 0 {
                notaDelCorte(CobroConTerminal.quedaAnotado, colores: colores)
            }
            if !sinRegistrar.isEmpty {
                notaDelCorte(CobroConTerminal.sinRegistrarNoSalen, colores: colores)
                if let reintentar {
                    BotonBT(
                        titulo: CobroConTerminal.reintentarAhora, estilo: .secundario, icono: "ph_arrow_clockwise",
                        alto: BtTamano.botonQuiosco, tamano: 19
                    ) {
                        Task { await reintentar() }
                    }
                    .accessibilityIdentifier("taquilla.corte.reintentar-cobros")
                }
            }
        }
        .padding(BtEspacio.s4)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(abiertos ? colores.dangerWash : colores.warnWash, in: forma)
        .overlay(forma.stroke(tinta.opacity(0.55), lineWidth: 1))
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("taquilla.corte.devoluciones")
    }

    private func notaDelCorte(_ texto: String, colores: BtColores) -> some View {
        Text(texto)
            .v4Rol(BtLetra.body)
            .foregroundStyle(colores.text2)
            .fixedSize(horizontal: false, vertical: true)
    }

    private func filaPorRegistrar(_ cobro: CobroEnTerminal, colores: BtColores) -> some View {
        var lineas: [String] = []
        if cobro.efectivo > 0.004 {
            lineas.append("Tarjeta \(Formato.moneda(cobro.tarjeta)) · efectivo \(Formato.moneda(cobro.efectivo))")
        }
        if !cobro.resumen.lugares.isEmpty { lineas.append(cobro.resumen.lugares) }
        lineas.append(CobroConTerminal.referenciaDe(cobro.referencia, motivo: cobro.motivo))
        return VStack(alignment: .leading, spacing: BtEspacio.s1) {
            Text(Formato.moneda(cobro.total) + " · por registrar")
                .v4Rol(BtLetra.bodyStrong)
                .foregroundStyle(colores.text1)
            Text(lineas.joined(separator: "\n"))
                .v4Rol(BtLetra.body)
                .foregroundStyle(colores.text2)
                .fixedSize(horizontal: false, vertical: true)
        }
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("taquilla.corte.por-registrar")
    }

    /// Una venta que el servidor tiene sin registrar y este teléfono no guarda.
    private func filaSoloEnServidor(_ venta: VentaDeCaja, colores: BtColores) -> some View {
        return VStack(alignment: .leading, spacing: BtEspacio.s1) {
            Text((venta.monto.map { (m: Double) -> String in Formato.moneda(m) } ?? CobroConTerminal.montoPorConfirmar) + " · por registrar")
                .v4Rol(BtLetra.bodyStrong)
                .foregroundStyle(colores.text1)
            Text(CobroConTerminal.referenciaDe(venta.referencia, motivo: venta.motivo))
                .v4Rol(BtLetra.body)
                .foregroundStyle(colores.text2)
                .fixedSize(horizontal: false, vertical: true)
        }
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("taquilla.corte.por-registrar")
    }

    /// Devuelto y sin registrar según el API: lo registra el gerente, sin volver a entregar dinero.
    private func filaDevueltaSinRegistrar(_ venta: VentaDeCaja, colores: BtColores) -> some View {
        return VStack(alignment: .leading, spacing: BtEspacio.s2) {
            Text(CobroConTerminal.devueltoSinRegistrar(Formato.moneda(venta.porRegistrar)))
                .v4Rol(BtLetra.bodyStrong)
                .foregroundStyle(colores.text1)
                .fixedSize(horizontal: false, vertical: true)
            if let referencia = venta.referencia {
                Text("Referencia de la terminal: " + referencia)
                    .v4Rol(BtLetra.body)
                    .foregroundStyle(colores.text2)
                    .fixedSize(horizontal: false, vertical: true)
            }
            TaquillaRegistrarDevolucion(id: venta.clientSaleId) { (motivo: String, pin: String) -> String? in
                let fallo: String? = await caja.registrarEnCaja(clientSaleId: venta.clientSaleId, motivo: motivo, pin: pin)
                if fallo == nil { await modelo.cargar() }
                return fallo
            }
        }
    }

    private func filaDeDevolucion(_ d: TaquillaDevolucion, colores: BtColores) -> some View {
        let t: TaquillaPantallaDevolver = TaquillaTextosConflicto.pantallaDevolver(d)
        let devuelta: Bool = d.devuelto != nil
        return VStack(alignment: .leading, spacing: BtEspacio.s2) {
            HStack(alignment: .top, spacing: BtEspacio.s3) {
                IconoBT(devuelta ? "ph_check" : "ph_warning_circle", tam: 24)
                    .foregroundStyle(devuelta ? colores.text2 : colores.danger)
                VStack(alignment: .leading, spacing: BtEspacio.s1) {
                    Text((d.montoPorConfirmar == true ? CobroConTerminal.montoPorConfirmar : Formato.moneda(d.monto)) + " · " + d.estadoEnElCorte)
                        .v4Rol(BtLetra.bodyStrong)
                        .foregroundStyle(colores.text1)
                        .fixedSize(horizontal: false, vertical: true)
                    Text(Self.detalleDeDevolucion(d, t))
                        .v4Rol(BtLetra.body)
                        .foregroundStyle(colores.text2)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            if !devuelta && (d.motivo == CobroConTerminal.sinCobroNoDevuelvas
                || d.motivo == CobroConTerminal.registradaNoDevuelvas) {
                // Sin cobro, o con boletos ya emitidos, no hay nada que devolver: la fila solo informa.
                EmptyView()
            } else if !devuelta && d.paraGerente == true {
                BotonBT(titulo: "Anotar devolución", estilo: .secundario, alto: BtTamano.botonQuiosco, tamano: 19) {
                    caja.retomarDevolucion(id: d.id)
                }
                .accessibilityIdentifier("taquilla.corte.devolucion." + d.id)
            } else if !devuelta && !d.enTerminal && !caja.devolucionPideServidor(d) {
                BotonBT(titulo: t.boton, estilo: .secundario, icono: "ph_check", alto: BtTamano.botonQuiosco, tamano: 19) {
                    caja.resolverDevolucion(id: d.id)
                }
                .accessibilityIdentifier("taquilla.corte.devolucion." + d.id)
            }
            if devuelta && caja.faltaAvisarConPin(d) {
                TaquillaRegistrarDevolucion(id: d.id) { (motivo: String, pin: String) -> String? in
                    let fallo: String? = await caja.avisarConPin(id: d.id, motivo: motivo, pin: pin)
                    if fallo == nil { await modelo.cargar() }
                    return fallo
                }
            }
        }
    }

    /// «Venta BT-12 · Efectivo $500.00 · No entregues boletos ni imprimas nada.»
    private static func detalleDeDevolucion(_ d: TaquillaDevolucion, _ t: TaquillaPantallaDevolver) -> String {
        var partes: [String] = []
        if let lugares = d.lugares { partes.append(lugares) }
        if let folio = t.folio { partes.append(folio) }
        partes.append(contentsOf: t.lineas)
        if let motivo = d.motivo { partes.append(motivo) }
        if d.devuelto == nil { partes.append(t.advertencia) }
        return partes.joined(separator: " · ")
    }

    // MARK: Por revisar (409 del cobro)

    /// Las ventas sin señal que el servidor NO registró por un 409 del cobro: el cliente ya pagó. Cada una dice cliente, monto,
    /// hora y qué hacer, con un solo botón (lo que el cajero hizo con el cliente). No se borran, no se envían solas y no se
    /// reenvían con otra clave; mientras haya una no se puede cerrar la caja.
    private var tarjetaPorRevisar: some View {
        let colores: BtColores = piel.bt
        let lista: [TaquillaVentaEnCola] = caja.porRevisar
        // Solo «en proceso»: no es un error ni hay nada que hacer con el cliente (ámbar y sin «devolver»); con otra mezclada, rojo.
        let soloEnProceso: Bool = !lista.isEmpty && caja.porRevisar.count == caja.enProceso.count
        let forma = RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous)
        return VStack(alignment: .leading, spacing: BtEspacio.s3) {
            HStack(alignment: .top, spacing: BtEspacio.s3) {
                IconoBT(soloEnProceso ? "ph_clock" : "ph_warning_circle", tam: 24)
                    .foregroundStyle(soloEnProceso ? colores.warn : colores.danger)
                VStack(alignment: .leading, spacing: BtEspacio.s1) {
                    Text(TaquillaTextosConflicto.tituloDelCortePorRevisar(cantidad: lista.count))
                        .v4Rol(BtLetra.bodyStrong)
                        .foregroundStyle(colores.text1)
                        .fixedSize(horizontal: false, vertical: true)
                    Text(TaquillaTextosConflicto.ayudaDelCortePorRevisar(enProceso: caja.enProceso.count, total: lista.count))
                        .v4Rol(BtLetra.body)
                        .foregroundStyle(colores.text2)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            ForEach(lista) { (venta: TaquillaVentaEnCola) in
                filaPorRevisar(venta, colores: colores)
            }
        }
        .padding(BtEspacio.s4)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(soloEnProceso ? colores.warnWash : colores.dangerWash, in: forma)
        .overlay(forma.stroke((soloEnProceso ? colores.warn : colores.danger).opacity(0.55), lineWidth: 1))
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("taquilla.corte.por-revisar")
    }

    private func filaPorRevisar(_ venta: TaquillaVentaEnCola, colores: BtColores) -> some View {
        let conflicto: TaquillaConflictoDeCobro? = venta.conflicto
        let esTotal: Bool = conflicto?.tipo == .totalCambio
        // «En proceso»: no hay «Ya la resolví» (todavía puede completarse). Solo «Reintentar ahora», con la misma clave.
        let enProceso: Bool = conflicto?.tipo == .enProceso
        return VStack(alignment: .leading, spacing: BtEspacio.s2) {
            Text(TaquillaTextosConflicto.lineaPorRevisar(venta))
                .v4Rol(BtLetra.bodyStrong)
                .foregroundStyle(colores.text1)
                .fixedSize(horizontal: false, vertical: true)
            Text(TaquillaTextosConflicto.consejoPorRevisar(conflicto, monto: venta.total))
                .v4Rol(BtLetra.body)
                .foregroundStyle(colores.text1)
                .fixedSize(horizontal: false, vertical: true)
            BotonBT(
                titulo: TaquillaTextosConflicto.accionPorRevisar(conflicto),
                estilo: esTotal ? .primario : .secundario,
                icono: esTotal ? "ph_cloud_arrow_up" : (enProceso ? "ph_arrow_clockwise" : "ph_check"),
                cargando: (esTotal || enProceso) && caja.sincronizando,
                alto: BtTamano.botonQuiosco, tamano: 19
            ) {
                if esTotal {
                    Task { await caja.confirmarTotalDeLaCola(clientSaleId: venta.clientSaleId) }
                } else if enProceso {
                    // Un envío a la vez y 5 s entre envíos de la misma venta: un doble toque no manda dos.
                    Task { await caja.sincronizarCola(ahoraManual: true) }
                } else {
                    caja.resolverPorRevisar(clientSaleId: venta.clientSaleId)
                }
            }
            .disabled(enProceso && caja.sincronizando)
            .accessibilityIdentifier("taquilla.corte.por-revisar." + venta.clientSaleId)
        }
        .padding(.top, BtEspacio.s2)
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func filaRechazada(_ venta: TaquillaVentaEnCola, colores: BtColores) -> some View {
        VStack(alignment: .leading, spacing: BtEspacio.s1) {
            Text(TaquillaCorteV2.lineaDeVentaEnCola(venta))
                .v4Rol(BtLetra.bodyStrong)
                .foregroundStyle(colores.text1)
                .fixedSize(horizontal: false, vertical: true)
            if let error = venta.error {
                HStack(alignment: .top, spacing: BtEspacio.s2) {
                    IconoBT("ph_warning_circle", tam: 20)
                        .foregroundStyle(colores.danger)
                    Text(error)
                        .v4Rol(BtLetra.body)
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

    /// De pie: todo en una columna (lo del dinero, las acciones y las últimas ventas). En un iPad: dos paneles.
    @ViewBuilder
    private func resumenDelTurno(_ r: TaquillaResumen, dosPaneles: Bool) -> some View {
        if dosPaneles {
            HStack(alignment: .top, spacing: BtEspacio.s6) {
                panelDelDinero(r)
                    .frame(maxWidth: .infinity, alignment: .topLeading)
                panelDeAcciones(r)
                    .frame(maxWidth: .infinity, alignment: .topLeading)
            }
        } else {
            VStack(alignment: .leading, spacing: BtEspacio.s5) {
                panelDelDinero(r)
                panelDeAcciones(r)
            }
        }
    }

    /// Lo que ya se juntó (maqueta 54): desde cuándo va el turno, el efectivo que debe haber (el dato, en tarjeta negra) y el total
    /// vendido con su reparto entre efectivo y tarjeta.
    private func panelDelDinero(_ r: TaquillaResumen) -> some View {
        VStack(alignment: .leading, spacing: BtEspacio.s4) {
            pildoraDelTurno(r)
            tarjetaDelEfectivo(r)
            tarjetaDelTotal(r)
            if TaquillaTurno.demasiadoLargo(r.inicio ?? caja.inicioDelTurno) {
                BannerAviso(
                    texto: "Este turno lleva más de \(TaquillaTurno.horasTurnoLargo) horas abierto. Conviene cerrarlo y empezar uno nuevo.",
                    tipo: .aviso,
                    tamano: 17
                )
            }
        }
    }

    @ViewBuilder
    private func pildoraDelTurno(_ r: TaquillaResumen) -> some View {
        if let texto = V4TaqFormato.turnoDesde(inicio: r.inicio ?? caja.inicioDelTurno) {
            let c: V4Colores = piel.v4
            HStack(spacing: V4Espacio.s2) {
                Circle().fill(c.ok).frame(width: 9, height: 9)
                Text(texto)
                    .font(V4Taq.texto(16, .semibold))
                    .foregroundStyle(c.ok)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .padding(.horizontal, V4Espacio.s4)
            .padding(.vertical, V4Espacio.s2)
            .background(Capsule(style: .continuous).fill(c.okBg))
            .accessibilityElement(children: .combine)
            .accessibilityIdentifier("taquilla.corte.turno")
        }
    }

    /// «Efectivo que debe haber en caja»: negro con la cifra en champaña y, debajo, lo que la arma (fondo, ventas en efectivo y retiros).
    private func tarjetaDelEfectivo(_ r: TaquillaResumen) -> some View {
        let c: V4Colores = piel.v4
        let forma: RoundedRectangle = RoundedRectangle(cornerRadius: V4Radio.xl, style: .continuous)
        return VStack(alignment: .leading, spacing: 0) {
            Text("Efectivo que debe haber en caja")
                .font(V4Taq.texto(18, .medium))
                .foregroundStyle(V4Oro.c300)
                .fixedSize(horizontal: false, vertical: true)
            Text(Formato.moneda(r.efectivoEsperado))
                .font(Font.custom(V4Fuente.anchoBold, size: 52, relativeTo: .largeTitle).monospacedDigit())
                .tracking(-1)
                .foregroundStyle(V4Oro.c200)
                .lineLimit(1)
                .minimumScaleFactor(0.5)
                .padding(.top, 2)
                .padding(.bottom, V4Espacio.s4)
            filaOscura("Fondo inicial", Formato.moneda(r.fondo))
            filaOscura("Ventas en efectivo", Formato.moneda(r.efectivo))
            if r.efectivoSinBoleto > 0.004 {
                filaOscura(CobroConTerminal.efectivoSinBoleto, Formato.moneda(r.efectivoSinBoleto))
            }
            if r.devueltoEnCaja > 0.004 {
                filaOscura(CobroConTerminal.devueltoDelCajon, Formato.moneda(r.devueltoEnCaja))
            }
            if r.devolucionesSinPin > 0 {
                filaOscura(CobroConTerminal.devolucionesSinPin, "\(r.devolucionesSinPin)")
            }
            if r.retiros > 0.004 {
                filaOscura("Retiros", "−" + Formato.moneda(r.retiros))
            }
        }
        .padding(V4Espacio.s5)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background {
            ZStack {
                forma.fill(Color.black)
                forma.fill(
                    RadialGradient(
                        colors: [V4Oro.c600.opacity(0.30), Color.clear],
                        center: .topTrailing,
                        startRadius: 0,
                        endRadius: 300
                    )
                )
            }
            .v4Sombra(2, radio: V4Radio.xl, c)
        }
        .overlay(forma.strokeBorder(Color.white.opacity(0.08), lineWidth: 1))
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("taquilla.corte.efectivo")
    }

    private func filaOscura(_ titulo: String, _ valor: String) -> some View {
        VStack(spacing: 0) {
            Rectangle().fill(Color.white.opacity(0.12)).frame(height: 1)
            HStack(alignment: .firstTextBaseline, spacing: V4Espacio.s3) {
                Text(titulo)
                    .font(V4Taq.texto(18))
                    .foregroundStyle(Color.white.opacity(0.72))
                    .fixedSize(horizontal: false, vertical: true)
                Spacer(minLength: V4Espacio.s2)
                Text(valor)
                    .font(V4Taq.cifra(20))
                    .foregroundStyle(Color.white)
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
            }
            .padding(.vertical, V4Espacio.s4)
        }
        .accessibilityElement(children: .combine)
    }

    /// «Total vendido» con la barra efectivo | tarjeta, su leyenda y los conteos de cortesías y ventas por enviar.
    private func tarjetaDelTotal(_ r: TaquillaResumen) -> some View {
        let c: V4Colores = piel.v4
        return VStack(alignment: .leading, spacing: V4Espacio.s4) {
            HStack(alignment: .firstTextBaseline, spacing: V4Espacio.s3) {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Total vendido")
                        .font(V4Taq.texto(18))
                        .foregroundStyle(c.tx2)
                    Text(TaquillaTextos.conteoVentas(r.transacciones))
                        .font(V4Taq.texto(14))
                        .foregroundStyle(c.tx3)
                }
                Spacer(minLength: V4Espacio.s2)
                Text(Formato.moneda(r.ventaTotal))
                    .font(V4Taq.cifra(30))
                    .foregroundStyle(c.tx)
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
            }
            .accessibilityElement(children: .combine)
            barraDeMetodos(efectivo: max(r.efectivo, 0), tarjeta: max(r.tarjeta, 0))
            HStack(alignment: .top, spacing: V4Espacio.s4) {
                leyenda("Efectivo", Formato.moneda(r.efectivo), V4Modulos.esmeralda)
                Spacer(minLength: 0)
                leyenda("Ventas con tarjeta", Formato.moneda(r.tarjeta), V4Modulos.azul)
            }
            Rectangle().fill(c.line).frame(height: 1).accessibilityHidden(true)
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .center, spacing: V4Espacio.s4) {
                    fichaDeConteo("Cortesías", r.cortesias) { V4IconoModulo("cortesia", lado: 44) }
                    fichaDeConteo("Por enviar", caja.pendientesSinSenal) { iconoPorEnviar }
                }
                VStack(alignment: .leading, spacing: V4Espacio.s3) {
                    fichaDeConteo("Cortesías", r.cortesias) { V4IconoModulo("cortesia", lado: 44) }
                    fichaDeConteo("Por enviar", caja.pendientesSinSenal) { iconoPorEnviar }
                }
            }
        }
        .taqTarjeta(piel, relleno: V4Espacio.s5)
    }

    private var iconoPorEnviar: some View {
        RoundedRectangle(cornerRadius: 12, style: .continuous)
            .fill(V4Modulos.azul)
            .frame(width: 44, height: 44)
            .overlay(V4Glifo("paper-plane-tilt", .relleno, tam: 22).foregroundStyle(Color.white))
    }

    private func fichaDeConteo<Icono: View>(_ titulo: String, _ cantidad: Int, @ViewBuilder icono: () -> Icono) -> some View {
        HStack(spacing: V4Espacio.s3) {
            icono()
                .frame(width: 44, height: 44)
            Text(titulo)
                .font(V4Taq.texto(17))
                .foregroundStyle(piel.v4.tx2)
                .lineLimit(1)
                .minimumScaleFactor(0.8)
            Spacer(minLength: V4Espacio.s2)
            Text(Formato.entero(cantidad))
                .font(V4Taq.cifra(26))
                .foregroundStyle(piel.v4.tx)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
    }

    private func leyenda(_ titulo: String, _ valor: String, _ color: Color) -> some View {
        HStack(alignment: .center, spacing: V4Espacio.s2) {
            RoundedRectangle(cornerRadius: 4, style: .continuous)
                .fill(color)
                .frame(width: 14, height: 14)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 0) {
                Text(titulo)
                    .font(V4Taq.texto(15))
                    .foregroundStyle(piel.v4.tx2)
                    .fixedSize(horizontal: false, vertical: true)
                Text(valor)
                    .font(V4Taq.cifra(20))
                    .foregroundStyle(piel.v4.tx)
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
            }
        }
        .accessibilityElement(children: .combine)
    }

    /// Dos tramos proporcionales a lo cobrado en efectivo y con tarjeta; sin ventas, la pista vacía.
    private func barraDeMetodos(efectivo: Double, tarjeta: Double) -> some View {
        let suma: Double = efectivo + tarjeta
        return GeometryReader { (geo: GeometryProxy) in
            let hueco: CGFloat = (efectivo > 0 && tarjeta > 0) ? 4 : 0
            let util: CGFloat = max(0, geo.size.width - hueco)
            HStack(spacing: hueco) {
                if suma <= 0 {
                    Capsule(style: .continuous).fill(piel.v4.bg2)
                } else {
                    if efectivo > 0 {
                        Capsule(style: .continuous)
                            .fill(V4Modulos.esmeralda)
                            .frame(width: util * CGFloat(efectivo / suma))
                    }
                    if tarjeta > 0 {
                        Capsule(style: .continuous)
                            .fill(V4Modulos.azul)
                            .frame(width: util * CGFloat(tarjeta / suma))
                    }
                }
            }
        }
        .frame(height: 10)
        .accessibilityHidden(true)
    }

    /// Lo que se hace con la caja: «Retirar efectivo» y «Cerrar turno» (uno junto al otro) y las últimas ventas.
    private func panelDeAcciones(_ r: TaquillaResumen) -> some View {
        VStack(alignment: .leading, spacing: BtEspacio.s5) {
            filaDeAcciones(r)
            recientes(caja.almacen.conMixtoLocal(r.recientes))
        }
    }

    /// «Cerrar turno» es la acción final: con ventas sin enviar (T5) queda apagado y, justo encima, dice por qué; nunca se apaga en
    /// silencio. Abrir la hoja de cierre no cambia nada por sí mismo: el cierre se confirma allí.
    private func filaDeAcciones(_ r: TaquillaResumen) -> some View {
        // Cada 30 s se vuelve a mirar: pasar los 15 minutos de una venta en proceso abre «Cerrar con supervisor» sin tocar nada.
        return TimelineView(.periodic(from: Date(), by: 30)) { (_: TimelineViewDefaultContext) in
            accionesDelCorte(r)
        }
    }

    private func accionesDelCorte(_ r: TaquillaResumen) -> some View {
        let pendientes: Int = caja.pendientesSinSenal
        let puedeCerrar: Bool = TaquillaCorteV2.puedeCerrar(pendientes: pendientes)
        let conSupervisor: Bool = !puedeCerrar && caja.cierreConSupervisorPosible
        let colores: BtColores = piel.bt
        let alto: CGFloat = Adaptable.esLetraGrande(tamanoLetra) ? 72 : 56
        let retirar = V4Boton(titulo: "Retirar efectivo", glifo: "hand-coins", estilo: .tonal, alto: alto) {
            modelo.empezarRetiro()
            mostrarRetiro = true
        }
        .accessibilityIdentifier("taquilla.corte.retirar")
        // El texto visible es corto; VoiceOver y el capturador siguen leyendo el nombre completo.
        .accessibilityLabel("Retirar efectivo de la caja")
        let tituloCerrar: String = conSupervisor ? TaquillaTextosConflicto.botonCerrarConSupervisor : "Cerrar turno"
        let cerrarTurno = V4Boton(titulo: tituloCerrar, estilo: .principal, alto: alto) {
            empezarCierre(con: r)
        }
        .disabled(!puedeCerrar && !conSupervisor)
        .accessibilityIdentifier("taquilla.corte.cerrar-caja")
        let avisoDeCierre: String? = conSupervisor
            ? TaquillaTextosConflicto.avisoCierreConSupervisor(cantidad: caja.enProceso.count)
            : TaquillaCorteV2.avisoNoCerrar(pendientes: pendientes)
        return VStack(alignment: .leading, spacing: V4Espacio.s3) {
            if let aviso = avisoDeCierre {
                HStack(alignment: .top, spacing: BtEspacio.s2) {
                    IconoBT("ph_warning_circle", tam: 20)
                        .foregroundStyle(colores.warn)
                    Text(aviso)
                        .v4Rol(BtLetra.body)
                        .foregroundStyle(colores.text1)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .accessibilityElement(children: .combine)
                .accessibilityIdentifier("taquilla.corte.no-cerrar")
            }
            ViewThatFits(in: .horizontal) {
                HStack(spacing: V4Espacio.s3) {
                    retirar
                    cerrarTurno
                }
                VStack(spacing: V4Espacio.s3) {
                    retirar
                    cerrarTurno
                }
            }
        }
    }

    // MARK: Últimas ventas

    private func recientes(_ ventas: [TaquillaVentaReciente]) -> some View {
        let colores: BtColores = piel.bt
        let c: V4Colores = piel.v4
        return VStack(alignment: .leading, spacing: BtEspacio.s3) {
            Text("Últimas ventas")
                .font(V4Taq.titulo(24))
                .tracking(-0.4)
                .foregroundStyle(c.tx)
                .accessibilityAddTraits(.isHeader)
            if ventas.isEmpty {
                sinVentas(colores)
            } else {
                VStack(spacing: 0) {
                    ForEach(ventas) { (venta: TaquillaVentaReciente) in
                        filaVenta(venta, colores: colores)
                        if venta.id != ventas.last?.id {
                            Rectangle()
                                .fill(c.line)
                                .frame(height: 1)
                                .accessibilityHidden(true)
                        }
                    }
                }
                .taqTarjeta(piel, relleno: V4Espacio.s4)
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
                    .v4Rol(BtLetra.bodyStrong)
                    .foregroundStyle(colores.text1)
                Text(TaquillaCorteV2.detalleSinVentas)
                    .v4Rol(BtLetra.body)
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
            HStack(alignment: .center, spacing: BtEspacio.s3) {
                V4IconoModulo(V4TaqMetodo.clave(etiqueta: venta.etiquetaMetodo), lado: 44)
                    .frame(width: 44, height: 44)
                VStack(alignment: .leading, spacing: BtEspacio.s1) {
                    Text(V4TaqVentaTexto.titulo(venta) ?? (venta.funcion.isEmpty ? "Venta" : venta.funcion))
                        .font(V4Taq.nombre(18))
                        .foregroundStyle(colores.text1)
                        .lineLimit(2)
                    // TQ3-11: «21:36 · Efectivo» (o «21:36 · 1 boleto · Efectivo» sin zona) en un renglón o una parte por renglón; sin «·» colgado.
                    TaquillaLineaDePartes(texto: detalle(de: venta), tamano: 16)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                Text(Formato.moneda(venta.total))
                    .font(V4Taq.cifra(19))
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
            accionElegida = nil
            ventaConAcciones = venta
        } label: {
            IconoBT("ph_dots_three_vertical", tam: 24)
                .foregroundStyle(colores.text2)
                .frame(width: 48, height: 56)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Acciones de la venta " + venta.folio)
        .accessibilityIdentifier("taquilla.corte.venta.acciones." + venta.id)
    }

    private func detalle(de venta: TaquillaVentaReciente) -> String {
        let hora: String = V4TaqFormato.hora(iso: venta.creada)
        return TaquillaTextos.unir(V4TaqVentaTexto.partes(venta, hora: hora, referencia: caja.almacen.referencia(orderId: venta.id)))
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
            .font(rol.v4Font.monospacedDigit())
            .lineSpacing(max(0, rol.interlinea - rol.tamano))
    }
}

enum TaquillaAccionDeVenta {
    case reenviar
    case anular
}

/// Lo elegido en la hoja de acciones y la venta a la que le toca.
struct TaquillaAccionElegida {
    let accion: TaquillaAccionDeVenta
    let venta: TaquillaVentaReciente
}

private struct AltoAccionesDeVentaClave: PreferenceKey {
    static let defaultValue: CGFloat = 0

    static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) {
        value = max(value, nextValue())
    }
}

/// Lo que se puede hacer con una venta del turno. Arriba dice QUÉ venta es (zona, hora, forma de pago e importe): anular la
/// equivocada cuesta dinero. Mide lo que su contenido; con letra muy grande se desplaza.
@MainActor
private struct TaquillaAccionesDeVentaHoja: View {
    @Environment(\.piel) private var piel
    let venta: TaquillaVentaReciente
    let detalle: String
    let elegir: (TaquillaAccionDeVenta) -> Void
    @State private var alto: CGFloat = 320

    var body: some View {
        let colores: BtColores = piel.bt
        ScrollView {
            VStack(alignment: .leading, spacing: BtEspacio.s4) {
                VStack(alignment: .leading, spacing: BtEspacio.s1) {
                    Text(V4TaqVentaTexto.titulo(venta) ?? (venta.funcion.isEmpty ? "Venta" : venta.funcion))
                        .font(V4Taq.nombre(20))
                        .foregroundStyle(colores.text1)
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityAddTraits(.isHeader)
                    TaquillaLineaDePartes(texto: detalle, tamano: 16)
                    Text(Formato.moneda(venta.total))
                        .font(V4Taq.cifra(28))
                        .foregroundStyle(colores.text1)
                        .lineLimit(1)
                        .minimumScaleFactor(0.6)
                }
                BotonBT(titulo: TaquillaCorteV2.textoReenviar, estilo: .secundario, alto: BtTamano.botonQuiosco) {
                    elegir(.reenviar)
                }
                .accessibilityIdentifier("taquilla.corte.venta.reenviar")
                BotonBT(
                    titulo: TaquillaCorteV2.textoAnular, estilo: .primario, icono: "ph_trash", peligro: true,
                    alto: BtTamano.botonQuiosco
                ) {
                    elegir(.anular)
                }
                .accessibilityIdentifier("taquilla.corte.venta.anular")
            }
            .padding(.horizontal, BtEspacio.margen)
            .padding(.top, BtEspacio.s6)
            .padding(.bottom, BtEspacio.s3)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(
                GeometryReader { (g: GeometryProxy) in
                    Color.clear.preference(key: AltoAccionesDeVentaClave.self, value: g.size.height)
                }
            )
        }
        .scrollBounceBehavior(.basedOnSize)
        .onPreferenceChange(AltoAccionesDeVentaClave.self) { (nuevo: CGFloat) in
            if nuevo > 0, abs(nuevo - alto) > 0.5 { alto = nuevo }
        }
        .background(colores.canvas.ignoresSafeArea())
        .presentationDetents([.height(alto)])
        .presentationDragIndicator(.visible)
    }
}

/// Lo ya devuelto que falta registrar: motivo y PIN del gerente. El dinero ya se entregó.
@MainActor
private struct TaquillaRegistrarDevolucion: View {
    @Environment(\.piel) private var piel
    let id: String
    /// Devuelve por qué no se pudo; `nil` = registrada.
    let registrar: @MainActor (String, String) async -> String?
    @State private var abierto = false
    @State private var motivo = ""
    @State private var pin = ""
    @State private var fallo: String?
    @State private var enviando = false

    var body: some View {
        let colores: BtColores = piel.bt
        VStack(alignment: .leading, spacing: BtEspacio.s2) {
            Text(CobroConTerminal.faltaRegistrarDetalle)
                .v4Rol(BtLetra.body)
                .foregroundStyle(colores.text2)
                .fixedSize(horizontal: false, vertical: true)
            if abierto {
                CampoBT(
                    titulo: "Motivo",
                    texto: Binding<String>(get: { motivo }, set: { motivo = String($0.prefix(80)) }),
                    tamano: 19
                )
                .accessibilityIdentifier("taquilla.corte.registrar.motivo")
                CampoBT(
                    titulo: "PIN de gerente",
                    texto: Binding<String>(get: { pin }, set: { pin = String($0.filter { $0.isNumber }.prefix(8)) }),
                    teclado: .numberPad,
                    corregir: false,
                    segura: true,
                    tamano: 19
                )
                .accessibilityIdentifier("taquilla.corte.registrar.pin")
                if let fallo {
                    Text(fallo)
                        .v4Rol(BtLetra.bodyStrong)
                        .foregroundStyle(colores.danger)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            BotonBT(
                titulo: CobroConTerminal.registrarLaDevolucion, estilo: .secundario, alto: BtTamano.botonQuiosco, tamano: 19
            ) {
                if abierto { enviar() } else { abierto = true }
            }
            .disabled(enviando)
            .accessibilityIdentifier("taquilla.corte.registrar." + id)
        }
    }

    private func enviar() {
        if enviando { return }
        enviando = true
        fallo = nil
        Task {
            fallo = await registrar(motivo, pin)
            enviando = false
        }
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
                    .v4Rol(BtLetra.bodyStrong)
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

/// Lo vendido, el efectivo esperado y el contado de un corte ya hecho, con la diferencia en verde si cuadra y en ámbar si no
/// (nunca verde cuando hay diferencia). Maqueta 69.
@MainActor
struct TaquillaReporteCierre: View {
    @Environment(\.piel) private var piel
    let cierre: TaquillaCierre

    private var cuadra: Bool { return abs(cierre.diferencia) < 0.005 }

    var body: some View {
        let c: V4Colores = piel.v4
        VStack(spacing: 0) {
            fila("Vendido en el turno", Formato.moneda(cierre.ventaTotal))
            separador
            fila("Ventas", Formato.entero(cierre.transacciones))
            separador
            fila("Efectivo esperado", Formato.moneda(cierre.esperado))
            separador
            fila("Efectivo contado", Formato.moneda(cierre.contado))
            separador
            HStack(alignment: .firstTextBaseline, spacing: V4Espacio.s3) {
                Text("Diferencia")
                    .font(V4Taq.texto(18))
                    .foregroundStyle(c.tx2)
                Spacer(minLength: V4Espacio.s2)
                Text(V4TaqCierre.texto(diferencia: cierre.diferencia))
                    .font(V4Taq.cifra(30))
                    .foregroundStyle(cuadra ? c.ok : c.warn)
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
            }
            .padding(.vertical, V4Espacio.s4)
            .accessibilityElement(children: .combine)
            .accessibilityIdentifier("taquilla.corte.cierre.diferencia")
        }
        .padding(.horizontal, V4Espacio.s5)
        .padding(.vertical, V4Espacio.s2)
        .frame(maxWidth: .infinity)
        .background {
            RoundedRectangle(cornerRadius: V4Radio.lg, style: .continuous)
                .fill(c.card)
                .v4Sombra(1, radio: V4Radio.lg, c)
        }
    }

    private var separador: some View {
        Rectangle().fill(piel.v4.line).frame(height: 1).accessibilityHidden(true)
    }

    private func fila(_ titulo: String, _ valor: String) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: V4Espacio.s3) {
            Text(titulo)
                .font(V4Taq.texto(18))
                .foregroundStyle(piel.v4.tx2)
                .fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: V4Espacio.s2)
            Text(valor)
                .font(V4Taq.cifra(22))
                .foregroundStyle(piel.v4.tx)
                .lineLimit(1)
                .minimumScaleFactor(0.6)
        }
        .padding(.vertical, V4Espacio.s4)
        .accessibilityElement(children: .combine)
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
    @State private var contarPorBilletes = true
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
        // «Cerrar con supervisor»: el PIN del gerente se pide siempre, haya o no diferencia.
        if modelo.cierreConSupervisor { return true }
        if modelo.sinRegistrarAlCerrar > 0 || modelo.sinRevisar || modelo.pinPorRegistrar { return true }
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
        let c: V4Colores = piel.v4
        switch tono {
        case .cuadra: return c.ok
        case .noCuadra: return c.warn
        case .sinContar: return c.tx3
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
        return VStack(alignment: .leading, spacing: V4Espacio.s3) {
            // Maqueta 68: el título solo; «Cancelar» está abajo, junto al botón que cierra.
            TaquillaTituloHoja(
                titulo: "Cerrar turno",
                tamano: compacto ? 28 : 34,
                deshabilitado: modelo.cerrando,
                identificadorTitulo: "taquilla.cerrar-caja.titulo",
                conCancelar: false
            ) {
                cerrar()
            }
            tarjetaContado(compacto: compacto)
            botonConteo
            if let error = modelo.errorCierre {
                BannerAviso(texto: error, tipo: .error, tamano: 17)
            }
            lineaDeDiferencia(compacto: compacto)
            // Contando por billetes la hoja se desplaza: el PIN va aquí arriba, antes de la lista, y no al final.
            if pedirPin && contarPorBilletes {
                campoPin
            }
        }
    }

    /// Lo que debe haber, el efectivo contado (grande, en champaña oscuro) y, debajo, el cambio entre contar por billetes y teclear
    /// el total: los dos dan el mismo resultado.
    private func tarjetaContado(compacto: Bool) -> some View {
        let c: V4Colores = piel.v4
        return VStack(alignment: .leading, spacing: V4Espacio.s3) {
            HStack(alignment: .firstTextBaseline, spacing: V4Espacio.s3) {
                Text("Debe haber en caja")
                    .font(V4Taq.texto(17))
                    .foregroundStyle(c.tx2)
                    .fixedSize(horizontal: false, vertical: true)
                Spacer(minLength: V4Espacio.s2)
                Text(Formato.moneda(esperado))
                    .font(V4Taq.cifra(20))
                    .foregroundStyle(c.tx)
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
            }
            .accessibilityElement(children: .combine)
            Rectangle().fill(c.line).frame(height: 1).accessibilityHidden(true)
            HStack(alignment: .lastTextBaseline, spacing: V4Espacio.s3) {
                Text("Efectivo contado")
                    .font(V4Taq.texto(17))
                    .foregroundStyle(c.tx2)
                    .fixedSize(horizontal: false, vertical: true)
                Spacer(minLength: V4Espacio.s2)
                Text(TaquillaDinero.montoTecleado(contadoTexto))
                    .font(V4Taq.cifra(compacto ? 34 : 44))
                    .foregroundStyle(c.goldText)
                    .lineLimit(1)
                    .minimumScaleFactor(0.5)
            }
            .accessibilityElement(children: .combine)
            .accessibilityIdentifier("taquilla.corte.contado")
        }
        .taqTarjeta(piel, relleno: compacto ? V4Espacio.s4 : V4Espacio.s5)
    }

    private var botonConteo: some View {
        V4Boton(
            titulo: contarPorBilletes ? "Teclear el total" : "Contar billetes",
            estilo: .secundario,
            alto: 52
        ) {
            alternarConteo()
        }
        .disabled(modelo.cerrando)
        .accessibilityIdentifier("taquilla.corte.cerrar.conteo")
    }

    /// «Diferencia» en vivo: «Cuadra» en verde; «Falta $20.00» o «Sobra $20.00» en ámbar, con glifo y palabra para que no dependa
    /// solo del color.
    private func lineaDeDiferencia(compacto: Bool) -> some View {
        return HStack(alignment: .center, spacing: V4Espacio.s2) {
            Text("Diferencia")
                .font(V4Taq.texto(17))
                .foregroundStyle(piel.v4.tx2)
            Spacer(minLength: V4Espacio.s2)
            if tono != .sinContar {
                V4Glifo(tono == .cuadra ? "check-circle" : "warning", .relleno, tam: 24)
                    .foregroundStyle(colorDiferencia)
            }
            Text(V4TaqCierre.textoDiferencia(contado: contado, esperado: esperado))
                .font(V4Taq.cifra(compacto ? 26 : 34))
                .foregroundStyle(colorDiferencia)
                .lineLimit(1)
                .minimumScaleFactor(0.6)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, V4Espacio.s1)
        .accessibilityElement(children: .combine)
        .accessibilityIdentifier("taquilla.corte.diferencia")
    }

    private var campoPin: some View {
        return VStack(alignment: .leading, spacing: V4Espacio.s3) {
            // Si el aviso de arriba ya lo dice, no se repite.
            if motivoDelPin != modelo.errorCierre {
                Text(motivoDelPin)
                    .font(V4Taq.texto(17, .semibold))
                    .foregroundStyle(piel.v4.warn)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.horizontal, V4Espacio.s1)
            }
            V4TaqCampoPin(
                titulo: "PIN de gerente",
                texto: $pin,
                error: modelo.pinFallo == .invalido ? "PIN incorrecto." : nil,
                identificador: "taquilla.corte.cerrar.pin"
            )
        }
    }

    private var motivoDelPin: String {
        let sin: Int = modelo.sinRegistrarAlCerrar
        if sin > 0 { return CobroConTerminal.avisoDeCierre(cuantos: sin) }
        if modelo.pinPorRegistrar { return CobroConTerminal.cierreConPorRegistrar }
        if modelo.sinRevisar { return CobroConTerminal.sinRevisarEnServidor }
        return modelo.cierreConSupervisor
            ? TaquillaTextosConflicto.campoPinSupervisor
            : "Con esta diferencia el cierre pide el PIN de tu gerente."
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
        let c: V4Colores = piel.v4
        return VStack(spacing: 0) {
            Rectangle().fill(c.line).frame(height: 1).accessibilityHidden(true)
            ForEach(TaquillaDenominaciones.todas, id: \.self) { valor in
                HStack(spacing: 12) {
                    Text(TaquillaDinero.billete(Double(valor)))
                        .font(V4Taq.cifra(26))
                        .foregroundStyle(c.tx)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    TaquillaContador(
                        valor: conteo[valor] ?? 0,
                        minimo: 0,
                        maximo: 9999,
                        lado: 52,
                        tamanoCifra: 26,
                        nombre: "Piezas de \(valor) pesos",
                        espacio: 8,
                        anchoCifra: 52
                    ) { nuevas in
                        cambiarPiezas(valor, nuevas)
                    }
                }
                .padding(.vertical, 8)
                Rectangle().fill(c.line).frame(height: 1).accessibilityHidden(true)
            }
        }
    }

    /// Abajo, «Cancelar» y «Cerrar turno» (maqueta 68). Con diferencia el botón dice «Cerrar con diferencia»: el monto ya está arriba,
    /// en «Diferencia». Se enciende solo con la cifra contada y no responde mientras se envía (un toque doble no cierra dos veces).
    private var barraCerrar: some View {
        TaquillaBarraInferior(enFilaApaisado: true, enFila: true) {
            V4Boton(titulo: "Cancelar", estilo: .secundario, alto: 56, ancho: false) {
                cerrar()
            }
            .disabled(modelo.cerrando)
            .accessibilityIdentifier("taquilla.hoja.cancelar")
            V4Boton(
                titulo: V4TaqCierre.tituloBoton(tono: tono),
                estilo: .principal,
                alto: 56,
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

    /// Lo que queda «Por revisar» al cerrar con un supervisor: cada venta con monto y folio. La caja no la borra ni dice que está
    /// vendida o devuelta: sigue en proceso y se reenvía sola.
    @ViewBuilder
    private var ventasEnProcesoAlCerrar: some View {
        let ventas: [TaquillaVentaEnCola] = modelo.enProcesoAlCerrar
        if !ventas.isEmpty {
            let c: V4Colores = piel.v4
            VStack(alignment: .leading, spacing: V4Espacio.s2) {
                Text(TaquillaTextosConflicto.tituloDelCortePorRevisar(cantidad: ventas.count))
                    .font(V4Taq.texto(17, .semibold))
                    .foregroundStyle(c.warn)
                ForEach(ventas) { (venta: TaquillaVentaEnCola) in
                    Text(TaquillaTextosConflicto.lineaPorRevisar(venta))
                        .font(V4Taq.texto(17))
                        .foregroundStyle(c.tx)
                        .fixedSize(horizontal: false, vertical: true)
                }
                Text(TaquillaTextosConflicto.enProcesoConsejo)
                    .font(V4Taq.texto(17))
                    .foregroundStyle(c.tx2)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .taqTarjeta(piel, relleno: V4Espacio.s4)
            .accessibilityElement(children: .combine)
            .accessibilityIdentifier("taquilla.corte.cierre.por-revisar")
        }
    }

    /// Maqueta 69: la marca verde, «TURNO CERRADO», el reporte en una tarjeta y «Listo».
    private func reporteFinal(_ reporte: TaquillaCierre) -> some View {
        let c: V4Colores = piel.v4
        return ScrollView {
            VStack(spacing: V4Espacio.s5) {
                V4Glifo("check", .negrita, tam: 52)
                    .foregroundStyle(Color.white)
                    .frame(width: 104, height: 104)
                    .background(Circle().fill(c.ok))
                    .padding(.top, V4Espacio.s10)
                    .accessibilityHidden(true)
                Text("Turno cerrado")
                    .textCase(.uppercase)
                    .font(Font.custom(V4Fuente.anchoBold, size: 44, relativeTo: .largeTitle))
                    .tracking(-1)
                    .foregroundStyle(c.ok)
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityAddTraits(.isHeader)
                    .accessibilityIdentifier("taquilla.corte.cierre.titulo")
                TaquillaReporteCierre(cierre: reporte)
                    .padding(.top, V4Espacio.s2)
                ventasEnProcesoAlCerrar
                V4Boton(titulo: "Listo", estilo: .principal, alto: 56) {
                    modelo.descartarCierre()
                    cerrar()
                }
                .accessibilityIdentifier("taquilla.corte.cierre.listo")
                Text("Entrega el efectivo y el corte a tu supervisor.")
                    .font(V4Taq.texto(17))
                    .foregroundStyle(c.tx2)
                    .multilineTextAlignment(.center)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .padding(.horizontal, V4Espacio.margen)
            .padding(.bottom, V4Espacio.s6)
            .columnaCentrada(maximo: MedidasEquipo.perfilMax)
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
                    .v4Rol(BtLetra.body)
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
            TaqBotonPrincipal(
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
