import Observation
import SwiftUI

// M-EVENTOS (iOS) · Publicar con la lista de comprobación. Gemelo de `HojaDePublicar.kt`: la lista de lo que revisa el servidor
// (recinto, mapa, ventana de venta, zonas, pagos, reembolso, imágenes, canales, cupo), lo que bloquea primero y, en cada punto,
// el botón que lo arregla. «Publicar evento» solo se enciende con la lista en verde; si el servidor aun así dice que falta algo
// (400 con `blockers`), se enumera y la lista se vuelve a leer. Antes de publicar de verdad hay una confirmación.
// «Igualar el cupo al mapa» lo resuelve la propia hoja; los demás arreglos los abre quien la presenta (`alArreglar`).

// MARK: Modelo

@MainActor @Observable
final class AdminEvRiesgoPublicarModelo {
    let evento: AdminEvEditable
    let servicio: AdminEventosServicio

    /// La última lista leída. Si una lectura nueva falla, se queda la anterior y se avisa.
    var lista: AdminEvListaDePublicacion? = nil
    var cargando: Bool = false
    var fallo: AdminEvRiesgoFallo? = nil
    var igualando: Bool = false
    var publicando: Bool = false
    var avisoDelCupo: String? = nil
    var errorDelCupo: AdminEvRiesgoFallo? = nil
    var errorAlPublicar: AdminEvRiesgoFallo? = nil
    /// Lo que el servidor dijo que falta al rechazar «publicar».
    var bloqueos: [String] = []
    var publicado: AdminEvPublicado? = nil
    /// Se llama cuando el cupo del evento ya quedó igualado al mapa: el evento cambió, así que quien presenta la hoja vuelve a leer
    /// el evento y su resumen (la ficha mostraba el cupo de antes).
    var alIgualarElCupo: (() -> Void)? = nil
    private var generacion: Int = 0

    init(evento: AdminEvEditable, servicio: AdminEventosServicio) {
        self.evento = evento
        self.servicio = servicio
    }

    var sePuedePublicar: Bool {
        let ocupado: Bool = cargando || igualando || publicando || publicado != nil
        return AdminEvRiesgoReglas.sePuedePublicar(lista: lista, esBorrador: evento.esBorrador, ocupado: ocupado)
    }

    /// Lee la lista de comprobación. La última lectura manda: una respuesta vieja que llega tarde no pisa a la nueva.
    func cargar() async {
        generacion += 1
        let mia: Int = generacion
        cargando = true
        defer {
            if mia == generacion { cargando = false }
        }
        do {
            let nueva: AdminEvListaDePublicacion = try await servicio.listaDePublicacion(evento.id)
            if mia != generacion { return }
            lista = nueva
            fallo = nil
            if nueva.listo { bloqueos = [] }
        } catch {
            if esCancelacion(error) || mia != generacion { return }
            fallo = AdminEvRiesgoFallo.de(error)
        }
    }

    /// «Igualar el cupo al mapa»: lo único de la lista que arregla la propia hoja. Con otra acción en curso no hace nada.
    func igualarAforo() async {
        if igualando || publicando || publicado != nil { return }
        igualando = true
        errorDelCupo = nil
        avisoDelCupo = nil
        defer { igualando = false }
        do {
            try await servicio.igualarAforo(evento.id)
            avisoDelCupo = "Cupo igualado al mapa."
            alIgualarElCupo?()
        } catch {
            if esCancelacion(error) { return }
            errorDelCupo = AdminEvRiesgoFallo.de(error)
        }
        await cargar()
    }

    /// Publica. Solo con la lista en verde: sin ella (o con otra acción en curso) no manda nada. Devuelve lo publicado, o `nil`.
    func publicar() async -> AdminEvPublicado? {
        if !sePuedePublicar { return nil }
        publicando = true
        bloqueos = []
        errorAlPublicar = nil
        errorDelCupo = nil
        avisoDelCupo = nil
        defer { publicando = false }
        do {
            let hecho: AdminEvPublicado = try await servicio.publicar(evento.id)
            publicado = hecho
            return hecho
        } catch {
            if let api = error as? ApiError {
                bloqueos = AdminEvEdicion.bloqueosDeUnRechazo(api.cuerpo)
            }
            if bloqueos.isEmpty {
                errorAlPublicar = AdminEvRiesgoFallo.de(
                    error, dudaSi: "Antes de volver a intentarlo, revisa si el evento ya quedó publicado.")
            }
            await cargar()
            return nil
        }
    }
}

// MARK: Un punto de la lista

/// Un punto de la lista: icono y color por estado, lo que dice el servidor y, si hay cómo arreglarlo, su botón.
struct AdminEvRiesgoPuntoFila: View {
    @Environment(\.piel) private var piel
    let punto: AdminEvPunto
    let trabajando: Bool
    let alArreglar: (AdminEvArreglo) -> Void

    private var color: Color {
        let colores: BtColores = piel.bt
        if punto.bloquea { return colores.danger }
        if punto.avisa { return colores.warn }
        return colores.success
    }

