import Observation
import SwiftUI

// Recintos y mapas (admin y súper admin; el promotor solo ve y ajusta). Se abre desde el perfil del admin con
// `RecintosRaizView()`: trae su propia navegación, así que se presenta en una hoja a pantalla completa (ver
// `datos/capataz/boletera-app/2026-12-20-mapas-3d/INTEGRAR-RECINTOS-IOS.md`).
//
// Lista de recintos → un recinto: el mapa en 2D, edición directa de una zona, chat con la IA, flujo de publicación.

/// Lo que se le pasa al «Ver en 3D»: recibe el id y el nombre del recinto y devuelve el visor. Otro agente construye el visor
/// (`UI/Visor3D`); mientras no lo conecten, el botón avisa que llega pronto.
typealias ConstructorVista3DRecinto = (_ recintoId: String, _ nombre: String) -> AnyView

/// Quién puede qué (igual que el API): ver y ajustar el mapa, o además usar la IA y el flujo de publicación.
enum PermisosRecintos {
    static func puedeVer(rol: String?) -> Bool {
        ["ADMIN", "SUPER_ADMIN", "VENUE_MANAGER", "PROMOTER"].contains(rol ?? "")
    }

    static func puedeUsarIA(rol: String?) -> Bool {
        ["ADMIN", "SUPER_ADMIN", "VENUE_MANAGER"].contains(rol ?? "")
    }
}

// MARK: Piel

/// Sistema v2 (Noche o Marfil según el teléfono), igual que el resto del admin. No depende de `UI/Admin`.
private struct PielRecintos: ViewModifier {
    @Environment(\.colorScheme) private var esquema

    func body(content: Content) -> some View {
        let piel: Piel = esquema == .dark ? Pieles.comprador : Pieles.compradorMarfil
        content
            .environment(\.piel, piel)
            .tint(piel.acento)
            .background(piel.fondo.ignoresSafeArea())
    }
}

extension View {
    func pielRecintos() -> some View { modifier(PielRecintos()) }
}

// MARK: Raíz

struct RecintosRaizView: View {
    /// El visor 3D del recinto (lo conecta quien construye `UI/Visor3D`). `nil` = el botón avisa que llega pronto.
    var vista3D: ConstructorVista3DRecinto? = nil

    var body: some View {
        RecintosListaContenido(vista3D: vista3D).pielRecintos()
    }
}

/// El contenido va un nivel abajo para leer ya la piel de recintos (Noche o Marfil) y no la de quien lo presenta.
private struct RecintosListaContenido: View {
    @Environment(\.api) private var api
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    @Environment(SessionStore.self) private var sesion

    let vista3D: ConstructorVista3DRecinto?

    @State private var servicio: RecintosServicio?
    @State private var modelo = RecintosListaModelo()
    @State private var abiertos = AlmacenEditores()
    @State private var creando = false
    @State private var ruta = NavigationPath()

    private var rol: String? { sesion.usuario?.role }

    var body: some View {
        NavigationStack(path: $ruta) {
            Group {
                if !PermisosRecintos.puedeVer(rol: rol) {
                    sinPermiso
                } else if let servicio {
                    lista(servicio)
                } else {
                    EstadoCargandoView(texto: "Abriendo recintos…")
                }
            }
            .background(piel.fondo.ignoresSafeArea())
            .toolbar(.hidden, for: .navigationBar)
            .navigationDestination(for: RecintoResumen.self) { (recinto: RecintoResumen) in
                if let servicio {
                    RecintoDetalleView(
                        recinto: recinto, servicio: servicio,
                        modelo: abiertos.editor(para: recinto, servicio: servicio, puedeUsarIA: PermisosRecintos.puedeUsarIA(rol: rol)),
                        vista3D: vista3D, alCambiar: { (nuevo: RecintoResumen) in modelo.reemplazar(nuevo) })
                }
            }
        }
        .task {
            if servicio == nil { servicio = RecintosServicio(red: RecintosRed.de(api)) }
        }
    }

    private var sinPermiso: some View {
        VStack(spacing: 0) {
            TopBarBT(titulo: "Recintos y mapas", alAtras: { cerrar() })
            Spacer(minLength: 0)
            EstadoVacioView(
                icono: "ph_lock", titulo: "Tu cuenta no puede ver los recintos",
                detalle: "Los recintos y sus mapas los maneja quien administra la cuenta. Pídele que te dé acceso.",
                color: piel.bt.text2)
            Spacer(minLength: 0)
        }
    }

