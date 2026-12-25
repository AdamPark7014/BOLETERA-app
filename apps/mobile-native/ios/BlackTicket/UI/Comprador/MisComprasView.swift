import SwiftUI

/// «Mis compras» (lámina 149): arriba solo lo que pide algo, luego «En curso» y el «Historial» (`GET orders/mine`).
/// Gemelo de `ui/v4/V4MisCompras.kt` (Android). La regla de negocio vive en el API; aquí solo se arma la pantalla.
///
/// No lleva su propio `NavigationStack`: la empuja el Perfil. Tocar una compra abre su recibo.
@MainActor
@Observable
final class MisComprasModelo {
    var estado: EstadoCarga<[Compra]> = .inicial
    /// Imagen, desglose y lugares de cada compra, por folio (vienen en la misma respuesta de la lista).
    var extras: [String: ExtraDeCompra] = [:]
    /// «Ahora» se toma al cargar la lista: decide qué compras sin pagar siguen apartadas.
    var ahora = Date()
    var recargando = false
    /// El último refresco no tuvo señal y se sigue viendo lo de antes.
    var sinSenalAlRefrescar = false

    func cargar(_ cuenta: ApiCuenta) async {
        guard !recargando else { return }
        recargando = true
        defer { recargando = false }
        // Con datos a la vista no se tapa la lista con el girador: se refresca en silencio y, si falla, se queda lo que había.
        let habia: [Compra]? = estado.valor
        if habia == nil { estado = .cargando }
        do {
            let datos: Data = try await cuenta.api.get("orders/mine")
            extras = ExtraDeCompraParser.extras(datos)
            ahora = Date()
            sinSenalAlRefrescar = false
            estado = .listo(ComprasParser.compras(datos))
        } catch {
            if esCancelacion(error) { return }
            if habia == nil {
                estado = .desde(error)
            } else {
                sinSenalAlRefrescar = (error as? ApiError)?.esSinSenal ?? false
            }
        }
    }

    func compra(folio: String) -> Compra? {
        estado.valor?.first { $0.folio == folio }
    }
}

/// La cuenta para un reembolso que se pide desde el aviso de arriba.
struct CuentaPorDar: Identifiable {
    let folio: String
    let reembolsoId: String
    var id: String { folio + "-" + reembolsoId }
}

@MainActor
struct MisComprasView: View {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    @Environment(SessionStore.self) private var sesion

    /// Lleva a la pestaña de boletos y cierra Mis compras (lo decide quien la empujó).
    var alVerBoletos: () -> Void = {}

