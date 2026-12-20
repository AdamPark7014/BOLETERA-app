import Charts
import SwiftUI

// Pestaña «Hoy»: lo vendido, comparado con ayer A ESTA MISMA HORA, ingresos por canal y el ritmo de venta de los
// próximos eventos. Se refresca sola cada 30 s mientras se ve. Cada cifra se toca y lleva a su lista de órdenes.

@MainActor
struct AdminHoyView: View {
    let modelo: AdminHoyModelo
    /// Cambia a la pestaña de eventos («Ver eventos»).
    let alVerEventos: () -> Void
    /// Abre la pestaña de órdenes ya filtrada: cada cifra lleva a su lista.
    let alVerOrdenes: (AdminOrdenesConsulta) -> Void
    /// Abre la pestaña de órdenes con el buscador listo para escribir.
    let alBuscar: () -> Void

    @Environment(\.api) private var api
    @Environment(\.piel) private var piel
    @Environment(\.scenePhase) private var escena
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    @Environment(\.verticalSizeClass) private var claseVertical
    @Environment(\.horizontalSizeClass) private var claseHorizontal
    @Environment(SessionStore.self) private var sesion
    @State private var fichaAbierta: AdminEventoFicha?

    /// El renglón del título (logo, «HOLA, ADMIN», buscar) se queda fijo arriba con letra normal y el teléfono de pie
    /// (ADM-R6-01): ya no queda bajo el degradado de la barra de estado ni se corta al abrir la pestaña. En la tableta
    /// (ancho regular) va anclada dentro del ScrollView; en el teléfono, encima, con una copia invisible que guarda su sitio
    /// dentro del ScrollView (ADM-R7-02).
    private var estiloCabecera: AdminHoyR8.EstiloCabecera {
        AdminHoyR8.estiloDeLaCabecera(
            letraGrande: Adaptable.esLetraGrande(tamanoLetra),
            alturaCompacta: claseVertical == .compact,
            anchoCompacto: claseHorizontal == .compact)
    }

    var body: some View {
        NavigationStack {
            GeometryReader { (geo: GeometryProxy) in
                // Dos columnas de tarjetas cuando el ancho útil lo permite (iPad, teléfono acostado); una en el teléfono.
                // La columna crece hasta el ancho de contenido: en iPad horizontal ya no quedan 255 pt vacíos a cada lado.
                let anchoUtil: CGFloat = Adaptable.anchoUtil(geo.size.width, maximo: Adaptable.anchoContenido) - 2 * Esp.margen
                let columnas: Int = AdminDisposicion.columnas(anchoUtil: anchoUtil, maximo: 2)
                let estilo: AdminHoyR8.EstiloCabecera = estiloCabecera
                // `anclada` es el camino de la tableta (ancho regular) y no cambia: encabezado de sección anclado en el ScrollView.
                let fija: Bool = estilo == .anclada
                // ADM-R7-02: la cabecera fija (título Y pastilla «En vivo») va anclada en la tableta. En el teléfono en vertical
                // el selector Hoy / 7 días / 30 días quedaba bajo la cabecera ya en el primer dibujo (≈22 pt con el encabezado
                // anclado, ≈13 pt midiéndola con un `GeometryReader`): el alto que se calculaba para la cabecera era MENOR al
                // que se dibujaba porque `ViewThatFits` del subtítulo elegía un renglón al medir y dos al colocar. Ahí
                // (`medida`) el subtítulo ya no depende de `ViewThatFits`, la cabecera va ENCIMA del ScrollView y dentro del
                // ScrollView una copia invisible de la MISMA cabecera le guarda el sitio al selector: sin números medidos.
                let desplazable = ScrollView {
                    if fija {
                        LazyVStack(alignment: .leading, spacing: 0, pinnedViews: [.sectionHeaders]) {
                            Section {
                                VStack(alignment: .leading, spacing: Esp.m) {
                                    selectorPeriodo
                                    contenido(columnas: columnas)
                                }
                                .padding(.horizontal, Esp.margen)
                                .padding(.top, Esp.s)
                                .padding(.bottom, Esp.l)
                                .frame(maxWidth: Adaptable.anchoContenido)
                                .frame(maxWidth: .infinity)
                            } header: {
                                cabeceraAnclada
                            }
                        }
                    } else if estilo == .medida {
                        VStack(alignment: .leading, spacing: 0) {
                            // El sitio de la cabecera de encima: la misma vista, invisible y fuera de VoiceOver y de los toques.
                            espacioDeLaCabecera
                            VStack(alignment: .leading, spacing: Esp.m) {
                                selectorPeriodo
                                contenido(columnas: columnas)
                            }
                            .padding(.horizontal, Esp.margen)
                            .padding(.top, Esp.s)
                            .padding(.bottom, Esp.l)
                            .frame(maxWidth: Adaptable.anchoContenido)
                            .frame(maxWidth: .infinity)
                        }
                    } else {
                        VStack(alignment: .leading, spacing: Esp.m) {
                            cabecera
                            selectorPeriodo
                            contenido(columnas: columnas)
                        }
                        .padding(.horizontal, Esp.margen)
                        // Sin cabecera fija el título arranca más abajo que el degradado de 10 pt de la barra de estado.
                        .padding(.top, AdminHoyR8.aireSuperior)
                        .padding(.bottom, Esp.l)
                        .frame(maxWidth: Adaptable.anchoContenido)
                        .frame(maxWidth: .infinity)
                    }
                }
                .refreshable { await modelo.cargarTodo(api: api) }
                .background(piel.fondo.ignoresSafeArea())
                // Tableta (`anclada`): si la cabecera cambia de alto después del primer dibujo, el ScrollView se arma otra vez
                // arriba del todo. Con `medida` y `libre` la identidad es constante: nada se reconstruye.
                .id(AdminHoyR8.identidadDelScroll(cabeceraFija: fija, clave: claveDeCabecera))
                if estilo == .medida {
                    ZStack(alignment: .top) {
                        desplazable
                        cabeceraMedida
                    }
                } else {
                    desplazable
                }
            }
            // Lo que se desplaza no pasa por debajo del reloj ni de las señales sin un fondo que lo tape (ADM-07).
            .scrimBarraEstado()
            .toolbar(.hidden, for: .navigationBar)
            .task(id: AdminCicloID(activa: escena == .active, periodo: modelo.periodo)) {
                guard escena == .active else { return }
                await modelo.mantener(api: api)
            }
            .sheet(item: $fichaAbierta) { ficha in
                AdminEventoDetalleView(ficha: ficha, alVerOrdenes: alVerOrdenes)
            }
        }
    }

