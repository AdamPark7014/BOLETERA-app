import Observation
import SwiftUI

/// Liga de la lista de espera (`boletera://espera/<token>`): el lugar que se liberó, y cuánto tiempo hay para
/// comprarlo. `GET waitlist/claim/{token}` (público).
/// Contrato real del API: la liga NO trae lugares apartados y «convertirla» la gasta. Por eso esta pantalla
/// solo la lee y manda a la ficha del evento a comprar con el flujo normal, dentro del plazo.
@MainActor
@Observable
final class ReclamoModelo {

    private(set) var estado: EstadoCarga<CompraReclamo> = .inicial
    private(set) var segundos: Int?
    /// La liga ya no existe o venció: no tiene caso reintentar.
    private(set) var ligaMuerta = false

    func cargar(token: String, api: ApiComprador) async {
        if estado.valor == nil { estado = .cargando }
        do {
            let datos = try await api.api.get("waitlist/claim/\(ApiComprador.segmento(token))", auth: false)
            let reclamo = try api.api.decodificar(CompraReclamo.self, de: datos)
            if !CompraReclamoLogica.estaActivo(reclamo) {
                // El API dijo 200 pero con un estado final (ya comprada, cancelada o vencida).
                ligaMuerta = true
                segundos = nil
                estado = .fallo(mensaje: "Esta liga ya se usó o se cerró.", sinSenal: false)
                return
            }
            ligaMuerta = false
            segundos = CompraReclamoLogica.segundosRestantes(reclamo)
            estado = .listo(reclamo)
        } catch {
            if esCancelacion(error) { return }
            if estado.valor != nil { return }
            ligaMuerta = CompraReclamoLogica.esLigaMuerta(error)
            if ligaMuerta {
                estado = .fallo(mensaje: CompraReclamoLogica.textoDeError(error), sinSenal: false)
            } else {
                estado = .desde(error)
            }
        }
    }

    /// Cuenta atrás hasta que se acabe el plazo.
    func correrReloj() async {
        while !Task.isCancelled {
            guard let reclamo = estado.valor else { return }
            segundos = CompraReclamoLogica.segundosRestantes(reclamo)
            if CompraReloj.haVencido(segundos) { return }
            do {
                try await Task.sleep(nanoseconds: 1_000_000_000)
            } catch {
                return
            }
        }
    }
}

/// Cierra la hoja desde la que se abrió una compra (la liga de la lista de espera). Las pantallas de pago
/// lo usan al llevar a la persona a Mis boletos, para no dejar la hoja abierta encima.
private struct CerrarHojaCompraKey: EnvironmentKey {
    static let defaultValue: (() -> Void)? = nil
}

extension EnvironmentValues {
    var cerrarHojaCompra: (() -> Void)? {
        get { self[CerrarHojaCompraKey.self] }
        set { self[CerrarHojaCompraKey.self] = newValue }
    }
}

@MainActor
struct ReclamoEsperaView: View {
    @Environment(SessionStore.self) private var sesion
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    @State private var modelo = ReclamoModelo()
    @State private var abrirEvento = false
    let token: String

