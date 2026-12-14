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
    let caja: TaquillaCaja
    let modelo: TaquillaCorteModelo

    @State private var mostrarCierre = false
    @State private var mostrarRetiro = false
    @State private var cierreEsperado: Double = 0
    @State private var cierreUmbral: Double = 50

    /// Cambia cuando cambia la cuenta o el turno: el ciclo de refresco vuelve a empezar.
    private var claveTarea: String {
        let sesion: String = caja.turno?.sessionId ?? ""
        return "\(caja.generacion)|" + sesion
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 14) {
                    TaquillaCabecera(titulo: "Corte", subtitulo: caja.subtitulo, sinSenal: caja.sinSenal)
                    contenido
                }
                // El mismo ancho máximo y la misma x de título que Vender, Entregar y Perfil (TQ-09).
                .taquillaColumna()
            }
            .refreshable { await modelo.cargar() }
            .background(piel.fondo.ignoresSafeArea())
            .toolbar(.hidden, for: .navigationBar)
            .safeAreaInset(edge: .bottom, spacing: 0) { barraCerrar }
        }
        .task(id: claveTarea) { await refrescar() }
        .sheet(isPresented: $mostrarCierre, onDismiss: { modelo.descartarCierre() }) { hojaCierre }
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

    private func empezarCierre(con resumen: TaquillaResumen) {
        cierreEsperado = resumen.efectivoEsperado
        cierreUmbral = resumen.umbralPin
        modelo.empezarCierre()
        mostrarCierre = true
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
    private var contenido: some View {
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
                resumenDelTurno(resumen)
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

    private func resumenDelTurno(_ r: TaquillaResumen) -> some View {
        VStack(spacing: 14) {
            VStack(alignment: .leading, spacing: 4) {
                Text("Efectivo que debe haber en caja")
                    .font(Tipografia.texto(19, .semibold))
                    .foregroundStyle(piel.tintaSuave)
                Text(Formato.moneda(r.efectivoEsperado))
                    .font(Tipografia.cifra(56))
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

            BotonSecundario(titulo: "Retirar efectivo de la caja", icono: "arrow.down.to.line", alto: 64, tamano: 19) {
                modelo.empezarRetiro()
                mostrarRetiro = true
            }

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
                Text(detalle(de: venta))
                    .font(Tipografia.texto(17))
                    .foregroundStyle(piel.tintaSuave)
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
        return partes.joined(separator: " · ")
    }

    // MARK: Cerrar

    /// «Cerrar caja»: botón de peligro (contorno y letra rojos), del ancho de la columna y con menos peso que «Cobrar».
    @ViewBuilder
    private var barraCerrar: some View {
        if caja.abierta, let resumen = modelo.estado.valor {
            TaquillaBarraInferior {
                BotonSecundario(titulo: "Cerrar caja", icono: "lock.fill", color: piel.peligroTexto, alto: 64, tamano: 19) {
                    empezarCierre(con: resumen)
                }
                .accessibilityIdentifier("taquilla.corte.cerrar-caja")
                .frame(maxWidth: MedidasEquipo.perfilMax - 2 * Esp.margen)
                .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
    }

    private var hojaCierre: some View {
        TaquillaCierreHoja(modelo: modelo, esperado: cierreEsperado, umbral: cierreUmbral)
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
@MainActor
struct TaquillaCierreHoja: View {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    let modelo: TaquillaCorteModelo
    let esperado: Double
    let umbral: Double

    @State private var contadoTexto = ""
    // El PIN solo vive aquí, en memoria de esta hoja: no se guarda ni se registra en ningún lado.
    @State private var pin = ""
    /// «Contar por billetes y monedas»: piezas de cada denominación; el total pasa solo al efectivo contado.
    @State private var contarPorBilletes = false
    @State private var conteo: [Int: Int] = [:]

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
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                Text("CERRAR CAJA")
                    .font(Tipografia.titulo(34))
                    .foregroundStyle(piel.tinta)
                    .accessibilityAddTraits(.isHeader)
                Text("Cuenta el efectivo del cajón y escríbelo aquí.")
                    .font(Tipografia.texto(17))
                    .foregroundStyle(piel.tintaSuave)

                VStack(alignment: .leading, spacing: 4) {
                    Text("Debe haber")
                        .font(Tipografia.texto(17, .semibold))
                        .foregroundStyle(piel.tintaSuave)
                    Text(Formato.moneda(esperado))
                        .font(Tipografia.cifra(36))
                        .foregroundStyle(piel.tinta)
                }
                .tarjeta(piel)
                .accessibilityElement(children: .combine)

                VStack(alignment: .leading, spacing: 4) {
                    Text("Efectivo contado")
                        .font(Tipografia.texto(17, .semibold))
                        .foregroundStyle(piel.tintaSuave)
                    Text(TaquillaDinero.montoTecleado(contadoTexto))
                        .font(Tipografia.cifra(52))
                        .foregroundStyle(piel.tinta)
                        .lineLimit(1)
                        .minimumScaleFactor(0.6)
                    textoDiferencia
                }
                .tarjeta(piel)

                if let error = modelo.errorCierre {
                    BannerAviso(texto: error, tipo: .error, tamano: 17)
                }
                if pedirPin {
                    campoPin
                }
                if contarPorBilletes {
                    filasDeBilletes
                } else {
                    TaquillaTeclado(texto: $contadoTexto)
                }
                BotonSecundario(
                    titulo: contarPorBilletes ? "Escribir el total" : "Contar por billetes y monedas",
                    icono: contarPorBilletes ? "keyboard" : "banknote",
                    alto: 56,
                    tamano: 17
                ) {
                    alternarConteo()
                }
            }
            .padding(16)
        }
        .scrollDismissesKeyboard(.interactively)
        .safeAreaInset(edge: .bottom, spacing: 0) { barraCerrar }
    }

    @ViewBuilder
    private var textoDiferencia: some View {
        if contado == nil {
            Text("Escribe cuánto efectivo contaste.")
                .font(Tipografia.texto(17))
                .foregroundStyle(piel.tintaSuave)
        } else {
            Text(TaquillaCorteLogica.etiqueta(diferencia) + " " + Formato.moneda(abs(diferencia)))
                .font(Tipografia.texto(21, .bold))
                .foregroundStyle(colorDiferencia)
        }
    }

    private var campoPin: some View {
        VStack(alignment: .leading, spacing: 8) {
            BannerAviso(
                texto: "La diferencia pasa de \(Formato.moneda(umbral)). Pide el PIN al gerente para cerrar.",
                tipo: .aviso,
                tamano: 17
            )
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

    private var barraCerrar: some View {
        TaquillaBarraInferior(enFilaApaisado: true) {
            BotonPrincipal(titulo: "Cerrar caja", icono: "lock.fill", cargando: modelo.cerrando, alto: 64, tamano: 19) {
                enviar()
            }
            .disabled(!puedeEnviar)
            BotonTexto(titulo: "Cancelar", color: piel.tintaSuave, tamano: 17) {
                cerrar()
            }
            .disabled(modelo.cerrando)
        }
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
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                Text("RETIRAR EFECTIVO")
                    .font(Tipografia.titulo(34))
                    .foregroundStyle(piel.tinta)
                    .accessibilityAddTraits(.isHeader)
                Text("Queda en el corte del turno y baja el efectivo que debe haber en caja.")
                    .font(Tipografia.texto(17))
                    .foregroundStyle(piel.tintaSuave)
                VStack(alignment: .leading, spacing: 4) {
                    Text("Monto a retirar")
                        .font(Tipografia.texto(17, .semibold))
                        .foregroundStyle(piel.tintaSuave)
                    Text(TaquillaDinero.montoTecleado(montoTexto))
                        .font(Tipografia.cifra(52))
                        .foregroundStyle(piel.acento)
                        .lineLimit(1)
                        .minimumScaleFactor(0.6)
                }
                .tarjeta(piel)
                .accessibilityElement(children: .combine)
                TaquillaTeclado(texto: $montoTexto)
                CampoBT(
                    titulo: "Nota (opcional)",
                    texto: $nota,
                    marcador: "A dónde va el efectivo",
                    tamano: 19,
                    formato: { String($0.prefix(80)) }
                )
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
                if let error = modelo.errorRetiro {
                    BannerAviso(texto: error, tipo: .error, tamano: 17)
                }
            }
            .padding(16)
        }
        .scrollDismissesKeyboard(.interactively)
        .background(piel.fondo.ignoresSafeArea())
        .safeAreaInset(edge: .bottom, spacing: 0) { barra }
        .presentationDetents([.large])
        .presentationDragIndicator(.visible)
        .interactiveDismissDisabled(modelo.retirando)
    }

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
            BotonTexto(titulo: "Cancelar", color: piel.tintaSuave, tamano: 17) {
                cerrar()
            }
            .disabled(modelo.retirando)
        }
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