    @ViewBuilder private func lista(_ servicio: RecintosServicio) -> some View {
        VStack(spacing: 0) {
            TopBarBT(
                titulo: "Recintos y mapas", subtitulo: subtitulo, alAtras: { cerrar() },
                acciones: PermisosRecintos.puedeUsarIA(rol: rol)
                    ? [AccionBarra(etiqueta: "Nuevo recinto", icono: "ph_plus", accion: { creando = true })] : [])
            ScrollView {
                VStack(spacing: Esp.m) {
                    cuerpo(servicio)
                }
                .padding(.horizontal, Esp.margen)
                .padding(.top, Esp.m)
                .padding(.bottom, Esp.xl)
                .frame(maxWidth: 720)
                .frame(maxWidth: .infinity)
            }
            .refreshable { await modelo.cargar(servicio) }
        }
        .task(id: "lista") { await modelo.cargar(servicio) }
        .sheet(isPresented: $creando) {
            RecintoNuevoHoja(servicio: servicio) { (nuevo: RecintoResumen) in
                modelo.agregar(nuevo)
                // Recién creado: lo natural es armar su mapa. Se entra a él cuando la hoja ya cerró.
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { ruta.append(nuevo) }
            }
        }
    }

    private var subtitulo: String? {
        guard let lista = modelo.estado.valor else { return nil }
        return lista.count == 1 ? "1 recinto" : "\(lista.count) recintos"
    }

    @ViewBuilder private func cuerpo(_ servicio: RecintosServicio) -> some View {
        switch modelo.estado {
        case .inicial, .cargando:
            VStack(spacing: Esp.m) {
                ForEach(0..<3, id: \.self) { (_: Int) in
                    RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous)
                        .fill(piel.bt.surface2)
                        .frame(height: 96)
                        .accessibilityHidden(true)
                }
                Text("Buscando tus recintos…")
                    .btRol(BtLetra.callout)
                    .foregroundStyle(piel.bt.text2)
            }
        case .fallo(let mensaje, let sinSenal):
            if modelo.sinPermiso {
                EstadoVacioView(
                    icono: "ph_lock", titulo: "Tu cuenta no puede ver los recintos",
                    detalle: "Pídele a quien administra la cuenta que te dé acceso.", color: piel.bt.text2)
            } else {
                EstadoErrorView(mensaje: mensaje, sinSenal: sinSenal) { Task { await modelo.cargar(servicio) } }
            }
        case .listo(let lista):
            if lista.isEmpty {
                let puedeCrear = PermisosRecintos.puedeUsarIA(rol: rol)
                let accionCrear: (() -> Void)? = puedeCrear ? { creando = true } : nil
                EstadoVacioView(
                    icono: "ph_buildings", titulo: "Todavía no hay recintos",
                    detalle: "Crea un recinto y arma su mapa con una plantilla, una descripción o la foto de un plano.",
                    accionTitulo: puedeCrear ? "Crear recinto" : nil, accion: accionCrear)
            } else {
                if let aviso = modelo.aviso {
                    BannerAviso(texto: aviso, tipo: .aviso)
                }
                ForEach(lista) { (r: RecintoResumen) in
                    NavigationLink(value: r) {
                        FilaRecintoView(recinto: r, servicio: servicio, sinGuardar: abiertos.existente(r.id)?.sucio ?? false)
                    }
                    .buttonStyle(EstiloPresionado())
                }
            }
        }
    }
}

// MARK: Modelo de la lista

@MainActor
@Observable
final class RecintosListaModelo {
    private(set) var estado: EstadoCarga<[RecintoResumen]> = .inicial
    private(set) var sinPermiso = false
    private(set) var aviso: String?

    func cargar(_ servicio: RecintosServicio) async {
        if case .listo = estado {} else { estado = .cargando }
        do {
            let lista = try await servicio.listar()
            estado = .listo(lista)
            sinPermiso = false
            aviso = nil
        } catch {
            if esCancelacion(error) { return }
            if let anterior = estado.valor {
                // Ya había una lista: se conserva y se avisa, en vez de taparla con un error.
                estado = .listo(anterior)
                aviso = "No se pudo actualizar: \(mensajeDe(error))"
                return
            }
            sinPermiso = (error as? ApiError)?.esSinPermiso ?? false
            estado = EstadoCarga<[RecintoResumen]>.desde(error)
        }
    }