    // MARK: Cabecera

    private var nombrePila: String? {
        guard let completo = sesion.usuario?.firstName else { return nil }
        guard let primera = completo.split(separator: " ").first else { return nil }
        return String(primera)
    }

    private var tituloCabecera: String {
        if let nombre = nombrePila { return "Hola, \(nombre)" }
        return "Hoy"
    }

    /// «Domingo 13 de diciembre» y el nombre de la organización: dos piezas que van juntas con «·» si caben y, si no
    /// (letra grande), una debajo de la otra, sin el punto colgado al inicio del segundo renglón (ADM-R3-03).
    private var piezasDelSubtitulo: [String] {
        let dia = AdminComparacion.conMayuscula(Formato.fechaLargaMx(Date()))
        if let organizacion = sesion.usuario?.organizationName, !organizacion.isEmpty {
            return [dia, organizacion]
        }
        return [dia]
    }

    /// El subtítulo. Con `medida` va siempre una pieza por renglón (misma forma, mismo alto en toda pasada de layout: sin
    /// `ViewThatFits`, ver `AdminHoyR8.renglonesFijosDelSubtitulo`); en los demás estilos lo acomoda `AdminLineaDeDatos`.
    @ViewBuilder private var subtituloDeLaCabecera: some View {
        if let renglones = AdminHoyR8.renglonesFijosDelSubtitulo(piezas: piezasDelSubtitulo, estilo: estiloCabecera) {
            VStack(alignment: .leading, spacing: Esp.mini / 2) {
                ForEach(Array(renglones.enumerated()), id: \.offset) { _, texto in
                    Text(texto)
                        .font(Tipo.secundario)
                        .foregroundStyle(piel.tintaSuave)
                        .multilineTextAlignment(.leading)
                        .tnum()
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(renglones.joined(separator: ", "))
        } else {
            AdminLineaDeDatos(piezas: piezasDelSubtitulo, fuente: Tipo.secundario)
        }
    }

    private var encabezadoDeTexto: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(tituloCabecera.uppercased())
                .font(Tipografia.titulo(26))
                .foregroundStyle(piel.tinta)
                .accessibilityAddTraits(.isHeader)
            subtituloDeLaCabecera
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    /// Logo, título y «Buscar»: el renglón que se fija arriba.
    private var filaDeTitulo: some View {
        HStack(alignment: .center, spacing: 12) {
            AdminLogoMarca()
            encabezadoDeTexto
            botonBuscar
        }
    }

    private var cabecera: some View {
        VStack(alignment: .leading, spacing: 10) {
            filaDeTitulo
            estadoEnVivo
        }
    }

    /// Lo que, al aparecer, hace crecer la cabecera después del primer dibujo (nombre, organización, pastilla «En vivo»).
    private var claveDeCabecera: String {
        let organizacion: String = sesion.usuario?.organizationName ?? ""
        return AdminHoyR8.claveDeLaCabecera(
            tieneNombre: nombrePila != nil,
            tieneOrganizacion: !organizacion.isEmpty,
            tieneEstadoEnVivo: modelo.actualizadoEn != nil
        )
    }

    /// La cabecera cuando va fija (título, buscar y «En vivo»): con su propio fondo para que lo que se desplaza pase por
    /// debajo sin verse, y con el aire de arriba que deja libre el degradado de la barra de estado (ADM-R7-02).
    private var cabeceraAnclada: some View {
        cabecera
            .padding(.horizontal, Esp.margen)
            .padding(.top, AdminHoyR8.aireSuperior)
            .padding(.bottom, Esp.s)
            .frame(maxWidth: Adaptable.anchoContenido)
            .frame(maxWidth: .infinity)
            .background(piel.fondo)
    }

    /// La cabecera de `medida` en su alto natural. Se usa dos veces: la de verdad, encima del ScrollView, y su copia invisible
    /// dentro del ScrollView. `fixedSize` vertical: ocupa su alto natural aunque el contenedor le proponga toda la pantalla,
    /// igual en las dos.
    private var cabeceraDeAltoNatural: some View {
        cabeceraAnclada
            .fixedSize(horizontal: false, vertical: true)
    }

    /// La cabecera de `medida` (teléfono en vertical): fija encima del ScrollView, con su fondo para tapar lo que se desplaza.
    private var cabeceraMedida: some View {
        cabeceraDeAltoNatural
            .accessibilitySortPriority(1)
    }

    /// Dentro del ScrollView, arriba del selector: la misma cabecera, sin verse, sin toques y sin VoiceOver. Solo le guarda el
    /// sitio: su alto es siempre el de la de encima, porque es la misma vista con los mismos datos y el mismo ancho.
    private var espacioDeLaCabecera: some View {
        cabeceraDeAltoNatural
            .hidden()
            .accessibilityHidden(true)
    }

    private var botonBuscar: some View {
        Button(action: alBuscar) {
            Image(systemName: "magnifyingglass")
                .font(.system(size: 18, weight: .semibold))
                .foregroundStyle(piel.tinta)
                .frame(width: Alto.toque, height: Alto.toque)
                .background(piel.superficie, in: Circle())
                .overlay(Circle().stroke(piel.borde, lineWidth: 1))
                .contentShape(Circle())
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityLabel("Buscar una orden")
        .accessibilityHint("Abre las órdenes con el buscador listo")
    }

    @ViewBuilder private var estadoEnVivo: some View {
        if let hora = modelo.actualizadoEn {
            if modelo.resumen.aviso != nil {
                AdminIndicadorVivo(texto: "Sin señal · \(Formato.hora(hora))", color: piel.aviso)
            } else {
                AdminIndicadorVivo(texto: "En vivo · \(Formato.hora(hora))", color: piel.exito)
            }
        }
    }

    private var selectorPeriodo: some View {
        HStack(spacing: 8) {
            ForEach(AdminPeriodo.allCases) { periodo in
                AdminChip(
                    titulo: periodo.titulo, activo: periodo == modelo.periodo, expandir: true, igualarAlto: true
                ) {
                    modelo.periodo = periodo
                }
            }
        }
        // Con letra grande «Hoy» cabe en un renglón y «7 días» en dos: los tres chips miden lo del más alto (ADM-R7-06).
        .fixedSize(horizontal: false, vertical: true)
    }

    // MARK: Contenido

    /// Una columna en el teléfono: lo vendido, los indicadores, los canales y el ritmo, uno tras otro. Con dos columnas,
    /// a la izquierda lo vendido y los indicadores; a la derecha los canales, la proyección y el ritmo.
    @ViewBuilder
    private func contenido(columnas: Int) -> some View {
        if modelo.resumen.sinPermiso && modelo.ritmo.sinPermiso {
            AdminSinPermisoView()
        } else if columnas >= 2 {
            // A la izquierda lo vendido y los canales; a la derecha los indicadores y la proyección: las dos columnas
            // miden casi lo mismo y no queda un hueco bajo una de ellas. El ritmo de ventas va debajo, a todo lo ancho.
            VStack(alignment: .leading, spacing: Esp.m) {
                HStack(alignment: .top, spacing: Esp.m) {
                    VStack(alignment: .leading, spacing: Esp.m) {
                        bloqueResumen(parte: .izquierda)
                    }
                    .frame(maxWidth: .infinity, alignment: .topLeading)
                    VStack(alignment: .leading, spacing: Esp.m) {
                        bloqueLateral
                    }
                    .frame(maxWidth: .infinity, alignment: .topLeading)
                }
                bloqueRitmo(columnas: columnas)
            }
        } else {
            bloqueResumen(parte: .todo)
            bloqueRitmo(columnas: columnas)
        }
    }

    private func bloqueResumen(parte: AdminParteResumen) -> some View {
        AdminCargaView(
            pantalla: modelo.resumen,
            textoCargando: "Cargando ventas…",
            reintentar: { Task { await modelo.cargarTodo(api: api) } }
        ) { (resumen: AdminResumen) in
            AdminResumenContenido(
                resumen: resumen,
                periodo: modelo.periodo,
                lineas: modelo.lineasDeComparacion,
                parte: parte,
                alVerOrdenes: alVerOrdenes)
        }
    }

    /// La segunda columna del resumen (canales y proyección): solo se dibuja cuando el resumen ya llegó; si falla,
    /// el aviso y el «Reintentar» salen una sola vez, en la primera columna.
    @ViewBuilder private var bloqueLateral: some View {
        if !modelo.resumen.sinPermiso, !modelo.resumen.sesionVencida, let resumen = modelo.resumen.valor {
            AdminResumenContenido(
                resumen: resumen,
                periodo: modelo.periodo,
                lineas: modelo.lineasDeComparacion,
                parte: .derecha,
                alVerOrdenes: alVerOrdenes)
        }
    }

    private func bloqueRitmo(columnas: Int) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                AdminSeccionTitulo(titulo: "Ritmo de ventas")
                Spacer(minLength: 8)
                if modelo.ritmo.valor != nil {
                    BotonTexto(titulo: "Ver eventos", accion: alVerEventos)
                }
            }
            AdminCargaView(
                pantalla: modelo.ritmo,
                textoCargando: "Revisando eventos…",
                reintentar: { Task { await modelo.cargarTodo(api: api) } }
            ) { eventos in
                AdminRitmoLista(eventos: eventos, columnas: AdminRitmoPieR7.columnas(columnasDeLaPantalla: columnas)) { evento in
                    fichaAbierta = AdminEventoFicha.combinar(evento: nil, ritmo: evento)
                }
            }
        }
    }
}

