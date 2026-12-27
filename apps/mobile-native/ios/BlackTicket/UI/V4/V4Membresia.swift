import SwiftUI
import UIKit

// Membresía, sistema v4: la tarjeta negra, los planes, lo que trae el elegido y cómo se paga. En teléfono son dos pasos (elegir y pagar) con
// el botón fijo abajo; en iPad todo cabe en dos paneles. Gemela de `ui/v4/V4Membresia.kt` (Android).

@MainActor
struct V4MembresiaView: View {
    @Environment(\.piel) private var piel
    @Environment(SessionStore.self) private var sesion
    @Environment(\.medidasComprador) private var medidas
    @Environment(\.dismiss) private var cerrar

    @State private var modelo = MembresiaModelo()
    /// Segundo paso del teléfono: elegir cómo pagar.
    @State private var pagando = false

    private var disposicion: DisposicionAbonos { Abonos.disposicion(ancho: medidas.ancho, alto: medidas.alto) }
    /// En dos paneles el método ya está a la vista: no hay segundo paso.
    private var enPago: Bool { pagando && modelo.sePuedePagar && disposicion != .dosPaneles }

    var body: some View {
        principal
            .background(piel.v4.bg.ignoresSafeArea())
            .scrimBarraEstado(visible: true)
            .ocultaBarraInferior()
            .toolbar(.hidden, for: .navigationBar)
            .background { if !enPago { HabilitarGestoDeVolver() } }
            .safeAreaInset(edge: .bottom, spacing: 0) {
                if disposicion == .barraFija, modelo.sePuedePagar { boton.modifier(V4AbonosFondoBarra()) }
            }
            .task { await modelo.cargar(api: sesion.comprador) }
            .navigationDestination(item: $modelo.irAPago) { (id: String) in
                V4MembresiaPagoView(modelo: modelo, publicId: id)
            }
    }

    @ViewBuilder
    private var principal: some View {
        if let plan = modelo.plan, disposicion == .dosPaneles {
            VStack(alignment: .leading, spacing: V4Espacio.s4) {
                encabezado
                HStack(alignment: .top, spacing: V4Espacio.s5) {
                    panel {
                        V4MembresiaTarjeta(plan: plan, alto: 220)
                        V4MembresiaBeneficios(plan: plan)
                    }
                    panel {
                        pendientesYFueraDeVenta
                        planes(plan)
                        if modelo.sePuedePagar {
                            V4MembresiaTitulo(texto: "Método de pago")
                            metodos
                            boton
                        }
                    }
                }
            }
            .padding(.horizontal, V4Espacio.margen)
            .padding(.top, V4Espacio.s2)
            .compradorAnchoLegible()
        } else {
            ScrollView {
                VStack(alignment: .leading, spacing: V4Espacio.s3) {
                    encabezado.padding(.bottom, V4Espacio.s1)
                    contenidoDeTelefono
                }
                .padding(.horizontal, V4Espacio.margen)
                .padding(.top, V4Espacio.s2)
                .padding(.bottom, V4Espacio.s8)
                .compradorAnchoLegible(Adaptable.anchoForma)
            }
            .scrollIndicators(.hidden)
            .refreshable { await modelo.cargar(api: sesion.comprador) }
        }
    }

    @ViewBuilder
    private var contenidoDeTelefono: some View {
        if let plan = modelo.plan {
            if enPago {
                resumen(plan)
                metodos
            } else {
                V4MembresiaTarjeta(plan: plan, alto: 168)
                pendientesYFueraDeVenta
                planes(plan)
                V4MembresiaBeneficios(plan: plan)
            }
            // Teléfono acostado: poca altura, el botón va al final de lo que se desplaza.
            if disposicion == .barraEnLinea, modelo.sePuedePagar { boton.padding(.top, V4Espacio.s2) }
        } else {
            if modelo.cargando {
                V4EsqueletoLista(filas: 1, alto: 168)
                V4EsqueletoLista(filas: 3, alto: 74)
            } else if let falla = modelo.falla {
                V4EstadoError(
                    mensaje: falla.esSinSenal ? "Revisa tu conexión e inténtalo otra vez." : "No pudimos cargar los planes.",
                    sinSenal: falla.esSinSenal
                ) {
                    Task { await modelo.cargar(api: sesion.comprador, forzar: true) }
                }
            } else {
                pendientesYFueraDeVenta
                V4EstadoPantalla(
                    clave: "abonos", glifo: "sparkle", color: V4Modulos.firma, titulo: "Por ahora no hay planes a la venta",
                    detalle: "Cuando se abra uno, lo verás aquí.")
            }
        }
    }

