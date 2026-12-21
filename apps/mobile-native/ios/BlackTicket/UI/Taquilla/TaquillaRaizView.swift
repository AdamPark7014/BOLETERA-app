import SwiftUI

/// Interfaz de TAQUILLA (punto de venta en caja): Vender, Entregar, Corte y Perfil.
///
/// La raíz de la app la pone con `.conPiel(.taquilla)` (la piel ámbar de antes); esta capa la cambia por la v2 (Noche por
/// omisión, Marfil si se elige: `conPielDeTaquilla`), igual que la Puerta. La raíz de la app no se toca.
@MainActor
struct TaquillaRaizView: View {
    init() {}

    var body: some View {
        TaquillaContenedorView()
            .conPielDeTaquilla()
    }
}

/// Cada destino lleva su propio `NavigationStack`. Los modelos viven aquí para que el carrito, la búsqueda
/// y el corte no se pierdan al cambiar de pestaña.
@MainActor
struct TaquillaContenedorView: View {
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
    @State private var eligiendoTema = false
    /// «Ajustes de la caja» del Perfil (solo quien gerencia).
    @State private var ajustesAbiertos = false
    /// T5: avisa cuando el teléfono pierde o recupera la red, para guardar ventas sin señal y enviarlas al volver.
    @State private var red = TaquillaRedMonitor()

    init() {}

    /// v2: una sola marca. La pestaña activa va en oro de acción y las demás apagadas (sin cuatro colores de módulo).
    private var items: [ItemPestana] {
        let activa: Color = piel.acento
        let apagada: Color = piel.tintaSuave
        return [
            ItemPestana(id: "vender", titulo: "Vender", icono: "creditcard.fill", color: seleccion == "vender" ? activa : apagada),
            ItemPestana(id: "entregar", titulo: "Entregar", icono: "shippingbox.fill", color: seleccion == "entregar" ? activa : apagada),
            ItemPestana(id: "corte", titulo: "Corte", icono: "banknote.fill", color: seleccion == "corte" ? activa : apagada),
            ItemPestana(id: "perfil", titulo: "Perfil", icono: "person.crop.circle.fill", color: seleccion == "perfil" ? activa : apagada),
        ]
    }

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
        .onAppear {
            red.iniciar(alCambiar: { (hay: Bool) in caja.cambioDeRed(hay: hay) })
        }
        .onDisappear { red.detener() }
        // T5: con ventas guardadas se intenta enviarlas cada 30 s mientras la taquilla esté a la vista.
        .task {
            while !Task.isCancelled {
                try? await Task.sleep(nanoseconds: 30_000_000_000)
                if Task.isCancelled { break }
                if caja.pendientesSinSenal > 0 { await caja.sincronizarCola() }
            }
        }
        // Lo que el servidor registró de la cola cambia el corte y los lugares libres.
        .onChange(of: caja.enviadasGeneracion) { _, _ in
            Task {
                await corte.cargar()
                await vender.cargar()
            }
        }
        // Al retomar un turno se pide el resumen: la hoja de «cerrar ese turno» dice cuánto efectivo debe haber.
        .task(id: caja.retomado?.id ?? "") {
            if caja.retomado != nil { await corte.cargar() }
        }
        .hojaEleccion($eligiendoTema, titulo: "Tema de la taquilla", opciones: TaquillaTema.opciones) { (opcion: OpcionHoja) in
            TaquillaTema.elegir(opcion)
        }
        .fullScreenCover(isPresented: $ajustesAbiertos) {
            TaquillaAjustesCajaHoja(
                servicio: caja.servicio, organizacionId: sesion.usuario?.organizationId ?? "", rol: sesion.usuario?.role
            )
            .taquillaHoja(piel)
        }
        // Abrir caja y retomar un turno son pasos de trabajo, no avisos: van a pantalla completa (sin el fondo gris de una hoja).
        .fullScreenCover(isPresented: abrirCajaPedida, onDismiss: { avisarTurnoRetomado() }) { hojaAbrirCaja }
        .fullScreenCover(item: retomadoPedido) { retomado in hojaRetomado(retomado) }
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
                    gruposExtra: gruposDelPerfil,
                    avisoCierre: avisoDeCierre,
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

    /// «Pantalla» para todos; «Caja» (diferencia de efectivo y PIN de gerente) solo para quien gerencia.
    private var gruposDelPerfil: [GrupoPerfil] {
        var grupos: [GrupoPerfil] = [
            GrupoPerfil(
                titulo: "Pantalla",
                filas: [
                    DatosFila(
                        titulo: "Tema",
                        icono: "circle.lefthalf.filled",
                        valor: TaquillaTema.nombreActual,
                        accion: { eligiendoTema = true }
                    ),
                ]
            ),
        ]
        if TaquillaAjustesReglas.puedeCambiarAjustes(rol: sesion.usuario?.role) {
            var ajustes = DatosFila(titulo: "Ajustes de la caja")
            ajustes.icono = "ph_sliders_horizontal"
            ajustes.subtitulo = "Diferencia de efectivo que pide PIN, horas de las funciones y PIN de gerente"
            ajustes.subtituloCompleto = true
            ajustes.accion = { ajustesAbiertos = true }
            grupos.append(GrupoPerfil(titulo: "Caja", filas: [ajustes]))
        }
        return grupos
    }

    /// Lo que se le dice a quien va a cerrar sesión: la caja abierta y, si las hay, las ventas guardadas sin enviar.
    private var avisoDeCierre: String? {
        let avisoCaja: String? = TaquillaTextos.avisoCajaAbierta(
            hayTurno: self.caja.abierta,
            efectivoEsperado: corte.estado.valor?.efectivoEsperado
        )
        let n: Int = self.caja.pendientesSinSenal
        if n == 0 { return avisoCaja }
        let cola: String = n == 1
            ? "Hay 1 venta guardada sin enviar. Entra otra vez con esta cuenta y con señal para que se envíe."
            : "Hay \(n) ventas guardadas sin enviar. Entra otra vez con esta cuenta y con señal para que se envíen."
        if let avisoCaja { return avisoCaja + " " + cola }
        return cola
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
