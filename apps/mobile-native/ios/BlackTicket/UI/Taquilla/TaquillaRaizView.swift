import SwiftUI

/// Interfaz de TAQUILLA (punto de venta en caja): Vender, Entregar, Corte y Perfil.
///
/// La raíz de la app la pone con `.conPiel(.taquilla)` (ámbar sobre oscuro). Aquí solo se lee la piel.
/// Cada destino lleva su propio `NavigationStack`. Los modelos viven aquí para que el carrito, la búsqueda
/// y el corte no se pierdan al cambiar de pestaña.
@MainActor
struct TaquillaRaizView: View {
    @Environment(SessionStore.self) private var sesion
    @Environment(\.piel) private var piel
    /// Teléfono horizontal: la barra de pestañas baja de alto para dejar sitio a la venta.
    @Environment(\.verticalSizeClass) private var claseVertical
    /// Con letra grande el Perfil se queda en una columna (cada columna de dos quedaría muy angosta).
    @Environment(\.dynamicTypeSize) private var tamanoLetra

    @State private var seleccion = "vender"
    @State private var caja = TaquillaCaja()
    @State private var vender = TaquillaVenderModelo()
    @State private var entregar = TaquillaEntregarModelo()
    @State private var corte = TaquillaCorteModelo()
    @State private var listo = false

    init() {}

    /// TQ3-09: las cuatro pestañas llevan UN solo color (el ámbar de la taquilla), como Promotor y Puerta llevan el suyo:
    /// cuatro colores distintos competían con el acento de la caja y con el rojo/verde de las cifras.
    private let items: [ItemPestana] = [
        ItemPestana(id: "vender", titulo: "Vender", icono: "creditcard.fill", color: ColorModulo.ambar),
        ItemPestana(id: "entregar", titulo: "Entregar", icono: "shippingbox.fill", color: ColorModulo.ambar),
        ItemPestana(id: "corte", titulo: "Corte", icono: "banknote.fill", color: ColorModulo.ambar),
        ItemPestana(id: "perfil", titulo: "Perfil", icono: "person.crop.circle.fill", color: ColorModulo.ambar),
    ]

    var body: some View {
        MarcoConBarra(
            items: items,
            seleccion: $seleccion,
            alto: compacto ? 48 : 64,
            tamanoTexto: compacto ? 12 : 14,
            tamanoIcono: compacto ? 22 : 26
        ) {
            contenido
        }
        // TQ5-11: en iPad la letra de toda la taquilla nunca baja de «xxLarge»; en teléfono, de «large».
        .letraDeQuiosco()
        .task(id: claveSesion) { configurar() }
        // Al retomar un turno se pide el resumen: la hoja de «cerrar ese turno» dice cuánto efectivo debe haber.
        .task(id: caja.retomado?.id ?? "") {
            if caja.retomado != nil { await corte.cargar() }
        }
        .sheet(isPresented: abrirCajaPedida, onDismiss: { avisarTurnoRetomado() }) { hojaAbrirCaja }
        .sheet(item: retomadoPedido) { retomado in hojaRetomado(retomado) }
        // «Cerrar ese turno y abrir uno nuevo»: se pasa a Corte, que abre el cierre.
        .onChange(of: caja.cierreRetomadoPendiente) { _, pendiente in
            if pendiente { seleccion = "corte" }
        }
    }

    private var compacto: Bool { return claseVertical == .compact }

    // MARK: Contenido

    @ViewBuilder
    private var contenido: some View {
        if !listo {
            TaquillaCargando(texto: "Preparando la taquilla…")
        } else {
            switch seleccion {
            case "entregar":
                TaquillaEntregarView(caja: caja, modelo: entregar, tituloFuncion: vender.funcion?.titulo)
            case "corte":
                TaquillaCorteView(caja: caja, modelo: corte)
            case "perfil":
                perfil
            default:
                TaquillaVenderView(caja: caja, modelo: vender, entregar: entregar, corte: corte)
            }
        }
    }

