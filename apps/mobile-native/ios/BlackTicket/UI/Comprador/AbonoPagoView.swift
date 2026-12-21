import SwiftUI
import UIKit

/// «Pago de tu abono»: cómo va el pago, el importe exacto y lo que hay que hacer (abrir el banco, transferir por SPEI,
/// pagar en OXXO). Mientras está pendiente pregunta al API cada 4 segundos; el banco se abre solo una vez.
/// Port de `AbonoPagoScreen` (Android, `ui/AbonosScreens.kt`).
@MainActor
struct AbonoPagoView: View {
    @Environment(\.piel) private var piel
    @Environment(SessionStore.self) private var sesion
    @Environment(\.scenePhase) private var fase

    let modelo: AbonosModelo
    let publicId: String

    @State private var paginaBanco: ReventaPaginaPago?
    /// Sube al tocar «Reintentar»: reinicia el sondeo aunque el anterior ya se hubiera detenido.
    @State private var reintento = 0

    private var pago: PagoAbono { modelo.pago }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                EncabezadoPantalla(titulo: "Pago de tu abono", subtitulo: pago.compra?.nombre)
                contenido
            }
            .padding(.horizontal, Esp.margen)
            .padding(.top, Esp.mini)
            .padding(.bottom, Esp.xl)
            .compradorAnchoLegible(Adaptable.anchoForma)
        }
        .scrollIndicators(.hidden)
        .refreshable { await modelo.refrescarPago(api: sesion.comprador, publicId: publicId) }
        .background(piel.fondo.ignoresSafeArea())
        .ocultaBarraInferior()
        .navigationTitle("")
        .navigationBarTitleDisplayMode(.inline)
        .toolbarBackground(piel.fondo, for: .navigationBar)
        .toolbarColorScheme(piel.esquema, for: .navigationBar)
        // Con la app en segundo plano no se pregunta; al volver se lee de inmediato.
        .task(id: "\(publicId)|\(fase == .active)|\(reintento)") {
            guard fase == .active else { return }
            await sondear()
        }
        .onChange(of: pago.compra?.estado) { (_: EstadoCompraAbono?, nuevo: EstadoCompraAbono?) in
            // VoiceOver anuncia el cambio sin que la persona tenga que buscarlo.
            if let nuevo {
                UIAccessibility.post(notification: .announcement, argument: Abonos.tituloEstado(nuevo))
                // Si el banco sigue abierto y el pago ya se acreditó (o se rechazó), no hay nada más que hacer ahí.
                if nuevo != .pendiente { paginaBanco = nil }
            }
        }
        .sheet(item: $paginaBanco, onDismiss: { alCerrarBanco() }) { (pagina: ReventaPaginaPago) in
            CheckoutBancoHoja(url: pagina.url)
        }
    }

    // MARK: Sondeo

    /// Primero abre el banco (si toca, una sola vez) con lo que ya se sabe de la compra; después lee el estado y, mientras
    /// siga pendiente, vuelve a leerlo cada 4 segundos. Al salir de la pantalla la tarea se cancela sola.
    private func sondear() async {
        abrirBancoSiToca()
        await modelo.refrescarPago(api: sesion.comprador, publicId: publicId)
        abrirBancoSiToca()
        while !Task.isCancelled, modelo.pago.sigueEsperando {
            try? await Task.sleep(nanoseconds: UInt64(Abonos.sondeoSegundos) * 1_000_000_000)
            if Task.isCancelled { break }
            await modelo.refrescarPago(api: sesion.comprador, publicId: publicId)
        }
    }

    private func abrirBancoSiToca() {
        if let url = modelo.urlDelBancoPorAbrir() {
            paginaBanco = ReventaPaginaPago(url: url)
        }
    }

    /// Al cerrar el banco se revisa el pago en seguida, sin esperar los 4 segundos.
    private func alCerrarBanco() {
        Task { await modelo.refrescarPago(api: sesion.comprador, publicId: publicId) }
    }

    // MARK: Contenido

    @ViewBuilder
    private var contenido: some View {
        if let compra = pago.compra {
            VStack(alignment: .leading, spacing: 14) {
                AbonoEstadoTarjeta(compra: compra)
                AbonoImporteTarjeta(compra: compra)
                if compra.demo {
                    BannerAviso(texto: "Modo demo: datos de prueba, no transfieras dinero real.", tipo: .info)
                }
                if let error = pago.error {
                    BannerAviso(
                        texto: error.esSinSenal
                            ? "Sin señal. Seguimos intentando."
                            : "No pudimos revisar el pago. Seguimos intentando.",
                        tipo: .aviso
                    )
                }
                if let errorSimular = pago.errorSimular {
                    BannerAviso(texto: errorSimular, tipo: .error)
                }
                botones(compra)
            }
        } else if let error = pago.error {
            VStack(spacing: 8) {
                EstadoErrorView(
                    mensaje: error.esSinSenal
                        ? "Revisa tu conexión e inténtalo otra vez."
                        : "No pudimos cargar este pago.",
                    sinSenal: error.esSinSenal
                ) {
                    reintento += 1
                }
                BotonTexto(titulo: "Volver") { modelo.cerrarPago() }
            }
        } else {
            EsqueletoLista(filas: 2, alto: 110)
        }
    }

    // MARK: Botones por estado

    @ViewBuilder
    private func botones(_ compra: CompraAbono) -> some View {
        switch compra.estado {
        case .pendiente:
            VStack(spacing: 10) {
                if Abonos.debeAbrirBanco(compra), let url = Abonos.urlDelBanco(compra) {
                    BotonPrincipal(titulo: "Abrir el banco", icono: "lock.fill") {
                        paginaBanco = ReventaPaginaPago(url: url)
                    }
                }
                // Solo pruebas: en lo que se publica (Release) este botón no existe, aunque el API diga `demo`.
                #if DEBUG
                if compra.demo {
                    BotonSecundario(titulo: "Simular pago (solo pruebas)", icono: "testtube.2") {
                        Task { await modelo.simularPago(api: sesion.comprador) }
                    }
                    .accessibilityIdentifier("abono.simular-pago")
                    .disabled(pago.simulando)
                    .overlay(alignment: .trailing) {
                        if pago.simulando { ProgressView().padding(.trailing, Esp.m) }
                    }
                }
                #endif
                BotonTexto(titulo: "Revisar si ya se pagó") {
                    Task { await modelo.refrescarPago(api: sesion.comprador, publicId: publicId) }
                }
            }
        case .pagada:
            BotonPrincipal(titulo: "Ver mis abonos", icono: "ticket.fill") {
                modelo.verMisAbonos()
            }
        case .rechazada, .cerrada:
            BotonPrincipal(titulo: "Volver a intentar", icono: "arrow.clockwise") {
                modelo.cerrarPago()
            }
        case .enDevolucion:
            BotonPrincipal(titulo: "Entendido", icono: "checkmark") {
                modelo.cerrarPago()
            }
        }
    }
}

