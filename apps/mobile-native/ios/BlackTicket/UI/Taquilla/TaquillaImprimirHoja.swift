import SwiftUI

/// Los boletos de una venta en papel, en la impresora del mismo Wi-Fi.
@MainActor
struct TaquillaImprimirHoja: View {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    @Environment(SessionStore.self) private var sesion

    let orderId: String
    let boletos: Int
    @State private var modelo: ImpresionModelo
    @State private var administrando = false

    init(orderId: String, boletos: Int, servicio: TaquillaServicio?) {
        self.orderId = orderId
        self.boletos = boletos
        self._modelo = State(initialValue: ImpresionModelo(servidor: servicio))
    }

    private var tituloDelBoton: String {
        let cuantos: String = boletos == 1 ? "1 boleto" : "\(boletos) boletos"
        if modelo.imprimiendo { return "Imprimiendo…" }
        if case .noSalio = modelo.paso { return "Reintentar" }
        return modelo.veces > 0 ? "Reimprimir \(cuantos)" : "Imprimir \(cuantos)"
    }

    private var administra: Bool { return ImpresionReglas.puedeAdministrar(rol: sesion.usuario?.role) }

    var body: some View {
        let colores: BtColores = piel.bt
        ScrollView {
            VStack(alignment: .leading, spacing: BtEspacio.s4) {
                Text("Imprimir boletos")
                    .v4Rol(BtLetra.headline)
                    .foregroundStyle(colores.text1)
                    .accessibilityAddTraits(.isHeader)
                if modelo.cargando {
                    EstadoCargandoView(texto: "Buscando tus impresoras…")
                } else if modelo.faltaEnServidor, let aviso = modelo.falloDeCarga {
                    Text(aviso)
                        .v4Rol(BtLetra.body)
                        .foregroundStyle(colores.text2)
                        .fixedSize(horizontal: false, vertical: true)
                } else if let fallo = modelo.falloDeCarga {
                    EstadoErrorView(mensaje: fallo) { Task { await modelo.cargar(orderId: orderId) } }
                } else {
                    contenido(colores)
                }
            }
            .padding(BtEspacio.margen)
            .frame(maxWidth: 560, alignment: .leading)
            .frame(maxWidth: .infinity)
        }
        .background(colores.canvas.ignoresSafeArea())
        .safeAreaInset(edge: .bottom, spacing: 0) {
            TaquillaBarraInferior(enFilaApaisado: true) {
                if modelo.elegida != nil {
                    BotonBT(
                        titulo: tituloDelBoton, estilo: .primario, icono: "ph_ticket", cargando: modelo.imprimiendo,
                        alto: BtTamano.botonQuiosco
                    ) {
                        Task { await modelo.imprimir(orderId: orderId) }
                    }
                    .accessibilityIdentifier("taquilla.imprimir.imprimir")
                }
                TaquillaBotonCancelar(titulo: "Cerrar") { cerrar() }
                    .disabled(modelo.imprimiendo)
                    .accessibilityIdentifier("taquilla.imprimir.cerrar")
            }
        }
        .interactiveDismissDisabled(modelo.imprimiendo)
        .task { await modelo.cargar(orderId: orderId) }
        .sheet(isPresented: $administrando, onDismiss: { modelo.olvidarAvisos() }) {
            TaquillaImpresorasHoja(modelo: modelo).taquillaHoja(piel)
        }
    }

