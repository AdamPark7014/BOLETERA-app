import SwiftUI
import UIKit

/// Las hojas inferiores que puede abrir la pantalla de un boleto. Una sola para que nunca haya dos a la vez.
enum BoletoHoja: Identifiable {
    case transferir(BoletoResumen)
    case reventa(BoletoResumen)
    case reenviar(folio: String, evento: String)
    case compartir(BoletoArchivo)
    case mensaje(MensajeHoja)
    case calendario(EventoParaCalendario)
    case titular(BoletoResumen, nombre: String)
    case repartir(evento: String, boletos: [BoletoParaRepartir])

    var id: String {
        switch self {
        case .transferir(let boleto): return "transferir-\(boleto.id)"
        case .reventa(let boleto): return "reventa-\(boleto.id)"
        case .reenviar(let folio, _): return "reenviar-\(folio)"
        case .compartir(let archivo): return "compartir-\(archivo.id.uuidString)"
        case .mensaje(let mensaje): return "mensaje-\(mensaje.id.uuidString)"
        case .calendario(let evento): return "calendario-\(evento.id)"
        case .titular(let boleto, _): return "titular-\(boleto.id)"
        case .repartir(let evento, _): return "repartir-\(evento)"
        }
    }
}

/// Lo que mide una página del carrusel (QR, encabezado y ubicación): el carrusel se ajusta a esa altura y no deja un hueco
/// bajo el subtítulo con letra grande (COMP-R3-02).
private struct AlturaPaginaClave: PreferenceKey {
    static let defaultValue: CGFloat = 0

    static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) {
        value = max(value, nextValue())
    }
}

/// Los boletos de un evento: carrusel con el QR de cada uno, sus datos y lo que se puede hacer con ellos
/// (transferir, poner en reventa, reenviar, PDF y folio de la orden).
///
/// El QR se genera en el teléfono, así que sirve sin señal. La clave de cada boleto (`signingKey`) solo se
/// entrega a `CodigoRotativoView`: aquí no se imprime, no se guarda y no aparece en ningún texto.
@MainActor
struct BoletoDetalleView: View {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    @Environment(\.verticalSizeClass) private var claseVertical
    @Environment(\.dynamicTypeSize) private var tamano
    @Environment(SessionStore.self) private var sesion
    @Environment(CompradorNavegacion.self) private var nav
    @Environment(\.medidasComprador) private var medidas
    @Environment(\.displayScale) private var escala

    let modelo: BoletosModelo
    let eventoId: String
    /// La hoja que Inicio pidió abrir con el boleto («Agregar al calendario», «Transferir»); `.verQR` o `nil` = ninguna. Se atiende una vez.
    private let accionInicial: AccionAlAbrirBoleto?

    @State private var seleccion: String
    @State private var accionAtendida = false
    @State private var extras = BoletoAccionesModelo()
    @State private var hoja: BoletoHoja?
    @State private var copiado = false
    /// La pantalla se está grabando o compartiendo (grabación, espejo, videollamada).
    @State private var grabando = false
    /// Alto real de la página más alta del carrusel; 0 mientras no se mide (entonces vale el cálculo de abajo).
    @State private var alturaMedida: CGFloat = 0
    @ScaledMetric(relativeTo: .body) private var alturaCarrusel: CGFloat = 392
    @ScaledMetric(relativeTo: .body) private var alturaCarruselHorizontal: CGFloat = 300

    /// Teléfono en horizontal: poca altura. El QR se achica y va primero para que se vea entero sin deslizar.
    private var enHorizontal: Bool { claseVertical == .compact }
    /// El diseño v4 (maqueta 06): teléfono vertical con letra normal. El teléfono acostado, el iPad y la letra de accesibilidad siguen con
    /// la pantalla de siempre.
    private var usaV4: Bool {
        piel.v2 && (Adaptable.esLetraGrande(tamano) || (V4InicioContenido.aplica(ancho: medidas.ancho) && !enHorizontal))
    }
    /// El diseño v4 en tableta y con el teléfono acostado (maqueta 93): el boleto a la izquierda; a la derecha, los boletos de la compra,
    /// las acciones y los datos. Con letra de accesibilidad, una sola columna (`usaV4`).
    private var usaV4Ancho: Bool {
        piel.v2 && !Adaptable.esLetraGrande(tamano) && !(V4InicioContenido.aplica(ancho: medidas.ancho) && !enHorizontal)
    }
    /// Cualquiera de los dos v4: la barra del sistema se esconde y el fondo es el del sistema nuevo.
    private var conCromoV4: Bool { usaV4 || usaV4Ancho }
    private var ladoDelCodigo: CGFloat { enHorizontal ? 150 : (piel.v2 ? 300 : 240) }

    init(modelo: BoletosModelo, eventoId: String, boletoInicial: String? = nil, accionInicial: AccionAlAbrirBoleto? = nil) {
        self.modelo = modelo
        self.eventoId = eventoId
        self.accionInicial = accionInicial
        let ordenados: [WalletTicket] = modelo.cartera(eventoId: eventoId)
            .map { CompradorBoletosLogica.boletosOrdenados($0) } ?? []
        _seleccion = State(initialValue: boletoInicial ?? ordenados.first?.id ?? "")
    }

    // MARK: Datos

    private var cartera: Wallet? { modelo.cartera(eventoId: eventoId) }

    private var boletos: [WalletTicket] {
        guard let cartera else { return [] }
        return CompradorBoletosLogica.boletosOrdenados(cartera)
    }

    private var idsBoletos: [String] { boletos.map { $0.id } }

    private var tituloDeBarra: String {
        guard let cartera else { return "Boletos" }
        return enHorizontal ? cartera.event.title : "Tus boletos"
    }

    private var boletoActual: WalletTicket? {
        boletos.first { $0.id == seleccion } ?? boletos.first
    }

