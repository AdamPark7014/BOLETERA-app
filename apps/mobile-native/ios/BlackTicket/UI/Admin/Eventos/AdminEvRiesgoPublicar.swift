import Observation
import SwiftUI

// M-EVENTOS (iOS) · Publicar con la lista de comprobación. Gemelo de `HojaDePublicar.kt`: la lista de lo que revisa el servidor
// (recinto, mapa, ventana de venta, zonas, pagos, reembolso, imágenes, canales, cupo), lo que bloquea primero y, en cada punto,
// el botón que lo arregla. «Publicar evento» solo se enciende con la lista en verde; si el servidor aun así dice que falta algo
// (400 con `blockers`), se enumera y la lista se vuelve a leer. Antes de publicar de verdad hay una confirmación.
// «Igualar el cupo al mapa» lo resuelve la propia hoja; los demás arreglos los abre quien la presenta (`alArreglar`).
// La piel es la v4 (`50-editar-evento`, `52-publicar`): las piezas viven en `UI/V4/V4AdminEditarEvento.swift`.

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
        V4AdminHoja(titulo: tituloDeLaHoja, subtitulo: evento.titulo) {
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
            V4AdminNota(texto: aviso, tono: .aviso)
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
                V4AdminNota(texto: ok, tono: .ok)
            }
            if let f = modelo.errorDelCupo {
                V4AdminNota(texto: f.mensaje, tono: .malo)
            }
            if !modelo.bloqueos.isEmpty {
                bloqueosDelServidor
            }
            tarjetaDeLosPuntos(lista)
        } else if let f = modelo.fallo {
            falloDeLaRevision(f)
        } else {
            V4AdminCargando(texto: "Revisando el evento…")
        }
    }

    private func tarjetaDePublicado(_ hecho: AdminEvPublicado) -> some View {
        let c: V4Colores = piel.v4
        return V4Tarjeta(relleno: V4Espacio.s5, radio: V4Radio.xl) {
            HStack(alignment: .top, spacing: V4Espacio.s3) {
                V4Glifo("check-circle", .relleno, tam: 32)
                    .foregroundStyle(c.ok)
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: V4Espacio.s1) {
                    Text("Evento publicado")
                        .font(Font.custom(V4Fuente.anchoSemibold, size: 20, relativeTo: .title3))
                        .foregroundStyle(c.tx)
                    Text(AdminEvRiesgoReglas.textoDePublicado(hecho))
                        .font(V4Rol.cuerpo.font)
                        .foregroundStyle(c.tx2)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .accessibilityElement(children: .combine)
        }
    }

    private func resumen(_ lista: AdminEvListaDePublicacion) -> some View {
        V4AdminResumenDeRevision(
            titular: V4AdminEdicionLogica.titularDeLaRevision(lista, borrador: evento.esBorrador),
            parte: AdminEvRiesgoReglas.parteCumplida(lista),
            detalle: AdminEvRiesgoReglas.textoDelAvance(lista),
            bloquea: lista.bloqueos > 0, avisa: lista.avisos > 0)
    }

    private func avisoDeRevision(_ f: AdminEvRiesgoFallo) -> some View {
        V4AdminAvisoActualizar(texto: "Esto es lo último que alcancé a ver. \(f.mensaje)") {
            Task { await modelo.cargar() }
        }
    }

    /// La hoja no pudo ni abrir. «Reintentar» solo donde reintentar puede servir (no con un 403 ni con la sesión vencida).
    private func falloDeLaRevision(_ f: AdminEvRiesgoFallo) -> some View {
        let sePuedeReintentar: Bool = f.clase == .general || f.clase == .sinSenal
        let glifo: String = f.clase == .sinSenal ? "wifi-slash" : (f.clase == .general ? "warning" : "prohibit")
        let tono: V4TonoChip = f.clase == .general ? .malo : .aviso
        if sePuedeReintentar {
            return V4AdminMensaje(
                glifo: glifo, titulo: f.titulo, detalle: f.mensaje, tono: tono, accionTitulo: "Reintentar",
                accion: { Task { await modelo.cargar() } })
        }
        return V4AdminMensaje(glifo: glifo, titulo: f.titulo, detalle: f.mensaje, tono: tono)
    }

    private var bloqueosDelServidor: some View {
        VStack(alignment: .leading, spacing: V4Espacio.s2) {
            V4AdminNota(texto: "Todavía no se puede publicar. Falta esto:", tono: .malo)
            AdminEvRiesgoLista(items: modelo.bloqueos)
                .padding(.horizontal, V4Espacio.s2)
        }
    }

    private func tarjetaDeLosPuntos(_ lista: AdminEvListaDePublicacion) -> some View {
        let puntos: [AdminEvPunto] = lista.ordenados
        let trabajando: Bool = modelo.igualando || modelo.publicando
        return V4AdminGrupo {
            ForEach(Array(puntos.enumerated()), id: \.element.id) { (item: (offset: Int, element: AdminEvPunto)) in
                if item.offset > 0 { V4AdminFilete(sangria: V4Espacio.s4) }
                V4AdminPuntoDeRevision(punto: item.element, trabajando: trabajando) { (arreglo: AdminEvArreglo) in
                    arreglar(arreglo)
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
        let c: V4Colores = piel.v4
        if modelo.publicado != nil {
            V4AdminPieDeHoja {
                V4Boton(titulo: "Listo") {
                    cerrar()
                }
            }
        } else if evento.esBorrador {
            V4AdminPieDeHoja {
                if let e = modelo.errorAlPublicar {
                    V4AdminNota(texto: e.mensaje, tono: .malo)
                }
                if let falta = textoDeLaFalta {
                    Text(falta)
                        .font(Font.custom(V4Fuente.semibold, size: 15, relativeTo: .subheadline))
                        .foregroundStyle(modelo.lista?.listo == false ? c.bad : c.tx2)
                        .fixedSize(horizontal: false, vertical: true)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                V4Boton(titulo: "Publicar evento", glifo: "broadcast", cargando: modelo.publicando) {
                    confirmando = true
                }
                .disabled(!modelo.sePuedePublicar && !modelo.publicando)
            }
        } else {
            V4AdminPieDeHoja {
                V4Boton(titulo: "Cerrar", estilo: .secundario) {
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
