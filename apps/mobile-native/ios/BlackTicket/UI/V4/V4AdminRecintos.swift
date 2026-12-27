import Observation
import SwiftUI

// Administración v4 · Recintos y mapas (láminas 122, 123, 130 y 137): la lista de recintos (con su última lista guardada para cuando
// no hay señal), la ficha de un recinto (mapa, pisos y eventos) y, en pantallas anchas, las dos juntas. Solo es presentación: las
// reglas, la red y el editor siguen siendo `RecintosServicio` y `RecintoEditorModelo`.
//
// Entra por `RecintosRaizView` (la fila «Recintos y mapas» del Perfil y de Crear evento), con los mismos permisos de siempre.

/// A dónde se puede ir desde la lista.
enum V4RecDestino: Hashable {
    case ficha(RecintoResumen)
    case plano(RecintoResumen)
    case crear(RecintoResumen, MetodoCreacion?)
    /// Bloquear lugares de un recinto; el segundo valor es el evento ya elegido (si se llegó desde su renglón).
    case bloquear(RecintoResumen, String?)
}

/// Lo que la ficha le pide a quien la presenta.
struct V4RecAcciones {
    var plano: () -> Void
    var crear: () -> Void
    var bloquear: (String?) -> Void
}

// MARK: Modelo de la lista

/// La lista de recintos: lo que llegó, o la última que se guardó en el disco si no hay señal.
@MainActor
@Observable
final class V4RecListaModelo {
    private(set) var estado: EstadoCarga<[RecintoResumen]> = .inicial
    private(set) var lista: [RecintoResumen] = []
    private(set) var sinPermiso = false
    /// Por qué no se pudo actualizar (la lista que se ve es la anterior); `nil` si todo llegó.
    private(set) var aviso: String?
    private(set) var sinSenal = false

    func cargar(_ servicio: RecintosServicio, usuario: String) async {
        if lista.isEmpty { estado = .cargando }
        do {
            let nueva = try await servicio.listar()
            lista = nueva
            estado = .listo(nueva)
            sinPermiso = false
            aviso = nil
            sinSenal = false
            V4RecCache.guardar(nueva, usuario: usuario)
        } catch {
            if esCancelacion(error) { return }
            let fallo: EstadoCarga<[RecintoResumen]> = EstadoCarga<[RecintoResumen]>.desde(error)
            var mensaje = mensajeDe(error)
            var senal = false
            if case .fallo(let m, let s) = fallo {
                mensaje = m
                senal = s
            }
            sinPermiso = (error as? ApiError)?.esSinPermiso ?? false
            if sinPermiso {
                lista = []
                estado = fallo
                return
            }
            if lista.isEmpty, let guardada = V4RecCache.leer(usuario: usuario) { lista = guardada }
            if !lista.isEmpty {
                estado = .listo(lista)
                aviso = mensaje
                sinSenal = senal
                return
            }
            estado = fallo
        }
    }

    func agregar(_ nuevo: RecintoResumen) {
        lista.removeAll { (r: RecintoResumen) -> Bool in r.id == nuevo.id }
        lista.append(nuevo)
        lista.sort { (a: RecintoResumen, b: RecintoResumen) -> Bool in a.nombre.localizedCaseInsensitiveCompare(b.nombre) == .orderedAscending }
        estado = .listo(lista)
    }

    /// El estado del mapa cambió dentro del recinto (guardó, publicó…): la tarjeta lo refleja sin recargar todo.
    func reemplazar(_ r: RecintoResumen) {
        guard let i = lista.firstIndex(where: { (x: RecintoResumen) -> Bool in x.id == r.id }) else { return }
        lista[i] = r
        estado = .listo(lista)
    }
}

// MARK: Raíz

struct V4AdminRecintosRaiz: View {
    @Environment(\.api) private var api
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    @Environment(SessionStore.self) private var sesion

    @State private var servicio: RecintosServicio?
    @State private var modelo = V4RecListaModelo()
    @State private var abiertos = AlmacenEditores()
    @State private var creando = false
    @State private var ruta: [V4RecDestino] = []
    @State private var elegido: String?

