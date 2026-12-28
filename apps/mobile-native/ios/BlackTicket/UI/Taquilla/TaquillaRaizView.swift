import SwiftUI

/// Interfaz de TAQUILLA (punto de venta en caja): Vender, Entregar, Corte y Perfil.
///
/// Esta capa le pone su piel (Marfil por omisión, Noche si se eligió: `conPielDeTaquilla`). La raíz de la app ya no le pone una piel
/// fija (la ámbar y oscura de antes): con ella el reloj de la barra de estado salía blanco sobre el fondo marfil.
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
    /// La venta que quedó con la terminal de por medio al cerrar la app: se vuelve a abrir su pantalla.
    @State private var recuperando = false
    @State private var eligiendoTema = false
    /// «Ajustes de la caja» del Perfil (solo quien gerencia).
    @State private var ajustesAbiertos = false
    /// «Impresoras» del Perfil (solo quien administra la taquilla).
    @State private var impresorasAbiertas = false
    /// «Cajas» del Perfil (solo quien supervisa).
    @State private var cajasAbiertas = false
    /// T5: avisa cuando el teléfono pierde o recupera la red, para guardar ventas sin señal y enviarlas al volver.
    @State private var red = TaquillaRedMonitor()

    init() {}

    /// Los cuatro destinos: el glifo del sistema v4 en la barra flotante y el símbolo de siempre para el riel de iPad y del teléfono acostado.
    static let destinos: [V4DestinoEquipo] = [
        V4DestinoEquipo(id: "vender", titulo: "Vender", glifo: "ticket", simbolo: "creditcard.fill", colorRiel: V4Modulos.firma),
        V4DestinoEquipo(id: "entregar", titulo: "Entregar", glifo: "package", simbolo: "shippingbox.fill", colorRiel: V4Modulos.azul),
        V4DestinoEquipo(id: "corte", titulo: "Corte", glifo: "calculator", simbolo: "banknote.fill", colorRiel: V4Modulos.esmeralda),
        V4DestinoEquipo(id: "perfil", titulo: "Perfil", glifo: "user-circle", simbolo: "person.crop.circle.fill", colorRiel: V4Modulos.pizarra),
    ]

    /// El gerente de recinto vende, pero no busca ni entrega órdenes (ahí salen los compradores; el servidor también se lo cierra).
    private var puedeEntregar: Bool { modulosDe(sesion.usuario?.role).contains("taquilla.entregar") }

    private var destinosDelPerfil: [V4DestinoEquipo] {
        Self.destinos.filter { (d: V4DestinoEquipo) -> Bool in d.id != "entregar" || puedeEntregar }
    }

    /// Vender con una venta armada: el total y «Cobrar» van fijos justo encima de la barra.
    private var conPieDeCobro: Bool {
        return seleccion == "vender" && caja.abierta && vender.venta != nil && vender.cobrado == nil
    }

    var body: some View {
        V4MarcoEquipo(destinos: destinosDelPerfil, seleccion: $seleccion, pieFijo: conPieDeCobro) {
            contenido
        }
        // TQ5-11: en iPad la letra de toda la taquilla nunca baja de «xxLarge»; en teléfono, de «large».
        .letraDeQuiosco()
        .task(id: claveSesion) { configurar() }
        .onAppear {
            red.iniciar(alCambiar: { (hay: Bool) in caja.cambioDeRed(hay: hay) })
        }
        .onDisappear { red.detener() }
        // T5: con ventas guardadas se intenta enviarlas cada 30 s mientras la taquilla esté a la vista. Las que el servidor todavía
        // está terminando (`ORDER_PENDING`) salen en su turno (15 s, 30 s, 1 min…): por eso se mira cada 5 s.
        .task {
            var ultimoCiclo: Double = 0
            while !Task.isCancelled {
                try? await Task.sleep(nanoseconds: 5_000_000_000)
                if Task.isCancelled { break }
                if caja.pendientesSinSenal == 0 { continue }
                let ahora: Double = caja.reloj()
                let tocaElCiclo: Bool = ahora - ultimoCiclo >= 30 || ahora < ultimoCiclo
                if tocaElCiclo || caja.hayEnProcesoPorReintentar() {
                    if tocaElCiclo { ultimoCiclo = ahora }
                    await caja.sincronizarCola()
                }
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
        .fullScreenCover(isPresented: $cajasAbiertas) {
            V4AdminCajasView(
                servicio: CajasServicio.de(sesion.api), rol: sesion.usuario?.role, organizacionId: sesion.usuario?.organizationId,
                alAtras: { cajasAbiertas = false })
                .pielV2()
        }
        .sheet(isPresented: $impresorasAbiertas) {
            TaquillaImpresorasHoja(modelo: ImpresionModelo(servidor: caja.servicio)).taquillaHoja(piel)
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
        // «Devuelve $X al cliente»: pantalla completa que no se cierra sola ni con el dedo; solo al anotar la devolución. Espera a
        // que se cierre la hoja de cobro y a las hojas de abrir caja. Si se cierra la app, vuelve a salir (se guarda).
        .fullScreenCover(item: devolucionPedida) { (devolucion: TaquillaDevolucion) in
            pantallaDevolver(devolucion)
        }
        // Una venta con la terminal de por medio vuelve a salir al reabrir: «¿Se aprobó el cobro?», con la misma venta.
        .fullScreenCover(isPresented: $recuperando, onDismiss: { vender.alCerrarCobro() }) {
            TaquillaCobroHoja(modelo: vender, entregar: puedeEntregar ? entregar : nil, recuperacion: true)
                .taquillaHoja(piel)
        }
        .onChange(of: debeRecuperar) { _, debe in
            if debe { recuperando = true }
        }
        // Las anotadas se registran solas al volver la señal (y cada tanto mientras la caja esté abierta).
        .task(id: claveDeCobros) {
            if listo { await vender.reanudarCobros() }
        }
        // «Cerrar ese turno y abrir uno nuevo»: se pasa a Corte, que abre el cierre.
        .onChange(of: caja.cierreRetomadoPendiente) { _, pendiente in
            if pendiente { seleccion = "corte" }
        }
    }

    private func pantallaDevolver(_ devolucion: TaquillaDevolucion) -> some View {
        return V4TaquillaDevolver(
            devolucion: devolucion,
            pidePin: { (referencia: String, delCajon: Bool?) -> Bool in
                caja.pidePinAlDevolver(devolucion, referencia: referencia, delCajon: delCajon)
            },
            preguntaComo: caja.preguntaComoSeDevuelve(devolucion),
            unToque: caja.esDeUnToque(devolucion),
            yaLoDevolvi: {
                (referencia: String, referenciaTerminal: String, motivo: String, pin: String, delCajon: Bool?,
                 monto: Double?, reparto: (efectivo: Double, tarjeta: Double)?) async -> String? in
                return await caja.devolver(
                    id: devolucion.id, referencia: referencia, referenciaTerminal: referenciaTerminal, motivo: motivo,
                    pin: pin, delCajon: delCajon, montoTecleado: monto, reparto: reparto
                )
            },
            paraElGerente: { caja.dejarAlGerente(id: devolucion.id) },
            avisoSinSenal: { (referencia: String, delCajon: Bool?) -> String? in
                caja.avisoSinSenalAlDevolver(devolucion, referencia: referencia, delCajon: delCajon)
            }
        )
        .id(devolucion.id)
        .taquillaHoja(piel)
        .interactiveDismissDisabled(true)
        // Se lee la venta al enseñarla: lo ya devuelto en el panel no se vuelve a pedir.
        .task(id: devolucion.id) { await caja.revisarDevolucion(id: devolucion.id) }
    }

    private var compacto: Bool { return claseVertical == .compact }

    private var debeRecuperar: Bool {
        return listo && (caja.cobroEnTerminal != nil || vender.hayExitoPorEnsenar) && !caja.hojaDeCobroAbierta
            && caja.devolucionActual == nil
            && !caja.pedirApertura && caja.retomado == nil && !ajustesAbiertos && !cajasAbiertas
    }

    private var claveDeCobros: String {
        let turno: String = caja.turno?.sessionId ?? ""
        return claveSesion + "|" + turno + "|" + (caja.sinSenal ? "0" : "1") + (listo ? "1" : "0")
    }

    private var devolucionPedida: Binding<TaquillaDevolucion?> {
        return Binding<TaquillaDevolucion?>(
            get: {
                if caja.hojaDeCobroAbierta || recuperando || caja.pedirApertura || caja.retomado != nil || ajustesAbiertos || cajasAbiertas {
                    return nil
                }
                return caja.devolucionActual
            },
            set: { _ in }
        )
    }

    // MARK: Contenido

    @ViewBuilder
    private var contenido: some View {
        if !listo {
            TaquillaCargando(texto: "Preparando la taquilla…")
        } else {
            switch seleccion {
            case "entregar" where puedeEntregar:
                TaquillaEntregarView(caja: caja, modelo: entregar, tituloFuncion: vender.funcion?.titulo)
            case "corte":
                TaquillaCorteView(caja: caja, modelo: corte, reintentar: { await vender.revisarPendientes() })
            case "perfil":
                perfil
            default:
                TaquillaVenderView(caja: caja, modelo: vender, entregar: puedeEntregar ? entregar : nil, corte: corte)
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
                    estiloV4: true,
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
            var filas: [DatosFila] = [ajustes]
            if Cajas.puedeVer(sesion.usuario?.role) {
                var cajas = DatosFila(titulo: "Cajas")
                cajas.icono = "ph_cash_register"
                cajas.subtitulo = "Cajas abiertas, cortes y reglas"
                cajas.accion = { cajasAbiertas = true }
                filas.insert(cajas, at: 0)
            }
            if ImpresionReglas.puedeAdministrar(rol: sesion.usuario?.role) {
                var impresoras = DatosFila(titulo: "Impresoras")
                impresoras.icono = "ph_ticket"
                impresoras.subtitulo = "Boletos en papel desde el teléfono"
                impresoras.accion = { impresorasAbiertas = true }
                filas.append(impresoras)
            }
            grupos.append(GrupoPerfil(titulo: "Caja", filas: filas))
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
        let deLaApp: SessionStore = sesion
        caja.configurar(usuario: sesion.usuario, api: sesion.api) { [weak deLaApp] in deLaApp?.usuario?.id }
        vender.configurar(caja: caja)
        entregar.configurar(caja: caja)
        corte.configurar(caja: caja)
        listo = true
        if debeRecuperar { recuperando = true }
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
