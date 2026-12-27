import SwiftUI

// M-EVENTOS (iOS) · el centro de edición de un evento: su encabezado, la revisión para publicarlo y una fila por cada cosa que se
// puede cambiar (datos, horarios, políticas, zonas, fases, tipos de comprador, canales, artistas y mapa). Gemelo de
// `EditarEventoPantalla` de Android. Cada fila abre una hoja; este centro es el ÚNICO que presenta hojas (una sola a la vez) y, tras
// cualquier cambio guardado, publicado, duplicado o cancelado, avisa a quien lo abrió con `alCambiar` y vuelve a leer el evento.
//
// Quien lo presenta lo cubre con `.fullScreenCover`:
//
//     .fullScreenCover(item: $editando) { (e: ...) in
//         AdminEvEditarView(eventoId: e.id, alCambiar: { lista.recargar() }, alVerRecintos: { recintos = true })
//     }

@MainActor
struct AdminEvEditarView: View {
    let eventoId: String
    let alCambiar: () -> Void
    let alVerRecintos: (() -> Void)?
    /// La hoja que se abre sola al entrar (los atajos «Revisar y publicar», «Duplicar» y «Cancelar» de la ficha del evento).
    let inicial: AdminEvEditarHoja?

    init(
        eventoId: String, inicial: AdminEvEditarHoja? = nil, alCambiar: @escaping () -> Void,
        alVerRecintos: (() -> Void)? = nil
    ) {
        self.eventoId = eventoId
        self.inicial = inicial
        self.alCambiar = alCambiar
        self.alVerRecintos = alVerRecintos
    }

    var body: some View {
        // El contenido va un nivel abajo para leer ya la piel v2 (Noche o Marfil) y no la de quien lo presenta.
        AdminEvEditarContenido(eventoId: eventoId, inicial: inicial, alCambiar: alCambiar, alVerRecintos: alVerRecintos)
            .pielV2()
    }
}

// MARK: Lo que las hojas le avisan al centro

struct AdminEvEditarSalidas {
    /// Una hoja guardó algo (datos, horarios, políticas, zonas, fases, tipos, canales o artistas).
    let alGuardar: () -> Void
    /// La revisión de publicación pidió arreglar algo: el centro cierra la hoja y abre la que toca.
    let alArreglar: (AdminEvArreglo) -> Void
    let alPublicar: (AdminEvPublicado) -> Void
    let alArte: (AdminEvResultadoPoster) -> Void
    /// Llega el id de la copia.
    let alDuplicar: (String) -> Void
    let alCancelar: () -> Void
    let alVerRecintos: (() -> Void)?
}

// MARK: La hoja que está abierta

/// Lee el evento del modelo en SU cuerpo: así, cuando una hoja que se queda abierta (zonas, fases) guarda y el centro vuelve a
/// leerlo, la hoja ve el evento nuevo sin cerrarse.
@MainActor
private struct AdminEvEditarHojaActiva: View {
    let hoja: AdminEvEditarHoja
    let modelo: AdminEvEditarModelo
    let servicio: AdminEventosServicio
    let salidas: AdminEvEditarSalidas

    var body: some View {
        if let ev = modelo.evento {
            hojaDe(ev)
        } else {
            EstadoCargandoView(texto: "Abriendo…")
        }
    }

    @ViewBuilder private func hojaDe(_ ev: AdminEvEditable) -> some View {
        switch hoja {
        case .datos:
            AdminEvDatosHoja(evento: ev, servicio: servicio, alGuardar: salidas.alGuardar)
        case .fechas:
            // No se presenta como hoja: el centro la muestra a pantalla completa.
            EmptyView()
        case .horarios:
            AdminEvHorariosHoja(evento: ev, servicio: servicio, alGuardar: salidas.alGuardar)
        case .politicas:
            AdminEvPoliticasHoja(evento: ev, servicio: servicio, alGuardar: salidas.alGuardar)
        case .zonas:
            AdminEvZonasHoja(evento: ev, servicio: servicio, alGuardar: salidas.alGuardar)
        case .fases:
            AdminEvFasesHoja(evento: ev, servicio: servicio, alGuardar: salidas.alGuardar)
        case .tipos:
            AdminEvTiposHoja(evento: ev, servicio: servicio, alGuardar: salidas.alGuardar)
        case .canales:
            AdminEvCanalesHoja(evento: ev, servicio: servicio, alGuardar: salidas.alGuardar)
        case .artistas:
            AdminEvArtistasHoja(evento: ev, servicio: servicio, alGuardar: salidas.alGuardar)
        case .mapa:
            AdminEvSecMapaHoja(evento: ev, servicio: servicio, alVerRecintos: salidas.alVerRecintos)
        case .arte:
            AdminEvArteHoja(eventoId: ev.id, titulo: ev.titulo, servicio: servicio, alTerminar: salidas.alArte)
        case .publicar:
            // «Igualar el cupo al mapa» cambia el evento sin cerrar la hoja: avisa igual que un guardado, y así la ficha y la
            // lista vuelven a leer el cupo.
            AdminEvPublicarHoja(
                evento: ev, servicio: servicio, alArreglar: salidas.alArreglar, alPublicar: salidas.alPublicar,
                alIgualarElCupo: salidas.alGuardar)
        case .duplicar:
            AdminEvDuplicarHoja(evento: ev, servicio: servicio, alDuplicar: salidas.alDuplicar)
        case .cancelar:
            AdminEvCancelarHoja(evento: ev, servicio: servicio, alCancelar: salidas.alCancelar)
        }
    }
}