    func agregar(_ nuevo: RecintoResumen) {
        var lista = estado.valor ?? []
        lista.removeAll { (r: RecintoResumen) -> Bool in r.id == nuevo.id }
        lista.append(nuevo)
        lista.sort { (a: RecintoResumen, b: RecintoResumen) -> Bool in a.nombre.localizedCaseInsensitiveCompare(b.nombre) == .orderedAscending }
        estado = .listo(lista)
    }

    /// El estado del mapa cambió dentro del recinto (guardó, publicó…): la tarjeta lo refleja sin recargar todo.
    func reemplazar(_ r: RecintoResumen) {
        guard var lista = estado.valor, let i = lista.firstIndex(where: { (x: RecintoResumen) -> Bool in x.id == r.id }) else { return }
        lista[i] = r
        estado = .listo(lista)
    }
}

// MARK: Fila

struct EtiquetaEstadoMapa: View {
    @Environment(\.piel) private var piel
    let estado: EstadoMapaRecinto

    private var color: Color {
        let c = piel.bt
        switch estado {
        case .publicado: return c.success
        case .revision: return c.warn
        case .borrador: return c.info
        case .archivo, .sinMapa: return c.text2
        }
    }

    private var fondo: Color {
        let c = piel.bt
        switch estado {
        case .publicado: return c.successWash
        case .revision: return c.warnWash
        case .borrador: return c.infoWash
        case .archivo, .sinMapa: return c.surface3
        }
    }

    var body: some View {
        HStack(spacing: Esp.mini) {
            Circle().fill(color).frame(width: 6, height: 6)
            Text(estado.titulo)
                .font(BtFuente.captionSemibold)
        }
        .foregroundStyle(color)
        .padding(.horizontal, Esp.s)
        .frame(minHeight: 24)
        .background(fondo, in: Capsule())
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Mapa: \(estado.titulo)")
    }
}

struct FilaRecintoView: View {
    @Environment(\.piel) private var piel
    let recinto: RecintoResumen
    let servicio: RecintosServicio
    var sinGuardar = false

    var body: some View {
        HStack(spacing: Esp.m) {
            MiniaturaRecintoView(recinto: recinto, servicio: servicio)
            VStack(alignment: .leading, spacing: Esp.mini) {
                Text(recinto.nombre)
                    .btRol(BtLetra.bodyStrong)
                    .foregroundStyle(piel.bt.text1)
                    .lineLimit(2)
                Text(detalle)
                    .btRol(BtLetra.callout)
                    .foregroundStyle(piel.bt.text2)
                    .lineLimit(2)
                HStack(spacing: Esp.s) {
                    EtiquetaEstadoMapa(estado: recinto.estado)
                    if sinGuardar {
                        Text("Sin guardar")
                            .font(BtFuente.captionSemibold)
                            .foregroundStyle(piel.bt.warn)
                    }
                }
                .padding(.top, 2)
            }
            Spacer(minLength: 0)
            IconoBT("ph_caret_right", tam: 18)
                .foregroundStyle(piel.bt.text3)
        }
        .padding(Esp.m)
        .frame(maxWidth: .infinity, minHeight: 96, alignment: .leading)
        .background(piel.bt.surface1, in: RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous).stroke(piel.bt.hairline, lineWidth: 1))
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
        .accessibilityHint("Abre el mapa del recinto")
    }

    private var detalle: String {
        var partes: [String] = []
        if !recinto.lugar.isEmpty { partes.append(recinto.lugar) }
        if recinto.capacidad > 0 { partes.append("\(MotorMapa.numero(recinto.capacidad)) lugares") }
        else if !recinto.tieneMapa { partes.append("Sin mapa todavía") }
        return partes.joined(separator: " · ")
    }
}

/// La silueta del mapa. Se pide solo cuando la fila se ve y se guarda en el disco; mientras tanto, un lugar con el ícono.
struct MiniaturaRecintoView: View {
    @Environment(\.piel) private var piel
    let recinto: RecintoResumen
    let servicio: RecintosServicio
    @State private var imagen: UIImage?

    var body: some View {
        ZStack {
            RoundedRectangle(cornerRadius: BtRadio.sm, style: .continuous).fill(piel.bt.surface3)
            if let imagen {
                Image(uiImage: imagen)
                    .resizable()
                    .scaledToFill()
                    .clipShape(RoundedRectangle(cornerRadius: BtRadio.sm, style: .continuous))
            } else {
                IconoBT(recinto.tieneMapa ? "ph_map_trifold" : "ph_buildings", tam: 28)
                    .foregroundStyle(piel.bt.text3)
            }
        }
        .frame(width: 88, height: 64)
        .clipShape(RoundedRectangle(cornerRadius: BtRadio.sm, style: .continuous))
        .accessibilityHidden(true)
        .task(id: MiniaturasMapa.clave(recinto) ?? "sin-mapa") {
            guard recinto.tieneMapa else { return }
            imagen = await MiniaturasMapa.compartida.imagen(para: recinto, servicio: servicio)
        }
    }
}