    private var rol: String? { sesion.usuario?.role }
    private var usuario: String { sesion.usuario?.id ?? "" }
    private var puedeIA: Bool { PermisosRecintos.puedeUsarIA(rol: rol) }

    var body: some View {
        NavigationStack(path: $ruta) {
            GeometryReader { (geo: GeometryProxy) in
                Group {
                    if !PermisosRecintos.puedeVer(rol: rol) {
                        sinPermiso
                    } else if let servicio {
                        if geo.size.width >= 900 { dosPaneles(servicio) } else { unaColumna(servicio) }
                    } else {
                        V4AdminCargando(texto: "Abriendo recintos…")
                    }
                }
                .frame(width: geo.size.width, height: geo.size.height)
            }
            .v4Fondo()
            .toolbar(.hidden, for: .navigationBar)
            .navigationDestination(for: V4RecDestino.self) { (destino: V4RecDestino) in
                if let servicio { vista(destino, servicio) }
            }
        }
        .task {
            if servicio == nil { servicio = RecintosServicio(red: RecintosRed.de(api)) }
        }
    }

    // MARK: Navegación

    private func editor(_ r: RecintoResumen, _ servicio: RecintosServicio) -> RecintoEditorModelo {
        abiertos.editor(para: r, servicio: servicio, puedeUsarIA: puedeIA)
    }

    private func acciones(_ r: RecintoResumen) -> V4RecAcciones {
        V4RecAcciones(
            plano: { ruta.append(.plano(r)) },
            crear: { ruta.append(.crear(r, nil)) },
            bloquear: { (evento: String?) in ruta.append(.bloquear(r, evento)) })
    }

    /// Al llegar una propuesta, la pantalla de armar se cambia por el plano (con la propuesta a la vista).
    private func irAlPlano(_ r: RecintoResumen) {
        if let i = ruta.lastIndex(where: { (d: V4RecDestino) -> Bool in
            if case .crear = d { return true }
            return false
        }) {
            ruta.remove(at: i)
        }
        if !ruta.contains(.plano(r)) { ruta.append(.plano(r)) }
    }

    @ViewBuilder private func vista(_ destino: V4RecDestino, _ servicio: RecintosServicio) -> some View {
        switch destino {
        case .ficha(let r):
            V4AdminRecintoFicha(
                recinto: r, servicio: servicio, modelo: editor(r, servicio), puedeBloquear: puedeIA, acciones: acciones(r))
        case .plano(let r):
            V4AdminRecintoPlano(
                recinto: r, servicio: servicio, modelo: editor(r, servicio),
                alCambiar: { (nuevo: RecintoResumen) in modelo.reemplazar(nuevo) },
                alCrear: { ruta.append(.crear(r, nil)) },
                alBloquear: { ruta.append(.bloquear(r, nil)) })
        case .crear(let r, let metodo):
            V4AdminRecintoCrear(
                recinto: r, modelo: editor(r, servicio), metodoInicial: metodo, alTerminar: { irAlPlano(r) })
        case .bloquear(let r, let evento):
            V4AdminRecintoBloquear(recinto: r, servicio: servicio, modelo: editor(r, servicio), eventoInicial: evento)
        }
    }

    private func destinoDeLaFila(_ r: RecintoResumen) -> V4RecDestino {
        r.tieneMapa ? .ficha(r) : .crear(r, nil)
    }

    // MARK: Sin permiso

    private var sinPermiso: some View {
        V4AdminCrearMarco(titulo: "Recintos y mapas", alAtras: { cerrar() }) { (_: Bool) in
            V4AdminMensaje(
                glifo: "lock", titulo: "Tu cuenta no puede ver los recintos",
                detalle: "Los recintos y sus mapas los maneja quien administra la cuenta. Pídele que te dé acceso.", tono: .aviso)
        }
    }

    // MARK: Una columna (teléfono)