    private func panel<Contenido: View>(@ViewBuilder _ contenido: () -> Contenido) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: V4Espacio.s3) { contenido() }
                .padding(.bottom, V4Espacio.s8)
        }
        .scrollIndicators(.hidden)
        .refreshable { await modelo.cargar(api: sesion.comprador) }
    }

    // MARK: Piezas

    private var encabezado: some View {
        HStack(spacing: V4Espacio.s3) {
            V4BotonRedondo(glifo: "caret-left", etiqueta: "Volver", peso: .negrita, lado: 48) {
                if enPago { pagando = false } else { cerrar() }
            }
            Text(enPago ? "Método de pago" : "Membresía")
                .v4(.titulo)
                .foregroundStyle(piel.v4.tx)
                .lineLimit(2)
                .minimumScaleFactor(0.8)
                .accessibilityAddTraits(.isHeader)
            Spacer(minLength: 0)
        }
    }

    @ViewBuilder
    private var pendientesYFueraDeVenta: some View {
        let c: V4Colores = piel.v4
        ForEach(modelo.mias?.pendientes ?? []) { (p: MembresiaPendiente) in
            V4Tarjeta {
                VStack(alignment: .leading, spacing: V4Espacio.s1) {
                    Text("Falta pagar \(p.plan)").font(V4Rol.fuerte.font).foregroundStyle(c.tx)
                    if let hasta = Abonos.fechaDeCompra(p.vence) {
                        Text("Tienes hasta el \(hasta)").font(V4Rol.meta.font).foregroundStyle(c.tx2)
                    }
                    V4Boton(titulo: "Terminar el pago", estilo: .secundario, alto: 48) { modelo.irAPago = p.publicId }
                        .padding(.top, V4Espacio.s2)
                }
            }
        }
        ForEach(Membresias.fueraDeVenta(modelo.planes ?? [], modelo.mias)) { (m: MembresiaPropia) in
            V4Tarjeta {
                HStack(spacing: V4Espacio.s3) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(m.plan).font(V4Rol.fuerte.font).foregroundStyle(c.tx)
                        if let fecha = Abonos.fechaDeCompra(m.vence) {
                            Text("\(m.activa ? "Vence" : "Terminó") el \(fecha)").font(V4Rol.meta.font).foregroundStyle(c.tx2)
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    if m.activa { V4Chip(texto: "Vigente", tono: .ok) }
                }
                .accessibilityElement(children: .combine)
            }
        }
    }

    @ViewBuilder
    private func planes(_ elegido: PlanDeMembresia) -> some View {
        V4MembresiaTitulo(texto: "Planes")
        ForEach(modelo.planes ?? []) { (p: PlanDeMembresia) in
            V4MembresiaPlanFila(plan: p, mias: modelo.mias, elegido: p.id == elegido.id) {
                Haptica.toque(.light)
                modelo.elegir(p)
            }
        }
    }

    private func resumen(_ plan: PlanDeMembresia) -> some View {
        let c: V4Colores = piel.v4
        return V4Tarjeta {
            HStack(spacing: V4Espacio.s3) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(plan.nombre).font(V4Rol.fuerte.font).foregroundStyle(c.tx)
                    Text(Membresias.linea(plan, modelo.mias)).font(V4Rol.meta.font).foregroundStyle(c.tx2)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                Text(Formato.precio(plan.precio)).v4(.cifraM).foregroundStyle(c.tx).lineLimit(1)
            }
            .accessibilityElement(children: .combine)
        }
    }

    private var metodos: some View {
        let c: V4Colores = piel.v4
        let lista: [String] = modelo.metodos
        return V4Tarjeta(relleno: 0) {
            VStack(spacing: 0) {
                ForEach(0..<lista.count, id: \.self) { (i: Int) in
                    if i > 0 { Rectangle().fill(c.line).frame(height: 1).padding(.horizontal, V4Espacio.s4) }
                    V4MembresiaMetodoFila(metodo: lista[i], elegido: lista[i] == modelo.metodo) {
                        Haptica.toque(.light)
                        modelo.elegirMetodo(lista[i])
                    }
                }
            }
        }
    }

    /// «Continuar · $1,499» en el primer paso del teléfono; «Pagar $1,499» cuando el método ya está a la vista.
    private var boton: some View {
        let precio: String = Formato.precio(modelo.plan?.precio ?? 0)
        let ultimo: Bool = enPago || disposicion == .dosPaneles
        return VStack(alignment: .leading, spacing: V4Espacio.s3) {
            if ultimo, let error = modelo.errorCompra {
                Text(error)
                    .font(V4Rol.etiqueta.font)
                    .foregroundStyle(piel.v4.bad)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityAddTraits(.updatesFrequently)
            }
            V4Boton(titulo: ultimo ? "Pagar \(precio)" : "Continuar · \(precio)", cargando: modelo.comprando) {
                if ultimo {
                    Task { await modelo.comprar(api: sesion.comprador) }
                } else {
                    pagando = true
                }
            }
            .disabled(modelo.comprando)
        }
    }
}

