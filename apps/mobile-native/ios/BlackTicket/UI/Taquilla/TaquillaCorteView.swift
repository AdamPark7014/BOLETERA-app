import SwiftUI

/// Corte: cuánto efectivo debe haber en la caja, cómo va el turno y el cierre.
/// Se actualiza solo cada 30 segundos mientras la pantalla está a la vista, y al jalar hacia abajo.
///
/// El dinero (fondo, ventas, retiros, total) va en una tarjeta y los conteos («4 ventas», «0 cortesías») y la hora de
/// inicio en otra: un conteo no se lee como una cifra de dinero. La hora va en 12 horas, como en el resto de la app.
/// «Cerrar caja» es un botón de peligro con contorno rojo (menos peso que «Cobrar») y del ancho de la columna.
@MainActor
struct TaquillaCorteView: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    let caja: TaquillaCaja
    let modelo: TaquillaCorteModelo

    @State private var mostrarRetiro = false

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
                    VStack(spacing: 14) {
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
        .sheet(item: cierrePedido, onDismiss: { modelo.descartarCierre() }) { (base: TaquillaBaseCierre) in
            hojaCierre(base)
        }
        .sheet(isPresented: $mostrarRetiro) { hojaRetiro }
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
    /// que Corte tiene a la vista: no hay un valor aparte que pueda estar sin cargar (TQ3-03).
    private func empezarCierre(con resumen: TaquillaResumen) {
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
            if let aviso = modelo.avisoRefresco {
                BannerAviso(texto: aviso + " Se muestran los datos de la última vez.", tipo: .aviso, tamano: 17)
            }
            switch modelo.estado {
            case .inicial, .cargando:
                TaquillaCargando(texto: "Cargando el corte…")
            case .fallo(let mensaje, let sinSenal):
                TaquillaMensaje(
                    icono: sinSenal ? "wifi.slash" : "exclamationmark.triangle.fill",
                    titulo: sinSenal ? "Sin señal" : "No se pudo cargar",
                    detalle: mensaje,
                    tono: .aviso,
                    accionTitulo: "Reintentar",
                    accion: { Task { await modelo.cargar() } }
                )
            case .listo(let resumen):
                resumenDelTurno(resumen, dosPaneles: dosPaneles)
            }
        } else {
            cajaCerrada
        }
    }

    private var cajaCerrada: some View {
        VStack(spacing: 14) {
            TaquillaMensaje(
                icono: "lock.fill",
                titulo: "Caja cerrada",
                detalle: "Abre la caja para vender y ver el corte del turno.",
                accionTitulo: "Abrir caja",
                accion: { caja.pedirApertura = true }
            )
            if let ultimo = modelo.ultimoCierre {
                VStack(alignment: .leading, spacing: 8) {
                    Text("Último corte")
                        .font(Tipografia.texto(17, .semibold))
                        .foregroundStyle(piel.tintaSuave)
                    TaquillaReporteCierre(cierre: ultimo)
                }
            }
        }
    }

    // MARK: Resumen

    /// De pie: todo en una columna (lo del dinero, «Retirar efectivo» y las últimas ventas). En un iPad: dos paneles.
    @ViewBuilder
    private func resumenDelTurno(_ r: TaquillaResumen, dosPaneles: Bool) -> some View {
        if dosPaneles {
            HStack(alignment: .top, spacing: Esp.l) {
                panelDelDinero(r, dosPaneles: true)
                    .frame(maxWidth: .infinity, alignment: .topLeading)
                panelDeAcciones(r, dosPaneles: true)
                    .frame(maxWidth: .infinity, alignment: .topLeading)
            }
        } else {
            VStack(spacing: 14) {
                panelDelDinero(r, dosPaneles: false)
                panelDeAcciones(r, dosPaneles: false)
            }
        }
    }

    /// Lo que ya se juntó: el efectivo que debe haber, el dinero del turno, los conteos y el aviso de turno largo.
    private func panelDelDinero(_ r: TaquillaResumen, dosPaneles: Bool) -> some View {
        VStack(spacing: 14) {
            VStack(alignment: .leading, spacing: 4) {
                Text("Efectivo que debe haber en caja")
                    .font(Tipografia.texto(19, .semibold))
                    .foregroundStyle(piel.tintaSuave)
                Text(Formato.moneda(r.efectivoEsperado))
                    .font(dosPaneles ? Tipografia.fijo(64).monospacedDigit() : Tipografia.cifra(56))
                    .foregroundStyle(piel.acento)
                    .lineLimit(1)
                    .minimumScaleFactor(0.5)
                Text("Fondo más ventas en efectivo, menos retiros.")
                    .font(Tipografia.texto(17))
                    .foregroundStyle(piel.tintaSuave)
            }
            .tarjeta(piel)
            .accessibilityElement(children: .combine)

            VStack(spacing: 12) {
                TaquillaFilaDato(titulo: "Fondo inicial", valor: Formato.moneda(r.fondo))
                TaquillaFilaDato(titulo: "Ventas en efectivo", valor: Formato.moneda(r.efectivo))
                if r.retiros > 0.004 {
                    TaquillaFilaDato(titulo: "Retiros", valor: "−" + Formato.moneda(r.retiros), color: piel.aviso)
                }
                TaquillaFilaDato(titulo: "Ventas con tarjeta", valor: Formato.moneda(r.tarjeta))
                Divider().overlay(piel.borde)
                TaquillaFilaDato(titulo: "Total vendido", valor: Formato.moneda(r.ventaTotal), resaltar: true)
            }
            .tarjeta(piel)

            // Conteos y hora: aparte del dinero.
            VStack(alignment: .leading, spacing: 12) {
                if r.inicio != nil || caja.inicioDelTurno != nil {
                    Text(TaquillaTextos.desdeCuando(inicio: r.inicio ?? caja.inicioDelTurno))
                        .font(Tipografia.texto(17))
                        .foregroundStyle(piel.tintaSuave)
                        .fixedSize(horizontal: false, vertical: true)
                }
                TaquillaFilaDato(titulo: "Ventas del turno", valor: TaquillaTextos.conteoVentas(r.transacciones))
                TaquillaFilaDato(titulo: "Cortesías", valor: TaquillaTextos.conteoCortesias(r.cortesias))
            }
            .tarjeta(piel)

            if TaquillaTurno.demasiadoLargo(r.inicio ?? caja.inicioDelTurno) {
                BannerAviso(
                    texto: "Este turno lleva más de \(TaquillaTurno.horasTurnoLargo) horas abierto. Conviene cerrarlo y empezar uno nuevo.",
                    tipo: .aviso,
                    tamano: 17
                )
            }
        }
    }

    /// Lo que se hace con la caja: «Retirar efectivo» (de 420 pt como máximo en un iPad) y las últimas ventas.
    private func panelDeAcciones(_ r: TaquillaResumen, dosPaneles: Bool) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            // TQ3-11: con letra grande el texto baja a dos renglones y necesita más alto para no tocar el borde.
            BotonSecundario(
                // TQ3-11: «Retirar efectivo» cabe en un renglón con letra grande; «de la caja» sobraba.
                titulo: "Retirar efectivo",
                icono: "arrow.down.to.line",
                alto: Adaptable.esLetraGrande(tamanoLetra) ? 88 : 64,
                tamano: 19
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

    private func recientes(_ ventas: [TaquillaVentaReciente]) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Últimas ventas")
                .font(Tipografia.texto(17, .semibold))
                .foregroundStyle(piel.tintaSuave)
            if ventas.isEmpty {
                Text("Todavía no hay ventas en este turno.")
                    .font(Tipografia.texto(17))
                    .foregroundStyle(piel.tintaSuave)
                    .tarjeta(piel)
            } else {
                ForEach(ventas) { venta in
                    filaVenta(venta)
                }
            }
        }
    }

    private func filaVenta(_ venta: TaquillaVentaReciente) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                Text(venta.funcion.isEmpty ? "Venta" : venta.funcion)
                    .font(Tipografia.texto(19, .semibold))
                    .foregroundStyle(piel.tinta)
                    .lineLimit(2)
                // TQ3-11: «1:25 p. m. · 1 boleto · Efectivo» en un renglón o una parte por renglón; sin «·» colgado.
                TaquillaLineaDePartes(texto: detalle(de: venta))
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            Text(Formato.moneda(venta.total))
                .font(Tipografia.cifra(24, .semibold))
                .foregroundStyle(piel.tinta)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
        }
        .tarjeta(piel, relleno: 14)
        .accessibilityElement(children: .combine)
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

    /// «Cerrar caja»: botón de peligro (contorno y letra rojos), del ancho de la columna y con menos peso que «Cobrar».
    /// En un iPad el botón mide 420 pt como máximo y queda pegado a la izquierda, bajo «Efectivo que debe haber en caja»
    /// (lo que se cuenta antes de cerrar); de pie sigue siendo del ancho de la columna.
    @ViewBuilder
    private func barraCerrar(dosPaneles: Bool) -> some View {
        if caja.abierta, let resumen = modelo.estado.valor {
            let columna: CGFloat = TaquillaMostrador.anchoDeColumna(dosPaneles: dosPaneles) - 2 * Esp.margen
            let ancho: CGFloat = dosPaneles ? TaquillaMostrador.anchoBoton : columna
            TaquillaBarraInferior {
                BotonSecundario(titulo: "Cerrar caja", icono: "lock.fill", color: piel.peligroTexto, alto: 64, tamano: 19) {
                    empezarCierre(con: resumen)
                }
                .accessibilityIdentifier("taquilla.corte.cerrar-caja")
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

// MARK: Reporte

/// Esperado, contado y diferencia de un corte ya hecho.
@MainActor
struct TaquillaReporteCierre: View {
    @Environment(\.piel) private var piel
    let cierre: TaquillaCierre

    private var colorDiferencia: Color {
        if abs(cierre.diferencia) < 0.005 { return piel.exito }
        return cierre.diferencia > 0 ? piel.aviso : piel.peligro
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            TaquillaFilaDato(titulo: "Efectivo esperado", valor: Formato.moneda(cierre.esperado))
            TaquillaFilaDato(titulo: "Efectivo contado", valor: Formato.moneda(cierre.contado))
            EtiquetaValorBT(espacio: 12) {
                Text(TaquillaCorteLogica.etiqueta(cierre.diferencia))
                    .font(Tipografia.texto(19, .bold))
                    .foregroundStyle(colorDiferencia)
                    .fixedSize(horizontal: false, vertical: true)
            } valor: {
                Text(Formato.moneda(abs(cierre.diferencia)))
                    .font(Tipografia.cifra(32))
                    .foregroundStyle(colorDiferencia)
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
            }
            .accessibilityElement(children: .combine)
            Divider().overlay(piel.borde)
            TaquillaFilaDato(titulo: "Total vendido", valor: Formato.moneda(cierre.ventaTotal))
            TaquillaFilaDato(titulo: "Ventas", valor: Formato.entero(cierre.transacciones))
        }
        .tarjeta(piel)
    }
}

// MARK: Hoja de cierre

/// Cierre de caja: se cuenta el efectivo con el teclado grande y se ve la diferencia al instante.
/// El PIN de gerente solo aparece si la diferencia pasa del umbral del servidor.
///
/// TQ3-02: el teclado completo y el campo del PIN se ven SIN desplazar (reparto de `TaquillaHojaDinero`); «Cancelar» va
/// en el título y abajo queda un solo botón, «Cerrar caja», como inset real de la hoja. En horizontal y en iPad el
/// resumen va a la izquierda y el teclado a la derecha.
/// TQ3-03: «Debe haber» sale de `base`, la misma cifra que Corte dibuja («Efectivo que debe haber en caja»): viaja con la
/// hoja y, mientras está abierta, sigue al último resumen. Nunca es un valor aparte que pueda estar sin cargar.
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

    private var colorDiferencia: Color {
        if abs(diferencia) < 0.005 { return piel.exito }
        return diferencia > 0 ? piel.aviso : piel.peligro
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
        VStack(alignment: .leading, spacing: 8) {
            TaquillaTituloHoja(
                titulo: "CERRAR CAJA",
                tamano: compacto ? 28 : 34,
                deshabilitado: modelo.cerrando
            ) {
                cerrar()
            }
            if !compacto {
                Text("Cuenta el efectivo del cajón y escríbelo aquí.")
                    .font(Tipografia.texto(17))
                    .foregroundStyle(piel.tintaSuave)
                    .fixedSize(horizontal: false, vertical: true)
            }
            TaquillaFilaDato(titulo: "Debe haber", valor: Formato.moneda(esperado), resaltar: true)
                .tarjeta(piel, relleno: compacto ? 12 : 16)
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

    /// El efectivo contado, su diferencia y, a un lado, el cambio entre teclear el total y contar por billetes.
    private func tarjetaContado(compacto: Bool) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .center, spacing: 8) {
                    etiquetaContado
                    Spacer(minLength: 8)
                    botonConteo
                }
                VStack(alignment: .leading, spacing: 0) {
                    etiquetaContado
                    botonConteo
                }
            }
            Text(TaquillaDinero.montoTecleado(contadoTexto))
                .font(Tipografia.cifra(compacto ? 40 : 52))
                .foregroundStyle(piel.tinta)
                .lineLimit(1)
                .minimumScaleFactor(0.6)
            textoDiferencia
        }
        .tarjeta(piel, relleno: compacto ? 12 : 16)
    }

    private var etiquetaContado: some View {
        Text("Efectivo contado")
            .font(Tipografia.texto(17, .semibold))
            .foregroundStyle(piel.tintaSuave)
    }

    private var botonConteo: some View {
        BotonTexto(
            titulo: contarPorBilletes ? "Escribir el total" : "Contar billetes",
            color: piel.acento,
            tamano: 17
        ) {
            alternarConteo()
        }
        .disabled(modelo.cerrando)
    }

    @ViewBuilder
    private var textoDiferencia: some View {
        if contado == nil {
            Text("Escribe cuánto efectivo contaste.")
                .font(Tipografia.texto(17))
                .foregroundStyle(piel.tintaSuave)
                .fixedSize(horizontal: false, vertical: true)
        } else {
            Text(TaquillaCorteLogica.etiqueta(diferencia) + " " + Formato.moneda(abs(diferencia)))
                .font(Tipografia.texto(21, .bold))
                .foregroundStyle(colorDiferencia)
        }
    }

    private var campoPin: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("La diferencia pasa de \(Formato.moneda(umbral)): pide el PIN al gerente para cerrar.")
                .font(Tipografia.texto(17, .semibold))
                .foregroundStyle(piel.aviso)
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
                        .font(Tipografia.cifra(24, .semibold))
                        .foregroundStyle(piel.tinta)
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
        .tarjeta(piel)
    }

    /// Un solo botón abajo: «Cerrar caja» en el rojo de peligro (el mismo del contorno de «Cerrar caja» en Corte).
    /// «Cancelar» está en el título.
    private var barraCerrar: some View {
        TaquillaBarraInferior(enFilaApaisado: true) {
            BotonBT(
                titulo: "Cerrar caja",
                estilo: .primario,
                icono: "lock.fill",
                cargando: modelo.cerrando,
                peligro: true,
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
        let texto = contadoTexto
        let pinActual = pin
        Task {
            await modelo.cerrar(contadoTexto: texto, pin: pinActual)
        }
    }

    // MARK: Reporte final

    private func reporteFinal(_ reporte: TaquillaCierre) -> some View {
        ScrollView {
            VStack(spacing: 14) {
                Image(systemName: "checkmark.circle.fill")
                    .font(.system(size: 76))
                    .foregroundStyle(piel.exito)
                    .padding(.top, 24)
                Text("Caja cerrada")
                    .font(Tipografia.texto(26, .bold))
                    .foregroundStyle(piel.tinta)
                TaquillaReporteCierre(cierre: reporte)
            }
            .padding(16)
            .columnaCentrada(maximo: MedidasEquipo.perfilMax)
        }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            TaquillaBarraInferior(enFilaApaisado: true) {
                BotonPrincipal(titulo: "Listo", icono: "checkmark", alto: 64, tamano: 19) {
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
        VStack(alignment: .leading, spacing: 8) {
            TaquillaTituloHoja(
                titulo: "RETIRAR EFECTIVO",
                tamano: compacto ? 28 : 34,
                deshabilitado: modelo.retirando
            ) {
                cerrar()
            }
            if !compacto {
                Text("Queda en el corte del turno y baja el efectivo que debe haber en caja.")
                    .font(Tipografia.texto(17))
                    .foregroundStyle(piel.tintaSuave)
                    .fixedSize(horizontal: false, vertical: true)
            }
            TaquillaImporte(
                titulo: "Monto a retirar",
                valor: TaquillaDinero.montoTecleado(montoTexto),
                color: piel.acento,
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
                icono: "arrow.down.to.line",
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