    private func unaColumna(_ servicio: RecintosServicio) -> some View {
        let hayLista: Bool = !modelo.lista.isEmpty
        let sinSenal: Bool = modelo.aviso != nil
        return V4AdminCrearMarco(
            titulo: "Recintos y mapas", subtitulo: hayLista ? V4RecLogica.conteo(modelo.lista.count) : nil,
            hayPie: hayLista && (puedeIA || sinSenal), accesorio: AnyView(botonRecargar(servicio)), alAtras: { cerrar() }
        ) { (_: Bool) in
            cuerpo(servicio, dosPaneles: false)
        } pie: {
            if sinSenal {
                V4AdminBotonConGlifo(titulo: "Reintentar", glifo: "arrows-clockwise") { recargar(servicio) }
            } else if puedeIA {
                V4AdminBotonConGlifo(titulo: "Nuevo recinto", glifo: "plus") { creando = true }
            }
        }
        .task(id: "lista") { await modelo.cargar(servicio, usuario: usuario) }
        .refreshable { await modelo.cargar(servicio, usuario: usuario) }
        .sheet(isPresented: $creando) { hojaNuevo(servicio) }
    }

    private func botonRecargar(_ servicio: RecintosServicio) -> some View {
        V4BotonRedondo(glifo: "arrows-clockwise", etiqueta: "Actualizar la lista", lado: 44) { recargar(servicio) }
    }

    private func recargar(_ servicio: RecintosServicio) {
        Task { await modelo.cargar(servicio, usuario: usuario) }
    }

    private func hojaNuevo(_ servicio: RecintosServicio) -> some View {
        V4AdminRecintoNuevo(servicio: servicio) { (nuevo: RecintoResumen) in
            modelo.agregar(nuevo)
            // Recién creado: lo natural es armar su mapa. Se entra a él cuando la hoja ya cerró.
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { ruta.append(.crear(nuevo, nil)) }
        }
        .pielRecintos()
    }

    // MARK: Dos paneles (iPad y teléfono muy ancho)

    private func dosPaneles(_ servicio: RecintosServicio) -> some View {
        let c: V4Colores = piel.v4
        let actual: RecintoResumen? = modelo.lista.first { (r: RecintoResumen) -> Bool in r.id == elegido } ?? modelo.lista.first
        return VStack(spacing: 0) {
            HStack(alignment: .center, spacing: V4Espacio.s4) {
                V4BotonRedondo(glifo: "caret-left", etiqueta: "Atrás", peso: .negrita, lado: 44) { cerrar() }
                VStack(alignment: .leading, spacing: 2) {
                    Text("Recintos y mapas").v4(.titulo).foregroundStyle(c.tx).accessibilityAddTraits(.isHeader)
                    if !modelo.lista.isEmpty {
                        Text(V4RecLogica.conteo(modelo.lista.count)).font(V4Rol.cuerpo.font).foregroundStyle(c.tx2)
                    }
                }
                Spacer(minLength: 0)
                botonRecargar(servicio)
                if puedeIA {
                    V4AdminBotonConGlifo(titulo: "Nuevo recinto", glifo: "plus", alto: 52) { creando = true }
                        .frame(width: 220)
                }
            }
            .padding(.horizontal, V4Espacio.margen)
            .padding(.top, V4Espacio.s2)
            .padding(.bottom, V4Espacio.s3)

            HStack(alignment: .top, spacing: V4Espacio.s5) {
                ScrollView {
                    VStack(spacing: V4Espacio.s3) { cuerpo(servicio, dosPaneles: true) }
                        .padding(.bottom, V4Espacio.s8)
                }
                .frame(width: 400)
                .refreshable { await modelo.cargar(servicio, usuario: usuario) }
                if let actual {
                    V4RecPanelDeFicha(
                        recinto: actual, servicio: servicio, modelo: editor(actual, servicio), puedeBloquear: puedeIA,
                        acciones: acciones(actual))
                        .id(actual.id)
                        .frame(maxWidth: .infinity)
                } else {
                    Spacer(minLength: 0)
                }
            }
            .padding(.horizontal, V4Espacio.margen)
        }
        .task(id: "lista") { await modelo.cargar(servicio, usuario: usuario) }
        .sheet(isPresented: $creando) { hojaNuevo(servicio) }
    }

    // MARK: Cuerpo de la lista

