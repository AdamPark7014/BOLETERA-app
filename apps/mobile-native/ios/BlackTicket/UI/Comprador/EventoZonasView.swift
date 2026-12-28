import SwiftUI

/// Zonas del evento agrupadas por nivel, del más barato al más caro, con cantidad, código de preventa y el camino a los
/// asientos («Elegir asientos» o «Mejor lugar disponible»).
/// Las claves internas del API («vl-n300-301») nunca se ven: la fila dice «Zona 301» y, si aplica, «Visibilidad limitada».
/// El precio que se ve ya trae cargos e IVA (viene del API); el total exacto lo calcula el servidor al pagar.
@MainActor
struct EventoZonasView: View {
    @Environment(\.piel) private var piel
    @Environment(\.v4Tinte) private var tinte
    @Environment(\.dynamicTypeSize) private var tamano
    @Bindable var modelo: EventoModelo
    let evento: EventoCatalogo
    /// Alto del mapa del recinto cuando va arriba de la lista (una columna). `nil`: el mapa va en otro panel y aquí no se pone.
    var altoMapa: CGFloat? = nil
    /// El mapa se dibuja fuera de esta vista (arriba, en la primera pantalla): aquí solo va la invitación a usarlo.
    var mapaAparte: Bool = false
    /// La tarjeta de la zona del mapa está a la vista a la vez que esta lista (iPad: fija arriba de ella): su «Elegir asientos» y
    /// su «Avisarme» no se repiten aquí, uno solo por zona (MAPA-R3-09 y MAPA-R5-02).
    var conTarjetaDelMapa: Bool = false
    let pedirEspera: (Oferta?) -> Void
    @State private var abiertos: Set<String> = []
    @State private var verCodigo = false

    /// Identificador de la fila de una zona: la lista se desplaza a ella cuando se elige en el mapa (dos paneles).
    nonisolated static func idDeFila(_ ofertaId: String) -> String { "zona-" + ofertaId }

    private var niveles: [CompradorNivel] { CompradorLogica.agruparZonas(evento.offers) }

