import SwiftUI

/// A dónde se puede ir desde la pestaña Boletos.
enum RutaBoletos: Hashable {
    /// Los boletos de un evento (por id de evento).
    case evento(String)
    /// El QR de un boleto concreto (desde «Abrir QR» de Inicio), con la hoja que se pidió encima si se pidió una.
    case boleto(evento: String, boleto: String, accion: AccionAlAbrirBoleto)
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
    /// 0 = «Próximos», 1 = «Pasados» (teléfono vertical).
    @State private var pestanaV4 = 0
    /// Un evento de «También en cartelera»: la ruta de la pila es de `RutaBoletos`, así que este va aparte.
    @State private var destinoSugerido: CarteleraDestino?

    init() {}

    /// Con el sistema v2, Boletos se ve en el sistema v4 (maqueta 12) en cualquier tamaño: con más ancho, dos columnas.
    private var usaV4: Bool { piel.v2 }
    @Environment(\.dynamicTypeSize) private var tamanoDeLetraV4

    var body: some View {
        NavigationStack(path: $ruta) {
            raiz
                .toolbar(.hidden, for: .navigationBar)
                .navigationDestination(for: RutaBoletos.self) { destino in
                    switch destino {
                    case .evento(let eventoId):
                        BoletoDetalleView(modelo: modelo, eventoId: eventoId)
                    case .boleto(let eventoId, let boletoId, let accion):
                        BoletoDetalleView(modelo: modelo, eventoId: eventoId, boletoInicial: boletoId, accionInicial: accion)
                    case .reventa:
                        ReventaView()
                    }
                }
                .navigationDestination(item: $destinoSugerido) { (destino: CarteleraDestino) in
                    CarteleraDestinoVista(destino: destino)
                }
        }
        .task(id: nav.versionBoletos) {
            await cargar(abrirOrden: true)
        }
        .task { await modelo.cargarCarteles(comprador: sesion.comprador) }
        .sheet(isPresented: $agregandoCodigo) {
            CompradorHojaCodigoOrden { (codigo: String) -> String? in
                await agregarConCodigo(codigo)
            }
        }
    }

    @ViewBuilder
    private var raiz: some View {
        if usaV4 {
            raizV4
        } else {
            raizDeSiempre
        }
    }