    /// Perfil de la taquilla: quién es, las cifras del turno (ventas, vendido y efectivo en caja) y los ajustes
    /// de sonido y vibración.
    ///
    /// TQ-09: el Perfil comparte con Vender, Entregar y Corte la x de título: la columna va pegada a la izquierda del área
    /// de contenido. TQ3-12: el ancho máximo es el de las demás pestañas (`TaquillaMostrador.anchoDeColumna`): 640 pt en
    /// una columna y 1040 pt en un iPad, donde el Perfil pasa solo a dos columnas (antes un tope fijo de 640 lo dejaba en
    /// la mitad de la pantalla). TQ-19: «¿Cerrar sesión?» avisa que hay una caja abierta y cuánto efectivo debe haber.
    /// TQ-20: con el teléfono acostado el título baja un poco del borde.
    private var perfil: some View {
        NavigationStack {
            GeometryReader { (geo: GeometryProxy) in
                let dosPaneles: Bool = TaquillaMostrador.dosPaneles(
                    ancho: geo.size.width, letraGrande: Adaptable.esLetraGrande(tamanoLetra)
                )
                PerfilEquipoView(
                    escala: 1.15,
                    cifras: TaquillaPerfilLogica.cifras(
                        resumen: corte.estado.valor,
                        inicio: caja.inicioDelTurno,
                        hayTurno: caja.abierta
                    ),
                    avisoCierre: TaquillaTextos.avisoCajaAbierta(
                        hayTurno: caja.abierta,
                        efectivoEsperado: corte.estado.valor?.efectivoEsperado
                    ),
                    extra: { AjustesEquipoView() }
                )
                .frame(maxWidth: TaquillaMostrador.anchoDeColumna(dosPaneles: dosPaneles))
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .padding(.top, compacto ? Esp.m : 0)
            .background(piel.fondo.ignoresSafeArea())
            .toolbar(.hidden, for: .navigationBar)
        }
        .task(id: caja.turno?.sessionId ?? "") {
            if caja.abierta { await corte.cargar() }
        }
    }

    // MARK: Configuración

    /// Cambia cuando entra otra cuenta u otra organización: se vuelve a configurar todo.
    private var claveSesion: String {
        let id: String = sesion.usuario?.id ?? ""
        let org: String = sesion.usuario?.organizationId ?? ""
        return id + "|" + org
    }

    private func configurar() {
        caja.configurar(usuario: sesion.usuario, api: sesion.api)
        vender.configurar(caja: caja)
        entregar.configurar(caja: caja)
        corte.configurar(caja: caja)
        listo = true
    }

    // MARK: Abrir caja

    private var abrirCajaPedida: Binding<Bool> {
        return Binding<Bool>(
            get: { caja.pedirApertura },
            set: { caja.pedirApertura = $0 }
        )
    }

    private var hojaAbrirCaja: some View {
        TaquillaAbrirCajaView(caja: caja)
            .taquillaHoja(piel)
    }

    // MARK: Turno retomado

    private var retomadoPedido: Binding<TaquillaRetomado?> {
        return Binding<TaquillaRetomado?>(
            get: { caja.retomado },
            set: { nuevo in
                // Cerrar la hoja con el dedo es «seguir con este turno».
                if nuevo == nil { caja.seguirConTurnoRetomado() }
            }
        )
    }

    /// Cuando la hoja de abrir caja ya se fue, avisa si el turno era uno que ya estaba abierto. Se espera un
    /// momento porque dos hojas no se presentan a la vez.
    private func avisarTurnoRetomado() {
        Task {
            try? await Task.sleep(nanoseconds: 450_000_000)
            caja.mostrarRetomadoSiHay()
        }
    }

    private func hojaRetomado(_ retomado: TaquillaRetomado) -> some View {
        TaquillaRetomadoHoja(
            caja: caja,
            retomado: retomado,
            efectivoEsperado: corte.estado.valor?.efectivoEsperado,
            corte: corte
        )
        .taquillaHoja(piel)
    }
}
