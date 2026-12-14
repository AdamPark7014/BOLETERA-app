import SwiftUI

/// A dónde se puede ir desde la pestaña Boletos.
enum RutaBoletos: Hashable {
    /// Los boletos de un evento (por id de evento).
    case evento(String)
    case reventa
}

/// Pestaña Boletos del comprador: sus eventos, el más próximo primero, y de cada uno sus boletos con QR.
///
/// El QR se genera en el teléfono, así que funciona sin señal: si no hay red, se enseña la copia guardada.
@MainActor
struct BoletosView: View {
    @Environment(\.piel) private var piel
    @Environment(SessionStore.self) private var sesion
    @Environment(CompradorNavegacion.self) private var nav
    @Environment(\.medidasComprador) private var medidas

    @State private var modelo = BoletosModelo()
    @State private var ruta: [RutaBoletos] = []
    @State private var agregandoCodigo = false

    init() {}

    var body: some View {
        NavigationStack(path: $ruta) {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    encabezado
                    avisos
                    cuerpo
                }
                .padding(.horizontal, Esp.margen)
                .padding(.top, Esp.s)
                .padding(.bottom, Esp.xl)
                .compradorAnchoLegible()
            }
            .scrollIndicators(.hidden)
            .refreshable { await cargar(abrirOrden: false) }
            .background(piel.fondo.ignoresSafeArea())
            // «Reventa» ya no vive en la barra de arriba: sin nada que poner en ella, la barra se esconde (como en Inicio)
            // y lo que se desplaza no pasa por debajo del reloj.
            .scrimBarraEstado()
            .toolbar(.hidden, for: .navigationBar)
            .navigationDestination(for: RutaBoletos.self) { destino in
                switch destino {
                case .evento(let eventoId):
                    BoletoDetalleView(modelo: modelo, eventoId: eventoId)
                case .reventa:
                    ReventaView()
                }
            }
        }
        .task(id: nav.versionBoletos) {
            await cargar(abrirOrden: true)
        }
        .sheet(isPresented: $agregandoCodigo) {
            CompradorHojaCodigoOrden { (codigo: String) -> String? in
                await agregarConCodigo(codigo)
            }
        }
    }

    // MARK: Encabezado

    /// «Boletos» y, a su lado, «Reventa» (COMP-13: flotaba sola en la barra de arriba, lejos del título). Si no caben en
    /// un renglón (letra grande), «Reventa» baja debajo del título.
    private var encabezado: some View {
        let titulo = Text("BOLETOS")
            .font(Tipografia.titulo(28))
            .foregroundStyle(piel.tinta)
            .accessibilityAddTraits(.isHeader)
        return VStack(alignment: .leading, spacing: 2) {
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .center, spacing: Esp.s) {
                    titulo
                    Spacer(minLength: Esp.s)
                    botonReventa
                }
                VStack(alignment: .leading, spacing: Esp.s) {
                    titulo
                    botonReventa
                }
            }
            Text("Próximos primero · el QR funciona sin señal")
                .font(Tipo.secundario)
                .foregroundStyle(piel.tintaSuave)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var botonReventa: some View {
        Button {
            ruta.append(.reventa)
        } label: {
            HStack(spacing: 6) {
                Image(systemName: "tag.fill").foregroundStyle(piel.acento)
                Text("Reventa")
                    .font(Tipografia.texto(15, .semibold))
                    .foregroundStyle(piel.tinta)
                    .lineLimit(1)
            }
            .padding(.horizontal, Esp.m)
            .frame(minHeight: Alto.toque)
            .background(piel.superficie, in: Capsule())
            .overlay(Capsule().stroke(piel.borde, lineWidth: 1))
            .contentShape(Capsule())
        }
        .buttonStyle(EstiloPresionado())
        .fixedSize()
        .accessibilityLabel("Reventa de boletos")
    }

    // MARK: Carga

    private func cargar(abrirOrden: Bool) async {
        let folio: String? = abrirOrden ? nav.ordenParaAbrir : nil
        let eventoAbierto: String? = await modelo.cargar(comprador: sesion.comprador, folioAbrir: folio)
        // El folio ya se intentó: no se vuelve a abrir cada vez que se regresa a la pestaña.
        if let folio, !Task.isCancelled, nav.ordenParaAbrir == folio {
            nav.ordenParaAbrir = nil
        }
        if let eventoAbierto {
            ruta = [.evento(eventoAbierto)]
        }
        // «Tu boleto de hoy» en Inicio pide abrir un evento concreto.
        if let pedido = nav.eventoParaAbrir, !Task.isCancelled {
            nav.eventoParaAbrir = nil
            if modelo.cartera(eventoId: pedido) != nil {
                ruta = [.evento(pedido)]
            }
        }
    }

    /// «¿Compraste sin cuenta?»: agrega la orden con su código y, si salió bien, abre sus boletos.
    private func agregarConCodigo(_ codigo: String) async -> String? {
        switch await modelo.agregarOrden(codigo: codigo, comprador: sesion.comprador) {
        case .agregada(let eventoId):
            Haptica.exito()
            ruta = [.evento(eventoId)]
            return nil
        case .fallo(let mensaje):
            Haptica.error()
            return mensaje
        }
    }

    // MARK: Contenido

    @ViewBuilder
    private var avisos: some View {
        if let aviso = modelo.avisoCopia {
            BannerAviso(texto: aviso, tipo: .aviso)
        }
        if let problema = modelo.errorRefresco {
            BannerAviso(texto: "No pudimos actualizar tus boletos. \(problema)", tipo: .error)
        }
        if let aviso = modelo.avisoOrden {
            BannerAviso(texto: aviso, tipo: .aviso)
        }
    }

    @ViewBuilder
    private var cuerpo: some View {
        switch modelo.estado {
        case .inicial, .cargando:
            CompradorEsqueletoBoletos()
        case .fallo(let mensaje, let sinSenal):
            EstadoErrorView(mensaje: mensaje, sinSenal: sinSenal) {
                Task { await cargar(abrirOrden: false) }
            }
            CompradorSinCuentaTarjeta { agregandoCodigo = true }
        case .listo(let carteras):
            if carteras.isEmpty {
                EstadoVacioView(
                    icono: "ticket.fill",
                    titulo: "Todavía no hay boletos aquí",
                    detalle: "Cuando compres un boleto lo verás en esta pestaña, con su QR listo para la puerta.",
                    color: ColorModulo.oro,
                    accionTitulo: "Ver cartelera",
                    accion: { nav.pestana = .inicio }
                )
                CompradorSinCuentaTarjeta { agregandoCodigo = true }
            } else {
                listaDeEventos(carteras)
            }
        }
    }

    private func listaDeEventos(_ carteras: [Wallet]) -> some View {
        let partes = CompradorBoletosLogica.separar(carteras)
        // Una columna en teléfono vertical; dos o tres desde 600 pt de ancho (iPad, iPhone acostado).
        let columnas: Int = CompradorMedidas.columnas(panel: medidas.ancho)
        let separacion: CGFloat = Esp.s + Esp.mini
        return VStack(alignment: .leading, spacing: separacion) {
            CompradorRejilla(elementos: partes.proximos, columnas: columnas, separacion: separacion) { (cartera: Wallet) in
                tarjetaDe(cartera, pasado: false)
            }
            if !partes.anteriores.isEmpty {
                Text("ANTERIORES")
                    .font(Tipografia.texto(12, .bold))
                    .foregroundStyle(piel.tintaSuave)
                    .padding(.top, Esp.s)
                    .accessibilityAddTraits(.isHeader)
                CompradorRejilla(elementos: partes.anteriores, columnas: columnas, separacion: separacion) { (cartera: Wallet) in
                    tarjetaDe(cartera, pasado: true)
                }
            }
            CompradorSinCuentaTarjeta { agregandoCodigo = true }
                .padding(.top, Esp.s)
        }
    }

    private func tarjetaDe(_ cartera: Wallet, pasado: Bool) -> some View {
        Button {
            Haptica.toque(.light)
            ruta.append(.evento(cartera.event.id))
        } label: {
            BoletosTarjetaEvento(cartera: cartera, pasado: pasado)
        }
        .buttonStyle(EstiloPresionado())
    }
}