    @ViewBuilder
    private func contenido(_ colores: BtColores) -> some View {
        if modelo.elegida == nil {
            Text(administra
                ? "Todavía no hay impresoras. Agrega la primera."
                : "Todavía no hay impresoras. Pídele a tu supervisor que agregue una.")
                .v4Rol(BtLetra.body)
                .foregroundStyle(colores.text2)
                .fixedSize(horizontal: false, vertical: true)
        } else {
            VStack(spacing: 0) {
                ForEach(modelo.disponibles) { (i: Impresora) in
                    ImpresionFilaElegible(
                        titulo: i.nombre, detalle: i.ubicacion ?? i.direccion, elegida: i.id == modelo.elegida?.id
                    ) {
                        modelo.elegir(i.id)
                    }
                }
            }
            if modelo.veces > 0 && modelo.paso == .nada {
                Text("Ya se imprimió. El papel nuevo dirá «Reimpresión».")
                    .v4Rol(BtLetra.callout)
                    .foregroundStyle(colores.text2)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        ImpresionAviso(paso: modelo.paso)
        if administra {
            BotonBT(
                titulo: modelo.elegida == nil ? "Agregar impresora" : "Administrar impresoras", estilo: .secundario,
                alto: BtTamano.botonQuiosco
            ) {
                modelo.olvidarAvisos()
                administrando = true
            }
            .disabled(modelo.imprimiendo)
            .accessibilityIdentifier("taquilla.imprimir.administrar")
        }
    }
}

/// Alta, prueba y baja de las impresoras de la organización.
@MainActor
struct TaquillaImpresorasHoja: View {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar

    @State private var modelo: ImpresionModelo
    @State private var editando: Edicion?

    private struct Edicion: Identifiable {
        let actual: Impresora?
        var id: String { return actual?.id ?? "nueva" }
    }

    init(modelo: ImpresionModelo) {
        self._modelo = State(initialValue: modelo)
    }

    var body: some View {
        let colores: BtColores = piel.bt
        ScrollView {
            VStack(alignment: .leading, spacing: BtEspacio.s4) {
                Text("Impresoras")
                    .v4Rol(BtLetra.headline)
                    .foregroundStyle(colores.text1)
                    .accessibilityAddTraits(.isHeader)
                if modelo.cargando {
                    EstadoCargandoView(texto: "Buscando tus impresoras…")
                } else if modelo.faltaEnServidor, let aviso = modelo.falloDeCarga {
                    Text(aviso)
                        .v4Rol(BtLetra.body)
                        .foregroundStyle(colores.text2)
                        .fixedSize(horizontal: false, vertical: true)
                } else if let fallo = modelo.falloDeCarga {
                    EstadoErrorView(mensaje: fallo) { Task { await modelo.cargar() } }
                } else {
                    if modelo.impresoras.isEmpty {
                        Text("Conecta la impresora al mismo Wi-Fi que los teléfonos y agrégala con su dirección.")
                            .v4Rol(BtLetra.body)
                            .foregroundStyle(colores.text2)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    ForEach(modelo.impresoras) { (i: Impresora) in
                        fila(i, colores)
                    }
                }
            }
            .padding(BtEspacio.margen)
            .frame(maxWidth: 560, alignment: .leading)
            .frame(maxWidth: .infinity)
        }
        .background(colores.canvas.ignoresSafeArea())
        .safeAreaInset(edge: .bottom, spacing: 0) {
            TaquillaBarraInferior(enFilaApaisado: true) {
                if !modelo.faltaEnServidor {
                    BotonBT(titulo: "Agregar impresora", estilo: .primario, icono: "ph_plus", alto: BtTamano.botonQuiosco) {
                        editando = Edicion(actual: nil)
                    }
                    .accessibilityIdentifier("taquilla.impresoras.agregar")
                }
                TaquillaBotonCancelar(titulo: "Cerrar") { cerrar() }
                    .accessibilityIdentifier("taquilla.impresoras.cerrar")
            }
        }
        .task { await modelo.cargar() }
        .sheet(item: $editando, onDismiss: { modelo.olvidarAvisos() }) { (e: Edicion) in
            TaquillaImpresoraFormulario(modelo: modelo, actual: e.actual).taquillaHoja(piel)
        }
    }

    private func fila(_ i: Impresora, _ colores: BtColores) -> some View {
        Button {
            editando = Edicion(actual: i)
        } label: {
            HStack(spacing: BtEspacio.s3) {
                VStack(alignment: .leading, spacing: BtEspacio.s1) {
                    Text(i.nombre).v4Rol(BtLetra.bodyStrong).foregroundStyle(colores.text1)
                    Text(i.predeterminada ? "\(i.direccion) · Predeterminada" : i.direccion)
                        .v4Rol(BtLetra.callout)
                        .foregroundStyle(colores.text2)
                    if let error = i.ultimoError {
                        Text(error).v4Rol(BtLetra.callout).foregroundStyle(colores.warn)
                    }
                }
                .multilineTextAlignment(.leading)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
                IconoBT("ph_caret_right", tam: 20).foregroundStyle(colores.text2)
            }
            .padding(BtEspacio.s4)
            .background(colores.surface2, in: RoundedRectangle(cornerRadius: BtRadio.md, style: .continuous))
            .contentShape(Rectangle())
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(.isButton)
    }
}

@MainActor
private struct TaquillaImpresoraFormulario: View {
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar

    @State private var modelo: ImpresionModelo
    private let id: String?
    @State private var nombre: String
    @State private var direccion: String
    @State private var perfil: String
    @State private var confirmarBaja = false

    init(modelo: ImpresionModelo, actual: Impresora?) {
        self._modelo = State(initialValue: modelo)
        self.id = actual?.id
        self._nombre = State(initialValue: actual?.nombre ?? "")
        self._direccion = State(initialValue: actual?.direccion ?? "")
        self._perfil = State(initialValue: actual?.perfil ?? "")
    }

    /// Siempre lo último del servidor: «Hacer predeterminada» la cambia con la hoja abierta.
    private var actual: Impresora? { return modelo.impresoras.first { (i: Impresora) -> Bool in i.id == id } }

    private var sinCambios: Bool {
        guard let actual, let destino = ImpresionReglas.leerDireccion(direccion) else { return false }
        return nombre.trimmingCharacters(in: .whitespacesAndNewlines) == actual.nombre && perfil == actual.perfil
            && destino.host == actual.host && destino.puerto == actual.puerto
    }

    private var puedeGuardar: Bool {
        return !nombre.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && !perfil.isEmpty && !sinCambios
            && ImpresionReglas.leerDireccion(direccion) != nil && !modelo.guardando
    }

    private var errorDeDireccion: String? {
        return direccion.isEmpty || ImpresionReglas.leerDireccion(direccion) != nil ? nil : "Escríbela así: 192.168.1.50"
    }

    var body: some View {
        let colores: BtColores = piel.bt
        ScrollView {
            VStack(alignment: .leading, spacing: BtEspacio.s4) {
                Text(id == nil ? "Agregar impresora" : "Impresora")
                    .v4Rol(BtLetra.headline)
                    .foregroundStyle(colores.text1)
                    .accessibilityAddTraits(.isHeader)
                CampoBT(titulo: "Nombre", texto: $nombre, marcador: "Caja 1", tamano: 17)
                CampoBT(
                    titulo: "Dirección IP", texto: $direccion, marcador: "192.168.1.50", teclado: .numbersAndPunctuation,
                    mayusculas: .never, corregir: false, error: errorDeDireccion,
                    ayuda: "Sale en la hoja de prueba que imprime la propia impresora.", tamanoAyuda: 16, tamano: 17
                )
                VStack(alignment: .leading, spacing: 0) {
                    Text("Tipo").v4Rol(BtLetra.bodyStrong).foregroundStyle(colores.text1)
                    ForEach(modelo.tipos, id: \.clave) { (t: TipoDeImpresora) in
                        ImpresionFilaElegible(titulo: t.nombre, detalle: nil, elegida: t.clave == perfil) { perfil = t.clave }
                    }
                }
                if let actual { acciones(actual) }
                if let error = modelo.errorAlGuardar { BannerAviso(texto: error, tipo: .error, tamano: 16) }
            }
            .padding(BtEspacio.margen)
            .frame(maxWidth: 560, alignment: .leading)
            .frame(maxWidth: .infinity)
        }
        .scrollDismissesKeyboard(.interactively)
        .background(colores.canvas.ignoresSafeArea())
        .safeAreaInset(edge: .bottom, spacing: 0) {
            TaquillaBarraInferior(enFilaApaisado: true) {
                BotonBT(titulo: "Guardar", estilo: .primario, cargando: modelo.guardando, alto: BtTamano.botonQuiosco) {
                    Task { await guardar() }
                }
                .disabled(!puedeGuardar)
                .accessibilityIdentifier("taquilla.impresora.guardar")
                TaquillaBotonCancelar { cerrar() }
                    .disabled(modelo.guardando || modelo.imprimiendo)
            }
        }
        .interactiveDismissDisabled(modelo.guardando || modelo.imprimiendo)
        .task {
            await modelo.cargarTipos()
            // El primero del catálogo es el más común (ESC/POS de 80 mm).
            if perfil.isEmpty { perfil = modelo.tipos.first?.clave ?? "" }
        }
    }

    @ViewBuilder
    private func acciones(_ actual: Impresora) -> some View {
        // Prueba lo guardado, no lo que se está escribiendo.
        BotonBT(
            titulo: modelo.imprimiendo ? "Imprimiendo…" : "Imprimir una prueba", estilo: .secundario, icono: "ph_file_text",
            cargando: modelo.imprimiendo, alto: BtTamano.botonQuiosco
        ) {
            Task { await modelo.probar(actual) }
        }
        .disabled(!sinCambios)
        .accessibilityIdentifier("taquilla.impresora.probar")
        ImpresionAviso(paso: modelo.paso)
        if !actual.predeterminada {
            BotonBT(titulo: "Hacer predeterminada", estilo: .secundario, alto: BtTamano.botonQuiosco) {
                Task { await modelo.hacerPredeterminada(actual.id) }
            }
            .disabled(modelo.guardando)
        }
        BotonBT(
            titulo: confirmarBaja ? "Sí, quitar \(actual.nombre)" : "Quitar impresora", estilo: .secundario, peligro: true,
            alto: BtTamano.botonQuiosco
        ) {
            if !confirmarBaja {
                confirmarBaja = true
                return
            }
            Task { if await modelo.quitar(actual.id) { cerrar() } }
        }
        .disabled(modelo.guardando || modelo.imprimiendo)
    }

    private func guardar() async {
        guard let destino = ImpresionReglas.leerDireccion(direccion) else { return }
        let listo: Bool = await modelo.guardar(
            id: id, nombre: nombre, host: destino.host, puerto: destino.puerto, perfil: perfil
        )
        if listo { cerrar() }
    }
}

private struct ImpresionFilaElegible: View {
    @Environment(\.piel) private var piel
    let titulo: String
    let detalle: String?
    let elegida: Bool
    let accion: () -> Void

    var body: some View {
        let colores: BtColores = piel.bt
        Button(action: accion) {
            HStack(spacing: BtEspacio.s3) {
                IconoBT(elegida ? "ph_check_circle" : "ph_circle", tam: 24, relleno: elegida)
                    .foregroundStyle(elegida ? piel.acento : colores.text2)
                VStack(alignment: .leading, spacing: 2) {
                    Text(titulo).v4Rol(BtLetra.bodyStrong).foregroundStyle(colores.text1)
                    if let detalle { Text(detalle).v4Rol(BtLetra.callout).foregroundStyle(colores.text2) }
                }
                .multilineTextAlignment(.leading)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .padding(.vertical, BtEspacio.s2)
            .frame(minHeight: 56)
            .contentShape(Rectangle())
        }
        .buttonStyle(EstiloPresionado())
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(elegida ? [.isButton, .isSelected] : .isButton)
    }
}

private struct ImpresionAviso: View {
    let paso: PasoDeImpresion

    var body: some View {
        switch paso {
        case .nada, .imprimiendo: EmptyView()
        case .salio(let aviso):
            BannerAviso(texto: aviso ?? "Listo. Ya salió de la impresora.", tipo: aviso == nil ? .exito : .aviso, tamano: 16)
        case .noSalio(let mensaje): BannerAviso(texto: mensaje, tipo: .error, tamano: 16)
        case .duda(let mensaje): BannerAviso(texto: mensaje, tipo: .aviso, tamano: 16)
        }
    }
}