// MARK: El centro

@MainActor
private struct AdminEvEditarContenido: View {
    let eventoId: String
    let inicial: AdminEvEditarHoja?
    let alCambiar: () -> Void
    let alVerRecintos: (() -> Void)?

    @Environment(\.api) private var api
    @Environment(\.piel) private var piel
    @Environment(\.dismiss) private var cerrar

    @State private var modelo: AdminEvEditarModelo = AdminEvEditarModelo()
    @State private var servicio: AdminEventosServicio? = nil
    /// El evento que se ve: el que se abrió, o la copia si se duplicó.
    @State private var idActual: String
    @State private var hoja: AdminEvEditarHoja? = nil
    /// «Fechas» ocupa la pantalla en lugar del centro.
    @State private var verFechas = false
    @State private var aviso: String? = nil
    /// La hoja de `inicial` se abre una sola vez, cuando el evento ya llegó.
    @State private var inicialAbierta = false

    init(
        eventoId: String, inicial: AdminEvEditarHoja?, alCambiar: @escaping () -> Void,
        alVerRecintos: (() -> Void)?
    ) {
        self.eventoId = eventoId
        self.inicial = inicial
        self.alCambiar = alCambiar
        self.alVerRecintos = alVerRecintos
        self._idActual = State(initialValue: eventoId)
    }

    // MARK: Cuerpo

    var body: some View {
        let c: V4Colores = piel.v4
        VStack(spacing: 0) {
            if verFechas, let ev = modelo.evento, let s = servicio {
                AdminEvFechasView(
                    evento: ev, servicio: s, alVolver: { verFechas = false }, alCambiar: { huboUnCambio() },
                    alQuitarEsteEvento: {
                        alCambiar()
                        cerrar()
                    },
                    alEditarFecha: { (id: String, destino: AdminEvEditarHoja?) in abrirFecha(id, destino) })
            } else {
                V4AdminBarraEdicion(titulo: tituloDeLaPantalla, alAtras: { cerrar() })
                pantalla
            }
        }
        .background(c.bg.ignoresSafeArea())
        .task(id: idActual) {
            await recargar()
            if !inicialAbierta, let destino = inicial, modelo.evento != nil {
                inicialAbierta = true
                abrir(destino)
            }
        }
        .sheet(item: $hoja) { (h: AdminEvEditarHoja) in
            contenidoDeHoja(h)
        }
    }

    private var tituloDeLaPantalla: String {
        if let ev = modelo.evento, !ev.sePuedeEditar { return "Evento" }
        return "Editar evento"
    }