    init(token: String) {
        self.token = token
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    EncabezadoPantalla(titulo: "Lista de espera", subtitulo: "Se liberó un lugar para ti")
                    cuerpo
                }
                .padding(16)
                .padding(.bottom, 24)
            }
            .refreshable { await modelo.cargar(token: token, api: sesion.comprador) }
            .background(piel.fondo.ignoresSafeArea())
            .navigationBarTitleDisplayMode(.inline)
            .toolbarBackground(piel.fondo, for: .navigationBar)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("Cerrar") { cerrar() }
                        .font(Tipografia.texto(16, .semibold))
                        .foregroundStyle(piel.acento)
                        .frame(minWidth: 44, minHeight: 44)
                }
            }
            .navigationDestination(isPresented: $abrirEvento) {
                destinoEvento
            }
        }
        .environment(\.cerrarHojaCompra, { cerrar() })
        .presentationDragIndicator(.visible)
        .task { await modelo.cargar(token: token, api: sesion.comprador) }
        // La cuenta atrás arranca cuando hay liga cargada, también si se cargó con «Reintentar» o al jalar.
        .task(id: modelo.estado.valor != nil) { await modelo.correrReloj() }
    }

    @ViewBuilder
    private var cuerpo: some View {
        switch modelo.estado {
        case .inicial, .cargando:
            EstadoCargandoView(texto: "Abriendo tu lugar…")
        case .fallo(let mensaje, let sinSenal):
            if modelo.ligaMuerta {
                EstadoVacioView(
                    icono: "clock.badge.xmark.fill",
                    titulo: "Esta liga ya no sirve",
                    detalle: mensaje,
                    color: ColorModulo.ambar,
                    accionTitulo: "Cerrar",
                    accion: { cerrar() }
                )
            } else {
                EstadoErrorView(mensaje: mensaje, sinSenal: sinSenal, reintentar: {
                    Task { await modelo.cargar(token: token, api: sesion.comprador) }
                })
            }
        case .listo(let reclamo):
            ReclamoContenido(
                reclamo: reclamo,
                segundos: modelo.segundos,
                continuar: { abrirEvento = true }
            )
        }
    }

    @ViewBuilder
    private var destinoEvento: some View {
        if let reclamo = modelo.estado.valor, let slug = reclamo.slugEvento {
            EventoDetalleView(slug: slug, ofertaSugerida: reclamo.ofertaId)
        } else {
            EstadoVacioView(
                icono: "ticket.fill",
                titulo: "Busca el evento en la cartelera",
                detalle: "No pudimos abrir el evento desde esta liga.",
                color: ColorModulo.oro
            )
        }
    }
}

/// Lo que dice la liga: evento, boletos, precio y tiempo.
struct ReclamoContenido: View {
    @Environment(\.piel) private var piel
    let reclamo: CompraReclamo
    let segundos: Int?
    let continuar: () -> Void

    private var vencida: Bool { CompraReloj.haVencido(segundos) }

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            datos
            if vencida {
                BannerAviso(
                    texto: "Se acabó el tiempo de esta liga. Todavía puedes ver el evento; si hay boletos, se compran con el precio de hoy.",
                    tipo: .aviso
                )
            }
            if reclamo.slugEvento != nil {
                BotonPrincipal(
                    titulo: vencida ? "Ver el evento" : "Continuar con la compra",
                    icono: "ticket.fill"
                ) {
                    continuar()
                }
            }
            Text("Esta liga solo te da un tiempo para comprar. El precio final y los cargos los calcula el servidor al pagar.")
                .font(Tipografia.texto(12))
                .foregroundStyle(piel.tintaSuave)
        }
    }

    private var datos: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .top, spacing: 12) {
                CarteleraCartel(
                    url: Configuracion.urlImagen(reclamo.imagenEvento),
                    categoria: nil,
                    id: reclamo.slugEvento ?? reclamo.tituloEvento
                )
                .frame(width: 64, height: 84)
                .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
                VStack(alignment: .leading, spacing: 4) {
                    Text(reclamo.tituloEvento)
                        .font(Tipografia.texto(18, .bold))
                        .foregroundStyle(piel.tinta)
                        .lineLimit(3)
                    Text(CompraTextos.boletos(reclamo.cantidad))
                        .font(Tipografia.texto(15, .semibold))
                        .foregroundStyle(piel.acento)
                    if let precio = reclamo.precio {
                        Text("Precio base: " + Formato.precio(precio) + " por boleto")
                            .font(Tipografia.cifra(13, .regular))
                            .foregroundStyle(piel.tintaSuave)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            if let correo = reclamo.correoOculto, !correo.isEmpty {
                CarteleraDato(icono: "envelope.fill", color: ColorModulo.azul, texto: "Reservado para " + correo)
            }
            reloj
        }
        .tarjeta(piel)
    }

    @ViewBuilder
    private var reloj: some View {
        if let segundos {
            if vencida {
                HStack(spacing: 8) {
                    Image(systemName: "lock.fill").foregroundStyle(piel.peligro)
                    Text("Venció")
                        .font(Tipografia.texto(15, .bold))
                        .foregroundStyle(piel.peligro)
                }
            } else {
                HStack(spacing: 8) {
                    Image(systemName: "timer")
                        .foregroundStyle(CompraReloj.estaPorVencer(segundos) ? piel.peligro : ColorModulo.ambar)
                    Text("Te quedan " + CompraReloj.texto(segundos) + " para comprar")
                        .font(Tipografia.cifra(15, .semibold))
                        .foregroundStyle(CompraReloj.estaPorVencer(segundos) ? piel.peligro : piel.tinta)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .accessibilityElement(children: .combine)
            }
        }
    }
}