struct V4MembresiaTitulo: View {
    @Environment(\.piel) private var piel
    let texto: String

    var body: some View {
        Text(texto)
            .v4(.seccion)
            .foregroundStyle(piel.v4.tx)
            .padding(.top, V4Espacio.s2)
            .accessibilityAddTraits(.isHeader)
    }
}

/// La tarjeta de la membresía: siempre negra, también en claro.
struct V4MembresiaTarjeta: View {
    @Environment(\.piel) private var piel
    let plan: PlanDeMembresia
    let alto: CGFloat

    var body: some View {
        let forma: RoundedRectangle = RoundedRectangle(cornerRadius: V4Radio.xl, style: .continuous)
        VStack(alignment: .leading, spacing: V4Espacio.s5) {
            HStack(alignment: .top, spacing: V4Espacio.s3) {
                Text("Membresía Black").v4(.titulo).foregroundStyle(V4Oro.c200)
                    .frame(maxWidth: .infinity, alignment: .leading)
                V4Glifo("sparkle", .relleno, tam: 22).foregroundStyle(V4Oro.c200)
            }
            Spacer(minLength: 0)
            Text(plan.descripcion.isEmpty ? "Preventa, accesos y beneficios en cada evento." : plan.descripcion)
                .font(V4Rol.cuerpo.font)
                .foregroundStyle(Color.white.opacity(0.78))
                .fixedSize(horizontal: false, vertical: true)
        }
        .padding(V4Espacio.s5)
        .frame(maxWidth: .infinity, minHeight: alto, alignment: .leading)
        .background {
            forma.fill(V4Negro.marca)
            forma.fill(LinearGradient(
                colors: [V4Oro.c700.opacity(0), V4Oro.c700.opacity(0.35)], startPoint: .topLeading, endPoint: .bottomTrailing))
        }
        // En oscuro el fondo también es negro: el filo champaña la separa.
        .overlay(forma.strokeBorder(piel.oscura ? V4Oro.c700 : Color.clear, lineWidth: 1))
        .accessibilityElement(children: .combine)
    }
}

/// El círculo de «elegido»: café con palomita, o vacío.
struct V4MembresiaMarca: View {
    @Environment(\.piel) private var piel
    let elegido: Bool

    var body: some View {
        ZStack {
            if elegido {
                Circle().fill(V4Oro.c700)
                V4Glifo("check", .negrita, tam: 14).foregroundStyle(Color.white)
            } else {
                Circle().strokeBorder(piel.v4.line2, lineWidth: 2)
            }
        }
        .frame(width: 24, height: 24)
        .accessibilityHidden(true)
    }
}

/// Un plan: nombre, cada cuánto se paga y el precio (o por qué no se puede comprar). También se toca uno sin cupo: enseña lo que trae.
struct V4MembresiaPlanFila: View {
    @Environment(\.piel) private var piel
    let plan: PlanDeMembresia
    let mias: MisMembresias?
    let elegido: Bool
    let alTocar: () -> Void