    @ViewBuilder private func cuerpo(_ servicio: RecintosServicio, dosPaneles: Bool) -> some View {
        switch modelo.estado {
        case .inicial, .cargando:
            VStack(spacing: V4Espacio.s3) {
                ForEach(0..<3, id: \.self) { (_: Int) in
                    RoundedRectangle(cornerRadius: V4Radio.xl, style: .continuous)
                        .fill(piel.v4.bg2)
                        .frame(height: 132)
                        .accessibilityHidden(true)
                }
                Text("Buscando tus recintos…").font(V4Rol.etiqueta.font).foregroundStyle(piel.v4.tx3)
            }
        case .fallo(let mensaje, let sinSenal):
            if modelo.sinPermiso {
                V4AdminMensaje(
                    glifo: "lock", titulo: "Tu cuenta no puede ver los recintos",
                    detalle: "Pídele a quien administra la cuenta que te dé acceso.", tono: .aviso)
            } else {
                V4AdminMensaje(
                    glifo: sinSenal ? "wifi-slash" : "warning", titulo: sinSenal ? "Sin señal" : "No se pudieron abrir los recintos",
                    detalle: mensaje, tono: .aviso, accionTitulo: "Reintentar", accion: { recargar(servicio) })
            }
        case .listo(let lista):
            if lista.isEmpty {
                let accionCrear: (() -> Void)? = puedeIA ? { creando = true } : nil
                V4AdminMensaje(
                    glifo: "buildings", titulo: "Todavía no hay recintos",
                    detalle: "Crea un recinto y arma su mapa con una plantilla, una descripción o la foto de un plano.",
                    accionTitulo: puedeIA ? "Crear recinto" : nil, accion: accionCrear)
            } else {
                if let aviso = modelo.aviso {
                    avisoDeLista(aviso)
                }
                ForEach(lista) { (r: RecintoResumen) in
                    if dosPaneles {
                        Button { elegido = r.id } label: {
                            V4RecFila(
                                recinto: r, servicio: servicio, sinGuardar: abiertos.existente(r.id)?.sucio ?? false,
                                atenuada: modelo.aviso != nil, elegida: r.id == (elegido ?? lista.first?.id),
                                total: abiertos.existente(r.id)?.docActual?.totalLugares)
                        }
                        .buttonStyle(V4EstiloPulsado(hundimiento: 0.98))
                    } else {
                        NavigationLink(value: destinoDeLaFila(r)) {
                            V4RecFila(
                                recinto: r, servicio: servicio, sinGuardar: abiertos.existente(r.id)?.sucio ?? false,
                                atenuada: modelo.aviso != nil, elegida: false,
                                total: abiertos.existente(r.id)?.docActual?.totalLugares)
                        }
                        .buttonStyle(V4EstiloPulsado(hundimiento: 0.98))
                    }
                }
            }
        }
    }

    @ViewBuilder private func avisoDeLista(_ aviso: String) -> some View {
        if modelo.sinSenal {
            V4AdminAvisoCaja(
                lineas: ["Lo que ya viste sigue aquí. Cuando vuelva la señal, intenta otra vez."], tono: .aviso,
                titulo: "Sin señal. Revisa tu conexión e inténtalo de nuevo.")
        } else {
            V4AdminAvisoCaja(lineas: [aviso], tono: .aviso, titulo: "No se pudo actualizar la lista")
        }
    }
}

// MARK: Fila

/// Un recinto en la lista: su silueta, su nombre, dónde está, cuántos lugares y el estado de su mapa.
struct V4RecFila: View {
    @Environment(\.piel) private var piel
    let recinto: RecintoResumen
    let servicio: RecintosServicio
    var sinGuardar = false
    var atenuada = false
    var elegida = false
    /// El total del mapa ya abierto (si lo hay): manda sobre el aforo que guardó el servidor.
    var total: Int? = nil

