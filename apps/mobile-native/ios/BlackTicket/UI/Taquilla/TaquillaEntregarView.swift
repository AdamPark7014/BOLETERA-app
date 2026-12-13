import SwiftUI

/// Entregar: busca la orden y entrega los boletos con un toque y una confirmación.
@MainActor
struct TaquillaEntregarView: View {
    @Environment(\.piel) private var piel
    let caja: TaquillaCaja
    let modelo: TaquillaEntregarModelo
    /// Título de la función que se está vendiendo; con él se ofrece el filtro «Solo esta función».
    var tituloFuncion: String? = nil

    var body: some View {
        NavigationStack {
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
                .padding(16)
                // En iPad no se estira de lado a lado: una columna centrada de 600 pt.
                .columnaCentrada()
            }
            .scrollDismissesKeyboard(.interactively)
            .refreshable { await modelo.actualizar() }
            .background(piel.fondo.ignoresSafeArea())
            .toolbar(.hidden, for: .navigationBar)
            .safeAreaInset(edge: .bottom, spacing: 0) { barraBuscar }
        }
        .sheet(isPresented: confirmando) { hojaEntrega }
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
            set: { modelo.consulta = $0 }
        )
        return CampoBT(
            titulo: "Folio, nombre, correo o celular",
            texto: enlace,
            marcador: "Al menos 2 letras o números",
            mayusculas: .never,
            corregir: false,
            tamano: 20,
            alAceptar: { buscar() }
        )
    }

    private var barraBuscar: some View {
        TaquillaBarraInferior {
            BotonPrincipal(titulo: "Buscar", icono: "magnifyingglass", cargando: modelo.buscando, alto: 64, tamano: 19) {
                buscar()
            }
            .disabled(!modelo.puedeBuscar)
        }
    }

    private func buscar() {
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
        case .listo(let ordenes):
            if ordenes.isEmpty {
                TaquillaMensaje(
                    icono: "tray",
                    titulo: "No encontramos órdenes",
                    detalle: "No hay resultados para «\(modelo.terminoBuscado)». Revisa el folio o el nombre."
                )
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
                TaquillaMensaje(
                    icono: "tray",
                    titulo: "Ninguna orden de esta función",
                    detalle: "Hay \(textoOrdenes(ordenes.count)) de otras funciones. Toca «Ver todas» para verlas.",
                    accionTitulo: "Ver todas",
                    accion: { modelo.soloFuncion = false }
                )
            } else {
                ForEach(visibles) { orden in
                    tarjetaOrden(orden)
                }
            }
        }
    }

    /// «Solo X · Ver todas»: por omisión se ven las órdenes de la función que se está vendiendo.
    @ViewBuilder
    private var filtroDeFuncion: some View {
        if let titulo = funcionDelFiltro {
            HStack(spacing: 10) {
                Image(systemName: modelo.soloFuncion ? "line.3.horizontal.decrease.circle.fill" : "line.3.horizontal.decrease.circle")
                    .font(.system(size: 20, weight: .semibold))
                    .foregroundStyle(piel.acento)
                    .accessibilityHidden(true)
                Text(modelo.soloFuncion ? "Solo \(titulo)" : "Todas las funciones")
                    .font(Tipografia.texto(17, .semibold))
                    .foregroundStyle(piel.tinta)
                    .lineLimit(2)
                    .frame(maxWidth: .infinity, alignment: .leading)
                Button(modelo.soloFuncion ? "Ver todas" : "Solo esta") {
                    modelo.soloFuncion.toggle()
                }
                .font(Tipografia.texto(17, .bold))
                .foregroundStyle(piel.acento)
                .frame(minHeight: 44)
            }
            .tarjeta(piel, relleno: 12)
        }
    }

    private func tarjetaOrden(_ orden: TaquillaOrden) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text(orden.comprador)
                    .font(Tipografia.texto(21, .bold))
                    .foregroundStyle(piel.tinta)
                    .frame(maxWidth: .infinity, alignment: .leading)
                if !orden.folio.isEmpty {
                    Text(orden.folio)
                        .font(Tipografia.codigo(17))
                        .foregroundStyle(piel.tintaSuave)
                }
            }
            if !orden.funcion.isEmpty {
                Text(orden.funcion)
                    .font(Tipografia.texto(17, .semibold))
                    .foregroundStyle(piel.tinta)
            }
            if orden.inicioFuncion != nil {
                Text(Formato.fechaHora(orden.inicioFuncion))
                    .font(Tipografia.texto(17))
                    .foregroundStyle(piel.tintaSuave)
            }
            Text(textoBoletos(orden.boletos.count) + " · " + Formato.moneda(orden.total))
                .font(Tipografia.texto(17))
                .foregroundStyle(piel.tintaSuave)
            Text(TaquillaEntregas.resumenDeBoletos(orden.boletos))
                .font(Tipografia.texto(17, .semibold))
                .foregroundStyle(piel.tinta)
            boletos(orden)
            if let texto = orden.textoDeEntrega(usuarioId: modelo.usuarioId) {
                BannerAviso(texto: texto, tipo: .exito, tamano: 17)
            } else {
                BotonPrincipal(titulo: "Entregar boletos", icono: "shippingbox.fill", alto: 64, tamano: 19) {
                    modelo.pedirEntrega(orden)
                }
            }
        }
        .tarjeta(piel)
        .accessibilityElement(children: .contain)
    }

    @ViewBuilder
    private func boletos(_ orden: TaquillaOrden) -> some View {
        let visibles = Array(orden.boletos.prefix(6))
        if !visibles.isEmpty {
            VStack(alignment: .leading, spacing: 4) {
                ForEach(visibles.indices, id: \.self) { i in
                    let boleto = visibles[i]
                    Text(lineaDeBoleto(boleto))
                        .font(Tipografia.codigo(17))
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

    private func lineaDeBoleto(_ boleto: TaquillaBoleto) -> String {
        let lugar = boleto.esGeneral ? "Entrada general" : boleto.lugar
        if boleto.codigo.isEmpty { return lugar }
        return "\(boleto.codigo) · \(lugar)"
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
    let modelo: TaquillaEntregarModelo
    let orden: TaquillaOrden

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
                        Text("Folio \(orden.folio)")
                            .font(Tipografia.codigo(19))
                            .foregroundStyle(piel.tintaSuave)
                    }
                }
                .tarjeta(piel)
                if let error = modelo.errorEntrega {
                    BannerAviso(texto: error, tipo: .error, tamano: 17)
                }
            }
            .padding(16)
            .columnaCentrada()
        }
        .background(piel.fondo.ignoresSafeArea())
        .safeAreaInset(edge: .bottom, spacing: 0) {
            TaquillaBarraInferior {
                BotonPrincipal(
                    titulo: "Entregar",
                    icono: "checkmark.circle.fill",
                    cargando: modelo.entregando != nil,
                    alto: 64,
                    tamano: 19
                ) {
                    Task { await modelo.confirmarEntrega() }
                }
                BotonTexto(titulo: "Cancelar", color: piel.tintaSuave, tamano: 17) {
                    modelo.cancelarEntrega()
                }
                .disabled(modelo.entregando != nil)
            }
        }
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
        .interactiveDismissDisabled(modelo.entregando != nil)
    }
}