    var body: some View {
        Group {
            if let cartera {
                if usaV4 {
                    contenidoV4(cartera)
                } else if usaV4Ancho {
                    contenidoV4Ancho(cartera)
                } else {
                    contenido(cartera)
                }
            } else {
                EstadoVacioView(
                    icono: "ticket.fill",
                    titulo: "Ya no tienes boletos de este evento",
                    detalle: "Si los transferiste o los pusiste en reventa, ya no aparecen aquí.",
                    color: BtAccion.marca,
                    accionTitulo: "Volver a Boletos",
                    accion: { cerrar() }
                )
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background((conCromoV4 ? piel.v4.bg : piel.fondo).ignoresSafeArea())
        // v4: la barra de arriba es propia (atrás, «Boleto 1 de 2» y su zona); se esconde la del sistema y se conserva el gesto de volver.
        .toolbar((conCromoV4 && cartera != nil) ? Visibility.hidden : Visibility.visible, for: .navigationBar)
        .background { if conCromoV4 { HabilitarGestoDeVolver() } }
        // El boleto va a pantalla completa (el QR en la fila de la puerta): sin la barra de pestañas de abajo.
        .ocultaBarraInferior()
        // El nombre del evento ya va grande en la cabecera (en vertical): la barra solo dice qué pantalla es (COMP-08);
        // acostado no hay cabecera y la barra lleva el nombre.
        .navigationTitle(tituloDeBarra)
        .navigationBarTitleDisplayMode(.inline)
        .toolbarBackground(piel.fondo, for: .navigationBar)
        .toolbarColorScheme(piel.esquema, for: .navigationBar)
        .task(id: eventoId) {
            // «Agregar al calendario» no depende de la red: se abre ya. «Transferir» espera a saber si el boleto ya está ofrecido.
            if accionInicial == .calendario { atenderAccionInicial() }
            await extras.cargarPendientes(comprador: sesion.comprador)
            if accionInicial == .transferir { atenderAccionInicial() }
        }
        .onChange(of: idsBoletos) { _, _ in corregirSeleccion() }
        // Al cambiar la letra o girar el teléfono se vuelve a medir, empezando por el cálculo de siempre (que sobra).
        .onChange(of: tamano) { _, _ in alturaMedida = 0 }
        .onChange(of: enHorizontal) { _, _ in alturaMedida = 0 }
        // Si graban o comparten la pantalla (grabación, espejo, videollamada) se avisa sobre el código (FALTANTES C25).
        .onAppear { grabando = Self.pantallaCapturada() }
        .onReceive(NotificationCenter.default.publisher(for: UIScreen.capturedDidChangeNotification)) { _ in
            grabando = Self.pantallaCapturada()
        }
        .sheet(item: $hoja) { destino in
            hojaContenido(destino)
        }
    }

    // MARK: Contenido

    private func contenido(_ cartera: Wallet) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: enHorizontal ? 8 : 16) {
                if !enHorizontal {
                    cabecera(cartera.event)
                }
                if let boleto = boletoActual, !enHorizontal {
                    avisos(boleto, cartera)
                }
                carrusel(cartera)
                if let boleto = boletoActual, enHorizontal {
                    avisos(boleto, cartera)
                }
                if let boleto = boletoActual {
                    DatosDelBoleto(
                        boleto: boleto,
                        titular: titular(de: boleto),
                        sincronizada: modelo.sincronizada,
                        alEditarTitular: accionEditarTitular(boleto, cartera)
                    )
                    seccionAcciones(boleto, cartera)
                    folioDeOrden(boleto)
                }
            }
            .padding(.horizontal, Esp.margen)
            .padding(.top, Esp.s)
            .padding(.bottom, Esp.xl)
            .compradorAnchoLegible(Adaptable.anchoForma)
        }
        .scrollIndicators(.hidden)
    }

    @ViewBuilder
    private func cabecera(_ evento: WalletEvent) -> some View {
        if piel.v2 { cabeceraV2(evento) } else { cabeceraClasica(evento) }
    }

    /// v2: el nombre del evento en el rol de título y debajo, cuándo y dónde; sin mayúsculas gritadas.
    private func cabeceraV2(_ evento: WalletEvent) -> some View {
        VStack(alignment: .leading, spacing: Esp.mini) {
            Text(evento.title)
                .btRol(BtLetra.title)
                .foregroundStyle(piel.bt.text1)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityAddTraits(.isHeader)
            let linea = CompradorBoletosLogica.lineaFechaYRecinto(evento)
            if !linea.isEmpty {
                Text(linea)
                    .btRol(BtLetra.callout)
                    .foregroundStyle(piel.bt.text2)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func cabeceraClasica(_ evento: WalletEvent) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            // Con letra grande el título baja un escalón para no partirse en 3 renglones (COMP-R3-02).
            Text(evento.title.uppercased())
                .font(Tipografia.titulo(BoletoRonda8.tamanoTituloEvento(letraGrande: Adaptable.esLetraGrande(tamano))))
                .foregroundStyle(piel.tinta)
                .lineLimit(Adaptable.esLetraGrande(tamano) ? nil : 3)
                .minimumScaleFactor(Adaptable.esLetraGrande(tamano) ? 1 : 0.7)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityAddTraits(.isHeader)
            let linea = CompradorBoletosLogica.lineaFechaYRecinto(evento)
            if !linea.isEmpty {
                Text(linea)
                    .font(Tipografia.cifra(14, .regular))
                    .foregroundStyle(piel.tintaSuave)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func carrusel(_ cartera: Wallet) -> some View {
        let lista: [WalletTicket] = boletos
        let total: Int = lista.count
        return TabView(selection: $seleccion) {
            ForEach(Array(lista.enumerated()), id: \.element.id) { posicion, boleto in
                BoletoPaginaView(
                    boleto: boleto,
                    eventId: cartera.event.id,
                    numero: posicion + 1,
                    total: total,
                    espacioInferior: BoletoRonda8.espacioInferiorDePuntos(paginas: total),
                    lado: ladoDelCodigo
                )
                .background(
                    GeometryReader { (geo: GeometryProxy) in
                        Color.clear.preference(key: AlturaPaginaClave.self, value: geo.size.height)
                    }
                )
                .tag(boleto.id)
            }
        }
        .tabViewStyle(.page(indexDisplayMode: (total > 1 && !piel.v2) ? .always : .never))
        .indexViewStyle(.page(backgroundDisplayMode: .always))
        // v2: los puntos son propios (dorados, de la marca). El control del sistema los pintaba con la apariencia del TELÉFONO:
        // con el teléfono en oscuro y la app en Marfil el punto activo salía blanco sobre una píldora clara y no se veía.
        .overlay(alignment: .bottom) {
            if piel.v2 && total > 1 {
                // Dos puntos de 8 pt no le dicen a nadie que hay más boletos: con los puntos va la frase «1 de 3 · desliza».
                let actual: Int = lista.firstIndex(where: { (b: WalletTicket) -> Bool in b.id == seleccion }) ?? 0
                VStack(spacing: Esp.mini) {
                    PuntosDePaginaBT(total: total, actual: actual)
                    Text(BoletoLegible.pistaDeDeslizar(actual: actual, total: total))
                        .btRol(BtLetra.caption)
                        .foregroundStyle(piel.bt.text2)
                        .lineLimit(1)
                        .minimumScaleFactor(0.8)
                }
                .padding(.bottom, Esp.s)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel(BoletoLegible.pistaDeDeslizar(actual: actual, total: total))
            }
        }
        .onPreferenceChange(AlturaPaginaClave.self) { (nueva: CGFloat) in
            if nueva > 0 && abs(nueva - alturaMedida) > 0.5 { alturaMedida = nueva }
        }
        .frame(height: alturaDelCarrusel)
    }

    /// El alto medido de las páginas; antes de medir, el cálculo escalado con la letra.
    private var alturaDelCarrusel: CGFloat {
        if alturaMedida > 0 { return alturaMedida }
        return enHorizontal ? alturaCarruselHorizontal : alturaCarrusel
    }

    // MARK: Avisos

    @ViewBuilder
    private func avisos(_ boleto: WalletTicket, _ cartera: Wallet) -> some View {
        // Cancelado o reprogramado (API `event.notice`): lo primero que se lee, antes del QR.
        if let aviso = AvisoDeEventoLogica.de(cartera.event) {
            AvisoDeEventoView(aviso: aviso)
        }
        if grabando && boleto.esUtilizable {
            BannerAviso(
                texto: "Se está grabando o compartiendo tu pantalla. Tu código cambia solo, pero no lo muestres en una videollamada.",
                tipo: .aviso
            )
        }
        // Un boleto vigente de un evento que viene: invitación a los recordatorios mientras el sistema no se haya consultado.
        if boleto.esUtilizable, !CompradorBoletosLogica.eventoYaPaso(cartera.event.startsAt) {
            InvitacionARecordatorios()
        }
        if CompradorBoletosLogica.eventoYaPaso(cartera.event.startsAt) && !cartera.event.cancelado {
            BannerAviso(texto: "Este evento ya pasó.", tipo: .info)
        }
        if let oferta = ofertaVigente(de: boleto) {
            VStack(alignment: .leading, spacing: 2) {
                BannerAviso(
                    texto: "Ofreciste este boleto a \(oferta.correoDestino). Sigue siendo tuyo y su QR funciona "
                        + "hasta que lo acepte.",
                    tipo: .info
                )
                BotonTexto(titulo: extras.cancelando ? "Cancelando…" : "Cancelar la transferencia", color: piel.peligro) {
                    cancelarTransferencia(oferta)
                }
                .disabled(extras.cancelando)
            }
        } else if permiso(de: boleto) == .recibida {
            BannerAviso(
                texto: "Te transfirieron este boleto. Lo puedes usar y ponerlo en reventa, "
                    + "pero no volver a transferirlo desde la app.",
                tipo: .info
            )
        }
    }

    // MARK: Acciones

    @ViewBuilder
    private func seccionAcciones(_ boleto: WalletTicket, _ cartera: Wallet) -> some View {
        if piel.v2 { accionesV2(boleto, cartera) } else { accionesClasicas(boleto, cartera) }
    }

    /// v2: SOLO dos acciones a la vista (Transferir y Poner en reventa, en contorno: el protagonista es el QR) y lo demás
    /// (reenviar, PDF) en el menú «Más».
    private func accionesV2(_ boleto: WalletTicket, _ cartera: Wallet) -> some View {
        let activo: Bool = boleto.esUtilizable
        let permitido: PermisoTransferir = permiso(de: boleto)
        let resumen = BoletoResumen(id: boleto.id, evento: cartera.event.title, ubicacion: boleto.ubicacion)
        let yaPaso: Bool = CompradorBoletosLogica.eventoYaPaso(cartera.event.startsAt)
        let folio: String? = boleto.orderPublicId
        // «Añadir al calendario» solo para un boleto vigente de un evento que aún no pasa.
        let paraCalendario: EventoParaCalendario? = (activo && !yaPaso) ? RecordatoriosLogica.paraCalendario(cartera.event) : nil
        // «Repartir boletos»: con dos o más boletos que se pueden mandar, para mandarlos a varias personas a la vez.
        let repartibles: [BoletoParaRepartir] = yaPaso ? [] : boletosParaRepartir()
        return VStack(spacing: Esp.s) {
            // Lado a lado, sin ícono y con letra normal: «Poner en reventa» cabe en UN renglón y los dos botones miden lo mismo (antes
            // partía en dos y quedaba más alto que «Transferir»). Con letra grande, uno debajo del otro, con su ícono y a todo el ancho.
            if Adaptable.esLetraGrande(tamano) {
                VStack(spacing: Esp.s) {
                    botonTransferir(resumen, activo: activo, permitido: permitido, conIcono: true)
                    botonReventa(resumen, activo: activo, yaPaso: yaPaso, permitido: permitido, conIcono: true)
                }
            } else {
                HStack(spacing: Esp.s) {
                    botonTransferir(resumen, activo: activo, permitido: permitido, conIcono: false)
                    botonReventa(resumen, activo: activo, yaPaso: yaPaso, permitido: permitido, conIcono: false)
                }
            }
            if folio != nil || paraCalendario != nil || repartibles.count >= 2 {
                Menu {
                    if repartibles.count >= 2 {
                        Button {
                            hoja = .repartir(evento: cartera.event.title, boletos: repartibles)
                        } label: { Label { Text("Repartir boletos") } icon: { Image("ph_users") } }
                    }
                    if let eventoCal = paraCalendario {
                        Button {
                            hoja = .calendario(eventoCal)
                        } label: { Label { Text("Añadir al calendario") } icon: { Image("ph_calendar_plus") } }
                    }
                    if let folio {
                        Button {
                            hoja = .reenviar(folio: folio, evento: cartera.event.title)
                        } label: { Label { Text("Reenviar boletos") } icon: { Image("ph_envelope_simple") } }
                        Button {
                            descargarPdf(folio)
                        } label: { Label { Text("Descargar PDF") } icon: { Image("ph_download_simple") } }
                    }
                } label: {
                    // Con forma de botón (contorno fino): antes era solo un texto gris que no parecía tocable.
                    HStack(spacing: Esp.s) {
                        IconoBT("ph_dots_three", tam: 22, relleno: false)
                        Text("Más").btRol(BtLetra.bodyStrong)
                    }
                    .foregroundStyle(piel.bt.text1)
                    .frame(maxWidth: .infinity, minHeight: BtTamano.tactilMinimo)
                    .overlay(RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous).stroke(piel.bt.hairline, lineWidth: 1))
                    .contentShape(Rectangle())
                }
                .disabled(!activo || extras.preparandoPdf)
                .accessibilityLabel("Más acciones del boleto")
            }
        }
    }

    private func botonTransferir(_ resumen: BoletoResumen, activo: Bool, permitido: PermisoTransferir, conIcono: Bool = true) -> some View {
        BotonSecundario(titulo: "Transferir", icono: conIcono ? "paperplane.fill" : nil) { hoja = .transferir(resumen) }
            .disabled(!activo || permitido != .permitida)
    }

    private func botonReventa(
        _ resumen: BoletoResumen, activo: Bool, yaPaso: Bool, permitido: PermisoTransferir, conIcono: Bool = true
    ) -> some View {
        BotonSecundario(titulo: "Poner en reventa", icono: conIcono ? "tag.fill" : nil) { hoja = .reventa(resumen) }
            .disabled(!activo || yaPaso || estaOfrecido(permitido))
    }

    private func accionesClasicas(_ boleto: WalletTicket, _ cartera: Wallet) -> some View {
        let activo: Bool = boleto.esUtilizable
        let permitido: PermisoTransferir = permiso(de: boleto)
        let resumen = BoletoResumen(id: boleto.id, evento: cartera.event.title, ubicacion: boleto.ubicacion)
        let yaPaso: Bool = CompradorBoletosLogica.eventoYaPaso(cartera.event.startsAt)
        let folio: String? = boleto.orderPublicId
        return VStack(spacing: 10) {
            BotonPrincipal(titulo: "Transferir", icono: "paperplane.fill") {
                hoja = .transferir(resumen)
            }
            .disabled(!activo || permitido != .permitida)
            BoletoAccionFila(
                icono: "tag.fill",
                color: Marca.dorado,
                titulo: "Poner en reventa",
                detalle: "Véndelo al precio que pongas, dentro del tope del evento"
            ) {
                hoja = .reventa(resumen)
            }
            .disabled(!activo || yaPaso || estaOfrecido(permitido))
            let repartibles: [BoletoParaRepartir] = yaPaso ? [] : boletosParaRepartir()
            if repartibles.count >= 2 {
                BoletoAccionFila(
                    icono: "person.2.fill",
                    color: Marca.dorado,
                    titulo: "Repartir boletos",
                    detalle: "Mándalos a varias personas a la vez"
                ) {
                    hoja = .repartir(evento: cartera.event.title, boletos: repartibles)
                }
            }
            if let eventoCal = RecordatoriosLogica.paraCalendario(cartera.event), activo, !yaPaso {
                BoletoAccionFila(
                    icono: "calendar.badge.plus",
                    color: Marca.dorado,
                    titulo: "Añadir al calendario",
                    detalle: "Con aviso un día y dos horas antes"
                ) {
                    hoja = .calendario(eventoCal)
                }
            }
            if let folio {
                BoletoAccionFila(
                    icono: "envelope.fill",
                    color: Marca.dorado,
                    titulo: "Reenviar boletos",
                    detalle: "Al correo con el que se compró"
                ) {
                    hoja = .reenviar(folio: folio, evento: cartera.event.title)
                }
                .disabled(!activo)
                BoletoAccionFila(
                    icono: "arrow.down.doc.fill",
                    color: Marca.dorado,
                    titulo: "Descargar PDF",
                    detalle: "Para imprimirlo o guardarlo",
                    ocupado: extras.preparandoPdf
                ) {
                    descargarPdf(folio)
                }
                .disabled(!activo || extras.preparandoPdf)
            }
        }
    }

    /// Ya tiene una transferencia en espera: el servidor no deja ponerlo en reventa ni ofrecerlo a otra persona.
    private func estaOfrecido(_ permiso: PermisoTransferir) -> Bool {
        if case .ofrecida = permiso { return true }
        return false
    }

    @ViewBuilder
    private func folioDeOrden(_ boleto: WalletTicket) -> some View {
        if let folio = boleto.orderPublicId {
            // El código y «Copiar» en una fila; con letra grande, uno debajo del otro.
            let disposicion: AnyLayout = CompradorMedidas.filaOColumna(
                apilar: Adaptable.esLetraGrande(tamano), horizontal: .leading, vertical: .center, espacio: Esp.m
            )
            disposicion {
                // Dato de apoyo (para recuperar la compra o escribir a soporte): chico y sin protagonismo; «Copiar» lo lleva
                // al portapapeles (COMP-R3-02).
                // El código crudo («CI-ORD-0001») ya no se enseña: se copia con el botón (COMP-R3-02).
                VStack(alignment: .leading, spacing: 2) {
                    Text(BoletoRonda8.tituloCodigoOrden)
                        .font(Tipografia.texto(14, .semibold))
                        .foregroundStyle(piel.tinta)
                    Text(BoletoRonda8.ayudaCodigoOrden)
                        .font(Tipo.secundario)
                        .foregroundStyle(piel.tintaSuave)
                        .fixedSize(horizontal: false, vertical: true)
                }
                if !Adaptable.esLetraGrande(tamano) { Spacer(minLength: 8) }
                Button {
                    copiar(folio)
                } label: {
                    HStack(spacing: 6) {
                        IconoBT(copiado ? "checkmark.circle.fill" : "doc.on.doc.fill", tam: 22)
                            .foregroundStyle(copiado ? piel.exito : BtAccion.marca)
                        Text(copiado ? "Copiado" : "Copiar")
                            .font(Tipografia.texto(15, .semibold))
                            .foregroundStyle(piel.tinta)
                    }
                    .frame(minWidth: 44, minHeight: 44)
                    .contentShape(Rectangle())
                }
                .buttonStyle(EstiloPresionado())
                .accessibilityLabel("Copiar el código de orden")
                .accessibilityIdentifier("boleto.copiar-codigo-orden")
            }
            .tarjeta(piel)
        }
    }

    // MARK: Hojas

    @ViewBuilder
    private func hojaContenido(_ destino: BoletoHoja) -> some View {
        switch destino {
        case .transferir(let boleto):
            TransferirHoja(boleto: boleto, alTransferir: { alCambiar() })
        case .reventa(let boleto):
            ReventaPublicarHoja(boleto: boleto, alPublicar: { alCambiar() })
        case .reenviar(let folio, let evento):
            BoletoReenviarHoja(folio: folio, evento: evento)
        case .compartir(let archivo):
            HojaCompartir(elementos: [archivo.url])
                .ignoresSafeArea()
                .presentationDetents([.medium, .large])
        case .mensaje(let mensaje):
            HojaMensajeView(mensaje: mensaje)
        case .calendario(let evento):
            AnadirAlCalendarioHoja(evento: evento, alTerminar: { hoja = nil })
                .ignoresSafeArea()
        case .titular(let boleto, let nombre):
            TitularHoja(boleto: boleto, nombreActual: nombre, alGuardar: { alCambiar() })
        case .repartir(let evento, let lista):
            RepartirHoja(evento: evento, boletos: lista, alRepartir: { alCambiar() })
        }
    }

    // MARK: Lógica de la pantalla

    /// Los boletos vigentes del evento que se pueden mandar a otra persona (no los recibidos ni los ya ofrecidos).
    private func boletosParaRepartir() -> [BoletoParaRepartir] {
        boletos
            .filter { (b: WalletTicket) -> Bool in b.esUtilizable && permiso(de: b) == .permitida }
            .map { (b: WalletTicket) -> BoletoParaRepartir in BoletoParaRepartir(id: b.id, ubicacion: b.ubicacion) }
    }

    /// «¿Quién va a entrar?»: el nombre se cambia mientras el boleto sirva y el evento no haya pasado.
    private func accionEditarTitular(_ boleto: WalletTicket, _ cartera: Wallet) -> (() -> Void)? {
        guard boleto.esUtilizable, !CompradorBoletosLogica.eventoYaPaso(cartera.event.startsAt) else { return nil }
        let resumen = BoletoResumen(id: boleto.id, evento: cartera.event.title, ubicacion: boleto.ubicacion)
        let nombre: String = boleto.holderName ?? sesion.usuario?.nombreCompleto ?? ""
        return { hoja = .titular(resumen, nombre: nombre) }
    }

    @MainActor
    private static func pantallaCapturada() -> Bool {
        let escenas: [UIWindowScene] = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        return escenas.contains { (e: UIWindowScene) -> Bool in e.screen.isCaptured }
    }

    private func titular(de boleto: WalletTicket) -> String {
        CompradorBoletosLogica.titular(boleto, respaldo: sesion.usuario?.nombreOCorreo) ?? "Titular de la cuenta"
    }

    private func permiso(de boleto: WalletTicket) -> PermisoTransferir {
        CompradorBoletosLogica.permisoTransferir(
            idBoleto: boleto.id,
            propiedad: modelo.propiedad,
            pendientes: extras.pendientes
        )
    }

    private func ofertaVigente(de boleto: WalletTicket) -> TransferenciaPendiente? {
        extras.pendientes.first { $0.ticketId == boleto.id }
    }

    /// Abre la hoja que pidió Inicio, una sola vez y con las mismas reglas de siempre: calendario solo para un boleto vigente de un
    /// evento que no ha pasado; transferir solo si el permiso es «permitida». Si no aplica, se queda el QR sin hoja ni error.
    private func atenderAccionInicial() {
        guard !accionAtendida, hoja == nil, let accion = accionInicial, let cartera, let boleto = boletoActual else { return }
        guard boleto.esUtilizable, !CompradorBoletosLogica.eventoYaPaso(cartera.event.startsAt) else { return }
        switch accion {
        case .verQR:
            break
        case .calendario:
            if let evento = RecordatoriosLogica.paraCalendario(cartera.event) { hoja = .calendario(evento) }
        case .transferir:
            if permiso(de: boleto) == .permitida {
                hoja = .transferir(BoletoResumen(id: boleto.id, evento: cartera.event.title, ubicacion: boleto.ubicacion))
            }
        }
        accionAtendida = true
    }

    /// Si el boleto que se veía desaparece de la lista (se transfirió o se vendió), pasa al primero que quede.
    private func corregirSeleccion() {
        if !boletos.contains(where: { $0.id == seleccion }) {
            seleccion = boletos.first?.id ?? ""
        }
    }

    /// Después de transferir o poner en reventa: avisa a Boletos y vuelve a pedir la cartera.
    /// (La vibración de éxito la da la propia hoja al terminar.)
    private func alCambiar() {
        nav.boletosCambiaron()
        Task {
            await extras.cargarPendientes(comprador: sesion.comprador)
            _ = await modelo.cargar(comprador: sesion.comprador, folioAbrir: nil)
        }
    }

    private func cancelarTransferencia(_ oferta: TransferenciaPendiente) {
        Task {
            let problema: String? = await extras.cancelarTransferencia(comprador: sesion.comprador, id: oferta.id)
            if let problema {
                Haptica.error()
                hoja = .mensaje(.error(problema, titulo: "No se pudo cancelar"))
            } else if !extras.pendientes.contains(where: { $0.id == oferta.id }) {
                Haptica.exito()
                nav.boletosCambiaron()
            }
        }
    }

    private func descargarPdf(_ folio: String) {
        Task {
            guard let resultado = await extras.prepararPdf(comprador: sesion.comprador, folio: folio) else { return }
            switch resultado {
            case .listo(let archivo):
                hoja = .compartir(archivo)
            case .fallo(let mensaje):
                Haptica.error()
                hoja = .mensaje(.error(mensaje, titulo: "No se pudo descargar el PDF"))
            }
        }
    }

    private func copiar(_ folio: String) {
        UIPasteboard.general.string = folio
        Haptica.toque(.light)
        copiado = true
        Task {
            try? await Task.sleep(nanoseconds: 2_000_000_000)
            copiado = false
        }
    }
}

// MARK: Datos del boleto

/// Zona, fila y asiento; titular, puerta, tipo y código; y la nota de que el QR se genera en el teléfono.
struct DatosDelBoleto: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var tamano

    let boleto: WalletTicket
    let titular: String
    let sincronizada: Bool
    /// Con esto, la fila del titular lleva «Cambiar» (abre «¿Quién va a entrar?»); `nil` = solo se lee.
    var alEditarTitular: (() -> Void)? = nil

    @State private var codigoCopiado = false

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            if !CompradorBoletosLogica.celdas(de: boleto).isEmpty {
                celdas
                Rectangle().fill(piel.borde).frame(height: 1)
            }
            HStack(spacing: Esp.s) {
                fila(icono: "person.fill", color: Marca.dorado, titulo: "Titular", valor: titular)
                if let alEditarTitular {
                    Button(action: alEditarTitular) {
                        Text("Cambiar")
                            .font(Tipo.secundarioSemi)
                            .foregroundStyle(piel.acento)
                            .frame(minWidth: Alto.toque, minHeight: Alto.toque)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Cambiar el nombre del titular")
                    .accessibilityIdentifier("boleto.titular.cambiar")
                }
            }
            // La puerta solo se enseña si el boleto la trae: «Puerta según el recinto» era relleno (COMP-08).
            if let puerta = CompradorBoletosLogica.puerta(boleto.gate) {
                fila(icono: "arrow.right.circle.fill", color: Marca.dorado, titulo: "Puerta", valor: puerta)
            }
            // El tipo de boleto solo si dice algo que la zona y «Admisión general» no dicen ya (o si es de niño, etc.).
            if tipoAMostrar != nil || boleto.buyerType != nil {
                tipo
            }
            codigo
            if boleto.esUtilizable {
                Rectangle().fill(piel.borde).frame(height: 1)
                nota
            }
        }
        .tarjeta(piel)
    }

    private var celdas: some View {
        let lista: [CeldaBoleto] = CompradorBoletosLogica.celdas(de: boleto)
        let grande: Bool = Adaptable.esLetraGrande(tamano)
        // Zona, fila y asiento lado a lado; con letra grande, una debajo de otra y sin encoger el número.
        let disposicion: AnyLayout = CompradorMedidas.filaOColumna(
            apilar: grande, horizontal: .leading, vertical: .top, espacio: Esp.s + Esp.mini / 2
        )
        return disposicion {
            ForEach(lista, id: \.etiqueta) { celda in
                VStack(alignment: .leading, spacing: 2) {
                    Text(celda.etiqueta.uppercased())
                        .font(Tipografia.texto(11, .bold))
                        .foregroundStyle(piel.tintaSuave)
                    Text(celda.valor)
                        .font(Tipografia.cifra(20, .bold))
                        .foregroundStyle(piel.tinta)
                        .lineLimit(grande ? nil : 2)
                        .minimumScaleFactor(grande ? 1 : 0.6)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityElement(children: .combine)
            }
        }
    }

    private func fila(icono: String, color: Color, titulo: String, valor: String) -> some View {
        HStack(spacing: 12) {
            IconoCuadro(sistema: icono, color: color, lado: 34)
            VStack(alignment: .leading, spacing: 1) {
                Text(titulo)
                    .font(Tipografia.texto(12, .semibold))
                    .foregroundStyle(piel.tintaSuave)
                Text(valor)
                    .font(Tipografia.cifra(16, .semibold))
                    .foregroundStyle(piel.tinta)
                    .lineLimit(Adaptable.esLetraGrande(tamano) ? nil : 2)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .accessibilityElement(children: .combine)
    }

    /// El tipo de boleto que se enseña; `nil` si repetiría lo que ya dicen la zona o «Admisión general».
    private var tipoAMostrar: String? {
        CompradorBoletosLogica.tipoVisible(tipo: boleto.ticketType, zona: boleto.section, fila: boleto.row)
    }

    private var tipo: some View {
        HStack(spacing: 12) {
            IconoCuadro(sistema: "ticket.fill", color: Marca.dorado, lado: 34)
            VStack(alignment: .leading, spacing: 1) {
                Text("Tipo de boleto")
                    .font(Tipografia.texto(12, .semibold))
                    .foregroundStyle(piel.tintaSuave)
                Text(tipoAMostrar ?? (boleto.ticketType ?? "General"))
                    .font(Tipografia.texto(16, .semibold))
                    .foregroundStyle(piel.tinta)
                    .lineLimit(Adaptable.esLetraGrande(tamano) ? nil : 2)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            if let comprador = boleto.buyerType {
                Insignia(texto: comprador, color: BtAccion.marca)
            }
        }
        .accessibilityElement(children: .combine)
    }

    /// «Número de boleto»: un número corto y legible («N.º 001»). El código técnico completo NO se enseña (COMP-R3-02): se
    /// copia con el botón o con una pulsación larga, para soporte.
    @ViewBuilder
    private var codigo: some View {
        // Ya no se enseña «N.º 001» ni ningún fragmento del código: era un dato crudo sin uso para quien lo mira
        // (COMP-R3-02). El código completo se copia con el botón, para soporte o la puerta.
        if !boleto.code.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            HStack(spacing: 12) {
                IconoCuadro(sistema: "qrcode", color: Marca.dorado, lado: 34)
                VStack(alignment: .leading, spacing: 1) {
                    Text(BoletoRonda8.tituloCodigoBoleto)
                        .font(Tipografia.texto(14, .semibold))
                        .foregroundStyle(piel.tinta)
                    Text(BoletoRonda8.ayudaCodigoBoleto)
                        .font(Tipo.secundario)
                        .foregroundStyle(piel.tintaSuave)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                Button {
                    copiarCodigo()
                } label: {
                    IconoBT(codigoCopiado ? "checkmark.circle.fill" : "doc.on.doc", tam: 20)
                        .font(.system(size: 18, weight: .semibold))
                        .foregroundStyle(codigoCopiado ? piel.exito : piel.tintaSuave)
                        .frame(width: Alto.toque, height: Alto.toque)
                        .contentShape(Rectangle())
                }
                .buttonStyle(EstiloPresionado())
                .accessibilityLabel(codigoCopiado ? "Código copiado" : "Copiar el código completo del boleto")
            }
            .contextMenu {
                Button("Copiar código completo") { copiarCodigo() }
            }
        }
    }

    private func copiarCodigo() {
        let completo: String = boleto.code
        // Todo en el actor principal (portapapeles, vibración y el estado de la pantalla), sin depender de dónde se llame.
        Task { @MainActor in
            UIPasteboard.general.string = completo
            Haptica.toque(.light)
            codigoCopiado = true
            try? await Task.sleep(nanoseconds: 2_000_000_000)
            codigoCopiado = false
        }
    }

    private var nota: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .top, spacing: 10) {
                IconoBT("lock.fill", tam: 22).foregroundStyle(BtAccion.marca)
                Text("El código se genera en este \(TextosSalida.aparatoActual()). Una captura no sirve: caduca en \(RotatingTicketCode.rotationSeconds) segundos.")
                    .font(Tipografia.cifra(14, .regular))
                    .foregroundStyle(piel.tintaSuave)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            HStack(spacing: 8) {
                IconoBT(sincronizada ? "wifi.slash" : "exclamationmark.circle.fill", tam: 22)
                    .foregroundStyle(sincronizada ? piel.exito : piel.aviso)
                Text(sincronizada ? "Funciona sin internet" : "Sin conexión · copia guardada")
                    .font(Tipografia.texto(14, .semibold))
                    .foregroundStyle(piel.tinta)
            }
            .accessibilityElement(children: .combine)
        }
    }
}

// MARK: Fila de acción

/// Un renglón tocable de la lista de acciones: ícono de color, título, una línea de apoyo y flecha.
struct BoletoAccionFila: View {
    @Environment(\.piel) private var piel
    @Environment(\.isEnabled) private var habilitado

    let icono: String
    let color: Color
    let titulo: String
    var detalle: String? = nil
    var ocupado = false
    let accion: () -> Void

    var body: some View {
        Button(action: accion) {
            HStack(spacing: 12) {
                IconoCuadro(sistema: icono, color: color, lado: 38)
                VStack(alignment: .leading, spacing: 2) {
                    Text(titulo)
                        .font(Tipografia.texto(16, .semibold))
                        .foregroundStyle(piel.tinta)
                    if let detalle {
                        Text(detalle)
                            .font(Tipografia.texto(13))
                            .foregroundStyle(piel.tintaSuave)
                            .multilineTextAlignment(.leading)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                if ocupado {
                    ProgressView().tint(color)
                } else {
                    IconoBT("chevron.right", tam: 14)
                        .font(.system(size: 13, weight: .bold))
                        .foregroundStyle(color)
                }
            }
            .padding(.horizontal, 14)
            .padding(.vertical, 8)
            .frame(maxWidth: .infinity, minHeight: 56)
            .background(piel.superficie, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: 14, style: .continuous).stroke(piel.borde, lineWidth: 1)
            )
            .opacity(habilitado ? 1 : 0.4)
            .contentShape(Rectangle())
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityLabel(titulo)
    }
}

// MARK: Diseño v4

/// El boleto v4 (maqueta 06). Vive aquí porque lee lo privado de la pantalla; las piezas sueltas están en `V4Boleto.swift`.
extension BoletoDetalleView {
    func contenidoV4(_ cartera: Wallet) -> some View {
        let lista: [WalletTicket] = boletos
        let actual: Int = lista.firstIndex(where: { (b: WalletTicket) -> Bool in b.id == seleccion }) ?? 0
        let subtitulo: String = boletoActual.map { (b: WalletTicket) -> String in
            V4BoletoLogica.ubicacionCorta(celdas: CompradorBoletosLogica.celdas(de: b), respaldo: b.ubicacion)
        } ?? ""
        return VStack(spacing: 0) {
            V4BoletoBarra(
                titulo: BoletoLegible.titulo(numero: actual + 1, de: lista.count), subtitulo: subtitulo, alVolver: { cerrar() },
                menu: menuV4(boletoActual, cartera))
            ScrollView {
                VStack(spacing: V4Espacio.s4) {
                    if let boleto = boletoActual {
                        avisos(boleto, cartera)
                    }
                    carruselV4(cartera)
                    if lista.count > 1 {
                        V4PuntosDelCarrusel(total: lista.count, actual: actual)
                    }
                    if let boleto = boletoActual {
                        accionesV4(boleto, cartera)
                        V4BoletoDetalles(boleto: boleto, folio: boleto.orderPublicId)
                    }
                }
                .padding(.horizontal, V4Espacio.margen)
                .padding(.top, V4Espacio.s2)
                .padding(.bottom, V4Espacio.s8)
                .compradorAnchoLegible(Adaptable.anchoForma)
            }
            .scrollIndicators(.hidden)
        }
    }

    // MARK: Carrusel

    private func carruselV4(_ cartera: Wallet) -> some View {
        let lista: [WalletTicket] = boletos
        let ancho: CGFloat = max(280, min(medidas.ancho, Adaptable.anchoForma) - 2 * V4Espacio.margen)
        let evento: WalletEvent = cartera.event
        let ficha: EventoCatalogo? = V4InicioLogica.evento(id: evento.id, en: modelo.catalogo)
        let zona: TimeZone = V4InicioBoletoLogica.zona(ficha?.timezone ?? evento.timezone)
        let respaldo: String? = ficha?.image ?? modelo.imagen(de: evento)
        let modo: V4PortadaModo = V4InicioBoletoLogica.modoDePortada(artwork: ficha?.artwork, imagen: respaldo)
        let conPortada: Bool = llevaPortadaV4(ficha, modo: modo)
        let fuente: V4ArteFuente = conPortada
            ? portadaAnchaV4(ficha, respaldo: respaldo, modo: modo, ancho: ancho) : fuenteDeLaPortadaV4(ficha, respaldo: respaldo, modo: modo)
        let credito: V4CreditoDeArte? = {
            guard conPortada || modo == .foto, let texto = ficha?.artwork?.creditoVisible else { return nil }
            return V4CreditoDeArte(texto: texto, url: ficha?.artwork?.enlaceDelCredito)
        }()
        let fecha: String = V4InicioBoletoLogica.fechaYHora(Formato.fecha(evento.startsAt), zona: zona)
        let recinto: String? = CompradorLogica.recintoCorto(evento.venue)
        let glifo: String = V4Imagen.glifo(ficha)
        return TabView(selection: $seleccion) {
            ForEach(lista, id: \.id) { (boleto: WalletTicket) in
                V4BoletoTarjeta(
                    datos: V4BoletoDatos(
                        boleto: boleto, eventId: evento.id, titulo: evento.title, fecha: fecha, recinto: recinto, modo: modo,
                        fuente: fuente, glifo: glifo, credito: credito, celdas: CompradorBoletosLogica.celdas(de: boleto),
                        ubicacion: boleto.ubicacion, titular: titular(de: boleto), sincronizada: modelo.sincronizada, conPortada: conPortada,
                        alEditarTitular: accionEditarTitular(boleto, cartera)),
                    ancho: ancho
                )
                .background(
                    GeometryReader { (geo: GeometryProxy) in
                        Color.clear.preference(key: AlturaPaginaClave.self, value: geo.size.height)
                    }
                )
                .tag(boleto.id)
            }
        }
        .tabViewStyle(.page(indexDisplayMode: .never))
        .onPreferenceChange(AlturaPaginaClave.self) { (nueva: CGFloat) in
            if nueva > 0 && abs(nueva - alturaMedida) > 0.5 { alturaMedida = nueva }
        }
        .frame(height: alturaMedida > 0 ? alturaMedida : 640)
    }

    /// Una foto (o la imagen de siempre, si el evento no trae arte propio) va a todo lo ancho; un cartel con letras se queda chico y entero.
    private func llevaPortadaV4(_ ficha: EventoCatalogo?, modo: V4PortadaModo) -> Bool {
        switch modo {
        case .foto, .banda: return true
        case .cartel: return ficha?.artwork == nil
        case .sinImagen: return false
        }
    }

    private func portadaAnchaV4(_ ficha: EventoCatalogo?, respaldo: String?, modo: V4PortadaModo, ancho: CGFloat) -> V4ArteFuente {
        guard let ficha, ficha.artwork != nil else { return V4ArteFuente(url: Configuracion.urlImagen(respaldo)) }
        return V4Imagen.fuente(ficha, variante: modo == .banda ? "banner" : "card", ancho: ancho, escala: escala)
    }

    /// La imagen de la portada de la tarjeta: la foto del arte (si es una foto), el cartel de la ficha o el de la cartelera.
    private func fuenteDeLaPortadaV4(_ ficha: EventoCatalogo?, respaldo: String?, modo: V4PortadaModo) -> V4ArteFuente {
        switch modo {
        case .foto:
            guard let ficha else { return .ninguna }
            let variante: String = ficha.artwork.flatMap { (a: EventoArte) -> String? in V4InicioBoletoLogica.varianteDeFoto(a) } ?? "poster"
            return V4Imagen.fuente(ficha, variante: variante, ancho: 252, escala: escala)
        case .cartel:
            if let ficha {
                let variante: String = ficha.artwork.flatMap { (a: EventoArte) -> String? in V4InicioBoletoLogica.varianteDeCartel(a) } ?? "poster"
                return V4Imagen.fuente(ficha, variante: variante, ancho: 92, escala: escala)
            }
            return V4ArteFuente(url: Configuracion.urlImagen(respaldo))
        case .banda, .sinImagen:
            return .ninguna
        }
    }

    // MARK: Acciones

    /// Transferir, Revender, Calendario y Cómo llegar con su ícono, con las mismas reglas de siempre: se apagan igual y abren las mismas
    /// hojas. Lo demás (repartir, reenviar, PDF) vive en «···». Con letra grande van de dos en dos.
    private func accionesV4(_ boleto: WalletTicket, _ cartera: Wallet) -> some View {
        let activo: Bool = boleto.esUtilizable
        let permitido: PermisoTransferir = permiso(de: boleto)
        let resumen = BoletoResumen(id: boleto.id, evento: cartera.event.title, ubicacion: boleto.ubicacion)
        let yaPaso: Bool = CompradorBoletosLogica.eventoYaPaso(cartera.event.startsAt)
        let paraCalendario: EventoParaCalendario? = (activo && !yaPaso) ? RecordatoriosLogica.paraCalendario(cartera.event) : nil
        let mapa: URL? = yaPaso ? nil : mapaDelRecintoV4(cartera)
        let cuantas: Int = 2 + (paraCalendario == nil ? 0 : 1) + (mapa == nil ? 0 : 1)
        let columna: GridItem = GridItem(.flexible(), spacing: V4Espacio.s1, alignment: .top)
        return LazyVGrid(
            columns: Array(repeating: columna, count: Adaptable.esLetraGrande(tamano) ? 2 : cuantas), spacing: V4Espacio.s1
        ) {
            Button {
                Haptica.toque(.light)
                hoja = .transferir(resumen)
            } label: {
                V4AccesoDelBoleto(titulo: "Transferir", clave: "transferencias", glifo: "arrows-left-right", color: V4Modulos.turquesa)
            }
            .buttonStyle(V4EstiloPulsado(hundimiento: 0.96))
            .disabled(!activo || permitido != .permitida)
            .accessibilityLabel("Transferir")
            Button {
                Haptica.toque(.light)
                hoja = .reventa(resumen)
            } label: {
                V4AccesoDelBoleto(titulo: "Revender", clave: "reventa", glifo: "tag", color: V4Modulos.esmeralda)
            }
            .buttonStyle(V4EstiloPulsado(hundimiento: 0.96))
            .disabled(!activo || yaPaso || estaOfrecido(permitido))
            .accessibilityLabel("Poner en reventa")
            if let paraCalendario {
                Button {
                    Haptica.toque(.light)
                    hoja = .calendario(paraCalendario)
                } label: {
                    V4AccesoDelBoleto(titulo: "Calendario", clave: "agregar_calendario", glifo: "calendar-plus", color: V4Modulos.ambar)
                }
                .buttonStyle(V4EstiloPulsado(hundimiento: 0.96))
                .accessibilityLabel("Añadir al calendario")
            }
            if let mapa {
                Link(destination: mapa) {
                    V4AccesoDelBoleto(titulo: "Cómo llegar", clave: "como_llegar", glifo: "map-pin", color: V4Modulos.turquesa)
                }
                .buttonStyle(V4EstiloPulsado(hundimiento: 0.96))
                .accessibilityHint("Abre el mapa")
            }
        }
    }

    private func mapaDelRecintoV4(_ cartera: Wallet) -> URL? {
        let ficha: EventoCatalogo? = V4InicioLogica.evento(id: cartera.event.id, en: modelo.catalogo)
        guard let recinto = ficha?.venueName ?? cartera.event.venue, !recinto.isEmpty else { return nil }
        return CompraEnlaces.urlMaps(recinto: recinto, ciudad: ficha?.city, latitud: ficha?.venueLat, longitud: ficha?.venueLng)
    }

    /// «···» de la barra: repartir, reenviar y PDF; `nil` si este boleto no tiene nada de eso.
    private func menuV4(_ boleto: WalletTicket?, _ cartera: Wallet) -> AnyView? {
        guard let boleto, boleto.esUtilizable else { return nil }
        let yaPaso: Bool = CompradorBoletosLogica.eventoYaPaso(cartera.event.startsAt)
        let folio: String? = boleto.orderPublicId
        let repartibles: [BoletoParaRepartir] = yaPaso ? [] : boletosParaRepartir()
        guard folio != nil || repartibles.count >= 2 else { return nil }
        let c: V4Colores = piel.v4
        return AnyView(
            Menu {
                if repartibles.count >= 2 {
                    Button {
                        hoja = .repartir(evento: cartera.event.title, boletos: repartibles)
                    } label: { Label { Text("Repartir boletos") } icon: { Image("ph_users") } }
                }
                if let folio {
                    Button {
                        hoja = .reenviar(folio: folio, evento: cartera.event.title)
                    } label: { Label { Text("Reenviar boletos") } icon: { Image("ph_envelope_simple") } }
                    Button {
                        descargarPdf(folio)
                    } label: { Label { Text("Descargar PDF") } icon: { Image("ph_download_simple") } }
                }
            } label: {
                V4Glifo("dots-three", .negrita, tam: 24)
                    .foregroundStyle(c.tx)
                    .frame(width: 44, height: 44)
                    .background(Circle().fill(c.card).v4Sombra(1, radio: 22, c))
                    .overlay { if c.oscuro { Circle().strokeBorder(c.line, lineWidth: 1) } }
                    .contentShape(Circle())
            }
            .disabled(extras.preparandoPdf)
            .accessibilityLabel("Más acciones del boleto"))
    }
}

// MARK: Diseño v4 en tableta y con el teléfono acostado (maqueta 93)

extension BoletoDetalleView {
    /// Tableta vertical: una sola columna (la tarjeta ancha arriba, lo demás debajo). Teléfono acostado y tableta horizontal: dos paneles.
    @ViewBuilder
    func contenidoV4Ancho(_ cartera: Wallet) -> some View {
        if V4DisposicionInicio.para(ancho: medidas.ancho, alto: medidas.alto) == .tableta {
            contenidoV4TabletaVertical(cartera)
        } else {
            contenidoV4DosPaneles(cartera)
        }
    }

    /// iPad vertical (maqueta 93 en una columna): el boleto a 560 pt de ancho con el QR grande y, debajo, avisos, acciones y datos. En dos
    /// columnas la tarjeta quedaba de 280 pt y media pantalla vacía.
    private func contenidoV4TabletaVertical(_ cartera: Wallet) -> some View {
        let lista: [WalletTicket] = boletos
        let actual: Int = lista.firstIndex(where: { (b: WalletTicket) -> Bool in b.id == seleccion }) ?? 0
        let subtitulo: String = boletoActual.map { (b: WalletTicket) -> String in
            V4BoletoLogica.ubicacionCorta(celdas: CompradorBoletosLogica.celdas(de: b), respaldo: b.ubicacion)
        } ?? ""
        let columna: CGFloat = min(max(280, medidas.ancho - 2 * V4Espacio.margen), V4BoletoLogica.columnaDeTableta)
        return VStack(spacing: 0) {
            V4BoletoBarra(
                titulo: BoletoLegible.titulo(numero: actual + 1, de: lista.count), subtitulo: subtitulo,
                alVolver: { cerrar() })
            ScrollView {
                VStack(spacing: V4Espacio.s4) {
                    if let boleto = boletoActual {
                        avisos(boleto, cartera)
                        tarjetaV4(boleto, cartera, ancho: columna)
                        if lista.count > 1 {
                            listaDeBoletosV4(lista)
                        }
                        accionesAnchoV4(boleto, cartera)
                        V4BoletoDetalles(boleto: boleto, folio: boleto.orderPublicId)
                    }
                }
                .frame(maxWidth: columna)
                .frame(maxWidth: .infinity)
                .padding(.top, V4Espacio.s2)
                .padding(.bottom, V4Espacio.s8)
            }
            .scrollIndicators(.hidden)
        }
        .padding(.horizontal, V4Espacio.margen)
    }

    private func contenidoV4DosPaneles(_ cartera: Wallet) -> some View {
        let lista: [WalletTicket] = boletos
        let actual: Int = lista.firstIndex(where: { (b: WalletTicket) -> Bool in b.id == seleccion }) ?? 0
        let subtitulo: String = boletoActual.map { (b: WalletTicket) -> String in
            V4BoletoLogica.ubicacionCorta(celdas: CompradorBoletosLogica.celdas(de: b), respaldo: b.ubicacion)
        } ?? ""
        // Con el teléfono acostado el panel mide unos 616 pt: los mínimos de tableta no cabían y el boleto se cortaba de lado.
        let derecha: CGFloat = enHorizontal ? min(medidas.ancho * 0.48, 520) : min(max(medidas.ancho * 0.44, 380), 520)
        let izquierda: CGFloat = max(enHorizontal ? 220 : 280, medidas.ancho - derecha - 2 * V4Espacio.margen - V4Espacio.s5)
        return HStack(alignment: .top, spacing: V4Espacio.s5) {
            ScrollView {
                if let boleto = boletoActual {
                    tarjetaV4(boleto, cartera, ancho: min(izquierda, 460))
                        .frame(maxWidth: .infinity)
                        .padding(.bottom, V4Espacio.s6)
                }
            }
            .scrollIndicators(.hidden)
            .frame(maxWidth: .infinity)
            VStack(spacing: 0) {
                V4BoletoBarra(
                    titulo: BoletoLegible.titulo(numero: actual + 1, de: lista.count), subtitulo: subtitulo,
                    alVolver: { cerrar() })
                ScrollView {
                    VStack(spacing: V4Espacio.s4) {
                        if let boleto = boletoActual {
                            avisos(boleto, cartera)
                            if lista.count > 1 {
                                listaDeBoletosV4(lista)
                            }
                            accionesAnchoV4(boleto, cartera)
                            V4BoletoDetalles(boleto: boleto, folio: boleto.orderPublicId)
                        }
                    }
                    .padding(.top, V4Espacio.s2)
                    .padding(.bottom, V4Espacio.s8)
                }
                .scrollIndicators(.hidden)
            }
            .frame(width: derecha)
        }
        .padding(.horizontal, V4Espacio.margen)
        .padding(.top, V4Espacio.s2)
    }

    /// La tarjeta del boleto elegido (la misma del carrusel del teléfono), al ancho que dé el panel.
    private func tarjetaV4(_ boleto: WalletTicket, _ cartera: Wallet, ancho: CGFloat) -> some View {
        let evento: WalletEvent = cartera.event
        let ficha: EventoCatalogo? = V4InicioLogica.evento(id: evento.id, en: modelo.catalogo)
        let zona: TimeZone = V4InicioBoletoLogica.zona(ficha?.timezone ?? evento.timezone)
        let respaldo: String? = ficha?.image ?? modelo.imagen(de: evento)
        let modo: V4PortadaModo = V4InicioBoletoLogica.modoDePortada(artwork: ficha?.artwork, imagen: respaldo)
        let conPortada: Bool = llevaPortadaV4(ficha, modo: modo)
        let fuente: V4ArteFuente = conPortada
            ? portadaAnchaV4(ficha, respaldo: respaldo, modo: modo, ancho: ancho) : fuenteDeLaPortadaV4(ficha, respaldo: respaldo, modo: modo)
        let credito: V4CreditoDeArte? = {
            guard conPortada || modo == .foto, let texto = ficha?.artwork?.creditoVisible else { return nil }
            return V4CreditoDeArte(texto: texto, url: ficha?.artwork?.enlaceDelCredito)
        }()
        return V4BoletoTarjeta(
            datos: V4BoletoDatos(
                boleto: boleto, eventId: evento.id, titulo: evento.title,
                fecha: V4InicioBoletoLogica.fechaYHora(Formato.fecha(evento.startsAt), zona: zona),
                recinto: CompradorLogica.recintoCorto(evento.venue), modo: modo, fuente: fuente, glifo: V4Imagen.glifo(ficha),
                credito: credito, celdas: CompradorBoletosLogica.celdas(de: boleto), ubicacion: boleto.ubicacion,
                titular: titular(de: boleto), sincronizada: modelo.sincronizada, conPortada: conPortada,
                alEditarTitular: accionEditarTitular(boleto, cartera)),
            ancho: ancho
        )
    }

    /// «Boletos de esta compra»: uno por fila, con su zona, fila y asiento y a nombre de quién está. El que se toca pasa a la tarjeta.
    private func listaDeBoletosV4(_ lista: [WalletTicket]) -> some View {
        let c: V4Colores = piel.v4
        return V4Tarjeta(relleno: V4Espacio.s4) {
            VStack(alignment: .leading, spacing: V4Espacio.s2) {
                Text("Boletos de esta compra")
                    .font(V4Rol.etiqueta.font)
                    .foregroundStyle(c.tx2)
                    .accessibilityAddTraits(.isHeader)
                ForEach(Array(lista.enumerated()), id: \.element.id) { (indice: Int, boleto: WalletTicket) in
                    let celdas: [CeldaBoleto] = CompradorBoletosLogica.celdas(de: boleto)
                    let asiento: String? = celdas.first(where: { (celda: CeldaBoleto) -> Bool in celda.etiqueta == "Asiento" })?.valor
                    let ubicacion: String = V4BoletoLogica.ubicacionCorta(celdas: celdas, respaldo: boleto.ubicacion)
                    let detalle: String = asiento.map { (a: String) -> String in ubicacion + " · Asiento " + a } ?? ubicacion
                    let elegido: Bool = boleto.id == seleccion
                    Button {
                        Haptica.toque(.light)
                        seleccion = boleto.id
                    } label: {
                        HStack(spacing: V4Espacio.s3) {
                            V4Glifo("qr-code", .relleno, tam: 22)
                                .foregroundStyle(c.onInk)
                                .frame(width: 48, height: 48)
                                .background(RoundedRectangle(cornerRadius: V4Radio.sm, style: .continuous).fill(c.ink))
                            // En la columna angosta del teléfono acostado el titular baja a su renglón: al lado partía «Boleto 1 / de 2».
                            ViewThatFits(in: .horizontal) {
                                HStack(spacing: V4Espacio.s3) {
                                    datosDeFila(BoletoLegible.titulo(numero: indice + 1, de: lista.count), detalle, c).lineLimit(1)
                                    Spacer(minLength: V4Espacio.s2)
                                    Text(titular(de: boleto))
                                        .font(V4Rol.meta.font)
                                        .foregroundStyle(c.tx3)
                                        .lineLimit(1)
                                }
                                VStack(alignment: .leading, spacing: 2) {
                                    datosDeFila(BoletoLegible.titulo(numero: indice + 1, de: lista.count), detalle, c).lineLimit(2)
                                    Text(titular(de: boleto))
                                        .font(V4Rol.meta.font)
                                        .foregroundStyle(c.tx3)
                                        .lineLimit(2)
                                }
                            }
                        }
                        .padding(V4Espacio.s2)
                        .frame(maxWidth: .infinity, minHeight: V4Espacio.toque + V4Espacio.s2, alignment: .leading)
                        .background(RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous).fill(elegido ? c.bg2 : Color.clear))
                        .overlay(
                            RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous)
                                .strokeBorder(elegido ? c.goldText : Color.clear, lineWidth: 1.5)
                        )
                        .contentShape(RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous))
                    }
                    .buttonStyle(V4EstiloPulsado())
                    .accessibilityLabel(BoletoLegible.titulo(numero: indice + 1, de: lista.count) + ", " + detalle)
                    .accessibilityAddTraits(elegido ? .isSelected : [])
                }
            }
        }
    }

    private func datosDeFila(_ titulo: String, _ detalle: String, _ c: V4Colores) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(titulo).font(V4Rol.fuerte.font).foregroundStyle(c.tx)
            Text(detalle).font(V4Rol.meta.font).foregroundStyle(c.tx2)
        }
    }

    /// Transferir y Reventa en píldoras que se reparten el ancho, y debajo, en una lista, lo que en el teléfono va en «Más» (repartir,
    /// calendario, reenviar, PDF). Mismas reglas y mismas hojas que `accionesV4`.
    private func accionesAnchoV4(_ boleto: WalletTicket, _ cartera: Wallet) -> some View {
        let c: V4Colores = piel.v4
        let activo: Bool = boleto.esUtilizable
        let permitido: PermisoTransferir = permiso(de: boleto)
        let resumen = BoletoResumen(id: boleto.id, evento: cartera.event.title, ubicacion: boleto.ubicacion)
        let yaPaso: Bool = CompradorBoletosLogica.eventoYaPaso(cartera.event.startsAt)
        let folio: String? = boleto.orderPublicId
        let paraCalendario: EventoParaCalendario? = (activo && !yaPaso) ? RecordatoriosLogica.paraCalendario(cartera.event) : nil
        let repartibles: [BoletoParaRepartir] = yaPaso ? [] : boletosParaRepartir()
        return VStack(spacing: V4Espacio.s3) {
            HStack(spacing: V4Espacio.s3) {
                Button {
                    Haptica.toque(.light)
                    hoja = .transferir(resumen)
                } label: {
                    V4PildoraDeAccion(titulo: "Transferir", clave: "transferencias", glifo: "arrows-left-right", color: V4Modulos.turquesa, ajuste: .flexible)
                }
                .buttonStyle(V4EstiloPulsado(hundimiento: 0.96))
                .disabled(!activo || permitido != .permitida)
                .accessibilityLabel("Transferir")
                Button {
                    Haptica.toque(.light)
                    hoja = .reventa(resumen)
                } label: {
                    V4PildoraDeAccion(titulo: "Reventa", clave: "reventa", glifo: "tag", color: V4Modulos.esmeralda, ajuste: .flexible)
                }
                .buttonStyle(V4EstiloPulsado(hundimiento: 0.96))
                .disabled(!activo || yaPaso || estaOfrecido(permitido))
                .accessibilityLabel("Poner en reventa")
            }
            recintoV4(cartera)
            if activo && (repartibles.count >= 2 || paraCalendario != nil || folio != nil) {
                V4Tarjeta(relleno: 0) {
                    VStack(spacing: 0) {
                        if repartibles.count >= 2 {
                            filaDeListaV4("Repartir boletos", glifo: "users", peso: .relleno, c) {
                                hoja = .repartir(evento: cartera.event.title, boletos: repartibles)
                            }
                        }
                        if let eventoCal = paraCalendario {
                            filaDeListaV4("Añadir al calendario", glifo: "calendar-plus", peso: .relleno, c) {
                                hoja = .calendario(eventoCal)
                            }
                        }
                        if let folio {
                            filaDeListaV4("Reenviar boletos", glifo: "paper-plane-tilt", peso: .relleno, c) {
                                hoja = .reenviar(folio: folio, evento: cartera.event.title)
                            }
                            filaDeListaV4("Descargar PDF", glifo: "download-simple", peso: .regular, c) {
                                descargarPdf(folio)
                            }
                            .disabled(extras.preparandoPdf)
                        }
                    }
                }
            }
        }
    }

    /// El recinto del evento con «Cómo llegar» (maqueta 93). Sale solo si el catálogo trae el recinto; el enlace es el mismo del mapa
    /// de la ficha (`CompraEnlaces.urlMaps`, con las coordenadas cuando el API las manda).
    @ViewBuilder
    private func recintoV4(_ cartera: Wallet) -> some View {
        let c: V4Colores = piel.v4
        if let ficha = V4InicioLogica.evento(id: cartera.event.id, en: modelo.catalogo),
           let recinto = ficha.venueName, !recinto.isEmpty {
            let detalle: String = V4EventoLogica.detalleDelRecinto(ficha) ?? ""
            V4Tarjeta(relleno: 0) {
                HStack(spacing: V4Espacio.s3) {
                    V4IconoModulo("recintos", lado: 38)
                    VStack(alignment: .leading, spacing: 1) {
                        Text(recinto)
                            .font(Font.custom(V4Fuente.anchoSemibold, size: 17, relativeTo: .headline))
                            .foregroundStyle(c.tx)
                            .lineLimit(2)
                            .multilineTextAlignment(.leading)
                        if !detalle.isEmpty {
                            Text(detalle)
                                .font(Font.custom(V4Fuente.regular, size: 15, relativeTo: .subheadline))
                                .foregroundStyle(c.tx2)
                                .lineLimit(2)
                                .multilineTextAlignment(.leading)
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .accessibilityElement(children: .combine)
                    if let url = CompraEnlaces.urlMaps(
                        recinto: ficha.venueName, ciudad: ficha.city, latitud: ficha.venueLat, longitud: ficha.venueLng
                    ) {
                        Link(destination: url) {
                            Text("Cómo llegar")
                                .font(V4Rol.etiqueta.font)
                                .foregroundStyle(c.goldText)
                                .padding(.horizontal, V4Espacio.s3)
                                .frame(minHeight: V4Espacio.toque)
                                .contentShape(Rectangle())
                        }
                        .accessibilityHint("Abre el mapa")
                    }
                }
                .padding(.horizontal, V4Espacio.s4)
                .padding(.vertical, V4Espacio.s3)
                .frame(minHeight: 56)
            }
        }
    }

    private func filaDeListaV4(_ titulo: String, glifo: String, peso: V4Peso, _ c: V4Colores, _ accion: @escaping () -> Void) -> some View {
        Button {
            Haptica.toque(.light)
            accion()
        } label: {
            HStack(spacing: V4Espacio.s3) {
                V4Glifo(glifo, peso, tam: 22)
                    .foregroundStyle(c.tx)
                    .frame(width: 28)
                Text(titulo)
                    .font(V4Rol.fuerte.font)
                    .foregroundStyle(c.tx)
                Spacer(minLength: V4Espacio.s2)
                V4Glifo("caret-right", .regular, tam: 16)
                    .foregroundStyle(c.tx3)
            }
            .padding(.horizontal, V4Espacio.s4)
            .frame(maxWidth: .infinity, minHeight: 56, alignment: .leading)
            .contentShape(Rectangle())
        }
        .buttonStyle(V4EstiloPulsado())
        .accessibilityLabel(titulo)
    }
}