    @State private var modelo = MisComprasModelo()
    @State private var abierta: String?
    @State private var porDar: CuentaPorDar?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: V4Espacio.s3) {
                V4CuentaEncabezado(titulo: "Mis compras", subtitulo: "Recibos, reembolsos y facturas") { cerrar() }
                contenido
            }
            .padding(.horizontal, V4Espacio.margen)
            .padding(.top, V4Espacio.s2)
            .padding(.bottom, V4Espacio.s8)
            .compradorAnchoLegible(Adaptable.anchoForma)
        }
        .refreshable { await modelo.cargar(sesion.cuenta) }
        .paginaDeCuentaV4()
        .task { await modelo.cargar(sesion.cuenta) }
        .navigationDestination(item: $abierta) { (folio: String) in
            CompraDetalleView(modelo: modelo, folio: folio, alVerBoletos: alVerBoletos)
        }
        .sheet(item: $porDar) { (pedido: CuentaPorDar) in
            hojaDeCuenta(pedido)
        }
    }

    @ViewBuilder
    private var contenido: some View {
        switch modelo.estado {
        case .inicial, .cargando:
            V4EsqueletoLista(filas: 4, alto: 112)
                .accessibilityLabel("Cargando tus compras")
                .padding(.top, V4Espacio.s2)
        case .fallo(let mensaje, let sinSenal):
            V4EstadoError(mensaje: mensaje, sinSenal: sinSenal) {
                Task { await modelo.cargar(sesion.cuenta) }
            }
        case .listo(let lista):
            if lista.isEmpty {
                V4CuentaVacio(
                    clave: "compras", glifo: "receipt", color: V4Modulos.violeta,
                    titulo: "Aún no tienes compras",
                    detalle: "Cuando compres boletos, aquí verás el recibo, el estado del pago, los reembolsos y podrás pedir tu factura.",
                    accionTitulo: "Ver mis boletos",
                    accion: alVerBoletos
                )
                .padding(.top, V4Espacio.s10 * 2)
            } else {
                listaDe(lista)
            }
        }
    }

    private func listaDe(_ lista: [Compra]) -> some View {
        let ahora: Date = modelo.ahora
        let pendientes: [PendienteDeCompra] = CuentaMaqueta.pendientes(lista, ahora: ahora)
        let vivas: [Compra] = lista.filter { CuentaMaqueta.enCurso($0, ahora: ahora) }
        let historial: [Compra] = lista.filter { !CuentaMaqueta.enCurso($0, ahora: ahora) }
        return LazyVStack(alignment: .leading, spacing: V4Espacio.s3) {
            if modelo.sinSenalAlRefrescar {
                V4LineaSinSenal(texto: "Sin señal: ves lo último que se cargó.")
            }
            ForEach(pendientes) { (p: PendienteDeCompra) in
                aviso(p)
            }
            if !vivas.isEmpty {
                V4CuentaSeccion(titulo: "En curso").padding(.top, V4Espacio.s4)
                ForEach(vivas) { (c: Compra) in fila(c) }
            }
            if !historial.isEmpty {
                V4CuentaSeccion(titulo: "Historial").padding(.top, V4Espacio.s4)
                ForEach(historial) { (c: Compra) in fila(c) }
            }
        }
        .padding(.top, V4Espacio.s2)
    }

    // MARK: Lo que pide algo

    private func aviso(_ p: PendienteDeCompra) -> some View {
        let c: V4Colores = piel.v4
        let esPago: Bool = p.accion == .terminarPago
        return HStack(alignment: .top, spacing: V4Espacio.s3) {
            ZStack {
                Circle().fill(c.warn)
                Text("!")
                    .font(.system(size: 15, weight: .bold))
                    .foregroundStyle(c.oscuro ? Color.black : Color.white)
            }
            .frame(width: 24, height: 24)
            .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 6) {
                Text(p.titulo)
                    .font(V4Rol.fuerte.font)
                    .foregroundStyle(c.tx)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityAddTraits(.isHeader)
                Text(p.detalle)
                    .font(V4Rol.etiqueta.font)
                    .foregroundStyle(c.tx)
                    .fixedSize(horizontal: false, vertical: true)
                V4Boton(
                    titulo: esPago ? "Terminar mi pago" : "Dar mi cuenta",
                    glifo: esPago ? "credit-card" : "bank",
                    estilo: .tonal,
                    alto: V4Espacio.toqueMinimo
                ) {
                    atender(p)
                }
                .padding(.top, 6)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(.horizontal, V4Espacio.s4)
        .padding(.vertical, 14)
        .background(c.warnBg, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
    }

    private func atender(_ p: PendienteDeCompra) {
        switch p.accion {
        case .darCuenta(let reembolsoId):
            porDar = CuentaPorDar(folio: p.folio, reembolsoId: reembolsoId)
        case .terminarPago:
            abierta = p.folio
        }
    }

    @ViewBuilder
    private func hojaDeCuenta(_ pedido: CuentaPorDar) -> some View {
        if let compra = modelo.compra(folio: pedido.folio),
           let reembolso = compra.reembolsos.first(where: { $0.id == pedido.reembolsoId }) {
            CuentaDeReembolsoHoja(compra: compra, reembolso: reembolso) {
                porDar = nil
                Task { await modelo.cargar(sesion.cuenta) }
            }
        }
    }

    private func fila(_ c: Compra) -> some View {
        FilaDeCompra(compra: c, imagen: modelo.extras[c.folio]?.imagen, ahora: modelo.ahora) {
            Haptica.toque(.light)
            abierta = c.folio
        }
    }
}

/// Una compra en la lista: cartel, evento, «2 boletos · sáb 27 feb», lo que se pagó y cómo va.
private struct FilaDeCompra: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamano
    let compra: Compra
    let imagen: String?
    let ahora: Date
    let alTocar: () -> Void

    var body: some View {
        Button(action: alTocar) {
            V4Tarjeta(relleno: 0) {
                Group {
                    if Adaptable.esLetraGrande(tamano) {
                        VStack(alignment: .leading, spacing: V4Espacio.s3) {
                            miniatura
                            textos
                            importe
                            V4CuentaInsignia(insignia: CuentaMaqueta.insignia(compra, ahora: ahora))
                        }
                    } else if compra.devolucion != nil {
                        // «Cancelada · dinero devuelto» no cabe a la derecha: baja con el texto.
                        HStack(alignment: .top, spacing: 14) {
                            miniatura
                            VStack(alignment: .leading, spacing: 6) {
                                textos
                                importe
                                V4CuentaInsignia(insignia: CuentaMaqueta.insignia(compra, ahora: ahora))
                            }
                        }
                    } else {
                        HStack(spacing: 14) {
                            miniatura
                            textos
                            VStack(alignment: .trailing, spacing: 6) {
                                importe
                                V4CuentaInsignia(insignia: CuentaMaqueta.insignia(compra, ahora: ahora))
                            }
                            .fixedSize(horizontal: true, vertical: false)
                        }
                    }
                }
                .padding(.horizontal, V4Espacio.s4)
                .padding(.vertical, 14)
            }
        }
        .buttonStyle(V4EstiloPulsado(hundimiento: 0.98))
        .accessibilityElement(children: .combine)
        .accessibilityHint("Ver la compra de \(CuentaMaqueta.titulo(compra))")
    }

    private var miniatura: some View {
        V4Arte(url: Configuracion.urlImagen(imagen))
            .frame(width: 56, height: 56)
            .clipShape(RoundedRectangle(cornerRadius: V4Radio.sm, style: .continuous))
    }

    private var textos: some View {
        let c: V4Colores = piel.v4
        let subtitulo: String = CuentaMaqueta.subtituloDeFila(compra, ahora: ahora)
        return VStack(alignment: .leading, spacing: 2) {
            Text(CuentaMaqueta.titulo(compra))
                .font(V4Rol.fuerte.font)
                .foregroundStyle(c.tx)
                .multilineTextAlignment(.leading)
                .fixedSize(horizontal: false, vertical: true)
            if !subtitulo.isEmpty {
                Text(subtitulo)
                    .font(V4Rol.meta.font)
                    .foregroundStyle(c.tx3)
                    .multilineTextAlignment(.leading)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var importe: some View {
        Text(Formato.precio(CuentaMaqueta.montoDeFila(compra, ahora: ahora)))
            .font(V4CuentaLetra.importe)
            .foregroundStyle(piel.v4.tx)
    }
}