// MARK: Estado del pago

/// «Esperando el pago», «Pagado»…, con la frase que explica qué sigue.
struct AbonoEstadoTarjeta: View {
    @Environment(\.piel) private var piel

    let compra: CompraAbono

    private var color: Color {
        switch compra.estado {
        case .pagada: return piel.exito
        case .pendiente, .enDevolucion: return piel.aviso
        case .rechazada: return piel.peligroTexto
        case .cerrada: return piel.tintaSuave
        }
    }

    private var icono: String {
        switch compra.estado {
        case .pagada: return "checkmark.seal.fill"
        case .pendiente: return "clock.fill"
        case .rechazada: return "xmark.octagon.fill"
        case .enDevolucion: return "arrow.uturn.backward.circle.fill"
        case .cerrada: return "minus.circle.fill"
        }
    }

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            if compra.estado == .pendiente {
                ProgressView()
                    .tint(color)
                    .frame(width: 28, height: 28)
            } else {
                IconoBT(icono, tam: 29)
                    .font(.system(size: 26, weight: .semibold))
                    .foregroundStyle(color)
                    .frame(width: 28, height: 28)
                    .accessibilityHidden(true)
            }
            VStack(alignment: .leading, spacing: 4) {
                Text(Abonos.tituloEstado(compra.estado))
                    .font(Tipo.subtitulo)
                    .foregroundStyle(color)
                Text(Abonos.mensajeEstado(compra))
                    .font(Tipo.cuerpo)
                    .foregroundStyle(piel.tinta)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .tarjeta(piel)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.updatesFrequently)
    }
}

// MARK: Importe y datos de pago

/// El importe exacto y, si el pago sigue pendiente, los datos para pagarlo (CLABE, concepto, referencia: se copian con un toque).
struct AbonoImporteTarjeta: View {
    @Environment(\.piel) private var piel

    let compra: CompraAbono

    private var pendiente: Bool { compra.estado == .pendiente }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            EtiquetaValorBT {
                Text(pendiente ? "Importe exacto" : "Importe")
                    .font(Tipo.secundarioSemi)
                    .foregroundStyle(piel.tintaSuave)
            } valor: {
                Text(Formato.precio(compra.monto))
                    .font(Tipografia.cifra(28))
                    .foregroundStyle(piel.tinta)
            }
            Text("\(Abonos.textoCantidad(compra.cantidad)) · \(compra.nombre)")
                .font(Tipo.secundario)
                .foregroundStyle(piel.tintaSuave)
                .fixedSize(horizontal: false, vertical: true)
            if pendiente {
                fila("Forma de pago", Abonos.etiquetaMetodo(compra.metodo))
                if let vence = compra.venceEn {
                    fila("Paga antes de", Formato.fechaEvento(vence))
                }
                if let clabe = compra.clabe {
                    CheckoutCampoCopiable(titulo: "CLABE", valor: clabe)
                }
                if let concepto = compra.concepto {
                    CheckoutCampoCopiable(titulo: "Concepto", valor: concepto)
                }
                if let referencia = compra.referencia {
                    CheckoutCampoCopiable(titulo: "Referencia", valor: referencia)
                }
            }
        }
        .tarjeta(piel)
    }

    private func fila(_ etiqueta: String, _ valor: String) -> some View {
        EtiquetaValorBT {
            Text(etiqueta)
                .font(Tipo.secundario)
                .foregroundStyle(piel.tintaSuave)
        } valor: {
            Text(valor)
                .font(Tipo.secundarioSemi)
                .foregroundStyle(piel.tinta)
                .multilineTextAlignment(.trailing)
        }
        .accessibilityElement(children: .combine)
    }
}