    private var icono: String {
        if punto.bloquea { return "ph_warning_octagon" }
        if punto.avisa { return "ph_warning" }
        return "ph_check_circle"
    }

    private var estadoParaVoz: String {
        if punto.bloquea { return "Falta" }
        if punto.avisa { return "Aviso" }
        return "En orden"
    }

    var body: some View {
        let colores: BtColores = piel.bt
        let arreglo: AdminEvArreglo = AdminEvEdicion.arregloDelPunto(punto)
        let textoDelBoton: String = AdminEvRiesgoReglas.textoDelArreglo(arreglo, etiquetaDelServidor: punto.accion?.etiqueta)
        HStack(alignment: .top, spacing: Esp.m) {
            IconoBT(icono, tam: 24, relleno: true)
                .foregroundStyle(color)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: Esp.mini) {
                Text(punto.titulo)
                    .btRol(BtLetra.bodyStrong)
                    .foregroundStyle(colores.text1)
                    .fixedSize(horizontal: false, vertical: true)
                    .accessibilityLabel("\(estadoParaVoz): \(punto.titulo)")
                if !punto.mensaje.isEmpty {
                    Text(punto.mensaje)
                        .btRol(BtLetra.callout)
                        .foregroundStyle(colores.text2)
                        .fixedSize(horizontal: false, vertical: true)
                }
                if !punto.detalle.isEmpty {
                    Text(punto.detalle)
                        .btRol(BtLetra.callout)
                        .foregroundStyle(colores.text2)
                        .fixedSize(horizontal: false, vertical: true)
                }
                if AdminEvRiesgoReglas.llevaBoton(punto) {
                    BotonBT(titulo: textoDelBoton, estilo: .secundario) {
                        alArreglar(arreglo)
                    }
                    .disabled(trabajando)
                    .padding(.top, Esp.s)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

// MARK: La hoja

@MainActor
struct AdminEvPublicarHoja: View {
    let evento: AdminEvEditable
    let servicio: AdminEventosServicio
    let alArreglar: (AdminEvArreglo) -> Void
    let alPublicar: (AdminEvPublicado) -> Void

    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar
    @State private var modelo: AdminEvRiesgoPublicarModelo
    @State private var confirmando: Bool = false

    init(
        evento: AdminEvEditable,
        servicio: AdminEventosServicio,
        alArreglar: @escaping (AdminEvArreglo) -> Void,
        alPublicar: @escaping (AdminEvPublicado) -> Void,
        alIgualarElCupo: @escaping () -> Void = {}
    ) {
        self.evento = evento
        self.servicio = servicio
        self.alArreglar = alArreglar
        self.alPublicar = alPublicar
        let modeloNuevo = AdminEvRiesgoPublicarModelo(evento: evento, servicio: servicio)
        modeloNuevo.alIgualarElCupo = alIgualarElCupo
        self._modelo = State(initialValue: modeloNuevo)
    }

    private var tituloDeLaHoja: String {
        if modelo.publicado != nil || !evento.esBorrador { return "Publicación" }
        return "Publicar evento"
    }

    var body: some View {
        AdminHojaMarco(titulo: tituloDeLaHoja, subtitulo: evento.titulo) {
            contenido
        }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            pie
        }
        .interactiveDismissDisabled(modelo.publicando)
        .task { await modelo.cargar() }
        .hojaConfirmacion(
            $confirmando,
            titulo: "¿Publicar «\(evento.titulo)»?",
            mensaje: "Desde este momento la gente lo ve y puede comprar. Lo que cambies después se aplica a la venta en vivo.",
            textoAccion: "Publicar ahora"
        ) {
            publicar()
        }
    }

    // MARK: Contenido

    @ViewBuilder private var contenido: some View {
        if let hecho = modelo.publicado {
            tarjetaDePublicado(hecho)
        } else if let aviso = AdminEvRiesgoReglas.avisoDelEstado(evento.estado) {
            AdminV2Aviso(texto: aviso, tipo: .aviso)
        }
        cuerpoDeLaLista
    }

    @ViewBuilder private var cuerpoDeLaLista: some View {
        if let lista = modelo.lista {
            if let f = modelo.fallo {
                avisoDeRevision(f)
            }
            resumen(lista)
            if let ok = modelo.avisoDelCupo {
                AdminV2Aviso(texto: ok, tipo: .exito)
            }
            if let f = modelo.errorDelCupo {
                AdminV2Aviso(texto: f.mensaje, tipo: .error)
            }
            if !modelo.bloqueos.isEmpty {
                bloqueosDelServidor
            }
            tarjetaDeLosPuntos(lista)
        } else if let f = modelo.fallo {
            AdminEvRiesgoFalloVista(fallo: f) {
                Task { await modelo.cargar() }
            }
        } else {
            AdminEvRiesgoCargando(texto: "Revisando el evento…")
        }
    }

    private func tarjetaDePublicado(_ hecho: AdminEvPublicado) -> some View {
        let colores: BtColores = piel.bt
        return AdminEvRiesgoCaja {
            HStack(alignment: .top, spacing: Esp.m) {
                IconoBT("ph_check_circle", tam: 32, relleno: true)
                    .foregroundStyle(colores.success)
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: Esp.mini) {
                    Text("Evento publicado")
                        .btRol(BtLetra.headline)
                        .foregroundStyle(colores.text1)
                    Text(AdminEvRiesgoReglas.textoDePublicado(hecho))
                        .btRol(BtLetra.callout)
                        .foregroundStyle(colores.text2)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
        }
    }

    private func colorDelResumen(_ lista: AdminEvListaDePublicacion) -> Color {
        let colores: BtColores = piel.bt
        if lista.bloqueos > 0 { return colores.danger }
        if lista.avisos > 0 { return colores.warn }
        return colores.success
    }

    private func resumen(_ lista: AdminEvListaDePublicacion) -> some View {
        let colores: BtColores = piel.bt
        let color: Color = colorDelResumen(lista)
        let parte: Double = AdminEvRiesgoReglas.parteCumplida(lista)
        return AdminEvRiesgoCaja {
            Text(lista.resumen)
                .btRol(BtLetra.bodyStrong)
                .foregroundStyle(color)
                .fixedSize(horizontal: false, vertical: true)
            AdminEvRiesgoBarra(parte: parte, color: color)
            Text(AdminEvRiesgoReglas.textoDelAvance(lista))
                .btRol(BtLetra.callout)
                .foregroundStyle(colores.text2)
        }
    }

    private func avisoDeRevision(_ f: AdminEvRiesgoFallo) -> some View {
        VStack(alignment: .leading, spacing: Esp.s) {
            AdminV2Aviso(
                texto: "No pude actualizar la lista; esto es lo último que alcancé a ver. \(f.mensaje)", tipo: .aviso)
            BotonBT(titulo: "Reintentar", estilo: .texto, icono: "ph_arrow_clockwise") {
                Task { await modelo.cargar() }
            }
        }
    }

    private var bloqueosDelServidor: some View {
        VStack(alignment: .leading, spacing: Esp.s) {
            AdminV2Aviso(texto: "Todavía no se puede publicar. Falta esto:", tipo: .error)
            AdminEvRiesgoLista(items: modelo.bloqueos)
        }
    }

    private func tarjetaDeLosPuntos(_ lista: AdminEvListaDePublicacion) -> some View {
        let puntos: [AdminEvPunto] = lista.ordenados
        let ultimo: String = puntos.last?.id ?? ""
        let trabajando: Bool = modelo.igualando || modelo.publicando
        return AdminEvRiesgoCaja(espacio: Esp.s) {
            ForEach(puntos) { (p: AdminEvPunto) in
                AdminEvRiesgoPuntoFila(punto: p, trabajando: trabajando) { (arreglo: AdminEvArreglo) in
                    arreglar(arreglo)
                }
                if p.id != ultimo {
                    AdminEvRiesgoLinea()
                }
            }
        }
    }

    // MARK: Pie fijo

    /// Lo que se dice junto al botón mientras no se puede publicar.
    private var textoDeLaFalta: String? {
        if modelo.publicando { return nil }
        if modelo.lista == nil && modelo.fallo != nil {
            return "No pude revisar el evento. Reintenta arriba para poder publicar."
        }
        return AdminEvRiesgoReglas.faltaParaPublicar(modelo.lista)
    }

    @ViewBuilder private var pie: some View {
        if modelo.publicado != nil {
            AdminEvPieFijo {
                BotonBT(titulo: "Listo") {
                    cerrar()
                }
            }
        } else if evento.esBorrador {
            AdminEvPieFijo {
                if let e = modelo.errorAlPublicar {
                    AdminV2Aviso(texto: e.mensaje, tipo: .error)
                }
                if let falta = textoDeLaFalta {
                    Text(falta)
                        .btRol(BtLetra.callout)
                        .foregroundStyle(piel.bt.text2)
                        .fixedSize(horizontal: false, vertical: true)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                BotonBT(titulo: "Publicar evento", icono: "ph_broadcast", cargando: modelo.publicando) {
                    confirmando = true
                }
                .disabled(!modelo.sePuedePublicar && !modelo.publicando)
            }
        } else {
            AdminEvPieFijo {
                BotonBT(titulo: "Cerrar", estilo: .secundario) {
                    cerrar()
                }
            }
        }
    }

    // MARK: Acciones

    /// «Igualar el cupo» lo hace esta hoja; lo demás lo abre quien la presentó.
    private func arreglar(_ arreglo: AdminEvArreglo) {
        if arreglo == AdminEvArreglo.igualarAforo {
            Task { await modelo.igualarAforo() }
        } else {
            alArreglar(arreglo)
        }
    }

    /// Después de la confirmación. El modelo no manda nada si la lista no está en verde.
    private func publicar() {
        Task {
            let hecho: AdminEvPublicado? = await modelo.publicar()
            if let hecho { alPublicar(hecho) }
        }
    }
}
