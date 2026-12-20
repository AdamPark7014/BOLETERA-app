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
        VStack(spacing: 0) {
            TopBarBT(titulo: tituloDeLaPantalla, alAtras: { cerrar() })
            pantalla
        }
        .task(id: idActual) {
            await recargar()
            if !inicialAbierta, let destino = inicial, modelo.evento != nil {
                inicialAbierta = true
                hoja = destino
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
                EstadoVacioView(
                    icono: "ph_lock", titulo: "Tu cuenta no puede abrir este evento", detalle: mensaje,
                    color: piel.bt.text2)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                EstadoErrorView(
                    mensaje: mensaje, sinSenal: modelo.sinSenal,
                    reintentar: {
                        Task { await recargar() }
                    })
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        } else {
            EstadoCargandoView(texto: "Abriendo el evento…")
                .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
    }

    // MARK: Lista

    private func listaDelEvento(_ ev: AdminEvEditable) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: BtEspacio.grupo) {
                if let mensaje = modelo.mensajeDeError {
                    VStack(alignment: .leading, spacing: Esp.s) {
                        AdminV2Aviso(texto: "No pudimos actualizar el evento. \(mensaje)", tipo: .aviso)
                        BotonBT(titulo: "Reintentar", estilo: .texto, icono: "ph_arrow_clockwise") {
                            Task { await recargar() }
                        }
                    }
                }
                if let texto = aviso {
                    AdminV2Aviso(texto: texto, tipo: .exito, icono: "ph_check_circle")
                }
                encabezado(ev)
                avisosDelEstado(ev)
                if ev.sePuedeEditar {
                    tarjetaDePublicacion(ev)
                }
                GrupoBT(titulo: "Evento", filas: filasDeEvento(ev))
                GrupoBT(titulo: "Venta", filas: filasDeVenta(ev))
                GrupoBT(titulo: "Más", filas: filasDeMas(ev))
            }
            .frame(maxWidth: Adaptable.anchoPanel, alignment: .leading)
            .frame(maxWidth: .infinity)
            .padding(.horizontal, Esp.margen)
            .padding(.top, Esp.s)
            .padding(.bottom, Esp.xl)
        }
        .scrollBounceBehavior(.basedOnSize)
        .refreshable { await recargar() }
    }

    // MARK: Encabezado

    private func encabezado(_ ev: AdminEvEditable) -> some View {
        let colores: BtColores = piel.bt
        let total: Int = ev.boletos > 0 ? ev.boletos : ev.aforo
        let lugar: String = ev.recintoNombre.isEmpty ? "Sin recinto" : ev.recintoNombre
        let vendidos: String = "\(Formato.entero(ev.vendidos)) vendidos de \(Formato.entero(total))"
        return HStack(alignment: .top, spacing: Esp.m) {
            AdminCartel(id: ev.id, titulo: ev.titulo, imagen: ev.imagen ?? ev.portada, ancho: 84)
            VStack(alignment: .leading, spacing: Esp.s) {
                Text(ev.titulo)
                    .btRol(BtLetra.headline)
                    .foregroundStyle(colores.text1)
                    .lineLimit(3)
                    .fixedSize(horizontal: false, vertical: true)
                AdminV2Estado(texto: AdminEvEstados.etiqueta(ev.estado), tono: AdminEvEditarTexto.tono(ev.estado))
                datoDelEvento("ph_calendar_blank", AdminEvEditarTexto.resumenDeHorarios(ev))
                datoDelEvento("ph_map_pin", lugar)
                datoDelEvento("ph_users", vendidos)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    private func datoDelEvento(_ icono: String, _ texto: String) -> some View {
        let colores: BtColores = piel.bt
        return HStack(alignment: .top, spacing: Esp.s) {
            IconoBT(icono, tam: 16)
                .foregroundStyle(colores.text3)
                .padding(.top, 2)
            Text(texto)
                .btRol(BtLetra.callout)
                .foregroundStyle(colores.text2)
                .fixedSize(horizontal: false, vertical: true)
        }
        .accessibilityElement(children: .combine)
    }

    // MARK: Avisos

    @ViewBuilder private func avisosDelEstado(_ ev: AdminEvEditable) -> some View {
        if !ev.sePuedeEditar {
            if ev.estado == "CANCELLED" {
                AdminV2Aviso(texto: "Este evento está cancelado.", tipo: .aviso, icono: "ph_calendar_x")
            } else {
                AdminV2Aviso(
                    texto: "Este evento ya terminó: solo se puede consultar o duplicar.", tipo: .info, icono: "ph_info")
            }
        } else if ev.tieneCompras {
            AdminV2Aviso(
                texto: "Ya tiene compras: el recinto y el día de inicio no se pueden cambiar.", tipo: .aviso,
                icono: "ph_lock")
        } else if !ev.esBorrador {
            AdminV2Aviso(
                texto: "Este evento ya está publicado. Lo que cambies aquí lo ve la gente al momento.", tipo: .info,
                icono: "ph_info")
        }
    }

    // MARK: Publicación

    private func tarjetaDePublicacion(_ ev: AdminEvEditable) -> some View {
        let borrador: Bool = ev.esBorrador
        let estilo: EstiloBoton = borrador ? .primario : .secundario
        let icono: String = borrador ? "ph_broadcast" : "ph_shield_check"
        return AdminEvTarjeta(titulo: borrador ? "Publicación" : "Revisión del evento") {
            resumenDeLaRevision
            if borrador {
                Text("Mientras sea borrador, nadie lo ve ni puede comprar.")
                    .font(BtFuente.calloutMedium)
                    .foregroundStyle(piel.bt.text2)
                    .fixedSize(horizontal: false, vertical: true)
            }
            BotonBT(titulo: borrador ? "Revisar y publicar" : "Ver la revisión", estilo: estilo, icono: icono) {
                hoja = .publicar
            }
        }
    }

    @ViewBuilder private var resumenDeLaRevision: some View {
        if let lista = modelo.publicacion {
            AdminV2Estado(texto: lista.resumen, tono: tonoDeLaRevision(lista))
        } else if modelo.revisando {
            Text("Revisando…")
                .btRol(BtLetra.bodyStrong)
                .foregroundStyle(piel.bt.text2)
        } else {
            Text("Ábrela para ver qué falta.")
                .btRol(BtLetra.body)
                .foregroundStyle(piel.bt.text2)
        }
    }

    private func tonoDeLaRevision(_ lista: AdminEvListaDePublicacion) -> AdminTono {
        if !lista.listo { return .peligro }
        if lista.avisos > 0 { return .aviso }
        return .exito
    }

    // MARK: Filas

    private func alTocar(_ destino: AdminEvEditarHoja, editable: Bool) -> (() -> Void)? {
        if !editable { return nil }
        return { hoja = destino }
    }

    private func filasDeEvento(_ ev: AdminEvEditable) -> [DatosFila] {
        let ed: Bool = ev.sePuedeEditar
        var filas: [DatosFila] = []
        filas.append(
            AdminEvEditarFilas.fila(
                "Datos", icono: "ph_file_text", subtitulo: AdminEvEditarTexto.resumenDeDatos(ev),
                accion: alTocar(.datos, editable: ed)))
        filas.append(
            AdminEvEditarFilas.fila(
                "Horarios", icono: "ph_clock", subtitulo: AdminEvEditarTexto.resumenDeHorarios(ev),
                accion: alTocar(.horarios, editable: ed)))
        filas.append(
            AdminEvEditarFilas.fila(
                "Políticas", icono: "ph_shield_check", subtitulo: AdminEvEditarTexto.resumenDePoliticas(ev),
                accion: alTocar(.politicas, editable: ed)))
        if ed {
            filas.append(
                AdminEvEditarFilas.fila(
                    "Armar el arte", icono: "ph_sparkle", subtitulo: "El cartel que ve la gente",
                    accion: alTocar(.arte, editable: ed)))
        }
        filas.append(
            AdminEvEditarFilas.fila(
                "Mapa y recinto", icono: "ph_map_trifold", subtitulo: "Dónde es y cómo va su mapa",
                accion: alTocar(.mapa, editable: true)))
        return filas
    }

    private func filasDeVenta(_ ev: AdminEvEditable) -> [DatosFila] {
        let ed: Bool = ev.sePuedeEditar
        var canales: String = "Sin repartir"
        if let c = ev.canales, !c.texto.isEmpty { canales = c.texto }
        var filas: [DatosFila] = []
        filas.append(
            AdminEvEditarFilas.fila(
                "Zonas y precios", icono: "ph_ticket", subtitulo: AdminEvEditarTexto.resumenDeZonas(ev),
                accion: alTocar(.zonas, editable: true)))
        filas.append(
            AdminEvEditarFilas.fila(
                "Fases de venta", icono: "ph_timer", subtitulo: "Preventa, socios y venta general",
                accion: alTocar(.fases, editable: ed)))
        filas.append(
            AdminEvEditarFilas.fila(
                "Tipos de comprador", icono: "ph_identification_card", subtitulo: "Niño, INAPAM, estudiante…",
                accion: alTocar(.tipos, editable: ed)))
        filas.append(
            AdminEvEditarFilas.fila(
                "Canales de venta", icono: "ph_storefront", subtitulo: canales,
                accion: alTocar(.canales, editable: ed)))
        filas.append(
            AdminEvEditarFilas.fila(
                "Artistas", icono: "ph_microphone_stage", subtitulo: "Quién se presenta y en qué orden",
                accion: alTocar(.artistas, editable: ed)))
        return filas
    }

    private func filasDeMas(_ ev: AdminEvEditable) -> [DatosFila] {
        var filas: [DatosFila] = []
        filas.append(
            AdminEvEditarFilas.fila(
                "Duplicar evento", icono: "ph_copy", subtitulo: "Una copia en otra fecha",
                accion: alTocar(.duplicar, editable: true)))
        if ev.sePuedeEditar {
            filas.append(
                AdminEvEditarFilas.fila(
                    "Cancelar evento", icono: "ph_calendar_x", subtitulo: "Devuelve el dinero de todas las órdenes",
                    peligro: true, accion: alTocar(.cancelar, editable: true)))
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