// MARK: Marco de las hojas

/// La hoja de las acciones de recintos: título, botón de cerrar de 48 pt, contenido que se desplaza y un pie fijo con la acción.
struct RecintoHojaMarco<Contenido: View, Pie: View>: View {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar

    let titulo: String
    let subtitulo: String?
    let contenido: Contenido
    let pie: Pie

    init(titulo: String, subtitulo: String? = nil, @ViewBuilder contenido: () -> Contenido, @ViewBuilder pie: () -> Pie) {
        self.titulo = titulo
        self.subtitulo = subtitulo
        self.contenido = contenido()
        self.pie = pie()
    }

    var body: some View {
        VStack(spacing: 0) {
            HStack(alignment: .top, spacing: Esp.m) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(titulo)
                        .btRol(BtLetra.headline)
                        .foregroundStyle(piel.bt.text1)
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityAddTraits(.isHeader)
                    if let subtitulo {
                        Text(subtitulo).btRol(BtLetra.callout).foregroundStyle(piel.bt.text2)
                    }
                }
                Spacer(minLength: 0)
                Button { cerrar() } label: {
                    IconoBT("ph_x", tam: 22)
                        .foregroundStyle(piel.bt.text1)
                        .frame(width: Alto.toque, height: Alto.toque)
                        .background(piel.bt.surface3, in: Circle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Cerrar")
            }
            .padding(.horizontal, Esp.margen)
            .padding(.top, Esp.m)
            .padding(.bottom, Esp.s)

            ScrollView {
                VStack(alignment: .leading, spacing: Esp.m) { contenido }
                    .padding(.horizontal, Esp.margen)
                    .padding(.vertical, Esp.s)
                    .frame(maxWidth: 640)
                    .frame(maxWidth: .infinity)
            }
            .scrollDismissesKeyboard(.interactively)

            if Pie.self != EmptyView.self {
                VStack(spacing: Esp.s) { pie }
                    .padding(.horizontal, Esp.margen)
                    .padding(.top, Esp.s)
                    .padding(.bottom, Esp.m)
                    .frame(maxWidth: 640)
                    .frame(maxWidth: .infinity)
                    .background(piel.bt.canvas.opacity(0.96))
            }
        }
        .background(piel.fondo.ignoresSafeArea())
    }
}

extension RecintoHojaMarco where Pie == EmptyView {
    init(titulo: String, subtitulo: String? = nil, @ViewBuilder contenido: () -> Contenido) {
        self.titulo = titulo
        self.subtitulo = subtitulo
        self.contenido = contenido()
        self.pie = EmptyView()
    }
}

// MARK: Recinto nuevo

struct RecintoNuevoHoja: View {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    let servicio: RecintosServicio
    let alCrear: (RecintoResumen) -> Void

    @State private var borrador = RecintoBorrador()
    @State private var enviando = false
    @State private var error: String?
    @State private var noDisponible = false

    var body: some View {
        RecintoHojaMarco(titulo: "Recinto nuevo", subtitulo: "Primero el lugar; el mapa lo armas después.") {
            CampoBT(titulo: "Nombre", texto: $borrador.nombre, marcador: "Auditorio, arena, teatro…", mayusculas: .words)
            CampoBT(titulo: "Dirección", texto: $borrador.direccion, marcador: "Calle y número", contenido: .fullStreetAddress, mayusculas: .words)
            CampoBT(titulo: "Ciudad", texto: $borrador.ciudad, marcador: "Puebla", contenido: .addressCity, mayusculas: .words)
            CampoBT(titulo: "Estado", texto: $borrador.estado, marcador: "Puebla", contenido: .addressState, mayusculas: .words)
            CampoBT(
                titulo: "Aforo aproximado (opcional)", texto: $borrador.aforo, marcador: "1200", teclado: .numberPad, corregir: false,
                ayuda: "Cuántas personas caben. El mapa define los lugares después.")
            if let error {
                BannerAviso(texto: error, tipo: noDisponible ? .aviso : .error)
            }
        } pie: {
            BotonBT(titulo: "Crear recinto", cargando: enviando) { Task { await crear() } }
                .disabled(!borrador.valido || enviando)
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