/// El logo de la marca: la «B» negra sobre su cuadro dorado, igual que en el acceso. Antes era una baldosa marrón con
/// letra dorada que en la piel oscura casi desaparecía contra el fondo (ADM-12): el dorado de la marca se ve igual en
/// las dos pieles.
struct AdminLogoMarca: View {
    var body: some View {
        Text("B")
            .font(.custom(Tipografia.Familia.condExtrabold, fixedSize: 26))
            .foregroundStyle(Color.black)
            .frame(width: Alto.toque, height: Alto.toque)
            .background(Marca.dorado, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
            // La marca es un adorno de tamaño fijo: la letra grande no la saca de su cuadro.
            .dynamicTypeSize(...DynamicTypeSize.xxxLarge)
            .accessibilityHidden(true)
    }
}

// MARK: Resumen del periodo

/// Qué parte del resumen se dibuja: todo en una columna, o la mitad de cada columna cuando hay dos.
enum AdminParteResumen: Equatable {
    /// Lo vendido y los indicadores (columna izquierda, o todo en una columna con `.todo`).
    case principal
    /// Los canales y la proyección (columna derecha).
    case lateral
    /// Lo vendido y los canales (columna izquierda, con dos columnas balanceadas).
    case izquierda
    /// Los indicadores y la proyección (columna derecha, con dos columnas balanceadas).
    case derecha
    case todo
}

struct AdminResumenContenido: View {
    let resumen: AdminResumen
    let periodo: AdminPeriodo
    let lineas: [AdminLineaComparacion]
    var parte: AdminParteResumen = .todo
    let alVerOrdenes: (AdminOrdenesConsulta) -> Void

    /// Las órdenes COMPLETADAS del periodo: la lista que respalda cada cifra de venta.
    private var ordenesDelPeriodo: AdminOrdenesConsulta {
        AdminOrdenesConsulta(filtro: .completadas, rango: periodo.rangoOrdenes)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: Esp.m) {
            if parte == .todo || parte == .principal || parte == .izquierda {
                AdminTarjetaVendido(resumen: resumen, periodo: periodo, lineas: lineas) {
                    alVerOrdenes(ordenesDelPeriodo)
                }
            }
            if parte == .todo || parte == .principal || parte == .derecha {
                AdminRejillaKpis(resumen: resumen, periodo: periodo) {
                    alVerOrdenes(ordenesDelPeriodo)
                }
            }
            if parte == .todo || parte == .lateral || parte == .izquierda {
                if !resumen.canales.isEmpty {
                    AdminCanalesCard(canales: resumen.canales) { (canal: String) in
                        var consulta = ordenesDelPeriodo
                        consulta.canal = canal
                        alVerOrdenes(consulta)
                    }
                }
            }
            if parte == .todo || parte == .lateral || parte == .derecha {
                if let proyeccion = resumen.proyeccion, proyeccion.esExtrapolacion {
                    AdminProyeccionCard(proyeccion: proyeccion)
                }
            }
        }
    }
}