    var body: some View {
        let c: V4Colores = piel.v4
        HStack(spacing: V4Espacio.s4) {
            // Con letra grande la silueta va arriba: a un lado, la tarjeta se salía del margen.
            V4FilaAdaptable(espacio: V4Espacio.s4) {
                V4RecMiniatura(recinto: recinto, servicio: servicio)
                VStack(alignment: .leading, spacing: V4Espacio.s1) {
                    Text(recinto.nombre)
                        .font(V4Rol.seccion.font)
                        .foregroundStyle(c.tx)
                        .lineLimit(2)
                        .multilineTextAlignment(.leading)
                    V4Renglones(V4RecLogica.detalle(recinto, total: total).components(separatedBy: " · "))
                        .font(V4Rol.cuerpo.font)
                        .foregroundStyle(c.tx2)
                    HStack(spacing: V4Espacio.s2) {
                        V4RecChipEstado(estado: recinto.estado, version: recinto.version)
                        if sinGuardar {
                            Text("Sin guardar").font(V4Rol.etiqueta.font).foregroundStyle(c.warn)
                        }
                    }
                    .padding(.top, V4Espacio.s1)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            V4Glifo("caret-right", .regular, tam: 20).foregroundStyle(c.tx3).accessibilityHidden(true)
        }
        .padding(V4Espacio.s4)
        .frame(maxWidth: .infinity, minHeight: 116, alignment: .leading)
        .background {
            RoundedRectangle(cornerRadius: V4Radio.xl, style: .continuous)
                .fill(elegida ? (c.oscuro ? V4Oro.c300.opacity(0.16) : V4Oro.c50) : c.card)
                .v4Sombra(1, radio: V4Radio.xl, c)
        }
        .overlay {
            RoundedRectangle(cornerRadius: V4Radio.xl, style: .continuous).stroke(elegida ? V4Oro.c500 : Color.clear, lineWidth: 2)
        }
        .opacity(atenuada ? 0.62 : 1)
        .contentShape(RoundedRectangle(cornerRadius: V4Radio.xl, style: .continuous))
        .accessibilityElement(children: .combine)
        .accessibilityHint("Abre el recinto")
        .accessibilityAddTraits(elegida ? .isSelected : [])
    }
}

// MARK: Recinto nuevo

struct V4AdminRecintoNuevo: View {
    @Environment(\.dismiss) private var cerrar
    let servicio: RecintosServicio
    let alCrear: (RecintoResumen) -> Void

    @State private var borrador = RecintoBorrador()
    @State private var enviando = false
    @State private var error: String?
    @State private var noDisponible = false

    var body: some View {
        V4AdminHoja(titulo: "Recinto nuevo", subtitulo: "Primero el lugar; el mapa lo armas después.") {
            V4AdminCampoTexto(titulo: "Nombre", texto: $borrador.nombre, marcador: "Auditorio, arena, teatro…", mayusculas: .words)
            V4AdminCampoTexto(titulo: "Dirección", texto: $borrador.direccion, marcador: "Calle y número", mayusculas: .words)
            V4AdminCampoTexto(titulo: "Ciudad", texto: $borrador.ciudad, marcador: "Puebla", mayusculas: .words)
            V4AdminCampoTexto(titulo: "Estado", texto: $borrador.estado, marcador: "Puebla", mayusculas: .words)
            V4AdminCampoTexto(
                titulo: "Aforo aproximado (opcional)", texto: $borrador.aforo, marcador: "1200",
                ayuda: "Cuántas personas caben. El mapa define los lugares después.", teclado: .numberPad)
            if let error {
                V4AdminAvisoCaja(lineas: [error], tono: noDisponible ? .aviso : .malo)
            }
        }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            V4AdminPieDeHoja {
                V4AdminBotonConGlifo(titulo: "Crear recinto", glifo: "plus", cargando: enviando) { Task { await crear() } }
                    .disabled(!borrador.valido || enviando)
            }
        }
    }

    private func crear() async {
        enviando = true
        error = nil
        defer { enviando = false }
        do {
            let nuevo = try await servicio.crearRecinto(borrador)
            alCrear(nuevo)
            cerrar()
        } catch {
            if esCancelacion(error) { return }
            noDisponible = (error as? ApiError)?.razon == "CREAR_RECINTO_NO_DISPONIBLE"
            self.error = mensajeDe(error)
        }
    }
}

// MARK: Ficha

/// La ficha como pantalla (teléfono): botón de regreso, nombre del recinto y su contenido.
struct V4AdminRecintoFicha: View {
    @Environment(\.dismiss) private var cerrar
    let recinto: RecintoResumen
    let servicio: RecintosServicio
    @Bindable var modelo: RecintoEditorModelo
    let puedeBloquear: Bool
    let acciones: V4RecAcciones