    @ViewBuilder private var pantalla: some View {
        if let ev = modelo.evento, servicio != nil {
            listaDelEvento(ev)
        } else if let mensaje = modelo.mensajeDeError {
            if modelo.sinPermiso {
                V4AdminMensaje(
                    glifo: "prohibit", titulo: "Tu cuenta no puede abrir este evento", detalle: mensaje, tono: .aviso)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                V4AdminMensaje(
                    glifo: modelo.sinSenal ? "wifi-slash" : "warning",
                    titulo: modelo.sinSenal ? "Sin señal" : "No se pudo abrir el evento",
                    detalle: mensaje, tono: modelo.sinSenal ? .aviso : .malo, accionTitulo: "Reintentar",
                    accion: { Task { await recargar() } })
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        } else {
            V4AdminCargando(texto: "Abriendo el evento…")
                .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
    }

    // MARK: Lista

    private func listaDelEvento(_ ev: AdminEvEditable) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: V4Espacio.seccion) {
                VStack(alignment: .leading, spacing: V4Espacio.s4) {
                    if let mensaje = modelo.mensajeDeError {
                        V4AdminAvisoActualizar(texto: "No pudimos actualizar el evento. \(mensaje)") {
                            Task { await recargar() }
                        }
                    }
                    if let texto = aviso {
                        V4AdminNota(texto: texto, tono: .ok)
                    }
                    V4AdminEncabezadoEdicion(evento: ev)
                    avisosDelEstado(ev)
                    if ev.sePuedeEditar {
                        tarjetaDePublicacion(ev)
                    }
                }
                seccion("Evento", filas: filasDeEvento(ev))
                seccion("Venta", filas: filasDeVenta(ev))
                seccion("Más", filas: filasDeMas(ev))
            }
            .frame(maxWidth: Adaptable.anchoPanel, alignment: .leading)
            .frame(maxWidth: .infinity)
            .padding(.horizontal, V4Espacio.margen)
            .padding(.top, V4Espacio.s2)
            .padding(.bottom, V4Espacio.s8)
        }
        .scrollBounceBehavior(.basedOnSize)
        .refreshable { await recargar() }
    }

    private func seccion(_ titulo: String, filas: [FilaDeEdicion]) -> some View {
        VStack(alignment: .leading, spacing: V4Espacio.tituloContenido) {
            V4AdminTituloSeccion(titulo: titulo)
            V4AdminGrupo {
                ForEach(Array(filas.enumerated()), id: \.offset) { (item: (offset: Int, element: FilaDeEdicion)) in
                    if item.offset > 0 { V4AdminFilete() }
                    V4AdminFila(
                        glifo: item.element.glifo, color: item.element.color, titulo: item.element.titulo,
                        detalle: item.element.detalle, aviso: item.element.aviso, peligro: item.element.peligro,
                        modulo: AdminEvEditarContenido.modulos[item.element.clave],
                        identificador: "admin-editar-" + item.element.clave,
                        accion: alTocar(item.element.hoja, editable: item.element.editable))
                }
            }
        }
    }

    // MARK: Avisos

    @ViewBuilder private func avisosDelEstado(_ ev: AdminEvEditable) -> some View {
        if !ev.sePuedeEditar {
            if ev.estado == "CANCELLED" {
                V4AdminNota(texto: "Este evento está cancelado.", tono: .aviso)
            } else {
                V4AdminNota(texto: "Este evento ya terminó: solo se puede consultar o duplicar.", tono: .info)
            }
        } else if ev.tieneCompras {
            V4AdminNota(texto: "Ya tiene compras: el recinto no se puede cambiar, y el día se mueve desde Fechas.", tono: .aviso)
        } else if !ev.esBorrador {
            V4AdminNota(texto: "Este evento ya está publicado. Lo que cambies aquí lo ve la gente al momento.", tono: .info)
        }
    }

    // MARK: Publicación

    private func tarjetaDePublicacion(_ ev: AdminEvEditable) -> some View {
        let borrador: Bool = ev.esBorrador
        let lista: AdminEvListaDePublicacion? = modelo.publicacion
        let parte: Double? = lista.map { (l: AdminEvListaDePublicacion) -> Double in AdminEvRiesgoReglas.parteCumplida(l) }
        let anillo: String = lista.map { (l: AdminEvListaDePublicacion) -> String in V4AdminEdicionLogica.textoDelAnillo(l) } ?? "–"
        return V4AdminTarjetaDePublicacion(
            etiqueta: borrador ? "Publicación" : "Revisión del evento",
            titular: titularDeLaPublicacion(ev),
            apoyo: borrador ? "Mientras sea borrador, nadie lo ve ni puede comprar." : nil,
            parte: parte, textoDelAnillo: anillo,
            botonTitulo: borrador ? "Revisar y publicar" : "Ver la revisión"
        ) {
            hoja = .publicar
        }
    }

    /// Lo que falta, en palabras del evento (borrador: «para publicar»; publicado: «por corregir»).
    private func titularDeLaPublicacion(_ ev: AdminEvEditable) -> String {
        if let lista = modelo.publicacion {
            return V4AdminEdicionLogica.titularDeLaRevision(lista, borrador: ev.esBorrador)
        }
        if modelo.revisando { return "Revisando…" }
        return "Ábrela para ver qué falta."
    }

    // MARK: Filas

    /// El ícono 3D de cada fila, los mismos que Android y que «Gestionar». «Cancelar evento» se queda rojo y plano.
    private static let modulos: [String: String] = [
        "datos": "eventos", "fechas": "agregar_calendario", "horarios": "a_atorados", "politicas": "seguridad", "arte": "arte",
        "mapa": "recintos", "zonas": "cupones", "fases": "boletos", "tipos": "compradores", "canales": "taquilla",
        "artistas": "musica", "duplicar": "calendario",
    ]

    private struct FilaDeEdicion {
        let clave: String
        let glifo: String
        let color: Color
        let titulo: String
        var detalle: String? = nil
        var aviso: String? = nil
        var peligro: Bool = false
        let hoja: AdminEvEditarHoja
        let editable: Bool
    }

    private func alTocar(_ destino: AdminEvEditarHoja, editable: Bool) -> (() -> Void)? {
        if !editable { return nil }
        return { abrir(destino) }
    }

    private func abrir(_ destino: AdminEvEditarHoja) {
        if destino == .fechas { verFechas = true } else { hoja = destino }
    }

    /// Otra fecha del mismo evento se edita en esta misma pantalla; con `destino`, directo en esa hoja.
    private func abrirFecha(_ id: String, _ destino: AdminEvEditarHoja?) {
        verFechas = false
        aviso = nil
        if id != idActual { idActual = id }
        guard let destino else { return }
        Task {
            // Deja bajar la hoja de la fecha y espera a que llegue el evento que se va a editar.
            try? await Task.sleep(nanoseconds: 450_000_000)
            for _ in 0..<60 where modelo.evento?.id != id {
                try? await Task.sleep(nanoseconds: 200_000_000)
            }
            if modelo.evento?.id == id && idActual == id { hoja = destino }
        }
    }

    private func filasDeEvento(_ ev: AdminEvEditable) -> [FilaDeEdicion] {
        let ed: Bool = ev.sePuedeEditar
        let lista: AdminEvListaDePublicacion? = modelo.publicacion
        var filas: [FilaDeEdicion] = []
        filas.append(
            FilaDeEdicion(
                clave: "datos", glifo: "note-pencil", color: V4Modulos.azul, titulo: "Datos",
                aviso: V4AdminEdicionLogica.aviso(para: .datos, en: lista), hoja: .datos, editable: ed))
        if ed {
            filas.append(
                FilaDeEdicion(
                    clave: "fechas", glifo: "calendar-star", color: V4Modulos.azul, titulo: "Fechas", hoja: .fechas, editable: ed))
        }
        filas.append(
            FilaDeEdicion(
                clave: "horarios", glifo: "clock", color: V4Modulos.azul, titulo: "Horarios",
                aviso: V4AdminEdicionLogica.aviso(para: .horarios, en: lista), hoja: .horarios, editable: ed))
        filas.append(
            FilaDeEdicion(
                clave: "politicas", glifo: "shield-check", color: V4Modulos.azul, titulo: "Políticas",
                hoja: .politicas, editable: ed))
        if ed {
            filas.append(
                FilaDeEdicion(
                    clave: "arte", glifo: "image", color: V4Modulos.azul, titulo: "Arte del evento",
                    aviso: V4AdminEdicionLogica.aviso(para: .poster, en: lista), hoja: .arte, editable: ed))
        }
        filas.append(
            FilaDeEdicion(
                clave: "mapa", glifo: "map-trifold", color: V4Modulos.azul, titulo: "Mapa del recinto",
                aviso: V4AdminEdicionLogica.aviso(para: .mapa, en: lista), hoja: .mapa, editable: true))
        return filas
    }

    private func filasDeVenta(_ ev: AdminEvEditable) -> [FilaDeEdicion] {
        let ed: Bool = ev.sePuedeEditar
        let lista: AdminEvListaDePublicacion? = modelo.publicacion
        var filas: [FilaDeEdicion] = []
        filas.append(
            FilaDeEdicion(
                clave: "zonas", glifo: "tag", color: V4Modulos.esmeralda, titulo: "Zonas y precios",
                aviso: V4AdminEdicionLogica.aviso(para: .zonas, en: lista), hoja: .zonas, editable: true))
        filas.append(
            FilaDeEdicion(
                clave: "fases", glifo: "calendar-check", color: V4Modulos.esmeralda, titulo: "Fases de venta",
                hoja: .fases, editable: ed))
        filas.append(
            FilaDeEdicion(
                clave: "tipos", glifo: "users-three", color: V4Modulos.esmeralda, titulo: "Tipos de comprador",
                hoja: .tipos, editable: ed))
        filas.append(
            FilaDeEdicion(
                clave: "canales", glifo: "storefront", color: V4Modulos.esmeralda, titulo: "Canales de venta",
                aviso: V4AdminEdicionLogica.aviso(para: .canales, en: lista), hoja: .canales, editable: ed))
        filas.append(
            FilaDeEdicion(
                clave: "artistas", glifo: "microphone-stage", color: V4Modulos.esmeralda, titulo: "Artistas",
                hoja: .artistas, editable: ed))
        return filas
    }

    private func filasDeMas(_ ev: AdminEvEditable) -> [FilaDeEdicion] {
        var filas: [FilaDeEdicion] = []
        filas.append(
            FilaDeEdicion(
                clave: "duplicar", glifo: "copy", color: V4Modulos.pizarra, titulo: "Duplicar evento",
                hoja: .duplicar, editable: true))
        if ev.sePuedeEditar {
            filas.append(
                FilaDeEdicion(
                    clave: "cancelar", glifo: "prohibit", color: V4Modulos.coral, titulo: "Cancelar evento",
                    detalle: "Devuelve el dinero de todas las órdenes", peligro: true, hoja: .cancelar, editable: true))
        }
        return filas
    }

    // MARK: Hojas

    @ViewBuilder private func contenidoDeHoja(_ h: AdminEvEditarHoja) -> some View {
        if let s = servicio {
            AdminEvEditarHojaActiva(hoja: h, modelo: modelo, servicio: s, salidas: salidas)
        } else {
            EstadoCargandoView(texto: "Abriendo…")
        }
    }

    private var salidas: AdminEvEditarSalidas {
        AdminEvEditarSalidas(
            alGuardar: { huboUnCambio() },
            alArreglar: { (a: AdminEvArreglo) in arreglar(a) },
            alPublicar: { (_: AdminEvPublicado) in huboUnCambio() },
            alArte: { (_: AdminEvResultadoPoster) in huboUnCambio() },
            alDuplicar: { (nuevo: String) in abrirCopia(nuevo) },
            alCancelar: { huboUnCambio() },
            alVerRecintos: irARecintos)
    }

    /// El mapa se edita en «Recintos y mapas». Quien presenta esta pantalla abre esa; como no puede haber dos pantallas completas
    /// a la vez, aquí se cierra primero la hoja y esta pantalla y, ya cerradas, se avisa.
    private var irARecintos: (() -> Void)? {
        guard let ver = alVerRecintos else { return nil }
        return {
            hoja = nil
            cerrar()
            Task {
                try? await Task.sleep(nanoseconds: 700_000_000)
                ver()
            }
        }
    }

    /// Qué hoja arregla cada punto de la revisión. Se cierra la de publicar y, cuando ya bajó, se abre la que toca (dos hojas
    /// encimadas en el mismo cambio no se presentan).
    private func arreglar(_ arreglo: AdminEvArreglo) {
        var destino: AdminEvEditarHoja? = nil
        switch arreglo {
        case .horarios: destino = .horarios
        case .canales: destino = .canales
        case .poster: destino = .arte
        case .zonas: destino = .zonas
        case .datos: destino = .datos
        case .mapa: destino = .mapa
        case .igualarAforo, .ninguno: destino = nil
        }
        guard let abrir = destino else { return }
        hoja = nil
        Task {
            try? await Task.sleep(nanoseconds: 450_000_000)
            hoja = abrir
        }
    }

    // MARK: Cambios

    /// Se guardó, publicó o canceló algo: avisa a quien abrió esta pantalla y vuelve a leer el evento.
    private func huboUnCambio() {
        alCambiar()
        Task { await recargar() }
    }

    /// Se duplicó: esta misma pantalla pasa a la copia (un borrador), igual que en Android.
    private func abrirCopia(_ nuevo: String) {
        hoja = nil
        alCambiar()
        if nuevo.isEmpty {
            Task { await recargar() }
            return
        }
        aviso = "Abriste la copia, que es un borrador. El evento original quedó como estaba."
        idActual = nuevo
    }

    private func servicioListo() -> AdminEventosServicio {
        if let existente = servicio { return existente }
        let nuevo: AdminEventosServicio = AdminEventosServicio.de(api)
        servicio = nuevo
        return nuevo
    }

    private func recargar() async {
        let s: AdminEventosServicio = servicioListo()
        await modelo.cargar(servicio: s, id: idActual)
    }
}
