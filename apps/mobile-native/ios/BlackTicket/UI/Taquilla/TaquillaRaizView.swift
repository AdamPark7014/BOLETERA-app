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

    @State private var seleccion = "vender"
    @State private var caja = TaquillaCaja()
    @State private var vender = TaquillaVenderModelo()
    @State private var entregar = TaquillaEntregarModelo()
    @State private var corte = TaquillaCorteModelo()
    @State private var listo = false

    init() {}

    private let items: [ItemPestana] = [
        ItemPestana(id: "vender", titulo: "Vender", icono: "creditcard.fill", color: ColorModulo.ambar),
        ItemPestana(id: "entregar", titulo: "Entregar", icono: "shippingbox.fill", color: ColorModulo.azul),
        ItemPestana(id: "corte", titulo: "Corte", icono: "banknote.fill", color: ColorModulo.verde),
        ItemPestana(id: "perfil", titulo: "Perfil", icono: "person.crop.circle.fill", color: ColorModulo.morado),
    ]

    var body: some View {
        MarcoConBarra(items: items, seleccion: $seleccion, alto: 64, tamanoTexto: 14, tamanoIcono: 26) {
            contenido
        }
        .task(id: claveSesion) { configurar() }
        .sheet(isPresented: abrirCajaPedida) { hojaAbrirCaja }
    }

    // MARK: Contenido

    @ViewBuilder
    private var contenido: some View {
        if !listo {
            TaquillaCargando(texto: "Preparando la taquilla…")
        } else {
            switch seleccion {
            case "entregar":
                TaquillaEntregarView(caja: caja, modelo: entregar)
            case "corte":
                TaquillaCorteView(caja: caja, modelo: corte)
            case "perfil":
                perfil
            default:
                TaquillaVenderView(caja: caja, modelo: vender)
            }
        }
    }

    private var perfil: some View {
        NavigationStack {
            PerfilEquipoView(escala: 1.15)
                .background(piel.fondo.ignoresSafeArea())
                .toolbar(.hidden, for: .navigationBar)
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
}
