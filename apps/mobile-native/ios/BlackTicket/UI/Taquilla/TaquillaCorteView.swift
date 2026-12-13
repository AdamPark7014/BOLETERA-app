import SwiftUI

/// Corte: cuánto efectivo debe haber en la caja, cómo va el turno y el cierre.
/// Se actualiza solo cada 30 segundos mientras la pantalla está a la vista, y al jalar hacia abajo.
@MainActor
struct TaquillaCorteView: View {
    @Environment(\.piel) private var piel
    let caja: TaquillaCaja
    let modelo: TaquillaCorteModelo

    @State private var mostrarCierre = false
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
                .padding(16)
            }
            .refreshable { await modelo.cargar() }
            .background(piel.fondo.ignoresSafeArea())
            .toolbar(.hidden, for: .navigationBar)
            .safeAreaInset(edge: .bottom, spacing: 0) { barraCerrar }
        }
        .task(id: claveTarea) { await refrescar() }
        .sheet(isPresented: $mostrarCierre, onDismiss: { modelo.descartarCierre() }) { hojaCierre }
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
                if r.retiros > 0 {
                    TaquillaFilaDato(titulo: "Retiros de caja", valor: Formato.moneda(r.retiros))
                }
                TaquillaFilaDato(titulo: "Ventas con tarjeta", valor: Formato.moneda(r.tarjeta))
                TaquillaFilaDato(titulo: "Cortesías", valor: Formato.entero(r.cortesias))
                Divider().overlay(piel.borde)
                TaquillaFilaDato(titulo: "Total vendido", valor: Formato.moneda(r.ventaTotal), resaltar: true)
                TaquillaFilaDato(titulo: "Ventas", valor: Formato.entero(r.transacciones))
                if r.inicio != nil {
                    TaquillaFilaDato(titulo: "Turno abierto desde", valor: Formato.hora(iso: r.inicio))
                }
            }
            .tarjeta(piel)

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
        return partes.joined(separator: " · ")
    }

    // MARK: Cerrar

    @ViewBuilder
    private var barraCerrar: some View {
        if caja.abierta, let resumen = modelo.estado.valor {
            TaquillaBarraInferior {
                BotonPrincipal(titulo: "Cerrar caja", icono: "lock.fill", alto: 64, tamano: 19) {
                    cierreEsperado = resumen.efectivoEsperado
                    cierreUmbral = resumen.umbralPin
                    modelo.empezarCierre()
                    mostrarCierre = true
                }
            }
        }
    }

    private var hojaCierre: some View {
        TaquillaCierreHoja(modelo: modelo, esperado: cierreEsperado, umbral: cierreUmbral)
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
            HStack(alignment: .firstTextBaseline, spacing: 12) {
                Text(TaquillaCorteLogica.etiqueta(cierre.diferencia))
                    .font(Tipografia.texto(19, .bold))
                    .foregroundStyle(colorDiferencia)
                    .frame(maxWidth: .infinity, alignment: .leading)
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
                    Text("$" + (contadoTexto.isEmpty ? "0" : contadoTexto))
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
                TaquillaTeclado(texto: $contadoTexto)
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
                texto: "La diferencia pasa de \(Formato.moneda(umbral, centavos: false)). Pide el PIN al gerente para cerrar.",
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

    private var barraCerrar: some View {
        TaquillaBarraInferior {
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
            TaquillaBarraInferior {
                BotonPrincipal(titulo: "Listo", icono: "checkmark", alto: 64, tamano: 19) {
                    modelo.descartarCierre()
                    cerrar()
                }
            }
        }
    }
}