/// La tarjeta negra: lo vendido, boletos, comparación y las ventas en la gráfica. Se toca para ver las órdenes.
struct AdminTarjetaVendido: View {
    @Environment(\.piel) private var piel
    let resumen: AdminResumen
    let periodo: AdminPeriodo
    /// Hoy contra ayer y contra la semana pasada, a esta hora (solo con el periodo «Hoy»).
    let lineas: [AdminLineaComparacion]
    let alTocar: () -> Void

    private var puntos: [AdminPuntoGrafica] {
        let base = AdminSerieLogica.puntos(de: resumen.serie, rango: resumen.rango, generadoEn: resumen.generadoEn)
        // Con el periodo «Hoy» la gráfica siempre tiene las 24 horas: de madrugada no salen dos barras enormes.
        return periodo == .hoy ? AdminSerieLogica.veinticuatroHoras(base) : base
    }

    private var hayVentasEnLaGrafica: Bool {
        for punto in puntos where punto.valor > 0 { return true }
        return false
    }

    /// Sin ventas todavía: la tarjeta dice una frase en lugar de «0 boletos · 0 órdenes» y de 24 barras vacías.
    private var sinVentas: Bool {
        AdminHoyTexto.sinVentasHoy(
            ventas: resumen.ingresosBrutos.valor,
            ordenes: resumen.ordenes.enteroValor,
            hayVentasEnLaGrafica: hayVentasEnLaGrafica)
    }

    private var lineaSinVentas: String {
        periodo == .hoy ? AdminHoyTexto.lineaSinVentas : "Todavía no hay ventas en este periodo."
    }

    private var textoTitulo: some View {
        Text(periodo.tituloVendido)
            .font(Tipografia.texto(14, .semibold))
            .foregroundStyle(piel.doradoSobreDestacado)
    }

    private var textoVerOrdenes: some View {
        HStack(spacing: Esp.mini) {
            Text("Ver órdenes")
            Image(systemName: "chevron.right").font(.system(size: 11, weight: .bold))
        }
        .font(Tipografia.texto(13, .semibold))
        .foregroundStyle(piel.doradoSobreDestacado)
    }