    private var hayDisponibles: Bool {
        evento.offers.contains { (o: Oferta) -> Bool in !o.agotada }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: Esp.m) {
            encabezado
            if evento.offers.isEmpty {
                sinZonas
            } else {
                if piel.v2, hayDisponibles, altoMapa == nil, !mapaAparte {
                    // Sin mapa (maqueta 83): el aviso de los precios va bajo el título, antes de la lista.
                    Text("Los precios ya incluyen cargos e impuestos.")
                        .font(Tipo.secundario)
                        .foregroundStyle(piel.tintaSuave)
                        .fixedSize(horizontal: false, vertical: true)
                }
                if hayDisponibles, altoMapa != nil || mapaAparte {
                    // El recinto va arriba de la lista: se ve dónde está cada zona antes de elegir. El aviso de qué tocar es UNO
                    // solo y vive bajo el mapa (`HintDelMapa`); aquí solo lo de los precios (MAPA-R6-04).
                    Text("Los precios ya incluyen cargos e impuestos.")
                    .font(Tipo.secundario)
                    .foregroundStyle(piel.tintaSuave)
                    .fixedSize(horizontal: false, vertical: true)
                    // Sin mapa del recinto, el «plano esquemático» de zonas repetiría la lista de abajo (la misma zona se elegía DOS veces en la
                    // misma pantalla, captura de iPhone): la lista, que además dice cuántos quedan, es la única que elige.
                    if let altoMapa, modelo.mapaUi.fase != .sinMapa {
                        MapaDeFicha(modelo: modelo, alto: altoMapa, disposicion: .columnaBase, pedirEspera: pedirEspera)
                    }
                }
                zonas
                // «Necesito un lugar accesible» a la vista aunque todavía no haya zona (con zona va en «Tus boletos»).
                if hayDisponibles, modelo.ofertaElegida == nil, modelo.hayAsientosEnMapa {
                    EventoLugarAccesible(modelo: modelo)
                }
                if CompraZonas.hayDescuentos(evento), !(piel.v2 && hayDisponibles && modelo.ofertaElegida != nil) {
                    BannerAviso(
                        texto: "Hay precio con descuento para algunos boletos. Eliges cuántos al pagar.",
                        tipo: .info
                    )
                }
                if !hayDisponibles {
                    todoAgotado
                } else if modelo.ofertaElegida != nil {
                    // Cantidad, modo y código solo cuando ya hay zona: sin zona no hay nada que contar (capataz r3, B-02).
                    seleccion
                }
            }
        }
        .sensoryFeedback(.selection, trigger: modelo.ofertaId)
        .onAppear { abrirNivelElegido() }
        .onChange(of: modelo.ofertaId) { _, _ in abrirNivelElegido() }
    }

    /// «Elige tu zona» mientras haya algo que elegir (igual que Android); agotado, «Zonas». El texto «Zonas» sigue siendo el
    /// identificador de la sección.
    private var encabezado: some View {
        Text(hayDisponibles ? "Elige tu zona" : "Zonas")
            .font(Tipo.subtitulo)
            .foregroundStyle(piel.tinta)
            .accessibilityAddTraits(.isHeader)
            .accessibilityIdentifier("Zonas")
            // Bajo el mapa a pantalla completa, la hoja en reposo solo enseña este renglón: más grande salía cortado por la barra.
            .dynamicTypeSize(...(mapaAparte ? DynamicTypeSize.xxxLarge : DynamicTypeSize.accessibility5))
    }

    // MARK: Zonas por nivel

    private var zonas: some View {
        let lista: [CompradorNivel] = niveles
        return VStack(spacing: Esp.s) {
            ForEach(lista) { (nivel: CompradorNivel) in
                bloque(nivel, unico: lista.count == 1)
            }
        }
    }

    @ViewBuilder
    private func bloque(_ nivel: CompradorNivel, unico: Bool) -> some View {
        if nivel.zonas.count == 1, let zona = nivel.zonas.first {
            EventoZonaFila(
                evento: evento,
                zona: zona,
                titulo: zona.detalle.isEmpty ? nivel.nombre : nivel.nombre + " · " + zona.rotulo,
                dentroDeNivel: false,
                seleccionada: zona.oferta.id == modelo.ofertaId,
                elegir: { modelo.elegirOferta(zona.oferta.id) },
                avisarme: { pedirEspera(zona.oferta) },
                colorDeZona: colorDeLaZona(zona.oferta),
                conAvisarme: !tarjetaMuestraLaZona(zona.oferta.id)
            )
            .id(Self.idDeFila(zona.oferta.id))
        } else {
            EventoNivelGrupo(
                nivel: nivel,
                abierto: unico || abiertos.contains(nivel.nombre),
                seleccionado: contieneElegida(nivel),
                alternar: { alternar(nivel) }
            ) {
                if nivel.comoRejilla {
                    // Veinte secciones al mismo precio: una rejilla de números (301, 302…), no veinte filas iguales.
                    EventoRejillaSecciones(
                        nivel: nivel,
                        ofertaElegida: modelo.ofertaId,
                        elegir: { (oferta: Oferta) in modelo.elegirOferta(oferta.id) }
                    )
                } else {
                    ForEach(nivel.zonas) { (zona: CompradorZona) in
                        EventoZonaFila(
                            evento: evento,
                            zona: zona,
                            titulo: zona.rotulo,
                            dentroDeNivel: true,
                            seleccionada: zona.oferta.id == modelo.ofertaId,
                            elegir: { modelo.elegirOferta(zona.oferta.id) },
                            avisarme: { pedirEspera(zona.oferta) },
                            colorDeZona: colorDeLaZona(zona.oferta),
                            conAvisarme: !tarjetaMuestraLaZona(zona.oferta.id)
                        )
                        .id(Self.idDeFila(zona.oferta.id))
                    }
                }
            }
        }
    }

    /// El color con que el mapa pinta la zona (el de su tramo de precio; gris si está agotada): el punto de color de la fila
    /// (MAPA-R6-11). `nil` si la zona no está en el mapa.
    private func colorDeLaZona(_ oferta: Oferta) -> Color? {
        guard let zonas = modelo.zonasMapa else { return nil }
        if let hex = zonas.colorDeZona(ofertaId: oferta.id) { return Color(hex: hex) }
        // Agotada: en el mapa va en gris con rayas; el punto lleva el gris de su contorno (el del relleno casi no se ve).
        if oferta.agotada, zonas.indiceDeOferta(oferta.id) != nil { return Color(hex: PaletaMapa.agotadaBorde) }
        return nil
    }

    /// La tarjeta del mapa, a la vista junto a esta lista, habla de la zona de esta oferta (no de uno de sus asientos).
    private func tarjetaMuestraLaZona(_ ofertaId: String) -> Bool {
        guard conTarjetaDelMapa, let p = modelo.mapaPanel.pastilla, p.asiento < 0 else { return false }
        guard let zonas = modelo.zonasMapa, let i = zonas.indiceDeOferta(ofertaId) else { return false }
        return p.zona == i
    }

    private func contieneElegida(_ nivel: CompradorNivel) -> Bool {
        nivel.zonas.contains { (z: CompradorZona) -> Bool in z.oferta.id == modelo.ofertaId }
    }

    private func alternar(_ nivel: CompradorNivel) {
        withAnimation(.easeOut(duration: 0.2)) {
            if abiertos.contains(nivel.nombre) {
                abiertos.remove(nivel.nombre)
            } else {
                abiertos.insert(nivel.nombre)
            }
        }
    }

    /// El nivel de la zona elegida se muestra abierto: nadie tiene que buscar lo que ya eligió.
    private func abrirNivelElegido() {
        for nivel in niveles where contieneElegida(nivel) {
            abiertos.insert(nivel.nombre)
        }
    }

    // MARK: Sin zonas / agotado

    private var sinZonas: some View {
        EstadoVacioView(
            icono: "ticket.fill",
            titulo: "Aún no hay boletos a la venta",
            detalle: "Cuando el organizador publique zonas, aparecerán aquí.",
            color: BtAccion.marca
        )
        .tarjeta(piel)
    }

    @ViewBuilder
    private var todoAgotado: some View {
        if piel.v2 {
            V4EventoAgotado(
                evento: evento,
                enLista: modelo.apuntadoEnLaLista,
                pedirEspera: { pedirEspera(nil) }
            )
        } else {
            todoAgotadoClasico
        }
    }

    private var todoAgotadoClasico: some View {
        VStack(alignment: .leading, spacing: Esp.s) {
            // COMP-R5-01: el texto de la etiqueta a 4.5:1 como en la cartelera (antes ≈3:1).
            InsigniaLegible(texto: "Agotado", hex: piel.hex.peligro, tamano: 14)
            Text("Únete a la lista de espera y te avisamos si se libera un boleto.")
                .font(Tipo.cuerpo)
                .foregroundStyle(piel.tinta)
            BotonSecundario(titulo: "Avisarme si se libera", icono: "bell.badge.fill", color: BtAccion.marca) {
                pedirEspera(nil)
            }
        }
        .tarjeta(piel)
    }

    // MARK: Cantidad, código y modo

    @ViewBuilder
    private var seleccion: some View {
        VStack(alignment: .leading, spacing: Esp.m) {
            if piel.v2 {
                Text("Tus boletos")
                    .font(Tipo.subtitulo)
                    .foregroundStyle(piel.tinta)
                    .accessibilityAddTraits(.isHeader)
            }
            if modelo.asientosElegidos.isEmpty {
                cantidad
                // Un solo camino a los lugares (MAPA-R5-02): el botón «Elegir asientos» y, aparte, el enlace «Mejor lugar
                // disponible». Antes salían a la vez «Elegir asientos», «Mejor lugar | Admisión general» y una pista.
                // Solo si la zona elegida tiene asientos numerados; en una zona sin ellos solo va la cantidad (MAPA-R3-09).
                if modelo.zonaElegidaTieneAsientos { caminoDeAsientos }
            } else {
                EventoAsientosElegidos(
                    asientos: modelo.asientosElegidos,
                    tope: CompraZonas.maximoCantidad(modelo.ofertaElegida),
                    quitar: { (asiento: AsientoElegido) in modelo.quitarAsiento(asiento) },
                    quitarTodos: { modelo.quitarTodosLosAsientos() }
                )
            }
            // Fuera de cualquier menú: quien necesita un lugar accesible lo ve sin buscarlo.
            if modelo.hayAsientosEnMapa {
                EventoLugarAccesible(modelo: modelo)
            }
            codigoPreventa
        }
    }

    /// «Elegir asientos» (lleva el mapa a los asientos de la zona) y el enlace «Mejor lugar disponible» (sin tocar el mapa).
    @ViewBuilder
    private var caminoDeAsientos: some View {
        if piel.v2 {
            dondeTeSientas
        } else {
            caminoDeAsientosClasico
        }
    }

    /// «¿Dónde te sientas?» (maqueta 84): «Mejor lugar» (lo que pasa si no se elige nada) o «Elegir asientos», que abre el mapa. Con la
    /// tarjeta de la zona a la vista (iPad) el botón ya vive ahí y aquí solo queda la frase.
    private var dondeTeSientas: some View {
        let hayTarjeta: Bool = modelo.ofertaId.map { (id: String) -> Bool in tarjetaMuestraLaZona(id) } ?? false
        return VStack(alignment: .leading, spacing: V4Espacio.s3) {
            Text("¿Dónde te sientas?")
                .font(Tipo.subtitulo)
                .foregroundStyle(piel.tinta)
                .accessibilityAddTraits(.isHeader)
            V4Tarjeta(relleno: V4Espacio.s3) {
                VStack(alignment: .leading, spacing: V4Espacio.s3) {
                    if !hayTarjeta {
                        // Dos botones con su id de siempre (las pruebas de capturas tocan `ficha.elegirAsientos` por su centro).
                        HStack(spacing: V4Espacio.s1) {
                            opcionDeAsiento("Mejor lugar", activa: modelo.mejorLugar, id: "ficha.mejorLugar") {
                                modelo.mejorLugar = true
                            }
                            opcionDeAsiento("Elegir asientos", activa: false, id: "ficha.elegirAsientos") {
                                modelo.pedirAsientosEnElMapa()
                            }
                        }
                        .padding(V4Espacio.s1)
                        .background(Capsule(style: .continuous).fill(piel.v4.bg2))
                    }
                    Text("Si no eliges asientos, te damos los mejores lugares juntos que haya.")
                        .font(Tipo.secundario)
                        .foregroundStyle(piel.tintaSuave)
                        .fixedSize(horizontal: false, vertical: true)
                        .padding(.horizontal, V4Espacio.s1)
                }
            }
        }
    }

    private func opcionDeAsiento(_ titulo: String, activa: Bool, id: String, accion: @escaping () -> Void) -> some View {
        Button(action: accion) {
            Text(titulo)
                .font(V4Rol.etiqueta.font)
                .foregroundStyle(activa ? piel.v4.onInk : piel.v4.tx)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, minHeight: 44)
                .padding(.horizontal, V4Espacio.s2)
                .background(Capsule(style: .continuous).fill(activa ? piel.v4.ink : Color.clear))
                .contentShape(Capsule(style: .continuous))
        }
        .buttonStyle(V4EstiloPulsado(hundimiento: 0.97))
        .accessibilityAddTraits(activa ? .isSelected : [])
        .accessibilityIdentifier(id)
    }

    private var caminoDeAsientosClasico: some View {
        VStack(spacing: Esp.s) {
            // Con la tarjeta de la zona a la vista (iPad), su botón ya lleva a los asientos: aquí no se repite.
            if !(modelo.ofertaId.map { (id: String) -> Bool in tarjetaMuestraLaZona(id) } ?? false) {
                BotonBT(titulo: "Elegir asientos", estilo: piel.v2 ? .secundario : .primario, alto: Alto.toque, tamano: 16) {
                    modelo.pedirAsientosEnElMapa()
                }
                .accessibilityIdentifier("ficha.elegirAsientos")
            }
            BotonTexto(titulo: "Mejor lugar disponible", color: piel.doradoTexto, tamano: 15) {
                modelo.mejorLugar = true
            }
            .accessibilityIdentifier("ficha.mejorLugar")
            Text("Si no eliges asientos, te damos los mejores lugares juntos que haya.")
                .font(Tipo.secundario)
                .foregroundStyle(piel.tintaSuave)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity)
    }

    @ViewBuilder
    private var cantidad: some View {
        let maximo: Int = CompraZonas.maximoCantidad(modelo.ofertaElegida)
        // Con letra grande el texto y los botones + / − van en dos renglones: nada se corta.
        let disposicion: AnyLayout = CompradorMedidas.filaOColumna(
            apilar: Adaptable.esLetraGrande(tamano), horizontal: .leading, vertical: .center, espacio: Esp.m
        )
        let fila = disposicion {
            VStack(alignment: .leading, spacing: Esp.mini) {
                Text("Cantidad")
                    .font(Tipo.cuerpoSemi)
                    .foregroundStyle(piel.tinta)
                Text("Hasta \(maximo) por compra")
                    .font(Tipo.secundario)
                    .foregroundStyle(piel.tintaSuave)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            HStack(spacing: Esp.s) {
                botonCantidad("minus", etiqueta: "Un boleto menos", habilitado: modelo.cantidad > 1) {
                    modelo.cambiarCantidad(-1)
                }
                Text("\(modelo.cantidad)")
                    .font(Tipografia.cifra(24))
                    .foregroundStyle(piel.tinta)
                    .frame(minWidth: 40)
                    .accessibilityLabel(CompraTextos.boletos(modelo.cantidad))
                botonCantidad("plus", etiqueta: "Un boleto más", habilitado: modelo.cantidad < maximo) {
                    modelo.cambiarCantidad(1)
                }
            }
        }
        if piel.v2 {
            // Maqueta 84: la cantidad y, debajo, el aviso de los precios con descuento dentro de la misma tarjeta.
            V4Tarjeta(relleno: V4Espacio.s4) {
                VStack(alignment: .leading, spacing: V4Espacio.s3) {
                    fila
                    if CompraZonas.hayDescuentos(evento) {
                        HStack(alignment: .top, spacing: V4Espacio.s2) {
                            V4Glifo("info", .relleno, tam: 18)
                                .foregroundStyle(piel.v4.warn)
                                .accessibilityHidden(true)
                            Text("Hay precio con descuento para algunos boletos. Eliges cuántos al pagar.")
                                .font(Tipo.secundario)
                                .foregroundStyle(piel.tintaSuave)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                    }
                }
            }
            .sensoryFeedback(.selection, trigger: modelo.cantidad)
        } else {
            fila
                .tarjeta(piel)
                .sensoryFeedback(.selection, trigger: modelo.cantidad)
        }
    }

    private func botonCantidad(
        _ simbolo: String,
        etiqueta: String,
        habilitado: Bool,
        accion: @escaping () -> Void
    ) -> some View {
        Button(action: accion) {
            if piel.v2 {
                IconoBT(simbolo, tam: 20)
                    .font(.system(size: 18, weight: .bold))
                    .foregroundStyle(habilitado ? piel.v4.tx : piel.v4.tx3)
                    .frame(width: 48, height: 48)
                    .background(Circle().fill(piel.v4.bg2))
                    .contentShape(Circle())
            } else {
                IconoBT(simbolo, tam: 20)
                    .font(.system(size: 18, weight: .bold))
                    .foregroundStyle(habilitado ? piel.acento : piel.tintaSuave.opacity(0.5))
                    .frame(width: 44, height: 44)
                    .overlay(Circle().stroke(habilitado ? piel.acento : piel.borde, lineWidth: 1.5))
                    .contentShape(Circle())
            }
        }
        .buttonStyle(EstiloPresionado())
        .disabled(!habilitado)
        .accessibilityLabel(etiqueta)
    }

    @ViewBuilder
    private var codigoPreventa: some View {
        let abierto: Bool = verCodigo || !modelo.codigo.isEmpty
        VStack(alignment: .leading, spacing: Esp.s) {
            Button {
                withAnimation(.easeOut(duration: 0.2)) { verCodigo.toggle() }
            } label: {
                HStack(spacing: Esp.s) {
                    IconoBT("key.fill", tam: 15)
                        .font(.system(size: 14, weight: .semibold))
                        .foregroundStyle(piel.v2 ? piel.v4.goldText : piel.acento)
                    Text(piel.v2 ? "¿Tienes un código de preventa?" : "¿Tienes un código?")
                        .font(Tipo.cuerpoSemi)
                        .foregroundStyle(piel.v2 ? piel.v4.goldText : piel.tinta)
                    Spacer(minLength: Esp.s)
                    IconoBT(abierto ? "chevron.up" : "chevron.down", tam: 15)
                        .font(.system(size: 14, weight: .semibold))
                        .foregroundStyle(piel.tintaSuave)
                }
                .frame(minHeight: Alto.toque)
                .contentShape(Rectangle())
            }
            .buttonStyle(EstiloPresionado())
            .accessibilityLabel("¿Tienes un código de preventa?")
            .accessibilityValue(abierto ? "Abierto" : "Cerrado")
            if abierto {
                CampoBT(
                    titulo: "Código de preventa",
                    texto: $modelo.codigo,
                    marcador: "Opcional",
                    mayusculas: .characters,
                    corregir: false
                )
            }
        }
    }
}

// MARK: Un nivel (carpeta de zonas)

/// Encabezado de un nivel con su rango de precios; al tocarlo se abren sus zonas.
struct EventoNivelGrupo<Contenido: View>: View {
    @Environment(\.piel) private var piel
    let nivel: CompradorNivel
    let abierto: Bool
    let seleccionado: Bool
    let alternar: () -> Void
    @ViewBuilder let contenido: () -> Contenido

    /// «20 secciones · desde $982.80», «1 sección · $982.80» o «Agotado»: el nivel se entiende sin abrirlo.
    private var resumen: String { PrecioFicha.resumenNivel(nivel) }

    var body: some View {
        VStack(spacing: 0) {
            Button(action: alternar) {
                HStack(spacing: Esp.m) {
                    VStack(alignment: .leading, spacing: Esp.mini) {
                        Text(nivel.nombre)
                            .font(Tipo.cuerpoNegrita)
                            .foregroundStyle(piel.tinta)
                            .multilineTextAlignment(.leading)
                            .fixedSize(horizontal: false, vertical: true)
                        Text(resumen)
                            .font(Tipografia.cifra(14, .regular))
                            .foregroundStyle(nivel.agotado ? piel.peligro : piel.tintaSuave)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    if seleccionado && !abierto {
                        IconoBT("checkmark.circle.fill", tam: 22)
                            .foregroundStyle(piel.acento)
                            .accessibilityHidden(true)
                    }
                    IconoBT("chevron.down", tam: 15)
                        .font(.system(size: 14, weight: .semibold))
                        .foregroundStyle(piel.tintaSuave)
                        .rotationEffect(.degrees(abierto ? 180 : 0))
                        .accessibilityHidden(true)
                }
                .padding(.horizontal, Esp.m)
                .frame(minHeight: Alto.fila)
                .contentShape(Rectangle())
            }
            .buttonStyle(EstiloPresionado())
            .accessibilityLabel(CompradorLogica.descripcionNivel(nivel))
            .accessibilityValue(abierto ? "Abierto" : "Cerrado")
            if abierto {
                VStack(spacing: Esp.s) {
                    contenido()
                }
                .padding(.horizontal, Esp.s)
                .padding(.bottom, Esp.s)
            }
        }
        .background(piel.superficie, in: RoundedRectangle(cornerRadius: Radio.tarjeta, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: Radio.tarjeta, style: .continuous)
                .stroke(seleccionado ? piel.acento.opacity(0.5) : piel.borde, lineWidth: 1)
        )
    }
}

// MARK: Una zona

/// Una zona que se puede elegir: borde dorado de 2 pt, palomita y fondo dorado suave cuando es la elegida.
struct EventoZonaFila: View {
    @Environment(\.piel) private var piel
    @Environment(\.v4Tinte) private var tinte
    @Environment(\.dynamicTypeSize) private var tamano
    let evento: EventoCatalogo
    let zona: CompradorZona
    let titulo: String
    let dentroDeNivel: Bool
    let seleccionada: Bool
    let elegir: () -> Void
    let avisarme: () -> Void
    /// El mismo color con que el mapa pinta esta zona (un punto junto al nombre); `nil`: sin punto.
    var colorDeZona: Color? = nil
    /// «Avisarme si se libera» de una zona agotada: no se pone cuando la tarjeta del mapa, a la vista, ya lo ofrece.
    var conAvisarme: Bool = true
    /// Lo que mide de verdad la fila nombre + precio (0 = todavía sin medir): con él se decide si el precio va al lado o abajo.
    @State private var anchoDeLaFila: CGFloat = 0

    private var oferta: Oferta { zona.oferta }
    private var radio: CGFloat { piel.v2 ? V4Radio.md : (dentroDeNivel ? Radio.boton : Radio.tarjeta) }
    private var base: Color { piel.v2 ? (dentroDeNivel ? piel.v4.bg : piel.v4.card) : (dentroDeNivel ? piel.fondo : piel.superficie) }
    /// El color de la barra de la izquierda (maqueta 83): el de la zona en el mapa o, sin mapa, el del evento.
    private var colorDeLaBarra: Color { colorDeZona ?? tinte.ev }
    private var acentoDeSeleccion: Color { piel.v2 ? piel.v4.goldText : piel.acento }

    var body: some View {
        if oferta.agotada {
            // El MISMO botón que la tarjeta de la zona agotada en el mapa (MAPA-R5-04): con forma de botón, no texto dorado
            // suelto; con letra grande baja a dos renglones sin cortarse. Solo el dato de la zona va atenuado, no el botón.
            VStack(alignment: .leading, spacing: Esp.s) {
                contenido.opacity(0.7)
                if conAvisarme {
                    BotonBT(
                        titulo: "Avisarme si se libera", estilo: .secundario, icono: "bell.badge.fill",
                        color: BtAccion.marca, alto: Alto.toque, tamano: 16, accion: avisarme
                    )
                    .accessibilityIdentifier("zona.avisarme")
                }
            }
            .padding(Esp.m)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(base, in: RoundedRectangle(cornerRadius: radio, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: radio, style: .continuous).stroke(piel.v2 ? piel.v4.line : piel.borde, lineWidth: 1))
            .overlay(alignment: .leading) { barraDeZona }
        } else {
            Button(action: elegir) {
                contenido
                    .padding(Esp.m)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background {
                        ZStack {
                            RoundedRectangle(cornerRadius: radio, style: .continuous).fill(base)
                            if seleccionada {
                                RoundedRectangle(cornerRadius: radio, style: .continuous)
                                    .fill(piel.v2 ? piel.v4.goldText.opacity(0.10) : piel.acento.opacity(0.12))
                            }
                        }
                    }
                    .overlay(
                        RoundedRectangle(cornerRadius: radio, style: .continuous)
                            .stroke(seleccionada ? acentoDeSeleccion : (piel.v2 ? piel.v4.line : piel.borde), lineWidth: seleccionada ? 2 : 1)
                    )
                    .overlay(alignment: .leading) { barraDeZona }
                    .contentShape(RoundedRectangle(cornerRadius: radio, style: .continuous))
            }
            .buttonStyle(EstiloPresionado())
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(etiquetaAccesible)
            .accessibilityAddTraits(seleccionada ? AccessibilityTraits([.isButton, .isSelected]) : AccessibilityTraits.isButton)
        }
    }

    /// La barra de color de la izquierda: solo en el sistema v4, apagada si la zona se agotó.
    @ViewBuilder
    private var barraDeZona: some View {
        if piel.v2 {
            RoundedRectangle(cornerRadius: 2, style: .continuous)
                .fill(oferta.agotada ? piel.v4.tx3 : colorDeLaBarra)
                .frame(width: 5)
                .padding(.vertical, 12)
                .accessibilityHidden(true)
        }
    }

    private var etiquetaAccesible: String {
        var partes: [String] = [titulo]
        if zona.visibilidadLimitada { partes.append("visibilidad limitada") }
        partes.append(PrecioFicha.texto(oferta.allInPrice) + " por boleto")
        if let disponibilidad = piel.v2 ? V4EventoLogica.lugaresQueQuedan(oferta)?.texto : CompradorLogica.etiquetaDisponibilidad(oferta) {
            partes.append(disponibilidad)
        }
        return partes.joined(separator: ", ")
    }

    private var grande: Bool { Adaptable.esLetraGrande(tamano) }

    /// El precio no cabe junto al nombre sin dejarle lo mínimo: pasa a su propio renglón, debajo, ENTERO (nunca «$1,227.6 / 0»).
    private var precioAbajo: Bool {
        PrecioEnTarjetaDeZona.apilar(
            anchoDeLaFila: Double(anchoDeLaFila), precio: PrecioFicha.texto(oferta.allInPrice),
            escalaLetra: Double(Adaptable.escalaDeLetra(tamano))
        )
    }

    /// Nombre y precio lado a lado; con letra grande, o si el precio no cabe junto al nombre, el precio pasa debajo y ninguno se corta.
    private var disposicion: AnyLayout {
        CompradorMedidas.filaOColumna(apilar: grande || precioAbajo, horizontal: .leading, vertical: .top, espacio: Esp.s)
    }

    private var contenido: some View {
        HStack(alignment: .top, spacing: Esp.m) {
            IconoBT(seleccionada && !oferta.agotada ? "checkmark.circle.fill" : "circle", tam: 24)
                .font(.system(size: 22))
                .foregroundStyle(seleccionada && !oferta.agotada ? acentoDeSeleccion : (piel.v2 ? piel.v4.tx3 : piel.tintaSuave.opacity(0.6)))
                .accessibilityHidden(true)
            disposicion {
                VStack(alignment: .leading, spacing: Esp.mini) {
                    HStack(alignment: .firstTextBaseline, spacing: Esp.s) {
                        if let colorDeZona, !piel.v2 {
                            Circle()
                                .fill(colorDeZona)
                                .frame(width: 12, height: 12)
                                .accessibilityHidden(true)
                        }
                        Text(titulo)
                            .font(piel.v2 ? V4Rol.cifraS.font : Tipo.cuerpoNegrita)
                            .foregroundStyle(piel.tinta)
                            .multilineTextAlignment(.leading)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    if zona.visibilidadLimitada {
                        Text("Visibilidad limitada")
                            .font(Tipo.secundario)
                            .foregroundStyle(piel.aviso)
                    }
                    if !oferta.buyerTypePrices.isEmpty {
                        Text(TiposComprador.resumenPrecios(oferta.buyerTypePrices))
                            .font(Tipografia.cifra(14, .regular))
                            .foregroundStyle(piel.tintaSuave)
                            .multilineTextAlignment(.leading)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    insignias
                    disponibles
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                precio
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .midiAncho { (ancho: CGFloat) in anchoDeLaFila = ancho }
        }
    }

    /// «96 disponibles»: cada fila dice cuántos quedan, así dos zonas del mismo precio ya no se ven idénticas. Con 20 o
    /// menos lo dice la insignia («Últimos 18»); aquí va solo cuando hay de sobra.
    @ViewBuilder
    private var disponibles: some View {
        if piel.v2 {
            // «Quedan 54» en dorado si son pocos; con de sobra, la cifra en gris.
            if let quedan = V4EventoLogica.lugaresQueQuedan(oferta) {
                Text(quedan.texto)
                    .font(Font.custom(quedan.pocos ? V4Fuente.semibold : V4Fuente.regular, size: 14, relativeTo: .subheadline))
                    .foregroundStyle(oferta.agotada ? piel.v4.bad : (quedan.pocos ? piel.v4.goldText : piel.v4.tx3))
                    .fixedSize(horizontal: false, vertical: true)
            }
        } else if CompradorLogica.etiquetaDisponibilidad(oferta) == nil, let texto = ZonasMapa.disponiblesDeOferta(oferta) {
            Text(texto)
                .font(Tipo.etiqueta)
                .foregroundStyle(piel.tintaSuave)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    @ViewBuilder
    private var insignias: some View {
        let disponibilidad: String? = piel.v2 ? nil : CompradorLogica.etiquetaDisponibilidad(oferta)
        let edad: String? = CompraZonas.avisoEdad(oferta: oferta, evento: evento)
        if disponibilidad != nil || edad != nil {
            CompradorFlujo {
                if let disponibilidad {
                    Insignia(
                        texto: disponibilidad,
                        color: oferta.agotada ? piel.peligro : BtAccion.aviso,
                        tamano: 12
                    )
                }
                if let edad {
                    Insignia(texto: edad, color: BtAccion.marca, tamano: 12)
                }
            }
        }
    }

    /// El precio y su etiqueta, en UNA línea cada uno y sin ceder ancho: el nombre y las insignias son los que se parten.
    private var precio: some View {
        VStack(alignment: grande || precioAbajo ? .leading : .trailing, spacing: 2) {
            Text(PrecioFicha.texto(oferta.allInPrice))
                .font(Tipografia.cifra(20))
                .foregroundStyle(piel.v2 ? piel.v4.tx : piel.acento)
                .lineLimit(1)
                .fixedSize(horizontal: true, vertical: false)
            if !piel.v2 {
                Text(PrecioEnTarjetaDeZona.etiqueta)
                    .font(Tipo.etiqueta)
                    .foregroundStyle(piel.tintaSuave)
                    .lineLimit(1)
                    .fixedSize(horizontal: true, vertical: false)
            }
        }
        .layoutPriority(1)
    }
}

// MARK: Rejilla de secciones

/// Las secciones de un nivel con el mismo precio, como números de al menos 48 pt (301, 302…): se elige con un toque, sin
/// una lista larga de filas iguales. El precio ya está en el resumen del nivel y se repite arriba de la rejilla.
struct EventoRejillaSecciones: View {
    @Environment(\.piel) private var piel
    let nivel: CompradorNivel
    /// Id de la oferta elegida en la ficha.
    let ofertaElegida: String?
    let elegir: (Oferta) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: Esp.s) {
            Text("Todas cuestan " + PrecioFicha.texto(nivel.desde) + ". Elige tu sección:")
                .font(Tipografia.cifra(14, .regular))
                .foregroundStyle(piel.tintaSuave)
                .multilineTextAlignment(.leading)
                .fixedSize(horizontal: false, vertical: true)
            CompradorFlujo {
                ForEach(nivel.zonas) { (zona: CompradorZona) in
                    celda(zona)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, Esp.s)
        .padding(.bottom, Esp.s)
    }

    private func celda(_ zona: CompradorZona) -> some View {
        let elegida: Bool = zona.oferta.id == ofertaElegida
        let agotada: Bool = zona.oferta.agotada
        let etiqueta: String = CompradorLogica.etiquetaRejilla(zona)
        let forma: RoundedRectangle = RoundedRectangle(cornerRadius: Radio.boton, style: .continuous)
        return Button {
            elegir(zona.oferta)
        } label: {
            Text(etiqueta)
                .font(Tipografia.cifra(16, .semibold))
                .foregroundStyle(elegida ? piel.sobreAcento : (agotada ? piel.tintaSuave.opacity(0.6) : piel.tinta))
                .lineLimit(1)
                .padding(.horizontal, Esp.s + Esp.mini)
                .frame(minWidth: Alto.toque + Esp.s, minHeight: Alto.toque)
                .background(elegida ? piel.acento : piel.fondo, in: forma)
                .overlay(forma.stroke(elegida ? piel.acento : piel.borde, lineWidth: 1))
                .contentShape(forma)
        }
        .buttonStyle(EstiloPresionado())
        .id(EventoZonasView.idDeFila(zona.oferta.id))
        .disabled(agotada)
        .accessibilityLabel("Sección " + etiqueta + (agotada ? ", agotada" : ""))
        .accessibilityAddTraits(elegida ? AccessibilityTraits([.isButton, .isSelected]) : AccessibilityTraits.isButton)
    }
}

// MARK: Asientos elegidos en el mapa

/// Los asientos que la persona tocó en el mapa: cada uno se quita con un toque (48 pt de alto) y hay «Quitar todos».
struct EventoAsientosElegidos: View {
    @Environment(\.piel) private var piel
    @Environment(\.dynamicTypeSize) private var letra
    let asientos: [AsientoElegido]
    let tope: Int
    let quitar: (AsientoElegido) -> Void
    let quitarTodos: () -> Void

    var body: some View {
        // Con letra muy grande, «Quitar todos» baja a su propio renglón: al lado partía las palabras.
        let cabecera: AnyLayout = letra.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: Esp.mini))
            : AnyLayout(HStackLayout(alignment: .center, spacing: Esp.s))
        return VStack(alignment: .leading, spacing: Esp.s) {
            cabecera {
                VStack(alignment: .leading, spacing: Esp.mini) {
                    Text("Tus asientos")
                        .font(Tipo.cuerpoSemi)
                        .foregroundStyle(piel.tinta)
                        .accessibilityAddTraits(.isHeader)
                    Text("\(asientos.first?.zona ?? "") · \(asientos.count) de \(tope)")
                        .font(Tipografia.cifra(14, .regular))
                        .foregroundStyle(piel.tintaSuave)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                Button(action: quitarTodos) {
                    Text("Quitar todos")
                        .font(Tipo.secundarioSemi)
                        .foregroundStyle(piel.doradoTexto)
                        .frame(minHeight: Alto.toque)
                        .contentShape(Rectangle())
                }
                .buttonStyle(EstiloPresionado())
                .accessibilityHint("Deja la selección sin asientos")
            }
            CompradorFlujo {
                ForEach(asientos) { (asiento: AsientoElegido) in
                    ficha(asiento)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .tarjeta(piel)
    }

    private func ficha(_ asiento: AsientoElegido) -> some View {
        let forma: RoundedRectangle = RoundedRectangle(cornerRadius: 12, style: .continuous)
        return Button {
            quitar(asiento)
        } label: {
            HStack(spacing: Esp.mini) {
                Text(asiento.descripcion)
                    .font(Tipografia.cifra(14, .semibold))
                    .foregroundStyle(piel.tinta)
                    .multilineTextAlignment(.leading)
                IconoBT("xmark", tam: 13)
                    .font(.system(size: 12, weight: .bold))
                    .foregroundStyle(piel.doradoTexto)
                    .accessibilityHidden(true)
            }
            .padding(.horizontal, Esp.s + Esp.mini)
            .frame(minHeight: Alto.toque)
            .background(piel.acento.opacity(0.14), in: forma)
            .overlay(forma.stroke(piel.acento, lineWidth: 1))
            .contentShape(forma)
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityLabel("Quitar " + asiento.descripcion)
    }
}
