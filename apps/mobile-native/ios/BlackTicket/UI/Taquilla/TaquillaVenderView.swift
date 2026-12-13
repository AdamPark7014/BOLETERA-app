import SwiftUI

/// Vender: elegir función y zona, cuántos boletos y cobrar. Pensada para una mano y de pie:
/// una zona sola se elige sola, el total del servidor va siempre a la vista y «Cobrar» queda abajo.
@MainActor
struct TaquillaVenderView: View {
    @Environment(\.piel) private var piel
    let caja: TaquillaCaja
    let modelo: TaquillaVenderModelo

    @State private var mostrarFunciones = false
    @State private var mostrarComprador = false
    @State private var mostrarCobro = false

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 14) {
                    TaquillaCabecera(titulo: "Vender", subtitulo: caja.subtitulo, sinSenal: caja.sinSenal)
                    avisos
                    contenidoPrincipal
                }
                .padding(16)
            }
            .scrollDismissesKeyboard(.interactively)
            .refreshable { await modelo.cargar() }
            .background(piel.fondo.ignoresSafeArea())
            .toolbar(.hidden, for: .navigationBar)
            .safeAreaInset(edge: .bottom, spacing: 0) { barraCobro }
        }
        .task(id: caja.generacion) { await modelo.cargar() }
        .sheet(isPresented: $mostrarFunciones) { hojaFunciones }
        .sheet(isPresented: $mostrarComprador) { hojaComprador }
        .sheet(isPresented: $mostrarCobro, onDismiss: { modelo.alCerrarCobro() }) { hojaCobro }
    }

    // MARK: Avisos

    @ViewBuilder
    private var avisos: some View {
        if let turno = caja.avisoTurno {
            VStack(alignment: .leading, spacing: 4) {
                BannerAviso(texto: turno, tipo: .info, tamano: 17)
                BotonTexto(titulo: "Entendido", tamano: 17) { caja.avisoTurno = nil }
            }
        }
        if modelo.hayCobroSinConfirmar {
            BannerAviso(
                texto: "Quedó un cobro sin confirmar. Si repites la misma venta y tocas «Cobrar», no se cobra doble.",
                tipo: .aviso, tamano: 17
            )
        }
        if let aviso = modelo.avisoRefresco {
            BannerAviso(texto: aviso + " Se muestran las funciones de la última vez.", tipo: .aviso, tamano: 17)
        }
    }

    // MARK: Contenido

    @ViewBuilder
    private var contenidoPrincipal: some View {
        if !caja.abierta {
            TaquillaMensaje(
                icono: "lock.fill",
                titulo: "Caja cerrada",
                detalle: "Abre la caja para empezar a vender. Entregar boletos no necesita turno.",
                accionTitulo: "Abrir caja",
                accion: { caja.pedirApertura = true }
            )
        } else {
            switch modelo.funciones {
            case .inicial, .cargando:
                TaquillaCargando(texto: "Buscando funciones…")
            case .fallo(let mensaje, let sinSenal):
                TaquillaMensaje(
                    icono: sinSenal ? "wifi.slash" : "exclamationmark.triangle.fill",
                    titulo: sinSenal ? "Sin señal" : "No se pudo cargar",
                    detalle: mensaje,
                    tono: .aviso,
                    accionTitulo: "Reintentar",
                    accion: { Task { await modelo.cargar() } }
                )
            case .listo(let lista):
                if lista.isEmpty {
                    TaquillaMensaje(
                        icono: "ticket",
                        titulo: "No hay funciones a la venta",
                        detalle: "Cuando haya una función disponible para tu taquilla aparece aquí. Desliza hacia abajo para actualizar.",
                        accionTitulo: "Actualizar",
                        accion: { Task { await modelo.cargar() } }
                    )
                } else {
                    contenidoVenta(lista)
                }
            }
        }
    }

    @ViewBuilder
    private func contenidoVenta(_ lista: [TaquillaFuncion]) -> some View {
        selectorFuncion(cantidadDeFunciones: lista.count)
        if let f = modelo.funcion {
            seccionZonas(f)
            if modelo.oferta != nil {
                seccionCantidad
                seccionTipos
                filaComprador
            }
        }
    }

    // MARK: Función

    private func selectorFuncion(cantidadDeFunciones: Int) -> some View {
        Button {
            if cantidadDeFunciones > 1 { mostrarFunciones = true }
        } label: {
            HStack(spacing: 12) {
                VStack(alignment: .leading, spacing: 4) {
                    Text("Función")
                        .font(Tipografia.texto(17, .semibold))
                        .foregroundStyle(piel.tintaSuave)
                    Text(modelo.funcion?.titulo ?? "Elige una función")
                        .font(Tipografia.texto(22, .bold))
                        .foregroundStyle(piel.tinta)
                        .multilineTextAlignment(.leading)
                    if let detalle = modelo.funcion?.detalle, !detalle.isEmpty {
                        Text(detalle)
                            .font(Tipografia.texto(17))
                            .foregroundStyle(piel.tintaSuave)
                            .multilineTextAlignment(.leading)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                if cantidadDeFunciones > 1 {
                    Image(systemName: "chevron.up.chevron.down")
                        .font(.system(size: 20, weight: .semibold))
                        .foregroundStyle(ColorModulo.ambar)
                }
            }
            .tarjeta(piel)
            .frame(minHeight: 64)
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityLabel("Función: " + (modelo.funcion?.titulo ?? "sin elegir"))
        .accessibilityHint(cantidadDeFunciones > 1 ? "Toca para cambiar de función" : "")
    }

    // MARK: Zonas

    @ViewBuilder
    private func seccionZonas(_ f: TaquillaFuncion) -> some View {
        if f.ofertas.isEmpty {
            TaquillaMensaje(
                icono: "ticket",
                titulo: "Sin boletos a la venta",
                detalle: "Esta función no tiene zonas disponibles ahora."
            )
        } else {
            VStack(alignment: .leading, spacing: 10) {
                Text("Zona")
                    .font(Tipografia.texto(17, .semibold))
                    .foregroundStyle(piel.tintaSuave)
                ForEach(f.ofertas) { oferta in
                    tarjetaZona(oferta)
                }
            }
        }
    }

    private func tarjetaZona(_ oferta: TaquillaOferta) -> some View {
        let activa = oferta.id == modelo.ofertaId
        return Button {
            modelo.elegirOferta(oferta.id)
        } label: {
            HStack(spacing: 12) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(oferta.nombre)
                        .font(Tipografia.texto(21, .bold))
                        .foregroundStyle(piel.tinta)
                        .multilineTextAlignment(.leading)
                    if oferta.agotada {
                        Text("Agotado")
                            .font(Tipografia.texto(17, .semibold))
                            .foregroundStyle(piel.peligro)
                    } else if let libres = oferta.libres {
                        Text("Quedan \(libres)")
                            .font(Tipografia.texto(17))
                            .foregroundStyle(piel.tintaSuave)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                Text(Formato.moneda(oferta.precio, centavos: false))
                    .font(Tipografia.cifra(28))
                    .foregroundStyle(piel.tinta)
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
            }
            .taquillaSeleccion(piel, activo: activa)
            .frame(minHeight: 64)
            .opacity(oferta.agotada ? 0.5 : 1)
        }
        .buttonStyle(EstiloPresionado())
        .disabled(oferta.agotada)
        .accessibilityLabel(etiquetaAccesible(oferta))
        .accessibilityAddTraits(activa ? AccessibilityTraits([.isSelected, .isButton]) : AccessibilityTraits.isButton)
    }

    private func etiquetaAccesible(_ oferta: TaquillaOferta) -> String {
        var texto = oferta.nombre + ", " + Formato.moneda(oferta.precio)
        if oferta.agotada { texto += ", agotado" }
        return texto
    }

    // MARK: Cantidad

    private var seccionCantidad: some View {
        VStack(spacing: 8) {
            Text("Boletos")
                .font(Tipografia.texto(17, .semibold))
                .foregroundStyle(piel.tintaSuave)
                .frame(maxWidth: .infinity, alignment: .leading)
            TaquillaContador(
                valor: modelo.cantidad,
                minimo: 1,
                maximo: max(1, modelo.maxCantidad),
                nombre: "Boletos"
            ) { nueva in
                modelo.cambiarCantidad(nueva)
            }
            .frame(maxWidth: .infinity)
            if modelo.maxCantidad > 0 && modelo.maxCantidad < 99 {
                Text("Máximo \(modelo.maxCantidad) por venta")
                    .font(Tipografia.texto(17))
                    .foregroundStyle(piel.tintaSuave)
            }
        }
        .tarjeta(piel)
    }

    // MARK: Tipos de comprador

    @ViewBuilder
    private var seccionTipos: some View {
        let disponibles = modelo.tiposDisponibles
        if !disponibles.isEmpty {
            VStack(alignment: .leading, spacing: 12) {
                Text("Descuentos")
                    .font(Tipografia.texto(17, .semibold))
                    .foregroundStyle(piel.tintaSuave)
                ForEach(disponibles) { tipo in
                    filaTipo(tipo)
                }
                if let aviso = modelo.avisoTipos {
                    BannerAviso(texto: aviso, tipo: .error, tamano: 17)
                }
            }
            .tarjeta(piel)
        }
    }

    private func filaTipo(_ tipo: TaquillaTipoComprador) -> some View {
        let valor = modelo.tipos[tipo.id] ?? 0
        let tope = TaquillaTipos.maximoParaTipo(cantidad: modelo.cantidad, tipo: tipo, seleccion: modelo.tipos)
        return VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 8) {
                Text(tipo.nombre)
                    .font(Tipografia.texto(19, .bold))
                    .foregroundStyle(piel.tinta)
                if tipo.descuento > 0 {
                    Text("-\(tipo.descuento)%")
                        .font(Tipografia.texto(17, .bold))
                        .foregroundStyle(piel.exito)
                }
            }
            if let nota = tipo.notaPuerta {
                Text(nota)
                    .font(Tipografia.texto(17))
                    .foregroundStyle(piel.tintaSuave)
                    .fixedSize(horizontal: false, vertical: true)
            }
            TaquillaContador(
                valor: valor,
                minimo: 0,
                maximo: max(valor, tope),
                tamanoCifra: 32,
                nombre: tipo.nombre
            ) { nueva in
                modelo.cambiarTipo(tipo.id, a: nueva)
            }
            .frame(maxWidth: .infinity, alignment: .trailing)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    // MARK: Comprador

    private var filaComprador: some View {
        Button {
            mostrarComprador = true
        } label: {
            HStack(spacing: 12) {
                Image(systemName: "person.crop.circle.fill")
                    .font(.system(size: 26))
                    .foregroundStyle(ColorModulo.azul)
                VStack(alignment: .leading, spacing: 2) {
                    Text("Datos del comprador")
                        .font(Tipografia.texto(19, .semibold))
                        .foregroundStyle(piel.tinta)
                    Text(modelo.comprador.estaVacio ? "Opcional: nombre, correo o celular" : modelo.comprador.resumen)
                        .font(Tipografia.texto(17))
                        .foregroundStyle(piel.tintaSuave)
                        .lineLimit(1)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                Image(systemName: "chevron.right")
                    .font(.system(size: 17, weight: .semibold))
                    .foregroundStyle(piel.tintaSuave)
            }
            .tarjeta(piel)
            .frame(minHeight: 64)
        }
        .buttonStyle(EstiloPresionado())
    }

    // MARK: Barra de cobro

    @ViewBuilder
    private var barraCobro: some View {
        if caja.abierta, modelo.venta != nil, modelo.cobrado == nil {
            TaquillaBarraInferior {
                if let error = modelo.errorCotizacion {
                    BannerAviso(texto: error, tipo: .error, tamano: 17)
                    BotonPrincipal(titulo: "Calcular el total otra vez", icono: "arrow.clockwise", alto: 64, tamano: 19) {
                        modelo.reintentarCotizacion()
                    }
                } else {
                    HStack(alignment: .firstTextBaseline, spacing: 12) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text("Total a cobrar")
                                .font(Tipografia.texto(17, .semibold))
                                .foregroundStyle(piel.tintaSuave)
                            Text(modelo.resumenVenta)
                                .font(Tipografia.texto(17))
                                .foregroundStyle(piel.tintaSuave)
                                .lineLimit(1)
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                        totalEnBarra
                    }
                    BotonPrincipal(titulo: "Cobrar", icono: "creditcard.fill", cargando: modelo.cotizando, alto: 64, tamano: 19) {
                        mostrarCobro = true
                    }
                    .disabled(!modelo.puedeCobrar)
                }
            }
        }
    }

    @ViewBuilder
    private var totalEnBarra: some View {
        if let c = modelo.cotizacion {
            Text(Formato.moneda(c.total))
                .font(Tipografia.cifra(40))
                .foregroundStyle(piel.tinta)
                .lineLimit(1)
                .minimumScaleFactor(0.6)
                .accessibilityLabel("Total \(Formato.moneda(c.total))")
        } else {
            Text("Calculando…")
                .font(Tipografia.texto(20, .semibold))
                .foregroundStyle(piel.tintaSuave)
        }
    }

    // MARK: Hojas

    private var hojaFunciones: some View {
        TaquillaFuncionesHoja(
            funciones: modelo.funciones.valor ?? [],
            elegida: modelo.funcionId
        ) { id in
            modelo.elegirFuncion(id)
        }
        .taquillaHoja(piel)
    }

    private var hojaComprador: some View {
        let enlace = Binding<TaquillaComprador>(
            get: { modelo.comprador },
            set: { modelo.comprador = $0 }
        )
        return TaquillaCompradorHoja(comprador: enlace)
            .taquillaHoja(piel)
    }

    private var hojaCobro: some View {
        TaquillaCobroHoja(modelo: modelo)
            .taquillaHoja(piel)
    }
}