    var body: some View {
        let c: V4Colores = piel.v4
        let forma: RoundedRectangle = RoundedRectangle(cornerRadius: V4Radio.lg, style: .continuous)
        Button(action: alTocar) {
            V4Tarjeta {
                HStack(spacing: V4Espacio.s3) {
                    V4MembresiaMarca(elegido: elegido)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(plan.nombre).font(V4Rol.fuerte.font).foregroundStyle(c.tx)
                        Text(Membresias.linea(plan, mias)).font(V4Rol.meta.font).foregroundStyle(c.tx2)
                    }
                    .multilineTextAlignment(.leading)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    precio(c)
                }
                .frame(minHeight: 40)
            }
            .overlay(forma.strokeBorder(elegido ? c.tx : Color.clear, lineWidth: 2))
            .contentShape(forma)
        }
        .buttonStyle(V4EstiloPulsado(hundimiento: 0.985))
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(elegido ? AccessibilityTraits([.isSelected, .isButton]) : AccessibilityTraits.isButton)
    }

    @ViewBuilder
    private func precio(_ c: V4Colores) -> some View {
        switch Membresias.situacion(plan, mias) {
        case .sinCupo: V4Chip(texto: "Sin cupo", tono: .neutro)
        case .vigente: V4Chip(texto: "Vigente", tono: .ok)
        case .cancelada: V4Chip(texto: "Cancelada", tono: .malo)
        case .disponible, .porRenovar:
            Text(Formato.precio(plan.precio)).v4(.cifraM).foregroundStyle(c.tx).lineLimit(1).fixedSize()
        }
    }
}

struct V4MembresiaBeneficios: View {
    @Environment(\.piel) private var piel
    let plan: PlanDeMembresia

    var body: some View {
        let c: V4Colores = piel.v4
        if !plan.beneficios.isEmpty {
            V4MembresiaTitulo(texto: "Lo que trae")
            V4Tarjeta(relleno: 0) {
                VStack(spacing: 0) {
                    ForEach(0..<plan.beneficios.count, id: \.self) { (i: Int) in
                        let b: BeneficioDePlan = plan.beneficios[i]
                        let detalle: String = Membresias.detalle(b)
                        if i > 0 { Rectangle().fill(c.line).frame(height: 1) }
                        HStack(spacing: V4Espacio.s3) {
                            V4IconoModulo(Membresias.icono(tipo: b.tipo, nombre: b.nombre), lado: 40)
                            VStack(alignment: .leading, spacing: 2) {
                                Text(b.nombre).font(V4Rol.fuerte.font).foregroundStyle(c.tx)
                                if !detalle.isEmpty { Text(detalle).font(V4Rol.meta.font).foregroundStyle(c.tx2) }
                            }
                            .frame(maxWidth: .infinity, alignment: .leading)
                        }
                        .padding(.vertical, V4Espacio.s3)
                        .frame(minHeight: 66)
                        .accessibilityElement(children: .combine)
                    }
                }
                .padding(.horizontal, V4Espacio.s4)
            }
        }
    }
}

struct V4MembresiaMetodoFila: View {
    @Environment(\.piel) private var piel
    let metodo: String
    let elegido: Bool
    let alTocar: () -> Void

    var body: some View {
        let c: V4Colores = piel.v4
        Button(action: alTocar) {
            HStack(spacing: V4Espacio.s3) {
                V4IconoModulo(V4AbonosLogica.metodo(metodo).clave, lado: 40)
                VStack(alignment: .leading, spacing: 2) {
                    Text(Abonos.etiquetaMetodo(metodo)).font(V4Rol.fuerte.font).foregroundStyle(c.tx)
                    if metodo == "CARD" {
                        Text("Pagas en la página de tu banco").font(V4Rol.meta.font).foregroundStyle(c.tx2)
                    }
                }
                .multilineTextAlignment(.leading)
                .frame(maxWidth: .infinity, alignment: .leading)
                V4MembresiaMarca(elegido: elegido)
            }
            .padding(.horizontal, V4Espacio.s4)
            .padding(.vertical, V4Espacio.s3)
            .frame(minHeight: 66)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(elegido ? AccessibilityTraits([.isSelected, .isButton]) : AccessibilityTraits.isButton)
    }
}

// MARK: Pago

/// «Pago de tu membresía»: el estado, el importe exacto y lo que hay que hacer. Mismo camino que el pago de un abono: el banco se abre solo
/// una vez y, mientras está pendiente, se pregunta al API cada 4 segundos.
@MainActor
struct V4MembresiaPagoView: View {
    @Environment(\.piel) private var piel
    @Environment(SessionStore.self) private var sesion
    @Environment(\.scenePhase) private var fase

    let modelo: MembresiaModelo
    let publicId: String

    @State private var paginaBanco: ReventaPaginaPago?
    @State private var reintento = 0