    /// «Vendido hoy» y «Ver órdenes» en un renglón; con letra grande, uno debajo del otro (nada se corta).
    private var encabezado: some View {
        ViewThatFits(in: .horizontal) {
            HStack(alignment: .firstTextBaseline) {
                textoTitulo
                Spacer(minLength: Esp.s)
                textoVerOrdenes
            }
            VStack(alignment: .leading, spacing: Esp.mini) {
                textoTitulo
                textoVerOrdenes
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    var body: some View {
        Button(action: alTocar) {
            VStack(alignment: .leading, spacing: 6) {
                encabezado
                Text(AdminDineroPanel.texto(resumen.ingresosBrutos.valor))
                    .font(Tipografia.cifra(44, .heavy))
                    .foregroundStyle(piel.sobreDestacado)
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
                // Con ventas la tarjeta ya NO repite «7 boletos · 3 órdenes»: las tarjetas de Órdenes y Boletos de abajo lo dicen
                // con su comparación (ADM-R3-05, `AdminHoyR8.repiteConteoEnLaTarjeta`).
                if sinVentas {
                    Text(lineaSinVentas)
                        .font(Tipografia.texto(15, .medium))
                        .foregroundStyle(piel.sobreDestacado)
                        .multilineTextAlignment(.leading)
                        .tnum()
                }
                comparaciones
                grafica
            }
            .padding(Esp.l)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(piel.destacado, in: RoundedRectangle(cornerRadius: Radio.tarjeta, style: .continuous))
            .contentShape(RoundedRectangle(cornerRadius: Radio.tarjeta, style: .continuous))
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityElement(children: .combine)
        .accessibilityHint("Abre las órdenes completadas de este periodo")
    }

    @ViewBuilder private var comparaciones: some View {
        if periodo == .hoy {
            VStack(alignment: .leading, spacing: Esp.mini / 2) {
                ForEach(Array(lineas.enumerated()), id: \.offset) { _, linea in
                    Text(linea.texto)
                        .font(Tipografia.texto(13, linea.tono == .neutro ? .regular : .semibold))
                        .tnum()
                        .multilineTextAlignment(.leading)
                        // La métrica clave se lee entera, sin «…» (ADM-08).
                        .fixedSize(horizontal: false, vertical: true)
                        .foregroundStyle(colorDe(linea.tono))
                }
            }
        } else {
            AdminVariacionView(
                kpi: resumen.ingresosBrutos, comparacion: periodo.comparacion,
                sinReferencia: periodo.sinReferencia, sobreOscuro: true)
        }
    }

    private func colorDe(_ tono: AdminTonoComparacion) -> Color {
        switch tono {
        case .sube: return AdminColores.textoSobreTinte(piel.exito, piel: piel, sobreOscuro: true)
        case .baja: return AdminColores.textoSobreTinte(piel.peligro, piel: piel, sobreOscuro: true)
        case .neutro: return piel.sobreDestacado.opacity(0.78)
        }
    }

    /// La línea de «ahora» (ADM-R5-06): solo con el periodo «Hoy» y las 24 horas; cae en la barra de la hora actual, que es
    /// la única marcada como última (las que siguen son horas que todavía no llegan).
    private func marcaDeAhora(_ lista: [AdminPuntoGrafica]) -> Int? {
        guard periodo == .hoy, lista.count == 24 else { return nil }
        for punto in lista where punto.esUltimo { return punto.id }
        return nil
    }

    /// Sin ventas no se dibuja la gráfica: 24 barras vacías no dicen nada que la frase de arriba no diga.
    @ViewBuilder private var grafica: some View {
        let lista = puntos
        if !lista.isEmpty && !sinVentas {
            VStack(spacing: 4) {
                AdminGraficaBarras(
                    puntos: lista,
                    color: Color(hex: AdminPaletaR7.barraActualDelHistograma(piel.hex)),
                    colorSuave: Color(hex: AdminPaletaR7.barraDelHistograma(piel.hex)),
                    idAhora: marcaDeAhora(lista))
                HStack {
                    Text(lista.first?.etiqueta ?? "")
                    Spacer()
                    if periodo == .hoy && lista.count == 24 {
                        Text(AdminSerieLogica.etiquetaHora(12))
                        Spacer()
                        Text(AdminSerieLogica.etiquetaHora(23))
                    } else {
                        Text(lista.last?.etiqueta ?? "")
                    }
                }
                .font(Tipografia.texto(12))
                .foregroundStyle(piel.sobreDestacado.opacity(0.7))
                .lineLimit(1)
                .minimumScaleFactor(0.8)
                leyendaDeLaGrafica(lista)
            }
            .padding(.top, Esp.m)
        }
    }

    /// Lo que la gráfica no dice sola (ADM-R5-06, ADM-R6-08): qué es la línea punteada («Ahora · 3 p. m.») y cuál fue la hora
    /// más fuerte con su cifra. Con una sola barra con ventas, la leyenda dice cuál es y cuánto vendió.
    @ViewBuilder private func leyendaDeLaGrafica(_ lista: [AdminPuntoGrafica]) -> some View {
        let leyenda: AdminHistogramaR8.Leyenda = AdminHistogramaR8.leyenda(puntos: lista, idAhora: marcaDeAhora(lista))
        if leyenda.ahora != nil || leyenda.pico != nil {
            ViewThatFits(in: .horizontal) {
                HStack(spacing: Esp.m) { elementosDeLaLeyenda(leyenda) }
                VStack(alignment: .leading, spacing: Esp.mini) { elementosDeLaLeyenda(leyenda) }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .font(Tipografia.texto(13))
            .foregroundStyle(piel.sobreDestacado.opacity(0.85))
            .padding(.top, Esp.mini)
        }
    }

    @ViewBuilder private func elementosDeLaLeyenda(_ leyenda: AdminHistogramaR8.Leyenda) -> some View {
        if let ahora = leyenda.ahora {
            HStack(spacing: 6) {
                // La muestra de la línea punteada de la gráfica.
                Path { (trazo: inout Path) in
                    trazo.move(to: CGPoint(x: 1, y: 0))
                    trazo.addLine(to: CGPoint(x: 1, y: 12))
                }
                .stroke(piel.sobreDestacado.opacity(0.85), style: StrokeStyle(lineWidth: 1.5, dash: [3, 3]))
                .frame(width: 2, height: 12)
                .accessibilityHidden(true)
                Text(ahora).tnum()
            }
        }
        if let pico = leyenda.pico {
            Text(pico).tnum()
        }
    }
}

/// Mini-gráfica de barras con Swift Charts (parte del SDK de Apple). Las barras son de color SÓLIDO con contraste de 3:1
/// contra el fondo (ADM-R5-06): `color` para la barra de ahora (la última) y `colorSuave` para las demás; antes eran el
/// mismo color al 55 % y llegaban a 2.54:1 sobre el negro. `idAhora` dibuja una línea punteada en esa barra.
struct AdminGraficaBarras: View {
    @Environment(\.piel) private var piel
    let puntos: [AdminPuntoGrafica]
    let color: Color
    /// Color de las barras que no son la última. Por omisión, el mismo `color`.
    var colorSuave: Color? = nil
    var textoSinDatos: String? = nil
    var alto: CGFloat = 70
    /// El `id` de la barra de la hora actual, si se quiere la línea de «ahora».
    var idAhora: Int? = nil

    private var techo: Double {
        var maximo: Double = 0
        for punto in puntos { maximo = max(maximo, punto.valor) }
        return max(maximo, 1)
    }

    private var valorAccesible: String {
        var suma: Double = 0
        for punto in puntos { suma += punto.valor }
        return "Total \(AdminDineroPanel.texto(suma))"
    }

    private func colorDeBarra(_ punto: AdminPuntoGrafica) -> Color {
        punto.esUltimo ? color : (colorSuave ?? color)
    }

    var body: some View {
        let dominioX: [String] = AdminHistogramaR8.dominioDelEje(puntos: puntos)
        let marca: Int? = AdminHistogramaR8.marcaEnElEje(puntos: puntos, idAhora: idAhora)
        Chart {
            if let ahora = marca {
                RuleMark(x: .value("Periodo", String(ahora)))
                    .foregroundStyle(piel.sobreDestacado.opacity(0.7))
                    .lineStyle(StrokeStyle(lineWidth: 1, dash: [3, 3]))
            }
            ForEach(puntos) { (punto: AdminPuntoGrafica) in
                BarMark(
                    x: .value("Periodo", String(punto.id)),
                    y: .value("Ventas", punto.valor),
                    width: .ratio(0.7)
                )
                .foregroundStyle(colorDeBarra(punto))
                .cornerRadius(2)
            }
        }
        .chartXAxis(.hidden)
        .chartYAxis(.hidden)
        // ADM-R7-01: el orden del eje es el de los puntos, no el de aparición (la línea de «ahora» iba primero).
        .chartXScale(domain: dominioX)
        .chartYScale(domain: 0.0...techo)
        .frame(height: alto)
        .overlay {
            if let texto = textoSinDatos {
                Text(texto)
                    .font(Tipografia.texto(13))
                    .foregroundStyle(piel.sobreDestacado.opacity(0.85))
                    .multilineTextAlignment(.center)
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Gráfica de ventas")
        .accessibilityValue(valorAccesible)
    }
}

/// Los datos de una tarjeta de indicador (para armar la rejilla sin repetir cinco veces el mismo bloque).
private struct AdminDatosTile: Identifiable {
    let id: String
    let icono: String
    let color: Color
    let titulo: String
    let valor: String
    let kpi: AdminKpi
}

/// Órdenes, boletos, pagos aprobados, ticket promedio e ingresos netos. Cada cifra lleva a las órdenes del periodo.
struct AdminRejillaKpis: View {
    @Environment(\.dynamicTypeSize) private var tamanoLetra
    let resumen: AdminResumen
    let periodo: AdminPeriodo
    let alTocar: () -> Void

    /// Dos indicadores por renglón; con letra grande, uno por renglón y a lo ancho (la cifra y su variación no se cortan).
    private var cuantasColumnas: Int { Adaptable.esLetraGrande(tamanoLetra) ? 1 : 2 }

    private var columnas: [GridItem] {
        Array(repeating: GridItem(.flexible(), spacing: 12, alignment: .top), count: cuantasColumnas)
    }

    private var tiles: [AdminDatosTile] {
        var lista: [AdminDatosTile] = [
            AdminDatosTile(
                id: "ordenes", icono: "doc.text.fill", color: ColorModulo.azul, titulo: "Órdenes",
                valor: resumen.ordenes.valorDePanel, kpi: resumen.ordenes),
            AdminDatosTile(
                id: "boletos", icono: "ticket.fill", color: ColorModulo.morado, titulo: "Boletos",
                valor: resumen.boletos.valorDePanel, kpi: resumen.boletos),
        ]
        if let pagos = resumen.pagosAprobados {
            lista.append(AdminDatosTile(
                id: "pagos", icono: "checkmark.seal.fill", color: ColorModulo.verde, titulo: "Pagos aprobados",
                valor: pagos.valorDePanel, kpi: pagos))
        }
        if let promedio = resumen.ticketPromedio {
            lista.append(AdminDatosTile(
                id: "promedio", icono: "tag.fill", color: ColorModulo.ambar, titulo: "Ticket promedio",
                valor: promedio.valorDePanel, kpi: promedio))
        }
        if let netos = resumen.ingresosNetos {
            lista.append(AdminDatosTile(
                id: "netos", icono: "banknote.fill", color: ColorModulo.turquesa, titulo: "Ingresos netos",
                valor: netos.valorDePanel, kpi: netos))
        }
        return lista
    }

    private func tarjeta(_ dato: AdminDatosTile, estirar: Bool = true) -> some View {
        // «Sin dato de ayer a esta hora» sale UNA vez debajo de la rejilla, no dentro de cada tarjeta (ADM-R3-05).
        AdminKpiTile(
            icono: dato.icono, color: dato.color, titulo: dato.titulo,
            valor: dato.valor, kpi: dato.kpi, comparacion: periodo.comparacion,
            sinReferencia: periodo.sinReferencia, mostrarSinReferencia: false, accion: alTocar, estirar: estirar)
    }

    var body: some View {
        let lista: [AdminDatosTile] = tiles
        // Con cinco tarjetas y dos columnas la última quedaba sola en su fila, con un hueco al lado: va a todo lo ancho.
        let ultimaSola: Bool = cuantasColumnas == 2 && lista.count % 2 == 1
        let enRejilla: [AdminDatosTile] = ultimaSola ? Array(lista.dropLast()) : lista
        let sinReferencia: Bool = AdminSenalUnica.hayIndicadoresSinReferencia(
            lista.map { (d: AdminDatosTile) -> AdminTendencia in d.kpi.tendencia })
        VStack(alignment: .leading, spacing: 12) {
            LazyVGrid(columns: columnas, spacing: 12) {
                ForEach(enRejilla) { (dato: AdminDatosTile) in
                    tarjeta(dato)
                }
            }
            if ultimaSola, let ultima = lista.last {
                // Sola en su fila: mide lo suyo, no se estira hasta llenar la columna (ADM-R6-08).
                tarjeta(ultima, estirar: AdminTarjetaR8.estiraAlto(cuantasEnLaFila: 1))
            }
            if sinReferencia {
                AdminNotaSinReferencia(texto: periodo.sinReferencia)
            }
        }
    }
}

/// Ingresos por canal de venta, de mayor a menor. Un canal conocido se toca y lleva a sus órdenes.
struct AdminCanalesCard: View {
    @Environment(\.piel) private var piel
    let canales: [AdminCanalIngreso]
    let alTocar: (String) -> Void

    private var colores: [Color] {
        [ColorModulo.azul, ColorModulo.morado, ColorModulo.verde, ColorModulo.ambar,
         ColorModulo.coral, ColorModulo.turquesa, ColorModulo.oro]
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            AdminSeccionTitulo(titulo: "Ingresos por canal")
            ForEach(Array(canales.enumerated()), id: \.element.id) { indice, canal in
                filaCanal(canal, color: colores[indice % colores.count])
            }
        }
        .tarjeta(piel)
    }

    @ViewBuilder
    private func filaCanal(_ canal: AdminCanalIngreso, color: Color) -> some View {
        let clave = canal.clave.uppercased()
        if AdminEtiquetas.canalesFiltro.contains(clave) {
            Button {
                alTocar(clave)
            } label: {
                contenidoFila(canal, color: color)
                    .contentShape(Rectangle())
            }
            .buttonStyle(EstiloPresionado())
            .accessibilityHint("Abre las órdenes de este canal")
        } else {
            contenidoFila(canal, color: color)
        }
    }

    private func textoCanal(_ canal: AdminCanalIngreso) -> some View {
        Text(canal.etiqueta)
            .font(Tipografia.texto(15, .semibold))
            .foregroundStyle(piel.tinta)
            .multilineTextAlignment(.leading)
    }

    private func textoImporte(_ canal: AdminCanalIngreso) -> some View {
        Text(AdminDineroPanel.texto(canal.valor))
            .font(Tipografia.cifra(15))
            .foregroundStyle(piel.tinta)
            .lineLimit(1)
    }

    private func textoPorcentaje(_ canal: AdminCanalIngreso) -> some View {
        Text(AdminFormato.porcentaje(canal.porcentaje))
            .font(Tipografia.cifra(13, .semibold))
            .foregroundStyle(piel.tintaSuave)
            .lineLimit(1)
    }

    /// Canal, importe y porcentaje en un renglón; si no caben (letra grande), el importe y el porcentaje bajan juntos.
    private func contenidoFila(_ canal: AdminCanalIngreso, color: Color) -> some View {
        VStack(alignment: .leading, spacing: Esp.mini) {
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .firstTextBaseline, spacing: Esp.s) {
                    textoCanal(canal)
                    Spacer(minLength: Esp.s)
                    textoImporte(canal)
                    textoPorcentaje(canal)
                        .frame(minWidth: Esp.xxl, alignment: .trailing)
                }
                VStack(alignment: .leading, spacing: Esp.mini) {
                    textoCanal(canal)
                    HStack(alignment: .firstTextBaseline, spacing: Esp.s) {
                        textoImporte(canal)
                        textoPorcentaje(canal)
                    }
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            AdminBarraAvance(avance: canal.porcentaje / 100, color: color)
        }
        .accessibilityElement(children: .combine)
    }
}

/// Proyección al cierre del periodo. Solo sale cuando el servidor de verdad extrapola.
struct AdminProyeccionCard: View {
    @Environment(\.piel) private var piel
    let proyeccion: AdminProyeccion

    var body: some View {
        HStack(spacing: 12) {
            IconoCuadro(sistema: "chart.line.uptrend.xyaxis", color: ColorModulo.turquesa, lado: 40)
            VStack(alignment: .leading, spacing: 2) {
                Text("Proyección al cierre")
                    .font(Tipografia.texto(14, .semibold))
                    .foregroundStyle(piel.tintaSuave)
                Text(AdminDineroPanel.texto(proyeccion.ingresos))
                    .font(Tipografia.cifra(22))
                    .foregroundStyle(piel.tinta)
                Text("\(AdminFormato.boletos(proyeccion.boletos)) con el ritmo de estos \(proyeccion.diasTranscurridos) días")
                    .font(Tipografia.texto(13))
                    .foregroundStyle(piel.tintaSuave)
                    .tnum()
            }
            Spacer(minLength: 0)
        }
        .tarjeta(piel)
        .accessibilityElement(children: .combine)
    }
}

// MARK: Ritmo de ventas

/// La alerta de eventos atrasados y los próximos eventos con su avance.
struct AdminRitmoLista: View {
    @Environment(\.piel) private var piel
    let eventos: [AdminRitmoEvento]
    /// 2 en iPad y teléfono acostado: una tarjeta por evento, de dos en dos. 1 en teléfono vertical: una sola tarjeta con
    /// renglones (ADM-R5-05: en iPad la lista llegaba a ≈ 1,000 pt de ancho con letra chica).
    var columnas: Int = 1
    let abrir: (AdminRitmoEvento) -> Void

    var body: some View {
        let alertas = AdminRitmoLogica.eventosEnAlerta(eventos)
        let proximos = Array(AdminRitmoLogica.proximos(eventos).prefix(5))
        VStack(alignment: .leading, spacing: 12) {
            if let peor = alertas.first {
                alerta(peor, total: alertas.count)
            }
            if proximos.isEmpty {
                EstadoVacioView(
                    icono: "calendar", titulo: "Sin eventos próximos",
                    detalle: "Cuando haya un evento a la venta, aquí verás cómo va.",
                    color: ColorModulo.morado)
                    .tarjeta(piel)
            } else {
                if columnas >= 2 {
                    filasEnColumnas(proximos)
                } else {
                    filas(proximos)
                }
                pie(proximos)
            }
        }
    }

    /// Lo que se explica UNA sola vez, al pie de la sección: la raya de la barra y el significado de cada estado que salió
    /// arriba (antes se repetía en cada fila, ADM-R5-05).
    @ViewBuilder private func pie(_ lista: [AdminRitmoEvento]) -> some View {
        let estados: [String] = lista.compactMap { (evento: AdminRitmoEvento) -> String? in evento.estadoVisible?.texto }
        let hayRaya: Bool = lista.contains { (evento: AdminRitmoEvento) -> Bool in
            evento.capacidad > 0 && evento.ritmoEsperado > 0.01
        }
        let lineas: [String] = AdminRitmoPieR7.lineas(estados: estados, hayRaya: hayRaya)
        if !lineas.isEmpty {
            VStack(alignment: .leading, spacing: Esp.mini) {
                ForEach(Array(lineas.enumerated()), id: \.offset) { _, linea in
                    Text(linea)
                        .font(Tipografia.texto(13))
                        .foregroundStyle(piel.tintaSuave)
                        .multilineTextAlignment(.leading)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, Esp.mini)
        }
    }

    /// Una tarjeta por evento, dos por renglón; las de un mismo renglón miden lo mismo.
    private func filasEnColumnas(_ lista: [AdminRitmoEvento]) -> some View {
        let rejilla: [GridItem] = [
            GridItem(.flexible(), spacing: 12, alignment: .top),
            GridItem(.flexible(), spacing: 12, alignment: .top),
        ]
        return LazyVGrid(columns: rejilla, spacing: 12) {
            ForEach(lista, id: \.id) { (evento: AdminRitmoEvento) in
                AdminFilaRitmo(evento: evento) { abrir(evento) }
                    .frame(maxHeight: .infinity, alignment: .top)
                    .background(piel.superficie, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).stroke(piel.borde, lineWidth: 1))
            }
        }
    }

    private func alerta(_ peor: AdminRitmoEvento, total: Int) -> some View {
        let titulo = peor.riesgo == .critico
            ? "\(peor.titulo) va muy atrasado"
            : "\(peor.titulo) va atrasado"
        // Los números se quedan pegados a su palabra: nada de «va en 67 %.» partido ni «%» solo en un renglón.
        let detalle = AdminHoyTexto.textoDeAlerta(
            real: peor.porcentajeVendido, esperado: peor.porcentajeEsperado, otras: max(0, total - 1))
        let colorTexto = AdminColores.textoSobreTinte(piel.aviso, piel: piel)
        return Button {
            abrir(peor)
        } label: {
            HStack(alignment: .top, spacing: Esp.s) {
                Image(systemName: peor.riesgo.icono)
                    .font(.system(size: 24, weight: .semibold))
                    .foregroundStyle(piel.aviso)
                VStack(alignment: .leading, spacing: Esp.mini) {
                    Text(titulo)
                        .font(Tipografia.texto(16, .bold))
                        .foregroundStyle(piel.tinta)
                        .multilineTextAlignment(.leading)
                    Text(detalle)
                        .font(Tipografia.texto(14))
                        .foregroundStyle(piel.tintaSuave)
                        .multilineTextAlignment(.leading)
                        .tnum()
                }
                Spacer(minLength: 0)
                HStack(spacing: Esp.mini) {
                    Text("Ver")
                    Image(systemName: "chevron.right").font(.system(size: 12, weight: .bold))
                }
                .font(Tipografia.texto(14, .bold))
                .foregroundStyle(colorTexto)
                .frame(minHeight: Alto.toque)
            }
            .padding(Esp.m)
            .frame(maxWidth: .infinity, minHeight: Alto.fila, alignment: .leading)
            .background(piel.aviso.opacity(0.14), in: RoundedRectangle(cornerRadius: Radio.tarjeta, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: Radio.tarjeta, style: .continuous).stroke(piel.aviso, lineWidth: 1))
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityHint("Abre el detalle del evento")
    }

    private func filas(_ lista: [AdminRitmoEvento]) -> some View {
        VStack(spacing: 0) {
            ForEach(Array(lista.enumerated()), id: \.element.id) { indice, evento in
                if indice > 0 {
                    Divider().overlay(piel.borde).padding(.horizontal, 16)
                }
                AdminFilaRitmo(evento: evento) { abrir(evento) }
            }
        }
        .background(piel.superficie, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).stroke(piel.borde, lineWidth: 1))
    }
}

/// Un evento con su avance. La barra ocupa SIEMPRE todo el ancho (el texto va en su propia línea), así dos filas
/// se pueden comparar a simple vista, y el semáforo lleva palabras además del color.
struct AdminFilaRitmo: View {
    @Environment(\.piel) private var piel
    let evento: AdminRitmoEvento
    let accion: () -> Void

    /// Solo se dice el estado cuando difiere de lo esperado («Atrasado», «Agotado»…): cinco «Va bien» seguidos eran relleno.
    private var estado: AdminEstadoRitmo? { evento.estadoVisible }
    private var tono: AdminTono { estado?.tono ?? evento.riesgo.tono }
    private var color: Color { tono.color(piel) }
    private var colorTexto: Color { AdminColores.textoSobreTinte(color, piel: piel) }
    /// El estado («Agotado» en dorado, no en el verde de «va bien») y el color legible de su letra (ADM-R4-08).
    private var colorDelEstado: Color {
        guard let estado else { return color }
        return AdminColores.colorDeEstado(texto: estado.texto, tono: estado.tono, piel: piel)
    }
    private var colorTextoDelEstado: Color { AdminColores.textoSobreTinte(colorDelEstado, piel: piel) }

    /// «sáb 14 dic · 20:00 · hoy»: el día se cuenta por calendario de México; el renglón solo se parte entre piezas y
    /// el «·» no queda colgado (ADM-R3-03).
    private var piezasDelSubtitulo: [String] { AdminLineaDeDatosLogica.piezasDeFechaYCuando(evento.inicia) }

    private var ocupacion: String { Formato.pctTexto(evento.porcentajeVendido) }

    private var vendidosDeAforo: String {
        "\(Formato.entero(evento.vendidos)) de \(Formato.entero(evento.capacidad)) boletos"
    }

    private var textoTitulo: some View {
        Text(AdminTextoSinCortes.sinHuerfano(evento.titulo))
            .font(Tipografia.texto(16, .semibold))
            .foregroundStyle(piel.tinta)
            .multilineTextAlignment(.leading)
    }

    private var textoSubtitulo: some View {
        AdminLineaDeDatos(piezas: piezasDelSubtitulo, fuente: Tipografia.texto(13))
    }

    private var textoOcupacion: some View {
        Text(ocupacion)
            .font(Tipografia.cifra(22))
            .foregroundStyle(colorTexto)
            .lineLimit(1)
    }

    /// Nombre, fecha y porcentaje: el porcentaje a la derecha; si no cabe (nombre largo, letra grande), debajo. Nunca se corta.
    private var encabezado: some View {
        ViewThatFits(in: .horizontal) {
            HStack(alignment: .firstTextBaseline, spacing: Esp.s) {
                VStack(alignment: .leading, spacing: Esp.mini / 2) {
                    textoTitulo.lineLimit(2)
                    textoSubtitulo
                }
                Spacer(minLength: Esp.s)
                textoOcupacion
            }
            VStack(alignment: .leading, spacing: Esp.mini / 2) {
                textoTitulo.lineLimit(4)
                textoSubtitulo
                textoOcupacion
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    var body: some View {
        Button(action: accion) {
            VStack(alignment: .leading, spacing: Esp.s) {
                encabezado
                AdminBarraAvance(
                    avance: evento.fraccionReal,
                    esperado: evento.capacidad > 0 ? evento.ritmoEsperado : nil,
                    color: color)
                if evento.capacidad > 0 {
                    Text(vendidosDeAforo)
                        .font(Tipografia.texto(13))
                        .foregroundStyle(piel.tintaSuave)
                        .multilineTextAlignment(.leading)
                        .tnum()
                }
                // El estado es UNA palabra con su ícono; lo que significa se dice una vez al pie de la sección.
                if let estado {
                    HStack(alignment: .firstTextBaseline, spacing: Esp.mini) {
                        Image(systemName: estado.icono)
                            .font(.system(size: 12, weight: .semibold))
                            .foregroundStyle(colorTextoDelEstado)
                        Text(estado.texto)
                            .font(Tipografia.texto(13, .bold))
                            .foregroundStyle(colorTextoDelEstado)
                            .multilineTextAlignment(.leading)
                        Spacer(minLength: 0)
                    }
                }
            }
            .padding(.horizontal, Esp.m)
            .padding(.vertical, Esp.s + Esp.mini)
            .frame(maxWidth: .infinity, minHeight: Alto.fila, alignment: .leading)
            .contentShape(Rectangle())
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityElement(children: .combine)
        .accessibilityHint("Abre el detalle del evento")
    }
}