    /// La pantalla de siempre (iPad, teléfono acostado y el sistema anterior).
    private var raizDeSiempre: some View {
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
            if let subtitulo = EncabezadoBoletosRonda8.subtitulo(sinBoletos: sinBoletosGuardados) {
                Text(subtitulo)
                    .font(Tipo.secundario)
                    .foregroundStyle(piel.tintaSuave)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    /// Sin boletos que enseñar: pantalla vacía, o error sin copia local (con copia local la pantalla es `.listo`). Mientras
    /// carga todavía no se sabe, y el subtítulo se queda para que el encabezado no salte (COMP-R8-04).
    private var sinBoletosGuardados: Bool {
        switch modelo.estado {
        case .inicial, .cargando:
            return false
        case .fallo:
            return true
        case .listo(let carteras):
            return carteras.isEmpty
        }
    }

    private var botonReventa: some View {
        Button {
            ruta.append(.reventa)
        } label: {
            HStack(spacing: 6) {
                IconoBT("tag.fill", tam: 22).foregroundStyle(piel.acento)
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

    /// Atiende lo que Inicio pidió abrir («Tu boleto de hoy», «Abrir QR»): el evento y, si se dijo, el boleto y su hoja.
    /// Devuelve `true` si lo abrió. Con la cartera sembrada desde Inicio abre al instante, sin esperar la red.
    @discardableResult
    private func atenderPedidoDeInicio() -> Bool {
        guard let pedido = nav.eventoParaAbrir, modelo.cartera(eventoId: pedido) != nil else { return false }
        let boletoId: String? = nav.boletoParaAbrir
        let accion: AccionAlAbrirBoleto = nav.accionParaAbrir ?? .verQR
        nav.eventoParaAbrir = nil
        nav.boletoParaAbrir = nil
        nav.accionParaAbrir = nil
        if let boletoId, modelo.cartera(eventoId: pedido)?.tickets.contains(where: { (t: WalletTicket) -> Bool in t.id == boletoId }) == true {
            ruta = [.boleto(evento: pedido, boleto: boletoId, accion: accion)]
        } else {
            ruta = [.evento(pedido)]
        }
        return true
    }

    private func cargar(abrirOrden: Bool) async {
        // Primero lo que ya se sabe: la cartera de Inicio. Así «Abrir QR» no espera a la red ni falla sin señal.
        modelo.sembrar(nav.carteras, propiedad: nav.propiedad)
        atenderPedidoDeInicio()
        let folio: String? = abrirOrden ? nav.ordenParaAbrir : nil
        let eventoAbierto: String? = await modelo.cargar(comprador: sesion.comprador, folioAbrir: folio)
        // El folio ya se intentó: no se vuelve a abrir cada vez que se regresa a la pestaña.
        if let folio, !Task.isCancelled, nav.ordenParaAbrir == folio {
            nav.ordenParaAbrir = nil
        }
        if let eventoAbierto {
            ruta = [.evento(eventoAbierto)]
        }
        // «Tu boleto de hoy» en Inicio pide abrir un evento concreto (si no se pudo antes, con la cartera ya cargada).
        if !Task.isCancelled {
            if !atenderPedidoDeInicio() { nav.eventoParaAbrir = nil; nav.boletoParaAbrir = nil; nav.accionParaAbrir = nil }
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
        if modelo.faltaCorreo && sesion.usuario != nil {
            ConfirmarCorreoAviso { Task { await cargar(abrirOrden: false) } }
        }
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
                    color: BtAccion.marca,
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
            // «Próximos» y «Pasados» con su cuenta: la lista tiene estructura aunque solo haya un evento (captura boletos: 45 % vacía).
            if !partes.proximos.isEmpty {
                Text(CompradorBoletosLogica.encabezadoDeSeccion("PRÓXIMOS", cantidad: partes.proximos.count))
                    .font(Tipografia.texto(TabletaRonda8.apoyo(ancho: medidas.ancho), .bold))
                    .foregroundStyle(piel.tintaSuave)
                    .accessibilityAddTraits(.isHeader)
                CompradorRejilla(elementos: partes.proximos, columnas: columnas, separacion: separacion) { (cartera: Wallet) in
                    tarjetaDe(cartera, pasado: false)
                }
            } else if !partes.anteriores.isEmpty {
                Text("PRÓXIMOS")
                    .font(Tipografia.texto(TabletaRonda8.apoyo(ancho: medidas.ancho), .bold))
                    .foregroundStyle(piel.tintaSuave)
                    .accessibilityAddTraits(.isHeader)
                Text("No tienes boletos de eventos que vengan. Los de eventos que ya pasaron están abajo.")
                    .font(Tipo.secundario)
                    .foregroundStyle(piel.tintaSuave)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if !partes.anteriores.isEmpty {
                Text(CompradorBoletosLogica.encabezadoDeSeccion("PASADOS", cantidad: partes.anteriores.count))
                    .font(Tipografia.texto(TabletaRonda8.apoyo(ancho: medidas.ancho), .bold))
                    .foregroundStyle(piel.tintaSuave)
                    .padding(.top, Esp.s)
                    .accessibilityAddTraits(.isHeader)
                CompradorRejilla(elementos: partes.anteriores, columnas: columnas, separacion: separacion) { (cartera: Wallet) in
                    tarjetaDe(cartera, pasado: true)
                }
            }
            masEnCartelera(propios: carteras.count, columnas: columnas, separacion: separacion)
            CompradorSinCuentaTarjeta { agregandoCodigo = true }
                .padding(.top, Esp.s)
        }
    }

    /// En iPad, con pocos eventos propios, el resto de la pantalla no queda vacío: la cartelera de Inicio, sin repetir
    /// los eventos que la persona ya tiene aquí (COMP-R6-01).
    @ViewBuilder
    private func masEnCartelera(propios: Int, columnas: Int, separacion: CGFloat) -> some View {
        let sugeridos: [EventoCatalogo] = modelo.sugerencias()
        if SugerenciasRonda8.seMuestran(anchoPanel: medidas.ancho, propios: propios, sugerencias: sugeridos.count) {
            Text("TAMBIÉN EN CARTELERA")
                .font(Tipografia.texto(TabletaRonda8.apoyo(ancho: medidas.ancho), .bold))
                .foregroundStyle(piel.tintaSuave)
                .padding(.top, Esp.m)
                .accessibilityAddTraits(.isHeader)
            CompradorRejilla(elementos: sugeridos, columnas: columnas, separacion: separacion) { (evento: EventoCatalogo) in
                Button {
                    Haptica.toque(.light)
                    destinoSugerido = .evento(evento.slug)
                } label: {
                    CarteleraTarjeta(evento: evento)
                }
                .buttonStyle(EstiloPresionado())
            }
        }
    }

    private func tarjetaDe(_ cartera: Wallet, pasado: Bool) -> some View {
        Button {
            Haptica.toque(.light)
            ruta.append(.evento(cartera.event.id))
        } label: {
            BoletosTarjetaEvento(cartera: cartera, pasado: pasado, imagen: modelo.imagen(de: cartera.event))
        }
        .buttonStyle(EstiloPresionado())
    }
}

/// La tarjeta de un evento en la lista: cartel con el día, título, fecha, recinto y cuántos boletos.
struct BoletosTarjetaEvento: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamano
    @Environment(\.medidasComprador) private var medidas

    let cartera: Wallet
    var pasado = false
    /// La ruta del cartel del evento (de la cartelera); `nil` = cartel de tinta.
    var imagen: String? = nil

    var body: some View {
        HStack(spacing: 14) {
            cartel
            VStack(alignment: .leading, spacing: 5) {
                // Con letra grande el título, la fecha y el recinto crecen hacia abajo: la fila no corta nada.
                // En un panel ancho (iPad) el texto sube de escalón y la fecha puede bajar de renglón: «sáb 16 ene · 2:0…»
                // cortado era COMP-R6-01. En teléfono vertical todo sigue como antes.
                let amplio: Bool = TabletaRonda8.esAmplio(ancho: medidas.ancho)
                Text(cartera.event.title)
                    .font(Tipografia.texto(TabletaRonda8.tituloTarjeta(ancho: medidas.ancho), .bold))
                    .foregroundStyle(piel.tinta)
                    .multilineTextAlignment(.leading)
                    .lineLimit(Adaptable.esLetraGrande(tamano) ? nil : 2)
                    .fixedSize(horizontal: false, vertical: true)
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    IconoBT("calendar", tam: 22).foregroundStyle(BtAccion.marca)
                    Text(Formato.fechaHoraDelEvento(cartera.event.startsAt, zonaId: cartera.event.timezone))
                        .font(Tipografia.cifra(TabletaRonda8.fecha(ancho: medidas.ancho), .regular))
                        .foregroundStyle(piel.tintaSuave)
                        .lineLimit(Adaptable.esLetraGrande(tamano) || amplio ? nil : (Formato.notaDeZona(id: cartera.event.timezone) == nil ? 1 : 2))
                        .fixedSize(horizontal: false, vertical: true)
                }
                if let recinto = cartera.event.venue, !recinto.isEmpty {
                    HStack(alignment: .firstTextBaseline, spacing: 6) {
                        IconoBT("mappin.and.ellipse", tam: 22).foregroundStyle(BtAccion.marca)
                        Text(recinto)
                            .font(Tipografia.texto(TabletaRonda8.apoyo(ancho: medidas.ancho)))
                            .foregroundStyle(piel.tintaSuave)
                            .lineLimit(Adaptable.esLetraGrande(tamano) || amplio ? nil : 1)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
                CompradorFlujo {
                    if cartera.event.cancelado {
                        Insignia(texto: "Cancelado", color: piel.peligro)
                    } else if cartera.event.reprogramado {
                        Insignia(texto: "Nueva fecha", color: piel.aviso)
                    } else if !pasado, let dia = CompradorLogica.etiquetaDia(cartera.event.startsAt, ahora: Date(), zona: Formato.zonaDelEvento(cartera.event.timezone)) {
                        Insignia(texto: dia, color: BtAccion.marca)
                    }
                    Insignia(
                        texto: CompradorBoletosLogica.resumenCantidad(cartera),
                        color: pasado ? BtAccion.marca : BtAccion.marca
                    )
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            IconoBT("chevron.right", tam: 15)
                .font(.system(size: 14, weight: .bold))
                .foregroundStyle(BtAccion.marca)
        }
        // En una rejilla de 2 o 3 columnas las tarjetas de una fila miden lo mismo aunque un título baje de renglón
        // (COMP-R8-03). En una sola columna nadie propone alto y la tarjeta mide lo que su contenido.
        .frame(maxHeight: .infinity, alignment: .center)
        .tarjeta(piel)
        .opacity(pasado ? 0.78 : 1)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
        .accessibilityHint("Abre tus boletos de este evento")
    }

    /// El cartel del evento (o su tinta si la cartelera no trae imagen) con la fecha en una franja oscura abajo: el texto
    /// blanco queda a más de 4.5:1 sobre cualquier foto. Mide más en un panel ancho (iPad), donde la tarjeta es más ancha.
    private var cartel: some View {
        let fecha: (dia: String, mes: String)? = CompradorBoletosLogica.diaYMes(cartera.event.startsAt, zonaId: cartera.event.timezone)
        let medidasCartel: (ancho: CGFloat, alto: CGFloat) = BoletosCartelLogica.medidasCartel(anchoPanel: medidas.ancho)
        // Cada evento lleva su propia tinta, siempre la misma por título (no por id: el id cambia entre ambientes).
        let claveTinta: String = BoletosCartelLogica.claveDeTinta(titulo: cartera.event.title, id: cartera.event.id)
        return CarteleraCartel(url: Configuracion.urlImagen(imagen), categoria: nil, id: claveTinta)
            .frame(width: medidasCartel.ancho, height: medidasCartel.alto)
            .overlay(alignment: .bottom) { franjaDeFecha(fecha) }
            .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).stroke(piel.borde, lineWidth: 1))
            .layoutPriority(1)
            .accessibilityHidden(true)
    }

    private func franjaDeFecha(_ fecha: (dia: String, mes: String)?) -> some View {
        VStack(spacing: 0) {
            if let fecha {
                Text(fecha.dia)
                    .font(Tipografia.cifra(22, .heavy))
                    .foregroundStyle(Color.white)
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
                Text(fecha.mes)
                    .font(Tipografia.texto(12, .bold))
                    .foregroundStyle(Color.white)
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
            } else {
                IconoBT("ticket.fill", tam: 20)
                    .font(.system(size: 18, weight: .semibold))
                    .foregroundStyle(Color.white)
            }
        }
        .padding(.vertical, 6)
        .frame(maxWidth: .infinity)
        .background(Color.black.opacity(0.82))
    }
}

// MARK: Boletos en el sistema v4 (maqueta 12)

/// Solo la presentación: de dónde salen los boletos, el orden, la ruta de cada evento, «Reventa», el código de
/// orden y las copias sin señal son los de arriba, sin cambios.
extension BoletosView {
    fileprivate var raizV4: some View {
        let c: V4Colores = piel.v4
        return ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                encabezadoV4(c)
                avisosV4
                cuerpoV4(c)
            }
            .padding(.horizontal, V4Espacio.margen)
            .padding(.top, V4Espacio.s2)
            .padding(.bottom, V4Espacio.s8)
            .compradorAnchoLegible()
        }
        .scrollIndicators(.hidden)
        .refreshable { await cargar(abrirOrden: false) }
        .v4Fondo()
        .v4ScrimBarraEstado()
        .v4Modulo("boletos")
        .environment(\.v4Tinte, V4Tinte(oscuro: c.oscuro))
    }

    private func tituloV4(_ c: V4Colores) -> some View {
        Text("Mis boletos")
            .v4(.titulo)
            .foregroundStyle(c.tx)
            .accessibilityAddTraits(.isHeader)
    }

    /// «Boletos» y, a su lado, «Reventa»; si no caben en un renglón (letra grande), «Reventa» baja debajo del título.
    private func encabezadoV4(_ c: V4Colores) -> some View {
        VStack(alignment: .leading, spacing: V4Espacio.s2) {
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .center, spacing: V4Espacio.s3) {
                    tituloV4(c)
                    Spacer(minLength: V4Espacio.s3)
                    V4BotonReventa { ruta.append(.reventa) }
                }
                VStack(alignment: .leading, spacing: V4Espacio.s3) {
                    tituloV4(c)
                    V4BotonReventa { ruta.append(.reventa) }
                }
            }
            // Sin señal: la línea ámbar dice qué se está viendo (las copias guardadas).
            if let copia = modelo.avisoCopia {
                V4LineaSinSenal(texto: copia)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    /// Los avisos de v4: el de las copias guardadas va debajo del título; aquí el error de actualizar y el de la orden.
    @ViewBuilder
    fileprivate var avisosV4: some View {
        if modelo.faltaCorreo && sesion.usuario != nil {
            ConfirmarCorreoAviso { Task { await cargar(abrirOrden: false) } }
        }
        if let problema = modelo.errorRefresco {
            V4PagoAviso(texto: "No pudimos actualizar tus boletos. \(problema)", tono: .error)
        }
        if let aviso = modelo.avisoOrden {
            V4PagoAviso(texto: aviso, tono: .aviso)
        }
    }

    @ViewBuilder
    private func cuerpoV4(_ c: V4Colores) -> some View {
        switch modelo.estado {
        case .inicial, .cargando:
            V4EsqueletoBoletos()
        case .fallo(let mensaje, let sinSenal):
            V4EstadoError(mensaje: mensaje, sinSenal: sinSenal) {
                Task { await cargar(abrirOrden: false) }
            }
            V4SinCuentaTarjeta { agregandoCodigo = true }
        case .listo(let carteras):
            if carteras.isEmpty {
                V4EstadoPantalla(
                    clave: "boletos", glifo: "ticket", color: V4Modulos.firma,
                    titulo: "Todavía no hay boletos aquí",
                    detalle: "Cuando compres un boleto lo verás en esta pestaña, con su QR listo para la puerta.",
                    accionTitulo: "Ver cartelera",
                    accion: { nav.pestana = .inicio }
                )
                V4SinCuentaTarjeta { agregandoCodigo = true }
            } else {
                listaV4(carteras, c)
            }
        }
    }

    private func listaV4(_ carteras: [Wallet], _ c: V4Colores) -> some View {
        let partes = CompradorBoletosLogica.separar(carteras)
        let enPasados: Bool = pestanaV4 == 1
        let visibles: [Wallet] = enPasados ? partes.anteriores : partes.proximos
        return VStack(alignment: .leading, spacing: 20) {
            V4Segmentado(
                opciones: V4BoletosLogica.pestanas(proximos: partes.proximos.count, pasados: partes.anteriores.count),
                seleccion: $pestanaV4, alto: 50)
            if visibles.isEmpty {
                V4CuentaVacio(
                    clave: "boletos", glifo: "ticket", color: c.goldText,
                    titulo: enPasados ? "Sin eventos pasados" : "Sin eventos próximos",
                    detalle: enPasados ? "Aquí quedan los boletos de lo que ya viste." : "Aquí verás los boletos de lo que viene.")
            } else {
                tarjetasV4(visibles, pasado: enPasados, ahora: Date())
            }
            V4SinCuentaTarjeta { agregandoCodigo = true }
        }
    }

    /// La foto del evento con su punto focal si la cartelera todavía lo trae; si no, la imagen de siempre.
    private func fotoV4(_ evento: WalletEvent, columnas: Int) -> (fuente: V4ArteFuente, glifo: String) {
        let util: CGFloat = min(medidas.ancho, Adaptable.anchoContenido) - 2 * V4Espacio.margen
        if let ficha = modelo.catalogo.first(where: { (e: EventoCatalogo) -> Bool in e.id == evento.id }) {
            return (V4Imagen.fuente(ficha, variante: "card", ancho: max(320, util / CGFloat(columnas))), V4Imagen.glifo(ficha))
        }
        return (V4ArteFuente(url: Configuracion.urlImagen(modelo.imagen(de: evento))), "ticket")
    }

    private func tarjetasV4(_ carteras: [Wallet], pasado: Bool, ahora: Date) -> some View {
        let separacion: CGFloat = pasado ? V4Espacio.s3 : V4Espacio.s4
        // Dos columnas con ancho de tableta o el teléfono acostado; con letra grande o un solo evento, una.
        let columnas: Int = medidas.ancho >= 600 && carteras.count > 1 && !Adaptable.esLetraGrande(tamanoDeLetraV4) ? 2 : 1
        let rejilla: [GridItem] = Array(
            repeating: GridItem(.flexible(), spacing: V4Espacio.s4, alignment: .top), count: columnas)
        return LazyVGrid(columns: rejilla, spacing: separacion) {
            ForEach(carteras, id: \.event.id) { (cartera: Wallet) in
                Button {
                    Haptica.toque(.light)
                    ruta.append(.evento(cartera.event.id))
                } label: {
                    if pasado {
                        V4TarjetaBoletos(cartera: cartera, pasado: true, imagen: modelo.imagen(de: cartera.event), ahora: ahora)
                    } else {
                        let foto: (fuente: V4ArteFuente, glifo: String) = fotoV4(cartera.event, columnas: columnas)
                        V4BoletoGrande(cartera: cartera, fuente: foto.fuente, glifo: foto.glifo, ahora: ahora)
                    }
                }
                .buttonStyle(V4EstiloPulsado(hundimiento: 0.985))
            }
        }
    }
}