    var body: some View {
        V4AdminCrearMarco(
            titulo: recinto.nombre, subtitulo: recinto.lugar.isEmpty ? nil : recinto.lugar, alAtras: { cerrar() }
        ) { (ancho: Bool) in
            V4RecFichaContenido(
                recinto: recinto, servicio: servicio, modelo: modelo, puedeBloquear: puedeBloquear, acciones: acciones,
                columnas: ancho, conChips: true)
        }
        .toolbar(.hidden, for: .navigationBar)
        .task { if case .inicial = modelo.carga { await modelo.cargar() } }
    }
}

/// La ficha dentro de la pantalla de dos paneles: el nombre a la izquierda y los chips a la derecha, sin botón de regreso.
struct V4RecPanelDeFicha: View {
    @Environment(\.piel) private var piel
    let recinto: RecintoResumen
    let servicio: RecintosServicio
    @Bindable var modelo: RecintoEditorModelo
    let puedeBloquear: Bool
    let acciones: V4RecAcciones

    var body: some View {
        let c: V4Colores = piel.v4
        ScrollView {
            VStack(alignment: .leading, spacing: V4Espacio.s4) {
                HStack(alignment: .lastTextBaseline, spacing: V4Espacio.s3) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(recinto.nombre).v4(.titulo).foregroundStyle(c.tx).accessibilityAddTraits(.isHeader)
                        if !recinto.lugar.isEmpty {
                            Text(recinto.lugar).font(V4Rol.cuerpo.font).foregroundStyle(c.tx2)
                        }
                    }
                    Spacer(minLength: 0)
                    V4RecChipsDeEstado(recinto: recinto, modelo: modelo)
                }
                V4RecFichaContenido(
                    recinto: recinto, servicio: servicio, modelo: modelo, puedeBloquear: puedeBloquear, acciones: acciones,
                    columnas: true, conChips: false)
            }
            .padding(.bottom, V4Espacio.s8)
        }
        .task { if case .inicial = modelo.carga { await modelo.cargar() } }
    }
}

/// «● Publicado · v3» y «● Ventas activas».
struct V4RecChipsDeEstado: View {
    let recinto: RecintoResumen
    var modelo: RecintoEditorModelo

    var body: some View {
        HStack(spacing: V4Espacio.s2) {
            V4RecChipEstado(estado: modelo.estado, version: modelo.flujo?.version ?? recinto.version)
            if V4RecLogica.ventasActivas(modelo.flujo) {
                V4AdminChipConPunto(texto: "Ventas activas", tono: .neutro)
            }
        }
    }
}

/// Lo de la ficha: el mapa, «Ver plano» y «Ver en 3D», los pisos y los eventos que usan el recinto.
struct V4RecFichaContenido: View {
    @Environment(\.piel) private var piel
    let recinto: RecintoResumen
    let servicio: RecintosServicio
    @Bindable var modelo: RecintoEditorModelo
    let puedeBloquear: Bool
    let acciones: V4RecAcciones
    let columnas: Bool
    let conChips: Bool

    @State private var eventos: EstadoCarga<[EventoDelRecinto]> = .inicial
    @State private var ver3D = false