/// La tarjeta de un evento en la lista: cartel con el día, título, fecha, recinto y cuántos boletos.
struct BoletosTarjetaEvento: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamano

    let cartera: Wallet
    var pasado = false

    var body: some View {
        HStack(spacing: 14) {
            cartel
            VStack(alignment: .leading, spacing: 5) {
                // Con letra grande el título, la fecha y el recinto crecen hacia abajo: la fila no corta nada.
                Text(cartera.event.title)
                    .font(Tipografia.texto(17, .bold))
                    .foregroundStyle(piel.tinta)
                    .multilineTextAlignment(.leading)
                    .lineLimit(Adaptable.esLetraGrande(tamano) ? nil : 2)
                    .fixedSize(horizontal: false, vertical: true)
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    Image(systemName: "calendar").foregroundStyle(ColorModulo.azul)
                    Text(Formato.fechaHora(cartera.event.startsAt))
                        .font(Tipografia.cifra(13, .regular))
                        .foregroundStyle(piel.tintaSuave)
                        .lineLimit(Adaptable.esLetraGrande(tamano) ? nil : 1)
                        .fixedSize(horizontal: false, vertical: true)
                }
                if let recinto = cartera.event.venue, !recinto.isEmpty {
                    HStack(alignment: .firstTextBaseline, spacing: 6) {
                        Image(systemName: "mappin.and.ellipse").foregroundStyle(ColorModulo.coral)
                        Text(recinto)
                            .font(Tipografia.texto(13))
                            .foregroundStyle(piel.tintaSuave)
                            .lineLimit(Adaptable.esLetraGrande(tamano) ? nil : 1)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
                CompradorFlujo {
                    if !pasado, let dia = CompradorLogica.etiquetaDia(cartera.event.startsAt, ahora: Date()) {
                        Insignia(texto: dia, color: ColorModulo.verde)
                    }
                    Insignia(
                        texto: CompradorBoletosLogica.resumenCantidad(cartera),
                        color: pasado ? ColorModulo.ambar : ColorModulo.oro
                    )
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            Image(systemName: "chevron.right")
                .font(.system(size: 14, weight: .bold))
                .foregroundStyle(ColorModulo.oro)
        }
        .tarjeta(piel)
        .opacity(pasado ? 0.78 : 1)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
        .accessibilityHint("Abre tus boletos de este evento")
    }

    private var cartel: some View {
        let fecha: (dia: String, mes: String)? = CompradorBoletosLogica.diaYMes(cartera.event.startsAt)
        // La wallet del API no trae el cartel del evento: cada evento lleva su propia tinta (siempre la misma, por id)
        // para que dos tarjetas seguidas no sean dos rectángulos dorados iguales.
        let tinta: CarteleraTinta = CarteleraLogica.tinta(categoria: nil, id: cartera.event.id)
        return VStack(spacing: 0) {
            if let fecha {
                Text(fecha.dia)
                    .font(Tipografia.cifra(26, .heavy))
                    .foregroundStyle(Color.white)
                Text(fecha.mes)
                    .font(Tipografia.texto(12, .bold))
                    .foregroundStyle(Color.white.opacity(0.9))
            } else {
                Image(systemName: "ticket.fill")
                    .font(.system(size: 24, weight: .semibold))
                    .foregroundStyle(Color.white)
            }
        }
        .frame(minWidth: 62, minHeight: 72)
        .layoutPriority(1)
        .background(
            LinearGradient(
                colors: [Color(hex: tinta.claro), Color(hex: tinta.oscuro)],
                startPoint: .topLeading,
                endPoint: .bottomTrailing
            ),
            in: RoundedRectangle(cornerRadius: 14, style: .continuous)
        )
        .accessibilityHidden(true)
    }
}