    /// Lo del pago anterior no se enseña mientras llega el de esta compra.
    private var pago: PagoAbono { modelo.pago.publicId == publicId ? modelo.pago : PagoAbono(publicId: publicId, cargando: true) }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: V4Espacio.s4) {
                V4PantallaTitulo(titulo: "Pago de tu membresía", subtitulo: pago.compra?.nombre ?? "", alVolver: volver)
                contenido
            }
            .padding(.horizontal, V4Espacio.margen)
            .padding(.top, V4Espacio.s2)
            .padding(.bottom, V4Espacio.s8)
            .compradorAnchoLegible(Adaptable.anchoForma)
        }
        .scrollIndicators(.hidden)
        .refreshable { await revisar() }
        .background(piel.v4.bg.ignoresSafeArea())
        .v4ScrimBarraEstado()
        .ocultaBarraInferior()
        .toolbar(.hidden, for: .navigationBar)
        .background { HabilitarGestoDeVolver() }
        .task(id: "\(publicId)|\(fase == .active)|\(reintento)") {
            guard fase == .active else { return }
            await sondear()
        }
        .onChange(of: pago.compra?.estado) { (_: EstadoCompraAbono?, nuevo: EstadoCompraAbono?) in
            guard let nuevo else { return }
            UIAccessibility.post(notification: .announcement, argument: Abonos.tituloEstado(nuevo))
            if nuevo != .pendiente { paginaBanco = nil }
        }
        .sheet(item: $paginaBanco, onDismiss: { Task { await revisar() } }) { (pagina: ReventaPaginaPago) in
            CheckoutBancoHoja(url: pagina.url)
        }
    }

    private func volver() { modelo.irAPago = nil }

    private func revisar() async { await modelo.refrescarPago(api: sesion.comprador, publicId: publicId) }

    private func sondear() async {
        abrirBancoSiToca()
        await revisar()
        abrirBancoSiToca()
        while !Task.isCancelled, modelo.pago.sigueEsperando {
            try? await Task.sleep(nanoseconds: UInt64(Abonos.sondeoSegundos) * 1_000_000_000)
            if Task.isCancelled { break }
            await revisar()
        }
    }

    private func abrirBancoSiToca() {
        if modelo.pago.publicId == publicId, let url = modelo.urlDelBancoPorAbrir() { paginaBanco = ReventaPaginaPago(url: url) }
    }

    @ViewBuilder
    private var contenido: some View {
        if let compra = pago.compra {
            V4AbonoEstadoTarjeta(compra: compra, mensaje: Membresias.mensajeDePago(compra))
            V4AbonoImporte(compra: compra, detalle: compra.nombre)
            if compra.demo { V4PagoAviso(texto: "Modo demo: datos de prueba, no transfieras dinero real.", tono: .info) }
            if let error = pago.error {
                V4PagoAviso(
                    texto: error.esSinSenal ? "Sin señal. Seguimos intentando." : "No pudimos revisar el pago. Seguimos intentando.", tono: .aviso)
            }
            if let error = pago.errorSimular { V4PagoAviso(texto: error, tono: .error) }
            botones(compra)
        } else if let error = pago.error {
            V4EstadoError(
                mensaje: error.esSinSenal ? "Revisa tu conexión e inténtalo otra vez." : "No pudimos cargar este pago.",
                sinSenal: error.esSinSenal
            ) { reintento += 1 }
        } else {
            V4EsqueletoLista(filas: 2, alto: 150)
        }
    }

    @ViewBuilder
    private func botones(_ compra: CompraAbono) -> some View {
        switch compra.estado {
        case .pendiente:
            VStack(spacing: V4Espacio.s2) {
                if let url = Abonos.urlDelBanco(compra) {
                    V4Boton(titulo: "Abrir el banco", glifo: "lock-simple") { paginaBanco = ReventaPaginaPago(url: url) }
                }
                // Solo pruebas: en lo que se publica (Release) este botón no existe, aunque el API diga `demo`.
                #if DEBUG
                if compra.demo {
                    BotonSimularPago(identificador: "membresia.simular-pago") {
                        Task { await modelo.simularPago(api: sesion.comprador) }
                    }
                    .disabled(pago.simulando)
                }
                #endif
                V4Boton(titulo: "Revisar si ya se pagó", estilo: .texto, alto: V4Espacio.toque) { Task { await revisar() } }
            }
        case .pagada: V4Boton(titulo: "Ver mi membresía", accion: volver)
        case .rechazada, .cerrada: V4Boton(titulo: "Volver a intentar", glifo: "arrow-clockwise", accion: volver)
        case .enDevolucion: V4Boton(titulo: "Entendido", accion: volver)
        }
    }
}