    var body: some View {
        VStack(alignment: .leading, spacing: V4Espacio.s4) {
            if conChips {
                V4RecChipsDeEstado(recinto: recinto, modelo: modelo)
            }
            switch modelo.carga {
            case .inicial, .cargando:
                RoundedRectangle(cornerRadius: V4Radio.xl, style: .continuous)
                    .fill(piel.v4.bg2)
                    .frame(height: columnas ? 380 : 330)
                    .overlay(ProgressView())
                    .accessibilityLabel("Abriendo el mapa")
            case .fallo(let mensaje, let sinSenal):
                V4AdminMensaje(
                    glifo: sinSenal ? "wifi-slash" : "warning", titulo: sinSenal ? "Sin señal" : "No se pudo abrir el mapa",
                    detalle: mensaje, tono: .aviso, accionTitulo: "Reintentar", accion: { Task { await modelo.cargar() } })
            case .listo(let hayMapa):
                if hayMapa, let doc = modelo.docVisible {
                    mapa(doc)
                    botones
                    cuadros(doc)
                } else {
                    sinMapa
                }
            }
            eventosAqui
        }
        .task(id: recinto.id) { await cargarEventos() }
        .fullScreenCover(isPresented: $ver3D) {
            if let mapa = modelo.docVisible {
                Recinto3DHoja(
                    nombre: recinto.nombre, doc: mapa,
                    origen: modelo.propuesta != nil ? .propuesta : (modelo.sucio ? .sinGuardar : .guardado))
                    .pielRecintos()
            }
        }
    }

    // MARK: Mapa y botones

    private func mapa(_ doc: MapaDoc) -> some View {
        V4RecMarcoDeMapa {
            RecintoLienzoView(
                doc: doc, revision: modelo.revision, claveEncuadre: modelo.encuadre, seleccion: nil, enPropuesta: false,
                alTocar: { (_: String?) in }, estiloV4: true, sinLetreros: true)
                .padding(V4Espacio.s2)
                .allowsHitTesting(false)
        }
        .frame(height: columnas ? 380 : 330)
        .contentShape(Rectangle())
        .onTapGesture { acciones.plano() }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Mapa de \(recinto.nombre): \(doc.secciones.count) zonas, \(V4RecLogica.totalTexto(doc))")
        .accessibilityHint("Abre el plano")
        .accessibilityAddTraits(.isButton)
    }

    @ViewBuilder private var botones: some View {
        VStack(spacing: V4Espacio.s3) {
            HStack(spacing: V4Espacio.s3) {
                V4AdminBotonConGlifo(titulo: "Ver plano", glifo: "map-trifold") { acciones.plano() }
                V4AdminBotonConGlifo(titulo: "Ver en 3D", glifo: "cube", estilo: .secundario, etiqueta: "Ver el recinto en 3D") { abrir3D() }
                if columnas && puedeBloquear {
                    V4AdminBotonConGlifo(titulo: "Bloquear lugares", glifo: "prohibit", estilo: .secundario) { acciones.bloquear(nil) }
                }
            }
            if !columnas && puedeBloquear {
                V4AdminBotonConGlifo(titulo: "Bloquear lugares", glifo: "prohibit", estilo: .tonal, alto: 52) { acciones.bloquear(nil) }
            }
        }
    }

    private func abrir3D() {
        guard let mapa = modelo.docVisible, !mapa.secciones.isEmpty else { return }
        ver3D = true
    }

    private var sinMapa: some View {
        V4AdminCrearTarjeta(titulo: "Todavía no tiene mapa", subtitulo: "Elige cómo armarlo: después lo ajustas con la IA.") {
            V4AdminBotonConGlifo(titulo: "Crear el mapa", glifo: "sparkle", peso: .relleno) { acciones.crear() }
        }
    }

    // MARK: Pisos y eventos

