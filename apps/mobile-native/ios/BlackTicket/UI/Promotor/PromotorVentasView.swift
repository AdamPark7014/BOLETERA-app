import SwiftUI

/// Un CSV de ventas ya guardado en la carpeta temporal, listo para el botón de compartir (`ShareLink`).
struct PromotorArchivoListo: Identifiable, Equatable {
    let id = UUID()
    let url: URL
    let nombre: String
}

/// Ventas del evento abierto: avance de venta, ritmo, cada zona (de la que más dejó a la que menos), los botones de compartir y de
/// CSV, ventas por tipo y por día y el estado de cuenta. El diseño es el de v4 (`UI/V4/V4PromotorVentas.swift`); aquí vive la carga, los
/// estados y el archivo. El porcentaje sale de `Formato.pct`, igual que en el admin.
@MainActor
struct PromotorVentasView: View {
    @Environment(\.api) private var api
    @Environment(\.scenePhase) private var fase

    let evento: PromotorEvento
    let eventos: PromotorEventosModelo
    let resumen: PromotorResumenModelo
    /// El saludo, el renglón de apoyo y el selector de evento que van arriba de la pantalla.
    let cabecera: V4PromotorCabecera

    /// Ventas por tipo de comprador: se piden solo con Ventas a la vista y se refrescan junto con el resumen.
    @State private var tipos = PromotorTiposModelo()
    /// Cada zona por canal, tipo y día: igual, solo con Ventas a la vista.
    @State private var cruce = PromotorCruceModelo()
    @State private var metrica: PromotorMetrica = .boletos
    @State private var preparando = false
    @State private var archivo: PromotorArchivoListo?
    @State private var mensaje: MensajeHoja?
    /// «Estado de cuenta» del evento. Es lo único extra del promotor: todo lo demás de la operación (venta en vivo, avísame,
    /// lista de espera, meta, cupones) vive en `admin/*`, `metrics/*` y `campaigns/*`, que el API no le abre (solo `promoter/*`).
    @State private var estadoDeCuentaAbierto = false
    /// Ancho de la zona de contenido: hasta que se mide se supone un teléfono de pie (una columna).
    @State private var ancho: CGFloat = 390

    var body: some View {
        V4PromotorPagina(alRefrescar: { await refrescar() }) {
            cabecera
            V4PromotorAvisoRefresco(resumen: resumen)
            contenido
            if resumen.eventoId == evento.id, resumen.estado.valor != nil {
                V4PromotorActualizado(
                    actualizado: resumen.actualizado,
                    refrescando: resumen.refrescando,
                    alActualizar: reintentar
                )
            }
        }
        .background(
            GeometryReader { (geo: GeometryProxy) in
                Color.clear.preference(key: PromotorAnchoClave.self, value: geo.size.width)
            }
        )
        .onPreferenceChange(PromotorAnchoClave.self) { (nuevo: CGFloat) in
            if nuevo > 0 && nuevo != ancho { ancho = nuevo }
        }
        .promotorVigilar(eventoId: evento.id, eventos: eventos, resumen: resumen, tambien: recargarTipos)
        .task(id: "\(evento.id)|\(fase == .active)") {
            // Con la app en segundo plano no se pide nada; al volver se pide de inmediato y sigue cada 30 s.
            guard fase == .active else { return }
            await tipos.vigilar(api: api, eventoId: evento.id)
        }
        .task(id: "cruce|\(evento.id)|\(fase == .active)") {
            guard fase == .active else { return }
            await cruce.vigilar(api: api, eventoId: evento.id)
        }
        .hojaMensaje($mensaje)
        .sheet(isPresented: $estadoDeCuentaAbierto) {
            PromotorEstadoCuentaView(eventoId: evento.id, titulo: evento.titulo)
        }
        .onChange(of: evento.id) { _, _ in
            // Otro evento: el archivo del anterior ya no sirve.
            soltarArchivo()
        }
        .onDisappear { soltarArchivo() }
    }

    // MARK: Estados

    @ViewBuilder
    private var contenido: some View {
        if resumen.eventoId != evento.id {
            V4PromotorEsqueleto(texto: "Cargando ventas…", conSelector: false)
        } else {
            switch resumen.estado {
            case .inicial, .cargando:
                V4PromotorEsqueleto(texto: "Cargando ventas…", conSelector: false)
            case .fallo(let detalle, let sinSenal):
                V4PromotorEstadoVacio(
                    titulo: sinSenal
                        ? (PromotorEstadosLista.titulo(.sinSenal) ?? "Sin señal")
                        : "No pudimos cargar las ventas",
                    detalle: sinSenal ? PromotorEstadosLista.detalleSinSenal : detalle,
                    estado: sinSenal ? .sinSenal : .errorServidor,
                    conSoporte: false,
                    alActualizar: reintentar
                )
            case .listo(let datos):
                V4PromotorVentasContenido(
                    datos: datos,
                    tipos: tipos,
                    cruce: cruce,
                    eventoId: evento.id,
                    titulo: evento.titulo,
                    dosColumnas: PromotorMedidas.usaDosColumnas(ancho: ancho),
                    metrica: $metrica,
                    preparando: preparando,
                    archivo: archivo,
                    alPrepararCsv: prepararCsv,
                    alAbrirEstadoDeCuenta: { estadoDeCuentaAbierto = true }
                )
            }
        }
    }

    private func reintentar() {
        Task { @MainActor in
            await refrescar()
        }
    }

    /// Al jalar o tocar «Actualizar» también se vuelven a pedir los tipos de comprador.
    private func refrescar() async {
        await resumen.cargar(api: api, eventoId: evento.id)
        await recargarTipos()
    }

    private func recargarTipos() async {
        await tipos.cargar(api: api, eventoId: evento.id)
        await cruce.cargar(api: api, eventoId: evento.id)
    }

    // MARK: CSV

    /// Baja el CSV (`promoter/events/:id/sales.csv`) a la carpeta temporal. Después aparece «Archivo listo» con el botón
    /// de compartir de iOS (en dos pasos para que el archivo ya exista cuando la persona elige a dónde mandarlo).
    private func prepararCsv() {
        guard !preparando else { return }
        preparando = true
        let cliente = api
        let id = evento.id
        let slug = resumen.estado.valor?.evento.slug
        let titulo = evento.titulo
        Task { @MainActor in
            do {
                let url = try await PromotorExportador.prepararVentas(
                    api: cliente, eventoId: id, slug: slug, titulo: titulo
                )
                Haptica.exito()
                soltarArchivo()
                archivo = PromotorArchivoListo(url: url, nombre: url.lastPathComponent)
                // Sin hoja que avise cuándo se cerró: el archivo temporal se borra solo pasado un rato.
                PromotorArchivos.borrarDespues(url, segundos: 600)
            } catch {
                if !esCancelacion(error) {
                    Haptica.error()
                    mensaje = MensajeHoja.error(textoDeError(error), titulo: "No se pudo preparar el archivo")
                }
            }
            preparando = false
        }
    }

    private func textoDeError(_ error: Error) -> String {
        if let propio = error as? PromotorArchivoError { return propio.mensaje }
        return mensajeDe(error)
    }

    /// Borra el archivo anterior (si lo hay) y deja la pantalla sin «Archivo listo».
    private func soltarArchivo() {
        if let actual = archivo {
            PromotorArchivos.borrarDespues(actual.url, segundos: 120)
            archivo = nil
        }
    }
}