    @ViewBuilder private func cuadros(_ doc: MapaDoc) -> some View {
        let pisos: [V4RecPiso] = V4RecLogica.pisos(doc)
        let tarjetaDePisos: some View = V4AdminCrearTarjeta(
            titulo: pisos.isEmpty ? "Zonas" : "Pisos", subtitulo: V4RecLogica.totalTexto(doc)
        ) {
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 104), spacing: V4Espacio.s2)], spacing: V4Espacio.s2) {
                if pisos.isEmpty {
                    ForEach(doc.secciones.prefix(6)) { (z: SeccionDoc) in
                        if z.conButacas {
                            cifra(z.nombre, MotorMapa.numero(z.lugares))
                        } else if let c = z.capacidad, c > 0 {
                            cifra("\(z.nombre) · de pie", MotorMapa.numero(c))
                        } else {
                            // De pie y sin aforo en el servidor: sin número, nunca un 0 inventado.
                            cifra(z.nombre, "De pie")
                        }
                    }
                } else {
                    ForEach(pisos) { (p: V4RecPiso) in cifra(p.nombre, MotorMapa.numero(p.lugares)) }
                }
            }
        }
        if columnas {
            HStack(alignment: .top, spacing: V4Espacio.s4) {
                tarjetaDePisos.frame(maxWidth: .infinity)
                tarjetaDeEventos.frame(maxWidth: .infinity)
            }
        } else {
            tarjetaDePisos
        }
    }

    private func cifra(_ nombre: String, _ valor: String) -> some View {
        let c: V4Colores = piel.v4
        return VStack(alignment: .leading, spacing: 2) {
            Text(nombre).font(V4Rol.etiqueta.font).foregroundStyle(c.tx2).lineLimit(1)
            Text(valor).v4(.cifraM).foregroundStyle(c.tx).lineLimit(1).minimumScaleFactor(0.7)
        }
        .padding(V4Espacio.s3)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(RoundedRectangle(cornerRadius: V4Radio.md, style: .continuous).fill(c.bg2))
        .accessibilityElement(children: .combine)
    }

    /// En una columna, «Eventos aquí» va suelto debajo; en dos, junto a los pisos (dentro de `cuadros`) cuando hay mapa.
    @ViewBuilder private var eventosAqui: some View {
        if !columnas || modelo.docVisible == nil { tarjetaDeEventos }
    }

    private var tarjetaDeEventos: some View {
        let c: V4Colores = piel.v4
        return V4AdminCrearTarjeta(titulo: "Eventos aquí") {
            switch eventos {
            case .inicial, .cargando:
                ProgressView().frame(maxWidth: .infinity, minHeight: 60)
            case .fallo:
                HStack {
                    Text("No se pudieron leer los eventos.").font(V4Rol.cuerpo.font).foregroundStyle(c.tx2)
                    Spacer(minLength: 0)
                    V4AdminBotonTexto(titulo: "Reintentar") { Task { await cargarEventos() } }
                }
            case .listo(let lista):
                if lista.isEmpty {
                    Text("Todavía no hay eventos en este recinto.").font(V4Rol.cuerpo.font).foregroundStyle(c.tx2)
                } else {
                    VStack(spacing: 0) {
                        ForEach(Array(lista.enumerated()), id: \.element.id) { (par: (offset: Int, element: EventoDelRecinto)) in
                            if par.offset > 0 { Rectangle().fill(c.line).frame(height: 1) }
                            filaDeEvento(par.element)
                        }
                    }
                }
            }
        }
    }

    private func filaDeEvento(_ e: EventoDelRecinto) -> some View {
        let c: V4Colores = piel.v4
        let contenido: some View = HStack(spacing: V4Espacio.s3) {
            V4AdminCartel(arte: e.arte, imagen: e.imagen, iso: e.fecha, ancho: 52, radio: 14, conFecha: false)
            VStack(alignment: .leading, spacing: 2) {
                Text(e.titulo.isEmpty ? "Evento sin título" : e.titulo)
                    .font(V4Rol.fuerte.font).foregroundStyle(c.tx).lineLimit(2).multilineTextAlignment(.leading)
                Text(V4RecLogica.fechaCorta(e.fecha)).font(V4Rol.cuerpo.font).foregroundStyle(c.tx2)
            }
            Spacer(minLength: 0)
            if puedeBloquear { V4Glifo("caret-right", .regular, tam: 18).foregroundStyle(c.tx3).accessibilityHidden(true) }
        }
        .padding(.vertical, V4Espacio.s3)
        .frame(maxWidth: .infinity, minHeight: 64, alignment: .leading)
        .contentShape(Rectangle())
        return Group {
            if puedeBloquear {
                Button { acciones.bloquear(e.id) } label: { contenido }
                    .buttonStyle(.plain)
                    .accessibilityHint("Bloquear lugares de este evento")
            } else {
                contenido.accessibilityElement(children: .combine)
            }
        }
    }

    private func cargarEventos() async {
        eventos = .cargando
        do {
            eventos = .listo(try await servicio.eventos(delRecinto: recinto.id))
        } catch {
            if esCancelacion(error) { return }
            eventos = EstadoCarga<[EventoDelRecinto]>.desde(error)
        }
    }
}
